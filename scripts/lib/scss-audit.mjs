import fs from 'node:fs';
import path from 'node:path';
import { workspacePaths } from './config.mjs';
import {
  ensureDir,
  nowIso,
  pathExists,
  readJson,
  relativeTo,
  sha256,
  toPosix,
  writeJson,
} from './util.mjs';
import { fetchRuntime } from '../commands/runtime.mjs';
import { fetchWidgetSchema } from '../commands/widgets.mjs';

const GROUPING_AT_RULES = new Set([
  'media',
  'supports',
  'container',
  'layer',
  'document',
  '-moz-document',
  'keyframes',
  '-webkit-keyframes',
  '-moz-keyframes',
  '-o-keyframes',
  'scope',
  'starting-style',
]);

function keyPattern(tail) {
  return new RegExp(`^(?:[a-z0-9]+_)*(?:_)?${tail}$`, 'i');
}

const COLOR_KEY = /^(?!.*(?:background|border|shadow|outline|overlay|decoration|fill|stroke|mask))[a-z0-9_-]*color$/i;
const BACKGROUND_PREFIX = '(?:background|bg)';

/**
 * Mapping table from CSS property to widget-control key patterns. Responsive
 * (`_tablet`/`_mobile`) and hover/state variants are handled by matching the
 * control key variants produced by `controlKeyVariants`.
 */
export const CSS_PROPERTY_CONTROL_PATTERNS = {
  'padding': [keyPattern('padding(?:_(?:top|right|bottom|left))?')],
  'padding-top': [keyPattern('padding(?:_(?:top|right|bottom|left))?')],
  'padding-right': [keyPattern('padding(?:_(?:top|right|bottom|left))?')],
  'padding-bottom': [keyPattern('padding(?:_(?:top|right|bottom|left))?')],
  'padding-left': [keyPattern('padding(?:_(?:top|right|bottom|left))?')],
  'margin': [keyPattern('margin(?:_(?:top|right|bottom|left))?')],
  'margin-top': [keyPattern('margin(?:_(?:top|right|bottom|left))?')],
  'margin-right': [keyPattern('margin(?:_(?:top|right|bottom|left))?')],
  'margin-bottom': [keyPattern('margin(?:_(?:top|right|bottom|left))?')],
  'margin-left': [keyPattern('margin(?:_(?:top|right|bottom|left))?')],
  'color': [COLOR_KEY],
  'background': [keyPattern(`${BACKGROUND_PREFIX}(?:_(?:hover|focus|active))?`)],
  'background-color': [keyPattern(`${BACKGROUND_PREFIX}(?:_(?:hover|focus|active))?(?:_color)?`)],
  'background-image': [keyPattern(`${BACKGROUND_PREFIX}(?:_(?:hover|focus|active))?_image`)],
  'background-position': [keyPattern(`${BACKGROUND_PREFIX}(?:_(?:hover|focus|active))?_position`)],
  'background-size': [keyPattern(`${BACKGROUND_PREFIX}(?:_(?:hover|focus|active))?_size`)],
  'background-repeat': [keyPattern(`${BACKGROUND_PREFIX}(?:_(?:hover|focus|active))?_repeat`)],
  'background-attachment': [keyPattern(`${BACKGROUND_PREFIX}(?:_(?:hover|focus|active))?_attachment`)],
  'background-clip': [keyPattern(`${BACKGROUND_PREFIX}(?:_(?:hover|focus|active))?_clip`)],
  '-webkit-background-clip': [keyPattern(`${BACKGROUND_PREFIX}(?:_(?:hover|focus|active))?_clip`)],
  'font-family': [keyPattern('font_family'), keyPattern('typography')],
  'font-size': [keyPattern('font_size'), keyPattern('typography')],
  'font-weight': [keyPattern('font_weight'), keyPattern('typography')],
  'font-style': [keyPattern('font_style'), keyPattern('typography')],
  'line-height': [keyPattern('line_height'), keyPattern('typography')],
  'letter-spacing': [keyPattern('letter_spacing'), keyPattern('typography')],
  'word-spacing': [keyPattern('word_spacing'), keyPattern('typography')],
  'text-transform': [keyPattern('text_transform'), keyPattern('typography')],
  'text-decoration': [keyPattern('text_decoration'), keyPattern('typography')],
  'text-decoration-color': [keyPattern('text_decoration_color'), keyPattern('typography')],
  'text-decoration-thickness': [keyPattern('text_decoration_thickness'), keyPattern('typography')],
  'text-underline-offset': [keyPattern('text_underline_offset'), keyPattern('typography')],
  'text-shadow': [keyPattern('text_shadow'), keyPattern('typography')],
  'text-fill-color': [keyPattern('text_fill_color'), keyPattern('typography')],
  '-webkit-text-fill-color': [keyPattern('text_fill_color'), keyPattern('typography')],
  'text-align': [keyPattern('(?:align|text_align)')],
  'text-overflow': [keyPattern('text_overflow')],
  'white-space': [keyPattern('white_space')],
  'word-break': [keyPattern('word_break')],
  'overflow-wrap': [keyPattern('overflow_wrap')],
  'border': [keyPattern('border(?:_(?:width|color|style|type))?')],
  'border-width': [keyPattern('border(?:_width)?')],
  'border-top-width': [keyPattern('border(?:_width)?')],
  'border-right-width': [keyPattern('border(?:_width)?')],
  'border-bottom-width': [keyPattern('border(?:_width)?')],
  'border-left-width': [keyPattern('border(?:_width)?')],
  'border-color': [keyPattern('border(?:_color)?')],
  'border-top-color': [keyPattern('border(?:_color)?')],
  'border-right-color': [keyPattern('border(?:_color)?')],
  'border-bottom-color': [keyPattern('border(?:_color)?')],
  'border-left-color': [keyPattern('border(?:_color)?')],
  'border-style': [keyPattern('border(?:_style|_type)?')],
  'border-radius': [keyPattern('border_radius')],
  'border-top-left-radius': [keyPattern('border_radius')],
  'border-top-right-radius': [keyPattern('border_radius')],
  'border-bottom-left-radius': [keyPattern('border_radius')],
  'border-bottom-right-radius': [keyPattern('border_radius')],
  'box-shadow': [keyPattern('box_shadow')],
  'opacity': [keyPattern('opacity')],
  'overflow': [keyPattern('overflow(?:_[xy])?')],
  'overflow-x': [keyPattern('overflow(?:_[xy])?')],
  'overflow-y': [keyPattern('overflow(?:_[xy])?')],
  'display': [keyPattern('(?:display|hide_(?:desktop|tablet|mobile))')],
  'position': [keyPattern('position')],
  'top': [keyPattern('(?:top|offset_top)')],
  'right': [keyPattern('(?:right|offset_right)')],
  'bottom': [keyPattern('(?:bottom|offset_bottom)')],
  'left': [keyPattern('(?:left|offset_left)')],
  'z-index': [keyPattern('z_index')],
  'width': [keyPattern('(?:custom_|min_|max_)?width'), keyPattern('element_width'), keyPattern('element_custom_width'), keyPattern('content_width'), keyPattern('inline_size')],
  'max-width': [keyPattern('(?:custom_|min_|max_)?width'), keyPattern('element_custom_width'), keyPattern('content_width')],
  'min-width': [keyPattern('(?:custom_|min_|max_)?width'), keyPattern('element_width'), keyPattern('inline_size')],
  'height': [keyPattern('(?:custom_|min_|max_)?height')],
  'max-height': [keyPattern('(?:custom_|min_|max_)?height')],
  'min-height': [keyPattern('(?:custom_|min_|max_)?height')],
  'gap': [keyPattern('(?:gap|space_between_widgets|spacing)')],
  'row-gap': [keyPattern('(?:gap|space_between_widgets|spacing)')],
  'column-gap': [keyPattern('(?:gap|space_between_widgets|spacing)')],
  'flex': [keyPattern('flex')],
  'flex-direction': [keyPattern('flex_direction')],
  'flex-wrap': [keyPattern('flex_wrap')],
  'flex-grow': [keyPattern('flex_grow')],
  'flex-shrink': [keyPattern('flex_shrink')],
  'flex-basis': [keyPattern('flex_basis')],
  'justify-content': [keyPattern('justify_content')],
  'align-items': [keyPattern('align_items')],
  'align-self': [keyPattern('align_self')],
  'align-content': [keyPattern('align_content')],
  'order': [keyPattern('order')],
  'aspect-ratio': [keyPattern('aspect_ratio')],
  'object-fit': [keyPattern('object_fit')],
  'object-position': [keyPattern('object_position')],
  'transform': [keyPattern('transform')],
  'transform-origin': [keyPattern('transform_origin')],
  'transition': [keyPattern('transition')],
  'cursor': [keyPattern('cursor')],
  'visibility': [keyPattern('visibility')],
  'pointer-events': [keyPattern('pointer_events')],
  'box-sizing': [keyPattern('box_sizing')],
  'resize': [keyPattern('resize')],
  'content': [keyPattern('content')],
  'list-style': [keyPattern('list_style(?:_type)?')],
  'list-style-type': [keyPattern('list_style(?:_type)?')],
  'outline': [keyPattern('outline')],
  'outline-offset': [keyPattern('outline_offset')],
  'fill': [keyPattern('fill')],
  'stroke': [keyPattern('stroke')],
  'filter': [keyPattern('filter')],
  'mask-image': [keyPattern('mask_image')],
  'line-clamp': [keyPattern('line_clamp')],
  '-webkit-line-clamp': [keyPattern('line_clamp')],
  'float': [keyPattern('float')],
  'clear': [keyPattern('clear')],
  'grid-template-columns': [keyPattern('grid_template_columns')],
  'grid-template-rows': [keyPattern('grid_template_rows')],
  'animation': [keyPattern('animation')],
  'animation-name': [keyPattern('animation_name')],
  'animation-duration': [keyPattern('animation_duration')],
  'animation-timing-function': [keyPattern('animation_timing_function')],
  'animation-delay': [keyPattern('animation_delay')],
  'animation-iteration-count': [keyPattern('animation_iteration_count')],
  'animation-direction': [keyPattern('animation_direction')],
  'animation-fill-mode': [keyPattern('animation_fill_mode')],
  'animation-play-state': [keyPattern('animation_play_state')],
  'text-box-trim': [keyPattern('text_box_trim')],
  'text-box-edge': [keyPattern('text_box_edge')],
};

