import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { validateBlueprint } from '../scripts/lib/validate.mjs';
import { deepDiff } from '../scripts/lib/diff.mjs';
import { parseArgs, parseViewport, slugify } from '../scripts/lib/util.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'blueprint-valid.json'), 'utf8'));
const clone = (value) => JSON.parse(JSON.stringify(value));

function baseConfig() {
  return {
    baseUrl: 'http://localhost/shop/',
    theme: 'fixture_theme',
    media: { forbiddenSourceHosts: [] },
    qa: { tolerance: { layoutPx: 2, geometryPx: 2, fontSizePx: 1 } },
  };
}

function baseSchema() {
  const select = (name, options) => ({ name, type: 'select', options });
  const text = (name, type = 'text') => ({ name, type });
  return {
    section: {
      registered: true,
      controls: {
        _title: text('_title'),
        layout: select('layout', ['boxed', 'full_width']),
        css_classes: text('css_classes'),
        padding: { name: 'padding', type: 'dimensions' },
      },
    },
    column: {
      registered: true,
      controls: {
        _title: text('_title'),
        _inline_size: { name: '_inline_size', type: 'slider' },
        css_classes: text('css_classes'),
        space_between_widgets: { name: 'space_between_widgets', type: 'slider' },
      },
    },
    heading: {
      registered: true,
      editable: true,
      controls: {
        title: text('title', 'textarea'),
        header_size: select('header_size', ['h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'div', 'span', 'p']),
        align: select('align', ['left', 'center', 'right', 'justify']),
        align_tablet: select('align_tablet', ['left', 'center', 'right', 'justify']),
        _css_classes: text('_css_classes'),
        _margin: { name: '_margin', type: 'dimensions' },
      },
    },
    image: {
      registered: true,
      editable: true,
      controls: {
        image: { name: 'image', type: 'media' },
        link: { name: 'link', type: 'url' },
        _css_classes: text('_css_classes'),
      },
    },
    button: {
      registered: true,
      editable: true,
      controls: {
        text: text('text'),
        link: { name: 'link', type: 'url' },
        _css_classes: text('_css_classes'),
      },
    },
    'LeoProductCarousel': {
      registered: true,
      editable: true,
      controls: {
        source: select('source', ['s', 'n', 'p', 'b', 'c', 'm']),
        category: select('category', ['0_2', '0_9']),
        source_pl: select('source_pl', ['default', 'plistgood001', 'plistmissing001', 'plistbad002']),
        _css_classes: text('_css_classes'),
      },
    },
    'LeoProductTab': {
      registered: true,
      editable: true,
      controls: {
        items: {
          name: 'items',
          type: 'repeater',
          fields: {
            item_title: text('item_title', 'textarea'),
            source: select('source', ['s', 'n', 'p', 'b', 'c', 'm']),
            category: select('category', ['0_2', '0_9']),
            source_pl: select('source_pl', ['default', 'plistgood001']),
          },
        },
        _css_classes: text('_css_classes'),
      },
    },
    LeoSlideshow: {
      registered: true,
      editable: true,
      controls: {
        source: select('source', ['n', 'slidegood']),
        source__desktop: select('source__desktop', ['n', 'slidegood']),
        source__tablet: select('source__tablet', ['n', 'slidegood']),
        source__mobile: select('source__mobile', ['n', 'slidegood']),
        _css_classes: text('_css_classes'),
      },
    },
    LeoBootstrapmenu: {
      registered: true,
      editable: true,
      controls: {
        source: select('source', ['n', 'menugood']),
        _css_classes: text('_css_classes'),
      },
    },
    'unregistered-widget': { registered: false, editable: null, controls: {} },
  };
}

function baseRuntime(blueprint = fixture) {
  return {
    schemaVersion: 1,
    shop: { id: 1, name: 'Fixture Shop' },
    language: { defaultId: 1, selectedId: 1, isDefault: true },
    profiles: [
      {
        id: 1,
        name: 'Fixture Profile',
        active: true,
        hooks: {
          displayFooter: { contentKey: 'content3698017515', contentId: 1, existsInShop: true },
        },
      },
    ],
    contents: [
      {
        id: 1,
        contentKey: 'content3698017515',
        hook: 'displayFooter',
        contentHash: fixture.target.baseContentHash,
        jsonValid: true,
        sections: [{ id: 'existing-section', index: 0 }],
      },
    ],
    productListTemplates: [
      { id: 1, plistKey: 'plistgood001', name: 'Good card', themeTemplate: { exists: true }, shopActive: true, recordActive: null },
      { id: 2, plistKey: 'plistmissing001', name: 'Missing file', themeTemplate: { exists: false }, shopActive: true, recordActive: null },
      { id: 3, plistKey: 'plistbad002', name: 'Inactive', themeTemplate: { exists: true }, shopActive: false, recordActive: null },
    ],
    homeCategory: { id: 2, optionKey: '0_2', name: 'Home', sourceValue: 'c' },
    modules: { leoelements: { active: true, version: '2.0.0' }, leoslideshow: { active: true } },
    menuGroups: [{ id: 1, randkey: 'menugood', title: 'Menu' }],
    slideshowGroups: [{ id: 1, randkey: 'slidegood', title: 'Slides', active: 1 }],
    blog: { categories: [{ id: 3, title: 'News' }] },
  };
}

function run(blueprint, runtime = baseRuntime(blueprint), schema = baseSchema()) {
  return validateBlueprint(blueprint, { runtime, schema: { schema }, config: baseConfig() });
}

function codes(result) {
  return result.errors.map((e) => e.code);
}

function widget(widgetType, settings, id = 'widget-1') {
  return {
    id,
    elType: 'widget',
    widgetType,
    settings,
    elements: [],
  };
}

function sectionWith(widgets) {
  return {
    id: 'new-section-01',
    elType: 'section',
    isInner: false,
    settings: { _title: 'New section', layout: 'boxed', css_classes: 'fixture-new-section' },
    elements: [
      {
        id: 'new-section-col',
        elType: 'column',
        isInner: false,
        settings: { _column_size: 100 },
        elements: widgets,
      },
    ],
  };
}

test('valid fixture blueprint passes', () => {
  const result = run(clone(fixture));
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.errors.length, 0);
});

test('multiple top-level sections are rejected', () => {
  const bp = clone(fixture);
  bp.section = [bp.section, sectionWith([widget('heading', { title: 'Two' }, 'h2-id')])];
  const result = run(bp);
  assert.ok(codes(result).includes('multiple_sections'));
});

test('non-default language is rejected', () => {
  const bp = clone(fixture);
  bp.target.idLang = 2;
  const result = run(bp);
  assert.ok(codes(result).includes('target_lang_not_default'));
});

test('stale baseContentHash is rejected', () => {
  const bp = clone(fixture);
  bp.target.baseContentHash = 'deadbeef';
  const result = run(bp);
  assert.ok(codes(result).includes('base_hash_mismatch'));
});

test('unknown control and invalid option are rejected', () => {
  const bp = clone(fixture);
  bp.section.elements[0].elements[0].settings.fake_control = 'x';
  bp.section.elements[0].elements[0].settings.align = 'diagonal';
  const result = run(bp);
  assert.ok(codes(result).includes('unknown_control'));
  assert.ok(codes(result).includes('invalid_option'));
});

test('wrong CSS class keys and dotted class names are rejected', () => {
  const bp = clone(fixture);
  bp.section.settings.css_classes = '.fixture-bad';
  bp.section.elements[0].elements[0].settings.css_classes = 'widget-key';
  const result = run(bp);
  assert.ok(codes(result).includes('class_contains_dot'));
  assert.ok(codes(result).includes('wrong_class_key'));
});

test('unregistered widget is rejected', () => {
  const bp = clone(fixture);
  bp.section.elements[0].elements.push(widget('unregistered-widget', {}, 'unknown-1'));
  const result = run(bp);
  assert.ok(codes(result).includes('widget_not_registered'));
});

test('media URLs: local path, demo hotlink and shop theme path are rejected; CDN and shop data images pass', () => {
  const cases = [
    ['tmp/banner.jpg', true, 'media_local_path'],
    ['https://demo.example.com/banner.jpg', true, 'media_source_hotlink'],
    ['http://localhost/shop/themes/fixture_theme/assets/banner.jpg', true, 'media_shop_non_data_path'],
    ['https://cdn.shopify.com/s/files/1/banner.jpg', false, null],
    ['http://localhost/shop/img/p/1/2/12.jpg', false, null],
  ];
  for (const [url, shouldFail, code] of cases) {
    const bp = clone(fixture);
    bp.section.elements[0].elements = [widget('image', { image: { url, id: 0 } }, 'img-1')];
    const result = run(bp);
    assert.equal(result.ok, !shouldFail, `URL ${url}: ${JSON.stringify(result.errors)}`);
    if (code) assert.ok(codes(result).includes(code), `expected ${code}, got ${codes(result)}`);
  }
});

test('placeholder link is rejected', () => {
  const bp = clone(fixture);
  bp.section.elements[0].elements = [widget('button', { text: 'Shop', link: { url: '#', is_external: false, nofollow: false } }, 'btn-1')];
  const result = run(bp);
  assert.ok(codes(result).includes('placeholder_link'));
});

function productBlueprint(settings, extra = {}) {
  const bp = clone(fixture);
  bp.section.elements[0].elements = [widget('LeoProductCarousel', settings, 'prod-1')];
  bp.decisions = { approvedTemplateKeys: ['plistgood001'], ...extra };
  return bp;
}

test('product carousel: valid source/category/approved template passes', () => {
  const result = run(productBlueprint({ source: 'c', category: '0_2', source_pl: 'plistgood001' }));
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.deepEqual(result.info.productTemplateKeys, ['plistgood001']);
});

test('product carousel: default template is rejected', () => {
  const result = run(productBlueprint({ source: 'c', category: '0_2', source_pl: 'default' }));
  assert.ok(codes(result).includes('product_template_default'));
});

test('product carousel: template without explicit user decision is rejected', () => {
  const result = run(productBlueprint({ source: 'c', category: '0_2', source_pl: 'plistgood001' }, { approvedTemplateKeys: [] }));
  assert.ok(codes(result).includes('product_template_not_approved'));
});

test('product carousel: wrong source and wrong category are rejected', () => {
  const result = run(productBlueprint({ source: 'n', category: '0_9', source_pl: 'plistgood001' }));
  assert.ok(codes(result).includes('product_source_not_category'));
  assert.ok(codes(result).includes('product_category_not_home'));
});

test('product carousel: missing tpl file and inactive template are rejected', () => {
  const missing = run(productBlueprint({ source: 'c', category: '0_2', source_pl: 'plistmissing001' }, { approvedTemplateKeys: ['plistmissing001'] }));
  assert.ok(codes(missing).includes('product_template_file_missing'));
  const inactive = run(productBlueprint({ source: 'c', category: '0_2', source_pl: 'plistbad002' }, { approvedTemplateKeys: ['plistbad002'] }));
  assert.ok(codes(inactive).includes('product_template_inactive'));
});

test('product tabs: rules apply per items[] and top-level source_pl is rejected', () => {
  const okBp = clone(fixture);
  okBp.section.elements[0].elements = [widget('LeoProductTab', {
    items: [{ item_title: 'New', source: 'c', category: '0_2', source_pl: 'plistgood001' }],
  }, 'tab-1')];
  okBp.decisions = { approvedTemplateKeys: ['plistgood001'] };
  const ok = run(okBp);
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));

  const bad = clone(okBp);
  bad.section.elements[0].elements[0].settings.items[0].source_pl = 'default';
  bad.section.elements[0].elements[0].settings.source_pl = 'plistgood001';
  const result = run(bad);
  assert.ok(codes(result).includes('product_template_wrong_scope'));
  assert.ok(codes(result).includes('product_template_default'));
});

