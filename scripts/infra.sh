#!/usr/bin/env sh
set -eu

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
COMPOSE_FILE="$ROOT_DIR/deploy/docker-compose.yml"

detect_host_ip() {
	if command -v hostname >/dev/null 2>&1; then
		set -- $(hostname -I 2>/dev/null || true)
		if [ "${1:-}" != "" ]; then
			printf "%s" "$1"
			return
		fi
	fi
	printf "127.0.0.1"
}

DEV_HOST="${DEV_HOST:-$(detect_host_ip)}"

compose() {
	LIVEKIT_NODE_IP="$DEV_HOST" docker compose -f "$COMPOSE_FILE" "$@"
}

case "${1:-}" in
	start)
		compose up -d --remove-orphans
		printf "infra started with LIVEKIT_NODE_IP=%s\n" "$DEV_HOST"
		printf "livekit: ws://%s:7880\n" "$DEV_HOST"
		;;
	stop)
		compose down
		;;
	restart)
		compose up -d --force-recreate --remove-orphans
		printf "infra restarted with LIVEKIT_NODE_IP=%s\n" "$DEV_HOST"
		printf "livekit: ws://%s:7880\n" "$DEV_HOST"
		;;
	status)
		compose ps
		;;
	logs)
		compose logs --tail="${2:-120}" "${3:-}"
		;;
	*)
		printf "Usage: %s {start|stop|restart|status|logs [tail] [service]}\n" "$0"
		exit 2
		;;
esac
