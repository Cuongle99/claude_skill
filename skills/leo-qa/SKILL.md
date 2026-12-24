---
name: leo-qa
description: Verify the active PrestaShop Leo Elements section on the real frontend across desktop/tablet/mobile with separate technical QA (overflow/images/links/interactions) and design-fidelity comparison against a fixed baseline (demo capture or Figma exact-node export image, pixel diff + attribute table). Missing baseline, wrong viewport size or missing section is NOT VERIFIED — never a pass. Use after building/fixing one section, before reporting or stopping for user review. Fails and loops back to the same section; never starts the next section.
argument-hint: "<run-id> [--selector <css> | --section-id <id>] [--reference <reference.json> --ref-section <n>] [--exceptions <file>]"
---

# Section QA and handoff gate

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` (if not already read in this session), `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md`, `${CLAUDE_PLUGIN_ROOT}/references/design-sources.md` and `${CLAUDE_PLUGIN_ROOT}/references/templates/handoff-report.md`.

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --selector .<class> --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" qa run --run <run-id> --section-id <section-id> --viewports desktop=1440x900,tablet=768x1024,mobile=390x844 --reference "<baseline>/reference.json" --ref-section <index> --checks "<run-dir>/qa-checks.json" [--exceptions "<run-dir>/qa-exceptions.json"] [--out <dir>] [--profile <id> | --url <url>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" qa report --report "<run-dir>/qa/qa-report.json" [--html "<out.html>"]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status qa_failed --source-type <type>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status awaiting_user --source-type <type> [--qa-report <qa-report.json>]
```

QA is for the **active section only**. Do not touch layout here; if anything fails, stay on this section and send fixes through **leo-build** (and **leo-style-fallback** only for verified gaps), then return to QA.

QA produces **two separate results**:
- **Technical QA** — section found, broken images, bad links, horizontal overflow, console/HTTP diagnostics, interaction checks.
- **Design fidelity** — pixel diff against the fixed baseline image + attribute table (expected – actual – deviation: typography, section height/background) for every compare viewport.

Overall statuses: `PASS` (technical PASS + fidelity PASS + MATCH 100%), `PASS_WITHIN_TOLERANCE` / "ĐẠT TRONG DUNG SAI" (technical PASS + every difference verified as layout-only position/size/spacing offset within the **2 CSS px cap**, never 100%), `PASS_WITH_EXCEPTIONS` (technical PASS + only user-approved differences; never 100%), `FAIL` (technical or fidelity failure), `NOT_VERIFIED` (CHƯA XÁC MINH — baseline missing, wrong viewport size, section/section image not found, compare viewport not run, layout measurements missing/incomplete, or technical-only run without baseline). Only `PASS` / `PASS_WITHIN_TOLERANCE` / `PASS_WITH_EXCEPTIONS` can move a section to `awaiting_user`.

## 1. Prepare the QA run

- Confirm `apply-result.json` (or latest apply output) exists for this section and state is `built`/`qa_failed`; if apply never succeeded, do not run QA as if it did.
- If SCSS was changed, ensure `assets build` succeeded. Use the real frontend/preview URL for the target profile — not the editor iframe/admin URL. Use `--profile <profileId>` or an explicit `--url`; never switch the active profile to preview.
- **Section selector:** use the blueprint section id (`--section-id <id>`; the QA script tries `[data-id="<id>"]` / `.elementor-element-<id>`) or a verified CSS selector from the blueprint (e.g. a unique class on the section). Do not select the whole page in a one-section QA unless the design section is the whole page. If the selector is not found, the result is NOT VERIFIED (`section_not_found`) — inspect the real page DOM and fix the QA selector; never assume the section built.
- **Baseline (required for a verified pass):**
  - **Demo:** the immutable baseline from `reference capture` (`<run>/reference/reference.json` + `screenshots/<vp>-section-<index>.png`), captured at the compare viewports in the governing state. Do not recapture or replace it to chase differences.
  - **Figma:** the baseline imported from the **exact node export image** (`reference import --image ... --source-type figma --frame WxH`; `<run>/reference/reference.json`, section index `0`, stored frame size + neighbor-spacing notes). If there is no exported image baseline, fidelity is NOT VERIFIED — do not claim parity from the Figma tab alone.
  - Use `--reference <run>/reference/reference.json --ref-section <index>` (index from `reference.json` / spec; Figma image baseline = `0`). If the spec recorded a different baseline path (e.g. `--fresh`), use that file.
