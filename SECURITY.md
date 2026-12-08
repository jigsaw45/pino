# Wamdarius security summary

Re-check this list at every release. The public listener is the only surface
the internet can reach; everything else is loopback or not served at all.

## Exposed on the public listener

| Surface | Notes |
| --- | --- |
| `GET /` and `/index.html` | Viewer; admin tab hidden, `window.PINO_ADMIN=false` |
| `/src/**`, `/assets/**`, `/vendor/three/**` | JS modules, models, vendored Three.js (no CDN) |
| `GET /api/state`, `/api/world`, `/api/journal`, `/api/memory`, `/api/memory/recall` | Read-only |
| `GET /api/writings`, `/writings`, `GET /api/library`, `/library` | Read-only |
| `GET /api/offerings`, `POST /api/offering` | Visitor identity is an HttpOnly cookie; per-IP + per-cookie caps |
| `GET /api/stream` | SSE, heartbeat 15 s, max 4 concurrent streams per IP |
| `POST /api/memory/ask`, `POST /api/wants/resolve`, `POST /api/market/buy` | Rate-limited per IP |
| `GET /api/created/<id>.svg` | Generated art by id only |
| `GET /api/health` | No filesystem path; includes `ticking` / `lastTickAt` |

## Blocked or not routed publicly

| Surface | Behaviour |
| --- | --- |
| `/api/admin/*` | 404 on the public listener, even from loopback |
| `POST /api/config` | 404 on the public listener (GET is read-only) |
| `POST /api/world/lookup`, `GET /api/lookup` | 404 on the public listener (outbound-fetch tools) |
| `?edit=1` editor | Not started publicly; admin world-save route is 404 anyway |
| `data/`, `world/`, `.env`, `.git/`, dotfiles | 404; static serving is an allowlist, not a denylist |
| `server.js`, `package.json`, `test/`, `scripts/`, `deploy/`, `*.md` | 404 |
| Path traversal / symlink escape | Encoded `..`, backslashes, NUL and symlinks are rejected after realpath |
| Non-JSON body | 415 |
| Body over 512 KB | 413 |
| Proxy-spoofed admin request | 403 on the admin listener when any proxy header is present |
| Private/loopback fetch target | Refused in `src/fetch-page.js`, including DNS answers |

`vendor/three/` is intentionally public because the browser loads Three.js from
it (the brief forbids a CDN). It contains only the vendored library; the
directory itself has no index and no listing.

## Headers

- `Content-Security-Policy`: nonce-based scripts/styles, `'self'` default,
  Google Fonts allowed for style/font only, `frame-ancestors 'none'`,
  `object-src 'none'`, `base-uri 'self'`. Inline `style=""` attributes are
  allowed via `style-src-attr 'unsafe-inline'` because the viewer uses them for
  progress bars; no inline scripts are allowed.
- `Strict-Transport-Security` when the request is HTTPS (or a trusted proxy
  says so).
- `X-Content-Type-Options: nosniff`, `Referrer-Policy:
  strict-origin-when-cross-origin`, `Permissions-Policy` denies camera, mic,
  geolocation, payment and USB, `X-Frame-Options: DENY`.

## Cookies

Visitor cookie: `pino_v`, `HttpOnly; SameSite=Lax; Path=/; Max-Age=31536000`,
plus `Secure` on HTTPS. The name is kept for compatibility so existing visitors
do not lose standing; `__Host-` would force every visitor to start over.

## Operational controls (not code)

- Tunnel ingress only to the public port; never `:8081`.
- `ufw` denies inbound except LAN SSH (Option A).
- Env file `chmod 600`, owned by `wamdarius`; `PINO_ADMIN_TOKEN` set.
- Nightly backup with 14-day retention, copied off-box.
- Uptime monitor on `/api/health` alerts when `ticking` is false.
- Access log goes to journald via systemd; query strings, bodies and cookies
  are not logged.

## Release checklist

- [ ] `node --test` passes (includes admin-isolation, per-IP limit, Secure
      cookie, health-leak, body-limit, static-allowlist and DNS-guard tests).
- [ ] `npm run smoke` passes in staging.
- [ ] External `GET /api/admin/fetch-log` returns 404/403.
- [ ] External `POST /api/config` returns 404/403.
- [ ] `/api/health` has no `root` field.
- [ ] Set-Cookie over HTTPS includes `Secure`.
- [ ] SSE streams continuously through the edge.
- [ ] Oversized body still returns 413.
- [ ] `data/`, `.env`, `.git/`, dotfiles and repo docs are 404.
- [ ] `src/fetch-page.js` refuses loopback/private/link-local, including DNS
      answers.
- [ ] Service restarts with state intact.
- [ ] Latest backup restores into a scratch directory.
