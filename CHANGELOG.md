# Changelog

## 0.11.0 — 2026-12-24

Tighten QA exceptions to region-bounded user approvals, make design-source measurements beat plugin conventions, and add the `scss audit` command with a hard `awaiting_user` gate.

- **QA exceptions (`scripts/lib/qa-eval.mjs`, `scripts/lib/pixel-diff.mjs`, `scripts/lib/qa.mjs`, `scripts/commands/qa.mjs`)**: `"*"` and empty `code`/`viewport` are rejected; every exception requires `reason`, `approvedBy: "user"` and verbatim `userMessage`; malformed `--exceptions` files stop QA with a clear error. `pixel_diff` requires `region {x,y,width,height}` + `maxDiffPixels`; new `analyzeRegionDiff` proves differences stay inside the region (any pixel outside, or above `maxDiffPixels`, or total region area >50% of the section — FAIL). Image size mismatch/resizing is never excepted. `reference_*` exceptions require `property` (`reference_style_mismatch` also matching `text`). HTML/JSON/CLI reports and the handoff print each exception's region, differing pixel count vs `maxDiffPixels` and `userMessage`. `skills/leo-qa` and `references/qa-verification.md` require asking the user in chat and waiting for the reply before creating the exception file.
- **Design measurements beat conventions (`references/contract.md`, `references/blueprint-conventions.md`, `references/design-sources*.md`, `references/templates/section-spec.md`, `skills/leo-design-spec`, `skills/leo-blueprint`)**: added the contract rule that values measured from demo/Figma at the matching viewport always win; removed the default 15px horizontal section padding, "tablet identical to desktop" and mobile font-size reduction examples (14px/21px). Proposed values are allowed only when the source has no measurement for that viewport and must be labeled `PROPOSAL` in `spec.md`. The dimensions zero-fill rule is unchanged.
- **SCSS audit (`scripts/commands/scss.mjs`, `scripts/lib/scss-audit.mjs`, `scripts/commands/assets.mjs`, `scripts/commands/run.mjs`, `scripts/commands/validate.mjs`, `scripts/commands/state.mjs`, `scripts/lib/validate.mjs`, `references/schemas/blueprint.schema.json`)**: new `node scripts/leo.mjs scss audit --run <run-id>` command. `styleGaps` now require `class`, `target` (element id), `properties[]`, `reason`, `controlsChecked[]` (object `{ control, reason }` allowed, `key` accepted as alias). Pre-build compiled profile CSS, `theme.css` and `front.css` are snapshotted under `<run-dir>/scss-baseline/` (on `run create`, blueprint validate, and before the first `assets build --run`). Audit diffs every added/modified declaration (plain-Node CSS parser), requires the selector to contain a styleGap class and the property to be in its `properties[]`, checks the property mapping against the real widget schema (including `_tablet`/`_mobile`/hover control variants) — a matching control FAILs unless `controlsChecked` records that exact key with a specific reason (WARNING for handoff user approval); properties outside the mapping table are reported `unmapped` and never pass. Writes `<run-dir>/scss-audit.json`; `state set --status awaiting_user` rejects runs with modified SCSS whose audit is missing, failing, or stale against the latest SCSS/compiled CSS. Updated `skills/leo-style-fallback`, `skills/leo-build`, `skills/leo-qa`, `references/cli.md`, `workflow-state.md`, `handoff-report.md`, and `skills/leo-blueprint`/`blueprint-conventions.md`.
- **Tests**: new `tests/qa-exceptions.test.mjs` (wildcard/empty rejection, 900k-pixel + size-mismatch regression, region boundary/max/50% checks, reference property/text rules, report/CLI `userMessage` output, malformed file stop) and `tests/scss-audit.test.mjs` (CSS parser/diff, responsive/hover control matching, styleGap audit pass/warn/fail/unmapped, theme/front coverage, pre-build snapshot, CLI exit codes, awaiting_user gate + stale audit); updated `tests/qa-verdict.test.mjs` and `tests/validate.test.mjs` for the stricter rules.

