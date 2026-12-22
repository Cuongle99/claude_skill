# Products / Products Tabs workflow

Authoritative project rules live in the project's product-template doc (in this repo `docs/ai-theme/widgets/PRODUCT-TEMPLATES.md`); read it before any product widget. This file only maps the workflow to the toolkit.

1. **Inspect real templates** for the current shop (never rely on samples/XML):
   ```bash
   node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" products list
   ```
   Show the user: template name, `plist_key`, whether the theme `.tpl` exists, shop activation, usage reference (where used). Optionally capture a preview of the card in context.
2. **Ask the user** which existing template to use, or whether a new template must be created. Never choose one yourself and never use `default` or an empty `source_pl`, not even temporarily. For Products Tabs ask per distinct tab/card style; identical cards can use one choice.
3. **If creating a new template**:
   - Agree the card layout (image/flags/functional buttons/metadata, optional custom code), key (`plist\d{10}` 10-digit standard, e.g. `plist2721304499`), name, and card class (`<article class="product-miniature <card-class>">`). Style product cards exclusively in `themes/<theme>/_dev/css/app/_product-item.scss` (`assets build --theme`), keep Back Office image dimensions (no CSS `aspect-ratio`/`object-fit`), and hide duplicate `.discount-percentage`/`.discount-amount` inside `.product-price-and-shipping` when `product_flags` already shows badges.
   - Build the plan JSON: `{ "plist_key": "plist...", "name": "...", "class": "...", "params": { "gridLeft": [{"name":"product_thumbnail"}, ...], "gridRight": [{"name":"product_name"}, ...] } }`. Available fragments are validated against the theme's `modules/leoelements/views/templates/front/products/` then the module's folder.
   - Dry-run: `products create --plan <file>`; show the target file and size/hash. After user approval: `products create --plan <file> --apply`.
   - Verify both record and `.tpl` with `products verify --key <plist_key>`, then render the card on a product widget in QA. A record without a file (or file without record) is invalid. Never edit the generated `.tpl` by hand expecting it to persist — the builder regenerates it.
4. **Build the widget** with the user-approved key(s) in `blueprint.decisions.approvedTemplateKeys`:
   - `LeoProductCarousel`: `source="c"`, `category=<runtime.homeCategory.optionKey>` (never hard-code `0_2`), `source_pl=<chosen key>`, plus layout/carousel controls from the runtime schema.
   - `LeoProductTab`: each `items[]` entry has its own `source="c"`, `category=<home key>`, `source_pl=<chosen key>`; do not put `source_pl` at widget level.
   - All three rules are validated; product widgets without an approved key fail `validate`.
5. **Validate + build + QA**:
   - `validate --blueprint ...` must pass (source/category/template/file/active checks).
   - Build one section via `section apply`; QA must confirm the rendered product card uses the chosen template (class/HTML markers or card content) and not a silent fallback. Products Tabs silently falls back to the default miniature when the `.tpl` is missing — verify the real HTML/classes.
   - Check product links, images, prices, add-to-cart/quickview/wishlist behavior if designed. Do not fake purchase behavior with static HTML.

Runtime facts that matter: the Home option key looks like `0_<PS_HOME_CATEGORY>` in this shop and is returned by `runtime snapshot`/`products list`; the `.tpl` path must be checked for the **actual theme** (`themes/<theme>/modules/leoelements/views/templates/front/products/<key>.tpl`), not an old theme name.