test('slideshow binds real randkeys and rejects legacy source', () => {
  const okBp = clone(fixture);
  okBp.section.elements[0].elements = [widget('LeoSlideshow', { source__desktop: 'slidegood', source__tablet: 'slidegood', source__mobile: 'slidegood' }, 'slide-1')];
  const ok = run(okBp);
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));

  const legacy = clone(okBp);
  legacy.section.elements[0].elements[0].settings.source = 'slidegood';
  legacy.section.elements[0].elements[0].settings.source__desktop = 'invented';
  const result = run(legacy);
  assert.ok(codes(result).includes('slideshow_legacy_source'));
  assert.ok(codes(result).includes('slideshow_group_missing'));
});

test('menu binding rejects unknown randkey', () => {
  const bp = clone(fixture);
  bp.section.elements[0].elements = [widget('LeoBootstrapmenu', { source: 'invented' }, 'menu-1')];
  const result = run(bp);
  assert.ok(codes(result).includes('menu_group_missing'));
});

test('replace mode requires an existing target section', () => {
  const bp = clone(fixture);
  bp.target.mode = 'replace';
  bp.target.targetSectionId = 'not-there';
  const result = run(bp);
  assert.ok(codes(result).includes('target_section_missing'));
});

test('deepDiff ignores configured keys', () => {
  const diff = deepDiff({ a: 1, generatedAt: 'x' }, { a: 2, generatedAt: 'y' }, { ignoreKeys: ['generatedAt'] });
  assert.equal(diff.same, false);
  assert.equal(diff.changes.length, 1);
  assert.equal(diff.changes[0].path, 'a');
});

