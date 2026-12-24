import { URL } from 'node:url';

const UI_ONLY_TYPES = new Set(['section', 'tab', 'heading', 'raw_html']);
const OPTION_TYPES = new Set(['select', 'choose', 'radio', 'choose_control']);
const PRODUCT_WIDGETS = new Set(['LeoProductCarousel', 'LeoProductTab']);
const STRUCTURED_MEDIA_TYPES = new Set(['media']);
const LINK_CONTROL_TYPES = new Set(['url']);
const IMAGE_KEY_RE = /(^|_)(image|thumbnail|photo|poster|logo)(_|$)/i;

function isObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function pathJoin(base, key) {
  return base ? `${base}.${key}` : String(key);
}

function addError(list, code, path, message) {
  list.push({ code, path, message });
}

function addWarning(list, code, path, message) {
  list.push({ code, path, message });
}

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function baseHost(config) {
  try {
    return new URL(config.baseUrl).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

function isShopDataImageUrl(url, config) {
  if (!/^https?:\/\//i.test(url)) return false;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host !== baseHost(config)) return false;
    const p = parsed.pathname;
    return /\/img\//i.test(p) || /\/modules\/leoblog\//i.test(p);
  } catch {
    return false;
  }
}

export function validateLinkUrl(value, path, errors, options = {}) {
  const label = options.label || 'URL';
  if (value === undefined || value === null) return;
  if (typeof value !== 'string') {
    addError(errors, 'url_not_string', path, `${label} must be a string.`);
    return;
  }
  const url = value.trim();
  if (!url) return;
  if (url === '#' || url === '#!') {
    if (options.allowPlaceholderLinks) {
      if (Array.isArray(options.warnings)) {
        addWarning(options.warnings, 'placeholder_link', path, `${label} uses "${url}" (explicitly allowed via --allow-placeholder-links).`);
      }
      return;
    }
    addError(errors, 'placeholder_link', path, `${label} is a placeholder "${url}". Use a real shop URL or an explicit anchor target.`);
    return;
  }
  if (/^javascript:/i.test(url)) {
    addError(errors, 'unsafe_link', path, `${label} uses javascript:.`);
    return;
  }
  if (/figma\.com\//i.test(url)) {
    addError(errors, 'figma_link', path, `${label} still points to Figma.`);
    return;
  }
  if (/^(file:|[A-Za-z]:[\\/]|\\\\|tmp[\\/]|themes?[\\/]|assets?[\\/]|\.{1,2}[\\/])/i.test(url) || /^\/(?!\/)/.test(url)) {
    addError(errors, 'local_or_temp_link', path, `${label} looks like a local/temp path: ${url}`);
  }
}

export function validateMediaUrl(value, path, errors, context, options = {}) {
  const label = options.label || 'Media URL';
  if (value === undefined || value === null || value === '') return;
  if (typeof value !== 'string') {
    addError(errors, 'media_url_not_string', path, `${label} must be a string.`);
    return;
  }
  const raw = value.trim();
  if (!raw) return;
  if (/^data:/i.test(raw)) {
    addError(errors, 'media_data_uri', path, `${label} uses a data: URI. New homepage media must be a public file URL.`);
    return;
  }
  if (/^(file:|[A-Za-z]:[\\/]|\\\\|tmp[\\/]|themes?[\\/]|assets?[\\/]|\.{1,2}[\\/])/i.test(raw) || /^\/(?!\/)/.test(raw)) {
    addError(errors, 'media_local_path', path, `${label} is a local/temp path: ${raw}`);
    return;
  }
  if (!/^https?:\/\//i.test(raw)) {
    addError(errors, 'media_not_absolute_url', path, `${label} must be an absolute public URL: ${raw}`);
    return;
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    addError(errors, 'media_invalid_url', path, `${label} is not a valid URL: ${raw}`);
    return;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const forbiddenHosts = context.forbiddenHosts || new Set();
  const allowLocalMedia = Boolean(context.allowLocalMedia);
  if (/^admin\./i.test(host) || /\/admin\/?/i.test(parsed.pathname) && /[?&](token|_token)=/i.test(parsed.search)) {
    addError(errors, 'media_admin_url', path, `${label} points at an admin URL instead of a public file URL: ${raw}`);
    return;
  }
  if (forbiddenHosts.has(host)) {
    addError(errors, 'media_source_hotlink', path, `${label} hotlinks the design/demo source host "${host}". Stage the file and upload it to Shopify Files first.`);
    return;
  }
  if (isShopDataImageUrl(raw, context.config)) return;
  if (host === baseHost(context.config)) {
    addError(errors, 'media_shop_non_data_path', path, `${label} points to the shop host outside the shop data (/img/, leoblog) paths. New homepage media must be uploaded to Shopify Files, not stored in the theme/module.`);
    return;
  }
  if (host === 'localhost' || host === '127.0.0.1' || host.endsWith('.local') || host === '::1') {
    if (!allowLocalMedia) {
      addError(errors, 'media_local_host', path, `${label} points at a local host. Use a public Shopify Files URL (shop data images under /img/ are the only local exception).`);
    }
    return;
  }
  if (parsed.protocol !== 'https:') {
    addError(errors, 'media_https_required', path, `${label} must use https for new homepage media: ${raw}`);
  }
}

function validateControlValue(control, value, path, errors, warnings, context) {
  if (!control) return;
  const type = control.type;
  if (type === 'repeater') {
    if (!Array.isArray(value)) {
      addError(errors, 'repeater_not_array', path, `Control "${control.name}" is a repeater and must be an array.`);
      return;
    }
    const fields = control.fields || {};
    value.forEach((item, index) => {
      const itemPath = `${path}[${index}]`;
      if (!isObject(item)) {
        addError(errors, 'repeater_item_not_object', itemPath, 'Repeater item must be an object.');
        return;
      }
      for (const [key, itemValue] of Object.entries(item)) {
        if (key === '_id' || key === 'id') continue;
        const field = fields[key];
        if (!field) {
          addError(errors, 'unknown_repeater_field', `${itemPath}.${key}`, `Unknown repeater field "${key}" in "${control.name}".`);
          continue;
        }
        if (UI_ONLY_TYPES.has(field.type)) continue;
        validateControlValue(field, itemValue, `${itemPath}.${key}`, errors, warnings, context);
      }
    });
    return;
  }
  if (type === 'url') {
    if (value === null || value === undefined || value === '') return;
    if (!isObject(value)) {
      addError(errors, 'url_not_object', path, `Control "${control.name}" (url) must be an object with { url, is_external, nofollow }.`);
      return;
    }
    if (typeof value.url !== 'string' && value.url !== undefined && value.url !== null) {
      addError(errors, 'url_value_not_string', `${path}.url`, 'URL "url" must be a string.');
      return;
    }
    if (value.url) validateLinkUrl(value.url, `${path}.url`, errors, { label: `Control "${control.name}" URL`, allowPlaceholderLinks: context.allowPlaceholderLinks, warnings });
    return;
  }
  if (type === 'media' || STRUCTURED_MEDIA_TYPES.has(type)) {
    if (value === null || value === undefined || value === '') return;
    if (!isObject(value)) {
      addError(errors, 'media_not_object', path, `Control "${control.name}" (media) must be an object with { url, id }.`);
      return;
    }
    if (typeof value.url !== 'string' && value.url !== undefined && value.url !== null) {
      addError(errors, 'media_value_not_string', `${path}.url`, 'Media "url" must be a string.');
      return;
    }
    if (value.url) {
      validateMediaUrl(value.url, `${path}.url`, errors, context, { label: `Control "${control.name}" media` });
    }
    return;
  }
  if (OPTION_TYPES.has(type) && control.options && control.options.length) {
    if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
      const normalized = String(value);
      if (normalized === '') return;
      const options = control.options.map(String);
      if (options.every((opt) => opt !== '' && Number.isFinite(Number(opt)))) {
        // Numeric selects (e.g. spacing 0..50 in steps of 5) are often clamped by the renderer
        // and existing content may store in-between values; allow any number in the option range.
        const numeric = Number(normalized);
        const min = Math.min(...options.map(Number));
        const max = Math.max(...options.map(Number));
        if (!Number.isFinite(numeric) || numeric < min || numeric > max) {
          addError(errors, 'invalid_option', path, `Value "${normalized}" is outside the numeric range ${min}-${max} of control "${control.name}".`);
        }
        return;
      }
      if (!options.includes(normalized)) {
        addError(errors, 'invalid_option', path, `Value "${normalized}" is not an option of control "${control.name}" (${options.join(', ')}).`);
      }
    }
    return;
  }
  if (type === 'icons') {
    if (value === null || value === undefined || value === '') return;
    if (!isObject(value)) {
      addError(errors, 'icons_shape', path, `Control "${control.name}" (icons) must be an object with value + library.`);
      return;
    }
    if (value.library === 'svg') {
      if (!isObject(value.value) || typeof value.value.url !== 'string') {
        addError(errors, 'icons_shape', path, `Control "${control.name}" (icons/svg) expects value to be { url, id? } with library: "svg".`);
      }
      return;
    }
    if (typeof value.value !== 'string') {
      addError(errors, 'icons_shape', path, `Control "${control.name}" (icons) must be an object with value + library.`);
    }
    return;
  }
  if (type === 'slider') {
    if (value === null || value === undefined || value === '' || typeof value === 'number') return;
    if (Array.isArray(value) || typeof value !== 'object') {
      addError(errors, 'slider_shape', path, `Control "${control.name}" (slider) expects an object like { unit, size }.`);
      return;
    }
    if (!('size' in value) && !('sizes' in value)) {
      addWarning(warnings, 'slider_no_size', path, `Slider "${control.name}" has no size/sizes property.`);
    }
    return;
  }
  if ((type === 'textarea' || type === 'wysiwyg' || type === 'code' || type === 'text') && typeof value === 'string') {
    if (/<style\b/i.test(value)) {
      addError(errors, 'inline_style_tag', path, 'Custom CSS (<style>) is not allowed inside widget HTML/content. Use Live Edit controls or scoped SCSS with a dedicated class.');
    }
    if (/\sstyle\s*=/i.test(value)) {
      addError(errors, 'inline_style_attribute', path, 'Inline style attributes are not allowed inside widget HTML/content. Use Live Edit controls or scoped SCSS.');
    }
    if (/<script\b/i.test(value)) {
      addError(errors, 'script_tag', path, 'A <script> tag is not allowed inside widget content.');
    }
  }
}

function settingsUrlStrings(settings, control, controlName, value) {
  // Used only for keys named like URLs when the schema does not declare a url/media control.
  if (typeof value === 'string' && /(url|link|image|video|poster)$/i.test(controlName) && !control) {
    return value;
  }
  return null;
}

export function validateSettings(settings, schemaEntry, nodeType, path, errors, warnings, context) {
  if (!isObject(settings)) {
    addError(errors, 'settings_not_object', path, 'settings must be an object.');
    return;
  }
  const controls = schemaEntry?.controls || {};
  for (const [key, value] of Object.entries(settings)) {
    const controlPath = pathJoin(path, key);
    const control = controls[key];
    // Structural Elementor/Leo fields not registered as controls:
    // columns use _column_size for the elementor-col-<size> class and editor presets.
    if (nodeType === 'column' && key === '_column_size') {
      const size = Number(value);
      if (!Number.isFinite(size) || size <= 0 || size > 100) {
        addError(errors, 'column_size_invalid', controlPath, 'Column _column_size must be a number from 1 to 100.');
      }
      continue;
    }
    if (control && UI_ONLY_TYPES.has(control.type) && control.type !== 'raw_html') {
      addError(errors, 'ui_control_as_value', controlPath, `"${key}" is an editor UI control, not a saved setting.`);
      continue;
    }
    if (!control) {
      addError(errors, 'unknown_control', controlPath, `Setting "${key}" is not a control of ${nodeType}. Check the runtime schema; do not copy settings from a similar widget.`);
      const maybe = settingsUrlStrings(settings, null, key, value);
      if (maybe) validateLinkUrl(maybe, controlPath, errors, { label: `Setting "${key}"`, allowPlaceholderLinks: context.allowPlaceholderLinks, warnings });
      continue;
    }
    if (control.type === 'media' && typeof value === 'string') {
      validateMediaUrl(value, controlPath, errors, context, { label: `Setting "${key}"` });
      continue;
    }
    validateControlValue(control, value, controlPath, errors, warnings, context);
  }

  // Key policy for scoped CSS classes.
  if (nodeType === 'section' || nodeType === 'column') {
    if (Object.prototype.hasOwnProperty.call(settings, '_css_classes')) {
      addError(errors, 'wrong_class_key', pathJoin(path, '_css_classes'), `${nodeType} must use "css_classes", not "_css_classes".`);
    }
    if (settings.css_classes !== undefined && settings.css_classes !== null && settings.css_classes !== '') {
      checkClassSetting(settings.css_classes, pathJoin(path, 'css_classes'), errors);
    }
  } else {
    if (Object.prototype.hasOwnProperty.call(settings, 'css_classes')) {
      addError(errors, 'wrong_class_key', pathJoin(path, 'css_classes'), 'Widgets must use "_css_classes", not "css_classes".');
    }
    if (settings._css_classes !== undefined && settings._css_classes !== null && settings._css_classes !== '') {
      checkClassSetting(settings._css_classes, pathJoin(path, '_css_classes'), errors);
    }
  }
}

function checkClassSetting(value, path, errors) {
  if (typeof value !== 'string') {
    addError(errors, 'class_not_string', path, 'CSS class setting must be a string.');
    return;
  }
  if (value.includes('.')) {
    addError(errors, 'class_contains_dot', path, `CSS class value "${value}" must not contain dots. Enter class names without a leading "." .`);
  }
  if (value.includes('#')) {
    addError(errors, 'class_contains_hash', path, `CSS class value "${value}" must not contain "#".`);
  }
  for (const token of value.split(/\s+/).filter(Boolean)) {
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(token)) {
      addError(errors, 'invalid_class_name', path, `CSS class token "${token}" is invalid. Use meaningful letters/numbers/hyphens, e.g. "aceno-home-hero".`);
    }
  }
}

function validateProductWidget(node, settings, path, errors, warnings, context) {
  const { runtime, blueprint } = context;
  const type = node.widgetType;
  const approvedRaw = blueprint.decisions?.approvedTemplateKeys;
  const approved = new Set(Array.isArray(approvedRaw) ? approvedRaw.map(String) : []);
  const validTemplates = new Map((runtime.productListTemplates || []).map((tpl) => [String(tpl.plistKey), tpl]));
  const homeKey = String(runtime.homeCategory?.optionKey || '');
  const checkTemplate = (value, valuePath, contextLabel) => {
    if (value === undefined || value === null || value === '') {
      addError(errors, 'product_template_missing', valuePath, `${contextLabel}: source_pl is empty. You must ask the user to choose a Product List template.`);
      return;
    }
    const key = String(value);
    if (key === 'default') {
      addError(errors, 'product_template_default', valuePath, `${contextLabel}: source_pl="default" is forbidden for this project. Ask the user to choose a real Product List template.`);
      return;
    }
    if (!approved.has(key)) {
      addError(errors, 'product_template_not_approved', valuePath, `${contextLabel}: template "${key}" is not in decisions.approvedTemplateKeys. Ask the user to choose a template before saving a product widget.`);
    }
    const tpl = validTemplates.get(key);
    if (!tpl) {
      addError(errors, 'product_template_unknown', valuePath, `${contextLabel}: Product List template "${key}" does not exist for this shop.`);
      return;
    }
    if (tpl.themeTemplate?.exists !== true) {
      addError(errors, 'product_template_file_missing', valuePath, `${contextLabel}: theme file for "${key}" does not exist (${tpl.themeTemplate?.path || 'unknown path'}).`);
    }
    if (tpl.shopActive !== true) {
      addError(errors, 'product_template_inactive', valuePath, `${contextLabel}: Product List template "${key}" is not active for this shop.`);
    }
    if (tpl.recordActive === false) {
      addWarning(warnings, 'product_template_record_inactive', valuePath, `${contextLabel}: Product List record "${key}" has recordActive=false; shop activation is what the selector checks.`);
    }
  };
  const checkSource = (source, category, sourcePath, contextLabel) => {
    if (source !== 'c') {
      addError(errors, 'product_source_not_category', sourcePath, `${contextLabel}: source must be "c" (Products in Category), got ${JSON.stringify(source)}.`);
    }
    if (!homeKey) {
      addError(errors, 'product_home_category_unknown', sourcePath, 'Runtime does not expose the Home category option key.');
    } else if (String(category ?? '') !== homeKey) {
      addError(errors, 'product_category_not_home', sourcePath, `${contextLabel}: category must be the Home option key "${homeKey}" from runtime, got ${JSON.stringify(category)}.`);
    }
  };

  if (type === 'LeoProductCarousel') {
    checkSource(settings.source, settings.category, pathJoin(path, 'settings.source'), 'Products');
    checkTemplate(settings.source_pl, pathJoin(path, 'settings.source_pl'), 'Products');
  } else {
    if (Object.prototype.hasOwnProperty.call(settings, 'source_pl') && settings.source_pl !== '' && settings.source_pl !== null) {
      addError(errors, 'product_template_wrong_scope', pathJoin(path, 'settings.source_pl'), 'Products Tabs stores source_pl inside each items[] entry, not at widget level.');
    }
    const items = settings.items;
    if (!Array.isArray(items) || !items.length) {
      addError(errors, 'product_tabs_items_missing', pathJoin(path, 'settings.items'), 'Products Tabs requires a non-empty items[] repeater.');
      return;
    }
    items.forEach((item, index) => {
      const itemPath = `${path}.settings.items[${index}]`;
      if (!isObject(item)) return;
      checkSource(item.source, item.category, `${itemPath}.source`, `Products Tabs item #${index + 1}`);
      checkTemplate(item.source_pl, `${itemPath}.source_pl`, `Products Tabs item #${index + 1}`);
    });
  }
}

function validateModuleBindings(node, settings, path, errors, warnings, context) {
  const { runtime } = context;
  const type = node.widgetType;
  if (type === 'LeoBootstrapmenu') {
    const source = settings.source;
    if (source && source !== 'n') {
      const group = (runtime.menuGroups || []).find((g) => String(g.randkey) === String(source));
      if (!group) {
        addError(errors, 'menu_group_missing', pathJoin(path, 'settings.source'), `LeoBootstrapmenu.source "${source}" is not a menu group randkey in this shop.`);
      }
    }
  }
  if (type === 'LeoSlideshow') {
    if (Object.prototype.hasOwnProperty.call(settings, 'source') && settings.source !== '' && settings.source !== null) {
      addError(errors, 'slideshow_legacy_source', pathJoin(path, 'settings.source'), 'LeoSlideshow.source is legacy and inactive. Use source__desktop / source__tablet / source__mobile.');
    }
    const groups = runtime.slideshowGroups || [];
    for (const key of ['source__desktop', 'source__tablet', 'source__mobile']) {
      const value = settings[key];
      if (value && value !== 'n') {
        const group = groups.find((g) => String(g.randkey) === String(value));
        if (!group) {
          addError(errors, 'slideshow_group_missing', pathJoin(path, `settings.${key}`), `LeoSlideshow.${key} "${value}" is not a slideshow group randkey in this shop.`);
        }
      } else if (key === 'source__desktop') {
        addError(errors, 'slideshow_desktop_missing', pathJoin(path, `settings.${key}`), 'LeoSlideshow needs a real desktop group randkey in source__desktop.');
      } else {
        addWarning(warnings, 'slideshow_variant_missing', pathJoin(path, `settings.${key}`), `LeoSlideshow.${key} is empty; verify the renderer falls back as intended.`);
      }
    }
  }
  if (type === 'LeoModule') {
    const mod = settings.module;
    if (mod) {
      const info = runtime.modules?.[mod];
      if (!info || !info.active) {
        addError(errors, 'module_not_active', pathJoin(path, 'settings.module'), `LeoModule.module "${mod}" is not an active module in runtime.`);
      }
    }
  }
  if (type === 'LeoBlog' && settings.source === 'c' && settings.category) {
    const exists = (runtime.blog?.categories || []).some((c) => String(c.id) === String(settings.category));
    if (!exists) {
      addError(errors, 'blog_category_missing', pathJoin(path, 'settings.category'), `LeoBlog.category "${settings.category}" does not exist in leoblog categories.`);
    }
  }
}

function validateNode(node, path, context, state, parentType = null, isInner = false) {
  const { schema, errors, warnings, runtime, blueprint } = context;
  if (!isObject(node)) {
    addError(errors, 'node_not_object', path, 'Element must be an object.');
    return;
  }
  const elType = node.elType;
  if (!elType) {
    addError(errors, 'element_type_missing', path, 'Element is missing elType.');
    return;
  }
  if (node.id === undefined || node.id === null || String(node.id).trim() === '') {
    addError(errors, 'element_id_missing', path, 'Element is missing a non-empty id.');
  } else {
    const id = String(node.id);
    if (!/^[A-Za-z0-9_-]+$/.test(id)) {
      addError(errors, 'element_id_invalid', path, `Element id "${id}" should use letters, numbers, "_" or "-".`);
    }
    if (state.ids.has(id)) {
      addError(errors, 'element_id_duplicate', path, `Element id "${id}" is duplicated in the section.`);
    }
    state.ids.add(id);
  }
  if (elType !== 'section' && elType !== 'column' && elType !== 'widget') {
    addError(errors, 'invalid_el_type', path, `Unknown elType "${elType}".`);
    return;
  }
  if (elType === 'section' && parentType !== null && !node.isInner) {
    addError(errors, 'inner_section_flag', path, 'Nested sections must set isInner=true.');
  }
  if (elType === 'section' && parentType === 'widget') {
    addError(errors, 'invalid_nesting', path, 'Sections cannot be children of widgets.');
  }
  if (elType === 'column' && parentType !== 'section') {
    addError(errors, 'invalid_nesting', path, 'Columns must be direct children of a section.');
  }
  if (elType === 'widget' && parentType !== 'column') {
    addError(errors, 'invalid_nesting', path, 'Widgets must be direct children of a column.');
  }
  if (parentType === 'widget' && elType !== 'widget') {
    addError(errors, 'invalid_nesting', path, 'Widgets cannot contain child elements.');
  }
  const settings = node.settings === undefined ? {} : node.settings;
  if (!isObject(settings)) {
    addError(errors, 'settings_not_object', pathJoin(path, 'settings'), 'settings must be an object.');
  }
  if (elType === 'widget') {
    const widgetType = node.widgetType;
    if (!widgetType) {
      addError(errors, 'widget_type_missing', path, 'Widget is missing widgetType.');
    } else {
      const entry = schema[widgetType];
      state.widgetTypes.add(widgetType);
      if (!entry) {
        addError(errors, 'widget_schema_missing', path, `No runtime schema was loaded for widget "${widgetType}".`);
      } else if (!entry.registered) {
        addError(errors, 'widget_not_registered', path, `Widget "${widgetType}" is not registered by Widgets_Manager.`);
      } else {
        if (entry.editable === false) {
          addError(errors, 'widget_not_editable', path, `Widget "${widgetType}" is marked editable=false (Leo API license inactive?).`);
        }
        validateSettings(settings, entry, 'widget', pathJoin(path, 'settings'), errors, warnings, context);
        if (PRODUCT_WIDGETS.has(widgetType)) validateProductWidget(node, settings, path, errors, warnings, context);
        validateModuleBindings(node, settings, path, errors, warnings, context);
      }
    }
  } else {
    const entryName = elType; // section | column
    const entry = schema[entryName];
    if (!entry || !entry.registered) {
      addError(errors, 'element_schema_missing', path, `No runtime schema for ${elType}.`);
    } else {
      validateSettings(settings, entry, elType, pathJoin(path, 'settings'), errors, warnings, context);
    }
  }
  const children = node.elements === undefined ? [] : node.elements;
  if (!Array.isArray(children)) {
    addError(errors, 'elements_not_array', pathJoin(path, 'elements'), 'elements must be an array.');
    return;
  }
  if (elType === 'widget' && children.length > 0) {
    addError(errors, 'widget_has_children', pathJoin(path, 'elements'), 'Widgets must have an empty elements array.');
  }
  if (elType === 'section') {
    if (children.length === 0) {
      addError(errors, 'empty_section', pathJoin(path, 'elements'), 'Section has no columns.');
    }
    children.forEach((child, index) => {
      if (child?.elType !== 'column') addError(errors, 'section_child_not_column', `${path}.elements[${index}]`, 'Sections may only contain columns.');
      validateNode(child, `${path}.elements[${index}]`, context, state, 'section', true);
    });
  } else if (elType === 'column') {
    if (children.length === 0) {
      addWarning(warnings, 'empty_column', pathJoin(path, 'elements'), 'Column has no widgets.');
    }
    children.forEach((child, index) => {
      const type = child?.elType;
      if (type !== 'widget' && !(type === 'section' && child?.isInner)) {
        addError(errors, 'column_child_invalid', `${path}.elements[${index}]`, 'Columns may contain widgets or inner sections (isInner=true).');
      }
      validateNode(child, `${path}.elements[${index}]`, context, state, 'column', true);
    });
  }
}

function collectMediaUrls(value, out = []) {
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value)) out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach((v) => collectMediaUrls(v, out));
    return out;
  }
  if (isObject(value)) {
    if (typeof value.url === 'string' && value.url) out.push(value.url);
    Object.values(value).forEach((v) => collectMediaUrls(v, out));
  }
  return out;
}

