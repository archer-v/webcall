#!/usr/bin/env bash
set -euo pipefail

ACTION="${1:-update}"
CONFIG="${2:-deploy/server.env}"

if [[ ! -f "$CONFIG" ]]; then
  echo "missing config: $CONFIG" >&2
  exit 1
fi

set -a
# shellcheck disable=SC1090
source "$CONFIG"
set +a

: "${SSH_HOST:?}"
: "${SSH_PORT:?}"
: "${SSH_USER:?}"
: "${SERVER_DIR:?}"
: "${DOMAIN:?}"
: "${PUBLIC_IP:?}"
: "${APP_IMAGE:?}"

APP_PORT="${APP_PORT:-18080}"
LIVEKIT_HTTP_PORT="${LIVEKIT_HTTP_PORT:-17880}"
LIVEKIT_URL="${LIVEKIT_URL:-wss://${DOMAIN}/livekit}"
LIVEKIT_API_KEY="${LIVEKIT_API_KEY:-prodkey}"
LIVEKIT_API_SECRET="${LIVEKIT_API_SECRET:-prodsecretprodsecretprodsecretprodsecret}"
LIVEKIT_NODE_IP="${LIVEKIT_NODE_IP:-$PUBLIC_IP}"
LIVEKIT_RTC_TCP_PORT="${LIVEKIT_RTC_TCP_PORT:-7881}"
LIVEKIT_RTC_UDP_START="${LIVEKIT_RTC_UDP_START:-55000}"
LIVEKIT_RTC_UDP_END="${LIVEKIT_RTC_UDP_END:-55100}"
TURN_PORT="${TURN_PORT:-3478}"
TURN_RELAY_START="${TURN_RELAY_START:-56000}"
TURN_RELAY_END="${TURN_RELAY_END:-56100}"
TURN_USER="${TURN_USER:-webcall}"
TURN_PASSWORD="${TURN_PASSWORD:-change-me-turn-password}"
TURN_REALM="${TURN_REALM:-$DOMAIN}"
IMAGE_SOURCE="${IMAGE_SOURCE:-local-image}"

SSH=(ssh -p "$SSH_PORT" "$SSH_USER@$SSH_HOST")
SCP=(scp -P "$SSH_PORT")

tmpdir="$(mktemp -d)"
cleanup() {
  rm -rf "$tmpdir"
}
trap cleanup EXIT

render_template() {
  local src="$1"
  local dst="$2"
  sed \
    -e "s|__DOMAIN__|$DOMAIN|g" \
    -e "s|__APP_PORT__|$APP_PORT|g" \
    -e "s|__LIVEKIT_HTTP_PORT__|$LIVEKIT_HTTP_PORT|g" \
    "$src" > "$dst"
}

write_env() {
  cat > "$tmpdir/server.env" <<EOF
APP_IMAGE=$APP_IMAGE
APP_PORT=$APP_PORT
LIVEKIT_HTTP_PORT=$LIVEKIT_HTTP_PORT
LIVEKIT_URL=$LIVEKIT_URL
LIVEKIT_API_KEY=$LIVEKIT_API_KEY
LIVEKIT_API_SECRET=$LIVEKIT_API_SECRET
LIVEKIT_NODE_IP=$LIVEKIT_NODE_IP
LIVEKIT_RTC_TCP_PORT=$LIVEKIT_RTC_TCP_PORT
LIVEKIT_RTC_UDP_START=$LIVEKIT_RTC_UDP_START
LIVEKIT_RTC_UDP_END=$LIVEKIT_RTC_UDP_END
TURN_PORT=$TURN_PORT
TURN_RELAY_START=$TURN_RELAY_START
TURN_RELAY_END=$TURN_RELAY_END
TURN_USER=$TURN_USER
TURN_PASSWORD=$TURN_PASSWORD
TURN_REALM=$TURN_REALM
EOF
}

install_packages() {
  "${SSH[@]}" "set -e
if command -v apt-get >/dev/null 2>&1; then
  export DEBIAN_FRONTEND=noninteractive
  apt-get update
  apt-get install -y ca-certificates curl gnupg nginx certbot python3-certbot-nginx
elif command -v dnf >/dev/null 2>&1; then
  dnf install -y ca-certificates curl gnupg nginx certbot python3-certbot-nginx
elif command -v yum >/dev/null 2>&1; then
  yum install -y ca-certificates curl gnupg nginx certbot python3-certbot-nginx
else
  echo 'unsupported package manager' >&2
  exit 1
fi
if ! command -v docker >/dev/null 2>&1; then
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker
systemctl enable --now nginx
mkdir -p '$SERVER_DIR' /var/www/certbot
"
}

