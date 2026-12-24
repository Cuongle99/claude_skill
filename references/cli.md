# CLI cheatsheet — leo-ui-kit

Run the toolkit with Node from the project (or any directory inside it, since config lookup walks upward):

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" <command> [action] [flags]
```

On Windows PowerShell use `node "$env:CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" ...` or call `node "${CLAUDE_PLUGIN_ROOT}/scripts/leo.mjs" ...` from Git Bash. If the variable is unavailable in your shell, locate the loaded `leo-ui-kit/scripts/leo.mjs` file and use its path. Every command accepts `--json`; most mutating commands also accept `--config <path>`.

Each skill (`skills/<name>/SKILL.md`) embeds the exact commands it needs in a "Commands used in this skill" block; skills do not require reading this file. Use this cheatsheet only as a fallback reference for a command or flag that is not listed in the active skill.

## Setup and environment

- `setup detect` — inspect PrestaShop root, PHP/Node/browser, theme, docs, SCSS entry. Does not write.
- `setup init [--force]` — write `.leo-ui-kit.json` at the shop root after the user confirms the detected values.
- `setup doctor` — validate config paths, binaries, theme, module and docs. Read-only.
- `runtime snapshot [--profile <id>] [--run <run-id> | --out <file>]` — fresh read-only runtime inventory; writes a JSON snapshot only when asked.
- `runtime verify --run <run-id> | --snapshot <file>` — compares a saved snapshot with current runtime; exit 2 when stale.
- `widgets schema --types heading,LeoProductTab,section,column [--all] [--out <file>]` — live control schema + allowed option keys + registration/editable status. Save to a run path with `--out "<run-dir>/widgets-schema.json"`.
- `run create --slug <slug> [--run <id>]` — create a workspace run directory (`runs/<run-id>/...`); prints `runId` and paths. `run latest` prints the latest run id.
- `state show|set|approve|clear` — single-section workflow state (see `workflow-state.md`).

## Validate and write one section

- `validate --blueprint <file> [--runtime <file>] [--out <file>]` — fresh runtime + runtime widget schema + policy checks. Exit 1 on errors. (A saved `--runtime` is for fixtures only; normal flow uses fresh.)
- `section apply --plan <blueprint.json> [--run <run-id>]` — validates, then **dry-run** by default and shows count/index/hash changes. Add `--apply` to write.
- `section apply --plan <blueprint.json> [--run <run-id>] --apply` — writes one section through the save path, creates backup + revision, verifies only the target default-language row changed, clears caches. Refuses stale `baseContentHash`.
- `section rollback --backup <backup.json> [--run <run-id>]` — dry-run; add `--apply` to restore a backup (makes a safety backup first).
- `section apply` always runs the validator before dry-run/apply; there is no bypass flag (`--no-validate` is rejected). If validation fails, fix the blueprint (or pass `--allow-placeholder-links` only for user-approved `#`/`#!` links).

Blueprint required shape (see `schemas/blueprint.schema.json`):

```json
{
  "schemaVersion": 1,
  "runId": "<run-id>",
  "sectionSlug": "<slug>",
  "designSource": { "type": "figma|demo|mixed|import-html|import-image", "hosts": ["demo.example.com"] },
  "target": {
    "profileId": 3, "shopId": 1, "idLang": 1, "language": "default",
    "hook": "displayHome", "contentId": 11, "contentKey": "content...",
    "mode": "append|replace|insert-after|insert-before",
    "targetSectionId": null,
    "baseContentHash": "<contentHash from runtime snapshot>"
  },
  "section": { "id": "unique-id", "elType": "section", "isInner": false, "settings": {}, "elements": [] },
  "decisions": { "approvedTemplateKeys": [] },
  "styleGaps": [{ "class": "dot-free-class", "target": "<element id>", "properties": ["letter-spacing"], "reason": "...", "controlsChecked": [{ "control": "letter_spacing", "reason": "..." }] }]
}
```

## Design reference (demo site / Figma image / imported files)

