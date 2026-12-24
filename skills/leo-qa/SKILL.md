---
name: leo-qa
description: Verify the active PrestaShop Leo Elements section on the real frontend across desktop/tablet/mobile with separate technical QA (overflow/images/links/interactions) and design-fidelity comparison against a fixed baseline (demo capture or Figma exact-node export image, pixel diff + attribute table). Missing baseline, wrong viewport size or missing section is NOT VERIFIED — never a pass. Use after building/fixing one section, before reporting or stopping for user review. Fails and loops back to the same section; never starts the next section.
argument-hint: "<run-id> [--selector <css> | --section-id <id>] [--reference <reference.json> --ref-section <n>] [--exceptions <file>]"
---

# Section QA and handoff gate

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` and `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md` only if their content is not already in your context (re-read only after `/compact` or a summary reset), `${CLAUDE_PLUGIN_ROOT}/references/design-sources.md` and **only** the source file matching the baseline (`reference.json` `source.type: "figma"` → `references/design-sources-figma.md`; demo/HTML/image → `references/design-sources-demo.md`; both if combined), and `${CLAUDE_PLUGIN_ROOT}/references/templates/handoff-report.md`. Read `${CLAUDE_PLUGIN_ROOT}/references/qa-verification.md` **only** when `qa run` exits with a code other than `0` (FAIL / NOT_VERIFIED / tool error) or when you need to write a checks file (`--checks`) or an exceptions file (`--exceptions`); on a clean exit, the rules below are enough.

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --selector .<class> --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" qa run --run <run-id> --section-id <section-id> --viewports desktop=1440x900,tablet=768x1024,mobile=390x844 --reference "<baseline>/reference.json" --ref-section <index> --checks "<run-dir>/qa-checks.json" [--exceptions "<run-dir>/qa-exceptions.json"] [--out <dir>] [--profile <id> | --url <url>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" qa report --report "<run-dir>/qa/qa-report.json" [--html "<out.html>"]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status qa_failed --source-type <type>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status awaiting_user --source-type <type> [--qa-report <qa-report.json>]
```

QA is for the **active section only**. Do not touch layout here; if anything fails, stay on this section and send fixes through **leo-build** (and **leo-style-fallback** only for verified gaps), then return to QA.

QA produces **two separate results**: **Technical QA** (section found, broken images, bad links, horizontal overflow, console/HTTP diagnostics, interaction checks) and **Design fidelity** (pixel diff against the fixed baseline image + attribute table: expected – actual – deviation for every compare viewport). Overall statuses: `PASS` (technical PASS + fidelity PASS + MATCH 100%), `PASS_WITHIN_TOLERANCE` / "ĐẠT TRONG DUNG SAI" (layout-only offsets within the 2 CSS px cap, never 100%), `PASS_WITH_EXCEPTIONS` (only user-approved differences, never 100%), `FAIL`, `NOT_VERIFIED` (CHƯA XÁC MINH — missing baseline, wrong viewport size, section/section image not found, compare viewport not run, layout measurements missing/incomplete, or technical-only run). Only `PASS` / `PASS_WITHIN_TOLERANCE` / `PASS_WITH_EXCEPTIONS` can move a section to `awaiting_user`. Full definitions: `references/qa-verification.md` (read only per the rule above).

## 1. Prepare the QA run

