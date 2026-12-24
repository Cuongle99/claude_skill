# leo-ui-kit

Agent plugin (Claude Code, Codex CLI, Antigravity) + local CLI toolkit for converting **Figma nodes or demo site sections** into verified **PrestaShop Leo Elements** sections.

It packages the conversion workflow and executable checks: runtime preflight, live widget-control schemas, blueprint validation, safe single-section apply with backup/revision and language-scope verification, demo-site reference capture, real-browser QA (screenshots, DOM checks, interaction checks, reference comparison), asset build checks, Product List template verification, homepage media staging/public-URL verification, module data helpers, and documentation audit/sync.

## Requirements

- Node.js **>= 22** (uses built-in `fetch`/`WebSocket` for browser automation; no npm dependencies required).
- PHP CLI available for the PrestaShop shop.
- Chrome or Edge installed for reference capture / QA / optional media upload automation (path configurable; `LEO_BROWSER_BIN`).
- A PrestaShop shop where `leoelements` is installed/enabled (and the relevant Leo modules for menu/slideshow/blog widgets).

## Install / load

This repository is the plugin package: `skills/`, `scripts/`, `references/`, `tests/` and `evals/` live at its root, with one manifest per client:

- `.claude-plugin/plugin.json` — Claude Code plugin
- `.codex-plugin/plugin.json` + `.agents/plugins/marketplace.json` — Codex CLI plugin + marketplace
- `.antigravity-plugin/plugin.json` — Antigravity native plugin

Repository: <https://github.com/Cuongle99/claude_skill>.

### Claude Code

```bash
claude --plugin-dir /path/to/claude_skill
```

It can also be added through your local marketplace/plugin flow as `leo-ui-kit` (`claude plugin update leo-ui-kit@leo-ui-kit-local` refreshes an installed copy).

### Codex CLI

```bash
codex plugin marketplace add Cuongle99/claude_skill        # or a local clone path, e.g. D:\claude_skill
codex plugin add leo-ui-kit@cuongle99-claude-skill
codex plugin list
```

The marketplace name `cuongle99-claude-skill` comes from `.agents/plugins/marketplace.json`; the plugin is installed from the repository root (`.codex-plugin/plugin.json`, `skills/`, `scripts/`, `references/`).

### Antigravity (CLI / IDE)

```bash
agy plugin validate /path/to/claude_skill
agy plugin install /path/to/claude_skill                   # copies to ~/.gemini/config/plugins/leo-ui-kit
agy plugin list
```

`agy plugin install` reads `.antigravity-plugin/plugin.json` and installs the 12 skills plus `scripts/`/`references/` into the global Antigravity plugins folder. `agy plugin import claude` can instead import the plugin installed in Claude Code. After updating the repo, re-run `agy plugin install /path/to/claude_skill` (and `codex plugin add leo-ui-kit@cuongle99-claude-skill` for Codex) to refresh the installed copy.

### Plugin root in any agent

Skill files use `${CLAUDE_PLUGIN_ROOT}` for the plugin root (the folder containing `scripts/leo.mjs`, `references/`, `skills/`). Claude Code sets it automatically. In Codex, Antigravity or another agent, set it once before running skill commands — skill files live at `<root>/skills/<name>/SKILL.md`, so the root is two levels up from the `SKILL.md`:

```bash
# bash
CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"
# PowerShell
$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path
```

The toolkit scripts are plain Node/PHP files and can be run directly without loading the plugin.

## First run in a project

1. From the PrestaShop project root (or any folder inside it), ask Claude to set up the kit or invoke the `leo-setup` skill. Under the hood:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup detect
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup init      # after confirming the facts
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" setup doctor
   ```
   `setup init` writes `.leo-ui-kit.json` in the shop root. It contains paths, URLs, binaries and the asset build command only — **never credentials**.
2. Verify the live runtime (`leo-preflight`):
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot
   ```
3. Start converting with the main skill (`leo-convert`), giving a Figma node link or demo URL:
   > "Dựng section này từ Figma/demo: <URL>" — or invoke `/leo-ui-kit:leo-convert`.

