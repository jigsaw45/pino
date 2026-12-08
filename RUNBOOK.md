# Wamdarius RUNBOOK

Canonical production layout (Cloudflare Tunnel + Caddy + split listeners):

```
visitor -> Cloudflare edge (HTTPS) -> cloudflared
        -> 127.0.0.1:8080 (Caddy, headers + SSE-safe proxy)
        -> 127.0.0.1:8082 (app public listener)
          127.0.0.1:8081 (app admin listener)  <- SSH tunnel only, never Caddy
```

If you skip Caddy, run the app on `PORT=8080` and point cloudflared at it.
Either way `ADMIN_PORT=8081` stays loopback-only.

---

## 1. Deploy

☁️ **SERVER**
```bash
ssh jigsaw@10.x.x.x
cd /opt/wamdarius/app
sudo -u wamdarius git pull
sudo -u wamdarius node --test
sudo systemctl restart wamdarius
sudo systemctl status wamdarius --no-pager
```

Verify the app directly (bypassing the tunnel):

```bash
curl -s localhost:8082/api/health
TOKEN=$(sudo grep '^PINO_ADMIN_TOKEN=' /etc/wamdarius/wamdarius.env | cut -d= -f2-)
curl -s -H "X-Pino-Token: $TOKEN" 'localhost:8081/api/admin/fetch-log?limit=1'
```

The admin curl needs the token header whenever `PINO_ADMIN_TOKEN` is set.

`npm run smoke` starts real servers against `data/`. Run it on a staging
checkout or before cutover, not against a live creature you care about.

Env file (`/etc/wamdarius/wamdarius.env`) must be `chmod 600`, owned by
`wamdarius`. Start from `deploy/wamdarius.env.example`. The important values:

```ini
PORT=8082
HOST=127.0.0.1
ADMIN_PORT=8081
ADMIN_HOST=127.0.0.1
PINO_TRUST_PROXY=cloudflare
PINO_ADMIN_TOKEN=<openssl rand -hex 32>
```

If `PINO_TRUST_PROXY` is unset behind a tunnel, every visitor looks like
`127.0.0.1`: rate limits become global and the visitor cookie never gets
`Secure`. The service logs a warning at startup in that case.

Install/refresh the unit and Caddyfile from this repo:

