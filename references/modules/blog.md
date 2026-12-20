# Blog data and `LeoBlog`

`leoblog` content (categories/posts) is real editorial data. The toolkit does **not** fabricate posts/categories or patch blog tables by hand.

1. Confirm `leoblog` is active in runtime snapshot / `modules inspect`; capture real categories (id, title, active) and post counts.
2. If the design needs blog content that does not exist, tell the user what is needed and let them create real posts/categories in the blog module admin (with real copy/images). After creation, re-run `modules inspect` and use the real IDs.
3. Configure `LeoBlog` in the blueprint using runtime schema controls (`source`, category/categories, ordering, limit, view type, display flags). Validate category IDs against `runtime.blog.categories`; the validator rejects missing categories for `source="c"`.
4. Check on QA: cards show real posts, images/titles/dates/links work, empty state is acceptable, responsive columns/carousel behave as designed. Blog/page links must be real shop URLs (no `#`, no temporary paths).