The orchestrator runs: **setup/preflight → design-spec → blueprint → build → QA → handoff/stop**. One section per session, run in a fresh session each time; continuity is persisted through `state show` and the run's `<run-dir>/handoff.md`. The next section starts only after explicit user approval.

## Skills

| Skill | Purpose |
| --- | --- |
| `leo-convert` | Entry/orchestrator: source detection, gates, phase routing, single-section state, handoff stop. |
| `leo-setup` | Detect/config project adapter (`.leo-ui-kit.json`), doctor checks. |
| `leo-preflight` | Read-only runtime inventory + troubleshooting (profiles/hooks/lang/modules/widgets/templates/data). |
| `leo-design-spec` | Figma node or demo site/HTML/image → `spec.md` + reference baseline. |
| `leo-blueprint` | Spec + runtime + live control schemas → validated `blueprint.json`. |
| `leo-build` | Re-open source, dry-run + apply exactly one section, backup/revision, hand to QA. |
| `leo-style-fallback` | Scoped SCSS last resort under a dedicated class, written into the target profile's own SCSS file (`profiles/<profileKey>.scss`) + asset build verification of the compiled profile CSS. |
| `leo-qa` | Real-browser QA: screenshots, styles/overflow/links/images/console/interactions, reference comparison, report + stop gate. |
| `leo-products` | Real Product List templates, user choice, template creation/verification, product widget rules. |
| `leo-media` | Stage new homepage media, upload/register verified public URLs, prevent hotlinks/local runtime paths. |
| `leo-module-data` | Inspect/create menu & slideshow data and bind real randkeys; blog uses real existing data. |
| `leo-docs` | Sync docs after behavior changes, regenerate widget references, audit links/stale paths/secrets. |

Each skill is intentionally short and embeds the exact commands it uses; full rules, design-source handling, state machine and the complete CLI cheatsheet live in `references/`.

## Core safety rules

- Existing profile only — never create/switch profiles; default language (`id_lang`) only — never write other languages.
- One section per session (fresh session per section, continued from `state show` + `<run-dir>/handoff.md`); other sections and order untouched; explicit user approval before the next section.
- Re-open the exact design source (Figma node or immutable demo baseline) immediately before editing.
- Live Edit controls first; SCSS only for verified gaps under a dedicated class, written into the SCSS file of the profile being built (`themes/<theme>/_dev/css/modules/leoelements/views/css/profiles/<profileKey>.scss` → `assets/css/.../profiles/<profileKey>.css`), built via the configured pipeline. The shared `front.scss`/`front.css` (`--global`) is only for cross-profile styles with user agreement.
- All shop file edits stay inside the selected theme directory (`themes/<theme>/`, `config.paths.themeDir`); never edit module/core/other-theme files or built CSS by hand — plugin artifacts stay in the workspace.
- Avoid `.tpl` edits: only override a template the selected theme lacks into its override path inside the theme, only when truly necessary and after user confirmation; never edit module `.tpl` files.
- New homepage images/videos: staging → public file host (e.g. Shopify Files) → verified public URL; no local/theme/demo-hotlink URLs.
- Products: `source="c"`, Home category key from runtime, user-chosen non-`default` Product List template; `source_pl` scope differs for Carousel vs Tabs.
- No raw SQL writes, no sample XML edits, no core/widget PHP changes, no inline CSS/HTML styles.
- No tokens/cookies/credentials in config, docs, logs or reports. External uploads require explicit confirmation.

