---
name: Design debate
description: Run a structured advocate-vs-critic debate on a design fork, then write a decision memo. Use for architecture, API shape, data model, UX, or "should we add X" questions — not for bug fixes.
---

# Design debate

Two subagents can improve a design, but free-form "argue until you agree" mostly
produces compromise prose. Use a bounded protocol.

## When to use

Use it when a wrong call would be expensive to undo:

- a new subsystem or data model
- an API or route shape
- a UX flow with real tradeoffs
- "should we add X, or keep it simple?"
- a performance or persistence strategy

Do **not** use it for a bug fix, a typo, a dependency bump, or a 20-line change.
For plain code quality, `/review` plus tests is stronger and cheaper.

## Protocol

**0. Shared brief — the primary writes this first.** One page: goal,
constraints (from `AGENTS.md`), acceptance criteria, non-goals, the files
involved, and the budget. Both agents get the same brief.

**1. Round 1 — independent.** Launch `advocate` and `critic` in parallel.
Neither sees the other's report. Each gets ≤400 words, and every claim must be
tied to `file:line`, a test, or a doc.

**2. Round 2 — one rebuttal, only if they disagree on something material.**
Send each the other's report. Each must either concede the point or rebut it
with evidence. No new requirements, no restating.

**3. Judge — the primary decides.** Write a decision memo:

- decision, in one sentence
- the 2–3 reasons that actually decided it
- what was cut, and why
- risks accepted
- the acceptance check (test, command, or screenshot)
- the smallest next slice

If the reports are split, prefer the option with fewer new concepts, less hidden
state, and a test that can fail. Prefer reversible choices.

## Guardrails

- Max 2 rounds. Max ~400 words per report.
- "Clean" is not an argument. Require a concrete failure mode, a cost, or a test.
- Forbid inventing requirements that are not in the brief.
- If both agree in round 1, stop; don't manufacture a fight.
- If the critic says "keep it", accept it.
- Neither agent edits files. The primary implements after the memo.
- Different models for the two roles reduce correlated blind spots, but are
  optional.

## Anti-patterns

- "Argue until consensus" — rewards vagueness.
- Three rounds of prose — cost grows, decisions don't improve.
- Using debate for mechanical work — use `/review` or `/ship`.
- Letting the advocate define the acceptance criteria — the brief does.
