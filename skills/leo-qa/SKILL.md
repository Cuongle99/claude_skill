---
name: leo-qa
description: Verify the active PrestaShop Leo Elements section on the real frontend across desktop/tablet/mobile, compare it with the demo baseline (or check against a Figma spec), test links/images/overflow/console/interactions and produce a QA report. Use after building/fixing one section, before reporting or stopping for user review. Fails and loops back to the same section; never starts the next section.
argument-hint: "<run-id> [--selector <css> | --section-id <id>] [--reference <reference.json> --ref-section <n>]"
---

# Section QA and handoff gate

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md`, `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md`, `${CLAUDE_PLUGIN_ROOT}/references/design-sources.md`, `${CLAUDE_PLUGIN_ROOT}/references/cli.md` and `${CLAUDE_PLUGIN_ROOT}/references/templates/handoff-report.md`.

QA is for the **active section only**. Do not touch layout here; if anything fails, stay on this section and send fixes through **leo-build** (and **leo-style-fallback** only for verified gaps), then return to QA.

## 1. Prepare the QA run

- Confirm `apply-result.json` (or latest apply output) exists for this section and state is `built`/`qa_failed`; if apply never succeeded, do not run QA as if it did.
- If SCSS was changed, ensure `assets build` succeeded. Use the real frontend/preview URL for the target profile — not the editor iframe/admin URL. Use `--profile <profileId>` or an explicit `--url`; never switch the active profile to preview.
- **Section selector:** use the blueprint section id (`--section-id <id>`; the QA script tries `[data-id="<id>"]` / `.elementor-element-<id>`) or a verified CSS selector from the blueprint (e.g. a unique class on the section). Do not select the whole page in a one-section QA unless the design section is the whole page. If the selector is not found, inspect the real page DOM (browser/HTML) and fix the QA selector — never assume the section built.
- **Viewports:**
  - Figma desktop reference: desktop width = exact Figma frame width (e.g. `desktop=1440x900`), plus tablet and mobile chosen in the blueprint (e.g. `tablet=768x1024,mobile=390x844`). Figma is desktop-only; tablet/mobile are tested for usability/overflow/order, not pixel equality.
  - Demo reference: if `--reference` is passed without `--viewports`, QA reuses the baseline viewport sizes. Use the same sizes as the baseline for comparisons.
  - `--reference <run>/reference/reference.json --ref-section <index>` compares live text styles, section height/background against the baseline section. Get the index from `reference.json`/`reference analyze`/spec. If the spec recorded a different baseline path (e.g. `--fresh`), use that file. For Figma there is no automated reference file; compare the screenshot manually with the Figma node at the same desktop width using the style table, and record it as manual visual comparison.
- **Interactions:** when the design includes interactive widgets, write a checks JSON (blueprint expectations) and pass `--checks`. Supported actions: `click`, `hover`, `wait`, `press`, `expectVisible`, `expectHidden`, `expectText`, `expectAttribute`, `expectCount`, `eval`. Examples:
  - menu: click/hover the toggle/item → `expectVisible` the dropdown; click a link target check.
  - carousel: click next arrow → expect active slide/text change.
  - tabs/accordion: click a tab/title → expect its panel visible.
  - search/cart/login: click trigger → expect panel/input visible; test real request behavior separately if in scope.
  Keep selectors robust and tied to real rendered DOM. Include only checks that map to designed interactions; list what you could not test.

## 2. Run QA

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" qa run --run <run-id> --section-id <section-id> --viewports desktop=1440x900,tablet=768x1024,mobile=390x844 --reference "<baseline>/reference.json" --ref-section <index> --checks "<run-dir>/qa-checks.json"
```

