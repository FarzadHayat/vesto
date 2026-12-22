#!/usr/bin/env bash
# The dev servers, optionally also reachable from a phone through Tailscale Serve.
#
#   scripts/t3-dev.sh                       local only, http://127.0.0.1:5180
#   TAILSCALE_PORT=8448 scripts/t3-dev.sh   also share it as https://<this machine>.<tailnet>.ts.net:8448
#   VESTO_ALLOWED_HOSTS=wardrobe.lan scripts/t3-dev.sh   answer to other host names too (comma separated)
#
# Set VESTO_DATA to keep the dev wardrobe away from your real one.
set -euo pipefail
cd "$(dirname "$0")/.."

export VITE_PORT="${VITE_PORT:-5180}"
export VESTO_PORT="${VESTO_PORT:-4781}"

echo "Local:     http://127.0.0.1:${VITE_PORT}"
if [[ -n "${TAILSCALE_PORT:-}" ]]; then
  command -v tailscale >/dev/null 2>&1 || { echo "TAILSCALE_PORT is set, but tailscale is not installed." >&2; exit 1; }
  host="$(tailscale status --json | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).Self.DNSName.replace(/\.$/, "")')"
  tailscale serve --bg --yes --https="$TAILSCALE_PORT" "http://127.0.0.1:${VITE_PORT}" >/dev/null
  # Both Vite and the server refuse names they do not know
  export VESTO_ALLOWED_HOSTS="${VESTO_ALLOWED_HOSTS:+$VESTO_ALLOWED_HOSTS,}$host"
  echo "Tailscale: https://${host}:${TAILSCALE_PORT}"
fi
exec pnpm dev
