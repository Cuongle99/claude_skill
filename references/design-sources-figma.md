# Figma design source

Shared baseline, combined-source, reference-anatomy and analysis rules live in `references/design-sources.md` — read that first, then this file. Do not read `references/design-sources-demo.md` unless the source is explicitly combined.

## Baseline

- **Figma:** the exported image of the **exact node** is the baseline image, imported with `reference import --image` (PNG exported at 1x so the image width equals the frame width).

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
- If only desktop is provided, desktop is the only compare target: `blueprint.designSource.compareViewports: ["desktop"]`, `responsiveOnlyViewports: ["tablet","mobile"]`. Tablet/mobile are designed in Live Edit controls and verified on the real frontend for usability/overflow/order — they must **not** be failed for missing sample images. Use Figma measurements for any tablet/mobile frame that exists; for any viewport with no Figma measurement, proposed values must be labeled as proposals in `spec.md`. If Figma supplies real tablet/mobile frames, export each node at that frame width and add matching baseline viewports.
- `reference capture` does not automate Figma; no API token is stored or requested. If the node cannot be viewed, stop and ask instead of hallucinating measurements.
