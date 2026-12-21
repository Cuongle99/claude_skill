---
name: leo-style-fallback
description: Add scoped SCSS only for style properties that live Leo Elements controls cannot express, then build assets and verify the compiled CSS. Use when a blueprint lists an SCSS gap, when a verified control is missing for a needed visual property/responsive state, or when fixing a scoped style for the active section. Never replaces proper Live Edit config, inline CSS or direct edits to built CSS. Covers the dedicated-class, SCSS-entry and asset-build workflow.
argument-hint: "<section-slug / class-name> [--run <run-id>]"
---

# Scoped SCSS fallback (last resort)

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md`, `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md`, `${CLAUDE_PLUGIN_ROOT}/references/cli.md` and the project's style rules (e.g. `docs/ai-theme/06-workflow.md` and element/widget docs via `config.docsDir`).

## Only when truly needed

1. Look up the real control first: `widgets schema --types <type>` and, if needed, the widget/element source `_register_controls()`/render. Check base, responsive (`_tablet`/`_mobile`), hover and state controls — including Section background/overlay/border/shape/typography and Column/Advanced controls. If a control can produce the property, use it in the blueprint instead; do not add SCSS.
2. Do not use SCSS to mask wrong configuration, a font that failed to load, or a selector that is simply in the wrong place. Fix the config/font/selector first.
3. Record the gap in `blueprint.styleGaps`: `{ "class": "<meaningful-class>", "target": "section|column|widget-id", "reason": "control X does not expose ...", "scssPlan": "..." }`.

## Class and setting

4. Choose a semantic, unique class (e.g. `aceno-home-hero`, not `section-2` or a generic widget class). Never include a leading dot in settings (`class: "foo"`, not `".foo"`).
5. Put it in the correct setting:
   - Section/Column: `settings.css_classes` (multiple classes space-separated are allowed; each token valid letters/numbers/`_`/`-`);
   - Widget: `settings._css_classes`.
   The validator rejects dots, `#`, wrong key, or invalid tokens. Add it to the blueprint and re-validate/dry-run/apply the section if the class was not already applied; SCSS cannot target a class that is not in the rendered settings. Never add wrapper HTML just for CSS unless no widget can express the structure and the blueprint explains it.
6. If the SCSS references an image, use a public Shopify Files URL (new homepage media) — never local theme/module/staging paths. Prefer a Background/MEDIA control when one exists.

## Edit SCSS at the project entry

7. Resolve the SCSS entry from project config (`config.paths.scssEntry`; run `setup doctor` if missing). In this repo it is the real theme's `_dev/css/modules/leoelements/views/css/front.scss` (or the project's configured entry) — never an old/nonexistent theme path, never a built `.css` file as source. **Theme scope (contract Gate 11):** the entry must resolve inside the selected theme directory (`config.paths.themeDir` = `themes/<theme>/`); if it does not, stop and run **leo-setup**/ask the user — never edit SCSS in a module, another theme or outside the selected theme. If the project groups styles per profile, follow its docs.
8. Edit the SCSS file with the Edit tool (minimal diff). Scope every rule under the dedicated class; use nesting and the project's breakpoints; avoid global selectors/IDs/`!important` unless unavoidable and documented. Example:
   ```scss
   .aceno-home-hero {
     .elementor-heading-title { letter-spacing: 0.02em; }
     @media (max-width: 767px) { ... }
   }
   ```
   Do not put custom CSS in widget HTML, inline `style=` attributes or any other scattered place. Do not edit built CSS/maps. If the gap can only be solved by changing a `.tpl` template (markup, not CSS), do not edit `.tpl` here: stop and follow contract Gate 12 (explain, ask the user, override only into the selected theme when it lacks that template and it is truly necessary).
9. Build with the toolkit from the project:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --selector .<class> --run <run-id>
   ```
   It runs the configured build command, reports output hash/mtime and checks the class exists in compiled CSS. If the command is not configured or differs from the real pipeline, stop and run **leo-setup**/ask the user; never invent a build command. Ensure exit 0. Rebuild only through this command.
10. If the section's settings were updated to add the class, they were already applied by **leo-build** (`section apply` clears relevant caches). Otherwise note any cache/CDN step required by the project and verify on the real frontend during **leo-qa** (fresh browser, check the rule is loaded/applied, not just present in the file).

## Report

Return: the verified gap (why controls insufficient), class + which setting carries it, SCSS file/diff summary, build command/result (`beforeHash -> afterHash`, selector present), confirmation that every file touched is inside the selected theme directory (plus workspace artifacts), and any visual behavior still needing QA. Do not claim the visual result until QA/browser confirms it; no widget/core PHP or module `.tpl` changes.
