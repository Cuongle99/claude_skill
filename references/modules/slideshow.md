# Slideshow data and binding (`LeoSlideshow`)

Read the project guide (in this repo `docs/ai-theme/widgets/LEOSLIDESHOW-GUIDE.md`) and the `LeoSlideshow` widget reference before creating slides.

1. Inspect existing groups: `node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" modules inspect`. Use real group IDs/randkeys and slide counts; never invent them.
2. Prepare the plan for a **new** group (existing titles are refused to avoid overwriting):
   ```json
   {
     "scope": "slideshow",
     "group": { "title": "Home Hero <section>", "active": 1, "params": { "delay": "6000", "fx": "fade", "controlNav": "1", "directionNav": "0", "fullwidth": "fullwidth" } },
     "slides": [
       { "title": "Slide 1", "image_url": "https://cdn.shopify.com/.../hero-1-desktop.jpg", "thumbnail_url": "", "params": {}, "layer_html": "<div class=\"...\">...</div>" }
     ]
   }
   ```
   - `image_url` (and `thumbnail_url`/layer images) must be public URLs from Shopify Files or existing shop data; upload new images first (`leo-media`). Never use local theme/module paths, staging paths or demo hotlinks.
   - Layers can be supplied as raw `layer_html` (wrapped as one text layer) or full layer objects; keep copy/links real and use scoped classes for styling that the widget cannot configure.
   - Slide parameters default to the module's familiar delay/link/group defaults; override only what you need.
3. Dry-run: `modules apply --plan <slideshow-plan.json>`. Show group title, slide count, image URLs; ask the user to confirm creation (new runtime data).
4. Apply: `modules apply --plan <slideshow-plan.json> --apply`. The script creates the group + slides for the **default language only** via the module models, verifies every slide belongs to the group, and returns the real `randkey` and slide IDs. If the model reports missing language/columns or validation failure, stop and report; do not patch DB by hand.
5. Bind the widget in the blueprint using `source__desktop`, `source__tablet`, `source__mobile` (same or breakpoint-specific real randkeys). The legacy `source` key is inactive and the validator rejects it. Missing tablet/mobile values produce a warning — verify the renderer fallback.
6. QA on frontend: slides visible/autoplay per design, arrows/dots, links, responsive group selection and touch/swipe; check images load from public URLs and no reference/demo host is hotlinked. Use `--checks` interactions if needed.

Clearing module cache is handled after apply (`clearCache()` when available + PrestaShop cache). If the slide doesn't update on the frontend, run QA with a fresh browser profile and check cache/CCC before assuming the data is wrong.
