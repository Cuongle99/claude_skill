# QA verification conventions

Detailed statuses, baseline/viewport roles, interaction checks, report fields, tolerance/noise rules and outcomes for **leo-qa**. The QA flow, commands and stop gate live in `skills/leo-qa/SKILL.md`.

Read this file only when `qa run` exits with a non-zero code (FAIL / NOT_VERIFIED / tool error) or when you need to write a checks file (`--checks`) or an exceptions file (`--exceptions`). On a clean exit (0), `skills/leo-qa/SKILL.md` already carries the rules needed to review and hand off.

## Statuses (two separate results)

- **Technical QA** — section found, broken images, bad links, horizontal overflow, console/HTTP diagnostics, interaction checks.
- **Design fidelity** — pixel diff against the fixed baseline image + attribute table (expected – actual – deviation: typography, section height/background) for every compare viewport.

Overall statuses:

- `PASS` — technical PASS + fidelity PASS + MATCH 100%.
- `PASS_WITHIN_TOLERANCE` / "ĐẠT TRONG DUNG SAI" — technical PASS + every difference verified as layout-only position/size/spacing offset within the **2 CSS px cap**, never 100%.
- `PASS_WITH_EXCEPTIONS` — technical PASS + only user-approved differences; never 100%.
- `FAIL` — technical or fidelity failure.
- `NOT_VERIFIED` (CHƯA XÁC MINH) — baseline missing, wrong viewport size, section/section image not found, compare viewport not run, layout measurements missing/incomplete, or technical-only run without baseline.

Only `PASS` / `PASS_WITHIN_TOLERANCE` / `PASS_WITH_EXCEPTIONS` can move a section to `awaiting_user`.

## Baseline and viewports

### Baseline (required for a verified pass)

- **Demo:** the immutable baseline from `reference capture` (`<run>/reference/reference.json` + `screenshots/<vp>-section-<index>.png`), captured at the compare viewports in the governing state. Do not recapture or replace it to chase differences.
- **Figma:** the baseline imported from the **exact node export image** (`reference import --image ... --source-type figma --frame WxH`; `<run>/reference/reference.json`, section index `0`, stored frame size + neighbor-spacing notes). If there is no exported image baseline, fidelity is NOT VERIFIED — do not claim parity from the Figma tab alone.
- Use `--reference <run>/reference/reference.json --ref-section <index>` (index from `reference.json` / spec; Figma image baseline = `0`). If the spec recorded a different baseline path (e.g. `--fresh`), use that file.

### Viewport roles

- **Demo:** every captured baseline viewport is a compare target; use the same sizes.
- **Figma desktop-only:** `compareViewports: ["desktop"]` (desktop width = exact Figma frame width, e.g. `desktop=1440x900`); `responsiveOnlyViewports: ["tablet","mobile"]` (e.g. `tablet=768x1024,mobile=390x844`). Tablet/mobile are checked technically for usability/overflow/order — they are **not** failed for lacking sample images.
- Viewport sizes must equal the baseline sizes exactly — images are **never resized** to force a match; a same-named viewport with a different width/height is NOT VERIFIED (`viewport_size_mismatch`).
- Any compare viewport in the baseline that is not included in the run leaves fidelity NOT VERIFIED (`baseline_viewport_not_tested`).

### Technical-only mode

Omitting `--reference` (or passing `--technical-only`) still runs the independent technical checks, but fidelity is NOT VERIFIED and the report can never be `PASS`/`awaiting_user`.

### Interactions

When the design includes interactive widgets, write a checks JSON (blueprint expectations) and pass `--checks`. Supported actions: `click`, `hover`, `wait`, `press`, `expectVisible`, `expectHidden`, `expectText`, `expectAttribute`, `expectCount`, `eval`. Examples:

- menu: click/hover the toggle/item → `expectVisible` the dropdown; click a link target check.
- carousel: click next arrow → expect active slide/text change.
- tabs/accordion: click a tab/title → expect its panel visible.
- search/cart/login: click trigger → expect panel/input visible; test real request behavior separately if in scope.