- **Viewport roles:** read `blueprint.designSource.compareViewports` and `responsiveOnlyViewports` (or pass `--compare-viewports` / `--responsive-viewports`). Viewport sizes must equal the baseline sizes exactly — images are **never resized** to force a match; a same-named viewport with a different width/height is NOT VERIFIED (`viewport_size_mismatch`).
  - Demo: every captured baseline viewport is a compare target; use the same sizes.
  - Figma desktop-only: `compareViewports: ["desktop"]` (desktop width = exact Figma frame width, e.g. `desktop=1440x900`); `responsiveOnlyViewports: ["tablet","mobile"]` (e.g. `tablet=768x1024,mobile=390x844`). Tablet/mobile are checked technically for usability/overflow/order — they are **not** failed for lacking sample images.
  - Any compare viewport in the baseline that is not included in the run leaves fidelity NOT VERIFIED (`baseline_viewport_not_tested`).
- **Technical-only mode (old runs / no baseline):** omitting `--reference` (or passing `--technical-only`) still runs the independent technical checks, but fidelity is NOT VERIFIED and the report can never be `PASS`/`awaiting_user`.
- **Interactions:** when the design includes interactive widgets, write a checks JSON (blueprint expectations) and pass `--checks`. Supported actions: `click`, `hover`, `wait`, `press`, `expectVisible`, `expectHidden`, `expectText`, `expectAttribute`, `expectCount`, `eval`. Examples:
  - menu: click/hover the toggle/item → `expectVisible` the dropdown; click a link target check.
  - carousel: click next arrow → expect active slide/text change.
  - tabs/accordion: click a tab/title → expect its panel visible.
  - search/cart/login: click trigger → expect panel/input visible; test real request behavior separately if in scope.
  Keep selectors robust and tied to real rendered DOM. Include only checks that map to designed interactions; list what you could not test. Interactive states are verified by these checks, not by the static pixel baseline (unless a separate baseline state image exists).

## 2. Run QA

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" qa run --run <run-id> \
  --section-id <section-id> \
  --viewports desktop=1440x900,tablet=768x1024,mobile=390x844 \
  --reference "<baseline>/reference.json" --ref-section <index> \
  --checks "<run-dir>/qa-checks.json"
