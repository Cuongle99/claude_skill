# Conversion contract — non-negotiables

These rules apply to every skill in this plugin. Project documents and the live source/runtime win when they differ from a generic reference; record any conflict instead of silently choosing.

## Source priority and truth

1. The user's current instruction (this turn).
2. Project instructions (`CLAUDE.md`, `AGENTS.md`) and project docs (`docs/ai-theme/` or `config.docsDir`), plus the project config `.leo-ui-kit.json`.
3. The live PrestaShop source, module code and database via `leo-ui-kit` tools.
4. This plugin's generic references; old reports/samples/`tmp` scripts are historical evidence only, never runtime truth.

When docs mention another theme name or path, resolve the real theme/paths from config/runtime (`setup doctor`, `runtime snapshot`). Do not copy stale `leo_olla_elementor` paths into new work. Samples/XML files and old reports are not the layout runtime.

## Terms

- **Design source / nguồn thiết kế**: a Figma node link or a demo site page/section (URL or supplied HTML/image), or an explicit combination. There is no third implicit source.
- **Section**: one top-level section object in a Leo Elements hook content (`section → columns → widgets`), not the whole page.
- **Hook content**: a `leoelements_contents` row mapped from a profile position. Only the content explicitly targeted by the current section may change.
- **Live Edit controls**: real settings/controls of Section/Column/widget from the runtime schema. "Style in Live Edit" means using those settings keys/shapes, not writing HTML/CSS.
- **Blueprint**: `blueprint.json` containing exactly one section + target + decisions; the only input accepted by `section apply`.
- **Run / workspace**: one conversion run under `<workspaceDir>/runs/<run-id>/` and shared state at `<workspaceDir>/state.json` (default `<shopRoot>/tmp/leo-ui-kit/`).
- **Selected theme / theme được chọn**: the theme configured in `.leo-ui-kit.json` (`config.theme`, directory `config.paths.themeDir` = `themes/<theme>/`). Every shop file edit during a conversion stays inside it (Gate 11).

## Hard gates (never bypass)

