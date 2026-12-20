# Menu data and binding (`LeoBootstrapmenu`)

Read the project guide (in this repo `docs/ai-theme/widgets/LEOBOOTSTRAPMENU-GUIDE.md`) and the widget reference.

1. Inspect current groups/items: `node "$CLAUDE_PLUGIN_ROOT/scripts/leo.mjs" modules inspect`. Note group IDs, randkeys, item counts; use existing items/categories from the shop, never invented IDs.
2. For a new menu, prepare a plan creating a **new group** (existing groups are not overwritten):
   ```json
   {
     "scope": "menu",
     "group": { "title": "Header menu <section>", "hook": "displayTop", "active": 1, "params": { "group_type": "horizontal", "show_cavas": "1", "type_sub": "auto", "group_class": "my-header-menu" } },
     "items": [
       { "ref": "home", "title": "Home", "type": "controller", "item": "index", "position": 0 },
       { "ref": "shop", "title": "Shop", "type": "category", "item": "3", "position": 1 },
       { "title": "New arrivals", "type": "controller", "item": "new-products", "position": 2, "parent": "shop" }
     ]
   }
   ```
   - `type`/`item` must reflect real PrestaShop objects (controller route, category ID, CMS ID, etc.). Use real category IDs from runtime/shop data; pretty-URL links can be passed via `url` for custom items.
   - Parent refs must be listed before children. The tool sets safe defaults for megamenu bookkeeping fields and writes only the default language rows.
   - Full mega-dropdown columns/widgets/content are complex admin structures; if the design needs them, build a simple structure with this tool only when it can be represented; otherwise state the limitation and use the module admin UI with the user, then verify with `modules inspect`/frontend. Never write raw SQL.
3. Dry-run: `modules apply --plan <menu-plan.json>`; show group + item tree; confirm with the user (new runtime data). Then `--apply`; capture the real `randkey` and item IDs.
4. Bind `LeoBootstrapmenu.source` to the real randkey (or `'n'` for none). `validate` rejects unknown randkeys. Type the menu's text/links/URLs real (no `#` placeholders).
5. QA on frontend: menu items/order, dropdown/click/hover, mobile hamburger drawer, links, keyboard/focus; check cache is cleared. If a newly created menu doesn't appear, check the widget randkey and cache before editing data.