test('styleGaps require class, target, properties, reason, controlsChecked and linkage to the target element', () => {
  const valid = clone(fixture);
  valid.styleGaps = [{
    class: 'fixture-valid-heading',
    target: 'fk-valid-01-heading',
    properties: ['letter-spacing'],
    reason: 'No typography control for this exact spacing',
    controlsChecked: ['letter_spacing', { control: 'font_size', reason: 'Cannot express letter spacing' }],
  }];
  const ok = run(valid);
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));

  const cases = [
    [{ ...valid.styleGaps[0], class: undefined }, 'style_gap_class_missing'],
    [{ ...valid.styleGaps[0], target: undefined }, 'style_gap_target_missing'],
    [{ ...valid.styleGaps[0], target: 'not-an-element' }, 'style_gap_target_unknown'],
    [{ ...valid.styleGaps[0], class: 'not-on-the-target' }, 'style_gap_class_not_on_target'],
    [{ ...valid.styleGaps[0], properties: [] }, 'style_gap_properties_missing'],
    [{ ...valid.styleGaps[0], reason: '' }, 'style_gap_reason_missing'],
    [{ ...valid.styleGaps[0], controlsChecked: undefined }, 'style_gap_controls_checked_missing'],
    [{ ...valid.styleGaps[0], controlsChecked: [{ control: 'font_size' }] }, 'style_gap_controls_checked_invalid'],
    [{ ...valid.styleGaps[0], controlsChecked: [{ control: 'font_size', reason: '' }] }, 'style_gap_controls_checked_invalid'],
  ];
  for (const [gap, code] of cases) {
    const bp = clone(fixture);
    bp.styleGaps = [gap];
    const result = run(bp);
    assert.equal(result.ok, false, `expected failure for ${code}`);
    assert.ok(codes(result).includes(code), `expected ${code}, got ${codes(result)}`);
  }
  const notArray = clone(fixture);
  notArray.styleGaps = { class: 'x' };
  assert.ok(codes(run(notArray)).includes('style_gaps_not_array'));
});

test('utility parsing works', () => {
  assert.deepEqual(parseViewport('390x844'), { width: 390, height: 844 });
  assert.equal(slugify('Trang chủ Hero!'), 'trang-chu-hero');
  const { flags, positionals } = parseArgs(['section', 'apply', '--plan', 'x.json', '--apply', '--json']);
  assert.deepEqual(positionals, ['section', 'apply']);
  assert.equal(flags.plan, 'x.json');
  assert.equal(flags.apply, true);
  assert.equal(flags.json, true);
});
