---
name: leo-preflight
description: Read-only runtime audit for PrestaShop Leo Elements before building a section or when diagnosing why a layout/section is missing or wrong. Use to confirm the existing profile, hook-to-content mapping, default language, section list, modules, registered widgets, Product List templates, menu/slideshow/blog data, or cache/profile/theme causes. Never modifies data.
argument-hint: "[snapshot --profile <id> --run <run-id> | verify --run <run-id> | troubleshoot <symptom>]"
---

# Runtime preflight (read-only)

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` and `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md` only if their content is not already in your context (re-read only after `/compact` or a summary reset).

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup doctor
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --out <file> [--profile <id>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime verify --run <run-id> [--profile <id>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime verify --snapshot <file>
```

This skill **never** writes layouts, profiles, config or module data. If a fix is needed, report findings and hand off to the relevant build/data skill with the proper plan.

## Fresh inventory

1. Run `setup doctor` if config may be stale.
2. Snapshot:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id>
   ```
   or `--out <file>` when no run exists yet, or `--profile <id>` when the user designated a non-active profile (preview profile). Use the real profile id the user named; do not activate it.
3. Start from the **summary printed by the command**; do **not** `Read` the whole `runs/<run-id>/runtime.json` (35–74 KB). Query only what the summary lacks, e.g.:
   ```bash
   # profiles (flags, hooks, warnings) + contents summary + editable=false widgets + modules + template usage
   node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); console.log(JSON.stringify({profiles:r.profiles.map(p=>({id:p.id,name:p.name,profileKey:p.profileKey,active:p.active,activeTablet:p.activeTablet,activeMobile:p.activeMobile,hooks:Object.fromEntries(Object.entries(p.hooks||{}).map(([h,m])=>[h,{contentId:m.contentId,contentKey:m.contentKey,existsInShop:m.existsInShop}])),warnings:p.warnings})),contents:r.contents.map(c=>({id:c.id,hook:c.hook,contentKey:c.contentKey,active:c.active,shopActive:c.shopActive,hasTargetLanguageContent:c.hasTargetLanguageContent,jsonValid:c.jsonValid,sectionCount:c.sectionCount,contentHash:c.contentHash})),widgetsError:r.widgets.error,widgetsNotEditable:r.widgets.types.filter(t=>t.editable===false).map(t=>t.name),modules:r.modules,templates:r.productListTemplates.map(t=>({plistKey:t.plistKey,name:t.name,shopActive:t.shopActive,themeTplExists:t.themeTemplate?.exists,used:(t.usage||[]).length}))},null,1))' "<run-dir>/runtime.json"

   # target content: ordered sections + language rows/hashes
   node -e 'const r=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); const c=r.contents.find(x=>x.id===Number(process.argv[2])); console.log(JSON.stringify({id:c.id,hook:c.hook,contentKey:c.contentKey,contentHash:c.contentHash,sections:c.sections,languageRows:c.languageRows},null,1))' "<run-dir>/runtime.json" <contentId>
   ```
   Report from the summary + extracted fields:
   - **shop/theme/version/baseUrl**, **default language id** and whether the selected language is default;
   - **profiles** with desktop/tablet/mobile active flags; the profile you will target (existing only); its **hook → contentKey → contentId** mapping; warnings about mismatched position/profile params;
   - for the target content: valid JSON, section count, ordered section ids/classes/titles/widget types/column sizes, content hash, and language rows/hashes (verify other languages exist/unchanged); note if a fresh starter hook row is empty (`""`, 0 chars, `INVALID JSON`) so **leo-build** initializes it to `"[]"` via `LeoElementsContentsModel` before validating/appending;
   - **modules** relevant to Leo and their active/version state;
   - **widget registry**: registered count, registry error if any, editable=false widgets (license) — do not rely on files alone;
   - **Product List templates**: `plist_key`, name, theme `.tpl` existence for the real theme, shopActive, usage references;
   - **Home category option key** (`homeCategory.optionKey`) and name;
   - **menu/slideshow/blog** groups/categories and counts.
4. Include the snapshot hash (`snapshotHash`) and file path; the blueprint must use the matching content hash.

## Verify before writing

Before `section apply --apply` after time has passed (other edits, another session), run:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime verify --run <run-id> --profile <profile-id-if-needed>
```

- Exit 0 = matches. Exit 2 = stale: show the changed paths. Do not apply a blueprint whose `baseContentHash` no longer matches; regenerate/update the target from the fresh snapshot only if the change is unrelated to the target section and the user still wants this section. If the target content/section changed unexpectedly (another person/session), stop and ask.
- Save a fresh snapshot after edits/QA start if you need current hashes.

## Troubleshoot mode (no writes)

Given a symptom (section not showing, wrong order, stale CSS, profile wrong, missing product cards, menu/slider empty), gather evidence in this order:

1. **Profile/hook**: is the expected profile actually active for the viewport (desktop/tablet/mobile flags), does its position map the hook to the expected content key/id, is content active for the shop, and is the frontend preview using the intended profile? Do not change profile flags.
2. **Language/shop**: default `id_lang`, content exists for that lang, shop association row exists/active.
3. **Content integrity**: JSON valid, top-level sections present, expected section id/order; content hash vs snapshot.
4. **Modules/widgets**: module active, widget registered/editable (license), module data exists (randkey/ID/template). Product cards: template key, theme `.tpl` exists, shop active, source `c`, Home key; remember ProductTab silently falls back when its `.tpl` is missing.
5. **Cache/assets**: module cache (`leoelements_meta` CSS cache for content+lang), Smarty/PrestaShop cache, built CSS/SCSS entry path, browser cache. Clearing caches is a separate, user-confirmed action when appropriate; this skill only diagnoses.
6. **Theme/template overrides**: real theme path, template overrides, front-end console errors.

Return ranked likely causes with exact evidence and the smallest safe next step; do not claim a cause without checking runtime/source.

## Hand-off

State what you verified (with snapshot hash, ids, file paths) and what you did not verify. Never claim a section is built/fixed from this skill.