- Confirm `apply-result.json` (or latest apply output) exists for this section and state is `built`/`qa_failed`; if apply never succeeded, do not run QA as if it did.
- If SCSS was changed, ensure `assets build` succeeded. Use the real frontend/preview URL for the target profile — not the editor iframe/admin URL. Use `--profile <profileId>` or an explicit `--url`; never switch the active profile to preview.
- **Section selector:** use the blueprint section id (`--section-id <id>`; the QA script tries `[data-id="<id>"]` / `.elementor-element-<id>`) or a verified CSS selector from the blueprint (e.g. a unique class on the section). Do not select the whole page in a one-section QA unless the design section is the whole page. If the selector is not found, the result is NOT VERIFIED (`section_not_found`) — inspect the real page DOM and fix the QA selector; never assume the section built.
- **Baseline (required for a verified pass):** pass `--reference <run>/reference/reference.json --ref-section <index>` (index from `reference.json` / spec; Figma image baseline = `0`). A **demo** baseline is the immutable `reference capture` baseline; a **Figma** baseline is the imported exact-node export image (`reference import --image ... --source-type figma --frame WxH`) — with no exported image baseline, fidelity is NOT VERIFIED (never claim parity from the Figma tab alone). Do not recapture or replace the baseline to chase differences. Full baseline rules: `references/design-sources.md` + the matching source file.
- **Viewport roles:** read `blueprint.designSource.compareViewports` and `responsiveOnlyViewports` (or pass `--compare-viewports` / `--responsive-viewports`). Sizes must equal the baseline sizes exactly — images are **never resized**; a same-named viewport with a different width/height (`viewport_size_mismatch`) or an untested compare viewport (`baseline_viewport_not_tested`) is NOT VERIFIED. Demo: every captured baseline viewport is a compare target. Figma desktop-only: `compareViewports: ["desktop"]` (desktop width = exact frame width), `responsiveOnlyViewports: ["tablet","mobile"]` — checked technically for usability/overflow/order, not failed for lacking sample images.
- **Technical-only mode (old runs / no baseline):** omitting `--reference` (or passing `--technical-only`) still runs the independent technical checks, but fidelity is NOT VERIFIED and the report can never be `PASS`/`awaiting_user`.
- **Interactions:** when the design includes interactive widgets, write a checks JSON (blueprint expectations) and pass `--checks`. Read `references/qa-verification.md` (Interactions) before writing the checks file. Supported actions: `click`, `hover`, `wait`, `press`, `expectVisible`, `expectHidden`, `expectText`, `expectAttribute`, `expectCount`, `eval`; examples (menu, carousel, tabs/accordion, search/cart/login) are in that section. Keep selectors tied to the real rendered DOM, include only checks mapping to designed interactions, and list what you could not test.

## 2. Run QA

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" qa run --run <run-id> \
  --section-id <section-id> \
  --viewports desktop=1440x900,tablet=768x1024,mobile=390x844 \
  --reference "<baseline>/reference.json" --ref-section <index> \
  --checks "<run-dir>/qa-checks.json"
