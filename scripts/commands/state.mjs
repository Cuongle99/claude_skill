import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, loadState, saveState, workspacePaths } from '../lib/config.mjs';
import { checkScssAuditForRun } from '../lib/scss-audit.mjs';
import { flagValue, isFlagOn, readJson } from '../lib/util.mjs';

const VALID_STATUSES = new Set(['spec_ready', 'blueprint_ready', 'built', 'qa_failed', 'awaiting_user', 'approved', 'approved_with_override']);

function findQaReports(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries = [];
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'compare' || entry.name === 'screenshots') continue;
        stack.push(full);
      } else if (entry.isFile() && entry.name === 'qa-report.json') {
        results.push(full);
      }
    }
  }
  return results;
}

function assertVerifiedQa(config, runId, flags) {
  const explicit = flagValue(flags, 'qa-report');
  let reportPath = explicit ? path.resolve(process.cwd(), explicit) : null;
  if (!reportPath) {
    if (!runId) {
      throw new Error('Cannot set status awaiting_user without QA: run leo-qa with --run <run-id> first (or pass --qa-report <path>).');
    }
    const reports = findQaReports(workspacePaths(config, runId).run)
      .map((file) => ({ file, mtime: fs.statSync(file).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);
    reportPath = reports[0]?.file || null;
  }
  if (!reportPath || !fs.existsSync(reportPath)) {
    throw new Error(`Cannot set status awaiting_user: no QA report found for run "${runId || '(none)'}". Run leo-qa first; a missing baseline cannot produce a passing result.`);
  }
  const report = readJson(reportPath);
  const status = report?.summary?.status;
  const verified = report?.verified === true || (report?.mode === 'full' && (status === 'PASS' || status === 'PASS_WITHIN_TOLERANCE' || status === 'PASS_WITH_EXCEPTIONS'));
  if (!verified || !(status === 'PASS' || status === 'PASS_WITHIN_TOLERANCE' || status === 'PASS_WITH_EXCEPTIONS')) {
    const blockers = (report?.fidelity?.blockers || []).map((b) => b.code).join(', ');
    const detail = blockers || report?.summary?.fidelity || report?.summary?.technical || 'not verified';
    throw new Error(`Cannot set status awaiting_user: QA report "${reportPath}" is "${status || 'unknown'}" (${detail}). Only a verified PASS, PASS_WITHIN_TOLERANCE or PASS_WITH_EXCEPTIONS report (full mode with baseline) can move to awaiting_user; fix the section and re-run leo-qa.`);
  }
  return reportPath;
}

export function stateCommand(positionals, flags, context) {
  const action = positionals[0] || 'show';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });
  const state = loadState(config);

  if (action === 'show') {
    if (context.json) console.log(JSON.stringify(state, null, 2));
    else {
      if (!state.activeSection) console.log('No active section.');
      else {
        console.log(`Active section: ${state.activeSection.slug} [${state.activeSection.status}] run=${state.activeSection.runId || '(none)'} hook=${state.activeSection.hook || '(unset)'}`);
        if (state.activeSection.note) console.log(`Note: ${state.activeSection.note}`);
        if (state.activeSection.runId) {
          const handoffFile = workspacePaths(config, state.activeSection.runId).handoff;
          const handoffState = fs.existsSync(handoffFile) ? 'exists' : 'not written yet';
          console.log(`Handoff: ${handoffFile} (${handoffState})`);
        }
      }
      console.log(`Approved/closed sections: ${(state.history || []).length}`);
    }
    return 0;
  }

  if (action === 'set') {
    const status = String(flagValue(flags, 'status', '') || '');
    if (!VALID_STATUSES.has(status) || status === 'approved' || status === 'approved_with_override') {
      throw new Error('state set requires --status spec_ready|blueprint_ready|built|qa_failed|awaiting_user. Use state approve for explicit approval.');
    }
    const runId = flagValue(flags, 'run') || state.activeSection?.runId || null;
    const slug = flagValue(flags, 'slug') || state.activeSection?.slug || null;
    if (!slug) throw new Error('state set requires --slug <section-slug> for a new active section.');
    const current = state.activeSection;
    if (current && (current.runId !== runId || current.slug !== slug)) {
      const locked = ['spec_ready', 'blueprint_ready', 'built', 'qa_failed', 'awaiting_user'].includes(current.status);
      if (locked && !isFlagOn(flags, 'allow-new')) {
        throw new Error(`Active section "${current.slug}" is ${current.status} and was not explicitly approved. Finish it, get explicit approval (state approve), or ask the user whether to switch sections before passing --allow-new.`);
      }
    }
    if (status === 'awaiting_user') {
      assertVerifiedQa(config, runId, flags);
      const scssAudit = checkScssAuditForRun(config, runId);
      if (!scssAudit.ok) {
        throw new Error(`Cannot set status awaiting_user: ${scssAudit.message}`);
      }
    }
    const now = new Date().toISOString();
    state.activeSection = {
      ...(current && current.runId === runId && current.slug === slug ? current : {}),
      runId,
      slug,
      title: flagValue(flags, 'title') || current?.title || slug,
      hook: flagValue(flags, 'hook') || current?.hook || null,
      sourceType: flagValue(flags, 'source-type') || current?.sourceType || null,
      status,
      note: flagValue(flags, 'note') || current?.note || null,
      updatedAt: now,
      createdAt: current && current.runId === runId && current.slug === slug && current.createdAt ? current.createdAt : now,
    };
    saveState(config, state);
    if (context.json) console.log(JSON.stringify({ ok: true, state: loadState(config) }, null, 2));
    else console.log(`State: ${slug} -> ${status}${runId ? ` (run ${runId})` : ''}`);
    return 0;
  }

  if (action === 'approve') {
    if (!state.activeSection) throw new Error('No active section to approve.');
    const overrideQa = isFlagOn(flags, 'override-qa');
    if (overrideQa) {
      const allowed = new Set(['built', 'qa_failed', 'awaiting_user']);
      if (!allowed.has(state.activeSection.status)) {
        throw new Error(`state approve --override-qa is only allowed from built, qa_failed or awaiting_user; current status is "${state.activeSection.status}".`);
      }
      const userMessage = String(flagValue(flags, 'user-message', '') || '').trim();
      if (!userMessage) {
        throw new Error('state approve --override-qa requires --user-message "<verbatim user approval message>".');
      }
      const approved = {
        ...state.activeSection,
        previousStatus: state.activeSection.status,
        status: 'approved_with_override',
        overrideQa: true,
        userMessage,
        approvedAt: new Date().toISOString(),
        approvalNote: flagValue(flags, 'note', userMessage),
      };
      state.history = [...(state.history || []), approved];
      state.activeSection = null;
      saveState(config, state);
      if (context.json) console.log(JSON.stringify({ ok: true, approved, state: loadState(config) }, null, 2));
      else console.log(`Approved section "${approved.slug}" with QA override (from ${approved.previousStatus}). The next design source may now start a new section.`);
      return 0;
    }
    if (state.activeSection.status !== 'awaiting_user') {
      throw new Error(`Only a section in awaiting_user after QA can be approved; current status is "${state.activeSection.status}". Use --override-qa --user-message "<verbatim>" only when the user explicitly approves overriding QA.`);
    }
    const approved = { ...state.activeSection, status: 'approved', approvedAt: new Date().toISOString(), approvalNote: flagValue(flags, 'note', 'User explicitly approved moving on.') };
    state.history = [...(state.history || []), approved];
    state.activeSection = null;
    saveState(config, state);
    if (context.json) console.log(JSON.stringify({ ok: true, approved, state: loadState(config) }, null, 2));
    else console.log(`Approved section "${approved.slug}". The next design source may now start a new section.`);
    return 0;
  }

  if (action === 'clear') {
    if (!state.activeSection) {
      console.log('No active section to clear.');
      return 0;
    }
    const previous = state.activeSection;
    if (!flagValue(flags, 'reason')) throw new Error('state clear requires --reason "<why>" so the history records why the section was abandoned.');
    state.history = [...(state.history || []), { ...previous, status: 'abandoned', abandonedReason: flagValue(flags, 'reason'), abandonedAt: new Date().toISOString() }];
    state.activeSection = null;
    saveState(config, state);
    console.log(`Cleared active section "${previous.slug}" (recorded as abandoned).`);
    return 0;
  }

  throw new Error(`Unknown state action "${action}". Use: state show | set | approve | clear.`);
}
