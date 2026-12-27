#!/usr/bin/env node
/**
 * Static instruction-token budget per workflow stage.
 *
 * Estimates how many tokens the plugin's own documents add to an agent session for a
 * typical demo-source section (base path, no product/media/module-data widgets), and
 * compares the current working tree against an older git ref (default: a764a94, the
 * v0.4.0 plugin used by the measured real runs).
 *
 * Files are counted once per session (the skills say "if not already read in this session"),
 * so a reference that is required by several skills is only counted at its first stage.
 * Estimates use chars/4 (markdown prose mixes English, Vietnamese and code).
 *
 * Usage:
 *   node stage-budget.mjs [--ref a764a94] [--json] [--check-budget <maxTokens>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Required-reading set per stage for a demo-source section without optional widgets.
// `now` follows the current skills; `ref` follows the v0.4.0 skills (contract/workflow-state/
// cli were listed in several skills — counted once, at the stage they were first required).
const STAGES = [
  {
    stage: '1. design-spec (orchestrator + preflight + spec)',
    now: [
      'skills/leo-convert/SKILL.md',
      'references/contract.md',
      'references/workflow-state.md',
      'references/design-sources.md',
      'references/design-sources-demo.md',
      'skills/leo-preflight/SKILL.md',
      'skills/leo-design-spec/SKILL.md',
      'references/templates/section-spec.md',
    ],
    ref: [
      'skills/leo-convert/SKILL.md',
      'references/contract.md',
      'references/workflow-state.md',
      'references/design-sources.md',
      'skills/leo-preflight/SKILL.md',
      'skills/leo-design-spec/SKILL.md',
      'references/templates/section-spec.md',
    ],
  },
  {
    stage: '2. blueprint',
    now: [
      'skills/leo-blueprint/SKILL.md',
      'references/blueprint-conventions.md',
      'references/schemas/blueprint.schema.json',
    ],
    ref: [
      'skills/leo-blueprint/SKILL.md',
      'references/cli.md',
      'references/schemas/blueprint.schema.json',
    ],
  },
  {
    stage: '3. build',
    now: ['skills/leo-build/SKILL.md'],
    ref: ['skills/leo-build/SKILL.md'],
  },
  {
    stage: '4. qa + handoff',
    // qa-verification.md is conditional (only read on exit code != 0 or when writing
    // checks/exceptions), so it is not part of the happy-path budget.
    now: [
      'skills/leo-qa/SKILL.md',
      'references/templates/handoff-report.md',
    ],
    ref: ['skills/leo-qa/SKILL.md', 'references/templates/handoff-report.md'],
  },
];

const OPTIONAL = [
  ['products', ['skills/leo-products/SKILL.md', 'references/modules/product-template.md'], ['skills/leo-products/SKILL.md', 'references/modules/product-template.md']],
  ['media', ['skills/leo-media/SKILL.md'], ['skills/leo-media/SKILL.md']],
  ['module-data', ['skills/leo-module-data/SKILL.md', 'references/modules/menu.md', 'references/modules/slideshow.md'], ['skills/leo-module-data/SKILL.md', 'references/modules/menu.md', 'references/modules/slideshow.md']],
  ['style-fallback', ['skills/leo-style-fallback/SKILL.md'], ['skills/leo-style-fallback/SKILL.md']],
];

// Per-widget convention files (references/widgets/<widget>.md), read only for widget types
// used in the section. None of these exist at the v0.4.0 reference commit.
const REAL_WIDGET_FILES = [
  ['LeoProductCarousel', 'references/widgets/LeoProductCarousel.md'],
  ['LeoProductTab', 'references/widgets/LeoProductTab.md'],
  ['LeoBlockCarousel', 'references/widgets/LeoBlockCarousel.md'],
  ['LeoAjaxSearch', 'references/widgets/LeoAjaxSearch.md'],
  ['LeoBootstrapmenu', 'references/widgets/LeoBootstrapmenu.md'],
  ['shopping-cart', 'references/widgets/shopping-cart.md'],
  ['sign-in', 'references/widgets/sign-in.md'],
];

const est = (chars) => Math.round(chars / 4);
const fmt = (n) => Number(n || 0).toLocaleString('en-US');

function readCurrent(relPath) {
  const absolute = path.join(REPO_ROOT, relPath);
  return fs.existsSync(absolute) ? fs.readFileSync(absolute, 'utf8') : null;
}

function readRef(ref, relPath) {
  try {
    return execFileSync('git', ['show', `${ref}:${relPath}`], { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
}

function main() {
  const args = process.argv.slice(2);
  const refIndex = args.indexOf('--ref');
  const ref = refIndex >= 0 ? args[refIndex + 1] : 'a764a94';
  const asJson = args.includes('--json');
  const checkIndex = args.indexOf('--check-budget');
  const maxBudget = checkIndex >= 0 ? Number(args[checkIndex + 1]) : null;
  if (checkIndex >= 0 && (!Number.isFinite(maxBudget) || maxBudget <= 0)) {
    console.error('Invalid --check-budget value; expected a positive integer token cap.');
    process.exit(1);
  }

  const rows = [];
  const totals = { now: 0, ref: 0 };
  for (const definition of STAGES) {
    const nowSet = new Set(definition.now);
    const refSet = new Set(definition.ref);
    const files = [];
    let nowTotal = 0;
    let refTotal = 0;
    for (const relPath of new Set([...definition.now, ...definition.ref])) {
      const currentText = readCurrent(relPath);
      const refText = readRef(ref, relPath);
      const inNow = nowSet.has(relPath);
      const inRef = refSet.has(relPath);
      const nowTokens = inNow && currentText !== null ? est(currentText.length) : null;
      const refTokens = inRef && refText !== null ? est(refText.length) : null;
      nowTotal += nowTokens || 0;
      refTotal += refTokens || 0;
      files.push({ path: relPath, now: nowTokens, ref: refTokens, inNow, inRef });
    }
    totals.now += nowTotal;
    totals.ref += refTotal;
    rows.push({ stage: definition.stage, files, now: nowTotal, ref: refTotal });
  }

  const optional = OPTIONAL.map(([name, nowFiles, refFiles]) => {
    const sum = (files, reader) => files.reduce((total, relPath) => {
      const text = reader(relPath);
      return total + (text === null ? 0 : est(text.length));
    }, 0);
    return { name, now: sum(nowFiles, readCurrent), ref: sum(refFiles, (relPath) => readRef(ref, relPath)) };
  });

  const widgetFiles = REAL_WIDGET_FILES.map(([name, relPath]) => {
    const currentText = readCurrent(relPath);
    const refText = readRef(ref, relPath);
    return {
      name,
      path: relPath,
      now: currentText === null ? null : est(currentText.length),
      ref: refText === null ? null : est(refText.length),
    };
  });

  if (asJson) {
    console.log(JSON.stringify({ ref, stages: rows, totals, optional, widgetFiles }, null, 2));
    return;
  }

  const lines = [];
  lines.push(`# Instruction token budget per stage (est. tokens, chars/4)`);
  lines.push('');
  lines.push(`Reference: current working tree vs \`${ref}\` (v0.4.0 plugin used by the measured runs). Files counted once per session.`);
  lines.push('');
  lines.push('| Stage | Files | Now | Ref | Delta |');
  lines.push('| --- | ---: | ---: | ---: | ---: |');
  for (const row of rows) {
    const delta = row.now - row.ref;
    lines.push(`| ${row.stage} | ${row.files.length} | ${fmt(row.now)} | ${fmt(row.ref)} | ${delta >= 0 ? '+' : ''}${fmt(delta)} |`);
  }
  lines.push(`| **Total (base demo path)** | | **${fmt(totals.now)}** | **${fmt(totals.ref)}** | **${totals.now - totals.ref >= 0 ? '+' : ''}${fmt(totals.now - totals.ref)}** |`);
  lines.push('');
  lines.push('## Files');
  lines.push('');
  lines.push('| Stage | File | Now | Ref | Delta |');
  lines.push('| --- | --- | ---: | ---: | ---: |');
  for (const row of rows) {
    for (const file of row.files) {
      const nowText = file.now === null ? '—' : fmt(file.now);
      const refText = file.ref === null ? '—' : fmt(file.ref);
      const delta = (file.now || 0) - (file.ref || 0);
      const deltaText = !file.inNow ? 'dropped' : !file.inRef ? 'new' : `${delta >= 0 ? '+' : ''}${fmt(delta)}`;
      lines.push(`| ${row.stage.split(' ')[0]} | \`${file.path}\` | ${nowText} | ${refText} | ${deltaText} |`);
    }
  }
  lines.push('');
  lines.push('## Optional skills (added only when the section needs them)');
  lines.push('');
  lines.push('| Skill | Now | Ref | Delta |');
  lines.push('| --- | ---: | ---: | ---: |');
  for (const item of optional) {
    const delta = item.now - item.ref;
    lines.push(`| ${item.name} | ${fmt(item.now)} | ${fmt(item.ref)} | ${delta >= 0 ? '+' : ''}${fmt(delta)} |`);
  }
  lines.push('');
  lines.push('## Per-widget convention files (`references/widgets/`, read only for widget types used)');
  lines.push('');
  lines.push('| Widget | File | Now | Ref |');
  lines.push('| --- | --- | ---: | ---: |');
  for (const item of widgetFiles) {
    lines.push(`| ${item.name} | \`${item.path}\` | ${item.now === null ? '—' : fmt(item.now)} | ${item.ref === null ? '—' : fmt(item.ref)} |`);
  }
  lines.push('');
  console.log(lines.join('\n'));
  if (maxBudget !== null && totals.now > maxBudget) {
    console.error(`BUDGET EXCEEDED: base demo path ${fmt(totals.now)} > cap ${fmt(maxBudget)} tokens (+${fmt(totals.now - maxBudget)}).`);
    process.exit(1);
  }
}

main();
