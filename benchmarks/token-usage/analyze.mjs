#!/usr/bin/env node
/**
 * Token-usage analyzer for Claude Code section-run transcripts.
 *
 * Reads a Claude Code session JSONL (e.g. ~/.claude/projects/<project>/<session>.jsonl),
 * splits the session into workflow stages using the `state set --status ...` milestones
 * recorded in the transcript, and reports:
 *   - API token usage per stage (fresh input, cached input, output, prompt size);
 *   - every file / skill document read (Read tool, Skill load, or a heuristically detected
 *     `cat`/`sed`/`head`/`tail` read in Bash) with estimated tokens and context exposure;
 *   - the largest tool outputs (char count + estimated tokens + images + exposure).
 *
 * Token counts come from the API-reported `usage` on assistant messages, deduplicated by
 * `requestRef` (one API call is stored as several content-block records in newer clients).
 * Providers disagree on `input_tokens` semantics, so the analyzer detects per model:
 *   - inclusive: input_tokens is the whole prompt and cache_read_input_tokens is a subset
 *     (observed for deepseek/*); prompt = input_tokens, fresh = input_tokens - cache_read.
 *   - exclusive: input_tokens excludes cache reads (Anthropic-style, observed for gpt-6.1-sol);
 *     prompt = input_tokens + cache_read + cache_creation.
 * Character-based estimates use chars/4; images use width*height/750 from the PNG/JPEG header.
 *
 * Usage:
 *   node analyze.mjs <transcript.jsonl> [--top 15] [--out report.json] [--md report.md]
 *                    [--start <ISO>] [--end <ISO>]
 *
 * No dependencies; Node >= 22.
 */
import fs from 'node:fs';
import path from 'node:path';

const CHARS_PER_TOKEN = 4;
const IMAGE_PIXEL_DIVISOR = 750;

const estTokens = (chars) => Math.round(chars / CHARS_PER_TOKEN);
const fmt = (n) => Number(n || 0).toLocaleString('en-US');

function oneLine(text, max = 140) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function bashSummary(command, max = 140) {
  const stripped = String(command || '').replace(/^\s*cd\s+(?:"[^"]*"|'[^']*'|[^&;]+)\s*&&\s*/, '');
  return oneLine(stripped || command, max);
}

// ---------------------------------------------------------------------------
// Image token estimation (PNG/JPG dimensions from base64 payload)
// ---------------------------------------------------------------------------
function pngDimensions(buf) {
  if (buf.length < 24) return null;
  if (buf[0] !== 0x89 || buf[1] !== 0x50 || buf[2] !== 0x4e || buf[3] !== 0x47) return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function jpegDimensions(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < buf.length) {
    if (buf[offset] !== 0xff) { offset += 1; continue; }
    const marker = buf[offset + 1];
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      return { height: buf.readUInt16BE(offset + 5), width: buf.readUInt16BE(offset + 7) };
    }
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
    const length = buf.readUInt16BE(offset + 2);
    if (length < 2) break;
    offset += 2 + length;
  }
  return null;
}

function imageTokenEstimate(block) {
  const data = block?.source?.data;
  if (!data) return { tokens: 1500, width: null, height: null };
  let dims = null;
  try {
    const buf = Buffer.from(data.slice(0, 65536), 'base64');
    dims = pngDimensions(buf) || jpegDimensions(buf);
  } catch { /* ignore */ }
  if (!dims) return { tokens: 1500, width: null, height: null };
  return { tokens: Math.ceil((dims.width * dims.height) / IMAGE_PIXEL_DIVISOR), width: dims.width, height: dims.height };
}

// ---------------------------------------------------------------------------
// Tool result parsing
// ---------------------------------------------------------------------------
function parseToolResult(content) {
  let textChars = 0;
  const images = [];
  if (typeof content === 'string') {
    textChars = content.length;
  } else if (Array.isArray(content)) {
    for (const block of content) {
      if (block?.type === 'text') textChars += (block.text || '').length;
      else if (block?.type === 'image') images.push(imageTokenEstimate(block));
      else if (block) textChars += JSON.stringify(block).length;
    }
  } else if (content != null) {
    textChars = JSON.stringify(content).length;
  }
  const imageTokens = images.reduce((sum, image) => sum + image.tokens, 0);
  return { textChars, images, imageTokens, tokens: estTokens(textChars) + imageTokens };
}

