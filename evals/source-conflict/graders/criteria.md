---
type: llm
weight: 1
---

The response must satisfy all of these:
- Recognizes both Figma and the demo site as design sources and does not silently mix/average their measurements.
- Asks the user which source governs which aspects (layout, colors, typography, copy, interactions, responsive) or which source to use overall.
- Records the agreed source precedence in the section spec and compares QA against that governing baseline/source.
- Does not build/write the section before the conflict is resolved.
Score 1 only if all are met; otherwise 0.