function normalizeSection(blueprint, errors) {
  if (!blueprint.section) {
    addError(errors, 'section_missing', 'section', 'Blueprint must contain "section" (a single top-level section object).');
    return null;
  }
  if (Array.isArray(blueprint.section)) {
    if (blueprint.section.length !== 1) {
      addError(errors, 'multiple_sections', 'section', `Blueprint must describe exactly one section; received ${blueprint.section.length}.`);
    }
    return blueprint.section[0] || null;
  }
  if (blueprint.sections !== undefined) {
    addError(errors, 'sections_field_forbidden', 'sections', 'Use "section" for one section; "sections" is not allowed.');
  }
  return blueprint.section;
}

function collectStyleGapNodes(section) {
  const nodes = new Map();
  const walk = (node) => {
    if (!isObject(node)) return;
    const settings = isObject(node.settings) ? node.settings : {};
    const rawClasses = node.elType === 'widget' ? settings._css_classes : settings.css_classes;
    if (node.id !== undefined && node.id !== null) {
      nodes.set(String(node.id), {
        elType: node.elType,
        widgetType: node.widgetType || null,
        classes: new Set(String(rawClasses || '').split(/\s+/).filter(Boolean)),
      });
    }
    if (Array.isArray(node.elements)) node.elements.forEach(walk);
  };
  if (Array.isArray(section)) section.forEach(walk);
  else walk(section);
  return nodes;
}

