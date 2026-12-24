# LeoAjaxSearch (blueprint conventions)

- `skin: "topbar"` hardcodes an icon-only toggle with no `.tpl` override (`button_type` only affects `skin: "classic"`). Confirm with the user before adding a backward-compatible `toggle_text` control (`default: ""`) instead of CSS `:after` text.
