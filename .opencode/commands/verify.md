---
description: Run the tests and report evidence
agent: verifier
---

Verify the current state of the repo.

Run `npm test`. If `$ARGUMENTS` names a file or area, run that targeted test
first. If the change touches the loop, persistence, or offerings, also run
`npm run smoke`. Report exact commands, pass/fail counts, the first actionable
error with `file:line`, and whether a stray server process is left. Do not edit
files.
