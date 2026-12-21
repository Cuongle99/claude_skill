import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assetsCommand } from '../scripts/commands/assets.mjs';

function makeShop(scssEntry, outputCss, extraAssets = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-assets-'));
  fs.mkdirSync(path.join(dir, 'themes', 'demo_theme', '_dev', 'profiles'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'themes', 'demo_theme', 'assets', 'profiles'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'modules', 'leoelements'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'themes', 'demo_theme', '_dev', 'front.scss'), '// theme entry\n');
  fs.writeFileSync(path.join(dir, 'themes', 'demo_theme', 'assets', 'front.css'), '/* built */\n');
  fs.writeFileSync(path.join(dir, 'modules', 'leoelements', 'front.scss'), '// module file\n');
  const raw = {
    schemaVersion: 1,
    theme: 'demo_theme',
    baseUrl: 'https://shop.example.test/',
    assets: {
      scssEntry,
      outputCss,
      build: { cwd: '.', command: process.execPath, args: ['-e', ''] },
      ...extraAssets,
    },
  };
  const configPath = path.join(dir, '.leo-ui-kit.json');
  fs.writeFileSync(configPath, JSON.stringify(raw));
  return { dir, configPath };
}

async function captureJson(fn) {
  const logs = [];
  const original = console.log;
  console.log = (...args) => logs.push(args.join(' '));
  try {
    const code = await fn();
    const last = logs[logs.length - 1];
    return { code, json: last ? JSON.parse(last) : null };
  } finally {
    console.log = original;
  }
}

