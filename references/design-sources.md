# Design sources: Figma and demo site

The design source is either a Figma node, a demo site page/section, or an explicitly combined set. Record the source type, exact scope and precedence in `spec.md`; never mix sources silently.

## Figma

- The user sends a node link and keeps a Figma tab open. Open that exact node and its parent frame; inspect sibling/preceding/following nodes and Auto Layout to decide whether spacing belongs to parent gap/padding or node placement. Look for variants/prototype states (hover, slider, tabs, sticky, popup) rather than guessing.
- Capture desktop measurements and note confidence. Figma's frame dimensions/typography/padding are measurements, not computed CSS. Store the style table in `spec.md` (`references/templates/section-spec.md`).
- If only desktop is provided, desktop is the comparison target; tablet/mobile are designed in Live Edit controls and verified on the real frontend. State those decisions explicitly.
- `reference capture` does not automate Figma; no API token is stored or requested. If the node cannot be viewed, stop and ask instead of hallucinating measurements.

## Demo site

Use `reference capture` before planning/building a demo-sourced section:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference capture --url "<demo-url>" --slug "<slug>" --run "<run-id>"
```

- The command opens the page in a real browser, scrolls to trigger lazy content, waits for fonts/images, and saves an immutable baseline under `<run>/reference/`: `reference.json`, `REFERENCE-REPORT.md`, `screenshots/<viewport>-full.png` + per-section shots, `viewports/<viewport>-{dom,typography,images,links,controls,page}.json`, `assets.json`. `--viewports` overrides sizes; `--note` records context; `--headed` shows the browser; `--attach-port` can attach to an existing CDP browser session when a login is required.
- If the whole page is given, `reference.json` proposes ordered top-level sections and kinds. Use them to propose the section list and target hooks; the user confirms scope. Each turn still handles one section. Use `reference analyze --reference <file> --viewport <name> --section <index>` to inspect a section's typography, media, links, controls and DOM outline.
- Computed style and responsive behavior from the demo are valid measurements, but still map them to Leo controls — do not copy CSS. Capture tablet/mobile when the demo actually renders them; if only desktop is supplied or the responsive behavior is unclear, design responsive values yourself and record them.
- A baseline is immutable for its run. If the live demo changes or the user supplies a new URL, capture a new baseline (`--fresh` makes a sibling directory; a new run is usually cleaner) and state which one governs. Do not chase live changes during QA.
- Never read or store cookies, localStorage, tokens or login data. For a login-protected demo use the user's already-authenticated browser session via `--attach-port` (explicitly agreed) or ask for saved HTML/screenshots via `reference import --html`, then continue. Do not bypass authentication or robots.
- New hero/banner/decorative media found in the baseline is staged and uploaded to Shopify Files, never hotlinked. Product/brand/category/blog images must be mapped to real shop data URLs.

## Combined / conflicting sources

- If both Figma and a demo site (or several pages) are supplied, `spec.md` must state which source governs each aspect: layout/grid, colors/typography, copy, interactions, responsive behavior. Ask the user when they disagree; do not average or cherry-pick measurements.
- QA compares only to the governing reference for each viewport/state. For Figma use the same desktop width as the frame; for demo use the baseline viewport and, when available, `--ref-section <index>` (or an explicitly recorded section match).
- An imported reference image (`reference import --image`) has no DOM data; state that measurements are estimates and verify them against the live page.

## Reference file anatomy

- `source`: type, slug, url, host, title, capturedAt, hash, note.
- `viewports[]`: name, width, height, scrollWidth/Height, hasHorizontalOverflow, sections (index, kind, tag/id/classes, name, rect, screenshot), font faces/usage, breakpoints, screenshots, detail file pointers, diagnostics.
- `sections[]`: detected top-level blocks; the `index` is stable within the baseline and is what `--ref-section` expects.
- `assets[]`: unique media/background/video URLs with families; never copy these URLs into final layout settings for new homepage media.
- Screenshots and extracted URLs live in the local workspace only. Do not commit them or put private/demo URLs into docs.

## What good section analysis includes

- Exact scope (Figma node/parent or demo URL/section index), source precedence, sizes/top/height/gaps with neighbours.
- Per-element style table: typography (family/weight/size/line-height/letter-spacing/transform/color), spacing (parent gap vs child padding/margin), container/grid, background/overlay/border/radius/shadow, images/crop/alt, states/interactions.
- Content inventory: static text/links/alt, dynamic shop data (product/category/brand/blog/menu/search/cart/login), new media needed (with planned staging/upload route).
- Proposed Section → Column → widget mapping and which target hook(s) fit the existing profile; responsive values chosen (with reasons) when not present in the source.
- Uncertainties, conflicts, and anything the user must decide (product template, new media, missing data).
