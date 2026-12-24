# LeoBlockCarousel (blueprint conventions)

- Always set `"item_image": { "url": "", "id": 0 }` and `"item_description": ""` explicitly when unused — omitting them causes the widget to render a default placeholder mountain image and `"Click edit button to change this text..."` text.
- Valid `item_type` options are `""`, `"category"`, `"cms"`, `"page"` (never `"link"`).
- When an entire slide is a single link containing plain text plus a highlighted/underlined CTA (e.g. `... SHOP NOW`), put the full copy in `item_description` with the CTA wrapped in `<span>...</span>` and leave `item_title`/`item_sub_title` empty (`""`) instead of splitting across two fields with flex/inline-width CSS hacks.
