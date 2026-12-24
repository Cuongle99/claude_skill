---
name: leo-build
description: Deploy exactly one validated Leo Elements section into PrestaShop through the safe save path, after re-opening the design source and checking prerequisites. Use to build a new section from a blueprint, replace the current section after feedback, or apply a small validated config update to one section. Dry-run first; backup/revision/read-back verification; never touches other sections, languages or profiles.
argument-hint: "<run-id> [--blueprint <path>]"
---

# Build exactly one section

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` and `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md` only if their content is not already in your context (re-read only after `/compact` or a summary reset).

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup doctor
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state show
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime verify --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" reference analyze --reference "<run>/reference/reference.json" --viewport <name> --section <index> --json
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" products verify --key <plist_key>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media verify --url <public-url>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" modules inspect
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" validate --blueprint "<run-dir>/blueprint.json"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" validate --blueprint "<run-dir>/blueprint.json" --allow-placeholder-links   # only for user-approved #/#! links
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" section apply --plan "<run-dir>/blueprint.json" --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" section apply --plan "<run-dir>/blueprint.json" --run <run-id> --apply
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" assets build --selector .<class> --run <run-id> [--global | --theme]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" scss audit --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status built --source-type <type>
```

## Preconditions (stop if any fails)

1. **Config + state**: `setup doctor` passes; `state show` identifies the active section/run or this is the approved first setup of the run. If the blueprint targets a different active section while another is locked, do not proceed (`workflow-state.md`).
2. **Blueprint validated**: run fresh validation yourself:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" validate --blueprint "<run-dir>/blueprint.json"
   ```
   It must exit 0. Validation uses a fresh runtime; if it reports a stale base hash, get a new `runtime snapshot --run <run-id>`:
   - if only unrelated content/sections changed and the target section is unchanged, update `target.baseContentHash` (and any changed target ids from the fresh snapshot) and re-validate;
   - if the target content/section changed unexpectedly, stop and ask the user; never overwrite concurrent work.
   - There is no validation bypass: `section apply` always validates before dry-run/apply and rejects `--no-validate`. If validation fails, fix the blueprint (or use `--allow-placeholder-links` only for user-approved `#`/`#!` links); never try to skip the validator.
3. **Re-open the exact design source immediately before editing** (Gate 4):
   - Figma: open the exact node in the user's open tab; compare key measurements/states with `spec.md`/blueprint.
   - Demo site: reopen the immutable baseline at the current viewport (`reference analyze --reference ... --viewport <name> --section <index>` — only the target section; do not dump `reference.json` whole; screenshots); do not silently switch to a newer live capture.
   - If values changed vs the spec, update spec + blueprint and re-validate before applying; for major changes, check with the user.
4. **Blocking decisions are resolved** (validator enforces most):
   - Product widgets: approved template key(s) are in the blueprint; `products verify --key ...` valid; user actually chose them.
   - New homepage media: entries are published and verified public URLs (`media verify --url ...` or manifest entries `status=published` with verification); no staging/local/demo URLs in settings.
   - Module data: group randkeys/IDs exist in runtime (`modules inspect`/snapshot); if new data is needed, run **leo-module-data** first.
   - SCSS gaps are listed with class names; the class is already present in the relevant `css_classes`/`_css_classes` setting so SCSS can target it after apply. SCSS is written into the built profile's own file (`profiles/<profile_key>.scss`), not the shared `front.scss`. Do not put inline CSS in the section.
   - File scope: every shop file edit during this build (SCSS, theme assets, `.tpl` override) stays inside the selected theme directory (`config.paths.themeDir` = `themes/<theme>/`) — contract Gate 11. Never edit module/core/other-theme files. A `.tpl` edit is allowed only as a user-approved theme override when the selected theme lacks that template and it is truly necessary (Gate 12); record its path and reason.
5. Save a fresh runtime snapshot into the run (`runtime snapshot --run <run-id>`) and ensure the blueprint's `baseContentHash` matches it. If the blueprint was edited (e.g., adding a class or fixing a control), validation must be re-run.

## Apply (single section only)

