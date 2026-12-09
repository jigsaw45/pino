#!/usr/bin/env bash
# Put a password in front of the public Wamdarius site without a domain.
#
# Layout:
#   visitor -> Cloudflare quick tunnel -> 127.0.0.1:8082 (Caddy, basic auth)
#           -> 127.0.0.1:8080 (app public listener)
#   admin stays on 127.0.0.1:8081 and is never tunneled.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run with sudo: sudo bash deploy/install-basic-auth.sh" >&2
  exit 1
fi

step() { printf '\n==> %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

step "Checking the app"
curl -fsS -m 5 http://127.0.0.1:8080/api/health >/dev/null ||
  die "the app is not healthy on 127.0.0.1:8080; run deploy/install-server.sh first"
echo "app is healthy on :8080"

step "Installing Caddy"
if ! command -v caddy >/dev/null; then
  apt-get update
  apt-get install -y caddy
fi
caddy version

CADDY_VER=$(caddy version | awk '{print $1}' | sed 's/^v//')
CADDY_MAJOR=${CADDY_VER%%.*}
CADDY_REST=${CADDY_VER#*.}
CADDY_MINOR=${CADDY_REST%%.*}
if ! [[ "$CADDY_MAJOR" =~ ^[0-9]+$ ]] || ! [[ "$CADDY_MINOR" =~ ^[0-9]+$ ]]; then
  CADDY_MAJOR=2
  CADDY_MINOR=6
fi
AUTH_DIRECTIVE=basic_auth
if [ "$CADDY_MAJOR" -lt 2 ] || { [ "$CADDY_MAJOR" -eq 2 ] && [ "$CADDY_MINOR" -lt 8 ]; }; then
  AUTH_DIRECTIVE=basicauth
fi
echo "Caddy $CADDY_VER -> using '$AUTH_DIRECTIVE'"

step "Choosing credentials"
if [ -t 0 ]; then
  read -rp "Username [wamdarius]: " BASIC_USER
  BASIC_USER=${BASIC_USER:-wamdarius}
  while true; do
    read -rsp "Password: " BASIC_PASS; printf '\n'
    read -rsp "Confirm password: " BASIC_PASS2; printf '\n'
    if [ -n "$BASIC_PASS" ] && [ "$BASIC_PASS" = "$BASIC_PASS2" ]; then
      break
    fi
    echo "Passwords are empty or do not match. Try again."
  done
else
  BASIC_USER=${BASIC_AUTH_USER:-}
  BASIC_PASS=${BASIC_AUTH_PASS:-}
  [ -n "$BASIC_USER" ] && [ -n "$BASIC_PASS" ] ||
    die "run interactively or set BASIC_AUTH_USER and BASIC_AUTH_PASS"
fi

step "Hashing the password"
HASH=$(printf '%s' "$BASIC_PASS" | caddy hash-password 2>/dev/null || true)
if [ -z "$HASH" ] || ! printf '%s' "$HASH" | grep -q '^\$2'; then
  HASH=$(caddy hash-password --plaintext "$BASIC_PASS")
fi
[ -n "$HASH" ] || die "could not hash the password"

step "Writing /etc/caddy/Caddyfile"
if [ -f /etc/caddy/Caddyfile ]; then
  cp -a /etc/caddy/Caddyfile "/etc/caddy/Caddyfile.bak.$(date +%Y%m%d-%H%M%S)"
fi
mkdir -p /etc/caddy
cat > /etc/caddy/Caddyfile <<CADDY
:8082 {
	bind 127.0.0.1

	$AUTH_DIRECTIVE {
		$BASIC_USER "$HASH"
	}

	reverse_proxy 127.0.0.1:8080 {
		flush_interval -1
		header_up X-Forwarded-Proto https
	}

	log {
		output stderr
		format console
	}
}
CADDY

caddy validate --config /etc/caddy/Caddyfile
systemctl enable caddy >/dev/null
systemctl restart caddy

step "Checking basic auth"
CODE=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8082/)
[ "$CODE" = "401" ] || die "expected 401 without credentials, got $CODE"
curl -fsS -u "$BASIC_USER:$BASIC_PASS" http://127.0.0.1:8082/api/health >/dev/null ||
  die "authenticated health check failed"
echo "401 without credentials, 200 with credentials"

step "Checking admin is still private"
ADMIN_CODE=$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8080/api/admin/fetch-log)
[ "$ADMIN_CODE" = "404" ] || die "admin route leaked on the public listener (got $ADMIN_CODE)"
echo "public admin check: 404"

step "Installing the protected quick tunnel"
CF_BIN=$(command -v cloudflared || true)
[ -n "$CF_BIN" ] || die "cloudflared is not installed"
systemctl disable --now cloudflared 2>/dev/null || true

cat > /etc/systemd/system/wamdarius-quicktunnel.service <<UNIT
[Unit]
Description=Wamdarius protected Cloudflare Quick Tunnel
After=network-online.target wamdarius.service caddy.service
Wants=network-online.target

[Service]
ExecStart=$CF_BIN tunnel --url http://127.0.0.1:8082
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable --now wamdarius-quicktunnel
sleep 6

step "Public URL"
URL=""
for _ in $(seq 1 15); do
  URL=$(journalctl -u wamdarius-quicktunnel -n 100 --no-pager 2>/dev/null |
    grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1 || true)
  [ -n "$URL" ] && break
  sleep 1
done

if [ -n "$URL" ]; then
  echo "$URL"
else
  echo "No URL yet. Check with:"
  echo "  sudo journalctl -u wamdarius-quicktunnel -n 100 --no-pager"
fi

cat <<EOF

Username: $BASIC_USER
Password: the one you just entered (not printed here)

Open the URL in a browser; it will ask for the username/password.
The admin UI is not on this URL. Use:
  ssh -L 8081:127.0.0.1:8081 <user>@<server>
  http://localhost:8081

The quick-tunnel URL changes if the service restarts.
EOF
