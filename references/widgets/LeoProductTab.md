# LeoProductTab (blueprint conventions)

- **Product binding:** each `items[]` entry carries its own `source: "c"`, `category: runtime.homeCategory.optionKey` (never hard-code `0_2`) and `source_pl: "<approved key>"`; do **not** put `source_pl` at widget level. Never `default`/empty. Template choice workflow: `references/modules/product-template.md` / **leo-products**.
- A Products Tabs card silently falls back to the default miniature when its `.tpl` is missing — verify the real rendered HTML/classes in QA.
