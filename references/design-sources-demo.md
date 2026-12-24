# Demo site design source

Shared baseline, combined-source, reference-anatomy and analysis rules live in `references/design-sources.md` — read that first, then this file. Do not read `references/design-sources-figma.md` unless the source is explicitly combined.

## Baseline

- **Demo:** `reference capture` screenshots are the baseline images, fixed per viewport and per state (e.g. slider initial slide, after fonts/images load, popups dismissed).

## Demo site

Use `reference capture` before planning/building a demo-sourced section:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference capture --url "<demo-url>" --slug "<slug>" --run "<run-id>"
```

- The command opens the page in a real browser, scrolls to trigger lazy content, waits for fonts/images, and saves an immutable baseline under `<run>/reference/`: `reference.json`, `REFERENCE-REPORT.md`, `screenshots/<viewport>-full.png` + per-section shots, `viewports/<viewport>-{dom,typography,images,links,controls,page}.json`, `assets.json`. `--viewports` overrides sizes; `--note` records context; `--headed` shows the browser; `--attach-port` can attach to an existing CDP browser session when a login is required.
- **Fix the baseline per viewport and state:** dismiss popups/overlays before capture, wait for animations/sliders to settle to the governing state, capture every viewport whose layout you intend to compare (desktop/tablet/mobile when the demo renders them), and record any manual state inspection separately. `screenshots/<viewport>-section-<index>.png` are the images QA compares pixel-by-pixel; do not replace them with fresh screenshots during QA.
- If the whole page is given, `reference.json` proposes ordered top-level sections and kinds. Use them to propose the section list and target hooks; the user confirms scope. Each turn still handles one section. Use `reference analyze --reference <file> --viewport <name> --section <index>` to inspect a section's typography, media, links, controls and DOM outline.
- Computed style and responsive behavior from the demo are valid measurements, but still map them to Leo controls — do not copy CSS. Measurements at the exact viewport always win over general conventions. Capture tablet/mobile when the demo actually renders them and use those values; if the demo has no measurement for a viewport (e.g. only desktop is supplied or the responsive behavior is unclear), you may propose values only for that viewport, record each one clearly labeled as a proposal in `spec.md`, and declare those viewports as `responsiveOnlyViewports`.
- A baseline is immutable for its run. If the live demo changes or the user supplies a new URL, capture a new baseline (`--fresh` makes a sibling directory; a new run is usually cleaner) and state which one governs. Do not chase live changes during QA.
- Never read or store cookies, localStorage, tokens or login data. For a login-protected demo use the user's already-authenticated browser session via `--attach-port` (explicitly agreed) or ask for saved HTML/screenshots via `reference import --html`, then continue. Do not bypass authentication or robots.
- New hero/banner/decorative media found in the baseline is staged and uploaded to Shopify Files, never hotlinked. Product/brand/category/blog images must be mapped to real shop data URLs.