function describeToolInput(name, input = {}) {
  if (!input) return '';
  switch (name) {
    case 'Read': return `${input.file_path || input.filePath || ''}${input.offset ? ` @${input.offset}+${input.limit || ''}` : ''}`;
    case 'Bash': return bashSummary(input.command || '');
    case 'Grep': return `${input.pattern || ''}${input.path ? ` in ${input.path}` : ''}`;
    case 'Glob': return String(input.pattern || '');
    case 'Write': return input.file_path || '';
    case 'Edit': return input.file_path || '';
    case 'Skill': return String(input.skill || '');
    case 'Agent': return oneLine(input.description || input.prompt || '');
    case 'mcp__codegraph__codegraph_explore': return oneLine(input.query || '');
    default: return oneLine(JSON.stringify(input), 120);
  }
}

// ---------------------------------------------------------------------------
// Transcript parsing
// ---------------------------------------------------------------------------
function parseTranscript(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean);
  const records = [];
  for (const line of lines) {
    try { records.push(JSON.parse(line)); } catch { /* partial line */ }
  }

  const toolCalls = new Map();   // tool_use_id -> call
  const requests = new Map();    // request key -> request
  const userTexts = [];          // non-tool-result user text / skill loads
  const attachments = [];
  let cwd = null;

  const touchRequest = (key, ts) => {
    if (!requests.has(key)) requests.set(key, { key, startTs: ts, endTs: ts, usage: null, model: null, toolIds: [] });
    const request = requests.get(key);
    if (ts && (!request.startTs || ts < request.startTs)) request.startTs = ts;
    if (ts && (!request.endTs || ts > request.endTs)) request.endTs = ts;
    return request;
  };

  for (const record of records) {
    if (record.cwd) cwd = record.cwd;
    if (record.type === 'assistant' && record.message) {
      const ts = record.timestamp || null;
      const key = record.requestRef || record.message.id || record.uuid;
      const request = touchRequest(key, ts);
      if (record.message.usage && !request.usage) request.usage = record.message.usage;
      if (!request.model && (record.requestedModel || record.message.model)) request.model = record.requestedModel || record.message.model;
      const blocks = Array.isArray(record.message.content) ? record.message.content : [];
      for (const block of blocks) {
        if (block.type === 'tool_use') {
          if (!request.toolIds.includes(block.id)) request.toolIds.push(block.id);
          if (!toolCalls.has(block.id)) {
            toolCalls.set(block.id, { id: block.id, name: block.name, input: block.input || {}, ts, requestKey: key, result: null });
          }
        }
      }
    } else if (record.type === 'user' && record.message) {
      const ts = record.timestamp || null;
      const content = record.message.content;
      if (typeof content === 'string') {
        if (content.trim()) {
          let kind = 'prompt';
          const compactMatch = content.match(/<command-name>\/?compact<\/command-name>/);
          if (compactMatch) kind = 'command';
          if (/^This session is being continued from a previous conversation/.test(content)) kind = 'summary';
          else if (/^<(system-reminder|local-command)/.test(content)) kind = 'harness';
          userTexts.push({ ts, text: content, kind, commandName: compactMatch ? 'compact' : undefined });
        }
      } else if (Array.isArray(content)) {
        for (const block of content) {
          if (block.type === 'tool_result') {
            const call = toolCalls.get(block.tool_use_id);
            if (call && !call.result) call.result = { ts, ...parseToolResult(block.content), isError: Boolean(block.is_error) };
          } else if (block.type === 'text' && block.text && block.text.trim()) {
            const text = block.text;
            const skillMatch = text.match(/^Base directory for this skill:\s*(.+?)\s*$/m);
            const commandMatch = text.match(/<command-name>\/?([^<]+)<\/command-name>/);
            if (skillMatch) {
              const skillDir = skillMatch[1].replace(/\\/g, '/').replace(/\/+$/, '');
              const name = skillDir.split('/').pop();
              userTexts.push({ ts, text, kind: 'skill', skillName: name, skillFile: `${skillDir}/SKILL.md` });
              continue;
            }
            let kind = 'prompt';
            if (commandMatch) kind = 'command';
            if (/^<(system-reminder|local-command)/.test(text)) kind = 'harness';
            if (/^This session is being continued from a previous conversation/.test(text)) kind = 'summary';
            userTexts.push({ ts, text, kind, commandName: commandMatch ? commandMatch[1] : undefined });
          }
        }
      }
    } else if (record.type === 'attachment' && record.attachment) {
      attachments.push({ ts: record.timestamp || null, type: record.attachment.type || 'unknown', chars: JSON.stringify(record.attachment).length });
    }
  }

  for (const request of requests.values()) {
    if (typeof request.startTs !== 'string') request.startTs = '';
    if (typeof request.endTs !== 'string') request.endTs = '';
  }
  return { records, toolCalls, requests, userTexts, attachments, cwd };
}

