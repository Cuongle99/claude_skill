---
name: leo-style-fallback
description: Add scoped SCSS only for style properties that live Leo Elements controls cannot express, written into the target profile's own SCSS file (profiles/<profileKey>.scss inside the selected theme), then build assets and verify the compiled profile CSS. Use when a blueprint lists an SCSS gap, when a verified control is missing for a needed visual property/responsive state, or when fixing a scoped style for the active section. Never replaces proper Live Edit config, inline CSS or direct edits to built CSS. Covers the dedicated-class, profile SCSS, asset-build workflow.
argument-hint: "<section-slug / class-name> [--run <run-id>]"
---

# Scoped SCSS fallback (last resort)

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md`, `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md`, `${CLAUDE_PLUGIN_ROOT}/references/cli.md` and the project's style rules (e.g. `docs/ai-theme/06-workflow.md` and element/widget docs via `config.docsDir`).

## Only when truly needed

1. Look up the real control first: `widgets schema --types <type>` and, if needed, the widget/element source `_register_controls()`/render. Check base, responsive (`_tablet`/`_mobile`), hover and state controls — including Section height/overflow/content_width/background/overlay/border/shape/typography and Column/Advanced padding controls. If a control can produce the property, use it in the blueprint instead; do not add SCSS (e.g. never duplicate `min-height` or Section/Column `padding` in SCSS).
2. **Audit every line against base & Live Edit CSS before keeping it:** compare each property against `common.css`, `slick.css`, `frontend.css`, `theme.css`, and generated Live Edit CSS. Remove crossed-out/redundant declarations (real examples: `.slick-list { overflow: hidden }`, `.slick-row { width: 100%; position: relative }`, default `.slick-slider`/`.slick-slide` margin/padding resets, empty `.ap-more-info { display: none }`, `a { display: block; text-decoration: none; background: transparent }`, `.slick-prev/.slick-next` defaults, inherited `color`, `display: inline-block` inside flex items, `text-decoration-line`/`style`/`color` already set by `text-decoration: underline`, Live Edit-emitted `font-size`/`font-weight`/`line-height`/`letter-spacing`/`text-transform`/`color`/`align-items`/`justify-content`/`border-right`/`padding-right`/`column-gap`, and mobile `.elementor-row { flex-wrap: wrap }` already in `frontend.css`).
3. **Exact demo SVG, flex alignment, opacity & no CSS text:**
   - Reuse the exact demo SVG markup (`background-image: url("data:image/svg+xml,...")`) instead of generic glyphs or CSS borders. Live Edit `text-decoration: underline` does not expose `text-decoration-thickness` or `text-underline-offset` — those remain legitimate minimal SCSS gaps.
   - Use **`display: flex`** (not `display: inline-flex`) on toggles/links inside `block` / `list-item` wrappers (`form.leo-ajax-search`, `li.leo-user-menu__item`, `LeoGenCode`) to avoid baseline/strut vertical offsets (e.g. `+7px` misalignment on header `SEARCH`/`LOGIN`).
   - Scope `opacity` to the active trigger only (e.g. `.leo-selector__item--current > .leo-selector__link`), never broadly on `.leo-selector__link` (which would dim dropdown items too).
   - Do **not** render visible UI text (e.g. `"Search"`, `"Cart"`) with CSS `content: "..."` (`:after`) without explicit user approval.
4. Do not use SCSS to mask wrong configuration, a font that failed to load, or a selector that is simply in the wrong place. Fix the config/font/selector first. When an element must use the display/narrow font instead of `body`'s `--font-family-base`, explicitly set `font-family: var(--font-family-heading);` (or the matching `--font-family-*` var from `_base_variables.scss`) — never assume it inherits.
5. Record the gap in `blueprint.styleGaps`: `{ "class": "<meaningful-class>", "target": "section|column|widget-id", "reason": "control X does not expose ...", "scssPlan": "..." }`.

## Class and setting

4. Choose a semantic, unique class (e.g. `aceno-home-hero`, not `section-2` or a generic widget class). Never include a leading dot in settings (`class: "foo"`, not `".foo"`).
5. Put it in the correct setting:
   - Section/Column: `settings.css_classes` (multiple classes space-separated are allowed; each token valid letters/numbers/`_`/`-`);
   - Widget: `settings._css_classes`.
   The validator rejects dots, `#`, wrong key, or invalid tokens. Add it to the blueprint and re-validate/dry-run/apply the section if the class was not already applied; SCSS cannot target a class that is not in the rendered settings. Never add wrapper HTML just for CSS unless no widget can express the structure and the blueprint explains it.
