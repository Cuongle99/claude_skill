---
name: leo-design-spec
description: Analyze one design source (a Figma node or a demo site page/section, or supplied HTML/image) into a measured section specification and reference baseline for PrestaShop Leo Elements conversion. Use when the user sends a Figma node link or demo URL/screenshot and wants analysis, a section spec, or the input for blueprints. Read-only: never changes layout.
argument-hint: "<Figma node URL | demo site URL | HTML/image path> [--run <run-id>]"
---

# Design source → section spec

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/design-sources.md` and **only** the matching source file based on the given input — `references/design-sources-figma.md` for a Figma node link, `references/design-sources-demo.md` for a demo site URL/HTML/image (read both only when the user supplies both). Also read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` and `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md` only if their content is not already in your context (re-read only after `/compact` or a summary reset), and the spec template `${CLAUDE_PLUGIN_ROOT}/references/templates/section-spec.md`. Also read the project's design-analysis guidance if `config.docsDir` has one, plus `runtime snapshot` for profile/hook candidates.

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" run create --slug <slug> [--run <run-id>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference import --image "<node-export.png>" --source-type figma --slug "<slug>" --run "<run-id>" --frame "<frameWidth>x<frameHeight>" --viewport-name desktop --name "<node name>" --neighbors "<spacing notes>" --note "<state/context>"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference capture --url "<demo-url>" --slug "<slug>" --run "<run-id>" [--viewports desktop=1920x1080,tablet=768x1024,mobile=390x844] [--headed] [--attach-port <port>] [--note "<text>"] [--fresh]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference import --html <file> --slug <slug> --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference import --image <file> --slug <slug> --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference analyze --reference <reference.json> --viewport <name>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference analyze --reference <reference.json> --viewport <name> --section <index> --json
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook-if-known> --status spec_ready --source-type figma|demo|mixed
```

This phase does **not** write layout, product templates, media uploads or module data. It may write workspace files (baseline, spec) and update workflow state (`spec_ready`).

## 0. Scope check

- Identify what is given: Figma node link (open tab), demo site URL (possibly whole page), or HTML/image files. If both Figma and a demo site are given, record both as sources and ask which one governs each aspect when they differ — never mix silently.
- Get/keep a run: `run create --slug <slug>` (or reuse the active run, or let `reference capture` create one for a demo). Workspace files go under `runs/<run-id>/`.
- A whole page may be split into several sections for planning; this turn's implementation scope is still one section. If the requested scope is ambiguous (whole page/multiple sections/small component), list the detected sections and ask the user which one this turn covers.

## 1A. Figma source

Follow `references/design-sources-figma.md`.

1. Open the **exact node** in the Figma tab the user has open (if you cannot access the node, stop and ask; do not invent numbers). Inspect the parent frame, preceding/following/sibling nodes, Auto Layout gap/padding, constraints, typography, fills, strokes, effects, variants/prototype states.
2. Record desktop measurements with confidence, plus the **frame size** and the **spacing to surrounding parts** (gap/padding above, below, left/right; parent Auto Layout) in `spec.md`.
3. **Export the exact node as the baseline image** (Figma → Export → PNG, 1x, width == frame width) and import it into the run's reference baseline:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference import --image "<node-export.png>" --source-type figma \
     --slug "<slug>" --run "<run-id>" --frame "<frameWidth>x<frameHeight>" --viewport-name desktop \
     --name "<node name>" --neighbors "<gap/padding to sections above/below/sides>" --note "<state/context>"
   ```
   This creates `<run>/reference/reference.json` with `source.type: "figma"`, `frame`, `imageSize`, `neighbors` and a `desktop` baseline viewport (section index `0`, screenshot = exported image). Do not resize the image later to force a match; export at 1x matching the frame width.
4. Figma is usually desktop-only: record `compareViewports: ["desktop"]` and `responsiveOnlyViewports: ["tablet","mobile"]` as the viewport plan (desktop compared to the node image; tablet/mobile designed in Live Edit and checked for usability/overflow only, never failed for missing sample images). If Figma supplies real tablet/mobile frames, export each node and add a matching baseline viewport per size.
5. Do not store Figma credentials/tokens; do not automate via private APIs. If the user supplies screenshots/copies instead, record what is estimated. Record the node link/name, parent frame, node/frame dimensions, baseline path/section index, and source timestamp in `spec.md`. Before any later build/fix, re-open that node and update the spec if its values changed.

## 1B. Demo site / imported source

Follow `references/design-sources-demo.md`.

1. Capture an immutable baseline (this can create the run if no `--run`/`--out` is passed):
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference capture --url "<demo-url>" --slug "<slug>" --run "<run-id>"
   ```
   - Use `--viewports name=WxH,...` to match the exact QA viewports (desktop/tablet/mobile when the demo renders them); QA must reuse the same sizes because images are compared without resizing. Use `--headed` if needed, `--attach-port <port>` to use the user's already-logged-in browser for a protected demo (explicit agreement), and `--note` to record context. Never bypass login/robots.
   - **Fix the baseline per viewport/state:** decide the governing state before capturing (initial/finalized state, slider at governing slide, after fonts/images load) and dismiss popups/overlays first: newsletter modals, cookie bars, or toast notifications corrupt sampled colors (e.g. `#66320a` instead of true `#fe7c1a`) and cause false `reference_text_missing` QA warnings. Baseline section screenshots (`screenshots/<viewport>-section-<index>.png`) are the fixed images QA compares; never recapture/replace them to chase differences during QA.
   - For supplied files: `reference import --html <file> --slug <slug> --run <run-id>` or `reference import --image <file> ...`.
   - If a baseline already exists, it is immutable: use the existing run or `--fresh` (new sibling baseline) after telling the user. Do not overwrite. If only some viewports render real demo layouts, declare the rest as responsive-only in the blueprint instead of comparing them to a guessed image.
