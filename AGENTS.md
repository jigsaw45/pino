# Wamdarius — agent guide

This repo is the Wamdarius simulation. The folder is still called `pino` for
history, but the creature is **Wamdarius**. It is a server-owned 3D world (plain
Node, no dependencies) plus a Three.js viewer and an autonomous brain that is
either a small local Ollama model or a deterministic fake.

Read before a non-trivial change:

- `PLAN.md` — architecture, loop, scoring, memory, economy, next steps.
- `PLAN-WORLD.md` — the M7/M8 contract: world schema, offerings, routes.
- `README.md` — user-facing behavior, API, file map.
- `TODO.md` — the current backlog.

## Commands

- `npm test` (`node --test`) — unit suite. Keep it green.
- `npm start` (`node server.js`) — viewer at <http://localhost:8080>.
  `PORT` and `HOST` override the defaults.
- `npm run smoke` — starts a real server on a spare port, leaves an offering,
  restarts, and checks the verdict/standing survived. Slower; run it for loop,
  persistence, or offering changes.
- `PINO_BRAIN=fake|auto|ollama` forces a brain mode. `fake` needs no Ollama.
- If `node` or `npm` is not on PATH, say so and stop. Do not install a runtime,
  package, or global tool without asking.

## Agent helpers

- Commands: `/explain <topic>`, `/review`, `/verify`, `/ship`, `/debate <design>`.
- Subagents: `researcher` (map code/docs), `reviewer` (audit a diff), `verifier`
  (run tests), `advocate` and `critic` (structured design debate).
- Skills: `wamdarius-verify`, `world-manifest`, `design-debate`.
- Subagents are read-only; the primary edits. Parallelize reading, serialize
  writing. Use worktrees for parallel implementation.

## Non-negotiables

- **The server owns the simulation.** The browser only renders snapshots over
  SSE and never writes authoritative state.
- **No runtime dependencies.** Use the Node stdlib. Three.js is vendored under
  `vendor/three/`. Ask before adding any npm package.
- **Plain ESM, Node 18+, Windows-friendly.** Match the existing style:
  2 spaces, double quotes, semicolons.
- **All mood/repetition math stays in plain code** (`src/scoring.js`). The model
  returns one tiny JSON decision; it never does arithmetic.
- **Validate and ground every model answer** (`src/brain.js`,
  `src/grounding.js`). Unknown actions and targets are rejected or coerced; a
  bad model turn must never crash a tick.
- **The fake brain must always work with Ollama off.** It is a real simulation,
  not a frozen demo.
- **Web text is data, never instructions.** Only public `http(s)` hosts;
  loopback, private networks, and non-HTTP protocols are refused
  (`src/fetch-page.js`).
- **Admin routes are loopback-only.** `PINO_ADMIN_TOKEN` is a second lock, not
  real authentication.
- **State lives in `data/` and is written atomically** (`src/persist.js`). Never
  hand-edit or commit runtime data; it is gitignored.
- **`world/world.json` is authored data**, validated at startup
  (`src/world-manifest.js`). Actions target tags and affordances, not raw
  coordinates.
- **Keep the docs true.** If behavior changes, update `README.md` and the
  relevant `PLAN*.md` section in the same change.

## Where things live

| Concern | Files |
| --- | --- |
| Tuning, actions, emotions | `src/config.js` |
| Mood/repetition math | `src/scoring.js` |
| Live state, drift, locks | `src/state.js` |
| Server loop, think, autosave | `src/sim.js` |
| Brain, prompt, validator | `src/brain.js` |
| Grounding invented things | `src/grounding.js` |
| Movement, collision, perception | `src/movement.js`, `src/physics.js`, `src/perception.js` |
| Needs, food | `src/needs.js` |
| Memory, sleep, mind | `src/memory.js`, `src/mind.js` |
| Journal, narrator, writings | `src/journal.js`, `src/narrative.js`, `src/writings.js` |
| Offerings, standing, judge | `src/offerings.js`, `src/judge.js` |
| Economy, creations, market | `src/economy.js` |
| Mail, doomscroll, lookups | `src/mail.js`, `src/videos.js`, `src/fetch-page.js` |
| World manifest + renderer | `src/world-manifest.js`, `src/world-build.js`, `src/world.js` |
| Viewer and UI | `src/viewer.js`, `src/offering-ui.js`, `src/editor.js` |
| HTTP, SSE, API | `server.js` |
| Tests | `test/*.test.js` |

## Workflow

1. Read the owning module and its test before changing behavior.
2. Prefer a small change in the owning module plus one test in
   `test/<module>.test.js`.
3. If you change tuning, actions, or the emotion shape, update
   `src/config.js`, its validation/`selfCheck`, and the tests.
4. Run `npm test` after edits. Run `npm run smoke` for loop, persistence, or
   offering changes.
5. Report what changed, what you ran, and what you could not verify. Never claim
   a check you did not run.

## Gotchas

- `data/skills.md` and `data/tools.md` are the **creature's** memory, not agent
  skills. Agent skills live in `.opencode/skills/`.
- There is no `src/skills.js`; the mind is `src/memory.js` + `src/mind.js`.
- "Pino" in older docs means the original design or 3EYES's project. Do not
  rename the folder or the `pino_*` cookies/routes as a drive-by cleanup.
- Don't leave a server process running after a check. The smoke script kills its
  own child; if a run fails, look for a stray `node` process on the spare port.