// Exclude unrelated widget controls that happen to share a suffix with a CSS property.
export const CSS_PROPERTY_EXCLUDE_PATTERNS = {
  'display': [/slides_to_show/i],
  'position': [/(?:background|bg|gradient|column|content|overlay|shape|object|caption)_position/i],
  'height': [/(?:line_height|shape_divider)/i],
  'max-height': [/(?:line_height|shape_divider)/i],
  'min-height': [/(?:line_height|shape_divider)/i],
  'transform': [/text_transform/i],
  'width': [/(?:background|bg)_width/i],
  'max-width': [/(?:background|bg)_width/i],
  'min-width': [/(?:background|bg)_width/i],
  'gap': [/(?:letter|word)_spacing/i],
  'row-gap': [/(?:letter|word)_spacing/i],
  'column-gap': [/(?:letter|word)_spacing/i],
};

export function controlKeyVariants(controlKey) {
  const key = String(controlKey || '').trim().toLowerCase();
  if (!key) return [];
  const variants = new Set([key]);
  let current = key;
  for (let i = 0; i < 6; i += 1) {
    const next = current.replace(/_(?:tablet|mobile|hover|focus|active)$/, '');
    if (next === current) break;
    current = next;
    variants.add(current);
  }
  variants.add(current.replace(/^hover_/, ''));
  variants.add(key.replace(/^hover_/, ''));
  return [...variants];
}

export function propertyMappingFor(property) {
  const key = String(property || '').trim().toLowerCase();
  const patterns = CSS_PROPERTY_CONTROL_PATTERNS[key];
  return patterns ? { key, patterns } : null;
}