Use `--out <dir>` or `--profile <id>`/`--url` as needed. The script opens a real browser, takes full/section screenshots, probes text styles/images/links/overflow/console/HTTP errors, runs interaction checks, compares to the reference when given, and writes `qa/qa-report.json`, `qa/qa-report.html`, screenshots. Exit codes: 0 PASS, 2 FAIL (issues found), 1 tool error (fix the invocation; don't hide it).

## 3. Review beyond the exit code

- **View the screenshots** with the Read tool at every viewport (desktop/tablet/mobile) and compare visually with the Figma node (same width) or the baseline full/section screenshot. Automated comparisons do not cover every pixel (fonts, images, spacing to neighbours, visual hierarchy).
- Read `qa-report.json`: issues, warnings, diagnostics (console/HTTP failures), reference comparison details, interaction results. Note that off-canvas drawers/modals are filtered from overflow errors; treat warnings sensibly:
  - **Slick carousel checks & false positives:** `horizontal_overflow_element: <div class="slick-track">` is expected when `.slick-list` has `overflow: hidden` and the page itself has no horizontal scrollbar. Always **reload cleanly at each viewport** when measuring Slick carousels (dynamic resizes like `768 -> 390` leave stale slide widths and cause false arrow-overlap screenshots).
  - **Known Header / Demo QA noise:** `bad_link: javascript:void(0);` on currency/language triggers, `bad_link` (`javascript:void(0)` / `#`) on `leofeature` product-card wishlist/compare/quickview icons (`3` per visible/loaded card per viewport when `infinite: "no"`), hidden demo nodes (`SHOP OUR PRODUCTS`, `Compare 0`), font-family string normalization (`mona sans` vs `mona-sans`), and `reference_text_missing` from demo popup/cookie/toast overlays.
  - **Live Edit styles missing entirely:** check `leoelements_meta` (`WHERE id = <contentId> AND name = '_elementor_css_id_lang_<id_lang>'`) for a stale empty CSS row, and verify every side of `dimensions` controls (`padding`, `_padding`, `margin`, `_margin`, `_border_width`) is `"0"` rather than `""`.
  - Identify unrelated third-party console/HTTP warnings explicitly rather than hiding them.
- **Extra computed-style & breakpoint spot checks (beyond exit code):**
  1. Configured `padding`/`_padding`/`margin`/`_margin`/`_border_width` values compute to their target px values (catches silent `""` drops).
  2. Sibling horizontal header actions share the same vertical center (`±1px`); centered logos match section center (`±1px`) on desktop and mobile; `currency`/`language` `opacity` matches the demo and the leftmost action does not touch the hamburger toggle.
  3. Check extra breakpoints beyond `1920/768/390`: **`1400`, `1280`, `1024`, `992`, `991`, `767`, `375`, `320`** (catches label-hide transitions, Bootstrap `991` vs Elementor `1024` gaps, and narrow-mobile collisions).
  4. On carousels at `320px`, click through **every slide** to verify vertical centering, zero adjacent-slide peeking behind arrows, computed arrow `left`/`right`, and clear text-to-chevron glyph gap.
- Check explicitly: broken images/alt, real links (no `#`/placeholder/temp/Figma/demo hotlinks; public Shopify URLs reachable; shop data images real), horizontal overflow/clipping, wrapping/order, default language (`<html lang>`/content), interactions, console errors.
- For **Figma** sources, document the manual comparison result: sections/elements that match, deviations with measured values; do not claim automated reference parity.
- If QA FAIL (issues or visible mismatch): `state set --run <run-id> --slug <slug> --hook <hook> --status qa_failed --source-type <type>`; fix only this section via leo-build (re-open source, update blueprint if needed, validate/apply), update checks, rerun QA. Do not move to another section.
- If automated checks pass but visible differences remain that the user has not accepted, do not hide them: either fix them or list them as remaining deviations in the handoff. Only mark `awaiting_user` when the section is ready for review (PASS, or only documented/residual deviations explicitly stated).

## 4. Stop for review

1. Update state: `state set --run <run-id> --slug <slug> --hook <hook> --status awaiting_user --source-type <type>` (use `--allow-new` only on first set; normally the active section already exists).
2. Send the handoff using the template, in Vietnamese, concise: section/hook/profile/content/run; built structure; files + runtime write evidence; QA result/report paths; remaining desktop differences and causes; responsive decisions; interactions tested/unverified; explicit "dừng chờ duyệt". Do not start the next section. Only after the user explicitly approves should **leo-convert** run `state approve` and accept the next design source.