Keep selectors robust and tied to real rendered DOM. Include only checks that map to designed interactions; list what you could not test. Interactive states are verified by these checks, not by the static pixel baseline (unless a separate baseline state image exists).

## Report fields and exit codes

**Exit codes:** `0` = PASS, PASS_WITHIN_TOLERANCE or PASS_WITH_EXCEPTIONS · `2` = FAIL (technical or fidelity issues) · `3` = NOT_VERIFIED (CHƯA XÁC MINH) · `1` = tool error (fix the invocation; don't hide it).

Report fields to read:

- `summary.status`, `summary.technical`, `summary.fidelity`, `summary.match100`, `summary.withinTolerance`, `verified`, `mode`.
- `technical.issues` vs `fidelity.issues` vs `fidelity.blockers` (verification blockers: `baseline_missing`, `no_baseline_supplied`, `viewport_size_mismatch`, `viewport_missing_in_baseline`, `baseline_viewport_not_tested`, `section_not_found`, `reference_section_unmatched`, `baseline_image_missing`, `baseline_image_unreadable`, `baseline_image_width_mismatch`, `layout_measurement_missing`).
- `fidelity.viewports[].pixel`: `expectedSize`, `actualSize`, `sizeMatch`, `resized: false`, `absoluteDiffPixels` (exact RGBA at threshold 0, includes `nonOverlapPixels`), `toleranceExceededPixels` (diagnostic count above `threshold`), legacy `diffPixels` (= absolute count), `matchPercent` (never 100 when any absolute pixel differs), `identical`, `layoutOnly`, `layoutAnalysis`, `artifacts`.
- `fidelity.viewports[].layout` / `fidelity.layoutTolerance`: `verified`, `tolerancePx` (max 2 CSS px), `maxDeltaPx`, `onlyLayout`, `pixelLayoutOnly`, `missingMeasurements`, `reason`.
- `fidelity.attributeTable`: rows `viewport | element | property | expected | actual | deviation | pass | withinTolerance | layout` (+ `accepted`).
- `fidelity.acceptedExceptions`: each accepted exception with `viewport`, `code`, `property`/`text`, `exception.region`, `exception.maxDiffPixels`, `exception.diffPixels`, `exception.outsideDiffPixels`, `exception.reason`, `exception.approvedBy`, `exception.userMessage`. Top-level `exceptions` lists the normalized configured exception file. The HTML report prints the configured and accepted exception tables (region, pixel counts, `userMessage`).

**User-approved exceptions:** an exception file is allowed **only after the user explicitly approves** the remaining differences in the chat. The agent must first list every remaining difference (viewport, code, property/text, element, region and absolute differing pixel count) and **wait for the user's reply**; only then write `<run-dir>/qa-exceptions.json` and pass `--exceptions "<run-dir>/qa-exceptions.json"`. Never create the file pre-emptively or reuse an older approval. Format:

```json
{
  "exceptions": [
    {
      "viewport": "desktop",
      "code": "pixel_diff",
      "reason": "Font rendering difference approved by the user",
      "approvedBy": "user",
      "userMessage": "<verbatim quote of the user's approval message>",
      "region": { "x": 120, "y": 340, "width": 240, "height": 48 },
      "maxDiffPixels": 160
    },
    {
      "viewport": "desktop",
      "code": "reference_style_mismatch",
      "property": "color",
      "text": "Announcement text",
      "reason": "Approved color nuance on this text",
      "approvedBy": "user",
      "userMessage": "<verbatim quote>"
    }
  ]
}
```

Rules (a malformed file stops QA with a clear error; entries are never silently ignored):

- `code` and `viewport` are required, must name a concrete value, and must **never** be `"*"` or empty.
- Required on every entry: `reason`, `approvedBy: "user"` (exactly), and `userMessage` = the user's approval message quoted verbatim from the chat.
- Allowed `code`s: `pixel_diff`, `reference_style_mismatch`, `reference_geometry_mismatch`, `reference_background_mismatch`.
- `pixel_diff` requires `region: { x, y, width, height }` (in section image pixels, inside the image) and `maxDiffPixels` (non-negative integer). Only differing pixels **inside** the region are ignored. Any differing pixel **outside** every approved region, any region with more than `maxDiffPixels` differing pixels, or total approved region area above **50% of the section image area** is a **FAIL** (the exception is rejected). A missing/unevidenced region analysis is a FAIL.
- **Image size mismatch (or resizing) is never accepted by an exception** — `pixel_diff` stays FAIL.
- `reference_*` codes require `property`; `reference_style_mismatch` also requires `text` matching the issue text. A wrong/missing property or text does not match and the issue stays FAIL.
- Exceptions turn only the matching fidelity issues into `PASS_WITH_EXCEPTIONS` (exit 0, `match100: false`) — never 100%. The report JSON/HTML and the CLI print each accepted exception with viewport, code, property/text, region, differing pixel count vs `maxDiffPixels`, reason, `approvedBy` and `userMessage`; the handoff must repeat them.

## Review beyond the exit code

- **View the images** with the Read tool at every viewport: `compare/<vp>-reference.png`, `compare/<vp>-live.png`, `compare/<vp>-diff.png` (red = differing pixel, orange = area present in only one image / size mismatch), plus full/section screenshots. Compare visually with the Figma node (same width) or baseline screenshot — pixel diff does not judge visual hierarchy or intent.
- Query `qa-report.json` for the fields you need (technical issues, fidelity issues, blockers, pixel counts, attribute table, accepted exceptions, diagnostics, interaction results) — never dump the whole file (5–95 KB). Treat warnings sensibly:
  - **Slick carousel checks & false positives:** `horizontal_overflow_element: <div class="slick-track">` is expected when `.slick-list` has `overflow: hidden` and the page itself has no horizontal scrollbar. Always **reload cleanly at each viewport** when measuring Slick carousels (dynamic resizes like `768 -> 390` leave stale slide widths and cause false arrow-overlap screenshots). Dynamic/animated content must be in its finalized state when compared.
  - **Known Header / Demo QA noise:** `bad_link: javascript:void(0);` on currency/language triggers, `bad_link` (`javascript:void(0)` / `#`) on `leofeature` product-card wishlist/compare/quickview icons (`3` per visible/loaded card per viewport when `infinite: "no"`), hidden demo nodes (`SHOP OUR PRODUCTS`, `Compare 0`), font-family string normalization (`mona sans` vs `mona-sans`), and `reference_text_missing` from demo popup/cookie/toast overlays.
  - **Live Edit styles missing entirely:** check `leoelements_meta` (`WHERE id = <contentId> AND name = '_elementor_css_id_lang_<id_lang>'`) for a stale empty CSS row, and verify every side of `dimensions` controls (`padding`, `_padding`, `margin`, `_margin`, `_border_width`) is `"0"` rather than `""`.
  - Identify unrelated third-party console/HTTP warnings explicitly rather than hiding them.
- **Extra computed-style & breakpoint spot checks (beyond exit code):**
  1. Configured `padding`/`_padding`/`margin`/`_margin`/`_border_width` values compute to their target px values (catches silent `""` drops).
  2. Sibling horizontal header actions share the same vertical center (`±1px`); centered logos match section center (`±1px`) on desktop and mobile; `currency`/`language` `opacity` matches the demo and the leftmost action does not touch the hamburger toggle.
  3. Check extra breakpoints beyond the compared sizes: **`1400`, `1280`, `1024`, `992`, `991`, `767`, `375`, `320`** (catches label-hide transitions, Bootstrap `991` vs Elementor `1024` gaps, and narrow-mobile collisions). These extra sizes are responsive-only spot checks (not compared to baseline images unless captured).
  4. On carousels at `320px`, click through **every slide** to verify vertical centering, zero adjacent-slide peeking behind arrows, computed arrow `left`/`right`, and clear text-to-chevron glyph gap.
- Check explicitly: broken images/alt, real links (no `#`/placeholder/temp/Figma/demo hotlinks; public Shopify URLs reachable; shop data images real), horizontal overflow/clipping, wrapping/order, default language (`<html lang>`/content), interactions, console errors.
- For **Figma** sources, document both the pixel/attribute comparison on the compared desktop frame and the manual visual comparison (sections/elements that match, deviations with measured values); do not claim automated parity beyond the compared viewport.

## Verification rules

### MATCH 100% rule

Only record MATCH 100% when every required compare viewport was compared against a same-size baseline image with **0 absolute differing pixels** in the finalized section region/state (exact RGBA comparison, threshold 0, including non-overlapping area) AND technical QA passes (`summary.status: PASS`, `match100: true`). `--pixel-threshold` is diagnostic only: `toleranceExceededPixels` may be 0 while `absoluteDiffPixels` > 0 — that is still not a match and cannot PASS. Images are never resized to force a match; a pixel/size difference is reported with its absolute count, tolerance count and sizes.

### Layout tolerance rule (ĐẠT TRONG DUNG SAI)

The only layout tolerance is the **2 CSS px cap** for position, size and spacing (the old 4px / 3% threshold is gone; config values above 2 are capped). `PASS_WITHIN_TOLERANCE` (`summary.status: PASS_WITHIN_TOLERANCE`, label `ĐẠT TRONG DUNG SAI`, `withinTolerance: true`, `match100: false`) requires:

- technical QA PASS;
- complete measured deltas (section size + matched element relative position/size/spacing) all <=2px;
- elements matched by stable unique identifier (ambiguous/missing match blocks);
- **every** differing image region explained by the measured per-axis shift of its own element in the same coordinate system;
- whole element box verified after that shift and pixels outside matched elements unchanged;
- no resizing (no color, font, image or content change; `--pixel-threshold` is never used);
- no non-layout fidelity issue.

A >2px delta, shift direction mismatch or confirmed color/font/image/content/shape change fails; missing baseline geometry/measurements, ambiguous match, unexplained residue, size/stretch change, overlap or image-edge cases stay NOT_VERIFIED (`layout_measurement_missing`, `element_match_ambiguous`, `size_change_unverified`, `element_overlap_unverified`, `edge_unverified`, `layout_unmeasured_difference`).

### Font / rendering differences

Record them explicitly (cause, viewport, element, measured deviation from the attribute table / pixel diff). Do not hide them behind `PASS_WITH_EXCEPTIONS` without the user's explicit approval; once approved, report "đạt có ngoại lệ" (`PASS_WITH_EXCEPTIONS`, `match100: false`), never 100%. If not approved or not documented, keep FAIL/visible deviation in the handoff.

## Outcomes

- **FAIL** (technical or fidelity issues): `state set --run <run-id> --slug <slug> --hook <hook> --status qa_failed --source-type <type>`; fix only this section via leo-build (re-open source, update blueprint if needed, validate/apply), update checks, rerun QA. Do not move to another section.
- **NOT_VERIFIED** (missing baseline, wrong viewport size, section/section image not found, compare viewport not run, technical-only): `state set ... --status qa_failed --source-type <type>`; resolve the blocker (obtain/import the baseline with matching sizes, fix the selector/viewport plan, include all compare viewports) and rerun QA. Never mark `awaiting_user` from a NOT_VERIFIED or technical-only run.
- **PASS / PASS_WITHIN_TOLERANCE / PASS_WITH_EXCEPTIONS** (verified): proceed to stop for review. If automated checks pass but unapproved visible differences remain, do not hide them: fix them or list them as remaining deviations; only mark `awaiting_user` when the report is verified PASS/PASS_WITHIN_TOLERANCE/PASS_WITH_EXCEPTIONS. `PASS_WITHIN_TOLERANCE` must be reported as "ĐẠT TRONG DUNG SAI" (layout ≤2px), never as MATCH 100%.