export function matchingControlKeys(property, controlKeys = []) {
  const mapping = propertyMappingFor(property);
  if (!mapping) return { mapped: false, matchedControls: [] };
  const excludes = CSS_PROPERTY_EXCLUDE_PATTERNS[mapping.key] || [];
  const matched = [];
  for (const controlKey of controlKeys) {
    const raw = String(controlKey || '').trim().toLowerCase();
    if (excludes.some((re) => re.test(raw))) continue;
    const variants = controlKeyVariants(controlKey);
    if (mapping.patterns.some((pattern) => variants.some((variant) => pattern.test(variant) && !excludes.some((re) => re.test(variant))))) {
      matched.push(controlKey);
    }
  }
  return { mapped: true, matchedControls: [...new Set(matched)] };
}

function stripCssComments(css) {
  let out = '';
  let i = 0;
  let quote = null;
  while (i < css.length) {
    const ch = css[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < css.length) { out += css[i + 1]; i += 2; continue; }
      if (ch === quote) quote = null;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? css.length : end + 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function collapseWhitespaceOutsideStrings(text) {
  let out = '';
  let quote = null;
  let pendingSpace = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      out += ch;
      if (ch === '\\' && i + 1 < text.length) { out += text[i + 1]; i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      if (pendingSpace && out && !out.endsWith(' ')) out += ' ';
      pendingSpace = false;
      quote = ch;
      out += ch;
      continue;
    }
    if (/\s/.test(ch)) {
      pendingSpace = true;
      continue;
    }
    if (pendingSpace && out && !out.endsWith(' ')) out += ' ';
    pendingSpace = false;
    out += ch;
  }
  return out.trim();
}

function splitTopLevel(text, delimiter) {
  const parts = [];
  let start = 0;
  let quote = null;
  let paren = 0;
  let bracket = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') paren += 1;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    else if (ch === '[') bracket += 1;
    else if (ch === ']') bracket = Math.max(0, bracket - 1);
    else if (ch === delimiter && paren === 0 && bracket === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function findMatchingBrace(text, openIndex) {
  let depth = 0;
  let quote = null;
  for (let i = openIndex; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function findTopLevelColon(text) {
  let quote = null;
  let paren = 0;
  let bracket = 0;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quote) {
      if (ch === '\\') { i += 1; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; continue; }
    if (ch === '(') paren += 1;
    else if (ch === ')') paren = Math.max(0, paren - 1);
    else if (ch === '[') bracket += 1;
    else if (ch === ']') bracket = Math.max(0, bracket - 1);
    else if (ch === ':' && paren === 0 && bracket === 0) return i;
  }
  return -1;
}

function parseDeclarationBlock(body, selectorPrelude, context, out) {
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /[\s;]/.test(body[i])) i += 1;
    if (i >= body.length) break;
    let j = i;
    let quote = null;
    let paren = 0;
    let bracket = 0;
    let stoppedAt = 'end';
    while (j < body.length) {
      const ch = body[j];
      if (quote) {
        if (ch === '\\') { j += 2; continue; }
        if (ch === quote) quote = null;
        j += 1;
        continue;
      }
      if (ch === '"' || ch === "'") { quote = ch; j += 1; continue; }
      if (ch === '(') paren += 1;
      else if (ch === ')') paren = Math.max(0, paren - 1);
      else if (ch === '[') bracket += 1;
      else if (ch === ']') bracket = Math.max(0, bracket - 1);
      else if (paren === 0 && bracket === 0 && ch === ';') { stoppedAt = ';'; break; }
      else if (paren === 0 && bracket === 0 && ch === '{') { stoppedAt = '{'; break; }
      j += 1;
    }
    if (stoppedAt === '{') {
      const close = findMatchingBrace(body, j);
      i = close < 0 ? body.length : close + 1;
      continue;
    }
    const chunk = body.slice(i, j).trim();
    i = stoppedAt === ';' ? j + 1 : j;
    if (!chunk) continue;
    const colon = findTopLevelColon(chunk);
    if (colon < 0) continue;
    const property = chunk.slice(0, colon).trim().toLowerCase();
    if (!property || !/^(?:--[a-z0-9_-]+|-?[a-z][a-z0-9-]*)$/i.test(property)) continue;
    let value = chunk.slice(colon + 1).trim();
    let important = false;
    if (/!\s*important\s*$/i.test(value)) {
      important = true;
      value = value.replace(/!\s*important\s*$/i, '').trim();
    }
    const normalizedValue = collapseWhitespaceOutsideStrings(value);
    const selectors = splitTopLevel(selectorPrelude, ',')
      .map((selector) => collapseWhitespaceOutsideStrings(selector))
      .filter(Boolean);
    for (const selector of selectors) {
      out.push({
        media: context.join(' '),
        context: [...context],
        selector,
        property,
        value: normalizedValue,
        important,
      });
    }
  }
}

/** Parse compiled CSS into flat declarations with media/at-rule context and selector. */
export function parseCss(cssText) {
  const text = stripCssComments(String(cssText || ''));
  const declarations = [];
  const errors = [];
  const parseContainer = (content, context, start, end) => {
    let i = start;
    while (i < end) {
      while (i < end && /[\s;]/.test(content[i])) i += 1;
      if (i >= end) break;
      let j = i;
      let quote = null;
      let paren = 0;
      let bracket = 0;
      let stop = 'end';
      while (j < end) {
        const ch = content[j];
        if (quote) {
          if (ch === '\\') { j += 2; continue; }
          if (ch === quote) quote = null;
          j += 1;
          continue;
        }
        if (ch === '"' || ch === "'") { quote = ch; j += 1; continue; }
        if (ch === '(') paren += 1;
        else if (ch === ')') paren = Math.max(0, paren - 1);
        else if (ch === '[') bracket += 1;
        else if (ch === ']') bracket = Math.max(0, bracket - 1);
        else if (paren === 0 && bracket === 0 && ch === '{') { stop = '{'; break; }
        else if (paren === 0 && bracket === 0 && ch === ';') { stop = ';'; break; }
        else if (paren === 0 && bracket === 0 && ch === '}') { stop = '}'; break; }
        j += 1;
      }
      if (stop === 'end') break;
      const prelude = collapseWhitespaceOutsideStrings(content.slice(i, j));
      if (stop === ';') { i = j + 1; continue; }
      if (stop === '}') { i = j + 1; continue; }
      const close = findMatchingBrace(content, j);
      if (close < 0 || close > end) {
        errors.push({ message: 'Unbalanced CSS block.', offset: j });
        break;
      }
      const bodyStart = j + 1;
      const bodyEnd = close;
      if (prelude.startsWith('@')) {
        const atName = (prelude.match(/^@([A-Za-z-]+)/) || [])[1]?.toLowerCase() || '';
        if (GROUPING_AT_RULES.has(atName)) {
          parseContainer(content, [...context, prelude], bodyStart, bodyEnd);
        } else {
          parseDeclarationBlock(content.slice(bodyStart, bodyEnd), prelude, context, declarations);
        }
      } else if (prelude) {
        parseDeclarationBlock(content.slice(bodyStart, bodyEnd), prelude, context, declarations);
      }
      i = close + 1;
    }
  };
  parseContainer(text, [], 0, text.length);
  return { declarations, errors };
}

/**
 * Compare two compiled CSS files and return declarations that were added or
 * modified in the current CSS (removed declarations are ignored here).
 */
export function diffCssDeclarations(baselineCss, currentCss) {
  const index = (declarations) => {
    const counts = new Map();
    const map = new Map();
    for (const decl of declarations) {
      const baseKey = `${decl.media}\u0000${decl.selector}\u0000${decl.property}`;
      const occurrence = counts.get(baseKey) || 0;
      counts.set(baseKey, occurrence + 1);
      const key = `${baseKey}\u0000${occurrence}`;
      map.set(key, { ...decl, occurrence });
    }
    return map;
  };
  const baseParsed = parseCss(baselineCss);
  const curParsed = parseCss(currentCss);
  const baseMap = index(baseParsed.declarations);
  const curMap = index(curParsed.declarations);
  const changed = [];
  for (const [key, decl] of curMap) {
    const previous = baseMap.get(key);
    if (!previous) {
      changed.push({ ...decl, change: 'added', previousValue: null });
    } else if (previous.value !== decl.value || previous.important !== decl.important) {
      changed.push({ ...decl, change: 'modified', previousValue: previous.value, previousImportant: previous.important });
    }
  }
  return changed;
}

export function computeScssTreeHash(themeDir) {
  if (!themeDir || !pathExists(themeDir)) return { hash: sha256(''), fileCount: 0 };
  const files = [];
  const walk = (dir) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        walk(full);
      } else if (entry.isFile() && entry.name.toLowerCase().endsWith('.scss')) {
        files.push({ path: toPosix(path.relative(themeDir, full)), hash: sha256(fs.readFileSync(full)) });
      }
    }
  };
  walk(themeDir);
  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    hash: sha256(files.map((f) => `${f.path}:${f.hash}`).join('\n')),
    fileCount: files.length,
  };
}

