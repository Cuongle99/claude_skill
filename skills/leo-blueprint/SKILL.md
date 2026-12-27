---
name: leo-blueprint
description: Turn a section spec, runtime snapshot and live Leo Elements control schemas into a validated single-section blueprint (element tree + target + decisions) for PrestaShop. Use before building any section, when mapping a design to Leo widgets, when checking control keys/option values, or when updating a blueprint after feedback. Does not write layout.
argument-hint: "<run-id> [--section-slug <slug>]"
---

# Section spec → validated blueprint

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: folder containing `scripts/leo.mjs` (set once if unset).

Read `references/blueprint-conventions.md`, `references/schemas/blueprint.schema.json`, `contract.md`/`workflow-state.md` only if not in context, plus **only** matching `references/widgets/<widget>.md` files for widgets used in the plan.

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state show
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id> [--profile <target-profile-id>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" widgets schema --types section,column,<w1>,<w2> --compact --out "<run-dir>/widgets-schema.json"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" widgets query --schema "<run-dir>/widgets-schema.json" --type <w1> [--keys a,b] [--search <kw>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" products list
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media verify --url <public-url>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" validate --blueprint "<run-dir>/blueprint.json" --out "<run-dir>/validation.json"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status blueprint_ready
```

Writes `blueprint.json` / `validation.json` only (no layout, media uploads, templates or module data).

## 1. Target
From fresh `runtime snapshot`: existing `profileId`, `shopId`, `idLang = runtime.language.defaultId`, `language: "default"`, exact `hook`/`contentId`/`contentKey`, `mode` (`append`/`replace`/`insert-after`/`insert-before` + `targetSectionId`), and fresh `baseContentHash`. Ask if profile/hook is ambiguous.

## 2. Live schema & mapping (token-safe)
1. Dump **only** planned widget types with `--types ... --compact` (never `--all`).
2. **Never `Read` `widgets-schema.json` whole** (avg 700 KB+). Use `widgets query --schema ... --type <w> --keys/--search`. Call `codegraph_explore` only if `widgets query` cannot answer, scoped to 1 exact PHP file/symbol.
3. Verify `registered` and `editable` (`editable=false` = license blocked). Pick the least-specialized registered widget matching real behavior.
4. Resolve blocking decisions before finalizing:
   - Products: **leo-products** (`source="c"`, Home category, user-chosen `decisions.approvedTemplateKeys`, never `default`).
   - New media: **leo-media** (verified public CDN URLs only; keep shop data images intact).
   - Menu/slideshow/blog: **leo-module-data** (real randkeys/IDs only).
   - `.tpl` edits: last resort, theme override only after approval (Gate 12).
5. Build `section` tree following `blueprint-conventions.md` + matched widget docs: measured spec values, zero-fill `dimensions` sides with `"0"`, clean `css_classes`/`_css_classes`, `styleGaps` (`class`, `target`, `properties[]`, `reason`, `controlsChecked[]`), and `designSource` viewport contract.

## 3. Validate & present
- Write `<run-dir>/blueprint.json`, run `validate --blueprint ...` and fix all errors.
- Set `blueprint_ready` and present concise Vietnamese table (Section → Column → widgets, key controls/responsive values, bindings, SCSS gaps, blocking questions). Do not apply here.