## 0.10.0 — 2026-12-24

Separate technical QA from design fidelity, enforce pixel-diff verification with fixed baselines, and block false PASS / premature `awaiting_user`.

- **`scripts/lib/qa.mjs`, `scripts/lib/qa-eval.mjs`, `scripts/commands/qa.mjs`**: QA now returns two independent results — `technical` (section found, broken images, bad links, overflow, console/HTTP, interactions) and `fidelity` (pixel diff + attribute table: expected – actual – deviation). Overall statuses: `PASS` (technical PASS + fidelity PASS + 0 differing pixels = MATCH 100%), `PASS_WITH_EXCEPTIONS` (technical PASS + only user-approved exceptions; never 100%), `FAIL`, `NOT_VERIFIED` (missing baseline, wrong viewport size, section/section-image not found, compare viewport not run, or technical-only run without baseline). Exit codes: 0 PASS/PASS_WITH_EXCEPTIONS, 2 FAIL, 3 NOT_VERIFIED, 1 tool error. Technical-only mode stays available for older runs without `--reference`, but can never pass.
- **`scripts/lib/pixel-diff.mjs`** (new): pure-Node PNG decode/encode + pixel diff without any resizing. Reports `diffPixels`, `overlapDiffPixels`, `nonOverlapPixels`, `matchPercent`, sizes and `resized: false`; writes `compare/<vp>-reference.png`, `compare/<vp>-live.png`, `compare/<vp>-diff.png` (red = differing pixel, orange = non-overlapping/size-mismatch area).
- **`scripts/commands/qa.mjs` / `scripts/lib/qa.mjs`**: new flags `--compare-viewports`, `--responsive-viewports`, `--exceptions <file>` (user-approved differences), `--pixel-threshold` (default 0 = strict), `--technical-only`; viewport roles are read from `blueprint.designSource.compareViewports`/`responsiveOnlyViewports` when `--run` is given. Figma desktop-only baselines automatically treat tablet/mobile as responsive-only (never failed for missing sample images); demo baselines require every captured viewport at the exact baseline size. HTML/JSON report includes pixel metrics, diff images, attribute table, blockers and accepted exceptions.
- **`scripts/commands/reference.mjs`**: `reference import --image` extended for Figma exact-node exports: `--source-type figma --frame WxH --viewport-name desktop --name "<node>" --neighbors "<spacing notes>"`; stores frame size, image size, neighbor notes and a `desktop` baseline viewport with section index `0` (image = baseline section screenshot) and a stable hash. PNG/JPEG extension preserved.
- **`scripts/commands/state.mjs`**: `state set --status awaiting_user` now requires a verified `PASS`/`PASS_WITH_EXCEPTIONS` QA report in the run (latest `qa-report.json` or `--qa-report <path>`); missing/legacy/NOT_VERIFIED/technical-only/FAIL reports are rejected.
- **`references/schemas/blueprint.schema.json`, `skills/leo-design-spec`, `skills/leo-blueprint`, `references/design-sources.md`, `references/templates/section-spec.md`**: baseline standard for demo (fixed captured images per viewport/state) and Figma (exact-node export image + frame size + spacing to surrounding parts); blueprint records `referencePath`, `sectionIndex`, `frame`, `image`, `neighborNotes`, `compareViewports`, `responsiveOnlyViewports`.
- **`skills/leo-qa`, `skills/leo-convert`, `references/workflow-state.md`, `references/contract.md`, `references/cli.md`, `references/templates/handoff-report.md`, `README.md`**: documented statuses, exit codes, NOT_VERIFIED rule, MATCH 100% rule, font/rendering-difference reporting, approved exceptions (never 100%), diff artifacts and updated handoff fields.
- **`tests/`**: `pixel-diff.test.mjs` (identical image, 1-pixel diff, size mismatch without resizing, threshold), `qa-verdict.test.mjs` (identical, 1-pixel diff + approved exception, wrong viewport, missing baseline, wrong section, Figma desktop-only, omitted baseline viewport), `state-guard.test.mjs` (awaiting_user guard), plus `tests/fixtures/figma-node.html` for the Figma desktop-only pilot.