1. **Dry-run**:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" section apply --plan "<run-dir>/blueprint.json" --run <run-id>
   ```
   Check the output: correct mode (`append`/`replace`/...), target profile/hook/content key/id, section id, counts (`before -> after`), changed indexes (exactly the new/replaced section), expected hash transition. Dry-run validates again and writes `apply-dry-run.json` under the run.
2. **Apply** (only after dry-run looks right and the user's request covers building this section):
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" section apply --plan "<run-dir>/blueprint.json" --run <run-id> --apply
   ```
   The script creates a backup (`<run-dir>/backups/content-*.json`), creates a revision of the previous content, saves the new JSON for the target `id_lang` via `LeoElementsContentsModel`, verifies read-back and that **other language rows/languages are unchanged**, clears content CSS/Smarty/PrestaShop caches, and records `apply-result.json`. Never call raw SQL or edit XML/sample files. If apply fails, report the error verbatim and stop (do not retry blind; the backup path is in the error/output when available).
   - **PrestaShop 9.2 note:** `LeoElementsContentsModel::$id_lang` is `protected`; pass `$idLang` only to the constructor, never assign `$post->id_lang`.
   - **Empty starter content:** fresh hook rows may store `""` (0 chars) instead of `"[]"`. If `validate` reports `target_content_invalid_json: Content is empty`, initialize `""` → `"[]"` safely through `LeoElementsContentsModel`, refresh `runtime snapshot`, update `baseContentHash`, and re-validate.
   - **Mandatory CSS cache clear:** after **every** save, ensure `leoelements_meta` row (`WHERE id = <contentId> AND name = '_elementor_css_id_lang_<id_lang>'` — columns are `id`, `name`, `value`, not `id_leoelements_contents`/`meta_key`/`meta_value`) is deleted (it can get stuck as `"status":"empty","css":""`, causing Live Edit config styles to silently not render on the frontend), along with `Tools::clearSmartyCache()` and `Cache::clean('*')`.
   - **Placeholder `#` links explicitly requested by the user:** pass `--allow-placeholder-links` to `validate` / `section apply` to downgrade `placeholder_link` (`#`/`#!`) to a warning instead of bypassing `section apply` (`javascript:` links remain blocked).
   - **Stale Live Edit tab warning:** after every `section apply --apply`, remind the user to **F5 refresh** any open Live Edit browser tab before editing/saving — saving from a stale tab overwrites DB changes with old classes/hashes.
3. **Style fallback** (only when the blueprint has SCSS gaps or a control genuinely cannot express a required property): invoke **leo-style-fallback** now. It edits the **target profile's** SCSS file (`profiles/<profile_key>.scss` of the profile being built, resolved from the blueprint — not the shared `front.scss`), builds assets with `assets build --selector .<class> --run <run-id>` (`--global` for `front.scss`, `--theme` for `theme.scss` / `_menu.scss`) and verifies compiled CSS. The first build of a run (or `run create`) snapshots the pre-build compiled profile CSS, `theme.css` and `front.css` under `<run-dir>/scss-baseline/`; do not delete or rewrite that snapshot. If SCSS changed (or `styleGaps` exist), run `node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" scss audit --run <run-id>` on the latest compiled CSS and require exit 0: every added/modified declaration must belong to a styleGap selector + `properties[]`, and a corresponding widget-schema control (including `_tablet`/`_mobile` and hover variants) FAILs audit unless `controlsChecked` records the exact control key with a specific reason (WARNING that must be carried into the handoff for user approval); properties not in the mapping table are reported `unmapped` and never pass. Fix FAIL/unmapped findings, rebuild and rerun the audit; `state set --status awaiting_user` later rejects a missing, failed or stale audit. If no gap, do not touch SCSS/build. The shared `front.scss`/`front.css` (`--global`) is only for cross-profile styles with the user's agreement. Do not edit `.tpl` files here; a user-approved theme override (Gate 12) stays inside the selected theme and is recorded in the result.
4. **Record state**: `state set --run <run-id> --slug <slug> --hook <hook> --status built --source-type <type>`. Do not report the section as done and do not call `state approve`; **leo-qa** must run next.

## Feedback / replace flow

- User feedback stays on the active section. Re-open the source, update the spec if visual values changed, update the blueprint keeping the same target/hook and `mode: "replace"` with `targetSectionId = current section id` (or the new id if intentionally re-keying; it must not collide with other sections), re-validate, dry-run, apply. Use fresh `baseContentHash`.
- Replace exactly one section; never rebuild/edit other sections or the profile/params.
- After apply, go to **leo-qa** again and stop for review.

## Result to return

Include: target (profile/hook/content/lang/shop), mode, section id, before/after counts & changed indexes, hashes, backup path, revision id, verification facts (other languages unchanged), asset-build result if any, SCSS audit result (`<run-dir>/scss-audit.json`, status, FAIL/unmapped fixes, WARNING controlsChecked exceptions for user approval), files touched (all inside the selected theme directory, plus workspace artifacts; `.tpl` override path + reason if any), state now `built`. Confirm what was verified vs not (no QA yet). The orchestrator will run QA and write the final handoff to `<run-dir>/handoff.md`.
