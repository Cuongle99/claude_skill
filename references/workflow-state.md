# Workflow state and gates (one section per turn)

`leo-convert` owns this state machine. Use the CLI to record it so later turns can see it:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status spec_ready --source-type demo|figma|mixed
```

States:

1. **spec_ready** — source captured/measured; `spec.md` written; no layout write. Product/media/module decisions are listed.
2. **blueprint_ready** — `blueprint.json` written with exact target, section, controls, decisions; `validate` passes. Still no layout write.
3. **built** — `section apply --apply` succeeded for exactly one section, or a feedback edit was applied. QA is not done yet.
4. **qa_failed** — `qa run` found issues or the user's review found a mismatch. Stay on this section; fix and return to `built`.
5. **awaiting_user** — QA done; report deviations, responsive decisions and evidence; **STOP**. `state set --status awaiting_user`.
6. **approved** — only after the user explicitly says to proceed/next. Run `state approve --note "<what the user said>"`; this closes the active section and unlocks the next design source.

Commands block accidental section switching: while an active section is `built`, `qa_failed` or `awaiting_user`, `state set` with a different run/slug fails unless `--allow-new` is passed. Only pass `--allow-new` when the user explicitly told you to switch/abandon the current section; record why in `--note`. `state clear --reason "<why>"` abandons an active section with a recorded reason.

## Phase gates (do not skip)

- **Gate 0 — context.** Config must exist and `setup doctor` must pass for anything that needs the shop. Missing config → run `leo-setup` flow; never guess paths, theme, URLs or build commands. Verify the user-designated profile/hook/content/default language with a fresh `runtime snapshot` (or `runtime verify`); save to the run. Before building the first section on a new theme, also verify/setup theme fonts (`_fonts.scss`, Google Fonts `@font-face`) and `:root` variables (`_base_variables.scss`) against the design source and recompile `theme.scss` → `theme.css` (contract Gate 13).
- **Gate 1 — source.** Figma node opened and measured, or demo baseline captured and analyzed, or provided HTML/image imported. Scope is one section (if whole page, list sections/hooks and ask the user which one this turn covers). Re-open the source before any edit. No write before this.
- **Gate 2 — blueprint.** Build the section only from runtime schema controls. Ask the user for any blocking decision (product template, new media upload, module data creation, conflicting sources, missing content). If the design cannot be produced by any widget/control and would need a `.tpl` edit, treat it as a blocking decision: explain why and ask the user; a theme override is only allowed when the selected theme lacks that template, is truly necessary and stays inside `config.paths.themeDir` (contract Gate 12). `validate --blueprint ...` must pass and the blueprint must include fresh runtime hashes. Present the Section → Column → widget plan (and style table) before deploying.
- **Gate 3 — build.** `section apply --plan <blueprint.json>` dry-run first; inspect target, count change, changed index and hashes. Then `--apply` (the user's request to build this section counts as go; blocking decisions must already be answered). Never bypass with SQL/editor-only hand edits. `section apply` always validates first — there is no bypass flag (`--no-validate` is rejected); fix validation errors in the blueprint instead of skipping them. After apply, run `state set --status built`. Run `assets build --selector .<class> --run <run-id>` only if SCSS changed — it compiles the target profile's own `profiles/<profile_key>.scss` (resolved from the blueprint; `--global` only for cross-profile styles). All file edits (SCSS, theme assets, template overrides) stay inside the selected theme directory (`config.paths.themeDir`) — contract Gate 11; `.tpl` files only per Gate 12. Hand off to QA; do not say "done".
- **Gate 4 — QA.** `qa run` on the real frontend/preview (not only the editor iframe) at the agreed viewports. For each viewport include screenshots, section probe, reference comparison (when applicable), link/asset/overflow checks, console diagnostics and interaction checks. If FAIL: fix only this section (re-open source if visual values change, update blueprint, `validate` + dry-run + apply), then QA again. Do not move on.
- **Gate 5 — stop.** On PASS (or when only accepted deviations remain), record `awaiting_user`, send the handoff report, and stop. User approval is explicit words to proceed/move on; silence or "ok" on an unrelated point is not approval. Then `state approve`. Feedback without approval means stay on the same section.

## When to ask the user (before applying)

- Product widget: present the real templates from `products list` (name, key, `.tpl` existence, shop activation, usage/preview) and ask which one to use or whether to create a new one. For Tabs, ask per distinct card style/tab; same card can share one choice. Never treat `default` as an option.
- New homepage images: confirm the upload plan (`media publish --manifest ... --apply`); uploading to an external file host is outward-facing. If the user pre-uploaded, ask for URLs and use `media register` + `media verify`; do not skip verification.
- Module data: confirm creating a new menu/slideshow group/slides after showing the plan. Never overwrite an existing group/title/randkey.
- Conflicting design sources, ambiguous scope (multiple plausible sections/hooks), missing shop data, or a property that requires SCSS: explain and ask/decide transparently. SCSS gaps listed in the blueprint do not need a question if the fallback is clearly scoped and justified.
- Template (`.tpl`) change: first look for a control/widget/existing theme template; do not edit `.tpl` for styling. If truly unavoidable, explain why, ask the user, and only override a missing template into the selected theme's override path (never the module original or another theme); record the path and reason in the blueprint/decisions and handoff report (contract Gate 12).
- Any need to change the target profile, hook, language or another section: stop and ask; these are outside the normal flow and must not be done automatically.

## Handoff report (end of every build/fix turn)

Keep it concise, in Vietnamese unless the user writes otherwise:

1. Section + hook + profile + content key/id; source type and scope; run id.
2. What was built (Section → Column → widget summary) and control decisions that matter.
3. Files changed (SCSS/assets/theme override if any — all inside the selected theme directory; + workspace artifacts) and runtime writes (backup path, revision id, hashes); confirmation that other sections/languages were untouched (from apply result); for a `.tpl` override, its path inside the selected theme and why it was necessary.
4. QA result: PASS/FAIL, linked report path(s), viewports tested, interaction checks run.
5. Remaining desktop differences from the design source, with cause/impact; responsive decisions made for tablet/mobile; anything not verified.
6. Explicit stop: waiting for user review; next design source only after approval.

Never claim identical/pixel-perfect while differences remain. QA PASS means automated checks/reference comparisons passed, not that the user approved.
