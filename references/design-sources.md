# Design sources: Figma and demo site

The design source is either a Figma node, a demo site page/section, or an explicitly combined set. Record the source type, exact scope and precedence in `spec.md`; never mix sources silently.

## Baseline standard (demo and Figma)

Every section QA compares against an immutable baseline stored in the run (`<run>/reference/reference.json` + baseline image for each compare viewport):

- **Demo:** `reference capture` screenshots are the baseline images, fixed per viewport and per state (e.g. slider initial slide, after fonts/images load, popups dismissed).
- **Figma:** the exported image of the **exact node** is the baseline image, imported with `reference import --image` (PNG exported at 1x so the image width equals the frame width).
- Baselines are frozen for the run: do not recapture the demo or re-export the Figma node while fixing/QA; never resize the reference image or the live screenshot to force a match. If the source changed, create a new baseline (new run or `--fresh`) and state which one governs.
- Blueprint `designSource` records the baseline and viewport roles: `referencePath`, `sectionIndex`, `frame`, `image`/`neighborNotes` (Figma), `compareViewports` (must be compared to the baseline image) and `responsiveOnlyViewports` (responsive/technical checks only, no sample image).
- QA compares only `compareViewports` by pixel/attribute comparison; `responsiveOnlyViewports` are checked technically (overflow, order, links, interactions) and are never failed for lacking a sample image. A requested viewport with the same name but a different size, a missing baseline, or a missing section is **NOT VERIFIED** — never PASS.
- **Finalized state:** pixel comparison uses the section crop at the agreed state (initial/finalized state after fonts and images loaded; for sliders the governing slide). Interactive states (hover/open/next slide) are verified by interaction checks and screenshots, not by pixel diff unless a separate baseline state image exists.

## Figma

- The user sends a node link and keeps a Figma tab open. Open that exact node and its parent frame; inspect sibling/preceding/following nodes and Auto Layout to decide whether spacing belongs to parent gap/padding or node placement. Look for variants/prototype states (hover, slider, tabs, sticky, popup) rather than guessing.
- Capture desktop measurements and note confidence. Figma's frame dimensions/typography/padding are measurements, not computed CSS. Store the style table in `spec.md` (`references/templates/section-spec.md`).
- **Export the exact node image** (Figma → Export → PNG, 1x, so width == frame width) and import it as the baseline:
  ```bash
  node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference import --image "<node-export.png>" --source-type figma \
    --slug "<slug>" --run "<run-id>" --frame "<frameWidth>x<frameHeight>" --viewport-name desktop \
    --name "<node name>" --neighbors "<spacing to sections above/below/sides>" --note "<state/context>"
  ```
  This stores `source.type: "figma"`, `source.frame`, `source.imageSize`, `source.neighbors` and a `desktop` baseline viewport whose section index is `0` (image = baseline section screenshot). Keep the image inside the run's `reference/` folder.
- Record the frame size and the **spacing to surrounding parts** (gap/padding above, below, left/right; parent Auto Layout) in `spec.md` and `blueprint.designSource.neighborNotes`; the exported image contains only the node itself.
- If only desktop is provided, desktop is the only compare target: `blueprint.designSource.compareViewports: ["desktop"]`, `responsiveOnlyViewports: ["tablet","mobile"]`. Tablet/mobile are designed in Live Edit controls and verified on the real frontend for usability/overflow/order — they must **not** be failed for missing sample images. If Figma supplies real tablet/mobile frames, export each node at that frame width and add matching baseline viewports.
- `reference capture` does not automate Figma; no API token is stored or requested. If the node cannot be viewed, stop and ask instead of hallucinating measurements.

## Demo site