## CLI

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" --help
```

See [`references/cli.md`](references/cli.md) for every command/flag (fallback reference — each skill already lists the exact commands it needs) and [`references/contract.md`](references/contract.md) for the hard rules. Project-specific docs (`config.docsDir`, `CLAUDE.md`, `AGENTS.md`) take precedence over the plugin's generic references; source and runtime win over stale docs.

## Project config (`.leo-ui-kit.json`)

Generated by `setup init`; facts/commands only:

- `theme`, `shopId`, `baseUrl`, `previewUrlTemplate`, `docsDir`, `workspaceDir`
- `tools.{php,node,browser,browserMode,cdpPort,browserProfileDir}`
- `assets.{scssEntry,outputCss,profileScssEntry,profileOutputCss,fontsScss,baseVariablesScss,themeScssEntry,themeOutputCss,build,profileBuild}` (the build command is project-specific; verify it before relying on SCSS fallback; shared, profile and theme SCSS/output paths must resolve inside the selected theme directory — `assets build` and `setup doctor` refuse paths outside it). `profileScssEntry`/`profileOutputCss` are `{profileKey}` templates (default `profiles/{profileKey}.scss|css` beside `scssEntry`/`outputCss`); `assets build --run <run-id>` / `--profile-key <profileKey>` / `--profile <id>` compiles the target profile's own file, `--global` forces the shared entry; `profileBuild` optionally overrides the profile build command with `{scss}`/`{css}` tokens. `fontsScss`/`baseVariablesScss`/`themeScssEntry`/`themeOutputCss` are auto-detected for the Gate 13 theme fonts (`_fonts.scss`, Google Fonts `@font-face`) and `:root` variables (`_base_variables.scss`) setup before building sections.
- `media.{provider,stagingDir,adminUrl}`
- `qa.{viewports,tolerance}`
- `policies.{themeScopedEdits,tplOverrideInThemeOnly}` (default `true`; describe the theme-scoped edit and `.tpl` override rules)

The workspace defaults to `tmp/leo-ui-kit/` with `runs/<run-id>/` (reference, spec, runtime, blueprint, backups, QA, apply results), `media/manifest.json`, and `state.json`. These artifacts are local; do not commit screenshots, captured URLs, backups or secrets.

## Verification / tests

```bash
# Run from the plugin root (this repository)
node --test tests/*.test.mjs
claude plugin validate .
agy plugin validate .
```

- Unit tests cover the blueprint validator policies (single section, default language, base hash, unknown controls/options, class rules, media URL rules, product template/source/category/scope, module bindings), the QA verdict rules (identical image, 1-pixel diff, wrong viewport, missing baseline, wrong section, Figma desktop-only), PNG pixel diff (no resizing), and utilities.
- `tests/integration.test.mjs` runs read-only CLI checks against a configured PrestaShop repo when explicitly enabled (`LEO_INTEGRATION=1`); it reads `.leo-ui-kit.json` from the project it is run against.
- Live write tests require a **user-designated test content/profile**; never test `section apply --apply` against production content without permission. `section apply` defaults to dry-run, always validates before writing (there is no validation bypass flag), and verifies language scope/read-back.
- QA reports separate technical checks from design fidelity: missing baseline, wrong viewport size or missing section is `NOT_VERIFIED` (exit 3) and cannot become `awaiting_user`; `MATCH 100%` is reported only when every compare viewport has zero differing pixels and technical QA passes. `PASS_WITH_EXCEPTIONS` requires user-approved exceptions and is never 100%.
- Token usage benchmark: [`benchmarks/token-usage/README.md`](benchmarks/token-usage/README.md) holds the baseline measured from real section-run transcripts (tokens per stage, files read, largest outputs, static instruction budget) and the tooling (`analyze.mjs`, `stage-budget.mjs`) to measure a new run.

## Limits / out of scope

- No private Figma API automation or credential storage; Figma analysis uses the node/tab and screenshots the user provides.
- No bypassing demo-site login/robots; protected demos use the user's browser session or supplied files.
- Blog post/category creation is not fabricated by the toolkit; create real editorial content in the module admin.
- Complex mega-menu columns/widgets and advanced slideshow layers may exceed the simple module-data plan format; the tools refuse unsafe overwrites and ask for manual admin work instead.
- Shopify Files upload automation is best-effort (UI/login can change); `media register` + `media verify` are the reliable fallback.
- Applying/QA results do not replace visual review by the user; reports always list remaining deviations and responsive decisions.