function renderProfilePath(template, profileKey) {
  return template ? path.normalize(template.replace(/\{profileKey\}/g, profileKey)) : null;
}

function resolveProfileTarget(config, runId, blueprint, override) {
  if (override && override.outputCss) {
    return {
      profileKey: override.profileKey || null,
      scssEntry: override.scssEntry || null,
      outputCss: path.resolve(override.outputCss),
    };
  }
  let profileKey = blueprint?.target?.profileKey ? String(blueprint.target.profileKey).trim() : '';
  const profileId = Number(blueprint?.target?.profileId);
  if (!profileKey && Number.isFinite(profileId) && profileId > 0 && runId) {
    let runtime = null;
    try {
      runtime = readJson(workspacePaths(config, runId).runtime);
    } catch {
      runtime = null;
    }
    let profile = (runtime?.profiles || []).find((p) => Number(p.id) === profileId);
    if (!profile || !profile.profileKey) {
      try {
        const fresh = fetchRuntime(config, { profile: profileId });
        profile = (fresh.profiles || []).find((p) => Number(p.id) === profileId);
      } catch {
        profile = null;
      }
    }
    profileKey = profile?.profileKey ? String(profile.profileKey).trim() : '';
  }
  if (!profileKey || !/^[A-Za-z0-9_-]+$/.test(profileKey)) return null;
  return {
    profileKey,
    scssEntry: renderProfilePath(config.paths.profileScssEntry, profileKey),
    outputCss: renderProfilePath(config.paths.profileOutputCss, profileKey),
  };
}

export function resolveAuditTargets(config, blueprint, runId, override = null) {
  const profile = resolveProfileTarget(config, runId, blueprint, override);
  return {
    profile: profile && profile.outputCss
      ? { key: 'profile', cssPath: profile.outputCss, scssEntry: profile.scssEntry, profileKey: profile.profileKey }
      : null,
    theme: config.paths.themeOutputCss
      ? { key: 'theme', cssPath: config.paths.themeOutputCss, scssEntry: config.paths.themeScssEntry || null }
      : null,
    front: config.paths.outputCss
      ? { key: 'front', cssPath: config.paths.outputCss, scssEntry: config.paths.scssEntry || null }
      : null,
  };
}

function readBlueprintForRun(config, runId) {
  try {
    return readJson(workspacePaths(config, runId).blueprint, null);
  } catch {
    return null;
  }
}

/**
 * Snapshot the current compiled CSS (profile, theme.css, front.css) before the
 * first build of a run. Existing snapshot entries are never overwritten.
 */