test('assets build dry-run accepts SCSS entry and output inside the selected theme', async () => {
  const { dir, configPath } = makeShop(
    'themes/demo_theme/_dev/front.scss',
    'themes/demo_theme/assets/front.css',
  );
  const code = await assetsCommand(['build'], { config: configPath, 'dry-run': true }, { startDir: dir, json: true });
  assert.equal(code, 0);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('assets build refuses an SCSS entry outside the selected theme', async () => {
  const { dir, configPath } = makeShop(
    'modules/leoelements/front.scss',
    'themes/demo_theme/assets/front.css',
  );
  await assert.rejects(
    () => assetsCommand(['build'], { config: configPath, 'dry-run': true }, { startDir: dir, json: true }),
    /outside the selected theme directory/,
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('assets build refuses a compiled CSS path outside the selected theme', async () => {
  const { dir, configPath } = makeShop(
    'themes/demo_theme/_dev/front.scss',
    'themes/demo_theme_old/assets/front.css',
  );
  await assert.rejects(
    () => assetsCommand(['build'], { config: configPath, 'dry-run': true }, { startDir: dir, json: true }),
    /outside the selected theme directory/,
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('assets build --profile-key targets the profile SCSS/CSS files inside the theme', async () => {
  const { dir, configPath } = makeShop(
    'themes/demo_theme/_dev/front.scss',
    'themes/demo_theme/assets/front.css',
    {
      build: {
        cwd: '.',
        command: process.execPath,
        args: [
          '-e',
          '',
          'themes/demo_theme/_dev/front.scss',
          'themes/demo_theme/assets/front.css',
        ],
      },
    },
  );
  const { code, json } = await captureJson(() =>
    assetsCommand(
      ['build'],
      { config: configPath, 'profile-key': 'profile123', 'dry-run': true },
      { startDir: dir, json: true },
    ),
  );
  assert.equal(code, 0);
  assert.equal(json.profileScoped, true);
  assert.equal(json.profileKey, 'profile123');
  assert.equal(json.scssEntry, path.join(dir, 'themes', 'demo_theme', '_dev', 'profiles', 'profile123.scss'));
  assert.equal(json.outputCss, path.join(dir, 'themes', 'demo_theme', 'assets', 'profiles', 'profile123.css'));
  assert.equal(json.willCreateScss, true);
  assert.equal(fs.existsSync(json.scssEntry), false, 'dry-run must not create the profile SCSS file');
  assert.ok(json.command.includes('profiles/profile123.css'), 'build command must be rewritten to the profile output');
  assert.ok(json.command.includes('profiles/profile123.scss'), 'build command must be rewritten to the profile entry');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('assets build --run resolves the target profile from the run blueprint and runtime snapshot', async () => {
  const { dir, configPath } = makeShop(
    'themes/demo_theme/_dev/front.scss',
    'themes/demo_theme/assets/front.css',
  );
  const runDir = path.join(dir, 'tmp', 'leo-ui-kit', 'runs', 'run-demo');
  fs.mkdirSync(runDir, { recursive: true });
  fs.writeFileSync(path.join(runDir, 'blueprint.json'), JSON.stringify({ target: { profileId: 5 } }));
  fs.writeFileSync(
    path.join(runDir, 'runtime.json'),
    JSON.stringify({ profiles: [{ id: 5, name: 'Home 5', profileKey: 'profile555' }] }),
  );
  const { code, json } = await captureJson(() =>
    assetsCommand(['build'], { config: configPath, run: 'run-demo', 'dry-run': true }, { startDir: dir, json: true }),
  );
  assert.equal(code, 0);
  assert.equal(json.profileScoped, true);
  assert.equal(json.profileKey, 'profile555');
  assert.equal(json.profileName, 'Home 5');
  assert.equal(json.outputCss, path.join(dir, 'themes', 'demo_theme', 'assets', 'profiles', 'profile555.css'));

  const globalRun = await captureJson(() =>
    assetsCommand(
      ['build'],
      { config: configPath, run: 'run-demo', 'dry-run': true, global: true },
      { startDir: dir, json: true },
    ),
  );
  assert.equal(globalRun.json.profileScoped, false);
  assert.equal(globalRun.json.outputCss, path.join(dir, 'themes', 'demo_theme', 'assets', 'front.css'));
  fs.rmSync(dir, { recursive: true, force: true });
});

test('assets build refuses profile SCSS templates outside the selected theme', async () => {
  const { dir, configPath } = makeShop(
    'themes/demo_theme/_dev/front.scss',
    'themes/demo_theme/assets/front.css',
    { profileScssEntry: 'modules/leoelements/{profileKey}.scss' },
  );
  await assert.rejects(
    () =>
      assetsCommand(
        ['build'],
        { config: configPath, 'profile-key': 'profile123', 'dry-run': true },
        { startDir: dir, json: true },
      ),
    /outside the selected theme directory/,
  );
  fs.rmSync(dir, { recursive: true, force: true });
});

test('assets build --profile-key creates a missing profile SCSS and compiles the profile CSS', async () => {
  const { dir, configPath } = makeShop(
    'themes/demo_theme/_dev/front.scss',
    'themes/demo_theme/assets/front.css',
    {
      build: {
        cwd: '.',
        command: process.execPath,
        args: [
          '-e',
          'const fs=require("fs"); fs.writeFileSync(process.argv[1], ".lp-test{color:red}");',
          'themes/demo_theme/assets/front.css',
        ],
      },
    },
  );
  const { code, json } = await captureJson(() =>
    assetsCommand(
      ['build'],
      { config: configPath, 'profile-key': 'profile789', selector: '.lp-test' },
      { startDir: dir, json: true },
    ),
  );
  assert.equal(code, 0);
  assert.equal(json.profileScoped, true);
  assert.equal(json.createdScss, true);
  assert.equal(json.selectorPresent, true);
  const profileScss = path.join(dir, 'themes', 'demo_theme', '_dev', 'profiles', 'profile789.scss');
  const profileCss = path.join(dir, 'themes', 'demo_theme', 'assets', 'profiles', 'profile789.css');
  assert.ok(fs.existsSync(profileScss));
  assert.match(fs.readFileSync(profileScss, 'utf8'), /@import "theme_variables";/);
  assert.ok(fs.existsSync(profileCss));
  assert.match(fs.readFileSync(profileCss, 'utf8'), /\.lp-test\{color:red\}/);
  fs.rmSync(dir, { recursive: true, force: true });
});
