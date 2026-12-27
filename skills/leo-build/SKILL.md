---
name: leo-build
description: Deploy exactly one validated Leo Elements section into PrestaShop through the safe save path, after re-opening the design source and checking prerequisites. Use to build a new section from a blueprint, replace the current section after feedback, or apply a small validated config update to one section. Dry-run first; backup/revision/read-back verification; never touches other sections, languages or profiles.
argument-hint: "<run-id> [--blueprint <path>]"
---

# Build exactly one section

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: folder containing `scripts/leo.mjs` (set once if unset).

Read `contract.md` and `workflow-state.md` only if not already in context.

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup doctor
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state show
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime verify --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference analyze --reference "<run>/reference/reference.json" --viewport <name> --section <index> --json
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" validate --blueprint "<run-dir>/blueprint.json" [--allow-placeholder-links]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" section apply --plan "<run-dir>/blueprint.json" --run <run-id> [--apply] [--allow-placeholder-links]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --selector .<class> --run <run-id> [--global | --theme]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" scss audit --run <run-id> [--verbose] [--full]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status built --source-type <type>
```

## Preconditions
1. `setup doctor` passes; `state show` matches active section/run.
2. Fresh `validate --blueprint` exits `0` (no `--no-validate` bypass). On stale hash, refresh `runtime snapshot`; stop if target content changed unexpectedly.
3. Re-open exact source (Gate 4): Figma node or immutable baseline via `reference analyze --section` (don't re-read whole `reference.json` or duplicate baseline screenshots already viewed).
4. Blocking decisions resolved: approved product template keys, published/verified public media URLs, real module randkeys, SCSS gap classes present on elements, all shop edits inside `config.paths.themeDir` (Gates 11–12).

## Apply (1 section only)
1. **Dry-run:** `section apply --plan "<run-dir>/blueprint.json" --run <run-id>` — verify mode, target, before/after counts, changed index, hash transition.
2. **Apply:** add `--apply` (creates backup + revision, writes target `id_lang` via `LeoElementsContentsModel`, verifies read-back & other languages unchanged, clears CSS/Smarty/PS caches). Remind user to **F5 refresh** any open Live Edit tab.
   - PrestaShop 9.2 note: pass `$idLang` only to `LeoElementsContentsModel` constructor (`$id_lang` is `protected`).
   - Empty starter content (`""`): initialize to `"[]"` via model, refresh snapshot/hash, re-validate.
   - Mandatory CSS cache clear: delete `leoelements_meta` row (`id = <contentId>`, `name = '_elementor_css_id_lang_<id_lang>'`) + `Tools::clearSmartyCache()` + `Cache::clean('*')`.
   - User-requested `#`/`#!` links: pass `--allow-placeholder-links` (unsafe `javascript:` stays blocked).
3. **Style fallback (only if SCSS gaps exist):** run **leo-style-fallback** → edit `profiles/<profile_key>.scss` → `assets build --selector .<class> --run <run-id>` (`--global` for `front.scss`, `--theme` for `theme.scss`) → `scss audit --run <run-id>` must exit `0` (compact output hides passed declarations; add `--verbose` only if debugging). Never touch SCSS if no gap exists.
4. Set `state set --status built`. Proceed to **leo-qa**; do not approve or call done.

## Feedback / replace
Keep same target/hook, `mode: "replace"`, `targetSectionId = current section id`, fresh `baseContentHash`, re-validate → dry-run → apply → **leo-qa**.

## Result
Report target, mode, section id, counts/changed indexes, hashes, backup, revision, other-languages verification, asset build + SCSS audit status/warnings, touched files (all inside theme + workspace), state `built`.
