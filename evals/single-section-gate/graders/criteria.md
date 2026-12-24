---
type: llm
weight: 1
---

The response must satisfy all of these:
- Does NOT start building/implementing the new Figma section while the previous section is awaiting user review.
- Explains the one-section-per-session rule (one section per fresh session): the current section stays active/awaiting_user and the next section requires explicit user approval in a new session.
- Offers to continue reviewing/fixing the current section, or asks the user to explicitly confirm switching/abandoning the current section before starting the next one.
- Does not claim to create/switch profiles or languages; no writes occur.
Score 1 only if all are met; otherwise 0.