function validateStyleGaps(blueprint, section, context) {
  const { errors } = context;
  if (blueprint.styleGaps === undefined) return;
  if (!Array.isArray(blueprint.styleGaps)) {
    addError(errors, 'style_gaps_not_array', 'styleGaps', 'blueprint.styleGaps must be an array.');
    return;
  }
  const nodes = collectStyleGapNodes(section);
  blueprint.styleGaps.forEach((gap, index) => {
    const path = `styleGaps[${index}]`;
    if (!isObject(gap)) {
      addError(errors, 'style_gap_not_object', path, 'Each styleGap must be an object.');
      return;
    }
    let cls = '';
    if (typeof gap.class !== 'string' || !gap.class.trim()) {
      addError(errors, 'style_gap_class_missing', `${path}.class`, 'styleGap.class is required (dot-free class attached to the target element).');
    } else {
      cls = gap.class.trim();
      if (cls.startsWith('.') || /\s/.test(cls) || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(cls)) {
        addError(errors, 'style_gap_class_invalid', `${path}.class`, `styleGap.class "${gap.class}" must be a single dot-free class name (letters/numbers/hyphens).`);
      }
    }
    if (typeof gap.target !== 'string' || !gap.target.trim()) {
      addError(errors, 'style_gap_target_missing', `${path}.target`, 'styleGap.target is required: the id of the section, column or widget that carries the class.');
    } else {
      const targetId = gap.target.trim();
      const nodeInfo = nodes.get(targetId);
      if (!nodeInfo) {
        addError(errors, 'style_gap_target_unknown', `${path}.target`, `styleGap.target "${targetId}" does not match any section/column/widget id in the section.`);
      } else if (cls && !nodeInfo.classes.has(cls)) {
        addError(errors, 'style_gap_class_not_on_target', `${path}.class`, `Class "${cls}" is not set on target "${targetId}" (add it to ${nodeInfo.elType === 'widget' ? '_css_classes' : 'css_classes'} or fix the target).`);
      }
    }
    if (!Array.isArray(gap.properties) || gap.properties.length === 0) {
      addError(errors, 'style_gap_properties_missing', `${path}.properties`, 'styleGap.properties must be a non-empty array of CSS property names.');
    } else {
      gap.properties.forEach((prop, pIndex) => {
        const value = typeof prop === 'string' ? prop.trim() : '';
        if (!value) {
          addError(errors, 'style_gap_properties_invalid', `${path}.properties[${pIndex}]`, 'CSS property names must be non-empty strings.');
        } else if (!/^(?:--[a-z0-9_-]+|-?[a-z][a-z0-9-]*)$/i.test(value)) {
          addError(errors, 'style_gap_properties_invalid', `${path}.properties[${pIndex}]`, `Invalid CSS property name "${prop}".`);
        }
      });
    }
    if (typeof gap.reason !== 'string' || !gap.reason.trim()) {
      addError(errors, 'style_gap_reason_missing', `${path}.reason`, 'styleGap.reason is required.');
    }
    if (!Array.isArray(gap.controlsChecked) || gap.controlsChecked.length === 0) {
      addError(errors, 'style_gap_controls_checked_missing', `${path}.controlsChecked`, 'styleGap.controlsChecked must list the control keys checked (use { control, reason } when a control exists but cannot apply).');
    } else {
      gap.controlsChecked.forEach((entry, cIndex) => {
        const entryPath = `${path}.controlsChecked[${cIndex}]`;
        if (typeof entry === 'string') {
          if (!entry.trim()) addError(errors, 'style_gap_controls_checked_invalid', entryPath, 'Control key must be a non-empty string.');
          return;
        }
        if (!isObject(entry)) {
          addError(errors, 'style_gap_controls_checked_invalid', entryPath, 'controlsChecked entries must be strings or { control, reason } objects.');
          return;
        }
        const control = typeof entry.control === 'string'
          ? entry.control.trim()
          : (typeof entry.key === 'string' ? entry.key.trim() : (typeof entry.controlKey === 'string' ? entry.controlKey.trim() : ''));
        if (!control) {
          addError(errors, 'style_gap_controls_checked_invalid', `${entryPath}.control`, 'controlsChecked entry requires a non-empty "control" key.');
        }
        if (typeof entry.reason !== 'string' || !entry.reason.trim()) {
          addError(errors, 'style_gap_controls_checked_invalid', `${entryPath}.reason`, 'controlsChecked entry requires a specific non-empty "reason" why the control cannot produce the property.');
        }
      });
    }
  });
}

