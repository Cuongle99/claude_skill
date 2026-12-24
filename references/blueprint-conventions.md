# Blueprint conventions

Detailed data-binding, widget-mapping, Live Edit and `designSource` conventions for **leo-blueprint**. The flow, inputs and commands live in `skills/leo-blueprint/SKILL.md`.

## Widget mapping

For each design component choose the least-specialized registered Leo widget/module that expresses the real behavior:

- static hero/banner → `image-box`, `image` + `heading`/`button`, or Leo images; interactive slider → `LeoSlideshow` (module data);
- navigation → `LeoBootstrapmenu`, `LeoAjaxSearch`, `shopping-cart`, `sign-in` only with real data/modules enabled;
- products → `LeoProductCarousel` / `LeoProductTab` (product rules below);
- links/footer → `LeoBlockLink`; blog → `LeoBlog`; hotspots → `LeoHotspot`; etc.

Do not approximate purchase/account/cart behavior with static HTML (`html`/`LeoGenCode`) when a connected widget exists. Use custom HTML only for decoration/content that has no widget and must not fake shop behavior.

## Data bindings and blocking decisions

Resolve **blocking data decisions before finalizing settings**:

- **Product widgets:** run `products list`, show the user real templates and ask which to use / whether to create one (use **leo-products**). Record chosen keys in `decisions.approvedTemplateKeys`. Carousel: `source="c"`, `category=runtime.homeCategory.optionKey`, widget-level `source_pl=<key>`. Tabs: same source/category/`source_pl` in every `items[]` entry, no widget-level `source_pl`. Never `default`/empty. If the user hasn't decided, stop and ask; do not write a blueprint with an incomplete product widget.
- **New homepage media:** classify and stage/upload with **leo-media**. New images/videos must be public file URLs (verify with `media verify`); never put staging paths, demo hotlinks, theme/module paths or admin URLs in settings. Use `MEDIA`/URL object shapes from the schema (`{ "url": "...", "id": 0 }` for media with external URL). Product/brand/category/blog images keep real shop data URLs.
- **Menu/slideshow/blog:** use **leo-module-data** to inspect/create real groups/data. Bind real randkeys: `LeoBootstrapmenu.source`; `LeoSlideshow.source__desktop/tablet/mobile` (never legacy `source`); `LeoBlog` real categories. Do not invent randkeys/IDs.
- **Conflicting source aspects / missing content:** ask the user and record the decision in `blueprint.decisions.notes`.
- **Template (`.tpl`) changes:** do not plan `.tpl` edits; use controls, widgets or an existing theme template first. If a design truly cannot be produced without a template change, record it as a blocking decision in `decisions.notes` with the reason and ask the user: only a theme override when the selected theme lacks that template, and the path must stay inside the selected theme (`config.paths.themeDir`, contract Gate 12). Never plan edits to module `.tpl` files.

## Section object and Live Edit

### Tree and setting shapes

- `id` unique (not present in current content unless replacing with the same id), `elType: "section"`, `isInner: false`; columns with `_column_size` and settings; widgets with `elType: "widget"`, `widgetType`, `settings`, empty `elements`; inner sections only inside columns with `isInner: true`.
- Every setting key must exist in the live schema (or be the structural column `_column_size`). Use the real value shape: select/choose use option keys (not labels), URL = `{url,is_external,nofollow}`, media = `{url,id}`, slider/dimensions = objects with unit/size or sides as documented by the project docs/templates, repeater = arrays of objects with valid fields, icons = `{value,library}` (for inline SVGs inheriting `currentColor`, place files in `themes/<theme>/assets/img/modules/leoelements/images/` and bind `library: "svg"`, `value: { url, id? }` instead of CSS `data:image/svg+xml`). Use `_tablet`/`_mobile` variants only when the schema exposes them; design tablet/mobile from the spec.
- **Styles via Live Edit first:** map the spec's style table to Section/Column/widget controls (layout, width, `overflow: "hidden"`, `content_width`, gap, padding/margin, background/overlay, border/radius/shadow, typography including `font_family` / `line_height_mobile` / `letter_spacing_mobile`, colors, hover, responsive). Read the control docs when unsure of the key shape.
- **Section vs Column height & padding convention:** set section height via Section controls (`height: "min-height"` + `custom_height`), never duplicate `min-height` in SCSS. On **Section**, use horizontal padding (`left: "15"`, `right: "15"`, `top: "0"`, `bottom: "0"`), **except** when inner slides/content already supply edge padding (e.g. carousel slides with `padding: 0 15px` for arrow clearance) — then set Section padding to `"0"` on all 4 sides. **Always fill `"0"` on every side of `dimensions` controls** (`padding`, `_padding`, `margin`, `_margin`, `_border_width`), because leaving any side empty `""` causes Leo Elements to silently drop the entire CSS rule even though Live Edit displays a gray `0` placeholder. Put vertical `top`/`bottom` padding on the **Column** (`left`/`right: "0"`, or `padding_tablet`/`padding_mobile` for mobile edge spacing) and drop matching CSS padding rules.
- **Minimize `_css_classes` & replace layout CSS with Live Edit:** put semantic classes on the **Section/Column** and avoid custom `_css_classes` on child widgets when built-in Leo/Elementor classes (`.leo-currency-selector`, `.leo-language-selector`, `.leo-ajax-search`, `.leo-user-menu`, `.leo-shopping-cart`, `.elementor-widget-currency-selector`, `.elementor-widget-language-selector`) already identify them. Replace CSS `column-gap` between sibling widgets with Live Edit `_margin` / `_margin_tablet` / `_margin_mobile` (skip the first widget). For centered-logo headers, use symmetric desktop `_inline_size` (e.g. `45 / 10 / 45`) and logo `align*` controls instead of custom `.elementor-row` flex CSS.

