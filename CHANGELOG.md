# Changelog

## 0.1.0 — 2026-12-20

Initial plugin release.

- 12 skills: `leo-convert`, `leo-setup`, `leo-preflight`, `leo-design-spec`, `leo-blueprint`, `leo-build`, `leo-style-fallback`, `leo-qa`, `leo-products`, `leo-media`, `leo-module-data`, `leo-docs`.
- Toolkit CLI (`scripts/leo.mjs`): setup detect/init/doctor, runtime snapshot/verify, widgets schema, validate, section apply/rollback, reference capture/import/analyze, qa run/report, assets build, products list/verify/create, media prepare/verify/publish/register, modules inspect/apply, docs audit/regen, state and run helpers.
- PHP bridges for PrestaShop/Leo Elements runtime, live widget schemas, single-section apply with backup/revision/language-scope verification, Product List template verification/creation, menu/slideshow data creation.
- Browser automation via CDP (no npm dependencies): demo-site baseline capture, QA screenshots/DOM checks/interaction checks/reference comparison, best-effort media upload helper.
- References: contract, design sources, workflow state, CLI cheatsheet, templates, JSON schemas, module guides.
- Tests: policy validator/unit tests + optional read-only integration test.
