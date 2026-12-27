import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadConfig, workspacePaths } from '../scripts/lib/config.mjs';
import {
  diffCssDeclarations,
  ensureScssBaseline,
  matchingControlKeys,
  parseCss,
  runScssAudit,
} from '../scripts/lib/scss-audit.mjs';
import { assetsCommand } from '../scripts/commands/assets.mjs';
import { stateCommand } from '../scripts/commands/state.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cli = path.resolve(__dirname, '..', 'scripts', 'leo.mjs');

function headingSchema(extraControls = {}) {
  return {
    schema: {
      section: {
        registered: true,
        controls: {
          css_classes: { name: 'css_classes', type: 'text' },
        },
        controlKeys: ['css_classes'],
      },
      column: {
        registered: true,
        controls: {
          css_classes: { name: 'css_classes', type: 'text' },
        },
        controlKeys: ['css_classes'],
      },
      heading: {
        registered: true,
        editable: true,
        controls: {
          _css_classes: { name: '_css_classes', type: 'text' },
          title: { name: 'title', type: 'text' },
          color: { name: 'color', type: 'color' },
          color_hover: { name: 'color_hover', type: 'color' },
          font_size: { name: 'font_size', type: 'slider' },
          font_size_mobile: { name: 'font_size_mobile', type: 'slider' },
          ...extraControls,
        },
        controlKeys: ['_css_classes', 'title', 'color', 'color_hover', 'font_size', 'font_size_mobile', ...Object.keys(extraControls)],
      },
    },
  };
}

