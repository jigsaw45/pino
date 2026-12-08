#!/usr/bin/env bash
# One-shot Wamdarius public-hosting setup.
#
# Run from the repo on the Ubuntu server:
#   sudo bash deploy/install-server.sh
#
# It configures the split listeners, installs cloudflared, installs/refreshes
# the systemd unit, installs the nightly backup, and verifies the app locally.
# It does not change firewall rules. It never prints PINO_ADMIN_TOKEN.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run with sudo: sudo bash deploy/install-server.sh" >&2
  exit 1
fi

APP_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_DIR="/etc/wamdarius"
ENV_FILE="$ENV_DIR/wamdarius.env"
SERVICE_USER="wamdarius"
SSH_USER="${SUDO_USER:-jigsaw}"
[ "$SSH_USER" = "root" ] && SSH_USER="jigsaw"

step() { printf '\n==> %s\n' "$*"; }
die() { printf 'error: %s\n' "$*" >&2; exit 1; }

cleanup_access() {
  rm -f /etc/sudoers.d/90-wamdarius-deploy
  if [ -f "/home/${SSH_USER}/.ssh/authorized_keys" ]; then
    sed -i '/opencode-wamdarius-deploy/d' "/home/${SSH_USER}/.ssh/authorized_keys"
    chown "$SSH_USER":"$SSH_USER" "/home/${SSH_USER}/.ssh/authorized_keys"
  fi
}
trap cleanup_access EXIT

step "Checking prerequisites"
command -v node >/dev/null || die "node is not installed"
command -v curl >/dev/null || die "curl is not installed"
command -v openssl >/dev/null || die "openssl is not installed"
id "$SERVICE_USER" >/dev/null 2>&1 || die "user $SERVICE_USER is missing"
node -v

step "Preparing $ENV_FILE"
install -d "$ENV_DIR"
chown root:"$SERVICE_USER" "$ENV_DIR"
chmod 750 "$ENV_DIR"
if [ -f "$ENV_FILE" ]; then
  cp -a "$ENV_FILE" "$ENV_FILE.bak.$(date +%Y%m%d-%H%M%S)"
fi
touch "$ENV_FILE"

set_kv() {
  local key="$1" value="$2" escaped
  escaped=$(printf '%s' "$value" | sed 's/[&|]/\\&/g')
  if grep -q "^${key}=" "$ENV_FILE"; then
    sed -i "s|^${key}=.*|${key}=${escaped}|" "$ENV_FILE"
  else
    printf '%s=%s\n' "$key" "$value" >> "$ENV_FILE"
  fi
}

# No Caddy: the app itself sets the security headers and blocks admin paths.
set_kv PORT 8080
set_kv HOST 127.0.0.1
set_kv ADMIN_PORT 8081
set_kv ADMIN_HOST 127.0.0.1
set_kv PINO_TRUST_PROXY cloudflare
grep -q '^PINO_BRAIN=' "$ENV_FILE" || printf 'PINO_BRAIN=auto\n' >> "$ENV_FILE"
if ! grep -q '^PINO_ADMIN_TOKEN=..*' "$ENV_FILE"; then
  set_kv PINO_ADMIN_TOKEN "$(openssl rand -hex 32)"
  echo "Generated a new PINO_ADMIN_TOKEN."
fi
chown root:"$SERVICE_USER" "$ENV_FILE"
chmod 640 "$ENV_FILE"

if systemctl is-active --quiet caddy 2>/dev/null; then
  step "Freeing :8080 (Caddy is active; the app will serve :8080 directly)"
  systemctl disable --now caddy
fi

step "Installing cloudflared"
case "$(dpkg --print-architecture)" in
  amd64) CF_ARCH=amd64 ;;
  arm64) CF_ARCH=arm64 ;;
  *) die "unsupported architecture: $(dpkg --print-architecture)" ;;
