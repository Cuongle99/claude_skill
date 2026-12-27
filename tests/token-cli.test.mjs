import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { compactSchema, queryWidgetSchema } from '../scripts/commands/widgets.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cli = path.resolve(__dirname, '..', 'scripts', 'leo.mjs');

test('compactSchema strips verbose metadata and queryWidgetSchema filters by keys/search', () => {
  const full = {
    heading: {
      registered: true,
      editable: true,
      kind: 'widget',
      controlKeys: ['title', 'title_color', 'padding'],
      controls: {
        title: { type: 'text', label: 'Heading Text', description: 'Long verbose text...', default: 'Hello', separator: 'before' },
        title_color: { type: 'color', label: 'Text Color', default: '', selectors: { '{{WRAPPER}}': 'color: {{VALUE}}' } },
        padding: { type: 'dimensions', label: 'Padding', options: { px: 'PX', rem: 'REM' } },
      },
    },
  };
  const compact = compactSchema(full);
  assert.equal(compact.heading.controls.title.label, undefined);
  assert.equal(compact.heading.controls.title.description, undefined);
  assert.equal(compact.heading.controls.title.default, 'Hello');
  assert.deepEqual(compact.heading.controls.padding.options, { px: 'PX', rem: 'REM' });

  const byKey = queryWidgetSchema({ schema: full }, { type: 'heading', keys: ['title_color'] });
  assert.equal(byKey.matchedCount, 1);
  assert.equal(byKey.totalControls, 3);
  assert.ok(byKey.controls.title_color.selectors);

  const bySearch = queryWidgetSchema({ schema: full }, { type: 'heading', search: 'pad' });
  assert.equal(bySearch.matchedCount, 1);
  assert.ok(bySearch.controls.padding);
});

test('CLI qa report --section returns only the requested slice', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-qa-section-'));
  try {
    const configPath = path.join(dir, '.leo-ui-kit.json');
    fs.writeFileSync(configPath, JSON.stringify({ schemaVersion: 1, theme: 'demo_theme', baseUrl: 'https://example.test/' }));
    const reportPath = path.join(dir, 'qa-report.json');
    fs.writeFileSync(reportPath, JSON.stringify({
      schemaVersion: 2,
      mode: 'full',
      verified: false,
      match100: false,
      withinTolerance: false,
      summary: { status: 'FAIL', technical: 'FAIL', fidelity: 'FAIL', issues: 1, blockers: 1, warnings: 1 },
      issues: [{ viewport: 'desktop', code: 'bad_link', message: 'broken' }],
      warnings: [{ viewport: 'desktop', code: 'baseline_scrollbar_mismatch', message: '15px' }],
      fidelity: { blockers: [{ viewport: 'desktop', code: 'no_baseline', message: 'missing' }], acceptedExceptions: [] },
      hugeExtraBlob: 'x'.repeat(50000),
    }));
    const res = spawnSync(process.execPath, [cli, 'qa', 'report', '--report', reportPath, '--section', 'issues', '--config', configPath, '--json'], {
      cwd: dir,
      encoding: 'utf8',
    });
    assert.equal(res.status, 2);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.length, 1);
    assert.equal(parsed[0].code, 'bad_link');
    assert.ok(res.stdout.length < 300);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
