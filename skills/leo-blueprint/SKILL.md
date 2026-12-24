---
name: leo-blueprint
description: Turn a section spec, runtime snapshot and live Leo Elements control schemas into a validated single-section blueprint (element tree + target + decisions) for PrestaShop. Use before building any section, when mapping a design to Leo widgets, when checking control keys/option values, or when updating a blueprint after feedback. Does not write layout.
argument-hint: "<run-id> [--section-slug <slug>]"
---

# Section spec → validated blueprint

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` and `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md` only if their content is not already in your context (re-read only after `/compact` or a summary reset); also read `${CLAUDE_PLUGIN_ROOT}/references/blueprint-conventions.md` (shared widget mapping, data bindings, Live Edit and `designSource` conventions) and `${CLAUDE_PLUGIN_ROOT}/references/schemas/blueprint.schema.json`. Then read the project docs required by the widgets you plan to use, and **only** the matching per-widget convention files from `${CLAUDE_PLUGIN_ROOT}/references/widgets/` for those widget types (`LeoProductCarousel.md`, `LeoProductTab.md`, `LeoBlockCarousel.md`, `LeoAjaxSearch.md`, `LeoBootstrapmenu.md`, `shopping-cart.md`, `sign-in.md`) — skip unused ones:

- element/Section/Column guides before writing element settings;
- each actual widget's doc/source (`_register_controls()`/render when needed) — never infer controls from a similar widget;
- product template doc + `${CLAUDE_PLUGIN_ROOT}/references/modules/product-template.md` for product widgets;
- menu/slideshow/blog docs when those widgets are involved.

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state show
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id> [--profile <target-profile-id>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" widgets schema --types section,column,<widget1>,<widget2> --out "<run-dir>/widgets-schema.json"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" products list
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media verify --url <public-url>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" validate --blueprint "<run-dir>/blueprint.json" --out "<run-dir>/validation.json"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status blueprint_ready
```

This skill writes `blueprint.json` (and validation reports) only. It does not write layout, media uploads, templates or module data.

## Inputs

- Run + `spec.md` from **leo-design-spec** (load state via `state show`). If the spec is missing or the wrong source, go back to leo-design-spec.
- Fresh runtime: `runtime snapshot --run <run-id> [--profile <target-profile-id>]`. Use its default language id, selected/target profile, hooks, content ids/keys/hashes, `homeCategory.optionKey`, modules, templates, menu/slideshow/blog data. Never reuse a snapshot after runtime/content changed.
- Source reopening if measurements need confirmation (Figma tab/demo baseline).

## 1. Target

Pick an existing profile/hook/content from runtime (never create/change profiles). Set:

- `profileId` (the profile the user designated or payload target), `shopId`, `idLang = runtime.language.defaultId`, `language: "default"`;
- `hook`, `contentId`, `contentKey` from that profile's hook mapping (must match exactly);
- `mode`: `append` for a new section at the end, `replace` to update the current section (feedback), `insert-after`/`insert-before` only when the user asked for a specific position; include `targetSectionId` for non-append modes;
- `baseContentHash` = target content's `contentHash` from the fresh snapshot.

If the intended hook has more than one candidate or the profile choice is ambiguous, ask the user before building the blueprint.

## 2. Live schema and widget mapping

1. List candidate widget/module types from the design (including inner section slider, Leo widgets, etc.). Dump **only the widget types you plan to use** with `--types` (never dump the whole registry):
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" widgets schema --types section,column,<widget1>,<widget2>,... --out "<run-dir>/widgets-schema.json"
   ```
   Check `registered` and `editable` (editable=false usually means license blocked — report instead of building with it). `not registered` cannot be saved even if a PHP file exists.
2. Map each design component to the least-specialized registered Leo widget/module that expresses the real behavior — mapping examples and the static-HTML rule are in `references/blueprint-conventions.md`. Never fake purchase/account/cart behavior with static HTML.
3. Resolve **blocking data decisions before finalizing settings** (full rules in `references/blueprint-conventions.md`):
   - **Product widgets:** run `products list`, show the user real templates and ask which to use / whether to create one (use **leo-products**). Record chosen keys in `decisions.approvedTemplateKeys`; never `default`/empty. If the user hasn't decided, stop and ask; do not write a blueprint with an incomplete product widget.
   - **New homepage media:** classify and stage/upload with **leo-media**; settings use verified public file URLs only (`media verify`) — never staging paths, demo hotlinks, theme/module paths or admin URLs. Product/brand/category/blog images keep real shop data URLs.
   - **Menu/slideshow/blog:** use **leo-module-data** to inspect/create real groups/data and bind real randkeys/categories; never invent randkeys/IDs.
   - **Conflicting source aspects / missing content:** ask the user and record the decision in `blueprint.decisions.notes`.
   - **Template (`.tpl`) changes:** do not plan `.tpl` edits; use controls, widgets or an existing theme template first. If truly unavoidable, record a blocking decision in `decisions.notes` with the reason and ask the user — only a theme override when the selected theme lacks that template, inside `config.paths.themeDir` (contract Gate 12). Never plan edits to module `.tpl` files.
4. Build the `section` object (Section → Column → widget tree, Live Edit-first styles, real setting value shapes, Section/Column padding & height values from the measured spec, `_css_classes` hygiene, widget quirks, responsive typography values from the spec (or labeled proposals only where the source has no measurement for that viewport), `styleGaps`, copy/content, `designSource` metadata and baseline/viewport contract) following `references/blueprint-conventions.md` and the per-widget convention files for the widgets in the tree. Every setting key must exist in the live schema (or be the structural column `_column_size`).

## 3. Write, validate, and present

1. Write `<run-dir>/blueprint.json` matching the schema, including `schemaVersion: 1`, `runId`, `sectionSlug`, `designSource`, `target`, `section`, `decisions.approvedTemplateKeys`, optional `styleGaps`/`expectations`. Each `styleGaps` entry requires `class`, `target` (element id carrying the class), `properties[]`, `reason` and `controlsChecked[]` (object `{ control, reason }` when a control exists but cannot apply); optional `scssPlan`.
2. Validate against fresh runtime + live schema:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" validate --blueprint "<run-dir>/blueprint.json" --out "<run-dir>/validation.json"
   ```
   Fix every error (unknown control/key, invalid option, wrong class key, media URL, product template/category/source, module randkey, missing target id, stale hash, multiple sections, HTML inline style, etc.). Do not use `--runtime` cached files in normal flow; fresh runtime is the point.
3. Update state: `state set --run <run-id> --slug <slug> --hook <hook> --status blueprint_ready`.
4. Present to the user (Vietnamese, concise):
   - Section → Column → widget table with key control choices and responsive values;
   - data bindings (product template key chosen, module randkeys, public media URLs);
   - SCSS gaps if any (class + why controls are insufficient);
   - **blocking questions** (unanswered product template/media/module/source conflicts) — stop and ask.
   Do not call `section apply` here. In the orchestrator flow, return control to **leo-build** once validation passes and no blocking question remains.
