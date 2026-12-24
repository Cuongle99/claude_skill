---
name: leo-module-data
description: Inspect, create and bind real module data for Leo Elements widgets — LeoBootstrapmenu menus, LeoSlideshow groups/slides, and LeoBlog data — using live module helpers instead of invented randkeys or IDs. Use when a design needs a menu, slideshow or blog block, or when a widget source must be connected to module data. Creates only new data for the default language after user confirmation.
argument-hint: "<menu | slideshow | blog> [inspect | plan/apply]"
---

# Module data (menu / slideshow / blog)

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` only if its content is not already in your context (re-read only after `/compact` or a summary reset), and the relevant module reference:

- Menu: `${CLAUDE_PLUGIN_ROOT}/references/modules/menu.md` + project `LEOBOOTSTRAPMENU-GUIDE.md`
- Slideshow: `${CLAUDE_PLUGIN_ROOT}/references/modules/slideshow.md` + project `LEOSLIDESHOW-GUIDE.md`
- Blog: `${CLAUDE_PLUGIN_ROOT}/references/modules/blog.md`

Also read the actual widget docs (`LeoBootstrapmenu`, `LeoSlideshow`, `LeoBlog`) before configuring settings.

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" modules inspect
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" modules apply --plan "<run-dir>/module-plan-<scope>.json"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" modules apply --plan "<run-dir>/module-plan-<scope>.json" --apply
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" runtime snapshot --run <run-id>
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" validate --blueprint "<run-dir>/blueprint.json"
```

## 1. Inspect real data (always first)

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" modules inspect
```

Report current groups/items/categories, real randkeys/IDs, active flags and counts for the current shop/default language. Never invent a randkey, group ID, category ID or product ID. Use `runtime snapshot --run <run-id>` for the latest combined state.

## 2. Decide: reuse, create, or stop

- If the design can use existing shop data (existing menu group, slideshow group, blog category/posts), select those real values and record them in the blueprint (`LeoBootstrapmenu.source=<randkey>`, `LeoSlideshow.source__desktop/tablet/mobile=<randkey>`, `LeoBlog` category/source per schema). Do not duplicate data without reason.
- If new data is needed:
  - **Slideshow**: create a new group + slides for the default language (new title; existing titles/randkeys are refused). Prepare images first through **leo-media** (public URLs only); plan slides with `title`, `image_url`, optional `thumbnail_url`, `params`, `layer_html`/`layers`.
  - **Menu**: create a new group + items for the default language (new title; existing groups are not overwritten). Use real controllers/category IDs/CMS IDs/URLs in items; parent refs must be listed before children. Complex mega-dropdown columns/widgets may exceed the toolkit's simple plan format — if so, stop, explain the limitation and let the user build it in the module admin, then re-inspect. Never write SQL manually.
  - **Blog**: do not fabricate posts/categories (toolkit only inspects/selects existing leoblog data). Ask the user to create real content in the blog admin, then re-run `modules inspect` and use the real IDs.
- New data creation is a runtime change: show the plan (title, group, items/slides, image URLs, source IDs) and get the user's confirmation before applying. Use AskUserQuestion if available.

## 3. Apply safely

1. Write a module plan JSON (see module reference for shape; scope `slideshow` or `menu`).
2. Dry-run:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" modules apply --plan "<run-dir>/module-plan-<scope>.json"
   ```
   Inspect output and costs/scope. Nothing is written in dry-run.
3. After confirmation:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" modules apply --plan "<run-dir>/module-plan-<scope>.json" --apply
   ```
   The bridge creates records for the default language only via module models (verifies group membership/counts, clears module/PrestaShop caches) and returns real IDs/randkeys. If it fails (missing columns/tables/validation), report verbatim; do not patch the database by hand. If other languages would be required, stop and ask.
4. Confirm the new state with `modules inspect` and `runtime snapshot --run <run-id>`.

## 4. Bind into the blueprint and verify

- `LeoBootstrapmenu.source`: real group randkey (or `n`). When using `Btmegamenu->add()` in PHP helpers, include `require_once _PS_MODULE_DIR_ . 'leobootstrapmenu/libs/Helper.php';` first so `LeoBtmegamenuHelper` is loaded.
- **Wishlist via `LeoGenCode` + Smarty (`leofeature`)**: link using `{$link->getModuleLink('leofeature', 'mywishlist')|escape:'html':'UTF-8'}` and badge count with `{if isset($customer.is_logged) && $customer.is_logged && isset($ap_total_wishlist)}{$ap_total_wishlist|intval}{else}0{/if}` — verify the logged-in count variable at runtime with a real logged-in customer account.
- `LeoSlideshow`: `source__desktop`, `source__tablet`, `source__mobile` = real group randkey(s); never the legacy inactive `source`. Empty tablet/mobile is allowed with a warning only if the renderer fallback is intended/verified. For static single-slide hero banners, set group `timer_show = '2'` (autoplay off) and `fx = 'fade'` to prevent `.iview-strip` transition height flicker.
- `LeoBlog`: real source/category/categories from runtime; never invented IDs.
- Re-run `validate --blueprint ...` after updating the blueprint (bindings are validated against runtime data). Return to **leo-blueprint**/**leo-build**.
- In QA, verify the widget renders real data: menu opens/dropdown links, slider slides/controls per breakpoint, blog cards/links, and that hidden/empty data doesn't leave broken markup. Note any interaction you could not test.

## Report

Return what was inspected, what was created/selected (real IDs/randkeys), plan/apply evidence and verification status, blueprint settings updated, and remaining limitations (e.g., complex menu mega structures or blog data pending from the user).
