# Workflow state and gates (one section per session)

Track state via CLI: `node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status <status> --source-type demo|figma|mixed`.

## States
1. **spec_ready** — source captured/measured, `spec.md` written; no layout write.
2. **blueprint_ready** — `blueprint.json` validated (`designSource`, `target`, `section`, `decisions`); no layout write.
3. **built** — `section apply --apply` succeeded for 1 section (QA pending).
4. **qa_failed** — QA failed / `NOT_VERIFIED`, or user review requested changes. Stay on this section.
5. **awaiting_user** — requires verified QA (`PASS`, `PASS_WITHIN_TOLERANCE` or `PASS_WITH_EXCEPTIONS`) + fresh passing `scss audit` if SCSS changed. **STOP** and wait.
6. **approved / approved_with_override** — close active section after explicit user approval:
   - Normal (from `awaiting_user`): `state approve --note "<user's words>"`
   - QA override (from `built`/`qa_failed`): `state approve --override-qa --user-message "<verbatim>" [--note "..."]` (records `approved_with_override`, never fakes `approved`).

Active sections are locked against switching unless `--allow-new` is explicitly requested by the user. `state clear --reason "<why>"` abandons an unapproved section.

## Fresh-session continuity
- One section per fresh session (including feedback rounds). Resume via `state show` → `<run-dir>/handoff.md` → only the run files needed for the current status.

## Phase gates
- **Gate 0 (context):** `setup doctor` passes; fresh `runtime snapshot --run <run-id>`; theme fonts/`:root` ready (contract Gate 13).
- **Gate 1 (source):** capture/import immutable baseline (`reference capture`/`import`), scope = 1 section, reopen before editing.
- **Gate 2 (blueprint):** live controls only (`widgets schema --types ... --compact` + `widgets query`), resolve blocking decisions (product template, media upload, module data, `.tpl` override), `validate --blueprint` passes.
- **Gate 3 (build):** dry-run → `--apply` (always validates; `--no-validate` rejected); set `built`. If SCSS changed: `assets build --selector .<class> --run <run-id>` (profile SCSS; `--global`/`--theme` only when needed) → `scss audit --run <run-id>` exit `0`. All shop edits stay in `config.paths.themeDir` (Gate 11–12).
- **Gate 4 (QA):** `qa run` on real frontend/preview against fixed baseline; report technical vs fidelity separately. Exit `0` → review → `awaiting_user`. Exit `2`/`3` → `qa_failed`, fix/resolve blocker and rerun.
- **Gate 5 (stop):** write `<run-dir>/handoff.md`, send Vietnamese summary, **STOP**.

## Ask user before applying
- Product widget template choice (never `default`).
- New homepage media upload (`media publish --apply`).
- New menu/slideshow data (`modules apply --apply`).
- Conflicting sources, ambiguous scope/hook, `.tpl` override (Gate 12), or profile/hook/language/other-section changes.

## Handoff checklist (`<run-dir>/handoff.md`, concise Vietnamese)
1. Section, hook, profile, content key/id, source type, run id.
2. Built tree summary + key control decisions.
3. Files changed (inside selected theme + workspace) + backup/revision/hashes (other sections/languages untouched).
4. QA technical/fidelity status, `match100`/`withinTolerance`, report/diff paths, viewports, interactions, exceptions.
5. Remaining desktop diffs + causes, responsive decisions, unverified items.
6. Explicit stop awaiting user review.