- `reference capture --url <url> --slug <slug> [--run <run-id> | --out <dir>] [--viewports desktop=1920x1080,tablet=768x1024,mobile=390x844] [--fresh] [--headed] [--attach-port <port>] [--note "<text>"] [--source-type demo] [--wait-ms <ms>]`
  - Captures an immutable baseline under `<run>/reference/` (or `--out`): `reference.json`, `REFERENCE-REPORT.md`, `screenshots/`, `viewports/*.json`, `assets.json`.
  - If `reference.json` already exists it refuses unless `--fresh` (creates a new sibling `reference-<timestamp>/`).
  - Supports `file://` URLs / local HTML for fixtures. Never stores cookies/tokens.
- `reference import --html <file> --slug <slug> [...]` — same pipeline for a saved HTML page.
- `reference import --image <file> --slug <slug> [--source-type figma] [--frame <WxH>] [--viewport-name desktop] [--name "<node>"] [--neighbors "<spacing notes>"] [--note ...]` — copy a manual reference image (no DOM measurements). For Figma exact-node exports use `--source-type figma --frame WxH` (PNG at 1x, width == frame width): this stores a `desktop` baseline viewport (section index `0`) with the exported image, frame size and neighbor-spacing notes for automated pixel comparison. Images are never resized.
- `reference analyze --reference <reference.json> [--viewport <name>] [--section <index>]` — inspect sections; with `--section` returns filtered typography/images/backgrounds/videos/links/controls/outline.

## QA in a real browser

