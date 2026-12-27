import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { stateCommand } from '../scripts/commands/state.mjs';

function makeProject() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-state-guard-'));
  fs.writeFileSync(path.join(dir, '.leo-ui-kit.json'), JSON.stringify({ schemaVersion: 1, theme: 'demo_theme' }));
  return dir;
}

function writeReport(dir, runId, report) {
  const qaDir = path.join(dir, 'tmp', 'leo-ui-kit', 'runs', runId, 'qa');
  fs.mkdirSync(qaDir, { recursive: true });
  fs.writeFileSync(path.join(qaDir, 'qa-report.json'), JSON.stringify(report, null, 2));
}

test('spec_ready and blueprint_ready active sections are locked against accidental section switching', () => {
  for (const status of ['spec_ready', 'blueprint_ready']) {
    const dir = makeProject();
    try {
      const context = { startDir: dir, json: true };
      const section = { run: 'run-1', slug: 'section-one', hook: 'displayHome', 'source-type': 'demo' };

      // Reach the target status through the normal same-section flow (no --allow-new needed).
      assert.equal(stateCommand(['set'], { ...section, status: 'spec_ready' }, context), 0);
      if (status === 'blueprint_ready') {
        assert.equal(stateCommand(['set'], { ...section, status: 'blueprint_ready' }, context), 0);
      }
      const state = JSON.parse(fs.readFileSync(path.join(dir, 'tmp', 'leo-ui-kit', 'state.json'), 'utf8'));
      assert.equal(state.activeSection.status, status);

      // Starting a different run/slug is rejected unless --allow-new is explicit.
      assert.throws(
        () => stateCommand(['set'], { ...section, run: 'run-2', slug: 'section-two', status: 'spec_ready' }, context),
        new RegExp(`Active section "section-one" is ${status}.*--allow-new`, 'i'),
      );

      // Explicit --allow-new still allows switching away.
      assert.equal(stateCommand(['set'], { ...section, run: 'run-2', slug: 'section-two', status: 'spec_ready', 'allow-new': true }, context), 0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('awaiting_user is rejected unless the run has a verified PASS / PASS_WITH_EXCEPTIONS QA report', () => {
  const dir = makeProject();
  try {
    const args = { status: 'awaiting_user', slug: 'demo-section', hook: 'displayHome', run: 'run-1', 'source-type': 'demo' };
    const context = { startDir: dir, json: true };
    assert.throws(() => stateCommand(['set'], args, context), /no QA report found/i);

    // Legacy report (no full-mode verification fields) cannot be accepted.
    writeReport(dir, 'run-1', { schemaVersion: 1, ok: true, summary: { status: 'PASS' } });
    assert.throws(() => stateCommand(['set'], args, context), /Cannot set status awaiting_user/i);

    // Missing baseline / technical-only report cannot be accepted.
    writeReport(dir, 'run-1', { schemaVersion: 2, mode: 'technical-only', verified: false, summary: { status: 'NOT_VERIFIED', technical: 'PASS', fidelity: 'NOT_VERIFIED' }, fidelity: { blockers: [{ code: 'no_baseline_supplied' }] } });
    assert.throws(() => stateCommand(['set'], args, context), /NOT_VERIFIED/i);

    // Wrong viewport / missing section blockers cannot be accepted.
    writeReport(dir, 'run-1', { schemaVersion: 2, mode: 'full', verified: false, summary: { status: 'NOT_VERIFIED', technical: 'PASS', fidelity: 'NOT_VERIFIED' }, fidelity: { blockers: [{ code: 'viewport_size_mismatch' }] } });
    assert.throws(() => stateCommand(['set'], args, context), /viewport_size_mismatch/i);

    // Verified PASS report is accepted.
    writeReport(dir, 'run-1', { schemaVersion: 2, mode: 'full', verified: true, match100: true, summary: { status: 'PASS', technical: 'PASS', fidelity: 'PASS' } });
    const code = stateCommand(['set'], args, context);
    assert.equal(code, 0);
    const state = JSON.parse(fs.readFileSync(path.join(dir, 'tmp', 'leo-ui-kit', 'state.json'), 'utf8'));
    assert.equal(state.activeSection.status, 'awaiting_user');

    // User-approved exceptions (PASS_WITH_EXCEPTIONS) are allowed, never reported as 100%.
    fs.rmSync(path.join(dir, 'tmp'), { recursive: true, force: true });
    writeReport(dir, 'run-2', { schemaVersion: 2, mode: 'full', verified: true, match100: false, summary: { status: 'PASS_WITH_EXCEPTIONS', technical: 'PASS', fidelity: 'PASS_WITH_EXCEPTIONS' } });
    const code2 = stateCommand(['set'], { ...args, run: 'run-2', 'allow-new': true, status: 'awaiting_user', slug: 'demo-section-2' }, context);
    assert.equal(code2, 0);

    // Verified layout tolerance (PASS_WITHIN_TOLERANCE) is allowed but never MATCH 100%.
    fs.rmSync(path.join(dir, 'tmp'), { recursive: true, force: true });
    writeReport(dir, 'run-3', { schemaVersion: 2, mode: 'full', verified: true, match100: false, withinTolerance: true, summary: { status: 'PASS_WITHIN_TOLERANCE', technical: 'PASS', fidelity: 'WITHIN_TOLERANCE' } });
    const code3 = stateCommand(['set'], { ...args, run: 'run-3', 'allow-new': true, status: 'awaiting_user', slug: 'demo-section-3' }, context);
    assert.equal(code3, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('state approve --override-qa requires explicit user message and records approved_with_override', () => {
  const dir = makeProject();
  try {
    const context = { startDir: dir, json: true };
    const section = { run: 'run-ovr', slug: 'header-ovr', hook: 'displayTop', 'source-type': 'demo' };

    assert.equal(stateCommand(['set'], { ...section, status: 'spec_ready' }, context), 0);
    assert.throws(() => stateCommand(['approve'], { 'override-qa': true, 'user-message': 'duyệt section' }, context), /built, qa_failed or awaiting_user/i);
    assert.throws(() => stateCommand(['set'], { ...section, status: 'approved_with_override' }, context), /Use state approve/i);

    assert.equal(stateCommand(['set'], { ...section, status: 'qa_failed' }, context), 0);
    assert.throws(() => stateCommand(['approve'], {}, context), /override-qa/i);
    assert.throws(() => stateCommand(['approve'], { 'override-qa': true }, context), /user-message/i);
    assert.throws(() => stateCommand(['approve'], { 'override-qa': true, 'user-message': '   ' }, context), /user-message/i);

    assert.equal(stateCommand(['approve'], { 'override-qa': true, 'user-message': 'duyệt section' }, context), 0);
    const state = JSON.parse(fs.readFileSync(path.join(dir, 'tmp', 'leo-ui-kit', 'state.json'), 'utf8'));
    assert.equal(state.activeSection, null);
    assert.equal(state.history.length, 1);
    assert.equal(state.history[0].status, 'approved_with_override');
    assert.equal(state.history[0].previousStatus, 'qa_failed');
    assert.equal(state.history[0].overrideQa, true);
    assert.equal(state.history[0].userMessage, 'duyệt section');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