2. Inspect the outcome — **summary first**; never `Read` the whole `reference.json` (13–146 KB) or a 30 KB+ `REFERENCE-REPORT.md`:
   - Viewport/section overview: `reference analyze --reference <path> --viewport <name>` (compact) or query all viewports at once:
     ```bash
     node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); console.log(JSON.stringify({source:{type:r.source.type,url:r.source.url,hash:r.source.hash},viewports:r.viewports.map(v=>({name:v.name,width:v.width,height:v.height,scrollHeight:v.scrollHeight,hasHorizontalOverflow:v.hasHorizontalOverflow,sections:v.sections.map(s=>({index:s.index,kind:s.kind,name:s.name,rect:s.rect,screenshot:s.screenshot}))}))},null,1))' "<run>/reference/reference.json"
     ```
   - Target section detail only: `reference analyze --reference <path> --viewport <name> --section <index> --json` returns just that section's typography (including `opacity` + ancestor opacity chain alongside `color` — e.g. demo localization buttons often set `color: rgb(0,0,0); opacity: 0.2;` — plus underline details `text-decoration-thickness` and `text-underline-offset` when present), images, backgrounds, videos, links, controls and outline. Do not open the other sections' `viewports/*.json` detail files whole.
   - View screenshots with the Read tool at every captured viewport.
   - Always record baseline path, source URL/host, capture time, hash, viewport sizes, and the section index (for QA `--ref-section`).
   - Check section detection: if heuristic boundaries are wrong (wrapper vs inner section), record the correct CSS selector/visual bounds in `spec.md` and reconcile using the DOM outline; QA section selection uses the live section selector, while `--ref-section` uses a baseline index.
3. The demo baseline gives computed styles and responsive behavior. Use them as measurements, not CSS to paste. Measurements at the exact viewport always win over general conventions. Where the demo has real tablet/mobile layouts, use those measured values. Only when the demo has no measurement for a viewport may you propose values, and every proposed value must be clearly labeled `PROPOSAL` in `spec.md`. For **headers**, confirm early with the user whether currency/language remain visible on smaller viewports, the breakpoint for hiding action text labels (e.g. `<= 1400px`), and whether items fit cleanly on `390px` mobile without colliding with the hamburger icon.
4. Note assets in the baseline: classify each as **new homepage media** (must be staged and uploaded to Shopify Files; never hotlink demo host) or **existing shop data** (product/brand/category/blog, map to real shop URLs). Record fonts used (family, weights, and narrow/condensed width or variable `wdth` axis — note the Google Fonts equivalent) plus key `:root` tokens (accent, text, heading, link, button/hover, price/badge colors) so theme `_fonts.scss` and `_base_variables.scss` can be set up before building sections (contract Gate 13). Before reporting a font missing, check `assets/css/theme.css` and `_dev/css/_base_variables.scss` for pre-declared `@font-face` rules and `--font-family-*` vars (and flag any `@font-face` hotlinking the demo CDN so the user can decide on self-hosting).
5. Capture interaction states observed/available (sliders, tabs, hover, menus). Static baseline capture is the starting evidence; record any additional manual state inspection and what still needs interaction QA.

## 2. Write spec.md

Fill `${CLAUDE_PLUGIN_ROOT}/references/templates/section-spec.md` into `<run-dir>/spec.md`:

- Source type/scope/precedence, target hook candidate(s) from a fresh `runtime snapshot` (or note "preflight pending").
- **Baseline and viewport plan for QA:** baseline path (`reference.json`), `sectionIndex` (`--ref-section`), baseline hash/capture time, exact viewport sizes (`desktop/tablet/mobile`), which viewports must be compared to the baseline image (`compareViewports`) and which are responsive-only (`responsiveOnlyViewports`). For Figma also record frame size and spacing to surrounding sections (`neighborNotes`). For demo record the governing state per viewport (e.g. slider slide, overlays dismissed). These values go into `blueprint.designSource` next.
- Style table with desktop/tablet/mobile values from the source at each exact viewport, source confidence (mark any proposed value `PROPOSAL` when the source has no measurement for that viewport), and **intended Leo control** or SCSS gap. Distinguish parent gap/padding from node spacing (Figma) and measured computed style (demo).
- Content inventory (static/dynamic, real links, no `#`), media inventory (new vs shop data, staging/upload plan), interactions/states, proposed Section → Column → widget mapping, decisions needed (product template, media upload, module data, conflicts), uncertainties.
- For banners with background images record desktop height and whether `height=min-height`+`custom_height` is likely needed; never copy desktop height to mobile.

## 3. Finish

- Save the spec and update state: `state set --run <run-id> --slug <slug> --hook <hook-if-known> --status spec_ready --source-type figma|demo|mixed`.
- Report briefly to the user: source, section/scope, key measurements and proposed mapping, decisions/questions needed. Do not build the section here; if the user only asked for analysis, stop. Otherwise the orchestrator proceeds to **leo-blueprint** (which resolves blocking decisions).