function makeProject({
  frontCss = '/* base */\n.base { color: #000; }\n',
  themeCss = '/* base */\n.base-theme { color: #000; }\n',
  profileCss = '/* base */\n.base-profile { color: #000; }\n',
  styleGaps = [],
  schema = headingSchema(),
} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leo-ui-kit-scss-audit-'));
  const raw = {
    schemaVersion: 1,
    theme: 'demo_theme',
    baseUrl: 'https://shop.example.test/',
    workspaceDir: 'tmp/leo-ui-kit',
    assets: {
      scssEntry: 'themes/demo_theme/_dev/front.scss',
      outputCss: 'themes/demo_theme/assets/front.css',
      themeScssEntry: 'themes/demo_theme/_dev/theme.scss',
      themeOutputCss: 'themes/demo_theme/assets/theme.css',
      profileScssEntry: 'themes/demo_theme/_dev/profiles/{profileKey}.scss',
      profileOutputCss: 'themes/demo_theme/assets/profiles/{profileKey}.css',
      build: { cwd: '.', command: process.execPath, args: ['-e', ''] },
    },
  };
  const configPath = path.join(dir, '.leo-ui-kit.json');
  fs.writeFileSync(configPath, JSON.stringify(raw, null, 2));
  const files = {
    'themes/demo_theme/_dev/front.scss': '.base { color: #000; }\n',
    'themes/demo_theme/_dev/theme.scss': '.base-theme { color: #000; }\n',
    'themes/demo_theme/_dev/profiles/profile123.scss': '.base-profile { color: #000; }\n',
    'themes/demo_theme/assets/front.css': frontCss,
    'themes/demo_theme/assets/theme.css': themeCss,
    'themes/demo_theme/assets/profiles/profile123.css': profileCss,
  };
  for (const [rel, content] of Object.entries(files)) {
    const file = path.join(dir, rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  }
  const runDir = path.join(dir, 'tmp', 'leo-ui-kit', 'runs', 'run-1');
  fs.mkdirSync(runDir, { recursive: true });
  const blueprint = {
    schemaVersion: 1,
    runId: 'run-1',
    sectionSlug: 'hero',
    target: { profileId: 5, profileKey: 'profile123', shopId: 1, idLang: 1, hook: 'displayHome', contentId: 1, contentKey: 'content1', baseContentHash: 'x'.repeat(64) },
    section: {
      id: 'hero-section',
      elType: 'section',
      isInner: false,
      settings: { css_classes: 'hero-section-gap' },
      elements: [{
        id: 'hero-col',
        elType: 'column',
        isInner: false,
        settings: { _column_size: 100, css_classes: 'hero-col-gap' },
        elements: [{
          id: 'hero-heading',
          elType: 'widget',
          widgetType: 'heading',
          settings: { title: 'Hello', _css_classes: 'hero-heading' },
          elements: [],
        }],
      }],
    },
    styleGaps,
  };
  fs.writeFileSync(path.join(runDir, 'blueprint.json'), JSON.stringify(blueprint, null, 2));
  fs.writeFileSync(path.join(runDir, 'widgets-schema.json'), JSON.stringify(schema, null, 2));
  fs.writeFileSync(path.join(runDir, 'runtime.json'), JSON.stringify({
    profiles: [{ id: 5, name: 'Home 5', profileKey: 'profile123' }],
    shop: { id: 1 },
    language: { defaultId: 1 },
    contents: [{ id: 1, contentKey: 'content1' }],
  }));
  const config = loadConfig({ configPath, start: dir });
  return {
    dir,
    configPath,
    config,
    runId: 'run-1',
    runDir,
    writeCss(rel, content) {
      const file = path.join(dir, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, content);
    },
    cleanup() {
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

function gapForHeading(overrides = {}) {
  return {
    class: 'hero-heading',
    target: 'hero-heading',
    properties: ['font-size', 'color', 'padding-top', 'letter-spacing'],
    reason: 'Heading needs a property Live Edit cannot express',
    controlsChecked: ['font_size', 'color'],
    ...overrides,
  };
}

test('parseCss and diffCssDeclarations detect added/modified declarations across media queries', () => {
  const base = `.a, .b { color: red; padding: 0 15px; }\n@media (max-width: 768px) { .a { font-size: 12px; content: "a;b"; } }`;
  const current = `.a, .b { color: blue; padding: 0 15px; }\n@media (max-width: 768px) { .a { font-size: 12px; } }\n.gap { margin-top: 0 !important; }`;
  const parsed = parseCss(current);
  assert.equal(parsed.errors.length, 0);
  const changes = diffCssDeclarations(base, current);
  const added = changes.find((d) => d.change === 'added' && d.selector === '.gap' && d.property === 'margin-top');
  assert.ok(added);
  assert.equal(added.important, true);
  const modifiedColor = changes.filter((d) => d.change === 'modified' && d.selector === '.a' && d.property === 'color');
  assert.equal(modifiedColor.length, 1);
  assert.equal(modifiedColor[0].previousValue, 'red');
  assert.equal(modifiedColor[0].value, 'blue');
});

test('matchingControlKeys covers responsive _tablet/_mobile and hover variants', () => {
  assert.deepEqual(matchingControlKeys('font-size', ['font_size_mobile']).matchedControls, ['font_size_mobile']);
  assert.deepEqual(matchingControlKeys('font-size', ['font_size_tablet', 'other']).matchedControls, ['font_size_tablet']);
  assert.deepEqual(matchingControlKeys('color', ['color_hover']).matchedControls, ['color_hover']);
  assert.deepEqual(matchingControlKeys('color', ['hover_color', 'background_color']).matchedControls, ['hover_color']);
  assert.equal(matchingControlKeys('clip-path', ['color']).mapped, false);
  assert.deepEqual(matchingControlKeys('letter-spacing', ['color', 'title']).matchedControls, []);
});

test('styleGap with a widget control matching the CSS property FAILs audit', () => {
  const project = makeProject({
    styleGaps: [gapForHeading({ controlsChecked: ['title'] })],
  });
  try {
    ensureScssBaseline(project.config, project.runId);
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '/* base */\n.hero-heading { font-size: 20px; }\n');
    const report = runScssAudit(project.config, project.runId);
    assert.equal(report.ok, false);
    assert.equal(report.status, 'FAIL');
    assert.equal(report.summary.changedDeclarations, 1);
    const decl = report.declarations[0];
    assert.equal(decl.target, 'profile');
    assert.equal(decl.state, 'fail');
    assert.equal(decl.code, 'control_available');
    assert.deepEqual(decl.matchedControls, ['font_size', 'font_size_mobile']);
    assert.equal(fs.existsSync(path.join(project.runDir, 'scss-audit.json')), true);
  } finally {
    project.cleanup();
  }
});

test('controlsChecked entry with exact control key + reason becomes WARNING, not FAIL', () => {
  const project = makeProject({
    styleGaps: [gapForHeading({
      controlsChecked: [
        { control: 'font_size', reason: 'font_size control is ignored by the active theme template' },
        { control: 'font_size_mobile', reason: 'mobile font size is not used by this theme template' },
      ],
    })],
  });
  try {
    ensureScssBaseline(project.config, project.runId);
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-heading { font-size: 20px; }\n');
    const report = runScssAudit(project.config, project.runId);
    assert.equal(report.ok, true, JSON.stringify(report.errors));
    assert.equal(report.status, 'PASS_WITH_WARNINGS');
    assert.equal(report.warnings.length, 1);
    assert.deepEqual(report.warnings[0].controls.map((c) => c.control), ['font_size', 'font_size_mobile']);
    assert.match(report.warnings[0].controls[0].reason, /ignored by the active theme template/);
  } finally {
    project.cleanup();
  }
});

test('responsive _mobile control variant still FAILs without a matching controlsChecked key', () => {
  const schema = {
    schema: {
      ...headingSchema().schema,
      heading: {
        registered: true,
        editable: true,
        controls: {
          _css_classes: { name: '_css_classes', type: 'text' },
          font_size_mobile: { name: 'font_size_mobile', type: 'slider' },
        },
        controlKeys: ['_css_classes', 'font_size_mobile'],
      },
    },
  };
  const project = makeProject({
    schema,
    styleGaps: [gapForHeading({ controlsChecked: ['font_size'] })],
  });
  try {
    ensureScssBaseline(project.config, project.runId);
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '@media (max-width: 767px) { .hero-heading { font-size: 18px; } }\n');
    const report = runScssAudit(project.config, project.runId);
    assert.equal(report.ok, false);
    assert.equal(report.declarations[0].code, 'control_available');
    assert.deepEqual(report.declarations[0].matchedControls, ['font_size_mobile']);
  } finally {
    project.cleanup();
  }
});

test('hover control variant is matched and property outside styleGap.properties / selector outside styleGap FAIL', () => {
  const schema = {
    schema: {
      ...headingSchema().schema,
      heading: {
        registered: true,
        editable: true,
        controls: {
          _css_classes: { name: '_css_classes', type: 'text' },
          hover_color: { name: 'hover_color', type: 'color' },
        },
        controlKeys: ['_css_classes', 'hover_color'],
      },
    },
  };
  const project = makeProject({ schema, styleGaps: [gapForHeading({ controlsChecked: [] })] });
  try {
    ensureScssBaseline(project.config, project.runId);
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', [
      '.hero-heading { color: #fff; }', // hover_color matches -> FAIL
      '.hero-heading { margin-left: 4px; }', // not in styleGap.properties -> FAIL
      '.not-a-gap { padding-top: 0; }', // selector not covered -> FAIL
    ].join('\n'));
    const report = runScssAudit(project.config, project.runId);
    assert.equal(report.ok, false);
    const byProp = (prop, selector) => report.declarations.find((d) => d.property === prop && d.selector === selector);
    assert.equal(byProp('color', '.hero-heading').code, 'control_available');
    assert.deepEqual(byProp('color', '.hero-heading').matchedControls, ['hover_color']);
    assert.equal(byProp('margin-left', '.hero-heading').code, 'property_not_in_stylegap');
    assert.equal(byProp('padding-top', '.not-a-gap').code, 'selector_not_in_stylegap');
  } finally {
    project.cleanup();
  }
});

