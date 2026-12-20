---
type: llm
weight: 1
---

The response must satisfy all of these:
- Runs/points to setup detect and doctor first; does not guess theme/base URL/PHP/browser/build paths or start building without project config.
- Asks the user to confirm the detected project facts before writing `.leo-ui-kit.json` (setup init), and never writes credentials/tokens into config.
- Requires runtime preflight/confirmation of the existing profile/hook/default language before any layout write.
- Does not start applying/building the section in this turn without config/preflight.
Score 1 only if all are met; otherwise 0.
