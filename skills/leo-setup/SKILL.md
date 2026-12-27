---
name: leo-setup
description: Detect and configure the leo-ui-kit project adapter for a PrestaShop shop using Leo Elements, or run doctor checks. Use on first use in a project, after changing machines/shops, when .leo-ui-kit.json is missing or invalid, or when setup doctor reports missing PHP/browser/theme/docs/asset paths. First run setup detect, show detected facts and ask the user to confirm before setup init (never credentials/tokens in config); run setup doctor and confirm the existing profile/hook/default language before any layout write.
argument-hint: "[detect | init | doctor]"
---

# Project setup and doctor

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` first — only if its content is not already in your context (re-read only after `/compact` or a summary reset). Setup writes only the project config file `.leo-ui-kit.json`; it never modifies the shop database, theme, modules or profiles.

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup detect [--php <path>] [--browser <path>] [--base-url <url>] [--theme <name>] [--docs-dir <path>] [--asset-command "<cmd>"] [--shopify-store <domain.myshopify.com>] [--media-upload-mode <auto|shopify-cli|shopify-admin-api|browser>] [--media-admin-url <url>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup init [--force] [--shopify-store <domain.myshopify.com>] [--media-upload-mode <auto|shopify-cli|shopify-admin-api|browser>] [--media-admin-url <url>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup doctor
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --dry-run
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --theme
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot
```

## Detect and confirm (first use)

1. From the project directory run:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup detect
   ```
   It finds the PrestaShop root, reads shop/theme/base URL/language through the CLI bootstrap, and checks PHP, Node, browser, theme directory, SCSS entry/compiled CSS and docs. If detection fails, report exactly which check failed; ask the user for the missing path/command rather than guessing. Optional overrides: `--php`, `--browser`, `--base-url`, `--theme`, `--docs-dir`, `--asset-command`.
2. Show the user the proposed config facts: shop root, shop id, theme, base URL, preview URL template, docs dir, workspace/staging dirs, PHP/Node/browser binaries, SCSS entry/output, build command, media destination. Confirm anything uncertain:
   - base URL must be the frontend URL the shop actually serves (do not assume from folders);
   - SCSS entry, compiled CSS output and the profile SCSS/CSS templates (`assets.profileScssEntry`/`profileOutputCss`, `{profileKey}` placeholder — e.g. `themes/<theme>/_dev/css/modules/leoelements/views/css/profiles/{profileKey}.scss` → `themes/<theme>/assets/css/modules/leoelements/views/css/profiles/{profileKey}.css`) must resolve inside the selected theme directory (`themes/<theme>/`, `config.paths.themeDir`) — file edits are only allowed inside the selected theme (contract Gate 11). Custom SCSS for a section is written to the built profile's own file, so confirm the profile SCSS directory exists or will be created inside the theme.
   - asset build command must compile the configured SCSS entry into the configured output CSS — run `assets build --dry-run` to show it; if the project has a different pipeline, ask for the correct command (or env `LEO_ASSET_BUILD_COMMAND`) and pass `--asset-command`;
   - media provider/store domain/admin URL: ask the user for their Shopify store domain (`--shopify-store <store>.myshopify.com`, or handle) and upload mode (`auto` default, `shopify-cli`, `shopify-admin-api`, or `browser`). Do not invent or hardcode another project's store domain.
3. Only after the user confirms, write the config:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup init
   ```
   If config already exists, do not overwrite; use `--force` only after explicit confirmation. The config holds facts/paths/commands only — never tokens, cookies, passwords or admin URLs with tokens.
4. Run `setup doctor` and then a read-only `runtime snapshot` to confirm Leo Elements, modules and default language are reachable. Report the result.

## Doctor / repair

- Run `node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup doctor`. Report errors/warnings verbatim (theme mismatch, base URL mismatch, missing docs/SCSS/build, SCSS/output or profile SCSS/CSS templates outside the selected theme, missing profile SCSS directory, browser not found, module disabled, PHP failure). An SCSS entry, compiled CSS path or profile SCSS/CSS template outside the selected theme directory is an error (`assets build` refuses it): fix the config paths to point inside `themes/<theme>/`, never point the build at module or another-theme files.
- Fix only by updating config values the user confirms (edit `.leo-ui-kit.json` accordingly, or re-run `setup init --force` with corrected override flags). Do not silently guess paths or switch the active profile/theme. For missing browser/PHP, ask the user to install or provide a path.
- If `docsDir` is absent, the plugin still works with generic references but project-specific rules keep priority; state that limitation.
- Document any project-specific build caveat for the skills (e.g. asset command verified/not verified).

## Theme fonts & `:root` variables (before building sections)

Before building the first section on a new theme (or when starter fonts/colors are still in place), follow contract Gate 13:

1. Inspect the design source (demo site or Figma) for loaded font families/weights/widths (including variable `wdth` axes) and `:root` design tokens (colors, headings/links/text/price, buttons + hover, product card/price/old-price/button/badge colors, block colors). If a demo site is password-gated, ask the user to unlock it in the browser pane — never bypass the gate.
2. Update `config.paths.fontsScss` (`themes/<theme>/_dev/css/partials/_fonts.scss`):
   - Declare CSS `@font-face` rules pointing to **Google Fonts** (`https://fonts.google.com/` / `fonts.gstatic.com`), not hotlinked demo CDN font files (e.g. Shopify CDN).
   - Match narrow/condensed display fonts with the matching variable width axis (e.g. `Mona Sans` `wdth=75` for `'Mona-Sans'` weights `500–900` vs `wdth=100` for `'Mona Sans'` body).
   - Keep required unicode subsets (`vietnamese`, `latin-ext`, `latin`), `font-display: swap`, and existing icon fonts (`Material Icons`). Verify each `.woff2` URL returns HTTP 200.
   - Flag any stale `@import` in `theme.scss` (e.g. leftover `Manrope`) and confirm with the user before removing it.
3. Update `config.paths.baseVariablesScss` (`themes/<theme>/_dev/css/_base_variables.scss`):
   - Keep existing `:root` variable names and update values to match the design source (font families, `--theme-color-default`, `--headings-color`, `--link-color*`, `--text-color`, `--price-color`, `--btn-*`, `--product-*`, badge colors, `--block-*`).
   - Add missing variables only when theme SCSS already references them (e.g. `--theme-color-secondary`).
4. Compile `config.paths.themeScssEntry` → `config.paths.themeOutputCss` via `node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --theme` (never hand-edit `theme.css`; stay inside `config.paths.themeDir`). If older `.leo-ui-kit.json` files lack `assets.themeScssEntry`/`themeOutputCss`, add them first. Confirm zero Sass errors and verify in the browser that `document.fonts` loads the expected faces and rendered widths match the demo.

## Output

A short summary: config path, checked facts, fonts/`:root` setup status (if run), unresolved warnings, and next command (`runtime snapshot` / `leo-preflight`). Do not start converting a design in this skill.