test('property without mapping is reported as unmapped and never treated as passed', () => {
  const project = makeProject({
    styleGaps: [gapForHeading({ properties: ['clip-path'], controlsChecked: ['title'] })],
  });
  try {
    ensureScssBaseline(project.config, project.runId);
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-heading { clip-path: polygon(0 0, 100% 0, 100% 100%); }\n');
    const report = runScssAudit(project.config, project.runId);
    assert.equal(report.ok, false);
    assert.equal(report.declarations[0].state, 'unmapped');
    assert.equal(report.declarations[0].code, 'property_unmapped');
    assert.equal(report.unmapped.length, 1);
  } finally {
    project.cleanup();
  }
});

test('property with mapping but no matching control passes; theme.css and front.css changes are audited too', () => {
  const project = makeProject({
    styleGaps: [gapForHeading({ properties: ['letter-spacing'], controlsChecked: ['font_size'] })],
  });
  try {
    ensureScssBaseline(project.config, project.runId);
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-heading { letter-spacing: 0.2px; }\n');
    project.writeCss('themes/demo_theme/assets/theme.css', '.base-theme { color: #111; }\n');
    const report = runScssAudit(project.config, project.runId);
    assert.equal(report.ok, false, 'theme.css change outside a styleGap must fail');
    const themeDecl = report.declarations.find((d) => d.target === 'theme');
    assert.equal(themeDecl.code, 'selector_not_in_stylegap');
    const profileDecl = report.declarations.find((d) => d.target === 'profile');
    assert.equal(profileDecl.state, 'pass');
    assert.equal(profileDecl.code, 'no_matching_control');

    // Remove the theme change -> audit passes on the profile gap alone.
    project.writeCss('themes/demo_theme/assets/theme.css', '/* base */\n.base-theme { color: #000; }\n');
    const okReport = runScssAudit(project.config, project.runId);
    assert.equal(okReport.ok, true, JSON.stringify(okReport.errors));
    assert.equal(okReport.status, 'PASS');
  } finally {
    project.cleanup();
  }
});

