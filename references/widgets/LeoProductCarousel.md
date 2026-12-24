# LeoProductCarousel (blueprint conventions)

- **Product binding:** `source: "c"`, `category: runtime.homeCategory.optionKey` (never hard-code `0_2`), widget-level `source_pl: "<approved key>"`; never `default`/empty. Template choice workflow: `references/modules/product-template.md` / **leo-products**.
- Configure card gaps via Live Edit `spacing` / `spacing_tablet` / `spacing_mobile` (`0..50`) instead of CSS `.slick-list`/`.slick-slide` horizontal padding/margins.
- Hide dots with `"navigation": "arrows"` (never CSS `.slick-dots { display: none }`).
- When the next card should bleed past the right edge like Figma/demo, set `"infinite": "no"` with desktop `.slick-list { overflow: visible; }` (under Section `overflow: hidden`) so no cloned slide leaks on the left.
- Note `arrows_size`/`arrows_color` in `LeoProductCarousel.php` target `.elementor-image-carousel-wrapper` and do not style product-carousel arrows.
