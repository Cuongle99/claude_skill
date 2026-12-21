# Changelog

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