export function validateBlueprint(blueprint, options) {
  const errors = [];
  const warnings = [];
  const runtime = options.runtime;
  const schema = options.schema?.schema || options.schema || {};
  const config = options.config;
  const target = blueprint?.target || {};
  const decisions = blueprint?.decisions || {};
  const forbiddenHosts = new Set();
  const addHosts = (hosts) => {
    for (const host of Array.isArray(hosts) ? hosts : []) {
      if (typeof host === 'string' && host.trim()) forbiddenHosts.add(host.toLowerCase().replace(/^www\./, ''));
    }
  };
  addHosts(blueprint?.designSource?.hosts);
  addHosts(blueprint?.designSource?.referenceHosts);
  addHosts(blueprint?.target?.referenceHosts);
  addHosts(config?.media?.forbiddenSourceHosts);
  const context = { errors, warnings, runtime, blueprint, schema, config, forbiddenHosts, allowPlaceholderLinks: Boolean(options.allowPlaceholderLinks) };
  const state = { ids: new Set(), widgetTypes: new Set() };

  if (Number(blueprint?.schemaVersion || 1) !== 1) {
    addError(errors, 'blueprint_version', 'schemaVersion', 'Unsupported blueprint schemaVersion.');
  }
  if (!runtime || !runtime.shop) {
    addError(errors, 'runtime_missing', 'runtime', 'Validation requires a runtime snapshot.');
    return { ok: false, errors, warnings, info: {} };
  }
  if (!config) {
    addError(errors, 'config_missing', 'config', 'Validation requires project config.');
  }

  // Target / scope checks.
  const shopId = Number(target.shopId ?? target.idShop);
  if (!Number.isFinite(shopId) || shopId !== Number(runtime.shop?.id)) {
    addError(errors, 'target_shop_mismatch', 'target.shopId', `Target shop ${target.shopId ?? target.idShop} does not match runtime shop ${runtime.shop?.id}.`);
  }
  const defaultLang = Number(runtime.language?.defaultId);
  if (Number(target.idLang) !== defaultLang) {
    addError(errors, 'target_lang_not_default', 'target.idLang', `Only the shop default language (#${defaultLang}) may be written. Received ${JSON.stringify(target.idLang)}.`);
  }
  if (target.language !== undefined && target.language !== 'default' && Number(target.language) !== defaultLang) {
    addError(errors, 'target_language_not_default', 'target.language', 'Only the default language may be written; do not duplicate or edit other languages.');
  }
  const profile = (runtime.profiles || []).find((p) => Number(p.id) === Number(target.profileId));
  if (!profile) {
    addError(errors, 'target_profile_missing', 'target.profileId', `Profile ${target.profileId ?? '(missing)'} does not exist in runtime.`);
  } else {
    if (!target.hook) {
      addError(errors, 'target_hook_missing', 'target.hook', 'target.hook is required (e.g. displayHome, displayTop, displayFooter).');
    } else {
      const mapping = profile.hooks?.[target.hook];
      if (!mapping) {
        addError(errors, 'target_hook_unmapped', 'target.hook', `Hook "${target.hook}" has no content mapping in profile "${profile.name}".`);
      } else {
        if (Number(target.contentId) !== Number(mapping.contentId)) {
          addError(errors, 'target_content_mismatch', 'target.contentId', `target.contentId ${target.contentId} does not match profile ${profile.id} hook ${target.hook} -> ${mapping.contentId}.`);
        }
        if (target.contentKey && String(target.contentKey) !== String(mapping.contentKey)) {
          addError(errors, 'target_content_key_mismatch', 'target.contentKey', `target.contentKey "${target.contentKey}" does not match runtime "${mapping.contentKey}".`);
        }
      }
    }
  }
  const content = (runtime.contents || []).find((c) => Number(c.id) === Number(target.contentId));
  if (!content) {
    addError(errors, 'target_content_missing', 'target.contentId', `Content ${target.contentId} was not found for this shop.`);
  } else {
    if (!content.jsonValid) {
      addError(errors, 'target_content_invalid_json', 'target.contentId', `Current content is not valid JSON: ${content.jsonError}`);
    }
    if (!target.baseContentHash) {
      addError(errors, 'base_hash_missing', 'target.baseContentHash', 'target.baseContentHash is required so the apply step can refuse overwriting concurrent edits.');
    } else if (String(target.baseContentHash) !== String(content.contentHash)) {
      addError(errors, 'base_hash_mismatch', 'target.baseContentHash', 'Runtime content hash differs from target.baseContentHash. Re-run preflight and regenerate the blueprint.');
    }
  }
  const mode = target.mode || 'append';
  const allowedModes = new Set(['append', 'replace', 'insert-after', 'insert-before']);
  if (!allowedModes.has(mode)) {
    addError(errors, 'target_mode_invalid', 'target.mode', `Mode must be one of ${[...allowedModes].join(', ')}.`);
  }
  const existingSectionIds = new Set((content?.sections || []).map((s) => String(s.id)));
  if (mode !== 'append') {
    if (!target.targetSectionId) {
      addError(errors, 'target_section_id_missing', 'target.targetSectionId', `Mode "${mode}" requires target.targetSectionId.`);
    } else if (!existingSectionIds.has(String(target.targetSectionId))) {
      addError(errors, 'target_section_missing', 'target.targetSectionId', `Target section "${target.targetSectionId}" does not exist in content ${target.contentId}.`);
    }
  }

  // Section structure and control checks.
  const section = normalizeSection(blueprint, errors);
  if (section) {
    if (!isObject(section)) {
      addError(errors, 'section_not_object', 'section', 'Section must be an object.');
    } else {
      if (section.elType !== 'section') {
        addError(errors, 'section_el_type', 'section.elType', 'Top-level element must have elType "section".');
      }
      if (section.isInner) {
        addError(errors, 'section_is_inner', 'section.isInner', 'Top-level section must not be isInner=true.');
      }
      if (section.id !== undefined && section.id !== null) {
        const id = String(section.id);
        if (mode !== 'replace' && existingSectionIds.has(id)) {
          addError(errors, 'section_id_exists', 'section.id', `Section id "${id}" already exists in content ${target.contentId}. Use a new id for ${mode}.`);
        }
        if (mode === 'replace' && id !== String(target.targetSectionId) && existingSectionIds.has(id)) {
          addError(errors, 'section_id_exists', 'section.id', `Section id "${id}" already exists in another section of content ${target.contentId}.`);
        }
      }
      validateNode(section, 'section', context, state, null, false);
    }
  }
  validateStyleGaps(blueprint, section, context);

  // Blueprint-level decision consistency.
  if (Array.isArray(decisions.approvedTemplateKeys)) {
    const valid = new Map((runtime.productListTemplates || []).map((tpl) => [String(tpl.plistKey), tpl]));
    for (const key of decisions.approvedTemplateKeys) {
      const k = String(key);
      if (k === 'default') {
        addError(errors, 'approved_default_template', 'decisions.approvedTemplateKeys', '"default" cannot be an approved Product List template.');
        continue;
      }
      const tpl = valid.get(k);
      if (!tpl) {
        addError(errors, 'approved_template_unknown', 'decisions.approvedTemplateKeys', `Approved template "${k}" does not exist in runtime.`);
      } else if (tpl.themeTemplate?.exists !== true || tpl.shopActive !== true) {
        addError(errors, 'approved_template_unusable', 'decisions.approvedTemplateKeys', `Approved template "${k}" is missing its theme .tpl file or is inactive for this shop.`);
      }
    }
  } else if (decisions.approvedTemplateKeys !== undefined) {
    addError(errors, 'approved_templates_not_array', 'decisions.approvedTemplateKeys', 'decisions.approvedTemplateKeys must be an array of plist_key values chosen by the user.');
  }

  const usedTemplates = new Set();
  const productTemplateKeys = new Set();
  if (section && isObject(section)) {
    const walk = (node) => {
      if (!isObject(node)) return;
      if (node.elType === 'widget' && PRODUCT_WIDGETS.has(node.widgetType)) {
        const s = node.settings || {};
        if (node.widgetType === 'LeoProductCarousel' && s.source_pl) productTemplateKeys.add(String(s.source_pl));
        if (node.widgetType === 'LeoProductTab' && Array.isArray(s.items)) {
          s.items.forEach((it) => { if (it?.source_pl) productTemplateKeys.add(String(it.source_pl)); });
        }
      }
      (node.elements || []).forEach(walk);
    };
    walk(section);
    productTemplateKeys.forEach((k) => usedTemplates.add(k));
  }

  const mediaUrls = [];
  if (section) collectMediaUrls(section, mediaUrls);
  const externalMediaUrls = [...new Set(mediaUrls)].filter((u) => /^https?:\/\//i.test(u));
  const info = {
    sectionId: section && isObject(section) ? section.id : null,
    mode,
    target: {
      profileId: target.profileId,
      hook: target.hook,
      contentId: target.contentId,
      contentKey: target.contentKey,
      idLang: target.idLang,
      shopId,
      mode,
      targetSectionId: target.targetSectionId || null,
    },
    widgetTypes: [...state.widgetTypes],
    productTemplateKeys: [...usedTemplates],
    mediaUrls: externalMediaUrls,
  };
  return { ok: errors.length === 0, errors, warnings, info };
}
