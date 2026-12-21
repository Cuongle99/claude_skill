# Changelog

## 0.6.0 — 2026-12-21

PrestaShop 9.2 write fix, empty starter content support, Live Edit-first layout/padding/typography conventions, `LeoBlockCarousel` rules, minimal SCSS audit and demo capture/QA lessons.

- **Bug fix (`scripts/php/section.php`)**: removed redundant `$post->id_lang = (int) $idLang;` assignment that threw `Cannot access protected property LeoElementsContentsModel::$id_lang` on PrestaShop 9.2 (constructor already sets `$idLang`); `leo_section_json_decode()` now treats empty starter content (`""`) as `[]`.
- **`leo-build` / `leo-preflight`**: documented PS 9.2 `id_lang` protection, empty starter hook content handling (`""` → `[]` via `LeoElementsContentsModel`), and mandatory `_elementor_css_id_lang_<id_lang>` meta cache deletion + Smarty/PrestaShop cache clearing after every save so Live Edit CSS renders immediately.
- **`leo-blueprint`**: codified Section height & horizontal padding (`left/right: 15px`, `top/bottom` empty) vs Column vertical padding (`top/bottom`, `left/right: 0`), maximizing Live Edit controls before SCSS (`overflow: "hidden"`, `content_width`, `line_height_mobile`, `letter_spacing_mobile`), keeping small-text typography unchanged on tablet while scaling mobile proportionally (readable sizes e.g. `14px/21px/-0.14px`, keeping column T/B padding), explicit user-requested `#` link exception note, and `LeoBlockCarousel` gotchas (explicit empty `item_image`/`item_description`, valid `item_type` values `""`/`category`/`cms`/`page`, full-link `item_description` + `<span>` CTA pattern).
- **`leo-style-fallback`**: added line-by-line redundancy audit against `common.css`/`slick.css`/`theme.css`/Live Edit CSS (with concrete examples from announcement bar), exact demo SVG `background-image` guidance, `text-decoration-thickness`/`text-underline-offset` note, and shared theme component guidance (`front.scss` `--global` with user agreement, light/dark contrast note for carousel arrows).
- **`leo-design-spec` / `leo-qa`**: added guidance to dismiss demo popup/cookie/toast overlays before baseline capture, audit pre-declared `@font-face` and `:root` font vars in `theme.css`/`_base_variables.scss` (flagging demo CDN hotlinks), measure underline thickness/offset, check `_elementor_css_id_lang_<id_lang>` when Live Edit styles are missing, and distinguish expected Slick `.slick-track` overflow warnings and popup `reference_text_missing` noise.

## 0.5.0 — 2026-12-21

Theme fonts and `:root` variables setup before building sections.

