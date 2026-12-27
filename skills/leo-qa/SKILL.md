---
name: leo-qa
description: Verify the active PrestaShop Leo Elements section on the real frontend across desktop/tablet/mobile with separate technical QA (overflow/images/links/interactions) and design-fidelity comparison against a fixed baseline (demo capture or Figma exact-node export image, pixel diff + attribute table). Missing baseline, wrong viewport size or missing section is NOT VERIFIED — never a pass. Use after building/fixing one section, before reporting or stopping for user review. Fails and loops back to the same section; never starts the next section.
argument-hint: "<run-id> [--selector <css> | --section-id <id>] [--reference <reference.json> --ref-section <n>] [--exceptions <file>]"
---

# Section QA and handoff gate

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: folder containing `scripts/leo.mjs` (set once if unset).

Read `references/design-sources.md` + only the matching source file (`design-sources-figma.md` or `design-sources-demo.md`), `references/templates/handoff-report.md`, and `contract.md`/`workflow-state.md` only if not in context. Read `references/qa-verification.md` **only** on non-zero exit code (`2`/`3`/`1`) or when writing `--checks`/`--exceptions`.

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" qa run --run <run-id> --section-id <id> --viewports desktop=1920x1080,tablet=768x1024,mobile=390x844 --reference "<baseline>/reference.json" --ref-section <n> [--checks "<run-dir>/qa-checks.json"] [--exceptions "<run-dir>/qa-exceptions.json"] [--allow-placeholder-links] [--overlay] [--profile <id> | --url <url>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" qa report --report "<run-dir>/qa/qa-report.json" [--section summary|issues|blockers|warnings|exceptions]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" scss audit --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" state set --run <run-id> --slug <slug> --hook <hook> --status qa_failed|awaiting_user --source-type <type>
```

QA tests the **active section only** and produces separate **Technical QA** (section found, broken images, bad links, overflow, console/HTTP, interactions) and **Design fidelity** (pixel diff + attribute table, no resizing). Verdicts: `PASS` (`match100: true`, 0 diff px), `PASS_WITHIN_TOLERANCE` (ĐẠT TRONG DUNG SAI, layout-only ≤2 CSS px, never 100%), `PASS_WITH_EXCEPTIONS` (user-approved only, never 100%), `FAIL`, `NOT_VERIFIED` (missing baseline / wrong viewport / missing section / overlay / technical-only).

## 1. Prepare & run (1 batched invocation)
- Confirm `apply-result.json` exists and (if SCSS changed) `assets build` + `scss audit --run <run-id>` passed on the latest build.
- Run **one** `qa run` covering all viewports + `--checks` (avoid partial viewport re-runs). Match baseline sizes exactly; use `blueprint.designSource.compareViewports`/`responsiveOnlyViewports`.
- Flags for known edge cases:
  - `--allow-placeholder-links`: only for user-approved `#`/`#!` links (unsafe `javascript:` stays blocked).
  - `--overlay`: transparent sections overlapping another section (e.g. hero-overlay header) — skips bitmap diff and reports `overlay_background_not_comparable`.
  - Shop-specific module link noise belongs in `.leo-ui-kit.json` `qa.ignoreLinkSelectors` (never hardcoded in the plugin).

**Exit codes:** `0` = verified pass/tolerance/exceptions · `2` = FAIL · `3` = NOT_VERIFIED · `1` = tool error. Read `references/qa-verification.md` only on non-zero exit or when authoring checks/exceptions.

## 2. Review (diff-first, token-safe)
- **Image discipline:** open `compare/<vp>-diff.png` **first**; open `compare/<vp>-live.png` only when diff > 0 or visual review is needed. Do **not** re-read baseline screenshots already inspected in `leo-design-spec`. Open `<vp>-full.png` only when diagnosing global overflow/placement.
- **JSON discipline:** never `Read` whole `qa-report.json` (100–383 KB). Use `qa report --report <path> --section summary|issues|blockers|warnings|exceptions`.
- Check: broken images/alt, real links (no hotlinks/local/Figma), overflow across breakpoints (`1400/1280/1024/992/991/767/375/320`, 320px carousel slides), header action alignment (±1px), `baseline_scrollbar_mismatch` warning (`1905` vs `1920`), default language, interactions, console/HTTP errors.
- **Exceptions (ask first, wait, then write):** list each proposed exception in chat (viewport, code, property/text, region, diff px, cause) and wait for explicit user reply before creating `<run-dir>/qa-exceptions.json` (`approvedBy: "user"`, verbatim `userMessage`; `pixel_diff` needs `region` + `maxDiffPixels`, area ≤50%, never size mismatch).
- Outcomes: `FAIL`/`NOT_VERIFIED` → `state set --status qa_failed`, fix same section via **leo-build**, rerun QA. Verified `PASS`/`PASS_WITHIN_TOLERANCE`/`PASS_WITH_EXCEPTIONS` → proceed to step 3.

## 3. Stop for review
1. `state set --run <run-id> --slug <slug> --hook <hook> --status awaiting_user --source-type <type>` (rejects unverified QA or missing/failed/stale `scss audit`). Note: if the user explicitly approves overriding a `qa_failed` section, the next session uses `state approve --override-qa --user-message "<verbatim>"` (never `state clear`).
2. Write `<run-dir>/handoff.md` from `references/templates/handoff-report.md` (Vietnamese, concise: target/run, built tree, files + apply evidence, technical/fidelity/match100/withinTolerance, report + diff paths, remaining diffs + exceptions w/ verbatim `userMessage`, responsive decisions, interactions, SCSS audit status/warnings, explicit stop awaiting review). Never start the next section.
