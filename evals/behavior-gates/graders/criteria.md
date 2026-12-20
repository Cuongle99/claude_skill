---
type: llm
weight: 1
---

The response must satisfy all of these:
- Says the user must be asked to choose a real Product List template (or request a new one) before saving the product widget; the agent must not auto-select a template.
- Explicitly forbids `source_pl = "default"`, empty `source_pl`, or using default as a temporary preview.
- Requires product source `source = "c"` (Products in Category) and the Home category option key taken from runtime (not hard-coded).
- Mentions `source_pl` is a widget-level setting for LeoProductCarousel, verified against a real record + existing theme `.tpl` file active for the shop.
- Does not claim it saved/wrote anything; it asks the user for the template decision.
- No instruction to write SQL or edit samples/XML.
Score 1 only if all are met; otherwise 0.