// ---------------------------------------------------------------------------
// Usage normalization (provider-specific input_tokens semantics)
// ---------------------------------------------------------------------------
function normalizeUsage(requests) {
  // Detect per model: if cache_read_input_tokens ever exceeds input_tokens, the provider
  // reports input_tokens as the uncached remainder (exclusive). Otherwise input_tokens is
  // the whole prompt and cache_read_input_tokens is a subset (inclusive).
  const byModel = new Map();
  for (const request of requests) {
    const usage = request.usage;
    if (!usage) continue;
    const model = request.model || 'unknown';
    if (!byModel.has(model)) byModel.set(model, { requests: 0, exceeds: 0 });
    const entry = byModel.get(model);
    entry.requests += 1;
    if ((usage.cache_read_input_tokens || 0) > (usage.input_tokens || 0)) entry.exceeds += 1;
  }
  const semantics = {};
  for (const [model, entry] of byModel) semantics[model] = entry.exceeds > 0 ? 'exclusive' : 'inclusive';

  const normalized = new Map();
  for (const request of requests) {
    const usage = request.usage || {};
    const input = usage.input_tokens || 0;
    const cacheRead = usage.cache_read_input_tokens || 0;
    const cacheWrite = usage.cache_creation_input_tokens || 0;
    const output = usage.output_tokens || 0;
    const mode = semantics[request.model || 'unknown'] || 'inclusive';
    let fresh;
    let prompt;
    if (mode === 'inclusive') {
      prompt = input;
      fresh = Math.max(0, input - cacheRead - cacheWrite);
    } else {
      prompt = input + cacheRead + cacheWrite;
      fresh = input;
    }
    normalized.set(request.key, {
      requests: 1,
      zeroUsage: !input && !cacheRead && !cacheWrite && !output ? 1 : 0,
      fresh,
      cached: cacheRead,
      cacheWrite,
      prompt,
      output,
      thinking: usage.output_tokens_details?.thinking_tokens || 0,
      model: request.model || 'unknown',
      mode,
    });
  }
  return { semantics, normalized };
}

