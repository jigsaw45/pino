---
description: Run a structured design debate on a feature or design fork
---

Use the `design-debate` skill to evaluate: $ARGUMENTS

First write the shared brief: goal, constraints from `AGENTS.md`, acceptance
criteria, non-goals, files involved, and budget.

Then launch the `advocate` and `critic` subagents **in parallel** for round 1.
If they disagree on something material, run one rebuttal round by sending each
the other's report. Finish with a decision memo and the smallest next slice.

Do not edit files.
