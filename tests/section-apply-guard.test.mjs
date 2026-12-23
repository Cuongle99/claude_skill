import assert from 'node:assert/strict';
import test from 'node:test';
import { sectionCommand } from '../scripts/commands/section.mjs';

test('section apply rejects --no-validate instead of bypassing the validator', () => {
  assert.throws(
    () => sectionCommand(['apply'], { plan: 'blueprint.json', 'no-validate': true }, { startDir: process.cwd(), json: true }),
    /--no-validate is not supported/,
  );
  assert.throws(
    () => sectionCommand(['apply'], { plan: 'blueprint.json', 'no-validate': '1' }, { startDir: process.cwd(), json: true }),
    /--no-validate is not supported/,
  );
});
