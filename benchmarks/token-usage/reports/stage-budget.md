# Instruction token budget per stage (est. tokens, chars/4)

Reference: current working tree vs `a764a94` (v0.4.0 plugin used by the measured runs). Files counted once per session.

| Stage | Files | Now | Ref | Delta |
| --- | ---: | ---: | ---: | ---: |
| 1. design-spec (orchestrator + preflight + spec) | 8 | 17,536 | 12,114 | +5,422 |
| 2. blueprint | 4 | 5,574 | 5,783 | -209 |
| 3. build | 1 | 2,666 | 1,858 | +808 |
| 4. qa + handoff | 2 | 4,661 | 2,318 | +2,343 |
| **Total (base demo path)** | | **30,437** | **22,073** | **+8,364** |

## Files

| Stage | File | Now | Ref | Delta |
| --- | --- | ---: | ---: | ---: |
| 1. | `skills/leo-convert/SKILL.md` | 2,606 | 2,132 | +474 |
| 1. | `references/contract.md` | 3,781 | 2,653 | +1,128 |
| 1. | `references/workflow-state.md` | 2,702 | 1,761 | +941 |
| 1. | `references/design-sources.md` | 1,153 | 1,385 | -232 |
| 1. | `references/design-sources-demo.md` | 780 | — | new |
| 1. | `skills/leo-preflight/SKILL.md` | 1,916 | 1,311 | +605 |
| 1. | `skills/leo-design-spec/SKILL.md` | 3,316 | 1,725 | +1,591 |
| 1. | `references/templates/section-spec.md` | 1,282 | 1,147 | +135 |
| 2. | `skills/leo-blueprint/SKILL.md` | 2,123 | 2,447 | -324 |
| 2. | `references/blueprint-conventions.md` | 2,304 | — | new |
| 2. | `references/schemas/blueprint.schema.json` | 1,147 | 728 | +419 |
| 2. | `references/cli.md` | — | 2,608 | dropped |
| 3. | `skills/leo-build/SKILL.md` | 2,666 | 1,858 | +808 |
| 4. | `skills/leo-qa/SKILL.md` | 3,644 | 1,832 | +1,812 |
| 4. | `references/templates/handoff-report.md` | 1,017 | 486 | +531 |

## Optional skills (added only when the section needs them)

| Skill | Now | Ref | Delta |
| --- | ---: | ---: | ---: |
| products | 2,817 | 2,373 | +444 |
| media | 1,800 | 1,550 | +250 |
| module-data | 2,933 | 2,595 | +338 |
| style-fallback | 2,396 | 1,788 | +608 |

## Per-widget convention files (`references/widgets/`, read only for widget types used)

| Widget | File | Now | Ref |
| --- | --- | ---: | ---: |
| LeoProductCarousel | `references/widgets/LeoProductCarousel.md` | 231 | — |
| LeoProductTab | `references/widgets/LeoProductTab.md` | 129 | — |
| LeoBlockCarousel | `references/widgets/LeoBlockCarousel.md` | 175 | — |
| LeoAjaxSearch | `references/widgets/LeoAjaxSearch.md` | 72 | — |
| LeoBootstrapmenu | `references/widgets/LeoBootstrapmenu.md` | 119 | — |
| shopping-cart | `references/widgets/shopping-cart.md` | 67 | — |
| sign-in | `references/widgets/sign-in.md` | 63 | — |

