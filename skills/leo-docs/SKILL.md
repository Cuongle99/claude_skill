---
name: leo-docs
description: Keep project and plugin documentation in sync with verified Leo Elements/PrestaShop behavior. Use after changing widget/theme behavior, when documenting a new widget/control or workflow, when docs contain stale theme paths or broken links, or when the user asks to update docs/ai-theme. Verifies claims by code or runtime, regenerates widget references, and never copies secrets.
argument-hint: "[sync <change> | audit | regen]"
---

# Documentation sync and audit

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` only if its content is not already in your context (re-read only after `/compact` or a summary reset) and the project docs map (`config.docsDir`; in this repo `docs/ai-theme/README.md`). Project docs are the business source of truth for this repo; plugin skill/reference files describe the toolkit itself.

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" docs regen
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" docs regen --dry-run
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" docs audit
```

## When to run

Run this skill when you change widget/module/theme behavior, add controls or workflow steps, find docs contradicting verified runtime/code, or the user asks for doc maintenance. A normal section build only uses docs; it does not rewrite them (unless the build revealed a fact that must be corrected and the user agrees).

## 1. Determine scope and evidence

- List exactly what changed (file/function/control/render behavior). For each claim decide whether it is verified by **code** (file + symbol + line as inspected now), by **runtime** (command/snapshot/QA evidence), or still unverified. Never present an unverified statement as confirmed.
- Use the project's mapping: widget/control behavior → `04-widgets.md` + the widget file in `widgets/` (README index too); save/render/data flow → `03-leoelements.md`; theme structure/asset paths → `05-theme.md`; workflow rules → `06-workflow.md`; design analysis → `09-design-analysis.md`; section/column/group controls → `elements/*.md`; image policy → `08-homepage-images.md`.
- Resolve the real theme/paths at runtime. Do not duplicate a whole existing doc into a skill; link to it.

## 2. Update

- Edit the relevant project doc(s) with the Edit tool (minimal, accurate changes). Match the existing language/style (Vietnamese prose + exact technical identifiers). Update tables/indexes and cross-links when adding a widget doc or changing a heading anchor.
- For widget control changes, regenerate widget reference docs using the project generator:
  ```bash
  node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" docs regen
  ```
  (in this repo it runs `docs/ai-theme/generate-widget-reference.mjs`). Review the diff; do not hand-edit generated tables beyond generator output unless a doc explanation section is needed. If the generator is missing, update the relevant generated file carefully and say it was manual.
- When the **plugin toolkit** behavior/commands/references change, update `plugins/leo-ui-kit/README.md`, `CHANGELOG.md`, `references/*` or skill `SKILL.md` in the same change; keep descriptions/triggers accurate and avoid duplicating project rules verbatim.
- Mark verification level explicitly in docs where it matters: "kiểm chứng bằng code" vs "kiểm chứng runtime" vs "chưa xác minh". Update dates/facts that changed.
- Never put tokens, API keys, admin URLs with tokens, cookies, customer data or private design URLs into Markdown. Use generic placeholders.

## 3. Audit

Run:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" docs audit
```

It scans the project docs directory for broken relative links, stale old-theme paths (e.g. `leo_olla_elementor` when the real theme differs) and likely secret patterns. Report issues with file/line. Fix issues in scope of the requested change; for a broad cleanup, summarize the findings and ask before mass-editing unrelated docs. Do not rename slugs/headings without updating links across the docs set.

## 4. Report

Return: files changed, what each changed claim is based on (code/runtime/unverified), generated reference status, audit result before/after, and any remaining stale/unverified docs or checks not run. If no docs change was warranted, say so with the reason.