export function ensureScssBaseline(config, runId, options = {}) {
  if (!runId) return null;
  const wp = workspacePaths(config, runId);
  const baselineDir = path.join(wp.run, 'scss-baseline');
  const metaPath = path.join(baselineDir, 'baseline.json');
  let meta = null;
  try {
    meta = readJson(metaPath);
  } catch {
    meta = null;
  }
  if (!meta || typeof meta !== 'object') {
    meta = { schemaVersion: 1, createdAt: nowIso(), targets: {}, scssTree: null };
  }
  meta.targets = meta.targets && typeof meta.targets === 'object' ? meta.targets : {};
  const blueprint = readBlueprintForRun(config, runId);
  const targets = resolveAuditTargets(config, blueprint, runId, options.profile || null);
  let changed = false;
  for (const [key, target] of Object.entries(targets)) {
    if (!target || !target.cssPath) continue;
    if (meta.targets[key]) continue;
    const exists = pathExists(target.cssPath);
    let snapshotFile = null;
    let hash = null;
    if (exists) {
      ensureDir(baselineDir);
      snapshotFile = `${key}.css`;
      fs.copyFileSync(target.cssPath, path.join(baselineDir, snapshotFile));
      hash = sha256(fs.readFileSync(target.cssPath));
    }
    meta.targets[key] = {
      target: key,
      profileKey: target.profileKey || null,
      cssPath: relativeTo(config.root, target.cssPath),
      scssEntry: target.scssEntry ? relativeTo(config.root, target.scssEntry) : null,
      exists,
      sha256: hash,
      snapshotFile,
      capturedAt: nowIso(),
    };
    changed = true;
  }
  if (!meta.scssTree || !meta.scssTree.hash) {
    const tree = computeScssTreeHash(config.paths.themeDir);
    meta.scssTree = {
      hash: tree.hash,
      fileCount: tree.fileCount,
      capturedAt: nowIso(),
    };
    changed = true;
  }
  if (changed) {
    ensureDir(baselineDir);
    writeJson(metaPath, meta);
  }
  return meta;
}

