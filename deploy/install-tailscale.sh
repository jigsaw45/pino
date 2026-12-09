#!/usr/bin/env bash
# Install Tailscale from the official static tarball.
#
# The school network can intercept TLS, so `curl` on the server may refuse the
# certificate. This script downloads with -k (accepting the intercepted
# connection) but then verifies the pinned SHA-256 of the exact official
# tarball. If the bytes are not the official release, nothing is installed.
set -euo pipefail

if [ "$(id -u)" -ne 0 ]; then
  echo "Run with sudo: sudo bash deploy/install-tailscale.sh" >&2
  exit 1
fi

VERSION=1.106.4
ARCH=$(dpkg --print-architecture)
case "$ARCH" in
  amd64) HASH=b2ed0c7b6109669d690ceef57e9112a0fc24f45c5cafacdc2ae999a91d1050f1 ;;
  arm64) HASH=60f9338104b1fef6cb1a9bfc2343ada46af245f31ec725851df267b8fa4d987d ;;
  *) echo "Unsupported architecture: $ARCH" >&2; exit 1 ;;
esac

TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

URL="https://pkgs.tailscale.com/stable/tailscale_${VERSION}_${ARCH}.tgz"
MIRROR="https://github.com/jigsaw45/pino/releases/download/tailscale-${VERSION}/tailscale_${VERSION}_${ARCH}.tgz"

download() {
  curl -k -fL --retry 3 -o "$TMP/tailscale.tgz" "$1"
}

echo "Downloading Tailscale ${VERSION} for ${ARCH}"
echo "  $URL"
if ! download "$URL"; then
  echo "Direct download failed (school proxy/403?). Trying the GitHub mirror:"
  echo "  $MIRROR"
  download "$MIRROR" || {
    echo "Both downloads failed. Nothing was installed." >&2
    exit 1
  }
fi

echo "Verifying the pinned SHA-256"
echo "$HASH  $TMP/tailscale.tgz" | sha256sum -c -

tar xzf "$TMP/tailscale.tgz" -C "$TMP"
DIR="$TMP/tailscale_${VERSION}_${ARCH}"

install -m 755 "$DIR/tailscaled" /usr/sbin/tailscaled
install -m 755 "$DIR/tailscale" /usr/bin/tailscale
install -m 644 "$DIR/systemd/tailscaled.service" /etc/systemd/system/tailscaled.service
install -m 644 "$DIR/systemd/tailscaled.defaults" /etc/default/tailscaled

systemctl daemon-reload
systemctl enable --now tailscaled
tailscale version

cat <<'EOF'

Tailscale is installed. Authenticate this machine with:
  sudo tailscale up --ssh

After signing in, get its private address:
  tailscale ip -4

Then serve the viewer privately:
  sudo tailscale serve --bg 8080
  tailscale serve status
EOF
