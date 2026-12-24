---
name: leo-style-fallback
description: Add scoped SCSS only for style properties that live Leo Elements controls cannot express, written into the target profile's own SCSS file (profiles/<profileKey>.scss inside the selected theme), then build assets and verify the compiled profile CSS. Use when a blueprint lists an SCSS gap, when a verified control is missing for a needed visual property/responsive state, or when fixing a scoped style for the active section. Never replaces proper Live Edit config, inline CSS or direct edits to built CSS. Covers the dedicated-class, profile SCSS, asset-build workflow.
argument-hint: "<section-slug / class-name> [--run <run-id>]"
---

# Scoped SCSS fallback (last resort)

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` and `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md` only if their content is not already in your context (re-read only after `/compact` or a summary reset), and the project's style rules (e.g. `docs/ai-theme/06-workflow.md` and element/widget docs via `config.docsDir`).

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" widgets schema --types <type>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup doctor
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --selector .<class> --run <run-id> [--profile-key <profileKey> | --global | --theme]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" scss audit --run <run-id>
```

## Only when truly needed

1. Look up the real control first: `widgets schema --types <type>` and, if needed, the widget/element source `_register_controls()`/render. Check base, responsive (`_tablet`/`_mobile`), hover and state controls (height, overflow, `content_width`, background, overlay, border, typography, padding). If a control can produce the property, use it in the blueprint instead of SCSS.
2. **Audit every line against base & Live Edit CSS:** drop crossed-out/redundant declarations from `common.css`, `slick.css`, `frontend.css`, `theme.css`, and Live Edit CSS (e.g. `.slick-list { overflow: hidden }`, `.slick-row` width/position, inherited `color`, `display: block` / `text-decoration: none` defaults on `a`, empty `.ap-more-info { display: none }`, mobile `.elementor-row { flex-wrap: wrap }`, and typography/alignment/padding/gap already emitted by Live Edit).
3. **Icons, alignment, opacity, Slick & specificity rules:**
   - **SVG & module icon replacements:** prefer native inline SVG files in `themes/<theme>/assets/img/modules/leoelements/images/` bound via Live Edit `icons` (`library: "svg"`, inherits `currentColor`). Size action icons via Live Edit (`button_icon_size`, `account_icon_size`, `icon_size`), and keep non-square carets proportional (e.g. `.leo-selector__indicator svg { width: 10px; height: 6px; }`). For module buttons without SVG/`.tpl` controls (e.g. `leofeature` wishlist/compare/quickview `.material-icons`), swap via CSS `mask-image: url("data:image/svg+xml,...")` + `background-color: currentColor; font-size: 0;` rather than creating extra `.tpl` overrides; also reserve `data:image/svg+xml` `background-image` for CSS `:before` arrows.
   - **No CSS text & flex alignment:** never render visible UI text with `:after` `content: "..."` without user approval. Use **`display: flex`** (not `inline-flex`) on toggles/links inside `block`/`list-item` wrappers to avoid baseline offsets (`+7px`). Live Edit `text-decoration: underline` omits `text-decoration-thickness` / `text-underline-offset`, which remain valid minimal gaps. Use `.sub-title-widget { order: -1; }` alone on flex-column wrappers when placing an eyebrow above `title` (no `order` needed on siblings).
   - **Product images, badges & opacity:** never set CSS `aspect-ratio`/`object-fit` on product-card `img` (keep `width: 100%; height: auto; display: block;`) — dimensions come from PrestaShop Back Office (`home_default`). When using both `product_flags` and `product_price_and_shipping`, hide duplicate `.discount-percentage`/`.discount-amount` inside `.product-price-and-shipping` (avoid overlapping top-right action buttons), keep `.product-flags` top-left (`right: auto`), and distinguish `.discount`/`.on-sale` vs `.new` colors. Scope `opacity` to `.leo-selector__item--current > .leo-selector__link` only (never broad `.leo-selector__link`). Share badge styles across wishlist/cart; when text labels hide (`<= 1400px`), tuck badges onto the icon corner (`margin-left: -12px; transform: translateY(-8px)`).
   - **Slick carousels:** put `display: flex; align-items: center;` on `.slick-track` inside single-line banner bars so 1-line slides stay vertically centered alongside wrapped 2-line slides, and put horizontal clearance padding on `.slick-track .slick-slide` rather than `.slick-list` when `overflow: hidden` would peek adjacent slides. On custom SVG/capsule arrows, keep `content: '';` on `&:before` (blocks `theme.css` `\e315`/`\e89e` glyphs), reset `opacity: 1;` on `:hover/:focus` (overrides `front.scss` `0.85`), and trigger arrow hover colors only on desktop `@media (min-width: 1025px)` without `:focus` fill.
   - **Specificity traps:** `assets/css/slick-theme.css` uses `.slick-arrows .slick-arrow.slick-prev/.slick-next` `(0,3,0)` (beats `.slick-slider .slick-prev/.slick-next` `(0,2,0)` in `front.scss`); Elementor inline dropdown color rules `(0,4,0)` need `.leo-selector__dropdown .leo-selector__item .leo-selector__link`; mobile column overrides need `.elementor-row > .elementor-column.<class>` `(0,4,0)`.