```

Use `--out <dir>` or `--profile <id>`/`--url` as needed. The script opens a real browser, takes full/section screenshots, probes text styles/images/links/overflow/console/HTTP errors, runs interaction checks, compares to the reference when given (attribute table + pixel diff), and writes `qa/qa-report.json`, `qa/qa-report.html`, `screenshots/`, and `compare/<viewport>-{reference,live,diff}.png`.

**Exit codes:** `0` = PASS, PASS_WITHIN_TOLERANCE or PASS_WITH_EXCEPTIONS · `2` = FAIL (technical or fidelity issues) · `3` = NOT_VERIFIED (CHƯA XÁC MINH) · `1` = tool error (fix the invocation; don't hide it).

Report fields to read:
- `summary.status`, `summary.technical`, `summary.fidelity`, `summary.match100`, `summary.withinTolerance`, `verified`, `mode`.
- `technical.issues` vs `fidelity.issues` vs `fidelity.blockers` (verification blockers: `baseline_missing`, `no_baseline_supplied`, `viewport_size_mismatch`, `viewport_missing_in_baseline`, `baseline_viewport_not_tested`, `section_not_found`, `reference_section_unmatched`, `baseline_image_missing`, `baseline_image_unreadable`, `baseline_image_width_mismatch`, `layout_measurement_missing`).
- `fidelity.viewports[].pixel`: `expectedSize`, `actualSize`, `sizeMatch`, `resized: false`, `absoluteDiffPixels` (exact RGBA at threshold 0, includes `nonOverlapPixels`), `toleranceExceededPixels` (diagnostic count above `threshold`), legacy `diffPixels` (= absolute count), `matchPercent` (never 100 when any absolute pixel differs), `identical`, `layoutOnly`, `layoutAnalysis`, `artifacts`.
- `fidelity.viewports[].layout` / `fidelity.layoutTolerance`: `verified`, `tolerancePx` (max 2 CSS px), `maxDeltaPx`, `onlyLayout`, `pixelLayoutOnly`, `missingMeasurements`, `reason`.
- `fidelity.attributeTable`: rows `viewport | element | property | expected | actual | deviation | pass | withinTolerance | layout` (+ `accepted`).
- `fidelity.acceptedExceptions`.

**User-approved exceptions:** if the user explicitly approves remaining visible differences (e.g. font/rendering differences), write an exceptions file (only after that approval):
```json
{ "exceptions": [ { "viewport": "desktop", "code": "pixel_diff", "reason": "Font rendering difference approved by the user", "approvedBy": "user" } ] }
```
and pass `--exceptions "<run-dir>/qa-exceptions.json"`. Allowed fidelity codes: `pixel_diff`, `reference_style_mismatch`, `reference_geometry_mismatch`, `reference_background_mismatch`. Exceptions turn fidelity issues into `PASS_WITH_EXCEPTIONS` (exit 0, `match100: false`) — never claim 100%.

## 3. Review beyond the exit code

- **View the images** with the Read tool at every viewport: `compare/<vp>-reference.png`, `compare/<vp>-live.png`, `compare/<vp>-diff.png` (red = differing pixel, orange = area present in only one image / size mismatch), plus full/section screenshots. Compare visually with the Figma node (same width) or baseline screenshot — pixel diff does not judge visual hierarchy or intent.
- Read `qa-report.json`: technical issues, fidelity issues, blockers, pixel counts, attribute table (expected – actual – deviation), accepted exceptions, diagnostics (console/HTTP failures), interaction results. Treat warnings sensibly:
  - **Slick carousel checks & false positives:** `horizontal_overflow_element: <div class="slick-track">` is expected when `.slick-list` has `overflow: hidden` and the page itself has no horizontal scrollbar. Always **reload cleanly at each viewport** when measuring Slick carousels (dynamic resizes like `768 -> 390` leave stale slide widths and cause false arrow-overlap screenshots). Dynamic/animated content must be in its finalized state when compared.
  - **Known Header / Demo QA noise:** `bad_link: javascript:void(0);` on currency/language triggers, `bad_link` (`javascript:void(0)` / `#`) on `leofeature` product-card wishlist/compare/quickview icons (`3` per visible/loaded card per viewport when `infinite: "no"`), hidden demo nodes (`SHOP OUR PRODUCTS`, `Compare 0`), font-family string normalization (`mona sans` vs `mona-sans`), and `reference_text_missing` from demo popup/cookie/toast overlays.
  - **Live Edit styles missing entirely:** check `leoelements_meta` (`WHERE id = <contentId> AND name = '_elementor_css_id_lang_<id_lang>'`) for a stale empty CSS row, and verify every side of `dimensions` controls (`padding`, `_padding`, `margin`, `_margin`, `_border_width`) is `"0"` rather than `""`.
  - Identify unrelated third-party console/HTTP warnings explicitly rather than hiding them.
