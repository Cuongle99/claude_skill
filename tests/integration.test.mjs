import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const pluginRoot = path.resolve(__dirname, '..');
const cli = path.join(pluginRoot, 'scripts', 'leo.mjs');
const repoRoot = path.resolve(pluginRoot, '..', '..');
const enabled = process.env.LEO_INTEGRATION === '1' && fs.existsSync(path.join(repoRoot, 'config', 'config.inc.php'));

function run(args, options = {}) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: options.cwd || repoRoot,
    encoding: 'utf8',
    timeout: options.timeout || 180000,
    env: { ...process.env, ...(options.env || {}) },
  });
  let json = null;
  try {
    json = JSON.parse(result.stdout);
  } catch {
    // not all commands print pure JSON
  }
  return { ...result, json };
}

test('read-only integration on the configured PrestaShop repo', { skip: !enabled, timeout: 300000 }, () => {
  const work = path.join(repoRoot, 'tmp', 'leo-ui-kit', 'integration-test');
  fs.mkdirSync(work, { recursive: true });

  const doctor = run(['setup', 'doctor', '--json']);
  assert.equal(doctor.status, 0, doctor.stderr || doctor.stdout);

  const snap1 = run(['runtime', 'snapshot', '--json']);
  assert.equal(snap1.status, 0, snap1.stderr);
  const runtime = snap1.json.data;
  assert.ok(runtime.shop.id >= 1);
  assert.ok(runtime.language.defaultId >= 1);
  assert.ok(runtime.profiles.length >= 1);
  assert.ok(runtime.widgets.types.length > 0);
  assert.equal(runtime.widgets.error, null);

  // Snapshot is read-only: a second snapshot has identical content hashes and the same fingerprint.
  const snap2 = run(['runtime', 'snapshot', '--json']);
  assert.equal(snap2.status, 0, snap2.stderr);
  assert.equal(snap2.json.data.snapshotHash, runtime.snapshotHash);
  assert.deepEqual(snap2.json.data.contents.map((c) => c.contentHash), runtime.contents.map((c) => c.contentHash));

  // Build a valid single-section blueprint from live runtime and dry-run it (no writes).
  const profile = runtime.profiles.find((p) => p.hooks.displayFooter) || runtime.profiles[0];
  const hook = profile.hooks.displayFooter ? 'displayFooter' : Object.keys(profile.hooks)[0];
  const mapping = profile.hooks[hook];
  const content = runtime.contents.find((c) => c.id === mapping.contentId);
  assert.ok(content, 'target content exists');
  const sectionId = `it-dry-${Date.now()}`;
  const blueprint = {
    schemaVersion: 1,
    runId: 'integration-test',
    sectionSlug: 'integration-dry-run',
    designSource: { type: 'demo', hosts: ['demo.example.com'] },
    target: {
      profileId: profile.id,
      shopId: runtime.shop.id,
      idLang: runtime.language.defaultId,
      language: 'default',
      hook,
      contentId: content.id,
      contentKey: content.contentKey,
      mode: 'append',
      baseContentHash: content.contentHash,
    },
    section: {
      id: sectionId,
      elType: 'section',
      isInner: false,
      settings: { _title: 'Integration dry run', layout: 'boxed', css_classes: 'it-dry-section' },
      elements: [{
        id: `${sectionId}-col`,
        elType: 'column',
        isInner: false,
        settings: { _column_size: 100 },
        elements: [{
          id: `${sectionId}-heading`,
          elType: 'widget',
          widgetType: 'heading',
          settings: { title: 'Integration dry run heading', header_size: 'h2', align: 'center', _css_classes: 'it-dry-heading' },
          elements: [],
        }],
      }],
    },
    decisions: { approvedTemplateKeys: [] },
  };
  const blueprintPath = path.join(work, 'blueprint.json');
  fs.writeFileSync(blueprintPath, JSON.stringify(blueprint, null, 2));
  const validate = run(['validate', '--blueprint', blueprintPath, '--json']);
  assert.equal(validate.status, 0, validate.stdout || validate.stderr);
  assert.equal(validate.json.ok, true);
  const dryRun = run(['section', 'apply', '--plan', blueprintPath, '--json']);
  assert.equal(dryRun.status, 0, dryRun.stderr || dryRun.stdout);
  assert.equal(dryRun.json.result.dryRun, true);
  assert.equal(dryRun.json.result.afterCount, content.sectionCount + 1);
  assert.equal(dryRun.json.result.changedIndexes.length, 1);
  const snap3 = run(['runtime', 'snapshot', '--json']);
  assert.equal(snap3.json.data.contents.find((c) => c.id === content.id).contentHash, content.contentHash, 'dry-run must not change content');

  // Reference capture + QA comparison on a local fixture (real browser).
  const refDir = path.join(work, 'ref');
  fs.rmSync(refDir, { recursive: true, force: true });
  const fixture = path.join(pluginRoot, 'tests', 'fixtures', 'demo-site.html');
  const capture = run(['reference', 'capture', '--html', fixture, '--slug', 'it-fixture', '--out', refDir, '--viewports', 'desktop=1920x1080,mobile=390x844', '--json']);
  assert.equal(capture.status, 0, capture.stderr || capture.stdout);
  const baseline = JSON.parse(fs.readFileSync(path.join(refDir, 'reference.json'), 'utf8'));
  assert.equal(baseline.viewports.length, 2);
  const desktop = baseline.viewports.find((v) => v.name === 'desktop');
  assert.ok(desktop.sections.length >= 3);
  assert.ok(fs.existsSync(path.join(refDir, desktop.screenshot.relativePath)));
  const hero = desktop.sections.find((s) => s.classes.includes('hero')) || desktop.sections[1];
  const qaOut = path.join(work, 'qa');
  fs.rmSync(qaOut, { recursive: true, force: true });
  const qa = run(['qa', 'run', '--html', fixture, '--selector', 'section.hero', '--reference', path.join(refDir, 'reference.json'), '--ref-section', String(hero.index), '--viewports', 'desktop=1920x1080,mobile=390x844', '--out', qaOut, '--json']);
  assert.equal(qa.status, 0, qa.stderr || qa.stdout.slice(-2000));
  assert.equal(qa.json.report.summary.status, 'PASS');
  const qaHtml = fs.readFileSync(path.join(qaOut, 'qa-report.html'), 'utf8');
  assert.match(qaHtml, /Reference baseline section/);

  // Real listing commands.
  const products = run(['products', 'list', '--json']);
  assert.equal(products.status, 0, products.stderr);
  assert.ok(products.json.templates.length >= 1);
  const modules = run(['modules', 'inspect', '--json']);
  assert.equal(modules.status, 0, modules.stderr);
  assert.equal(modules.json.menu.available, true);
  const docs = run(['docs', 'audit', '--json']);
  assert.ok([0, 2].includes(docs.status), docs.stderr);
  assert.ok(docs.json && Array.isArray(docs.json.issues));
});
