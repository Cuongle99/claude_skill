---
name: leo-design-spec
description: Analyze one design source (a Figma node or a demo site page/section, or supplied HTML/image) into a measured section specification and reference baseline for PrestaShop Leo Elements conversion. Use when the user sends a Figma node link or demo URL/screenshot and wants analysis, a section spec, or the input for blueprints. Read-only: never changes layout.
argument-hint: "<Figma node URL | demo site URL | HTML/image path> [--run <run-id>]"
---

# Design source → section spec

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: folder containing `scripts/leo.mjs` (set once if unset).

Read `references/design-sources.md` + only the matching source file (`design-sources-figma.md` or `design-sources-demo.md`; both only if mixed), `references/templates/section-spec.md`, and `contract.md`/`workflow-state.md` only if not already in context. Read-only: writes workspace artifacts (`reference/`, `spec.md`, `state`) only.

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" run create --slug <slug> [--run <run-id>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference import --image "<png>" --source-type figma --slug "<slug>" --run "<run-id>" --frame "<W>x<H>" --viewport-name desktop --name "<name>" --neighbors "<notes>" --note "<state>"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference capture --url "<demo-url>" --slug "<slug>" --run "<run-id>" [--viewports desktop=1920x1080,tablet=768x1024,mobile=390x844] [--headed] [--attach-port <port>] [--note "<text>"] [--fresh]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference import --html <file> --slug <slug> --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference analyze --reference <reference.json> --viewport <name> [--section <index> --json]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook-if-known> --status spec_ready --source-type figma|demo|mixed
```

## 0. Scope
- Create/reuse a run (`run create --slug <descriptive-slug>`, avoid generic `section`).
- If input is a whole page or multiple sections, list detected sections/hooks and ask which **one** section this turn covers.
- If both Figma and demo are supplied, record precedence and ask on conflicts.

## 1A. Figma source
1. Open the exact node in the user's tab (never guess or use private APIs). Measure parent frame, neighbors, Auto Layout, typography, fills, strokes, effects, states.
2. Export 1x PNG (`width == frame width`) and run `reference import --image ... --source-type figma`. Never resize to force a match.
3. Desktop-only Figma: `compareViewports: ["desktop"]`, `responsiveOnlyViewports: ["tablet","mobile"]` (add extra baselines if mobile/tablet frames exist).

## 1B. Demo / HTML / image source
1. Capture immutable baseline via `reference capture` (or `import`). Dismiss popups/overlays first and wait for lazy images; check capture warnings (`possible_devtools_ruler`, `preloading_bar_visible`, `incomplete_images`, `scrollbarWidth`). Never overwrite an existing baseline — use `--fresh` only in a new baseline after informing the user.
2. **Token discipline:** NEVER `Read` whole `reference.json` or `REFERENCE-REPORT.md`. Run:
   - Overview: `reference analyze --reference <path> --viewport <name>`
   - Target section only: `reference analyze --reference <path> --viewport <name> --section <index> --json` (includes `opacity`/ancestor opacity, underline thickness/offset, images, backgrounds, links, controls, outline).
   - View each captured section screenshot **once** per session (avoid re-reading identical PNGs in later stages).
3. Measurements at the exact viewport always beat reference defaults; label proposed missing-viewport values `PROPOSAL`. For headers, confirm responsive visibility/label-hide breakpoint early.
4. Classify assets (new homepage media → stage/upload vs existing shop data URLs), note fonts (Google Fonts equiv + variable `wdth` axes) and `:root` tokens (Gate 13). Check existing `_fonts.scss`/`_base_variables.scss` before reporting missing fonts.

## 2. Write `spec.md` & finish
- Fill `references/templates/section-spec.md` into `<run-dir>/spec.md`: source/precedence/hook, baseline path/`sectionIndex`/hash/viewports (`compareViewports` vs `responsiveOnlyViewports`), style table (measured or `PROPOSAL`), content/media inventory, interactions, Section → Column → widget plan, open decisions.
- Set `state set --run <run-id> --slug <slug> --hook <hook-if-known> --status spec_ready --source-type figma|demo|mixed`.
- Return a concise summary + blocking questions. Stop if analysis-only; otherwise continue to **leo-blueprint**.