## 0.9.1 — 2026-12-23

Remove the `section apply --no-validate` validator bypass so validation can never be skipped.

- **`scripts/commands/section.mjs`**: `section apply` now always runs the blueprint validator before dry-run/apply; passing `--no-validate` is rejected with an explicit error (fix the blueprint instead). `validated` in apply output is always `true`.
- **`references/cli.md`, `references/contract.md`, `references/workflow-state.md`, `skills/leo-build/SKILL.md`, `README.md`**: documented that there is no validation bypass flag; validation errors must be fixed in the blueprint (`--allow-placeholder-links` remains the only downgrade, for user-approved `#`/`#!` links).
- **`tests/section-apply-guard.test.mjs`**: verifies `--no-validate` is rejected on `section apply`.

## 0.9.0 — 2026-12-22

Codify Product Card 4th SCSS tier (`_product-item.scss`), `LeoProductCarousel` Live Edit-first rules, `leofeature` icon/badge/QA rules, and static single-slide `LeoSlideshow` anti-flicker defaults.

- **`leo-style-fallback`**: expanded SCSS placement to 4 tiers adding `_dev/css/app/_product-item.scss` (`assets build --theme`) for `.product-miniature.<card-class>`; added CSS `mask-image` + `currentColor` icon swaps for `leofeature` action buttons, `.sub-title-widget { order: -1; }`, no CSS `aspect-ratio`/`object-fit` on Back Office-sized product `img`, duplicate `.discount-percentage` cleanup with distinct `.discount`/`.on-sale` badge colors, and Slick capsule arrow `content: ''` + `opacity: 1` + desktop-only hover without `:focus` fill.
- **`leo-products` & `references/modules/product-template.md`**: documented 10-digit `plist\d{10}` key format, exclusive `_product-item.scss` product-card styling, Back Office image sizing, and `.product-flags` vs `.discount-percentage` deduplication.
- **`leo-blueprint` & `leo-module-data`**: documented `LeoProductCarousel` Live Edit `spacing`/`spacing_tablet`/`spacing_mobile`, `navigation: "arrows"`, `infinite: "no"` + desktop `.slick-list { overflow: visible }`, `LeoProductCarousel.php` `arrows_size`/`arrows_color` selector quirk, and `LeoSlideshow` single-slide `timer_show = '2'` + `fx = 'fade'`.
- **`leo-qa`**: added `leofeature` `bad_link` (`javascript:void(0)` / `#`) on product-card action icons to Known QA noise.

## 0.8.0 — 2026-12-22

Support `icons/svg` validation, refine skills (removed redundancies/superseded rules & fixed `leo-style-fallback` numbering), and add Slick carousel, specificity, inline SVG, and responsive breakpoint rules.

- **`scripts/lib/validate.mjs`**: accept `icons` control values with `library: "svg"` and `value: { url, id? }` (fixes `icons_shape` error for Live Edit SVG icons).
- **`leo-blueprint`**: added inline SVG folder (`themes/<theme>/assets/img/modules/leoelements/images/`), `hide_mobile: "hidden-phone"`, `992px–1024px` Bootstrap/Elementor breakpoint gap, carousel section padding exception (zero Section padding when slides carry `padding: 0 15px`), consolidated `toggle_text` widget pattern, and trimmed duplicate SCSS-location text.
- **`leo-style-fallback`**: fixed step numbering (`1–11`), replaced superseded `data:image/svg+xml` guidance with inline SVG-first (reserving data URIs for CSS pseudo-elements), trimmed redundant CSS example list, and added Slick vertical-centering (`.slick-track` flex center), `.slick-track .slick-slide` padding (never `.slick-list`), specificity traps (`slick-theme.css`, Elementor dropdowns, mobile `.elementor-row > .elementor-column`), SVG sizing, and `<= 1400px` badge tuck rules.
- **`leo-qa`**: merged duplicate viewport lists into `1400/1280/1024/992/991/767/375/320`, added clean reload per viewport for Slick carousels, and added `320px` all-slide checks (vertical centering, peeking, arrow `left`/`right`, glyph gap).
- **`leo-setup`**: replaced outdated SCSS compiler phrasing with `assets build --theme`.