Use `reference capture` before planning/building a demo-sourced section:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference capture --url "<demo-url>" --slug "<slug>" --run "<run-id>"
```

- The command opens the page in a real browser, scrolls to trigger lazy content, waits for fonts/images, and saves an immutable baseline under `<run>/reference/`: `reference.json`, `REFERENCE-REPORT.md`, `screenshots/<viewport>-full.png` + per-section shots, `viewports/<viewport>-{dom,typography,images,links,controls,page}.json`, `assets.json`. `--viewports` overrides sizes; `--note` records context; `--headed` shows the browser; `--attach-port` can attach to an existing CDP browser session when a login is required.
- **Fix the baseline per viewport and state:** dismiss popups/overlays before capture, wait for animations/sliders to settle to the governing state, capture every viewport whose layout you intend to compare (desktop/tablet/mobile when the demo renders them), and record any manual state inspection separately. `screenshots/<viewport>-section-<index>.png` are the images QA compares pixel-by-pixel; do not replace them with fresh screenshots during QA.
- If the whole page is given, `reference.json` proposes ordered top-level sections and kinds. Use them to propose the section list and target hooks; the user confirms scope. Each turn still handles one section. Use `reference analyze --reference <file> --viewport <name> --section <index>` to inspect a section's typography, media, links, controls and DOM outline.
- Computed style and responsive behavior from the demo are valid measurements, but still map them to Leo controls — do not copy CSS. Capture tablet/mobile when the demo actually renders them; if only desktop is supplied or the responsive behavior is unclear, design responsive values yourself, record them, and declare those viewports as `responsiveOnlyViewports`.
- A baseline is immutable for its run. If the live demo changes or the user supplies a new URL, capture a new baseline (`--fresh` makes a sibling directory; a new run is usually cleaner) and state which one governs. Do not chase live changes during QA.
- Never read or store cookies, localStorage, tokens or login data. For a login-protected demo use the user's already-authenticated browser session via `--attach-port` (explicitly agreed) or ask for saved HTML/screenshots via `reference import --html`, then continue. Do not bypass authentication or robots.
- New hero/banner/decorative media found in the baseline is staged and uploaded to Shopify Files, never hotlinked. Product/brand/category/blog images must be mapped to real shop data URLs.

## Combined / conflicting sources

- If both Figma and a demo site (or several pages) are supplied, `spec.md` must state which source governs each aspect: layout/grid, colors/typography, copy, interactions, responsive behavior. Ask the user when they disagree; do not average or cherry-pick measurements.
- QA compares only to the governing reference for each viewport/state. For Figma use the exported node image at the desktop frame width; for demo use the baseline viewport and exact section index (`--ref-section <index>` or an explicitly recorded section match).
- An imported reference image (`reference import --image`) has no DOM data; state that measurements are estimates and verify them against the live page.

## Reference file anatomy

- `source`: type, slug, url, host, title, capturedAt, hash, note; for Figma image baselines also `nodeId`, `nodeUrl`, `frame`, `imageSize`, `neighbors`.
- `viewports[]`: name, width, height, scrollWidth/Height, hasHorizontalOverflow, sections (index, kind, tag/id/classes, name, rect, screenshot), font faces/usage, breakpoints, screenshots, detail file pointers, diagnostics.
- `sections[]`: detected top-level blocks; the `index` is stable within the baseline and is what `--ref-section` expects. Image-only baselines have one section (`index: 0`, kind `figma-node`/`image`).
- `assets[]`: unique media/background/video URLs with families; never copy these URLs into final layout settings for new homepage media.
- Screenshots and extracted URLs live in the local workspace only. Do not commit them or put private/demo URLs into docs.

## What good section analysis includes

- Exact scope (Figma node/parent or demo URL/section index), source precedence, sizes/top/height/gaps with neighbours, frame width and neighbor spacing notes.
- Per-element style table: typography (family/weight/size/line-height/letter-spacing/transform/color), spacing (parent gap vs child padding/margin), container/grid, background/overlay/border/radius/shadow, images/crop/alt, states/interactions.
- Content inventory: static text/links/alt, dynamic shop data (product/category/brand/blog/menu/search/cart/login), new media needed (with planned staging/upload route).
- Proposed Section → Column → widget mapping and which target hook(s) fit the existing profile; responsive values chosen (with reasons) when not present in the source; which viewports are compare targets vs responsive-only.
- Uncertainties, conflicts, and anything the user must decide (product template, new media, missing data).