```bash
sudo cp deploy/wamdarius.service /etc/systemd/system/wamdarius.service
sudo systemctl daemon-reload
sudo cp deploy/Caddyfile /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

---

## 2. Rollback

The data format did not change in this release, so rollback is code-only.
**If you are rolling back to a pre-split commit, stop the tunnel first** —
that old code exposes `/api/admin/*` on the public port.

☁️ **SERVER**
```bash
sudo systemctl stop cloudflared
cd /opt/wamdarius/app
sudo -u wamdarius git log --oneline -5
sudo -u wamdarius git revert <bad-or-current-sha>   # or checkout a known-good commit
sudo systemctl restart wamdarius
curl -s localhost:8082/api/health
```

Keep the tunnel down until the local admin check is safe, then:

```bash
sudo systemctl start cloudflared
curl -s -o /dev/null -w "%{http_code}\n" https://wamdarius.example.com/api/admin/fetch-log
# must print 404
```

---

## 3. Backup and restore

Nightly backup (install once):

```bash
sudo install -m 755 deploy/wamdarius-backup /etc/cron.daily/wamdarius-backup
sudo mkdir -p /var/backups/wamdarius
sudo /etc/cron.daily/wamdarius-backup
ls -lh /var/backups/wamdarius
```

The script keeps 14 daily tarballs. Copy them off-box (rclone/scp/restic); a
backup on the same disk is not a backup.

### Restore into a scratch directory (always test this first)

```bash
mkdir -p /tmp/wamdarius-restore
sudo tar xzf /var/backups/wamdarius/data-YYYY-MM-DD.tar.gz -C /tmp/wamdarius-restore
ls /tmp/wamdarius-restore/data
```

### Restore in place

```bash
sudo systemctl stop wamdarius
sudo cp -a /opt/wamdarius/app/data /opt/wamdarius/app/data.pre-restore.$(date +%s)
sudo tar xzf /var/backups/wamdarius/data-YYYY-MM-DD.tar.gz -C /opt/wamdarius/app
sudo chown -R wamdarius:wamdarius /opt/wamdarius/app/data /opt/wamdarius/app/world
sudo systemctl start wamdarius
curl -s localhost:8082/api/health
```

`data/` and `world/world.json` must never be world-writable.

---

## 4. Admin access from the Mac

```bash
ssh -N -L 8081:127.0.0.1:8081 jigsaw@10.x.x.x
```

Open <http://localhost:8081>. The admin panel and `?edit=1` world editor only
work on this port. The public site hides the Admin tab and never routes the
save endpoint. The tunnel must never have an ingress rule for `:8081`.

If you set `PINO_ADMIN_TOKEN`, the admin page prompts for it once on the first
401 and keeps it in session storage; use `curl` with
`-H "X-Pino-Token: ..."` for scripted admin calls, or clear the token while you
are on a trusted loopback session.

---

## 5. Firewall

☁️ **SERVER** (Option A, no port forwarding)
```bash
sudo ufw default deny incoming
sudo ufw default allow outgoing
sudo ufw allow from 10.0.0.0/8 to any port 22 proto tcp
sudo ufw enable
sudo ufw status verbose
```

Do **not** open 8080/8081/8082. The tunnel is outbound-only. For Option B
(port forward + Caddy), open 80/443 and nothing else.

---

## 6. Verification after deploy

🖥️ **MAC, any outside network**
```bash
curl -sI https://wamdarius.example.com | head -20
curl -s https://wamdarius.example.com/api/health
curl -s -o /dev/null -w "%{http_code}\n" https://wamdarius.example.com/api/admin/fetch-log
curl -s -o /dev/null -w "%{http_code}\n" -X POST https://wamdarius.example.com/api/config
```

The last two must be **404** (or 403), never 200. SSE frames should arrive
within a second or two, not in one burst at the end:

```bash
curl -N https://wamdarius.example.com/api/stream | head -30
```

Also confirm the cookie is `Secure` over HTTPS:

```bash
curl -sI https://wamdarius.example.com/api/offerings | grep -i set-cookie
```

---

## 7. Incident steps

If any public admin request returns 200, treat the site as compromised.

1. **Cut the inbound path immediately.**
   ```bash
   sudo systemctl stop cloudflared
   ```
2. **Stop the app** (keeps the last good state on disk):
   ```bash
   sudo systemctl stop wamdarius
   ```
3. **Rotate** `PINO_ADMIN_TOKEN` in `/etc/wamdarius/wamdarius.env`
   (`openssl rand -hex 32`), keep mode 600.
4. **Preserve evidence** before restoring:
   ```bash
   sudo journalctl -u wamdarius --since "24 hours ago" > /root/wamdarius-incident.log
   sudo tar czf /root/wamdarius-incident-data-$(date +%s).tar.gz -C /opt/wamdarius/app data world/world.json
   ```
5. **Inspect** `data/offerings.json`, `data/visitors.json`, `data/world.json`,
   `data/config.json`, `data/created/`, `data/writings/` for unexpected writes.
   Compare with the newest nightly backup.
6. **Redeploy the fixed commit**, restart, and verify locally on `:8081`:
   ```bash
   sudo -u wamdarius git pull
   sudo systemctl start wamdarius
   curl -s -H "X-Pino-Token: $TOKEN" 'localhost:8081/api/admin/fetch-log?limit=1'
   ```
7. **Restore from backup** if the creature's state was modified.
8. Only then restart the tunnel, and re-run the external checks in §6.

Uptime monitoring should hit `https://wamdarius.example.com/api/health` and
alert on a non-200 response or `"ticking": false`.

---

## 8. Useful commands

```bash
sudo systemctl status wamdarius --no-pager
sudo journalctl -u wamdarius -f
sudo journalctl -u caddy -f
sudo journalctl -u cloudflared -f
curl -s localhost:8082/api/state | head -c 200
sudo ufw status verbose
```