- **MATCH 100% rule:** only record MATCH 100% when every required compare viewport was compared against a same-size baseline image with **0 absolute differing pixels** in the finalized section region/state (exact RGBA comparison, threshold 0, including non-overlapping area) AND technical QA passes (`summary.status: PASS`, `match100: true`). `--pixel-threshold` is diagnostic only: `toleranceExceededPixels` may be 0 while `absoluteDiffPixels` > 0 — that is still not a match and cannot PASS. Images are never resized to force a match; a pixel/size difference is reported with its absolute count, tolerance count and sizes.
- **Layout tolerance rule (ĐẠT TRONG DUNG SAI):** the only layout tolerance is the **2 CSS px cap** for position, size and spacing (the old 4px / 3% threshold is gone; config values above 2 are capped). `PASS_WITHIN_TOLERANCE` (`summary.status: PASS_WITHIN_TOLERANCE`, label `ĐẠT TRONG DUNG SAI`, `withinTolerance: true`, `match100: false`) requires: technical QA PASS; complete measured deltas (section size + matched element relative position/size/spacing) all <=2px; elements matched by stable unique identifier (ambiguous/missing match blocks); **every** differing image region explained by the measured per-axis shift of its own element in the same coordinate system; whole element box verified after that shift and pixels outside matched elements unchanged; no resizing (no color, font, image or content change; `--pixel-threshold` is never used); no non-layout fidelity issue. A >2px delta, shift direction mismatch or confirmed color/font/image/content/shape change fails; missing baseline geometry/measurements, ambiguous match, unexplained residue, size/stretch change, overlap or image-edge cases stay NOT_VERIFIED (`layout_measurement_missing`, `element_match_ambiguous`, `size_change_unverified`, `element_overlap_unverified`, `edge_unverified`, `layout_unmeasured_difference`).
- **Font / rendering differences:** record them explicitly (cause, viewport, element, measured deviation from the attribute table / pixel diff). Do not hide them behind `PASS_WITH_EXCEPTIONS` without the user's explicit approval; once approved, report "đạt có ngoại lệ" (`PASS_WITH_EXCEPTIONS`, `match100: false`), never 100%. If not approved or not documented, keep FAIL/visible deviation in the handoff.
- **Extra computed-style & breakpoint spot checks (beyond exit code):**
  1. Configured `padding`/`_padding`/`margin`/`_margin`/`_border_width` values compute to their target px values (catches silent `""` drops).
  2. Sibling horizontal header actions share the same vertical center (`±1px`); centered logos match section center (`±1px`) on desktop and mobile; `currency`/`language` `opacity` matches the demo and the leftmost action does not touch the hamburger toggle.
  3. Check extra breakpoints beyond the compared sizes: **`1400`, `1280`, `1024`, `992`, `991`, `767`, `375`, `320`** (catches label-hide transitions, Bootstrap `991` vs Elementor `1024` gaps, and narrow-mobile collisions). These extra sizes are responsive-only spot checks (not compared to baseline images unless captured).
  4. On carousels at `320px`, click through **every slide** to verify vertical centering, zero adjacent-slide peeking behind arrows, computed arrow `left`/`right`, and clear text-to-chevron glyph gap.
- Check explicitly: broken images/alt, real links (no `#`/placeholder/temp/Figma/demo hotlinks; public Shopify URLs reachable; shop data images real), horizontal overflow/clipping, wrapping/order, default language (`<html lang>`/content), interactions, console errors.
- For **Figma** sources, document both the pixel/attribute comparison on the compared desktop frame and the manual visual comparison (sections/elements that match, deviations with measured values); do not claim automated parity beyond the compared viewport.
- Outcomes:
  - **FAIL** (technical or fidelity issues): `state set --run <run-id> --slug <slug> --hook <hook> --status qa_failed --source-type <type>`; fix only this section via leo-build (re-open source, update blueprint if needed, validate/apply), update checks, rerun QA. Do not move to another section.
  - **NOT_VERIFIED** (missing baseline, wrong viewport size, section/section image not found, compare viewport not run, technical-only): `state set ... --status qa_failed --source-type <type>`; resolve the blocker (obtain/import the baseline with matching sizes, fix the selector/viewport plan, include all compare viewports) and rerun QA. Never mark `awaiting_user` from a NOT_VERIFIED or technical-only run.
  - **PASS / PASS_WITHIN_TOLERANCE / PASS_WITH_EXCEPTIONS** (verified): proceed to stop for review. If automated checks pass but unapproved visible differences remain, do not hide them: fix them or list them as remaining deviations; only mark `awaiting_user` when the report is verified PASS/PASS_WITHIN_TOLERANCE/PASS_WITH_EXCEPTIONS. `PASS_WITHIN_TOLERANCE` must be reported as "ĐẠT TRONG DUNG SAI" (layout ≤2px), never as MATCH 100%.

## 4. Stop for review

1. Update state: `state set --run <run-id> --slug <slug> --hook <hook> --status awaiting_user --source-type <type>` (use `--allow-new` only on first set; normally the active section already exists). The state command reads the latest `qa-report.json` in the run (or `--qa-report <path>`) and **rejects** non-verified reports (NOT_VERIFIED / technical-only / FAIL) — fix and rerun QA instead of bypassing.
2. Send the handoff using the template, in Vietnamese, concise: section/hook/profile/content/run; built structure; files + runtime write evidence; **QA status (technical / fidelity / MATCH 100%, ĐẠT TRONG DUNG SAI or ngoại lệ)**, report paths (`qa-report.html/json`), diff image paths (`compare/*`), differing-pixel count + layout tolerance result + attribute table summary, remaining differences and causes (font/render differences), accepted exceptions (reason/approval), responsive decisions (which viewports were compare targets vs responsive-only), interactions tested/unverified; explicit "dừng chờ duyệt". Do not start the next section. Only after the user explicitly approves should **leo-convert** run `state approve` and accept the next design source.