1. **Existing profile only.** Never create, rename, activate/deactivate or change hook positions/params of a profile. Use the profile/content the user designated (preview via the project's preview query if needed). Verify profile + hook + content key + content id at runtime.
2. **Default language only.** Write/verify only the shop default `id_lang` (`runtime.language.defaultId`). Never duplicate content/profile, translate, or edit other languages. The apply script refuses non-default languages and verifies other language rows unchanged.
3. **One section per turn.** Analyze/plan may cover multiple sections, but a build turn creates or replaces exactly one section. After building and QA, report and **STOP** for user review. Do not start the next section until the user explicitly approves (or sends the next design source); use `state approve` only on explicit approval. Feedback on the current section stays on that section (re-open the source, fix, QA, stop again).
4. **Re-open the source before editing.** Immediately before implementing or fixing a section, reopen the exact Figma node in the user's open tab, or reopen the immutable demo baseline (correct viewport) / manual reference. Re-check measurements and surroundings, update the spec if needed, then edit.
5. **Controls first, SCSS last — and write it in the target profile's SCSS file.** Use runtime-verified Section/Column/widget controls for layout, spacing, typography, color, background, border, hover and responsive values. Only when a control truly cannot express the property: use a meaningful class name (no leading dot) via `css_classes` (Section/Column) or `_css_classes` (widget), write scoped SCSS in the **SCSS file of the target profile being built** (`themes/<theme>/_dev/css/modules/leoelements/views/css/profiles/<profile_key>.scss`, compiled to `themes/<theme>/assets/css/modules/leoelements/views/css/profiles/<profile_key>.css`; `config.paths.profileScssEntry`/`profileOutputCss`), where `<profile_key>` is resolved from `blueprint.target.profileId` → runtime `profiles[].profileKey`, run `assets build --selector .<class> --run <run-id>` (it resolves the profile from the blueprint and compiles that profile's SCSS), clear/check cache. Never write profile-specific custom SCSS into the shared `front.scss`/`front.css` — the shared entry loads on every profile and is only for global styles that must apply across profiles (use `--global` and confirm with the user). Both profile paths and the shared entry must resolve inside the selected theme directory — Gate 11. Never inject CSS via HTML/inline style, never edit built CSS as the source, never add SCSS just to hide wrong config or a font that did not load.
6. **New homepage media → staging → Shopify Files public URL.** New homepage images/videos come from Figma export or demo reference, are staged under `config.media.stagingDir` (e.g. `tmp/homepage-images/`), uploaded to the configured public file host after user confirmation, and only the verified public direct URL goes into settings. No theme/module/PrestaShop media upload, no staging/local/admin URL, no hotlinking the demo host. Existing product/brand/category/blog images keep real shop data URLs. If a control can only upload internally, stop and report — do not work around it.
7. **Products / Products Tabs.** Read the project product-template doc. Always `source="c"` and the Home category option key from runtime (never hard-code). Before any product widget is saved, list real templates (name, `plist_key`, theme `.tpl` existence, shop active, usage) and **ask the user** to choose an existing template or request a new one; record the chosen keys in `decisions.approvedTemplateKeys`. `source_pl` must be non-empty, not `default`, active for the shop, and the `.tpl` must exist. Carousel: `source_pl` at widget settings; Tabs: `source`/`category`/`source_pl` in every `items[]` entry, never at widget level. If no decision yet, leave the product widget incomplete and wait; never use `default` even as a temporary preview.
8. **Module data must be real.** Build menus/slideshows/blog only from/into real module data. Use randkeys/IDs from runtime or `modules apply`. `LeoSlideshow` uses `source__desktop/tablet/mobile` (never legacy `source`). If a module needs multi-language rows for structural reasons, stop and ask instead of writing other languages.
9. **No manual SQL writes, no sample XML edits, no direct DB edits.** Layouts are changed only through the editor/save pipeline represented by `section apply`/save models (backup + revision + verification). Read-only DB/source inspection is fine. Do not change widget/core PHP or module `.tpl` files as part of UI conversion (template overrides follow Gate 12); if the existing widgets genuinely cannot express required behavior, stop and report the gap.
10. **No secrets or private access data.** Never write tokens, cookies, API keys, session URLs or admin URLs with tokens into the plugin, project config, docs, logs, reports or commits. Browser automation must not read cookies/localStorage. Screenshots/baselines stay in the local workspace.
11. **File edits stay inside the selected theme.** Every shop file created or modified during a conversion — SCSS entry, theme assets, template overrides — must live inside `config.paths.themeDir` (`themes/<theme>/`). Never edit module, core, admin/controller, shop-root `override/` or another theme's files, and never hand-edit built CSS/maps. The only files written outside the selected theme are the plugin's own workspace artifacts (`config.workspaceDir`, `config.media.stagingDir`, media manifest). If a needed change falls outside the selected theme, stop and report it instead of editing; `setup doctor` and `assets build` refuse SCSS/output paths configured outside the theme directory.
12. **Avoid `.tpl` edits; override into the selected theme only when truly necessary.** `.tpl` templates are a last resort, never the first tool: first use Live Edit controls, widget settings or an existing theme template. Do not edit any `.tpl` file for styling or markup that a control/widget can express. If a template change is genuinely unavoidable:
    - only when the selected theme does **not** already provide that template, override (copy) the template into the selected theme's override path (PrestaShop convention `themes/<theme>/modules/<module>/views/templates/...`; product cards `themes/<theme>/modules/leoelements/views/templates/front/products/<key>.tpl`) and edit only that theme copy;
    - never edit the module's original `.tpl` or another theme's copy;
    - ask the user first, explain why controls/widgets are insufficient, and record the overridden file path and reason in the blueprint/decisions and handoff report. If the selected theme already contains the template and changing it is truly necessary, apply the same approval/recording rule and still edit only inside the selected theme.

## Evidence and honesty

- Every section ends with evidence: runtime snapshot/target, validation result, dry-run/apply result (hashes, backup, revision), asset build if any, QA report path, remaining desktop deviations, responsive decisions and interactions tested.
- Do not say "identical", "pixel-perfect" or "matches the original" while a visible difference remains. State what differs, at which viewport/state, and why (data, font, asset, control limitation).
- If a tool fails or a check is skipped, say so and what remains unverified. Dry-run is not apply; apply is not QA; QA PASS is not user approval.
- Reference snapshots are immutable for a run. Capture a new baseline (new run or `--fresh`) rather than overwriting to chase a changed live demo; record which baseline governed the work.
- A successful demo/Figma match is not a substitute for real purchase behavior (cart, prices, stock, login, variants). Use Leo/PrestaShop modules/widgets and test the real frontend, not static HTML.

## Artifact conventions

- Run directory: `tmp/leo-ui-kit/runs/<run-id>/` with `run.json`, `reference/`, `spec.md`, `runtime.json`, `blueprint.json`, `backups/`, `apply-*.json`, `asset-build.json`, `qa/qa-report.json|html`.
- Media manifest default: `tmp/leo-ui-kit/media/manifest.json`; staging: `tmp/homepage-images/` unless config says otherwise.
- `.leo-ui-kit.json` is facts/commands only; no credentials.
- Use `references/modules/*.md` for detailed product/menu/slideshow/blog procedures and `references/design-sources.md` for Figma vs demo rules.