configure_firewall() {
  "${SSH[@]}" "set -e
if command -v iptables >/dev/null 2>&1 && iptables -S SYSTEM_SERVICES >/dev/null 2>&1; then
  add_rule() {
    if ! iptables -C SYSTEM_SERVICES \"\$@\" 2>/dev/null; then
      iptables -I SYSTEM_SERVICES 1 \"\$@\"
    fi
  }
  add_rule -p tcp --dport 80 -j ACCEPT
  add_rule -p tcp --dport 443 -j ACCEPT
  add_rule -p tcp --dport '$LIVEKIT_RTC_TCP_PORT' -j ACCEPT
  add_rule -p udp --dport '$TURN_PORT' -j ACCEPT
  add_rule -p tcp --dport '$TURN_PORT' -j ACCEPT
  add_rule -p udp --dport '$LIVEKIT_RTC_UDP_START':'$LIVEKIT_RTC_UDP_END' -j ACCEPT
  add_rule -p udp --dport '$TURN_RELAY_START':'$TURN_RELAY_END' -j ACCEPT
  if [ -d /etc/iptables ]; then
    iptables-save > /etc/iptables/rules.v4
  fi
fi
"
}

sync_files() {
  write_env
  render_template deploy/nginx/server-http.conf.template "$tmpdir/webcall-http.conf"
  render_template deploy/nginx/server.conf.template "$tmpdir/webcall.conf"
  cp deploy/docker-compose.server.yml "$tmpdir/docker-compose.yml"

  "${SSH[@]}" "mkdir -p '$SERVER_DIR' '$SERVER_DIR/nginx'"
  "${SCP[@]}" "$tmpdir/docker-compose.yml" "$tmpdir/server.env" "$tmpdir/webcall-http.conf" "$tmpdir/webcall.conf" "$SSH_USER@$SSH_HOST:$SERVER_DIR/"
}

install_http_nginx_config() {
  "${SSH[@]}" "set -e
cp '$SERVER_DIR/webcall-http.conf' /etc/nginx/sites-available/webcall.conf 2>/dev/null || cp '$SERVER_DIR/webcall-http.conf' /etc/nginx/conf.d/webcall.conf
if [ -d /etc/nginx/sites-enabled ]; then
  ln -sf /etc/nginx/sites-available/webcall.conf /etc/nginx/sites-enabled/webcall.conf
fi
nginx -t
systemctl reload nginx
"
}

issue_certificate() {
  local email_args
  if [[ -n "${ACME_EMAIL:-}" ]]; then
    email_args="-m '$ACME_EMAIL'"
  else
    email_args="--register-unsafely-without-email"
  fi
  "${SSH[@]}" "set -e
if [ ! -f '/etc/letsencrypt/live/$DOMAIN/fullchain.pem' ]; then
  certbot certonly --webroot -w /var/www/certbot -d '$DOMAIN' --non-interactive --agree-tos $email_args
fi
"
}

install_https_nginx_config() {
  "${SSH[@]}" "set -e
cp '$SERVER_DIR/webcall.conf' /etc/nginx/sites-available/webcall.conf 2>/dev/null || cp '$SERVER_DIR/webcall.conf' /etc/nginx/conf.d/webcall.conf
if [ -d /etc/nginx/sites-enabled ]; then
  ln -sf /etc/nginx/sites-available/webcall.conf /etc/nginx/sites-enabled/webcall.conf
fi
nginx -t
systemctl reload nginx
"
}

load_or_pull_image() {
  case "$IMAGE_SOURCE" in
    local-image)
      docker build -f deploy/app.Dockerfile -t "$APP_IMAGE" .
      docker save "$APP_IMAGE" | "${SSH[@]}" "docker load"
      ;;
    pull)
      "${SSH[@]}" "docker pull '$APP_IMAGE'"
      ;;
    *)
      echo "unsupported IMAGE_SOURCE: $IMAGE_SOURCE" >&2
      exit 1
      ;;
  esac
}

compose_up() {
  "${SSH[@]}" "set -e
cd '$SERVER_DIR'
docker compose --env-file server.env -f docker-compose.yml up -d
docker compose --env-file server.env -f docker-compose.yml ps
"
}

case "$ACTION" in
  prepare)
    install_packages
    configure_firewall
    sync_files
    install_http_nginx_config
    issue_certificate
    install_https_nginx_config
    load_or_pull_image
    compose_up
    ;;
  update)
    sync_files
    load_or_pull_image
    compose_up
    install_https_nginx_config
    ;;
  cert)
    sync_files
    configure_firewall
    install_http_nginx_config
    issue_certificate
    install_https_nginx_config
    ;;
  *)
    echo "usage: $0 {prepare|update|cert} [deploy/server.env]" >&2
    exit 1
    ;;
esac
