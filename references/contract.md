# Conversion contract — non-negotiables

Applies to every skill. Project docs + live runtime win over generic plugin references; log conflicts instead of guessing.

## Source priority & design truth
1. User's current instruction.
2. Project rules/docs (`CLAUDE.md`, `AGENTS.md`, `config.docsDir`) and `.leo-ui-kit.json`.
3. Live PrestaShop source, modules and DB via `leo-ui-kit` tools.
4. Generic plugin references (old reports/`tmp` scripts are historical only; resolve theme/paths from config/runtime).

- **Measured values win:** values measured from demo/Figma at the exact viewport override reference defaults. Propose values only when the source has none for that viewport, labeled `PROPOSAL` in `spec.md`.

## Terms
- **Design source**: Figma node link, demo URL/HTML/image, or explicit mix.
- **Section**: one top-level `section → columns → widgets` node in a Leo Elements hook content.
- **Blueprint**: `blueprint.json` (1 section + target + decisions); only input accepted by `section apply`.
- **Workspace**: `<workspaceDir>/runs/<run-id>/` and `<workspaceDir>/state.json`.
- **Selected theme**: `themes/<config.theme>/` (`config.paths.themeDir`).

## Hard gates (never bypass)
1. **Existing profile only.** Never create, rename, activate/deactivate or change profile hooks/params.
2. **Default language only.** Write/verify only `runtime.language.defaultId`; never duplicate or edit other languages.
3. **One section per session.** Build/replace 1 section in a fresh session. Persist continuity in `state.json` (`state show`) + `<run-dir>/handoff.md`. Stop after QA; start next section only after explicit approval (`state approve`).
4. **Re-open source before editing.** Reopen exact Figma node or immutable demo baseline before implementing/fixing.
5. **Controls first, profile SCSS last.** Use Live Edit controls first. For verified gaps only: dot-free class in `css_classes`/`_css_classes`, scoped SCSS in `profiles/<profile_key>.scss` (compiled via `assets build --selector .<class> --run <run-id>`); shared `front.scss` (`--global`) only for cross-profile styles with user confirmation. No inline CSS or hand-edited built CSS.
6. **New homepage media → staging → public CDN.** Stage under `config.media.stagingDir`, upload after confirmation (`media publish --apply` or `media register`), use verified public URL only. Keep existing product/brand/category/blog images on real shop URLs. No hotlinks, local/theme/admin URLs.
7. **Products / Tabs.** Always `source="c"` + runtime Home category key. List real templates (`products list`), get explicit user choice in `decisions.approvedTemplateKeys`. Never use `default`/empty `source_pl`. Carousel: `source_pl` at widget; Tabs: `source`/`category`/`source_pl` per `items[]`.
8. **Real module data only.** Use runtime/created randkeys/IDs (`modules apply`). `LeoSlideshow` uses `source__desktop/tablet/mobile`. Ask before multi-language rows.
9. **No SQL/XML/direct DB writes.** Change layouts only via validated `section apply` (`--no-validate` rejected). Never edit widget/core PHP or module `.tpl`.
10. **No secrets.** Never write tokens, cookies, API keys or signed/admin URLs with tokens into config, plugin, docs, logs or git.
11. **Edits stay inside selected theme (`config.paths.themeDir`).** Outside writes allowed only for plugin workspace/staging/media manifest.
12. **`.tpl` overrides are last resort.** Ask user first; only override into `themes/<theme>/modules/...` when missing/unavoidable; never edit module originals or other themes; record path + reason.
13. **Fonts & `:root` setup.** Before building on a new theme, map design fonts to Google Fonts `@font-face` (`_fonts.scss`, check `wdth` axes, keep subsets/icon fonts, HTTP 200) and tokens to `_base_variables.scss`; compile `theme.scss` → `theme.css` via `assets build --theme`.

## Evidence & honesty
- Separate **technical QA** and **design fidelity** (pixel diff + attribute table against fixed baseline, no resizing). Missing baseline, wrong viewport or missing section = `NOT_VERIFIED` (never `PASS`/`awaiting_user`).
- `MATCH 100%` requires `PASS` + `match100: true` (0 absolute differing pixels at threshold 0). Layout tolerance is capped at **2 CSS px** (`PASS_WITHIN_TOLERANCE` / "ĐẠT TRONG DUNG SAI", never 100%). User-approved exceptions → `PASS_WITH_EXCEPTIONS` (never 100%).
- Never claim identical/100% while any difference remains; report skipped checks and failures honestly. Dry-run ≠ apply ≠ QA ≠ approval.

## Artifact & token hygiene
- Read CLI summaries first (`runtime snapshot`, `reference analyze`, `widgets query`, `scss audit`, `qa run`/`qa report --section`). Never `Read` whole `widgets-schema.json`, `reference.json`, `runtime.json`, `scss-audit.json`, `qa-report.json` or `REFERENCE-REPORT.md`.
- Keep `.leo-ui-kit.json` theme-agnostic: put shop-specific `media.storeDomain`, `qa.ignoreLinkSelectors` and `scssAudit.innerDomClasses` in each project's config, never in plugin code.
- Load `references/design-sources.md` + only the matching source file (`design-sources-figma.md` or `design-sources-demo.md`).