esac
if ! command -v cloudflared >/dev/null; then
  curl -fL --retry 3 -o /tmp/cloudflared \
    "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-linux-${CF_ARCH}"
  install -m 755 /tmp/cloudflared /usr/bin/cloudflared
  rm -f /tmp/cloudflared
fi
cloudflared --version

step "Preparing runtime directories"
install -d -m 750 -o "$SERVICE_USER" -g "$SERVICE_USER" "$APP_DIR/data"
chown -R "$SERVICE_USER":"$SERVICE_USER" "$APP_DIR/data" "$APP_DIR/world"
chmod 750 "$APP_DIR/data" "$APP_DIR/world"

step "Installing the systemd unit"
install -m 644 "$APP_DIR/deploy/wamdarius.service" /etc/systemd/system/wamdarius.service
systemctl daemon-reload
systemctl enable wamdarius >/dev/null
systemctl restart wamdarius

step "Waiting for the app to become healthy"
healthy=0
for _ in $(seq 1 30); do
  if curl -fsS http://127.0.0.1:8080/api/health >/dev/null 2>&1; then
    healthy=1
    break
  fi
  sleep 1
done
if [ "$healthy" -ne 1 ]; then
  journalctl -u wamdarius --no-pager -n 40 || true
  die "the app did not become healthy on :8080"
fi
curl -fsS http://127.0.0.1:8080/api/health
printf '\n'

step "Checking the admin listener"
ADMIN_TOKEN=$(grep '^PINO_ADMIN_TOKEN=' "$ENV_FILE" | cut -d= -f2-)
if curl -fsS -H "X-Pino-Token: $ADMIN_TOKEN" \
  'http://127.0.0.1:8081/api/admin/fetch-log?limit=1' >/dev/null; then
  echo "Admin listener OK (loopback only)."
else
  die "the admin listener did not answer on :8081"
fi

step "Installing the nightly backup"
install -d -m 700 /var/backups/wamdarius
install -m 755 "$APP_DIR/deploy/wamdarius-backup" /etc/cron.daily/wamdarius-backup
/etc/cron.daily/wamdarius-backup || true

step "Cloudflare Tunnel"
if systemctl list-unit-files 2>/dev/null | grep -q '^cloudflared.service'; then
  echo "cloudflared service already exists; restarting it."
  systemctl restart cloudflared || true
else
  TUNNEL_TOKEN="${CF_TUNNEL_TOKEN:-}"
  if [ -z "$TUNNEL_TOKEN" ] && [ -t 0 ]; then
    read -rsp "Paste the Cloudflare Tunnel token (or press Enter to skip): " TUNNEL_TOKEN
    printf '\n'
  fi
  if [ -n "$TUNNEL_TOKEN" ]; then
    cloudflared service install "$TUNNEL_TOKEN"
  else
    echo "Skipped the tunnel. Create it in the Cloudflare dashboard, set its"
    echo "public hostname service to http://127.0.0.1:8080, then run:"
    echo "  sudo cloudflared service install <TOKEN>"
  fi
fi

step "Cleaning up the temporary remote-access grant"
cleanup_access
trap - EXIT

cat <<'EOF'

==> Done.

Local checks:
  curl -s http://127.0.0.1:8080/api/health
  curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/api/admin/fetch-log
  # the second one must print 404

Cloudflare dashboard:
  Zero Trust -> Networks -> Tunnels -> your tunnel -> Public Hostname
  Service: http://127.0.0.1:8080
  Do not add any hostname for :8081.

From outside:
  curl -sI https://YOUR_DOMAIN
  curl -s -o /dev/null -w '%{http_code}\n' https://YOUR_DOMAIN/api/admin/fetch-log
  # must print 404

Firewall:
  Do not open 8080, 8081, or 8082. The tunnel is outbound-only.
  Keep SSH limited to your LAN (or your Tailscale interface if you use it).

Finally:
  Make the GitHub repo private again, and confirm:
    cd /opt/wamdarius/app && sudo -u wamdarius git fetch origin
EOF