function selectorContainsClass(selector, cls) {
  const escaped = String(cls).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\.${escaped}(?![A-Za-z0-9_-])`, 'i').test(selector);
}

const INNER_DOM_TAIL = /(?:^|[\s>+~])(?:\.(?:slick|swiper|owl|manufacturer|name-manufacturer|product-miniature|block-carousel-)[A-Za-z0-9_-]*|(?:img|svg|path|circle|rect|line|polygon|polyline)(?![A-Za-z0-9_-])|::(?:before|after))/i;

function buildInnerDomTail(extraClasses = []) {
  const clean = (Array.isArray(extraClasses) ? extraClasses : [])
    .map((c) => String(c || '').trim().replace(/^\./, ''))
    .filter((c) => /^[A-Za-z][A-Za-z0-9_-]*$/.test(c));
  if (!clean.length) return INNER_DOM_TAIL;
  const escaped = clean.map((c) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  return new RegExp(`(?:^|[\\s>+~])(?:\\.(?:slick|swiper|owl|manufacturer|name-manufacturer|product-miniature|block-carousel-|${escaped})[A-Za-z0-9_-]*|(?:img|svg|path|circle|rect|line|polygon|polyline)(?![A-Za-z0-9_-])|::(?:before|after))`, 'i');
}

function isInnerDomDescendant(selector, cls, extraClasses = []) {
  const parts = String(selector || '').split(',').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return false;
  const tailRe = buildInnerDomTail(extraClasses);
  const escaped = String(cls).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const classRe = new RegExp(`\\.${escaped}(?![A-Za-z0-9_-])`, 'i');
  return parts.every((part) => {
    const match = classRe.exec(part);
    if (!match) return false;
    const after = part.slice(match.index + match[0].length);
    const comb = /[\s>+~]/.exec(after);
    if (!comb) return false;
    return tailRe.test(after.slice(comb.index));
  });
}

function collectSectionNodes(section) {
  const nodes = new Map();
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    const settings = node.settings && typeof node.settings === 'object' ? node.settings : {};
    const rawClasses = node.elType === 'widget' ? settings._css_classes : settings.css_classes;
    const classes = new Set(String(rawClasses || '').split(/\s+/).filter(Boolean));
    if (node.id) {
      nodes.set(String(node.id), {
        node,
        elType: node.elType,
        widgetType: node.widgetType || null,
        classes,
      });
    }
    if (Array.isArray(node.elements)) node.elements.forEach(walk);
  };
  if (Array.isArray(section)) section.forEach(walk);
  else walk(section);
  return nodes;
}

function collectWidgetTypes(section) {
  const types = new Set(['section', 'column']);
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.elType === 'widget' && node.widgetType) types.add(node.widgetType);
    if (Array.isArray(node.elements)) node.elements.forEach(walk);
  };
  if (Array.isArray(section)) section.forEach(walk);
  else walk(section);
  return [...types];
}

function loadRunWidgetSchema(config, runId, blueprint, options = {}) {
  const explicit = options.widgetsSchemaPath ? path.resolve(options.widgetsSchemaPath) : null;
  const runSchemaPath = path.join(workspacePaths(config, runId).run, 'widgets-schema.json');
  const candidates = [explicit, runSchemaPath].filter(Boolean);
  for (const candidate of candidates) {
    if (!pathExists(candidate)) continue;
    const raw = readJson(candidate);
    return { schema: raw?.schema || raw || {}, source: relativeTo(config.root, candidate) };
  }
  const section = Array.isArray(blueprint.section) ? blueprint.section[0] : blueprint.section;
  const schema = fetchWidgetSchema(config, collectWidgetTypes(section));
  return { schema: schema?.schema || schema || {}, source: 'live widgets schema' };
}

function normalizeGapsForAudit(blueprint, errors) {
  const gaps = [];
  const rawGaps = blueprint.styleGaps;
  if (rawGaps === undefined) return gaps;
  if (!Array.isArray(rawGaps)) {
    errors.push({ code: 'style_gaps_not_array', path: 'styleGaps', message: 'blueprint.styleGaps must be an array.' });
    return gaps;
  }
  rawGaps.forEach((raw, index) => {
    const gapPath = `styleGaps[${index}]`;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      errors.push({ code: 'style_gap_not_object', path: gapPath, message: 'styleGap must be an object.' });
      return;
    }
    const cls = typeof raw.class === 'string' ? raw.class.trim() : '';
    if (!cls) errors.push({ code: 'style_gap_class_missing', path: `${gapPath}.class`, message: 'styleGap.class is required.' });
    else if (cls.startsWith('.') || /\s/.test(cls) || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(cls)) {
      errors.push({ code: 'style_gap_class_invalid', path: `${gapPath}.class`, message: `styleGap.class "${raw.class}" must be a single dot-free class name.` });
    }
    const target = typeof raw.target === 'string' ? raw.target.trim() : '';
    if (!target) errors.push({ code: 'style_gap_target_missing', path: `${gapPath}.target`, message: 'styleGap.target is required (id of the section, column or widget).' });
    const properties = [];
    if (!Array.isArray(raw.properties) || raw.properties.length === 0) {
      errors.push({ code: 'style_gap_properties_missing', path: `${gapPath}.properties`, message: 'styleGap.properties must be a non-empty array of CSS property names.' });
    } else {
      raw.properties.forEach((prop, pIndex) => {
        const value = typeof prop === 'string' ? prop.trim().toLowerCase() : '';
        if (!value || !/^(?:--[a-z0-9_-]+|-?[a-z][a-z0-9-]*)$/i.test(value)) {
          errors.push({ code: 'style_gap_properties_invalid', path: `${gapPath}.properties[${pIndex}]`, message: `Invalid CSS property name "${prop}".` });
        } else {
          properties.push(value);
        }
      });
    }
    const reason = typeof raw.reason === 'string' ? raw.reason.trim() : '';
    if (!reason) errors.push({ code: 'style_gap_reason_missing', path: `${gapPath}.reason`, message: 'styleGap.reason is required.' });
    const controlsChecked = new Map();
    const controlsCheckedEntries = [];
    if (!Array.isArray(raw.controlsChecked) || raw.controlsChecked.length === 0) {
      errors.push({ code: 'style_gap_controls_checked_missing', path: `${gapPath}.controlsChecked`, message: 'styleGap.controlsChecked must list the control keys checked.' });
    } else {
      raw.controlsChecked.forEach((entry, cIndex) => {
        const entryPath = `${gapPath}.controlsChecked[${cIndex}]`;
        if (typeof entry === 'string') {
          const key = entry.trim();
          if (!key) {
            errors.push({ code: 'style_gap_controls_checked_invalid', path: entryPath, message: 'Control key must be a non-empty string.' });
            return;
          }
          controlsCheckedEntries.push({ control: key, reason: null });
          return;
        }
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
          errors.push({ code: 'style_gap_controls_checked_invalid', path: entryPath, message: 'controlsChecked entries must be strings or { control, reason } objects.' });
          return;
        }
        const control = typeof entry.control === 'string'
          ? entry.control.trim()
          : (typeof entry.key === 'string' ? entry.key.trim() : (typeof entry.controlKey === 'string' ? entry.controlKey.trim() : ''));
        const entryReason = typeof entry.reason === 'string' ? entry.reason.trim() : '';
        if (!control) errors.push({ code: 'style_gap_controls_checked_invalid', path: `${entryPath}.control`, message: 'controlsChecked entry requires a non-empty "control" key.' });
        if (!entryReason) errors.push({ code: 'style_gap_controls_checked_invalid', path: `${entryPath}.reason`, message: 'controlsChecked entry requires a specific non-empty "reason" why the control cannot apply.' });
        if (control) {
          controlsCheckedEntries.push({ control, reason: entryReason || null });
          if (entryReason) controlsChecked.set(control, entryReason);
        }
      });
    }
    gaps.push({
      index,
      class: cls,
      target,
      properties,
      reason,
      controlsChecked,
      controlsCheckedEntries,
      valid: Boolean(cls && target && properties.length && reason && controlsCheckedEntries.length),
    });
  });
  return gaps;
}

function schemaControlKeys(entry) {
  if (!entry) return [];
  if (entry.controls && typeof entry.controls === 'object') return Object.keys(entry.controls);
  if (Array.isArray(entry.controlKeys)) return entry.controlKeys.map(String);
  return [];
}

function fileHashOrNull(file) {
  return file && pathExists(file) ? sha256(fs.readFileSync(file)) : null;
}

export function currentAuditHashes(config, blueprint, runId, options = {}) {
  const targets = resolveAuditTargets(config, blueprint, runId, options.profile || null);
  const css = {};
  for (const [key, target] of Object.entries(targets)) {
    css[key] = target && target.cssPath ? fileHashOrNull(target.cssPath) : null;
  }
  return {
    scssTreeHash: computeScssTreeHash(config.paths.themeDir).hash,
    css,
  };
}

/**
 * Audit SCSS changes for a run: compare each compiled CSS target against the
 * pre-build snapshot and verify every added/modified declaration is covered by
 * a styleGap entry and has no usable Live Edit control.
 */
export function runScssAudit(config, runId, options = {}) {
  const wp = workspacePaths(config, runId);
  const blueprint = readBlueprintForRun(config, runId);
  if (!blueprint) {
    throw new Error(`Run "${runId}" has no blueprint.json at ${wp.blueprint}; scss audit needs the blueprint styleGaps and target profile.`);
  }
  const baselineDir = path.join(wp.run, 'scss-baseline');
  const metaPath = path.join(baselineDir, 'baseline.json');
  const errors = [];
  const warnings = [];
  const declarationResults = [];
  const gaps = normalizeGapsForAudit(blueprint, errors);
  const section = Array.isArray(blueprint.section) ? blueprint.section[0] : blueprint.section;
  const nodes = collectSectionNodes(section);
  const targets = resolveAuditTargets(config, blueprint, runId, options.profile || null);

  let meta = null;
  try {
    meta = readJson(metaPath);
  } catch {
    meta = null;
  }
  if (!meta || typeof meta !== 'object') {
    errors.push({
      code: 'baseline_missing',
      path: relativeTo(config.root, metaPath),
      message: 'Pre-build compiled CSS snapshot is missing for this run. It is captured by "run create" or before the first "assets build --run <run-id>"; the run must be restarted or the baseline must exist before judging SCSS changes.',
    });
  }

  let schema = {};
  let schemaSource = null;
  let schemaError = null;
  try {
    const loaded = loadRunWidgetSchema(config, runId, blueprint, options);
    schema = loaded.schema || {};
    schemaSource = loaded.source;
  } catch (error) {
    schemaError = error;
  }

  const changedAll = [];
  if (meta && typeof meta === 'object') {
    for (const key of ['profile', 'theme', 'front']) {
      const target = targets[key];
      if (!target || !target.cssPath) continue;
      const baselineEntry = meta.targets?.[key];
      if (!baselineEntry) {
        errors.push({
          code: 'baseline_missing_for_target',
          path: key,
          message: `No pre-build snapshot for ${key} CSS (${relativeTo(config.root, target.cssPath)}).`,
        });
        continue;
      }
      const currentRel = relativeTo(config.root, target.cssPath);
      if (baselineEntry.cssPath && toPosix(baselineEntry.cssPath) !== toPosix(currentRel)) {
        errors.push({
          code: 'target_path_changed',
          path: key,
          message: `Baseline snapshot was captured for ${baselineEntry.cssPath} but the current ${key} CSS is ${currentRel}.`,
        });
      }
      const snapshotAbs = baselineEntry.snapshotFile ? path.join(baselineDir, baselineEntry.snapshotFile) : null;
      const baselineCss = baselineEntry.exists && snapshotAbs && pathExists(snapshotAbs)
        ? fs.readFileSync(snapshotAbs, 'utf8')
        : '';
      const currentExists = pathExists(target.cssPath);
      if (!currentExists) {
        if (baselineEntry.exists) {
          errors.push({
            code: 'compiled_css_missing',
            path: currentRel,
            message: `Compiled ${key} CSS is missing: ${currentRel}`,
          });
        }
        continue;
      }
      const currentCss = fs.readFileSync(target.cssPath, 'utf8');
      const parsed = parseCss(currentCss);
      for (const parseError of parsed.errors) {
        errors.push({ code: 'css_parse_error', path: currentRel, message: parseError.message });
      }
      const changed = diffCssDeclarations(baselineCss, currentCss);
      for (const decl of changed) {
        changedAll.push({ ...decl, targetKey: key, cssPath: currentRel });
      }
    }
  }

  if (schemaError && changedAll.length > 0) {
    errors.push({
      code: 'widget_schema_missing',
      path: 'widgets-schema.json',
      message: `Widget schema is unavailable (${schemaError.message}). Run "widgets schema --types section,column,<widgets> --out ${relativeTo(config.root, path.join(wp.run, 'widgets-schema.json'))}".`,
    });
  }

  for (const decl of changedAll) {
    const base = {
      target: decl.targetKey,
      cssFile: decl.cssPath,
      media: decl.media,
      selector: decl.selector,
      property: decl.property,
      value: decl.value,
      important: decl.important,
      change: decl.change,
      previousValue: decl.previousValue,
    };
    const selectorGaps = gaps.filter((gap) => gap.class && selectorContainsClass(decl.selector, gap.class));
    if (!selectorGaps.length) {
      declarationResults.push({
        ...base,
        state: 'fail',
        code: 'selector_not_in_stylegap',
        message: `Selector "${decl.selector}" does not contain the class of any styleGap.`,
        styleGap: null,
        matchedControls: [],
      });
      continue;
    }
    const gap = selectorGaps.find((item) => item.properties.includes(decl.property));
    if (!gap) {
      declarationResults.push({
        ...base,
        state: 'fail',
        code: 'property_not_in_stylegap',
        message: `Property "${decl.property}" is not listed in styleGap.properties for ${selectorGaps.map((g) => `.${g.class}`).join(', ')}.`,
        styleGap: { class: selectorGaps[0].class, target: selectorGaps[0].target },
        matchedControls: [],
      });
      continue;
    }
    const gapRef = { class: gap.class, target: gap.target };
    const targetNode = nodes.get(gap.target);
    if (!targetNode) {
      declarationResults.push({
        ...base,
        state: 'fail',
        code: 'style_gap_target_unknown',
        message: `styleGap target "${gap.target}" is not a section/column/widget id in the blueprint section.`,
        styleGap: gapRef,
        matchedControls: [],
      });
      continue;
    }
    if (!targetNode.classes.has(gap.class)) {
      declarationResults.push({
        ...base,
        state: 'fail',
        code: 'style_gap_class_not_on_target',
        message: `Class "${gap.class}" is not set on target "${gap.target}" (expected in ${targetNode.elType === 'widget' ? '_css_classes' : 'css_classes'}).`,
        styleGap: gapRef,
        matchedControls: [],
      });
      continue;
    }
    const schemaType = targetNode.elType === 'widget' ? targetNode.widgetType : targetNode.elType;
    const schemaEntry = schema?.[schemaType];
    if (!schemaEntry || schemaEntry.registered === false) {
      declarationResults.push({
        ...base,
        state: 'fail',
        code: 'widget_schema_missing',
        message: `No widget schema entry for target "${gap.target}" (${schemaType}).`,
        styleGap: gapRef,
        matchedControls: [],
      });
      continue;
    }
    const mapping = propertyMappingFor(decl.property);
    if (!mapping) {
      declarationResults.push({
        ...base,
        state: 'unmapped',
        code: 'property_unmapped',
        message: `Property "${decl.property}" is not in the CSS-property-to-control mapping table; it cannot be treated as passed.`,
        styleGap: gapRef,
        matchedControls: [],
      });
      continue;
    }
    const controlKeys = schemaControlKeys(schemaEntry);
    const { matchedControls } = matchingControlKeys(decl.property, controlKeys);
    if (!matchedControls.length) {
      declarationResults.push({
        ...base,
        state: 'pass',
        code: 'no_matching_control',
        styleGap: gapRef,
        schemaType,
        matchedControls: [],
      });
      continue;
    }
    if (isInnerDomDescendant(decl.selector, gap.class, config.scssAudit?.innerDomClasses)) {
      declarationResults.push({
        ...base,
        state: 'pass',
        code: 'inner_dom_selector',
        styleGap: gapRef,
        schemaType,
        matchedControls,
      });
      continue;
    }
    const missingExceptions = matchedControls.filter((key) => !gap.controlsChecked.has(key));
    if (missingExceptions.length) {
      declarationResults.push({
        ...base,
        state: 'fail',
        code: 'control_available',
        message: `${schemaType} has control(s) ${matchedControls.join(', ')} corresponding to "${decl.property}"; use Live Edit instead of SCSS (or record the exact control key + specific reason in styleGap.controlsChecked). Missing exception for: ${missingExceptions.join(', ')}.`,
        styleGap: gapRef,
        schemaType,
        matchedControls,
        missingControlExceptions: missingExceptions,
      });
    } else {
      const exceptionEntries = matchedControls.map((key) => ({ control: key, reason: gap.controlsChecked.get(key) }));
      declarationResults.push({
        ...base,
        state: 'warning',
        code: 'control_checked_exception',
        message: `${schemaType} control(s) ${matchedControls.join(', ')} exist for "${decl.property}" but styleGap.controlsChecked explains why they cannot apply: ${exceptionEntries.map((e) => `${e.control} — ${e.reason}`).join('; ')}. Needs user approval in the handoff.`,
        styleGap: gapRef,
        schemaType,
        matchedControls,
        controlExceptions: exceptionEntries,
      });
    }
  }

  for (const decl of declarationResults) {
    if (decl.state === 'warning') {
      warnings.push({
        code: decl.code,
        target: decl.target,
        cssFile: decl.cssFile,
        media: decl.media,
        selector: decl.selector,
        property: decl.property,
        styleGap: decl.styleGap,
        controls: decl.controlExceptions,
        message: decl.message,
      });
    }
  }
  const failures = declarationResults.filter((d) => d.state === 'fail');
  const unmapped = declarationResults.filter((d) => d.state === 'unmapped');
  const passes = declarationResults.filter((d) => d.state === 'pass');
  const ok = errors.length === 0 && failures.length === 0 && unmapped.length === 0;
  const latestHashes = currentAuditHashes(config, blueprint, runId, options.profile ? { profile: options.profile } : {});
  const report = {
    schemaVersion: 1,
    kind: 'leo-ui-kit.scss-audit',
    action: 'scss.audit',
    generatedAt: nowIso(),
    runId,
    ok,
    status: ok ? (warnings.length ? 'PASS_WITH_WARNINGS' : 'PASS') : 'FAIL',
    baseline: {
      dir: relativeTo(config.root, baselineDir),
      createdAt: meta?.createdAt || null,
      scssTree: meta?.scssTree || null,
      targets: meta?.targets || {},
    },
    schemaSource,
    styleGaps: gaps.map((gap) => ({
      index: gap.index,
      class: gap.class,
      target: gap.target,
      properties: gap.properties,
      controlsChecked: gap.controlsCheckedEntries,
    })),
    summary: {
      changedDeclarations: declarationResults.length,
      added: declarationResults.filter((d) => d.change === 'added').length,
      modified: declarationResults.filter((d) => d.change === 'modified').length,
      pass: passes.length,
      warning: warnings.length,
      fail: failures.length,
      unmapped: unmapped.length,
      errors: errors.length,
    },
    declarations: declarationResults,
    warnings,
    unmapped,
    errors,
    latestHashes,
  };
  ensureDir(wp.run);
  writeJson(path.join(wp.run, 'scss-audit.json'), report);
  return report;
}

/**
 * State gate: a run that modified SCSS must have a passing scss audit report
 * matching the latest SCSS tree and compiled CSS hashes.
 */
export function checkScssAuditForRun(config, runId) {
  if (!runId) return { required: false, ok: true, message: null };
  const wp = workspacePaths(config, runId);
  const blueprint = readBlueprintForRun(config, runId);
  const hasStyleGaps = Array.isArray(blueprint?.styleGaps) && blueprint.styleGaps.length > 0;
  const assetBuildExists = pathExists(path.join(wp.run, 'asset-build.json'));
  let meta = null;
  try {
    meta = readJson(path.join(wp.run, 'scss-baseline', 'baseline.json'));
  } catch {
    meta = null;
  }
  let scssChanged = false;
  let cssChanged = false;
  const current = currentAuditHashes(config, blueprint, runId);
  if (meta && typeof meta === 'object') {
    if (meta.scssTree?.hash && meta.scssTree.hash !== current.scssTreeHash) scssChanged = true;
    for (const [key, target] of Object.entries(meta.targets || {})) {
      const abs = target.cssPath ? path.resolve(config.root, target.cssPath) : null;
      const nowHash = abs ? fileHashOrNull(abs) : null;
      const beforeHash = target.exists ? target.sha256 : null;
      if (nowHash !== beforeHash) cssChanged = true;
    }
  }
  const required = hasStyleGaps || assetBuildExists || scssChanged || cssChanged;
  if (!required) return { required: false, ok: true, message: null };
  const reportPath = path.join(wp.run, 'scss-audit.json');
  if (!pathExists(reportPath)) {
    return {
      required: true,
      ok: false,
      message: `SCSS was modified in run "${runId}" but no scss audit report exists. Run "node scripts/leo.mjs scss audit --run ${runId}" after the latest assets build.`,
    };
  }
  const report = readJson(reportPath);
  if (report?.ok !== true || (report?.runId && report.runId !== runId)) {
    return {
      required: true,
      ok: false,
      message: `scss audit report "${reportPath}" is "${report?.status || 'FAIL'}"; fix FAIL/unmapped findings and rerun "scss audit --run ${runId}" before awaiting_user.`,
    };
  }
  const reportHashes = report.latestHashes || {};
  if (reportHashes.scssTreeHash !== current.scssTreeHash) {
    return {
      required: true,
      ok: false,
      message: `SCSS changed after the scss audit report was generated; rerun "node scripts/leo.mjs scss audit --run ${runId}" on the latest build.`,
    };
  }
  const cssKeys = new Set([...Object.keys(current.css || {}), ...Object.keys(reportHashes.css || {})]);
  for (const key of cssKeys) {
    if ((current.css?.[key] ?? null) !== (reportHashes.css?.[key] ?? null)) {
      return {
        required: true,
        ok: false,
        message: `Compiled ${key} CSS changed after the scss audit report was generated; rerun "node scripts/leo.mjs scss audit --run ${runId}" on the latest build.`,
      };
    }
  }
  return { required: true, ok: true, message: null, reportPath };
}

export { loadRunWidgetSchema, collectWidgetTypes };
