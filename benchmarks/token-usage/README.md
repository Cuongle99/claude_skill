# Token usage benchmark — leo-ui-kit

Measurements of what a real section run costs in tokens, and where the tokens go. The goal is to guide token optimization with data instead of character counts.

## Files

| File | Purpose |
| --- | --- |
| `analyze.mjs` | Parses a Claude Code transcript (`.jsonl`), splits it into workflow stages, reports API tokens per stage, files read, largest tool outputs and "context exposure". |
| `stage-budget.mjs` | Static budget: tokens the plugin's own required-reading documents add per stage (current tree vs a git ref, default `a764a94` = v0.4.0). |
| `reports/peakzy-topbar-2026-12-22.{md,json}` | Baseline from the last complete real section run (primary). |
| `reports/olla-product-tabs-2026-12-23.{md,json}` | Cross-check from another real session (two attempts of one section). |
| `reports/stage-budget.md` | Generated output of `stage-budget.mjs`. |

## How to measure

Claude Code stores every session as JSONL under `~/.claude/projects/<encoded-project-path>/<session-id>.jsonl`. Run the analyzer on the session that ran the section:

```bash
node benchmarks/token-usage/analyze.mjs "<session>.jsonl" \
  --top 15 --out reports/<run>.json --md reports/<run>.md
node benchmarks/token-usage/stage-budget.mjs > reports/stage-budget.md
```

What the analyzer does:

- **Tokens** come from the API-reported `usage` on assistant messages, deduplicated by `requestRef` (one API call is stored as several content-block records). Providers differ on `input_tokens` semantics; the analyzer detects it **per model**: `deepseek/*` reports the full prompt in `input_tokens` with `cache_read_input_tokens` as a subset (*inclusive*), while `gpt-6.1-sol` reports `input_tokens` without cache reads (Anthropic-style, *exclusive*). `fresh` = uncached prompt tokens, `cached` = cache reads.
- **Stages** are delimited by the `state set --status <status>` milestones in the transcript (the command result timestamp ends the stage): `design-spec` (before `spec_ready`), `blueprint` (`spec_ready→blueprint_ready`), `build` (`blueprint_ready→built`), `qa` (`built→awaiting_user`), `feedback-fix` (after `awaiting_user`), `fix` (after a fix is re-built).
- **Estimated sizes** use chars/4 for text and `width×height/750` for images (dimensions parsed from the PNG/JPEG header).
- **Context added** = estimated tokens of tool outputs (files, command output, images) plus skill/user text introduced in a stage. It excludes the per-request system prompt/tool baseline.
- **Exposure** = est. tokens × number of later requests in the same context epoch (an epoch ends at `/compact` or a summary restart). It estimates how much prompt traffic one addition keeps costing; it is an upper bound (no selective trimming is modeled).
- **Cost-equivalent** applies Anthropic-style relative weights to the raw traffic: fresh input ×1, cache write ×1.25, cache read ×0.1, output ×5. It is a normalization for comparison, not the bill of the custom endpoint used in these runs.
- Baselines are derived from the **actual transcripts** of completed section runs. Both configured shops were left intact; the active sections are still `awaiting_user`, so no fresh live run was started for this baseline.

## Baseline — primary run

Real section: `topbar` (`displayNav2`, profile 2) on `leo_peakzy_elements`, run `20261222T023856Z-peakzy-home2-nav2-s1`, 2026-12-22 01:32→10:10 UTC, plugin v0.4.0, model `deepseek/deepseek-v4.1-flash-1214-free`.

- **261 API requests** with usage (+12 zero-usage error requests; 14 of them are full-context cache-miss re-ingests that account for 3.24M of the 3.70M fresh tokens).
- **Prompt traffic 63.81M** (3.70M fresh + 60.11M cached); **output 0.27M**; **total traffic 64.08M**; cost-equivalent **11.06M**.
- Prompt size: **31,788 → 483,752** tokens (first → max).
- Context added by reads/commands: tool outputs 178,847 + skill/user text 14,836 = **193,683** est. tokens, including **26 images ≈ 14,378** tokens.