4. Do not use SCSS to mask wrong config, a missing font, or a wrong selector. When an element needs the display/narrow font instead of `body`'s `--font-family-base`, explicitly set `font-family: var(--font-family-heading);` (or the matching `--font-family-*` var).
5. Record the gap in `blueprint.styleGaps` with all required fields: `{ "class": "<meaningful dot-free class>", "target": "<element id of the section/column/widget that carries the class>", "properties": ["<css property>", ...], "reason": "control X does not expose ...", "controlsChecked": [{ "control": "<exact schema control key>", "reason": "<specific reason that control cannot produce the property>" }, ...], "scssPlan": "..." }`. `properties[]` must list every CSS property the SCSS will add or change; `controlsChecked` must list the real control keys checked (objects are required when a matching control exists but cannot apply).

## Class and setting

6. Choose a semantic, unique class (no leading dot in settings). Set it on Section/Column `settings.css_classes` or widget `settings._css_classes`. Re-validate/dry-run/apply the section if the class was newly added; never add wrapper HTML solely for CSS unless no widget can express the structure.
7. If SCSS references an image, use a public Shopify Files URL (never local/staging/demo paths); prefer a media control when available.

## Edit SCSS in the target profile's file

8. **4-tier SCSS placement inside `config.paths.themeDir` (contract Gate 11):**
   - **Menu & `.navbar-toggler`:** `_dev/css/app/_menu.scss` & `_dev/css/app/vars/_menu.vars.scss` → `assets/css/theme.css` (`assets build --theme`).
   - **Product cards (`<article class="product-miniature <card-class>">`):** all product-card CSS lives exclusively in `_dev/css/app/_product-item.scss` → `assets/css/theme.css` (`assets build --theme`), never in `front.scss` or `profiles/<profileKey>.scss`.
   - **Shared cross-profile UI** (e.g. `.slick-prev/.slick-next`, shared `.peakzy-header-actions`): `_dev/css/modules/leoelements/views/css/front.scss` → `assets/css/modules/leoelements/views/css/front.css` (`assets build --global`) with user agreement. Note light/dark stroke modifiers when arrows sit on varied backgrounds.
   - **Profile/section-specific gaps only** (e.g. `li:first-child { padding-left: 0 }`, mobile column `order`, section carousel wrapper/arrow rules): target `config.paths.profileScssEntry` → `config.paths.profileOutputCss` for `target.profileId`. Run `setup doctor` if paths are missing; never edit SCSS in a module or another theme.
9. Edit the SCSS file with minimal diff (if missing, `assets build` creates it from `@import "theme_variables";`). Scope every rule under the dedicated class; avoid global selectors/IDs/`!important` unless documented. Never add inline `style=`, edit built CSS/maps directly, or edit module `.tpl` files (theme `.tpl` overrides require Gate 12 approval).
10. Build with:
    ```bash
    node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --selector .<class> --run <run-id>
    ```
    Flags: `--profile-key <profileKey>`, `--global` (`front.scss`), `--theme` (`theme.scss`). Ensure exit 0 and verify the selector exists in compiled CSS *(identical `beforeHash -> afterHash` right after an edit usually means an IDE Sass watcher pre-compiled it)*. Before the first build of a run, `assets build --run <run-id>` (or `run create`) snapshots the compiled profile CSS, `theme.css` and `front.css` under `<run-dir>/scss-baseline/`.
11. Run the SCSS audit against the latest compiled CSS:
    ```bash
    node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" scss audit --run <run-id>
    ```
    Every declaration added or modified in the profile CSS, `theme.css` and `front.css` (vs the pre-build snapshot) must belong to a selector containing a styleGap class and to a property listed in that gap's `properties[]`; otherwise audit FAILs. A property with a corresponding widget-schema control (including `_tablet`/`_mobile` and hover variants) FAILs unless `controlsChecked` records that exact control key with a specific reason — then audit reports WARNING and the warning must go to the handoff for user approval. Properties not in the audit mapping table are reported `unmapped` and are never treated as passed. Exit 0 is required (fix every FAIL/unmapped finding, rebuild and rerun). If SCSS changes after the audit, rerun the audit; `state set --status awaiting_user` rejects a run whose SCSS audit is missing, failed, or stale.
12. If settings changed to add a class, **leo-build** already cleared caches; verify the compiled stylesheet is loaded and applied in a fresh browser during **leo-qa**.

## Report

Return: the verified gap (why controls insufficient), target profile + `profileKey`, class + which setting carries it, profile SCSS file/diff summary, build command/result (`profileKey`, `beforeHash -> afterHash`, selector present in compiled profile CSS), `scss audit --run <run-id>` result (`status`, changed declarations, FAIL/unmapped items, WARNING `controlsChecked` exceptions with control key + reason for user approval, report path `<run-dir>/scss-audit.json`), confirmation that every file touched is inside the selected theme directory (plus workspace artifacts), and any visual behavior still needing QA. Do not claim the visual result until QA/browser confirms it; no widget/core PHP or module `.tpl` changes.