### Live Edit & widget quirks

- Do **not** pass non-Google custom `@font-face` names (e.g. `"Mona-Sans"`) into `*_typography_font_family` (Elementor tries to fetch them from Google Fonts); set one inherited `font-family: var(--font-family-heading);` on the parent column class while keeping size/weight/line-height/spacing/transform/color in Live Edit.
- Responsive column widths use `_inline_size_tablet` / `_inline_size_mobile` (never `_column_size_tablet`/`_mobile`); border-none is `""` + `border_width` all `"0"`; `hide_mobile` uses `"hidden-phone"` (not `"hidden-mobile"`).
- **Breakpoint gap (`992px–1024px`):** `megamenu.tpl` collapses at `<= 991px` while Elementor tablet CSS starts at `<= 1024px` — handle `992px–1024px` (desktop layout) separately from `<= 991px` (single-row mobile with hamburger flush right).
- Widget `sign-in` needs an explicit `_id` on all 8 default dropdown items (`visitor_dropdown` 2 + `customer_dropdown` 6) to avoid `Undefined array key "_id"` warnings in `modules/leoelements/core/files/css/base.php:764`.
- PHP widgets like `LeoAjaxSearch` (`skin: "topbar"`) and `shopping-cart` hardcode icon-only toggles with no `.tpl` override (`button_type` only affects `skin: "classic"`; `shopping-cart.title` is inside the panel). Confirm with the user before adding a backward-compatible `toggle_text` control (`default: ""`) instead of CSS `:after` text.
- **`LeoProductCarousel`:** configure card gaps via Live Edit `spacing` / `spacing_tablet` / `spacing_mobile` (`0..50`) instead of CSS `.slick-list`/`.slick-slide` horizontal padding/margins, and hide dots with `"navigation": "arrows"` (never CSS `.slick-dots { display: none }`). When the next card should bleed past the right edge like Figma/demo, set `"infinite": "no"` with desktop `.slick-list { overflow: visible; }` (under Section `overflow: hidden`) so no cloned slide leaks on the left. Note `arrows_size`/`arrows_color` in `LeoProductCarousel.php` target `.elementor-image-carousel-wrapper` and do not style product-carousel arrows.
- **Responsive typography convention:** for small text (e.g. `16px` announcement bars), keep **tablet identical to desktop** unless the layout genuinely requires shrinking. On **mobile**, keep column top/bottom padding unchanged where possible; step down `font_size_mobile` only slightly to remain readable (e.g. `14px`, avoid overly tiny `12px`), and proportionally scale `line_height_mobile` (preserving ratio, e.g. `1.5×` → `21px`) and `letter_spacing_mobile`.
- **`LeoBlockCarousel` rules:** always set `"item_image": { "url": "", "id": 0 }` and `"item_description": ""` explicitly when unused — omitting them causes the widget to render a default placeholder mountain image and `"Click edit button to change this text..."` text. Valid `item_type` options are `""`, `"category"`, `"cms"`, `"page"` (never `"link"`). When an entire slide is a single link containing plain text plus a highlighted/underlined CTA (e.g. `... SHOP NOW`), put the full copy in `item_description` with the CTA wrapped in `<span>...</span>` and leave `item_title`/`item_sub_title` empty (`""`) instead of splitting across two fields with flex/inline-width CSS hacks.

### SCSS gaps

For properties with no workable control, list an SCSS gap with a dot-free class in `css_classes`/`_css_classes` and `styleGaps: [{class, target, reason, scssPlan}]`; implement it via **leo-style-fallback** (4-tier SCSS inside `config.paths.themeDir`, never inline styles or `<style>` tags).

### Copy/content

Use real text, real shop URLs (no `#`/placeholder/Figma/temp links — unless the user explicitly instructs `url: "#"` for a specific block, which takes priority under contract source priority #1; document that exception in `decisions.notes` and validate/apply with `--allow-placeholder-links`), correct heading tags/order, alt text, real target URLs from runtime/shop or user. No fake product/cart/account markup.

Put the `designSource` metadata (`type`, hosts/reference path/section index) in the blueprint so media/hotlink checks know which demo hosts are forbidden.

## Baseline & QA viewport contract (`designSource`)

Record the governing baseline and viewport roles so QA never guesses:

- `referencePath`: path to the run's `reference.json` (demo capture or Figma node-export import); `sectionIndex`: baseline section index for `--ref-section` (Figma node export = `0`).
- Figma: `image` (exported node PNG, 1x matching frame width), `frame: {width,height}`, `neighborNotes` (spacing to surrounding sections above/below/sides).
- `compareViewports`: viewports that must match the baseline image (demo: every captured baseline viewport; Figma desktop-only: `["desktop"]`). `responsiveOnlyViewports`: viewports checked for responsive usability/technical issues only (Figma desktop-only: `["tablet","mobile"]`; never failed for missing sample images). Include the size for each: e.g. `[{ "name": "desktop", "width": 1920, "height": 1080 }]`.
- These must match the baseline viewports/sizes; QA refuses to resize and reports `viewport_size_mismatch` / `viewport_missing_in_baseline` as NOT VERIFIED.
