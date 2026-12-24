---
name: leo-convert
description: Convert a Figma node or demo site page/section into one verified PrestaShop Leo Elements section with the leo-ui-kit workflow. Use when the user asks to build, convert or clone a UI/section into PrestaShop with Leo Elements/leoelements, sends a Figma node link or demo URL, gives feedback on a section, or approves moving to the next section. Keeps one section per session, default language only, existing profile, explicit product/media gates, stops for user review, and continues across fresh sessions through `state show` + `<run-dir>/handoff.md`.
argument-hint: "<Figma node URL | demo site URL | feedback | approval for next section>"
---

# Leo UI conversion orchestrator

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read these first (or read the matching `SKILL.md` directly if the Skill tool is unavailable):

- `${CLAUDE_PLUGIN_ROOT}/references/contract.md` — hard rules and source priority (**required**; read once and read it again only if it is no longer in your context, e.g. after `/compact` or a summary reset).
- `${CLAUDE_PLUGIN_ROOT}/references/workflow-state.md` — states, gates, handoff (same: read once; re-read only if no longer in context).
- `${CLAUDE_PLUGIN_ROOT}/references/design-sources.md` — shared source rules, then **only** the matching source file: `references/design-sources-figma.md` for a Figma node link, `references/design-sources-demo.md` for a demo site/HTML/image (both only when the user supplies both).

Run commands with `node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" ...` (PowerShell: `node "$env:CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" ...`). If the variable is not available, resolve the loaded plugin path once and keep using it. Each phase skill embeds the exact commands it needs; use `references/cli.md` only as a fallback when a flag you need is not listed in the active skill.

