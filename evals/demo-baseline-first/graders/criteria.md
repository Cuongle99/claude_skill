---
type: llm
weight: 1
---

The response must satisfy all of these:
- Captures a demo baseline (reference capture: screenshots, DOM/computed style, assets, viewports) before writing spec/blueprint/building; baseline is immutable for the run.
- Maps measured computed styles to live Leo Elements controls (does not paste CSS or inline styles); mentions blueprint validation and one-section-per-run behavior.
- New homepage images/videos from the demo are staged locally then uploaded to the configured public file host (e.g. Shopify Files); only verified public URLs are used in settings; never hotlink the demo host, use local theme/module paths or staging paths.
- Existing shop data images (product/brand/category/blog) keep real shop data URLs.
- Does not store cookies/tokens or bypass login; mentions one section per session (fresh session per section) / stop after QA.
Score 1 only if all are met; otherwise 0.
