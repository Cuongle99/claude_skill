# Blueprint conventions (shared)

Shared data-binding, widget-mapping, Live Edit and `designSource` conventions for **leo-blueprint**. The flow, inputs and commands live in `skills/leo-blueprint/SKILL.md`.

Widget-specific rules live in `references/widgets/<widget>.md`. After mapping the design to widgets, read **only** the files for widget types you actually use (e.g. `LeoProductCarousel.md`, `LeoProductTab.md`, `LeoBlockCarousel.md`, `LeoAjaxSearch.md`, `LeoBootstrapmenu.md`, `shopping-cart.md`, `sign-in.md`); skip the rest.

## Widget mapping

For each design component choose the least-specialized registered Leo widget/module that expresses the real behavior:

- static hero/banner → `image-box`, `image` + `heading`/`button`, or Leo images; interactive slider → `LeoSlideshow` (module data);
- navigation → `LeoBootstrapmenu`, `LeoAjaxSearch`, `shopping-cart`, `sign-in` only with real data/modules enabled;
- products → `LeoProductCarousel` / `LeoProductTab` (see `references/widgets/LeoProductCarousel.md` / `LeoProductTab.md`);
- links/footer → `LeoBlockLink`; blog → `LeoBlog`; hotspots → `LeoHotspot`; etc.

Do not approximate purchase/account/cart behavior with static HTML (`html`/`LeoGenCode`) when a connected widget exists. Use custom HTML only for decoration/content that has no widget and must not fake shop behavior.

## Data bindings and blocking decisions

Resolve **blocking data decisions before finalizing settings**:

- **Product widgets:** run `products list`, show the user real templates and ask which to use / whether to create one (use **leo-products**; workflow in `references/modules/product-template.md`). Record chosen keys in `decisions.approvedTemplateKeys`; never `default`/empty. Bind them as described in the matching widget file (`LeoProductCarousel.md` / `LeoProductTab.md`). If the user hasn't decided, stop and ask; do not write a blueprint with an incomplete product widget.
- **New homepage media:** classify and stage/upload with **leo-media**. New images/videos must be public file URLs (verify with `media verify`); never put staging paths, demo hotlinks, theme/module paths or admin URLs in settings. Use `MEDIA`/URL object shapes from the schema (`{ "url": "...", "id": 0 }` for media with external URL). Product/brand/category/blog images keep real shop data URLs.
- **Menu/slideshow/blog:** use **leo-module-data** and the matching `references/modules/{menu,slideshow,blog}.md` for real groups/data and binding keys (`LeoBootstrapmenu.source`; `LeoSlideshow.source__desktop/tablet/mobile`; `LeoBlog` categories). Do not invent randkeys/IDs.
- **Conflicting source aspects / missing content:** ask the user and record the decision in `blueprint.decisions.notes`.
- **Template (`.tpl`) changes:** do not plan `.tpl` edits; use controls, widgets or an existing theme template first. If a design truly cannot be produced without a template change, record it as a blocking decision in `decisions.notes` with the reason and ask the user: only a theme override when the selected theme lacks that template, and the path must stay inside the selected theme (`config.paths.themeDir`, contract Gate 12). Never plan edits to module `.tpl` files.

## Section object and Live Edit

### Tree and setting shapes

- `id` unique (not present in current content unless replacing with the same id), `elType: "section"`, `isInner: false`; columns with `_column_size` and settings; widgets with `elType: "widget"`, `widgetType`, `settings`, empty `elements`; inner sections only inside columns with `isInner: true`.
- Every setting key must exist in the live schema (or be the structural column `_column_size`). Use the real value shape: select/choose use option keys (not labels), URL = `{url,is_external,nofollow}`, media = `{url,id}`, slider/dimensions = objects with unit/size or sides as documented by the project docs/templates, repeater = arrays of objects with valid fields, icons = `{value,library}` (for inline SVGs inheriting `currentColor`, place files in `themes/<theme>/assets/img/modules/leoelements/images/` and bind `library: "svg"`, `value: { url, id? }` instead of CSS `data:image/svg+xml`). Use `_tablet`/`_mobile` variants only when the schema exposes them; design tablet/mobile from the spec.
- **Styles via Live Edit first:** map the spec's style table to Section/Column/widget controls (layout, width, `overflow: "hidden"`, `content_width`, gap, padding/margin, background/overlay, border/radius/shadow, typography including `font_family` / `line_height_mobile` / `letter_spacing_mobile`, colors, hover, responsive). Read the control docs when unsure of the key shape.
- **Section vs Column height & padding:** set section height via Section controls (`height: "min-height"` + `custom_height`), never duplicate `min-height` in SCSS. Set Section and Column padding from the values measured in the design source at each viewport (demo computed style / Figma measurement); never assume a default horizontal padding such as `15px`. If inner slides/content already supply the edge padding measured from the source, set the matching Section padding (no extra section padding). **Always fill `"0"` on every side of `dimensions` controls** (`padding`, `_padding`, `margin`, `_margin`, `_border_width`), because leaving any side empty `""` causes Leo Elements to silently drop the entire CSS rule even though Live Edit displays a gray `0` placeholder. Put vertical `top`/`bottom` padding on the **Column** at the measured values and drop matching CSS padding rules. Only when the source has no measurement for a viewport may you propose padding, and it must be labeled as a proposal in `spec.md`.
- **Minimize `_css_classes` & replace layout CSS with Live Edit:** put semantic classes on the **Section/Column** and avoid custom `_css_classes` on child widgets when built-in Leo/Elementor classes (`.leo-currency-selector`, `.leo-language-selector`, `.leo-ajax-search`, `.leo-user-menu`, `.leo-shopping-cart`, `.elementor-widget-currency-selector`, `.elementor-widget-language-selector`) already identify them. Replace CSS `column-gap` between sibling widgets with Live Edit `_margin` / `_margin_tablet` / `_margin_mobile` (skip the first widget). For centered-logo headers, use symmetric desktop `_inline_size` (e.g. `45 / 10 / 45`) and logo `align*` controls instead of custom `.elementor-row` flex CSS.