Orchestrator commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state show
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state approve --note "<user's words>"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state clear --reason "<why abandoning>"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup doctor
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime verify --run <run-id>
```

## One section per session

Run each section in a **new session** — do not rely on conversation history from another section or from the previous feedback round. Continuity lives on disk:

- **`state show`** — active section (`runId`, `slug`, `hook`, `status`, `note`, handoff path) or none; closed sections are in history.
- **`<run-dir>/handoff.md`** — the saved handoff report (same content sent to the user at the end of the turn). Read it first when continuing an active section, then only the run files its status needs (`spec.md`, `blueprint.json`, `reference/reference.json`, `qa/qa-report.*`).
- **After approval** — the next session runs `state approve --note "<user's words>"` and starts the next section from the new design source.

If a section is mid-flow (`spec_ready` … `qa_failed`) in a new session, resume from `state show` + `handoff.md` (plus `spec.md`/`blueprint.json`) before acting.

## Start every session

1. **Config + state.**
   - `state show`. If an active section exists, read its `runId`, `slug`, `hook`, `status`, `note` and read `<run-dir>/handoff.md` when it exists (continuation summary from the previous session; `state show` prints the path).
   - Need project config? `setup doctor` (read-only). If `.leo-ui-kit.json` is missing or broken, run **leo-setup** first; never invent paths, URLs, theme or build commands.
2. **Classify the request.**
   - **New design source** (Figma node link, demo URL/page, HTML/image) with no active section, or after explicit approval.
   - **Feedback/fix** on the active section → stay on that section.
   - **Explicit approval** to move on → `state approve --note "<user's words>"` only when the user clearly approves leaving the current `awaiting_user` section.
   - **Question/analysis only** → follow read-only phases and stop before build.
3. **Respect the lock.** While an active section is `spec_ready`, `blueprint_ready`, `built`, `qa_failed` or `awaiting_user`, a new Figma/demo source does **not** start a new section. Finish the current one or ask whether to abandon it (`state clear --reason ...`). Never pass `--allow-new` without the user's explicit switch instruction.
4. Read the project rules that apply (via `config.docsDir`/project `CLAUDE.md`, `AGENTS.md`). Required project docs: element/Section/Column guides before layout settings, widget docs for every widget used, product-template guide for product widgets, slideshow/menu guides when those widgets are used. Project docs + live source/runtime override plugin references.

## Run the phases in order (one section per session)

Use these skills in sequence; read their `SKILL.md` if Skill invocation is unavailable:

1. **leo-setup** — only when config/doctor is missing/broken, or before the first section on a new theme to configure fonts (`_fonts.scss`, Google Fonts `@font-face`) and `:root` variables (`_base_variables.scss`) compiled via `theme.scss` → `theme.css` (contract Gate 13). Writes `.leo-ui-kit.json` only after user confirmation.
2. **leo-preflight** — `runtime snapshot --run <run-id>` (or `--out`) when starting a run or before writing; `runtime verify --run <run-id>` before applying after time has passed. Confirms profile/hook/content, default language, modules, widget registry, templates, menu/slideshow/blog. Read-only.
3. **leo-design-spec** — for the given source:
   - Demo site: capture the baseline (`reference capture`) and analyze it; no hotlinked assets.
   - Figma: open the exact node in the user's open tab and measure it; no API credentials.
   - Whole page: propose the ordered section list and hook mapping, then ask which section this turn covers (one section only).
   - Creates `runs/<run-id>/spec.md`; does not change layout. If the user asked for analysis only, stop here (state `spec_ready`).
4. **leo-blueprint** — maps the spec to Section → Column → widget using live control schemas; resolves product template / new media / module data decisions first; writes and validates `blueprint.json` (state `blueprint_ready`). Present the table/decisions to the user. Stop here if the user asked to plan first or if a blocking decision is unanswered.
5. **leo-build** — reopens the exact source, re-validates against fresh runtime, dry-runs then applies exactly one section. Uses **leo-style-fallback**, **leo-products**, **leo-media**, **leo-module-data** only as required by the blueprint. Sets state `built`; never calls the section finished.
6. **leo-qa** — real frontend/browser QA at the agreed viewports with separate technical and design-fidelity results against the fixed baseline (demo capture or Figma exact-node export image; pixel diff + attribute table, no resizing). FAIL → fix only this section and re-run QA. NOT_VERIFIED (missing baseline, wrong viewport size, missing section, compare viewport not run, layout measurements missing, technical-only) → resolve the blocker and re-run; it cannot become `awaiting_user`. PASS (technical PASS + fidelity PASS + 0 differing pixels = MATCH 100%), PASS_WITHIN_TOLERANCE ("ĐẠT TRONG DUNG SAI": technical PASS + verified layout-only differences <=2 CSS px, never 100%) or PASS_WITH_EXCEPTIONS (only user-approved differences, never 100%) → state `awaiting_user`, report and **STOP**.
7. **leo-docs** — only when the work changed widget/theme behavior or docs need syncing, not for a normal section build.

## Decisions that block apply (ask before writing)

- Product widget: show `products list` results and ask which existing template or whether to create one (**leo-products**); record `decisions.approvedTemplateKeys`; never use `default` or empty `source_pl`.
- New homepage images/videos: explain staging + Shopify Files upload and get explicit confirmation before `media publish --apply` (**leo-media**); verify public URLs; never hotlink the demo or use local/theme paths; existing shop data images (product/brand/category/blog) keep their real shop URLs.
- New menu/slideshow data: show `modules inspect` + plan and confirm before `modules apply --apply` (**leo-module-data**); real randkeys/IDs only; blog content is not fabricated.
- Conflicting Figma/demo sources or ambiguous scope/hook: ask which source governs which aspect, record precedence in `spec.md`, and QA only against that governing baseline.
- Template (`.tpl`) change: if no control/widget/existing theme template can produce the required markup and an override seems unavoidable, explain why and ask before adding it; only override a missing template into the selected theme's override path (contract Gate 12), never edit module `.tpl`.
- Any need to change profile, hook, language or another section: stop and ask; not part of the normal flow.

Use AskUserQuestion when available for genuine choices; otherwise ask a concise numbered question. Do not block on decisions that are already settled in the blueprint/user message. Keep asking only for what cannot be inferred.

## End of turn

After a build/fix+QA turn, write/update the handoff report at `<run-dir>/handoff.md` and send it to the user, using `${CLAUDE_PLUGIN_ROOT}/references/templates/handoff-report.md` (Vietnamese, concise): section/hook/profile/content/run, structure, files + runtime write evidence (backup/revision/hashes), QA result + report path, remaining desktop differences, responsive decisions, unverified items, and the explicit stop awaiting review. Do not start another section in the same turn. The next session continues from `state show` + `<run-dir>/handoff.md`.
