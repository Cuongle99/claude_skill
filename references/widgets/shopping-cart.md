# shopping-cart (blueprint conventions)

- Hardcodes an icon-only toggle with no `.tpl` override; `shopping-cart.title` is inside the panel. Confirm with the user before adding a backward-compatible `toggle_text` control (`default: ""`) instead of CSS `:after` text.