```

Use `--out <dir>` or `--profile <id>`/`--url` as needed. The script opens a real browser, takes full/section screenshots, probes text styles/images/links/overflow/console/HTTP errors, runs interaction checks, compares to the reference when given (attribute table + pixel diff), and writes `qa/qa-report.json`, `qa/qa-report.html`, `screenshots/`, and `compare/<viewport>-{reference,live,diff}.png`.

**Exit codes:** `0` = PASS, PASS_WITHIN_TOLERANCE or PASS_WITH_EXCEPTIONS · `2` = FAIL (technical or fidelity issues) · `3` = NOT_VERIFIED (CHƯA XÁC MINH) · `1` = tool error (fix the invocation; don't hide it). On exit `0`, continue with the review below; on exit `2`, `3` or `1`, read `references/qa-verification.md` before deciding (report fields, blockers, pixel/layout fields, tolerance/noise rules, checks and exceptions format are documented there).

## 3. Review beyond the exit code

- **View the images** with the Read tool at every viewport: `compare/<vp>-reference.png`, `compare/<vp>-live.png`, `compare/<vp>-diff.png` (red = differing pixel, orange = non-overlapping/size-mismatch area), plus full/section screenshots; compare visually with the Figma node (same width) or baseline screenshot — pixel diff does not judge visual hierarchy or intent.
- Use the `qa run` / `qa report` output as the summary (status, technical/fidelity, pixels/layout per viewport, blockers/issues/warnings) — do **not** `Read` the whole `qa-report.json` (5–95 KB). Extract only the fields you need, e.g.:
  ```bash
  node -e 'const q=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); const p=(x)=>x&&({abs:x.absoluteDiffPixels,tol:x.toleranceExceededPixels,match:x.matchPercent,sizeOk:x.sizeMatch,identical:x.identical,layoutOnly:x.layoutOnly}); const l=(x)=>x&&({verified:x.verified,tolerancePx:x.tolerancePx,maxDeltaPx:x.maxDeltaPx,onlyLayout:x.onlyLayout,missing:x.missingMeasurements?.length,reason:x.reason}); console.log(JSON.stringify({summary:q.summary,verified:q.verified,mode:q.mode,match100:q.match100,withinTolerance:q.withinTolerance,blockers:q.fidelity?.blockers,acceptedExceptions:q.fidelity?.acceptedExceptions,viewports:(q.fidelity?.viewports||[]).map(v=>({name:v.name,role:v.role,status:v.status,pixel:p(v.pixel),layout:l(v.layout),accepted:(v.acceptedIssues||[]).length,blockers:v.blockers,issues:v.issues})),failedRows:(q.fidelity?.attributeTable||[]).filter(r=>r.pass!==true&&!r.accepted).slice(0,25)},null,1))' "<qa-report.json>"
  ```
  Query additional fields only when needed (e.g. `q.warnings`, accepted attribute rows) instead of dumping the file. Then check:
  - **MATCH 100% rule:** only when `summary.status: PASS` and `match100: true` — every compare viewport compared to a same-size baseline with 0 absolute differing pixels (exact RGBA, threshold 0, including non-overlapping area) and technical QA PASS. `--pixel-threshold` is diagnostic only; images are never resized. Never claim 100% otherwise.
  - **Layout tolerance rule (ĐẠT TRONG DUNG SAI):** only the **2 CSS px cap** for position/size/spacing, complete measured deltas, every differing pixel explained by its own element's shift, no color/font/image/content/size change, technical PASS → `PASS_WITHIN_TOLERANCE`, `match100: false`, never 100%. Any larger/confirmed change is FAIL; missing measurements stay NOT_VERIFIED.
  - **Font/rendering differences:** report them explicitly (cause, viewport, element, measured deviation); never hide them behind exceptions without the user's explicit approval; approved → `PASS_WITH_EXCEPTIONS`, never 100%.
  - Accepted exceptions (`fidelity.acceptedExceptions`) and known warning noise: Slick `.slick-track` overflow, Header/Demo `javascript:void(0)` links (incl. `leofeature` product-card icons), `mona sans` vs `mona-sans`, demo popup `reference_text_missing`.
  - Extra computed-style/breakpoint spot checks: configured `padding`/`_padding`/`margin`/`_margin`/`_border_width` compute to their px values; sibling header actions share the vertical center (±1px) and centered logos match the section center (±1px); extra breakpoints `1400/1280/1024/992/991/767/375/320`; all-slide carousel checks at `320px`.
  - **Reference for details:** report fields, blocker codes, the attribute table, threshold/exception details and the exceptions file format are in `references/qa-verification.md` (read only on exit code ≠ 0 or when writing checks/exceptions).
- Check explicitly: broken images/alt, real links (no `#`/placeholder/temp/Figma/demo hotlinks; public Shopify URLs reachable; shop data images real), horizontal overflow/clipping, wrapping/order, default language (`<html lang>`/content), interactions, console errors.
- For **Figma** sources, document both the pixel/attribute comparison on the compared desktop frame and the manual visual comparison (matches, deviations with measured values); do not claim automated parity beyond the compared viewport.
- Outcomes:
  - **FAIL** (technical or fidelity issues): `state set --run <run-id> --slug <slug> --hook <hook> --status qa_failed --source-type <type>`; fix only this section via leo-build (re-open source, update blueprint if needed, validate/apply), update checks, rerun QA. Do not move to another section.
  - **NOT_VERIFIED** (missing baseline, wrong viewport size, section/section image not found, compare viewport not run, technical-only): `state set ... --status qa_failed --source-type <type>`; resolve the blocker and rerun QA. Never mark `awaiting_user` from a NOT_VERIFIED or technical-only run.
  - **PASS / PASS_WITHIN_TOLERANCE / PASS_WITH_EXCEPTIONS** (verified): report the exact status truthfully (`PASS_WITHIN_TOLERANCE` as "ĐẠT TRONG DUNG SAI", never MATCH 100%; unapproved visible differences must be fixed or listed as remaining deviations) and proceed to stop for review.

## 4. Stop for review

1. Update state: `state set --run <run-id> --slug <slug> --hook <hook> --status awaiting_user --source-type <type>`. The state command reads the latest `qa-report.json` in the run (or `--qa-report <path>`) and **rejects** non-verified reports (NOT_VERIFIED / technical-only / FAIL) — fix and rerun QA instead of bypassing.
2. Write the handoff to `<run-dir>/handoff.md` and send it using `references/templates/handoff-report.md`, in Vietnamese, concise: section/hook/profile/content/run; built structure; files + runtime write evidence; **QA status (technical / fidelity / MATCH 100%, ĐẠT TRONG DUNG SAI or ngoại lệ)**, report paths (`qa-report.html/json`), diff image paths (`compare/*`), differing-pixel count + layout tolerance result + attribute table summary, remaining differences and causes (font/render differences), accepted exceptions (reason/approval), responsive decisions (compare targets vs responsive-only viewports), interactions tested/unverified; explicit "dừng chờ duyệt". Do not start the next section. The next session continues from `state show` + `<run-dir>/handoff.md`; only after the user explicitly approves should **leo-convert** run `state approve` and accept the next design source.