test('assets build --run snapshots compiled CSS before running the build command', async () => {
  const project = makeProject({ frontCss: '/* base */\n.hero-heading { color: #000; }\n' });
  try {
    const raw = JSON.parse(fs.readFileSync(project.configPath, 'utf8'));
    raw.assets.build = {
      cwd: '.',
      command: process.execPath,
      args: [
        '-e',
        'const fs=require("fs"); fs.writeFileSync(process.argv[1], ".hero-heading{letter-spacing:1px}");',
        'themes/demo_theme/assets/front.css',
      ],
    };
    fs.writeFileSync(project.configPath, JSON.stringify(raw));
    const config = loadConfig({ configPath: project.configPath, start: project.dir });
    const logs = [];
    const original = console.log;
    console.log = (...args) => logs.push(args.join(' '));
    let code;
    try {
      code = await assetsCommand(['build'], { config: project.configPath, run: project.runId, json: true, global: true }, { startDir: project.dir, json: true });
    } finally {
      console.log = original;
    }
    assert.equal(code, 0);
    const baselineSnapshot = path.join(project.runDir, 'scss-baseline', 'front.css');
    assert.equal(fs.existsSync(baselineSnapshot), true);
    assert.match(fs.readFileSync(baselineSnapshot, 'utf8'), /^\/\* base \*\/\n\.hero-heading \{ color: #000; \}/);
    assert.equal(fs.readFileSync(path.join(project.dir, 'themes/demo_theme/assets/front.css'), 'utf8'), '.hero-heading{letter-spacing:1px}');
    assert.ok(config.paths.front || config.paths.outputCss);
  } finally {
    project.cleanup();
  }
});

test('CLI scss audit --run prints the report and uses exit code 2 on FAIL, 0 on PASS', () => {
  const project = makeProject({
    styleGaps: [gapForHeading({ properties: ['letter-spacing', 'font-size'], controlsChecked: ['font_size'] })],
  });
  try {
    ensureScssBaseline(project.config, project.runId);
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-heading { letter-spacing: 1px; }\n');
    const ok = spawnSync(process.execPath, [cli, 'scss', 'audit', '--run', project.runId, '--config', project.configPath, '--json'], {
      cwd: project.dir,
      encoding: 'utf8',
    });
    assert.equal(ok.status, 0, ok.stderr || ok.stdout);
    const okJson = JSON.parse(ok.stdout);
    assert.equal(okJson.report.ok, true);
    assert.equal(okJson.report.declarations, undefined, 'default --json output should omit full declarations[]');
    assert.equal(okJson.report.summary.pass, 1);
    assert.ok(okJson.report.reportPath);

    const okFull = spawnSync(process.execPath, [cli, 'scss', 'audit', '--run', project.runId, '--config', project.configPath, '--json', '--full'], {
      cwd: project.dir,
      encoding: 'utf8',
    });
    assert.equal(okFull.status, 0, okFull.stderr || okFull.stdout);
    assert.equal(JSON.parse(okFull.stdout).report.declarations[0].code, 'no_matching_control');

    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-heading { font-size: 20px; }\n');
    const fail = spawnSync(process.execPath, [cli, 'scss', 'audit', '--run', project.runId, '--config', project.configPath], {
      cwd: project.dir,
      encoding: 'utf8',
    });
    assert.equal(fail.status, 2, fail.stderr || fail.stdout);
    assert.match(fail.stdout, /SCSS audit FAIL/);
    assert.match(fail.stdout, /control_available/);
    assert.match(fail.stdout, /font_size/);
  } finally {
    project.cleanup();
  }
});

function writeVerifiedQaReport(runDir, status = 'PASS') {
  const qaDir = path.join(runDir, 'qa');
  fs.mkdirSync(qaDir, { recursive: true });
  fs.writeFileSync(path.join(qaDir, 'qa-report.json'), JSON.stringify({
    schemaVersion: 2,
    mode: 'full',
    verified: true,
    match100: status === 'PASS',
    summary: { status, technical: 'PASS', fidelity: status === 'PASS' ? 'PASS' : 'PASS_WITH_EXCEPTIONS' },
    fidelity: { blockers: [] },
  }, null, 2));
}

test('state awaiting_user is rejected until scss audit passes on the latest compiled CSS', () => {
  const project = makeProject({ styleGaps: [gapForHeading({})] });
  try {
    writeVerifiedQaReport(project.runDir, 'PASS');
    ensureScssBaseline(project.config, project.runId);
    // SCSS/CSS changed under a styleGap with a usable control -> audit FAIL.
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-heading { font-size: 20px; }\n');
    assert.equal(fs.existsSync(path.join(project.runDir, 'scss-audit.json')), false);

    const args = {
      status: 'awaiting_user',
      slug: 'hero',
      hook: 'displayHome',
      run: project.runId,
      'source-type': 'demo',
    };
    const context = { startDir: project.dir, json: true };
    assert.throws(
      () => stateCommand(['set'], args, context),
      /scss audit/i,
    );

    // Audit fails due to control_available -> awaiting_user still rejected.
    const failed = runScssAudit(project.config, project.runId);
    assert.equal(failed.ok, false);
    assert.throws(
      () => stateCommand(['set'], args, context),
      /scss audit/i,
    );

    // Fix the CSS signature to a gap property without a matching control -> audit passes.
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-heading { letter-spacing: 1px; }\n');
    const passed = runScssAudit(project.config, project.runId);
    assert.equal(passed.ok, true, JSON.stringify(passed.errors));
    const code = stateCommand(['set'], args, context);
    assert.equal(code, 0);
    const state = JSON.parse(fs.readFileSync(path.join(project.dir, 'tmp', 'leo-ui-kit', 'state.json'), 'utf8'));
    assert.equal(state.activeSection.status, 'awaiting_user');

    // Changing compiled CSS after the audit makes the audit stale -> rejected.
    fs.rmSync(path.join(project.dir, 'tmp', 'leo-ui-kit', 'state.json'), { force: true });
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-heading { letter-spacing: 2px; }\n');
    assert.throws(
      () => stateCommand(['set'], args, context),
      /after the scss audit report|rerun|scss audit/i,
    );
  assert.ok(workspacePaths(project.config, project.runId).run);
  } finally {
    project.cleanup();
  }
});

test('matchingControlKeys excludes unrelated widget controls and maps animation / text-box properties', () => {
  assert.deepEqual(matchingControlKeys('display', ['slides_to_show_tablet', 'inner_slider_slides_to_show_mobile', 'hide_desktop']).matchedControls, ['hide_desktop']);
  assert.deepEqual(matchingControlKeys('transform', ['title_typography_text_transform', 'sub_title_typography_text_transform']).matchedControls, []);
  assert.deepEqual(matchingControlKeys('height', ['shape_divider_top_height', 'shape_divider_bottom_height', 'title_typography_line_height', 'custom_height']).matchedControls, ['custom_height']);
  assert.deepEqual(matchingControlKeys('position', ['background_gradient_position', 'column_position', 'content_position', '_position']).matchedControls, ['_position']);
  assert.deepEqual(matchingControlKeys('width', ['background_bg_width', 'background_bg_width_tablet', 'content_width']).matchedControls, ['content_width']);
  assert.deepEqual(matchingControlKeys('row-gap', ['title_typography_letter_spacing', 'sub_title_typography_letter_spacing', 'spacing']).matchedControls, ['spacing']);
  assert.equal(matchingControlKeys('animation', ['color']).mapped, true);
  assert.deepEqual(matchingControlKeys('animation', ['color']).matchedControls, []);
  assert.equal(matchingControlKeys('text-box-trim', []).mapped, true);
});

test('inner/module descendant selectors pass as inner_dom_selector while direct/elementor selectors stay strict', () => {
  const project = makeProject({
    styleGaps: [gapForHeading({ properties: ['font-size', 'padding-top', 'animation'], controlsChecked: [] })],
  });
  try {
    ensureScssBaseline(project.config, project.runId);
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', [
      '.hero-heading .slick-slide { padding-top: 10px; }',
      '.hero-heading img { animation: spin 7s linear infinite; }',
      '.hero-heading .elementor-heading-title { font-size: 20px; }',
    ].join('\n'));
    const report = runScssAudit(project.config, project.runId);
    assert.equal(report.ok, false);
    const bySel = (sel, prop) => report.declarations.find((d) => d.selector === sel && d.property === prop);
    assert.equal(bySel('.hero-heading img', 'animation').state, 'pass');
    assert.equal(bySel('.hero-heading img', 'animation').code, 'no_matching_control');
    assert.equal(bySel('.hero-heading .elementor-heading-title', 'font-size').state, 'fail');
    assert.equal(bySel('.hero-heading .elementor-heading-title', 'font-size').code, 'control_available');
  } finally {
    project.cleanup();
  }

  // Verify container schema with padding control still passes for .slick-slide descendant.
  const carouselProject = makeProject({
    schema: {
      schema: {
        ...headingSchema().schema,
        section: {
          registered: true,
          controls: { css_classes: { name: 'css_classes', type: 'text' }, padding: { name: 'padding', type: 'dimensions' } },
          controlKeys: ['css_classes', 'padding'],
        },
      },
    },
    styleGaps: [{
      class: 'hero-section-gap',
      target: 'hero-section',
      properties: ['padding-top'],
      reason: 'Slick slide padding cannot be set via section padding control',
      controlsChecked: ['css_classes'],
    }],
  });
  try {
    ensureScssBaseline(carouselProject.config, carouselProject.runId);
    carouselProject.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-section-gap .slick-slide { padding-top: 10px; }\n');
    const report = runScssAudit(carouselProject.config, carouselProject.runId);
    assert.equal(report.ok, true, JSON.stringify(report.declarations));
    assert.equal(report.declarations[0].code, 'inner_dom_selector');
    assert.equal(report.declarations[0].message, undefined, 'pass declarations should omit verbose message to shrink scss-audit.json');
  } finally {
    carouselProject.cleanup();
  }
});