### Live Edit quirks (shared)

- Do **not** pass non-Google custom `@font-face` names (e.g. `"Mona-Sans"`) into `*_typography_font_family` (Elementor tries to fetch them from Google Fonts); set one inherited `font-family: var(--font-family-heading);` on the parent column class while keeping size/weight/line-height/spacing/transform/color in Live Edit.
- Responsive column widths use `_inline_size_tablet` / `_inline_size_mobile` (never `_column_size_tablet`/`_mobile`); border-none is `""` + `border_width` all `"0"`; `hide_mobile` uses `"hidden-phone"` (not `"hidden-mobile"`).
- **Responsive typography:** use the tablet/mobile values measured from the design source at those exact viewports (demo computed style / Figma frames). Do not assume tablet equals desktop and do not shrink mobile font sizes by convention; map the measured values to `font_size_tablet`/`font_size_mobile`, `line_height_*` and `letter_spacing_*`. When the source has no measurement for a viewport, you may propose values only for that viewport and must label them as proposals in `spec.md`.

### SCSS gaps

For properties with no workable control, list an SCSS gap with a dot-free class in `css_classes`/`_css_classes` and a full `styleGaps` entry: `{ "class": "<dot-free-class>", "target": "<element id of the section/column/widget carrying the class>", "properties": ["<css property>", ...], "reason": "...", "controlsChecked": [{ "control": "<real schema control key>", "reason": "<why that control cannot apply>" }, ...], "scssPlan": "..." }` (all fields except `scssPlan` are required). Implement it via **leo-style-fallback** (4-tier SCSS inside `config.paths.themeDir`, never inline styles or `<style>` tags), build assets and run `scss audit --run <run-id>`: every added/modified declaration in profile CSS, `theme.css` and `front.css` must sit under a styleGap class and use a property listed in `properties[]`; a matching Live Edit control (including `_tablet`/`_mobile` and hover variants) FAILs unless `controlsChecked` names that exact control key with a specific reason (then WARNING for user approval in the handoff); properties missing from the audit mapping table are reported `unmapped` and never treated as passed.

### Copy/content

Use real text, real shop URLs (no `#`/placeholder/Figma/temp links — unless the user explicitly instructs `url: "#"` for a specific block, which takes priority under contract source priority #1; document that exception in `decisions.notes` and validate/apply with `--allow-placeholder-links`), correct heading tags/order, alt text, real target URLs from runtime/shop or user. No fake product/cart/account markup.

Put the `designSource` metadata (`type`, hosts/reference path/section index) in the blueprint so media/hotlink checks know which demo hosts are forbidden.

## Baseline & QA viewport contract (`designSource`)

Record the governing baseline and viewport roles so QA never guesses:

- `referencePath`: path to the run's `reference.json` (demo capture or Figma node-export import); `sectionIndex`: baseline section index for `--ref-section` (Figma node export = `0`).
- Figma: `image` (exported node PNG, 1x matching frame width), `frame: {width,height}`, `neighborNotes` (spacing to surrounding sections above/below/sides).
- `compareViewports`: viewports that must match the baseline image (demo: every captured baseline viewport; Figma desktop-only: `["desktop"]`). `responsiveOnlyViewports`: viewports checked for responsive usability/technical issues only (Figma desktop-only: `["tablet","mobile"]`; never failed for missing sample images). Include the size for each: e.g. `[{ "name": "desktop", "width": 1920, "height": 1080 }]`.
- These must match the baseline viewports/sizes; QA refuses to resize and reports `viewport_size_mismatch` / `viewport_missing_in_baseline` as NOT VERIFIED.
