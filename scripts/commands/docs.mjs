import fs from 'node:fs';
import path from 'node:path';
import { loadConfig } from '../lib/config.mjs';
import { flagValue, isFlagOn, pathExists, runCommand } from '../lib/util.mjs';

function walkMarkdown(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) files.push(...walkMarkdown(full));
    else if (entry.isFile() && /\.(md|markdown)$/i.test(entry.name)) files.push(full);
  }
  return files;
}

function stripCodeBlocks(text) {
  return text.replace(/```[\s\S]*?```/g, '').replace(/`[^`]*`/g, '');
}

export function auditDocs(config) {
  const docsDir = config.paths.docsDir;
  const issues = [];
  if (!docsDir || !pathExists(docsDir)) {
    return { ok: false, docsDir, files: 0, issues: [{ type: 'docs_dir_missing', file: docsDir || '', detail: 'docsDir is not configured or does not exist.' }] };
  }
  const files = walkMarkdown(docsDir);
  const oldTheme = config.theme === 'leo_olla_elementor' ? null : 'leo_olla_elementor';
  for (const file of files) {
    const rel = path.relative(config.root, file).replace(/\\/g, '/');
    const text = fs.readFileSync(file, 'utf8');
    // Markdown links/images outside code blocks and inline code.
    const prose = stripCodeBlocks(text);
    const linkRegex = /!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
    let match;
    while ((match = linkRegex.exec(prose))) {
      let target = match[1].trim();
      if (!target || /^(https?:|mailto:|tel:|#|data:)/i.test(target)) continue;
      if (/^[a-z][a-z0-9+.-]*:/i.test(target) && !/^file:/i.test(target)) continue;
      target = target.replace(/^<|>$/g, '').split('#')[0].split('?')[0];
      if (!target) continue;
      const resolved = path.resolve(path.dirname(file), decodeURIComponent(target));
      if (!pathExists(resolved)) {
        issues.push({ type: 'broken_relative_link', file: rel, target, resolved: path.relative(config.root, resolved).replace(/\\/g, '/'), message: `Relative link target does not exist: ${target}` });
      }
    }
    // Stale theme paths and likely secrets.
    if (oldTheme) {
      const lines = text.split(/\r?\n/);
      let count = 0;
      lines.forEach((line, index) => {
        if (line.includes(oldTheme)) {
          count += 1;
          issues.push({ type: 'stale_theme_reference', file: rel, line: index + 1, message: `References old theme "${oldTheme}" (actual theme: ${config.theme}).` });
        }
      });
    }
    const secretPatterns = [
      /[?&](?:token|access_token|api_key|key)=[A-Za-z0-9._-]{16,}/i,
      /(?:Bearer|Authorization:)\s+[A-Za-z0-9._-]{20,}/i,
    ];
    for (const pattern of secretPatterns) {
      if (pattern.test(text)) {
        issues.push({ type: 'possible_secret', file: rel, message: 'Possible token/credential pattern found; remove secrets/admin URLs with tokens from docs.' });
      }
    }
  }
  return {
    ok: issues.length === 0,
    docsDir: path.relative(config.root, docsDir).replace(/\\/g, '/'),
    files: files.length,
    counts: issues.reduce((acc, issue) => {
      acc[issue.type] = (acc[issue.type] || 0) + 1;
      return acc;
    }, {}),
    issues,
  };
}

export function docsCommand(positionals, flags, context) {
  const action = positionals[0] || 'audit';
  const start = context.startDir || process.cwd();
  const config = loadConfig({ configPath: flagValue(flags, 'config', null), start, required: true });

  if (action === 'audit') {
    const result = { action: 'docs.audit', ...auditDocs(config) };
    if (context.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`Docs dir: ${result.docsDir || '(none)'}; files: ${result.files}`);
      console.log(`Issues: ${result.issues.length}`);
      for (const issue of result.issues.slice(0, 100)) {
        console.log(`  [${issue.type}] ${issue.file}${issue.line ? `:${issue.line}` : ''} — ${issue.message}`);
      }
      if (result.issues.length > 100) console.log(`  ... ${result.issues.length - 100} more`);
    }
    return result.ok ? 0 : 2;
  }

  if (action === 'regen') {
    const script = path.join(config.paths.docsDir || path.join(config.root, 'docs'), 'generate-widget-reference.mjs');
    if (!pathExists(script)) throw new Error(`Widget reference generator not found: ${script}`);
    if (isFlagOn(flags, 'dry-run')) {
      console.log(`Would run: node ${script}`);
      return 0;
    }
    const result = runCommand(process.execPath, [script], { cwd: config.root, timeout: 120000 });
    if (result.stdout.trim()) console.log(result.stdout.trim().slice(-3000));
    if (result.stderr.trim()) console.error(result.stderr.trim().slice(-3000));
    if (result.status !== 0) throw new Error(`Widget reference generator failed with exit ${result.status}.`);
    console.log('Widget reference docs regenerated. Review the diff before committing.');
    return 0;
  }

  throw new Error(`Unknown docs action "${action}". Use: docs audit | docs regen.`);
}