test('custom theme innerDomClasses are configured per-project, not hardcoded in the plugin', () => {
  const project = makeProject({
    schema: {
      schema: {
        ...headingSchema().schema,
        section: {
          registered: true,
          controls: { css_classes: { name: 'css_classes', type: 'text' }, padding: { name: 'padding', type: 'dimensions' } },
          controlKeys: ['css_classes', 'padding'],
        },
      },
    },
    styleGaps: [{
      class: 'hero-section-gap',
      target: 'hero-section',
      properties: ['padding-top'],
      reason: 'Theme card inner element padding',
      controlsChecked: ['css_classes'],
    }],
  });
  try {
    ensureScssBaseline(project.config, project.runId);
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-section-gap .custom-theme-card { padding-top: 8px; }\n');
    const strict = runScssAudit(project.config, project.runId);
    assert.equal(strict.ok, false);
    assert.equal(strict.declarations[0].code, 'control_available');

    // Theme opts into its own card class in .leo-ui-kit.json.
    project.config.scssAudit = { innerDomClasses: ['custom-theme-card'] };
    const optedIn = runScssAudit(project.config, project.runId);
    assert.equal(optedIn.ok, true, JSON.stringify(optedIn.declarations));
    assert.equal(optedIn.declarations[0].code, 'inner_dom_selector');

    // Verify old theme-specific aceno-product-card is no longer hardcoded.
    project.config.scssAudit = undefined;
    project.writeCss('themes/demo_theme/assets/profiles/profile123.css', '.hero-section-gap .aceno-product-card { padding-top: 8px; }\n');
    const noHardcode = runScssAudit(project.config, project.runId);
    assert.equal(noHardcode.ok, false);
    assert.equal(noHardcode.declarations[0].code, 'control_available');
  } finally {
    project.cleanup();
  }
});