- `qa run [--url <url> | --html <file>] [--profile <id>] [--selector <css> | --section-id <id>] [--reference <reference.json>] [--ref-section <index>] [--viewports ...] [--compare-viewports <names>] [--responsive-viewports <names>] [--exceptions <file>] [--pixel-threshold <n>] [--technical-only] [--checks <file>] [--run <run-id> | --out <dir>]`
  - Without `--url`, opens `baseUrl` + profile preview query. With `--profile`, uses `previewUrlTemplate` from config.
  - With `--reference` and no `--viewports`, reuses the baseline viewports; viewport sizes must equal the baseline (no image resizing). `--ref-section` is the baseline section index (Figma image baseline = `0`). Without `--reference` (or with `--technical-only`) only technical checks run: `mode: technical-only`, fidelity is NOT VERIFIED and the result can never be PASS.
  - Viewport roles come from `blueprint.designSource.compareViewports`/`responsiveOnlyViewports` (when `--run` is given) or from `--compare-viewports`/`--responsive-viewports`: `compare` viewports are compared pixel-by-pixel + attribute table against the baseline image; `responsive-only` viewports get technical checks only (Figma desktop-only: tablet/mobile are responsive-only and never fail for missing sample images).
  - Report separates `technical` (images/links/overflow/console/interactions) and `fidelity` (pixel diff, attribute table, layout tolerance, blockers). Outputs `qa-report.json`, `qa-report.html`, `screenshots/`, and `compare/<viewport>-{reference,live,diff}.png` (red = differing pixel, orange = non-overlapping area/size mismatch; no resizing). Pixel metrics report `absoluteDiffPixels` (exact RGBA at threshold 0, including non-overlap) separately from `toleranceExceededPixels` (diagnostic count above `--pixel-threshold`), plus `layoutOnly` / `layoutAnalysis` (element-based status, per-element `elements` with per-axis shifts, `blockers`/`issues` carrying reason, element and region). `--pixel-threshold` is diagnostic only and never hides an absolute difference.
  - Exit codes: `0` = PASS, PASS_WITHIN_TOLERANCE or PASS_WITH_EXCEPTIONS · `2` = FAIL · `3` = NOT_VERIFIED (missing baseline / wrong viewport size / section or baseline section image not found / compare viewport not run / layout measurements missing / technical-only) · `1` = tool error. `PASS` requires technical PASS + fidelity PASS + every required compare viewport compared against a same-size image with 0 absolute differing pixels (`match100: true`). `PASS_WITHIN_TOLERANCE` ("ĐẠT TRONG DUNG SAI", `withinTolerance: true`, `match100: false`, exit 0) requires technical PASS and verified layout-only differences within the **2 CSS px cap** for position/size/spacing (every differing region explained by the measured per-axis shift of its own uniquely matched element; whole element region checked after the shift plus the rest of the image; complete measurements, no color/font/image/content change; never uses `--pixel-threshold`, never resizes; >2px, direction mismatch or confirmed content change fails; missing/ambiguous measurements, unexplained residue, stretch/overlap/edge cases are NOT_VERIFIED with blocker reason + element/region). `PASS_WITH_EXCEPTIONS` requires technical PASS and only strict user-approved exceptions from `--exceptions <file>` — reported as pass with exceptions, never 100%. Exception file `{ "exceptions": [...] }` rules: concrete `viewport` and `code` required (never `"*"` or empty), allowed codes `pixel_diff|reference_style_mismatch|reference_geometry_mismatch|reference_background_mismatch`; every entry needs `reason`, `approvedBy: "user"` and `userMessage` (verbatim quote of the user's chat approval); `pixel_diff` needs `region {x,y,width,height}` (inside the section image) + `maxDiffPixels` — only pixels inside the region are ignored, differences outside every region / above `maxDiffPixels` / total region area >50% of the section FAIL, and image size mismatch is never excepted; `reference_*` needs `property` (`reference_style_mismatch` also needs matching `text`). A malformed exceptions file stops `qa run` with a clear error. Report HTML/JSON and CLI print each accepted exception with region, pixel count vs `maxDiffPixels` and `userMessage`. Ask the user in chat and wait for approval before writing the exception file.
  - `--checks` JSON: `{"interactions":[{"name":"open menu","actions":[{"type":"click","selector":"..."},{"type":"wait","ms":400},{"type":"expectVisible","selector":"..."}]}]}`. Supported actions: `click`, `hover`, `wait`, `press`, `expectVisible`, `expectHidden`, `expectText` (`contains`/`equals`), `expectAttribute`, `expectCount`, `eval`.
- `qa report --report <qa-report.json> [--html <out.html>]` — re-print/re-render an existing report (same exit-code semantics).
- `state set --status awaiting_user` requires a verified QA report (`summary.status` PASS/PASS_WITHIN_TOLERANCE/PASS_WITH_EXCEPTIONS, `verified: true`) in the run directory; use `--qa-report <path>` to point at a specific report. NOT_VERIFIED / technical-only / FAIL reports are rejected. It also rejects a run whose SCSS was modified without a passing `scss audit` on the latest compiled CSS (missing, FAIL/unmapped or stale report).

## Assets, products, media, modules, docs

- `assets build [--dry-run] [--selector .class] [--run <run-id> | --profile-key <profileKey> | --profile <id>] [--global] [--out <file>]` — run the configured build command, report hash/mtime, verify a selector exists in compiled CSS. Never edit built CSS by hand.
  - **Profile-scoped (default for a build run):** with `--run <run-id>` (uses `<run>/blueprint.json` `target.profileId` + `<run>/runtime.json` profiles, fresh runtime fallback), `--profile-key <profileKey>` or `--profile <id>`, it compiles the target profile's SCSS: `assets.profileScssEntry` → `assets.profileOutputCss` (`{profileKey}` placeholder; defaults `<theme>/_dev/css/modules/leoelements/views/css/profiles/{profileKey}.scss` → `<theme>/assets/css/modules/leoelements/views/css/profiles/{profileKey}.css`). If the profile SCSS file is missing it is created from the theme skeleton (`@import "theme_variables";`) inside the selected theme; dry-run reports `willCreateScss` without writing. Build args/command have the configured `scssEntry`/`outputCss` paths swapped for the profile paths; `assets.profileBuild` (optional, with `{scss}`/`{css}`/`{profileKey}` tokens) overrides the command for profile files. Report adds `profileScoped`, `profileKey`, `profileId/Name`, `scssEntry`, `outputCss`, `createdScss`, `usedProfileBuild`.
  - `--global` forces the shared `assets.scssEntry` → `assets.outputCss` (`front.scss`/`front.css`) for styles that must apply across profiles.
  - With `--run <run-id>`, the compiled profile CSS, `theme.css` and `front.css` are snapshotted under `<run-dir>/scss-baseline/` **before the first build of the run** (also done by `run create`); existing snapshot entries are never overwritten.
  - Refuses SCSS/output paths (shared or profile templates) that resolve outside the selected theme directory (`config.paths.themeDir`, contract Gate 11).
- `scss audit --run <run-id> [--widgets-schema <file>]` — audit SCSS changes for a run. Compares the current `profile.css`, `theme.css` and `front.css` against the pre-build snapshot and lists every added/modified CSS declaration. Requirements: the declaration selector must contain a `styleGap.class`; the property must be in that gap's `properties[]`; `styleGaps` entries require `class`, `target` (element id carrying the class), `properties[]`, `reason`, `controlsChecked[]`. Each property is mapped via the CSS-property table and checked against the target widget's real schema (loaded from `<run-dir>/widgets-schema.json` or live `widgets schema`), including `_tablet`/`_mobile` and hover control variants: a matching control **FAIL**s unless `controlsChecked` records that exact control key with a specific reason (`{ "control": "...", "reason": "..." }`), which becomes a **WARNING** to carry into the handoff for user approval. Properties absent from the mapping table are reported `unmapped` and never treated as passed. Writes `<run-dir>/scss-audit.json` (declarations, errors, warnings, unmapped, `latestHashes`); exit `0` = PASS / PASS_WITH_WARNINGS, `2` = FAIL.
- `products list` — real templates for this shop (record, theme `.tpl`, shop active flag, usage). Never auto-select.
- `products verify --key <plist_key>` — verify record + theme/module file.
- `products create --plan <template-plan.json>` — dry-run; add `--apply` only after user approved the template plan. Plan: `{ "plist_key": "plist...", "name": "...", "class": "...", "params": { "gridLeft": [], "gridRight": [] } }`. Fragment names are validated against theme/module files first.
- `media prepare --reference <reference.json> [--section <index>] [--limit N] [--manifest <file>] [--skip-download]` — download reference assets to the configured staging dir (default `tmp/homepage-images/`) without touching the runtime.
- `media prepare --files a.png,b.webp | --file <path> [--manifest <file>]` — stage local exports (Figma exports, manual assets).
- `media verify --url <url>[,<url>] | --manifest <file>` — unauthenticated public fetch, HTTP status/content type/decode/dimensions. Exit 2 on failure.
- `media publish --manifest <file>` — dry-run list; add `--apply` only after explicit user confirmation. Opens a headed persistent browser profile to the configured file-admin URL; best-effort automation of file selection. If login/UI prevents upload or URL detection, entries remain staged — upload manually and use `media register`.
- `media register --manifest <file> --entry <id|filename> --url <publicUrl>` — verify a public URL and attach it to an entry.
- `modules inspect` — real menu groups/items, slideshow groups/slides, blog categories/posts. Read-only.
- `modules apply --plan <module-plan.json>` — dry-run; add `--apply` only after user confirmed and data will be created for the default language. Plan scope `slideshow` (`group` + `slides[]` with `title`, `image_url`, optional `layer_html`/`layers`/`params`) or `menu` (`group` + `items[]` with `ref`, `title`, `type`, `item`, optional `parent`, `url`, `position`). Refuses existing titles/randkeys; blog only inspects existing real data.
- `docs audit` — checks relative links, stale old theme name and likely secrets; exit 2 on issues.
- `docs regen [--dry-run]` — run the project's `generate-widget-reference.mjs` after widget behavior changes.

Project config `.leo-ui-kit.json` fields: `shopRoot`, `shopId`, `theme`, `baseUrl`, `previewUrlTemplate`, `docsDir`, `workspaceDir`, `media.{provider,stagingDir,adminUrl}`, `tools.{php,node,browser,browserMode,cdpPort,browserProfileDir}`, `assets.{scssEntry,outputCss,profileScssEntry,profileOutputCss,fontsScss,baseVariablesScss,themeScssEntry,themeOutputCss,build,profileBuild}`, `qa.{viewports,tolerance}`, `policies.{themeScopedEdits,tplOverrideInThemeOnly}` (default `true`; documented policy flags — never put secrets, cookies or tokens in it).

Path policy (contract Gates 5, 11–13): all shop file edits stay inside the selected theme directory (`themes/<theme>/`, `config.paths.themeDir`); theme fonts and `:root` variables live in `_dev/css/partials/_fonts.scss` (Google Fonts `@font-face`) and `_dev/css/_base_variables.scss` and compile via `theme.scss` → `assets/css/theme.css`; custom SCSS for a section goes into the built profile's own `profiles/<profileKey>.scss`, never into the shared `front.scss` unless it is global and user-approved; never edit modules, core, admin, other themes or built CSS by hand. `.tpl` edits are a last resort: only override a missing template into the selected theme's override path, only when truly necessary, with user confirmation.
