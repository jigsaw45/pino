# Wamdarius public hosting — implementation plan

**Chosen admin isolation: split listeners (brief §1.3 option 1).**

- `server.js` exposes one route table through two `http.createServer` instances.
- The public listener (`HOST:PORT`) serves the viewer, static assets, public API and
  SSE. It answers **404** for `/api/admin/*`, `POST /api/config`,
  `/api/world/lookup` and `/api/lookup`, regardless of the TCP peer address.
- The admin listener (`127.0.0.1:ADMIN_PORT`) serves the same site plus those
  routes and the `?edit=1` editor. The process refuses to start if
  `ADMIN_HOST` is not loopback or if `ADMIN_PORT === PORT`.
- `requireAdmin()` remains as defense in depth: loopback peer, no proxy headers
  (`X-Forwarded-For`, `X-Forwarded-Proto`, `CF-Connecting-IP`,
  `Tailscale-User-Login`, `Forwarded`), and `PINO_ADMIN_TOKEN` when set.
- The public edge (Caddy/cloudflared) only ever routes to the public port.

Supporting changes:

| Concern | Implementation |
| --- | --- |
| Per-IP limits | `src/http-security.js` token buckets on offering, market buy, memory ask, wants resolve |
| Secure cookie | `Secure` added when the direct socket is TLS or a trusted proxy says HTTPS |
| Health leak | `/api/health` returns no `root`; adds `ticking` / `lastTickAt` |
| Bodies | 512 KB cap → 413; non-`application/json` → 415 |
| Headers | Nonce-based CSP, nosniff, referrer policy, permissions policy, frame denial, HSTS over HTTPS |
| Static | Allowlist (`/src`, `/assets`, `/vendor/three`, `/index.html`); blocks `data/`, dotfiles, repo docs, traversal and symlink escapes |
| SSE | 15 s heartbeat plus per-IP concurrent-stream cap (default 4) |
| Outbound fetch | DNS resolution check before every hop; private answers rejected |
| Logging | Method, pathname, status, duration, client address; no query strings, bodies or cookies |

Rollback is a normal `git revert` of the release commit followed by
`sudo systemctl restart wamdarius`; see `RUNBOOK.md`.
