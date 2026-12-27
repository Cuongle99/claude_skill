---
name: leo-media
description: Prepare, stage, upload and verify homepage media for PrestaShop Leo Elements (new hero/banner/decorative images/videos) using the project's public file host (Shopify Files in the reference project). Use when a blueprint needs new homepage images, assets come from Figma exports or a demo baseline, or a public URL must be verified/registered. Keeps shop data images (product/brand/category/blog) separate and prevents local paths or demo hotlinks.
argument-hint: "[prepare | verify | publish | register] [--manifest <file>]"
---

# Homepage media: stage → public URL → verified manifest

> **Plugin root (`$CLAUDE_PLUGIN_ROOT`)**: every `${CLAUDE_PLUGIN_ROOT}` path and command in this skill means this plugin's root folder — the folder that contains `scripts/leo.mjs`, `references/` and `skills/`. Claude Code sets that variable automatically. In Codex, Antigravity or another agent, set it once before running commands here: `CLAUDE_PLUGIN_ROOT="$(cd "$(dirname "<absolute path to this SKILL.md>")/../.." && pwd)"` (skills live at `<root>/skills/<name>/SKILL.md`; PowerShell: `$env:CLAUDE_PLUGIN_ROOT = (Resolve-Path "<absolute path to this SKILL.md>/../..").Path`).

Read `${CLAUDE_PLUGIN_ROOT}/references/contract.md` only if its content is not already in your context (re-read only after `/compact` or a summary reset), the project image policy (in this repo `docs/ai-theme/08-homepage-images.md`), and the loaded skill's module reference when relevant.

Commands used in this skill:

```bash
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media prepare --reference "<run>/reference/reference.json" --section <index> --manifest "<run>/media.json"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media prepare --files "a.webp,b.png" --manifest "<run>/media.json"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media publish --manifest "<run>/media.json" [--mode auto|shopify-cli|shopify-admin-api|browser] [--store <domain.myshopify.com>] [--force] [--no-cache]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media publish --manifest "<run>/media.json" --apply [--mode auto|shopify-cli|shopify-admin-api|browser] [--store <domain.myshopify.com>] [--force] [--no-cache]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media register --manifest "<run>/media.json" --entry <id|filename> --url "https://..."
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media verify --url "<url>"[,<url>]
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media verify --manifest "<run>/media.json"
node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" validate --blueprint "<run-dir>/blueprint.json"
```

## Rules

- **New homepage media** (hero, banner, decorative, hotspot/slideshow/widget images, backgrounds referenced by SCSS) must be staged under `config.paths.mediaStagingDir` (e.g. `tmp/homepage-images/`), uploaded to the configured public file host (e.g. Shopify Files) after user confirmation, and referenced by the **verified public direct URL** in settings (`MEDIA` value `{ "url": "https://…", "id": 0 }` or string URL fields per control).
- **Existing shop data images** — product, brand, category, blog already imported in PrestaShop — keep their real shop/module URLs; never re-upload them to the public file host.
- Never use staging paths, local theme/module/PrestaShop media uploads, demo site URLs/hotlinks, admin URLs or signed page URLs as image `src`.
- If a control/module only accepts internal uploads or cannot render an external URL, stop and report — do not work around with local assets.
- Uploading to an external service is outward-facing: show the list and get explicit user confirmation before `media publish --apply`. Never store cookies/tokens from the browser session.

## 1. Classify and collect

- From `spec.md`/baseline `reference.json`, separate new homepage assets from shop data images. For demo baselines, assets come from `reference.json.assets` filtered by section; for Figma/manual exports, files are supplied by the user/downloaded to staging.
- Prepare/stage:
  ```bash
  # From a demo baseline (downloads referenced images/backgrounds to staging; data: URIs are skipped with a reason)
  node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media prepare --reference "<run>/reference/reference.json" --section <index> --manifest "<run>/media.json"

  # Local exports / staged files
  node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media prepare --files "a.webp,b.png" --manifest "<run>/media.json"
  ```
- Review the manifest entries: id, local file, bytes, content type, width/height. Verify dimensions/aspect/crop match the design; convert/optimize manually or with available tools if needed (the toolkit does not ship an image editor). Keep meaningful filenames with breakpoint hints (e.g. `home-hero-desktop.webp`, `home-hero-mobile.webp`). Skipped entries (data URI, HTTP failure/too large) must be handled explicitly (manual export/upload or omit with reason); don't silently drop them.

## 2. Upload and verify public URLs

1. Show the user the staged files list (including `CACHE HIT` vs `UPLOAD`, upload mode, store domain, `duplicateResolutionMode`, and any `> 1 MB` image warnings) by running the dry-run first, and ask for explicit confirmation to upload. Mention any file that still needs manual handling.
2. With confirmation:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media publish --manifest "<run>/media.json" --apply
   ```
   Upload modes (`config.media.uploadMode` or `--mode`):
   - **`shopify-cli` (primary, recommended):** uses Shopify Admin GraphQL `2026-10` (`stagedUploadsCreate` → multipart POST → `fileCreate` with `duplicateResolutionMode: "APPEND_UUID"` → poll `nodes` until `READY` → `verifyPublicUrl`). Requires one-time user auth:
     ```bash
     shopify store auth --store <your-store>.myshopify.com --scopes read_files,write_files --json
     ```
     No static tokens or secrets are stored in `.leo-ui-kit.json`, manifests or logs.
   - **`shopify-admin-api` (optional CI/headless):** same GraphQL pipeline using the token in `process.env[config.media.tokenEnv || "SHOPIFY_ADMIN_TOKEN"]`.
   - **`browser` (fallback):** opens a headed persistent browser profile, diffs CDN URLs before/after upload, and verifies matches.
   If authentication fails, the CLI prints the exact `shopify store auth` command and stops with exit code `2` — entries remain staged; never fake URLs. Identical files are automatically reused from `<workspaceDir>/media/uploaded-cache.json` by `sha256` (pass `--force` to re-upload).
3. Manual fallback: the user uploads the staged files in the file host and provides public direct URLs. Register each:
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" media register --manifest "<run>/media.json" --entry <id|filename> --url "https://..."
   ```
   `media register` (and `media verify --url ...` / `--manifest ...`) performs an unauthenticated public fetch: HTTP 200, image/video content type, decodable/dimensions, not a local/admin URL. A failed verification must not be marked published.
4. For each staged asset that will be used, record its **final public URL** and `media verify` result. Never put the source/demo URL or staging path in `blueprint.section`.

## 3. Use in the blueprint

- Put verified URLs in the exact control shapes from runtime schema: media controls `{ "url": "<public>", "id": 0 }`, URL fields as documented, SCSS/background URL if unavoidable (public URL only). Respect responsive image controls (`image_tablet`/`image_mobile`, section background position/size, etc.) when the project exposes them.
- Keep alt text when the widget supports it (from spec/copy; no decorative keyword stuffing).
- Re-validate the blueprint (`validate --blueprint ...`) — it rejects local/temp paths, shop theme/module paths, demo hotlinks, admin URLs and non-https new media. Include `designSource.hosts`/baseline host in the blueprint so hotlink detection works.
- In **leo-qa**, broken images, data URIs, missing alt and hotlinks are checked; view the screenshots at all viewports for crop/fit.

## Result

Return manifest path, staged/published entries with final URLs and verification details, skipped items needing manual action, and which blueprint controls were updated. Do not claim upload success unless `media verify`/register confirmed the URL.