| Stage | Reqs | Prompt total | Share of traffic | Cost-equiv | Avg prompt | Max prompt | Context added | Images |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1. design-spec | 108 | 17,002,325 | 26.7% | 2,580,698 | 157,429 | 257,164 | 111,199 | 13 |
| 2. blueprint | 6 | 1,590,142 | 2.5% | 219,080 | 265,024 | 271,283 | 4,044 | 0 |
| 3. build | 10 | 2,720,710 | 4.3% | 739,081 | 272,071 | 282,972 | 4,483 | 0 |
| 4. qa | 83 | 30,098,451 | 47.1% | 4,366,970 | 362,632 | 430,277 | 37,692 | 13 |
| 5. feedback-fix | 50 | 12,061,655 | 18.9% | 3,015,709 | 241,233 | 483,752 | 35,555 | 0 |
| 6. fix | 4 | 336,414 | 0.5% | 139,061 | 84,104 | 87,662 | 710 | 0 |
| **Total** | **261** | **63,809,697** | | **11,060,599** | | **483,752** | **193,683** | **26** |

Exposure by category (upper bound; share of 64.08M traffic):

| Category | Items | Est. tokens read | Exposure | Share |
| --- | ---: | ---: | ---: | ---: |
| Plugin docs (skills + references) | 12 | 21,752 | 2.12M | 3.3% |
| Shop / workspace files (non-image) | 33 | 32,511 | 1.49M | 2.3% |
| Images (Read of PNG) | 26 reads (24 files) | 14,378 | 1.22M | 1.9% |
| Command outputs not attributed to one file | 246 | 112,617 | 7.33M | 11.4% |
| System prompt / tool baseline (first request × requests) | — | 31,788 × 261 | ~8.3M | ~13% |

Exposure only counts later requests inside the same context epoch, so the rows do not sum to 100% of traffic (the remainder is carried-over history and assistant output).

Top token sinks (details in `reports/peakzy-topbar-2026-12-22.md`):

- `references/contract.md` 2,693 tok → 320k exposure; `references/cli.md` 2,674 → 318k; `leo-convert/SKILL.md` 2,411 → 289k; `references/workflow-state.md` 1,796 → 214k; `leo-design-spec/SKILL.md` 1,741 → 198k; `leo-blueprint/SKILL.md` 2,482 → 159k; `leo-preflight/SKILL.md` 1,327 → 151k; `leo-build/SKILL.md` 1,888 → 121k; `leo-qa/SKILL.md` 1,860 → 119k.
- Whole-page screenshots read with Read: `desktop-full.png` (1920×1080, 2,765 tok → 304k exposure), `desktop-section-00.png` (2,509 → 263k), 26 images in total (QA stage alone: 13 images).
- Ad-hoc `node -e` dumps of run artifacts: 5,327-tok and 3,840-tok outputs at 02:24/02:34 (→ 304k/165k exposure), a 4,047-tok QA JSON dump at 05:29 (→ 360k), a 4,422-tok `grep` output (→ 102k), a 2,701-tok custom `probe.mjs` dump.
- Large files read: `spec.md` (15.7KB, 3,270 tok), `blueprint.json` (3 reads), `_fonts.scss` + `theme.css` (2,472 tok), widget PHP source (`currency-selector.php`, 2,133 tok), `REPORT`/JSON artifacts scanned with `node -e` dumps rather than the CLI summaries.

## Cross-check — second real session

`shop-by-product-title-home2-new` on `leo_olla_elementor`, 2026-12-23 02:41→04:11 UTC, plugin v0.4.0, 193 rated requests, two attempts in one session (abandoned replace → new appended section):

- Prompt 28.62M (382k fresh + 28.24M cached), output 36,478, traffic 28.66M, cost-equivalent 3.39M; prompt 32,666 → 255,924.
- Context added 268,792 tokens, including **18 images ≈ 31,798 tokens** (1.77k avg).
- design-spec 117 requests / 12.3M (43% of traffic); the repeated `qa-fix`/`qa`/`build` cycles (53 requests) carried a 190k–256k context and 4–5 QA executions (partial viewports).
- Re-reads and whole-artifact reads in this session: `REFERENCE-REPORT.md` read whole once (7,604 tok → 1.22M exposure); `widgets-schema.json` read 8 times (6,816 tok total → 735k); `product-tab-schema.json` read 7 times (5,654 tok → 483k); `contract.md` and `cli.md` read twice each (≈986k/979k exposure); the same 1920×1413 baseline screenshot read 4 times (3,618 tok each, exposure 579k on the first read alone); `runtime.json` read in pieces 3 times.

Same pattern: prompt re-sends over many requests dominate; images, large JSON reads and re-reads inflate the context that every later request pays for.

## Static instruction budget

`stage-budget.mjs` (base demo path, files counted once per session):