## 0.7.0 — 2026-12-21

Live Edit dimensions zero-fill rule, column-scoped class hygiene, shared `theme.scss`/`front.scss` routing, header alignment/opacity/QA checks, `--theme` asset builds, and `--allow-placeholder-links`.

- **`scripts/lib/validate.mjs`, `scripts/commands/validate.mjs`, `scripts/commands/section.mjs`**: added opt-in `--allow-placeholder-links` flag to downgrade explicitly user-approved `#`/`#!` links from error to warning (unsafe `javascript:` links remain blocked).
- **`scripts/commands/assets.mjs`**: added `--theme` flag to compile `assets.themeScssEntry` → `assets.themeOutputCss` inside the selected theme without manual Sass commands. (Note: `beforeHash -> afterHash` reporting is accurate; identical hashes occur only when an external IDE/file watcher compiles the SCSS before `assets build` runs.)
- **`leo-blueprint`**: codified filling all 4 sides of `dimensions` controls (`padding`, `_padding`, `margin`, `_margin`, `_border_width`) with `"0"` (never `""`, which silently drops the entire CSS rule in Leo Elements); minimizing widget `_css_classes` in favor of section/column classes plus built-in Leo/Elementor classes; replacing CSS `column-gap` and mobile edge padding with widget `_margin*` and column `padding_mobile`; using symmetric column `_inline_size` (e.g. `45/10/45`) and logo `align*` controls instead of custom `.elementor-row` flex CSS; avoiding non-Google custom `@font-face` names in Live Edit `*_typography_font_family`; `sign-in` repeater `_id` requirements (`base.php:764` warnings); border-none `""` + `border_width` `"0"`; `_inline_size_tablet`/`_mobile` keys; and checking PHP widget markup before assuming toggle text labels or `.tpl` overrides (`LeoAjaxSearch` topbar, `shopping-cart`).
- **`leo-style-fallback`**: documented 3-tier SCSS placement (`_menu.scss`/`_menu.vars.scss` → `theme.css`, shared cross-profile UI like `.slick-prev/.slick-next` & header actions → `front.scss`, single-profile overrides → `profiles/<profileKey>.scss`); auditing and removing redundant Live Edit/base CSS overrides; using `display: flex` (not `inline-flex`) inside `block`/`list-item` wrappers to avoid `+7px` baseline offsets; scoping `opacity` to `.leo-selector__item--current > .leo-selector__link` only; and prohibiting CSS `:after` `content:` text for visible UI labels without user approval.
- **`leo-design-spec`**: added `opacity` / ancestor opacity chain capture alongside `color` (e.g. muted demo localization buttons using `color: rgb(0,0,0); opacity: 0.2`) and early confirmation of header responsive rules (keeping currency/language vs action label hide breakpoint such as `<= 1400px`).
- **`leo-qa`**: added computed-style checks for configured dimensions emitting non-zero CSS, sibling action vertical-center alignment (`±1px`), desktop/mobile logo dead-center check (`±1px`), intermediate laptop viewports (`1400px`, `1280px`, `1200px`), currency/language `opacity`, `390px` hamburger collision, and documented known QA false positives (`javascript:void(0);` selector triggers, hidden demo nodes, `mona sans` vs `mona-sans`).
- **`leo-build`**: added stale Live Edit tab warning (remind user to F5 refresh after `section apply --apply`), `--allow-placeholder-links` guidance, `assets build --theme` note, and corrected `leoelements_meta` DB columns (`id`, `name`, `value`).
- **`leo-module-data`**: documented `require_once _PS_MODULE_DIR_ . 'leobootstrapmenu/libs/Helper.php';` before `Btmegamenu->add()`, and `LeoGenCode` + Smarty wishlist pattern (noting logged-in `$ap_total_wishlist` runtime check).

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
