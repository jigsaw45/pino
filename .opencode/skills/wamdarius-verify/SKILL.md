---
name: Wamdarius verification
description: How to verify a Wamdarius change — fast unit loop, targeted tests, real-server smoke, startup checks, and what "green" means for this repo.
---

# Verifying Wamdarius

## Fast loop

```powershell
npm test
```

The suite is `node --test` over `test/*.test.js` and needs no dependencies. A
targeted run is faster while iterating:

```powershell
node --test test/scoring.test.js
node --test test/world-manifest.test.js
```

## Real-server smoke

```powershell
npm run smoke
```

`scripts/smoke.mjs` starts a real `server.js` on a random spare port with
`PINO_BRAIN=fake`, waits on `/api/health`, leaves an offering, forces an
inspection, restarts the server, and checks the verdict and standing survived.
Run it when the change touches:

- `src/sim.js`, `src/state.js`, `src/persist.js` (loop and saving)
- `src/offerings.js`, `src/judge.js` (offerings and standing)
- `server.js` routes or startup

## Check by change type

| Change | Also check |
| --- | --- |
| `src/config.js` tuning/actions | `selfCheck()` and `validateConfig()` at startup; a bad config must stop the server loudly |
| `src/brain.js` prompt/schema | run with `PINO_BRAIN=fake`, then `auto` against Ollama; a bad answer must fall back for one turn, not latch |
| `src/grounding.js` | invented creatures/people/weather/machines are refused unless present in observation, reading, or memory |
| `src/world-manifest.js` or `world/world.json` | startup validation, `GET /api/world`, and the editor save path |
| `server.js` admin routes | loopback-only, `PINO_ADMIN_TOKEN` when set, path traversal on `/api/created/<id>.svg` |
| `src/fetch-page.js` | public hosts allowed; loopback, private ranges, redirects, and non-text types refused |
| Viewer/UI (`src/viewer.js`, `src/world.js`) | page loads, no console errors, `?debug=1`, `?body=blob`, `?edit=1` |

## Stop cleanly

The smoke script kills its own child. After a failed run, check for a stray
process before retrying:

```powershell
Get-Process node -ErrorAction SilentlyContinue | Select-Object Id,Path
```

Do not edit `data/` by hand to make a check pass; it is runtime state, and a
test that depends on it is probably wrong.

## Report

State the exact commands you ran, pass/fail counts, and the first actionable
error with `file:line`. If you did not run something, say "not run", not "passes".