| Stage | Current | v0.4.0 |
| --- | ---: | ---: |
| 1. design-spec (orchestrator + preflight + design-spec) | 17,536 | 12,114 |
| 2. blueprint | 5,574 | 5,783 |
| 3. build | 2,666 | 1,858 |
| 4. qa + handoff (exit 0 path) | 4,661 | 2,318 |
| **Total** | **30,437** | **22,073** |

QA is counted on the clean-exit path: `references/qa-verification.md` (+3,309) is read only when `qa run` exits non-zero or when writing checks/exceptions (`--checks` / `--exceptions`). Compared with v0.4.0, the base read is +8.4k tokens: `cli.md` was dropped from the required list (−2,608) and `references/blueprint-conventions.md` was split so widget-specific rules live in `references/widgets/<widget>.md` (63–231 tokens each, read only for widget types in the plan); the growth comes from `blueprint-conventions.md` (+2,304 shared), `contract.md` (+1,128), `leo-design-spec/SKILL.md` (+1,591), `leo-qa/SKILL.md` (+1,812), `workflow-state.md` (+941), `leo-build/SKILL.md` (+808), `design-sources-demo.md` (+780), `leo-preflight/SKILL.md` (+605), handoff template (+531), `leo-convert/SKILL.md` (+474), schema (+419), partly offset by `leo-blueprint/SKILL.md` (−324) and `design-sources.md` (−232). The embedded targeted-extraction commands added ~700 tokens of instructions; they replace whole-file reads of 13–74 KB JSON artifacts. The fresh-session continuity rule added ~900 tokens of instructions but removes carrying a 480k-token context into the next section. Optional skills add: products 2,817, module-data 2,933, style-fallback 2,396, media 1,800; per-widget files add 63–231 each only when that widget is used.

## Artifact sizes on disk (why "read the JSON" is a trap)

Measured on the real runs (`tmp/leo-ui-kit/runs/...`):

| Artifact | Size | Est. tokens |
| --- | ---: | ---: |
| `widgets-schema.json` | 1.16 MB | ~290k |
| `reference.json` | 13–146 KB | 3–36k |
| `qa-report.json` | 5–95 KB | 1.4–24k |
| `runtime.json` | 35–74 KB | 9–18.5k |
| `blueprint.json` | 8–34 KB | 2–8.5k |
| `spec.md` | 1.8–15.7 KB | 0.5–4k |
| `REFERENCE-REPORT.md` | 2.5–33 KB | 0.6–8.3k |
| CLI `runtime snapshot` summary | 1.3 KB | ~0.3k |
| CLI `reference analyze` (one section) | 0.3–2.3 KB | <0.6k |
| CLI `qa report` summary | 1–5.5 KB | up to ~1.4k |

Current skills still say "Read `reference.json` / `REFERENCE-REPORT.md`", "Read the output/JSON (`runs/<run-id>/runtime.json`)", "Read `qa-report.json`" and `leo-qa` tells the agent to view reference + live + diff + full screenshots at every viewport. An agent that follows those literally loads 10–30k tokens it rarely needs, and those tokens are re-sent on every following request.

## Findings

1. **Context re-send is the cost, not instruction length.** 94% of prompt traffic is cached re-sends over 261 requests (avg 244k prompt/request). Cutting 3k tokens of docs saves ~0.3–0.7M traffic; halving context growth or cutting 40% of requests saves 20M+. Also, 14 cache-miss requests re-sent 3.24M fresh tokens — larger context makes cache misses proportionally worse.
2. **QA is the most expensive stage** (47% traffic, 40% cost-equiv): it starts with ~270k inherited context, runs 83 requests, and reads 13 images. **design-spec** is second (27%, 108 requests): lots of small exploration commands plus 13 images. **feedback-fix** reaches the largest prompt (484k) and 27% of cost-equiv with only 50 requests.
3. **Images are heavy and sticky.** A 1920×1080 PNG ≈ 2.76k tokens; 26 images ≈ 14.4k added tokens but ≈ 1.2M exposure. QA reading reference + live + diff + full screenshots at 3 viewports is the single largest avoidable read in the QA stage.
4. **Whole-artifact JSON reads are the biggest avoidable single reads** (`reference.json` 30k chars, `qa-report.json` 16–62KB, `runtime.json` 35–74KB, `widgets-schema.json` 1.16MB). The CLIs already print compact summaries (`runtime snapshot`, `reference analyze`, `qa report`), and specific fields can be queried with `node -e`.
5. **Request count is driven by small ad-hoc probes**: 246 Bash calls, many one-off `node -e`/`grep`/custom `probe.mjs` runs, and partial QA re-runs. These add few tokens per call but keep the loop alive at 250k+ context.

