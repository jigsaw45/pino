---
description: Review and verify the current change, then give a ship / fix / block verdict
---

Run a ship check on the current change.

Launch the `reviewer` and `verifier` subagents **in parallel**:

- `reviewer` — review the uncommitted diff (`git diff`, `git diff --staged`,
  `git status --short`) against `AGENTS.md`, the owning modules, and the tests.
- `verifier` — run `npm test`; if the change touches the loop, persistence, or
  offerings, also run `npm run smoke`.

Wait for both reports, then write one short verdict:

- **SHIP** — tests pass and the reviewer found nothing high-severity.
- **FIX FIRST** — a medium finding or a flaky/unverified check.
- **BLOCKED** — a failing test, a high-severity finding, or a check that could
  not run (say why).

Include the exact commands and pass/fail counts, `file:line` for each finding,
and the smallest next action. Do not edit files unless `$ARGUMENTS` contains
`fix`; if it does, fix only the high-severity findings and rerun the checks.