- New contract **Gate 13**: before building sections on a new theme, inspect the design source (demo site or Figma) for fonts and `:root` design tokens, configure `_fonts.scss` using CSS `@font-face` from **Google Fonts** (`fonts.gstatic.com`, checking variable axes such as `wdth` for narrow/condensed display fonts, keeping `vietnamese`/`latin-ext`/`latin` subsets and `font-display: swap`, verifying HTTP 200), update `_base_variables.scss` `:root` variables (keeping existing names intact; adding missing variables only when referenced by theme SCSS such as `--theme-color-secondary`), and recompile `theme.scss` → `theme.css` inside `config.paths.themeDir`.
- Auto-detected optional config fields in `scripts/lib/config.mjs`, `scripts/commands/setup.mjs` and `references/schemas/config.schema.json`: `assets.fontsScss`, `assets.baseVariablesScss`, `assets.themeScssEntry`, `assets.themeOutputCss` (checked in `setup detect` and validated inside the selected theme in `setup doctor`).
- Updated `skills/leo-setup`, `skills/leo-convert`, `skills/leo-design-spec`, `skills/leo-style-fallback` (explicit `font-family: var(--font-family-heading)` reminder so narrow/display elements do not silently inherit `body`'s `--font-family-base`), plus `references/contract.md`, `references/workflow-state.md`, `references/cli.md` and `README.md`.
- Extended `tests/config.test.mjs` for theme font/variable path normalization.

## 0.4.0 — 2026-12-21

Usable in Codex CLI and Antigravity in addition to Claude Code.

- Added Codex manifests: `.codex-plugin/plugin.json` (skills `./skills/`, interface metadata) and `.agents/plugins/marketplace.json` (marketplace `cuongle99-claude-skill`, plugin `leo-ui-kit` sourced from the repository root).
- Added Antigravity native manifest `.antigravity-plugin/plugin.json` (name, version, displayName, description, repository).
- Every skill now starts with a portable **Plugin root (`$CLAUDE_PLUGIN_ROOT`)** note: Claude Code sets the variable automatically; in Codex/Antigravity/other agents export it as `../..` from the `skills/<name>/SKILL.md` path (bash and PowerShell one-liners included), so all existing `${CLAUDE_PLUGIN_ROOT}` paths/commands work unchanged.
- README: install/update steps for Codex CLI (`codex plugin marketplace add`, `codex plugin add leo-ui-kit@cuongle99-claude-skill`), Antigravity (`agy plugin install <repo>`), and `agy plugin validate .` in the test list.

## 0.3.0 — 2026-12-21

Profile-scoped custom SCSS location.

- Custom SCSS for a section is now written into the SCSS file of the profile being built — `themes/<theme>/_dev/css/modules/leoelements/views/css/profiles/<profile_key>.scss` compiled to `themes/<theme>/assets/css/modules/leoelements/views/css/profiles/<profile_key>.css` (the file Leo Elements registers on the frontend for that profile) — instead of the shared `front.scss`/`front.css` that loads on every profile.
- `assets build` resolves the target profile: `--run <run-id>` (from `<run>/blueprint.json` `target.profileId` + `<run>/runtime.json`, fresh runtime fallback), `--profile-key <profileKey>`, or `--profile <id>`; it swaps the configured `scssEntry`/`outputCss` paths in the build command for the profile paths, creates a missing profile SCSS from the theme skeleton (`@import "theme_variables";`) inside the selected theme (dry-run only reports `willCreateScss`), and verifies the selector in the compiled profile CSS. `--global` forces the shared `front.scss`/`front.css`; `assets.profileBuild` optionally overrides the command with `{scss}`/`{css}`/`{profileKey}` tokens.
- New config fields `assets.profileScssEntry` / `assets.profileOutputCss` (`{profileKey}` templates; auto-detected by `setup detect` and defaulted beside `scssEntry`/`outputCss`), `assets.profileBuild`; schema, doctor checks (profile templates inside selected theme, profile SCSS directory) and `detect` checks updated.
- Contract Gate 5, `cli.md`, `workflow-state.md`, README and skills (`leo-convert`, `leo-build`, `leo-blueprint`, `leo-style-fallback`, `leo-setup`) updated to require the profile SCSS file; shared entry only for cross-profile styles with user agreement.
- Tests for profile target resolution (`--profile-key`, `--run` blueprint/runtime), profile template theme-scope guard, missing-profile-SCSS creation and rewritten build command.

## 0.2.0 — 2026-12-21

Theme-scoped edit policy and `.tpl` override guard.

- New contract hard gates: Gate 11 — every shop file edit during a conversion must stay inside the selected theme directory (`config.paths.themeDir` = `themes/<theme>/`); never edit module/core/admin/other-theme files or built CSS by hand. Gate 12 — avoid `.tpl` edits; only override a template the selected theme lacks into its override path inside the theme, only when truly necessary, with user confirmation and a recorded reason; never edit module `.tpl` files.
- `assets build` now refuses `assets.scssEntry`/`assets.outputCss` that resolve outside the selected theme directory; `setup doctor` reports them as errors.
- New config policy flags `policies.themeScopedEdits` and `policies.tplOverrideInThemeOnly` (default `true`) with schema/docs.
- Updated skills (`leo-convert`, `leo-build`, `leo-style-fallback`, `leo-blueprint`, `leo-setup`) and references (`contract.md`, `workflow-state.md`, `cli.md`, handoff template) to apply the rules.
- Tests for path containment helper, policy defaults and the `assets build` theme-scope guard.

## 0.1.0 — 2026-12-20

Initial plugin release.

- 12 skills: `leo-convert`, `leo-setup`, `leo-preflight`, `leo-design-spec`, `leo-blueprint`, `leo-build`, `leo-style-fallback`, `leo-qa`, `leo-products`, `leo-media`, `leo-module-data`, `leo-docs`.
- Toolkit CLI (`scripts/leo.mjs`): setup detect/init/doctor, runtime snapshot/verify, widgets schema, validate, section apply/rollback, reference capture/import/analyze, qa run/report, assets build, products list/verify/create, media prepare/verify/publish/register, modules inspect/apply, docs audit/regen, state and run helpers.
- PHP bridges for PrestaShop/Leo Elements runtime, live widget schemas, single-section apply with backup/revision/language-scope verification, Product List template verification/creation, menu/slideshow data creation.
- Browser automation via CDP (no npm dependencies): demo-site baseline capture, QA screenshots/DOM checks/interaction checks/reference comparison, best-effort media upload helper.
- References: contract, design sources, workflow state, CLI cheatsheet, templates, JSON schemas, module guides.
- Tests: policy validator/unit tests + optional read-only integration test.
