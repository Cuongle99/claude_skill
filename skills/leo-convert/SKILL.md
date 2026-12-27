---
name: leo-convert
description: Convert a Figma node or demo site page/section into one verified PrestaShop Leo Elements section with the leo-ui-kit workflow. Use when the user asks to build, convert or clone a UI/section into PrestaShop with Leo Elements/leoelements, sends a Figma node link or demo URL, gives feedback on a section, or approves moving to the next section. Keeps one section per session, default language only, existing profile, explicit product/media gates, stops for user review, and continues across fresh sessions through `state show` + `<run-dir>/handoff.md`.
argument-hint: "<Figma node URL | demo site URL | feedback | approval for next section>"
---

# Leo UI conversion orchestrator

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: folder containing `scripts/leo.mjs` (set once if unset).

Read once per session (re-read only after `/compact`): `references/contract.md`, `references/workflow-state.md`, `references/design-sources.md` + only the matching source file (`design-sources-figma.md` or `design-sources-demo.md`). Use `references/cli.md` only as fallback when a flag isn't listed in the active skill.

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state show
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state approve --note "<user's words>"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state approve --override-qa --user-message "<verbatim>" [--note "..."]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state clear --reason "<why>"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup doctor
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime verify --run <run-id>
```

## Session start
1. Run `state show`; if active, read `<run-dir>/handoff.md` and only the run files needed for its status.
2. Run `setup doctor` if config is missing/unverified (use **leo-setup** if broken; never guess paths/theme/URLs/store domain).
3. Classify: new design source (only when unlocked), feedback on active section, explicit approval (`state approve`), or read-only analysis. Respect the active-section lock (never pass `--allow-new` without explicit user instruction).
4. Read relevant project docs (`config.docsDir`, `CLAUDE.md`/`AGENTS.md`); project docs + live runtime win over plugin defaults.

## Phase order (1 section / fresh session)
1. **leo-setup** — only when config is missing/broken or setting up a new theme's fonts/`:root` (Gate 13).
2. **leo-preflight** — `runtime snapshot --run <run-id>` (`runtime verify` before apply). Read-only.
3. **leo-design-spec** — capture/import immutable baseline, analyze target section only, write `spec.md` (`spec_ready`). Whole page → list sections/hooks and ask which single section to build.
4. **leo-blueprint** — live schemas (`--types ... --compact` + `widgets query`), resolve blocking decisions, write & validate `blueprint.json` (`blueprint_ready`).
5. **leo-build** — reopen source, validate, dry-run → apply 1 section (`leo-style-fallback`, `leo-products`, `leo-media`, `leo-module-data` only as needed). Set `built`.
6. **leo-qa** — real frontend QA + fixed baseline comparison. `FAIL`/`NOT_VERIFIED` → fix same section. Verified `PASS`/`PASS_WITHIN_TOLERANCE`/`PASS_WITH_EXCEPTIONS` → `awaiting_user`, write `<run-dir>/handoff.md`, **STOP**.
7. **leo-docs** — only when widget/theme behavior or docs changed.

## Blocking decisions (ask before writing)
- Product template (`leo-products`, never `default`), new homepage media upload (`leo-media` dry-run → confirm `--apply`), new menu/slideshow data (`leo-module-data`), conflicting Figma/demo sources, ambiguous scope/hook, `.tpl` override (Gate 12), or profile/hook/language/other-section changes.

## End of turn
Write/update `<run-dir>/handoff.md` from `references/templates/handoff-report.md` (Vietnamese, concise), send it to the user, and stop for review. Do not start the next section in the same session.
