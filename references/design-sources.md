# Design sources: Figma and demo site

The design source is either a Figma node, a demo site page/section, or an explicitly combined set. Record the source type, exact scope and precedence in `spec.md`; never mix sources silently.

Read this shared file, then **only** the file matching the source — do not read the other source file:

- **Figma node** → `references/design-sources-figma.md`
- **Demo site URL, supplied HTML or image** → `references/design-sources-demo.md`
- **Explicitly combined Figma + demo** → both source files, with per-aspect precedence recorded (`Combined / conflicting sources` below).

## Baseline standard (shared)

Every section QA compares against an immutable baseline stored in the run (`<run>/reference/reference.json` + baseline image for each compare viewport):

- Baselines are frozen for the run: do not recapture the demo or re-export the Figma node while fixing/QA; never resize the reference image or the live screenshot to force a match. If the source changed, create a new baseline (new run or `--fresh`) and state which one governs.
- Blueprint `designSource` records the baseline and viewport roles: `referencePath`, `sectionIndex`, `frame`, `image`/`neighborNotes` (Figma), `compareViewports` (must be compared to the baseline image) and `responsiveOnlyViewports` (responsive/technical checks only, no sample image).
- QA compares only `compareViewports` by pixel/attribute comparison; `responsiveOnlyViewports` are checked technically (overflow, order, links, interactions) and are never failed for lacking a sample image. A requested viewport with the same name but a different size, a missing baseline, or a missing section is **NOT VERIFIED** — never PASS.
- **Finalized state:** pixel comparison uses the section crop at the agreed state (initial/finalized state after fonts and images loaded; for sliders the governing slide). Interactive states (hover/open/next slide) are verified by interaction checks and screenshots, not by pixel diff unless a separate baseline state image exists.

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
- Proposed Section → Column → widget mapping and which target hook(s) fit the existing profile; responsive values measured from the source for each viewport, or — only when the source has no measurement for that viewport — proposed values clearly labeled as proposals in `spec.md`; which viewports are compare targets vs responsive-only.
- Uncertainties, conflicts, and anything the user must decide (product template, new media, missing data).