6. If the SCSS references an image, use a public Shopify Files URL (new homepage media) — never local theme/module/staging paths. Prefer a Background/MEDIA control when one exists.

## Edit SCSS in the target profile's file

7. **3-tier SCSS placement inside the selected theme (`config.paths.themeDir`):**
   - **Menu & `.navbar-toggler`:** `_dev/css/app/_menu.scss` & `_dev/css/app/vars/_menu.vars.scss` → compiled to `assets/css/theme.css` (`assets build --theme`).
   - **Shared cross-profile UI** (e.g. `.slick-prev` / `.slick-next` carousel arrows, shared header actions `.peakzy-header-actions`): `_dev/css/modules/leoelements/views/css/front.scss` → `assets/css/modules/leoelements/views/css/front.css` (`assets build --global`) with user agreement. Note light/dark stroke modifiers when shared arrows sit on both dark and light backgrounds.
   - **Profile/section-specific gaps only** (e.g. `li:first-child { padding-left: 0 }`, tablet/mobile `order: 1/2/3` since Live Edit lacks arbitrary column `order`): resolve the **target profile** (`blueprint.json` `target.profileId` → runtime `profiles[]` → `profileKey`, e.g. `profile3898883444`) and write into `config.paths.profileScssEntry` → `config.paths.profileOutputCss`. Run `setup doctor` if paths are missing. **Theme scope (contract Gate 11):** all edited paths must resolve inside `config.paths.themeDir`; never edit SCSS in a module, another theme, or outside the selected theme.
8. Edit the profile SCSS file with the Edit tool (minimal diff). If the profile file does not exist yet, `assets build` creates it from the theme skeleton (`@import "theme_variables";`) — or create it with the Write tool at that exact path only. Scope every rule under the dedicated class; use nesting and the project's breakpoints; avoid global selectors/IDs/`!important` unless unavoidable and documented. Example:
   ```scss
   .aceno-home-hero {
     .elementor-heading-title { letter-spacing: 0.02em; }
     @media (max-width: 767px) { ... }
   }
   ```
   Do not put custom CSS in widget HTML, inline `style=` attributes or any other scattered place. Do not edit built CSS/maps (`front.css` or `profiles/<profile_key>.css`). If the gap can only be solved by changing a `.tpl` template (markup, not CSS), do not edit `.tpl` here: stop and follow contract Gate 12 (explain, ask the user, override only into the selected theme when it lacks that template and it is truly necessary).
9. Build with the toolkit from the project:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --selector .<class> --run <run-id>
   ```
   With the run it resolves the target profile from the blueprint and compiles `profiles/<profile_key>.scss` → `profiles/<profile_key>.css` (or pass `--profile-key <profileKey>` explicitly; `--global` builds `front.scss` → `front.css`; `--theme` builds `theme.scss` → `theme.css`). It runs the configured build command, reports `profileKey`, SCSS entry/output paths, hash/mtime and checks the class exists in the compiled CSS. If the paths/command are not configured or differ from the real pipeline, stop and run **leo-setup**/ask the user; never invent a build command. Ensure exit 0. Rebuild only through this command. *(If `beforeHash === afterHash` right after an edit, check whether an editor/IDE Sass watcher auto-compiled before `assets build` ran.)*
10. If the section's settings were updated to add the class, they were already applied by **leo-build** (`section apply` clears relevant caches). Otherwise note any cache/CDN step required by the project and verify on the real frontend during **leo-qa** (fresh browser, check the rule and the target profile's `profiles/<profile_key>.css` stylesheet are loaded/applied, not just present in the file).

## Report

Return: the verified gap (why controls insufficient), target profile + `profileKey`, class + which setting carries it, profile SCSS file/diff summary, build command/result (`profileKey`, `beforeHash -> afterHash`, selector present in compiled profile CSS), confirmation that every file touched is inside the selected theme directory (plus workspace artifacts), and any visual behavior still needing QA. Do not claim the visual result until QA/browser confirms it; no widget/core PHP or module `.tpl` changes.