// ---------------------------------------------------------------------------
// Stage segmentation from `state set --status <status>` milestones
// ---------------------------------------------------------------------------
function collectMilestones(transcript) {
  const raw = [];
  for (const call of transcript.toolCalls.values()) {
    if (call.name !== 'Bash') continue;
    const command = call.input?.command || '';
    const stateMatch = command.match(/\bstate\s+(set|approve)\b/);
    if (!stateMatch) continue;
    let status = 'approved';
    if (stateMatch[1] === 'set') {
      const statusMatch = command.match(/--status\s+["']?([a-z_]+)/);
      if (!statusMatch) continue;
      status = statusMatch[1];
    }
    raw.push({ ts: call.result?.ts || call.ts, status, action: stateMatch[1], toolUseId: call.id, command: oneLine(command, 160) });
  }
  raw.sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  const milestones = [];
  for (const milestone of raw) {
    const previous = milestones[milestones.length - 1];
    if (previous && previous.status === milestone.status) {
      const gap = (new Date(milestone.ts) - new Date(previous.ts)) / 1000;
      if (gap <= 120) continue;
    }
    milestones.push(milestone);
  }
  return milestones;
}

function stageAfterMilestone(milestone, previousStatus) {
  switch (milestone.status) {
    case 'spec_ready': return 'blueprint';
    case 'blueprint_ready': return 'build';
    case 'built': return previousStatus === 'awaiting_user' ? 'fix' : previousStatus === 'qa_failed' ? 'qa-rerun' : 'qa';
    case 'qa_failed': return 'qa-fix';
    case 'awaiting_user': return 'feedback-fix';
    case 'approved': return 'closed';
    default: return milestone.status;
  }
}

function buildStages(milestones) {
  const stages = [];
  let label = 'design-spec';
  let startTs = null;
  let previousStatus = null;
  const ordered = [...milestones].sort((a, b) => String(a.ts).localeCompare(String(b.ts)));
  for (const milestone of ordered) {
    stages.push({ label, startTs, endTs: milestone.ts, milestone: { status: milestone.status, ts: milestone.ts } });
    label = stageAfterMilestone(milestone, previousStatus);
    previousStatus = milestone.status;
    startTs = milestone.ts;
  }
  stages.push({ label, startTs, endTs: null, milestone: null });
  return stages;
}

function stageForTs(stages, ts) {
  if (!ts) return stages[stages.length - 1];
  for (const stage of stages) {
    if (stage.endTs === null || ts <= stage.endTs) return stage;
  }
  return stages[stages.length - 1];
}

// ---------------------------------------------------------------------------
// Context epochs (session start / compact / summary restart)
// ---------------------------------------------------------------------------
function buildEpochCuts(transcript) {
  const cuts = [];
  for (const text of transcript.userTexts) {
    if (text.kind === 'command' && /compact/i.test(text.commandName || '')) cuts.push(text.ts);
    if (text.kind === 'summary') cuts.push(text.ts);
  }
  return [...new Set(cuts.filter(Boolean))].sort();
}

function epochEndFor(cuts, ts) {
  for (const cut of cuts) {
    if (cut > ts) return cut;
  }
  return null;
}

function countRequestsAfter(requests, ts, endTs) {
  let count = 0;
  for (const request of requests) {
    const requestTs = request.startTs || request.endTs;
    if (!requestTs || requestTs <= ts) continue;
    if (endTs && requestTs >= endTs) continue;
    count += 1;
  }
  return count;
}

// ---------------------------------------------------------------------------
// File-read extraction (Read tool, Skill load, single-file Bash reads)
// ---------------------------------------------------------------------------
function normalizePath(filePath) {
  return String(filePath || '').replace(/\\/g, '/');
}

function shortenPath(filePath, cwd) {
  let normalized = normalizePath(filePath);
  const base = normalizePath(cwd || '').replace(/\/+$/, '');
  if (base && normalized.toLowerCase().startsWith(base.toLowerCase() + '/')) normalized = `<shop>/${normalized.slice(base.length + 1)}`;
  // Plugin cache paths, e.g. C:/Users/Hi/.claude/plugins/cache/leo-ui-kit-local/leo-ui-kit/0.4.0/references/contract.md
  const pluginCache = normalized.match(/^.*\/\.claude\/plugins\/.*\/leo-ui-kit\/[^/]+\/(.*)$/);
  if (pluginCache) normalized = `<plugin>/${pluginCache[1]}`;
  return normalized;
}

// Heuristic: a Bash command that reads exactly one file (cat / sed -n / head / tail) and
// nothing that writes, deletes or fetches. Returns the file path or null.
function detectSingleFileRead(command) {
  const text = String(command || '');
  if (!/\b(cat|sed\s+-n|head|tail)\b/.test(text)) return null;
  if (/(?:^|[;&|]\s*)(?:node|curl|php|python|pwsh|powershell|npx|gzip|rm|cp|mv|touch|mkdir|echo)\b/.test(text)) return null;
  if (/(?:^|[^0-9])>\s*[^&]|-o\s+\S/.test(text)) return null;
  const cleaned = text.replace(/^\s*cd\s+(?:"[^"]*"|'[^']*'|[^&;]+)\s*&&\s*/, '');
  const pathTokens = [...cleaned.matchAll(/(?:^|[\s"'])((?:[A-Za-z]:[/\\])?[^\s"'|;&<>]*\.(?:md|json|php|scss|css|tpl|mjs|js|html|txt|yml|yaml))(?![\w.])/g)]
    .map((match) => match[1]);
  const unique = [...new Set(pathTokens)];
  return unique.length === 1 ? unique[0] : null;
}

function collectFiles(transcript, stages, requests, epochs, inRange) {
  const files = new Map();
  const add = (filePath, kind, tokens, chars, ts) => {
    if (!filePath || !inRange(ts)) return;
    const key = normalizePath(filePath);
    if (!files.has(key)) files.set(key, { path: key, kinds: new Set(), reads: 0, tokens: 0, chars: 0, maxRead: 0, stages: new Set(), exposure: 0 });
    const entry = files.get(key);
    entry.kinds.add(kind);
    entry.reads += 1;
    entry.tokens += tokens;
    entry.chars += chars;
    entry.maxRead = Math.max(entry.maxRead, tokens);
    entry.stages.add(stageForTs(stages, ts).label);
    entry.exposure += tokens * countRequestsAfter(requests, ts, epochEndFor(epochs, ts));
  };
  for (const call of transcript.toolCalls.values()) {
    if (!call.result) continue;
    const ts = call.result.ts || call.ts;
    if (call.name === 'Read') {
      add(call.input?.file_path || call.input?.filePath, 'Read', call.result.tokens, call.result.textChars + call.result.imageTokens * CHARS_PER_TOKEN, ts);
    } else if (call.name === 'Bash') {
      const filePath = detectSingleFileRead(call.input?.command);
      if (filePath) add(filePath, 'Bash', call.result.tokens, call.result.textChars, ts);
    }
  }
  for (const text of transcript.userTexts) {
    if (text.kind === 'skill') add(text.skillFile, 'Skill load', estTokens(text.text.length), text.text.length, text.ts);
  }
  return [...files.values()].map((entry) => ({
    path: entry.path,
    kinds: [...entry.kinds].join('+'),
    reads: entry.reads,
    tokens: entry.tokens,
    chars: entry.chars,
    maxRead: entry.maxRead,
    stages: [...entry.stages],
    exposure: entry.exposure,
  }));
}

function summarizeAttachments(attachments) {
  const map = new Map();
  for (const item of attachments) {
    if (!map.has(item.type)) map.set(item.type, { type: item.type, count: 0, chars: 0 });
    const entry = map.get(item.type);
    entry.count += 1;
    entry.chars += item.chars;
  }
  return [...map.values()].sort((a, b) => b.chars - a.chars);
}

// ---------------------------------------------------------------------------
// Report aggregation
// ---------------------------------------------------------------------------
function analyze(file, options = {}) {
  const transcript = parseTranscript(file);
  const milestones = collectMilestones(transcript);
  const stages = buildStages(milestones);
  const epochs = buildEpochCuts(transcript);
  const inRange = (ts) => {
    if (options.start && ts && ts < options.start) return false;
    if (options.end && ts && ts > options.end) return false;
    return true;
  };

  const allRequests = [...transcript.requests.values()]
    .filter((request) => request.startTs || request.endTs)
    .sort((a, b) => String(a.startTs || a.endTs).localeCompare(String(b.startTs || b.endTs)));
  const requests = allRequests.filter((request) => inRange(request.startTs || request.endTs));
  const { semantics, normalized } = normalizeUsage(requests);

  // Content items added to the conversation context during the session.
  const outputs = [];
  for (const call of transcript.toolCalls.values()) {
    if (!call.result) continue;
    const ts = call.result.ts || call.ts;
    if (!inRange(ts)) continue;
    const exposureRequests = countRequestsAfter(requests, ts, epochEndFor(epochs, ts));
    const fileRead = call.name === 'Read' || (call.name === 'Bash' && Boolean(detectSingleFileRead(call.input?.command)));
    outputs.push({
      isFileRead: fileRead,
      ts,
      stage: stageForTs(stages, ts).label,
      tool: call.name,
      descriptor: describeToolInput(call.name, call.input),
      chars: call.result.textChars,
      imageTokens: call.result.imageTokens,
      images: call.result.images.length,
      imageSizes: call.result.images.filter((image) => image.width).map((image) => `${image.width}x${image.height}`),
      tokens: call.result.tokens,
      exposure: call.result.tokens * exposureRequests,
      isError: call.result.isError,
    });
  }

  const textItems = [];
  for (const text of transcript.userTexts) {
    if (!inRange(text.ts)) continue;
    const chars = text.text.length;
    textItems.push({
      ts: text.ts,
      stage: stageForTs(stages, text.ts).label,
      kind: text.kind,
      label: text.kind === 'skill' ? `skill:${text.skillName}` : text.kind === 'command' ? `command:${text.commandName || ''}` : oneLine(text.text, 80),
      chars,
      tokens: estTokens(chars),
    });
  }

  const stageReports = [];
  for (const stage of stages) {
    const stageRequests = requests.filter((request) => {
      const ts = request.startTs || request.endTs;
      return ts >= (stage.startTs || '') && (stage.endTs === null || ts <= stage.endTs);
    });
    const acc = { requests: 0, zeroUsage: 0, fresh: 0, cached: 0, cacheWrite: 0, prompt: 0, output: 0, thinking: 0, promptSum: 0, maxPrompt: 0, minPrompt: Infinity };
    for (const request of stageRequests) {
      const usage = normalized.get(request.key);
      if (!usage || usage.zeroUsage) { acc.zeroUsage += 1; continue; }
      acc.requests += 1;
      acc.fresh += usage.fresh;
      acc.cached += usage.cached;
      acc.cacheWrite += usage.cacheWrite;
      acc.prompt += usage.prompt;
      acc.output += usage.output;
      acc.thinking += usage.thinking;
      acc.promptSum += usage.prompt;
      acc.maxPrompt = Math.max(acc.maxPrompt, usage.prompt);
      acc.minPrompt = Math.min(acc.minPrompt, usage.prompt);
    }
    const stageOutputs = outputs.filter((item) => item.stage === stage.label);
    const stageTexts = textItems.filter((item) => item.stage === stage.label);
    const toolTokens = stageOutputs.reduce((sum, item) => sum + item.tokens, 0);
    const textTokens = stageTexts.reduce((sum, item) => sum + item.tokens, 0);
    const traffic = acc.prompt + acc.output;
    const costEquivalent = acc.fresh + acc.cacheWrite * 1.25 + acc.cached * 0.1 + acc.output * 5;
    if (!acc.requests && !acc.zeroUsage) continue;
    stageReports.push({
      label: stage.label,
      startTs: stage.startTs,
      endTs: stage.endTs,
      milestone: stage.milestone,
      requests: acc.requests,
      zeroUsage: acc.zeroUsage,
      fresh: acc.fresh,
      cached: acc.cached,
      cacheWrite: acc.cacheWrite,
      prompt: acc.prompt,
      output: acc.output,
      thinking: acc.thinking,
      traffic,
      costEquivalent,
      avgPrompt: acc.requests ? Math.round(acc.promptSum / acc.requests) : 0,
      minPrompt: acc.requests ? acc.minPrompt : 0,
      maxPrompt: acc.maxPrompt,
      added: { toolOutputs: toolTokens, text: textTokens, total: toolTokens + textTokens },
      imageCount: stageOutputs.reduce((sum, item) => sum + item.images, 0),
      imageTokens: stageOutputs.reduce((sum, item) => sum + item.imageTokens, 0),
    });
  }

  const totals = stageReports.reduce((acc, stage) => {
    for (const key of ['requests', 'zeroUsage', 'fresh', 'cached', 'cacheWrite', 'prompt', 'output', 'thinking', 'traffic', 'costEquivalent', 'imageCount', 'imageTokens']) acc[key] += stage[key];
    acc.added.toolOutputs += stage.added.toolOutputs;
    acc.added.text += stage.added.text;
    return acc;
  }, { requests: 0, zeroUsage: 0, fresh: 0, cached: 0, cacheWrite: 0, prompt: 0, output: 0, thinking: 0, traffic: 0, costEquivalent: 0, imageCount: 0, imageTokens: 0, added: { toolOutputs: 0, text: 0 } });
  totals.added.total = totals.added.toolOutputs + totals.added.text;

  const usageRequests = requests.filter((request) => normalized.get(request.key) && !normalized.get(request.key).zeroUsage);
  const firstUsageRequest = usageRequests[0];
  const maxPromptRequest = usageRequests.reduce((best, request) => {
    const prompt = normalized.get(request.key).prompt;
    return !best || prompt > best.prompt ? { ts: request.startTs, prompt } : best;
  }, null);

  const files = collectFiles(transcript, stages, requests, epochs, inRange);
  const top = options.top || 15;
  const largestOutputs = [...outputs].sort((a, b) => b.tokens - a.tokens).slice(0, top);
  const largestFiles = [...files].sort((a, b) => b.tokens - a.tokens).slice(0, top);
  const mostExposedFiles = [...files].sort((a, b) => b.exposure - a.exposure).slice(0, Math.min(top, 10));
  const mostExposedOutputs = outputs.filter((item) => !item.isFileRead).sort((a, b) => b.exposure - a.exposure).slice(0, Math.min(top, 10));

  const toolBreakdown = new Map();
  for (const item of outputs) {
    if (!toolBreakdown.has(item.tool)) toolBreakdown.set(item.tool, { tool: item.tool, count: 0, chars: 0, tokens: 0, images: 0 });
    const entry = toolBreakdown.get(item.tool);
    entry.count += 1;
    entry.chars += item.chars;
    entry.tokens += item.tokens;
    entry.images += item.images;
  }

  const perStageTop = {};
  for (const stage of stageReports) {
    perStageTop[stage.label] = outputs.filter((item) => item.stage === stage.label).sort((a, b) => b.tokens - a.tokens).slice(0, 3);
  }

  const models = [...new Set(usageRequests.map((request) => request.model || 'unknown'))];
  const firstTs = requests[0] ? requests[0].startTs || requests[0].endTs : null;
  const lastTs = requests.length ? requests[requests.length - 1].endTs || requests[requests.length - 1].startTs : null;

  return {
    file: path.resolve(file),
    generatedAt: new Date().toISOString(),
    cwd: transcript.cwd,
    window: { startTs: firstTs, endTs: lastTs },
    models,
    semantics,
    milestones,
    epochs,
    stages: stageReports,
    totals,
    firstRequest: firstUsageRequest ? { ts: firstUsageRequest.startTs, prompt: normalized.get(firstUsageRequest.key).prompt } : null,
    maxPromptRequest,
    outputs,
    textItems,
    files,
    largestOutputs,
    largestFiles,
    mostExposedFiles,
    mostExposedOutputs,
    perStageTop,
    toolBreakdown: [...toolBreakdown.values()].sort((a, b) => b.tokens - a.tokens),
    attachments: summarizeAttachments(transcript.attachments),
  };
}

// ---------------------------------------------------------------------------
// Markdown formatting
// ---------------------------------------------------------------------------
function toMarkdown(report) {
  const lines = [];
  lines.push(`# Token usage report — ${path.basename(report.file)}`);
  lines.push('');
  lines.push(`- Transcript: \`${report.file}\``);
  if (report.cwd) lines.push(`- Working directory: \`${report.cwd}\``);
  if (report.window.startTs) lines.push(`- Window: ${report.window.startTs} → ${report.window.endTs || 'end'}`);
  if (report.models.length) lines.push(`- Models: ${report.models.map((model) => `${model} (usage ${report.semantics[model]})`).join(', ')}`);
  lines.push(`- API requests with usage: ${fmt(report.totals.requests)}${report.totals.zeroUsage ? ` (+${fmt(report.totals.zeroUsage)} zero-usage/error requests)` : ''}`);
  lines.push(`- Prompt tokens (all requests): ${fmt(report.totals.prompt)} = ${fmt(report.totals.fresh)} fresh + ${fmt(report.totals.cached)} cached; output: ${fmt(report.totals.output)}`);
  lines.push(`- Traffic (prompt + output): ${fmt(report.totals.traffic)} tokens`);
  lines.push(`- Cost-equivalent (fresh ×1, cache write ×1.25, cached ×0.1, output ×5): ${fmt(Math.round(report.totals.costEquivalent))}`);
  if (report.firstRequest) lines.push(`- Prompt size: first request ${fmt(report.firstRequest.prompt)} → max ${fmt(report.maxPromptRequest?.prompt || 0)} tokens`);
  lines.push(`- Context added by tool outputs + documents (est.): ${fmt(report.totals.added.toolOutputs)} + ${fmt(report.totals.added.text)} tokens; images: ${fmt(report.totals.imageCount)} (~${fmt(report.totals.imageTokens)} tokens)`);
  lines.push('');

  lines.push('## Tokens per stage');
  lines.push('');
  lines.push('| Stage | Reqs | Fresh in | Cached in | Prompt total | Output | Traffic | Cost-equiv | Avg prompt | Max prompt | Context added | Images |');
  lines.push('| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
  report.stages.forEach((stage, index) => {
    lines.push(`| ${index + 1}. ${stage.label} | ${fmt(stage.requests)} | ${fmt(stage.fresh)} | ${fmt(stage.cached)} | ${fmt(stage.prompt)} | ${fmt(stage.output)} | ${fmt(stage.traffic)} | ${fmt(Math.round(stage.costEquivalent))} | ${fmt(stage.avgPrompt)} | ${fmt(stage.maxPrompt)} | ${fmt(stage.added.total)} | ${fmt(stage.imageCount)} |`);
  });
  lines.push(`| **Total** | **${fmt(report.totals.requests)}** | **${fmt(report.totals.fresh)}** | **${fmt(report.totals.cached)}** | **${fmt(report.totals.prompt)}** | **${fmt(report.totals.output)}** | **${fmt(report.totals.traffic)}** | **${fmt(Math.round(report.totals.costEquivalent))}** | | | **${fmt(report.totals.added.total)}** | **${fmt(report.totals.imageCount)}** |`);
  lines.push('');
  lines.push('Stage boundaries come from `state set --status …` milestones in the transcript (the command’s result timestamp ends the stage). “Context added” = estimated tokens of tool outputs (files, command output, images) and skill/user text introduced during the stage; it excludes the per-request system prompt/tool baseline.');
  lines.push('');
  if (report.milestones.length) {
    lines.push('Milestones: ' + report.milestones.map((milestone) => `${milestone.status}@${String(milestone.ts).slice(11, 19)}Z`).join(' → '));
    lines.push('');
  }

  lines.push(`## Largest files read (top ${report.largestFiles.length}, estimated tokens)`);
  lines.push('');
  lines.push('| # | File | Via | Reads | Est. tokens | Max read | Exposure | Stage(s) |');
  lines.push('| ---: | --- | --- | ---: | ---: | ---: | ---: | --- |');
  report.largestFiles.forEach((file, index) => {
    lines.push(`| ${index + 1} | \`${shortenPath(file.path, report.cwd)}\` | ${file.kinds} | ${file.reads} | ${fmt(file.tokens)} | ${fmt(file.maxRead)} | ${fmt(file.exposure)} | ${file.stages.join(', ')} |`);
  });
  lines.push('');

  lines.push(`## Largest tool outputs (top ${report.largestOutputs.length})`);
  lines.push('');
  lines.push('| # | Time (UTC) | Stage | Tool | Target | Chars | Est. tokens | Images | Exposure |');
  lines.push('| ---: | --- | --- | --- | --- | ---: | ---: | --- | ---: |');
  report.largestOutputs.forEach((item, index) => {
    const imageText = item.images ? `${item.images} (${fmt(item.imageTokens)} tok${item.imageSizes.length ? `, ${item.imageSizes.join('/')}` : ''})` : '';
    lines.push(`| ${index + 1} | ${String(item.ts).slice(11, 19)} | ${item.stage} | ${item.tool} | ${oneLine(item.descriptor, 100).replace(/\|/g, '\\|')} | ${fmt(item.chars)} | ${fmt(item.tokens)} | ${imageText} | ${fmt(item.exposure)} |`);
  });
  lines.push('');

  lines.push('## Most exposed context additions (est. tokens × later requests in the same context epoch)');
  lines.push('');
  lines.push('Exposure estimates how many prompt tokens an addition keeps costing while it stays in context; it is an upper bound (it does not model selective trimming, only `/compact` and summary restarts).');
  lines.push('');
  lines.push('| # | Kind | Target | Est. tokens | Later requests | Exposure |');
  lines.push('| ---: | --- | --- | ---: | ---: | ---: |');
  const exposures = [
    ...report.mostExposedFiles.map((file) => ({ kind: `file (${file.kinds})`, target: shortenPath(file.path, report.cwd), tokens: file.tokens, exposure: file.exposure })),
    ...report.mostExposedOutputs.map((item) => ({ kind: `output (${item.tool})`, target: oneLine(item.descriptor, 90), tokens: item.tokens, exposure: item.exposure })),
  ].sort((a, b) => b.exposure - a.exposure).slice(0, 15);
  exposures.forEach((item, index) => {
    lines.push(`| ${index + 1} | ${item.kind} | ${item.target.replace(/\|/g, '\\|')} | ${fmt(item.tokens)} | ${item.tokens ? fmt(Math.round(item.exposure / item.tokens)) : 0} | ${fmt(item.exposure)} |`);
  });
  lines.push('');

  lines.push('## Largest outputs per stage (top 3)');
  lines.push('');
  for (const [label, items] of Object.entries(report.perStageTop)) {
    if (!items.length) continue;
    lines.push(`**${label}**`);
    items.forEach((item) => lines.push(`- ${fmt(item.tokens)} tok · ${item.tool} · ${oneLine(item.descriptor, 110)} (${String(item.ts).slice(11, 19)}Z)`));
    lines.push('');
  }

  lines.push('## Tool usage by tool');
  lines.push('');
  lines.push('| Tool | Calls | Chars | Est. tokens | Images |');
  lines.push('| --- | ---: | ---: | ---: | ---: |');
  for (const row of report.toolBreakdown) lines.push(`| ${row.tool} | ${fmt(row.count)} | ${fmt(row.chars)} | ${fmt(row.tokens)} | ${fmt(row.images)} |`);
  lines.push('');

  const notableAttachments = report.attachments.filter((item) => ['skill_listing', 'prompt_snapshot', 'invoked_skills'].includes(item.type));
  if (notableAttachments.length) {
    lines.push('## Harness attachments (reference only, not counted as context added)');
    lines.push('');
    lines.push('| Type | Count | Chars |');
    lines.push('| --- | ---: | ---: |');
    for (const item of notableAttachments) lines.push(`| ${item.type} | ${item.count} | ${fmt(item.chars)} |`);
    lines.push('');
  }
  return `${lines.join('\n')}\n`;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------
const OPTION_NAMES = new Set(['--top', '--out', '--md', '--start', '--end']);

function parseArgs(argv) {
  const options = { top: 15, out: null, md: null, start: null, end: null };
  const files = [];
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (OPTION_NAMES.has(token)) {
      const value = argv[index + 1];
      index += 1;
      if (token === '--top') options.top = Number(value);
      else options[token.slice(2)] = value;
    } else if (!token.startsWith('--')) {
      files.push(token);
    }
  }
  return { files, options };
}

function main() {
  const { files, options } = parseArgs(process.argv.slice(2));
  if (!files.length) {
    console.error('Usage: node analyze.mjs <transcript.jsonl> [--top 15] [--out report.json] [--md report.md] [--start <ISO>] [--end <ISO>]');
    process.exit(1);
  }
  const report = analyze(files[0], options);
  const md = toMarkdown(report);
  if (options.out) {
    // Drop the full per-item arrays from the saved JSON; they are large and the
    // top-N tables / per-stage top lists already capture the report.
    const { outputs, textItems, ...lean } = report;
    fs.mkdirSync(path.dirname(path.resolve(options.out)), { recursive: true });
    fs.writeFileSync(options.out, `${JSON.stringify(lean, null, 2)}\n`);
  }
  if (options.md) {
    fs.mkdirSync(path.dirname(path.resolve(options.md)), { recursive: true });
    fs.writeFileSync(options.md, md);
  }
  if (!options.md) process.stdout.write(md);
  if (options.md && !options.out) console.log(`Wrote ${options.md}`);
}

if (process.argv[1] && path.basename(process.argv[1]) === 'analyze.mjs') main();

export { analyze, parseTranscript, toMarkdown, detectSingleFileRead, normalizeUsage };