## Optimization status

Applied:

- **Fresh session per section (state show + handoff report)**: `leo-convert`, `workflow-state.md`, `contract.md` Gate 3, `leo-qa` and the handoff template now require one section per fresh session — never carry conversation history across sections or feedback rounds. Continuity is persisted on disk: `state show` prints the active section's run id and handoff path; the handoff report is written to `<run-dir>/handoff.md` (and sent); the next session resumes from `state show` + `<run-dir>/handoff.md` (+ only the run files its status needs). `state show` now prints `Handoff: <path> (exists|not written yet)`, and `workspacePaths`/`run.json` carry the `handoff` path. This removes the baseline's 480k-token carry-over into the next section / feedback round (12.1M prompt tokens, 19% of traffic).
- **`leo-blueprint`**: removed `widgets schema --all`; dump only the planned widget types with `--types` (never the whole registry).
- **`references/blueprint-conventions.md` split**: shared conventions stay there; widget-specific rules (product binding/quirks, `LeoBlockCarousel`, `LeoAjaxSearch`, `LeoBootstrapmenu`, `shopping-cart`, `sign-in`) moved to `references/widgets/<widget>.md`; `leo-blueprint` reads only the widget files for widget types in the plan (blueprint stage 5,911 → 5,574 tokens).
- **Contract / workflow-state read-once rule**: every skill now says to read `contract.md` and `workflow-state.md` only if their content is not already in context (re-read only after `/compact` or a summary reset). This replaces the looser "if not already read in this session" (wrong after compaction drops it from context) and adds the same condition to `workflow-state.md`, which several skills previously required unconditionally.
- **`leo-qa`**: read `references/qa-verification.md` only when `qa run` exits non-zero or when writing `--checks` / `--exceptions`; the clean-exit rules are inline in `SKILL.md`.
- **Summary-first + targeted extraction** for the three large run artifacts (`contract.md` "Artifact conventions" carries the global rule):
  - `leo-preflight`: report from the `runtime snapshot` summary; query only profiles/contents/editable widgets or one content's sections + language rows from `runtime.json` (embedded `node -e` projections).
  - `leo-design-spec` / `leo-build`: overview via `reference analyze --viewport` (or an all-viewports `node -e` projection), detail only for the target section via `reference analyze --section <index> --json`; never read `reference.json` or a 30 KB+ `REFERENCE-REPORT.md` whole.
  - `leo-qa`: use `qa run` / `qa report` output as the summary; extract only needed fields (blockers, accepted exceptions, per-viewport pixel/layout, failed attribute rows) from `qa-report.json`.

Still open:

1. **QA image discipline**: read `compare/<vp>-diff.png` first; open `compare/<vp>-live.png` only when the diff is non-zero or visual judgment is needed; the reference image was already reviewed in design-spec; full-page PNGs only when diagnosing; crop/zoom instead of full-page captures.
2. **Read-once per session** for skill/reference docs and screenshots (the olla session re-read `contract.md`/`cli.md` twice and the same baseline screenshot 4 times).
3. **Fewer requests in design-spec and QA**: one comprehensive command instead of many small probes; a single QA invocation with all viewports + `--checks` instead of partial re-runs; rely on the CLI summaries / QA attribute table before writing custom probes.
4. **Instruction budget**: trim/merge the largest still-required docs (`contract.md` 3.7k, `leo-design-spec/SKILL.md` 3.3k, `workflow-state.md` 2.7k, `leo-qa/SKILL.md` 3.6k, `leo-convert/SKILL.md` 2.6k, `blueprint-conventions.md` 2.3k). Keep `cli.md` fallback-only and `qa-verification.md` conditional.

## Measuring the next change

After applying an optimization, run a real section with the updated plugin and analyze its transcript:

```bash
node benchmarks/token-usage/analyze.mjs "<new-session>.jsonl" --top 15 --out reports/<run>.json --md reports/<run>.md
```

Compare per-stage requests, max prompt, context added and image count against the table above. Treat `analyze.mjs` numbers as directional: transcripts come from a custom endpoint, include agent-side debugging, and the estimate formulas (chars/4, image tokens) are approximate.
