#!/usr/bin/env sh
set -eu

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
STATE_DIR="$ROOT_DIR/.dev"
PID_DIR="$STATE_DIR/pids"
LOG_DIR="$STATE_DIR/logs"

API_ADDR="${API_ADDR:-:8081}"
WEB_PORT="${WEB_PORT:-5173}"

detect_host_ip() {
	if command -v hostname >/dev/null 2>&1; then
		set -- $(hostname -I 2>/dev/null || true)
		if [ "${1:-}" != "" ]; then
			printf "%s" "$1"
			return
		fi
	fi
	printf "localhost"
}

DEV_HOST="${DEV_HOST:-$(detect_host_ip)}"

api_url() {
	case "$1" in
		:*) printf "http://localhost%s" "$1" ;;
		http://*|https://*) printf "%s" "$1" ;;
		*) printf "http://%s" "$1" ;;
	esac
}

API_URL="${API_URL:-$(api_url "$API_ADDR")}"

ensure_dirs() {
	mkdir -p "$PID_DIR" "$LOG_DIR"
}

pid_file() {
	printf "%s/%s.pid" "$PID_DIR" "$1"
}

is_running() {
	file="$(pid_file "$1")"
	if [ ! -f "$file" ]; then
		return 1
	fi
	pid="$(cat "$file")"
	[ -n "$pid" ] && kill -0 "$pid" 2>/dev/null
}

start_service() {
	name="$1"
	command="$2"
	file="$(pid_file "$name")"
	log_file="$LOG_DIR/$name.log"

	if is_running "$name"; then
		printf "%s already running, pid %s\n" "$name" "$(cat "$file")"
		return
	fi

	rm -f "$file"
	if command -v setsid >/dev/null 2>&1; then
		setsid sh -c "$command" >"$log_file" 2>&1 &
	else
		sh -c "$command" >"$log_file" 2>&1 &
	fi
	pid="$!"
	printf "%s" "$pid" >"$file"
	sleep 0.3
	if ! kill -0 "$pid" 2>/dev/null; then
		rm -f "$file"
		printf "failed to start %s, log %s\n" "$name" "$log_file"
		tail -n 40 "$log_file" 2>/dev/null || true
		exit 1
	fi
	printf "started %s, pid %s, log %s\n" "$name" "$pid" "$log_file"
}

stop_service() {
	name="$1"
	file="$(pid_file "$name")"
	if [ ! -f "$file" ]; then
		printf "%s not running\n" "$name"
		return
	fi

	pid="$(cat "$file")"
	if [ -z "$pid" ] || ! kill -0 "$pid" 2>/dev/null; then
		rm -f "$file"
		printf "%s not running\n" "$name"
		return
	fi

	kill -TERM "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
	wait_until_stopped "$pid"
	if kill -0 "$pid" 2>/dev/null; then
		kill -KILL "-$pid" 2>/dev/null || kill -KILL "$pid" 2>/dev/null || true
	fi
	rm -f "$file"
	printf "stopped %s\n" "$name"
}

wait_until_stopped() {
	pid="$1"
	i=0
	while kill -0 "$pid" 2>/dev/null && [ "$i" -lt 30 ]; do
		i=$((i + 1))
		sleep 0.1
	done
}

start() {
	ensure_dirs
	start_service api "cd '$ROOT_DIR/apps/api' && ADDR='$API_ADDR' LIVEKIT_URL='${LIVEKIT_URL:-ws://localhost:7880}' LIVEKIT_API_KEY='${LIVEKIT_API_KEY:-devkey}' LIVEKIT_API_SECRET='${LIVEKIT_API_SECRET:-devsecretdevsecretdevsecretdevsecret}' go run ./cmd/api"
	start_service web "cd '$ROOT_DIR' && VITE_API_TARGET='$API_URL' VITE_WEB_PORT='$WEB_PORT' npm --workspace apps/web run dev -- --port '$WEB_PORT' --host 0.0.0.0"
	printf "\nweb local: %s\nweb LAN:   %s\napi:       %s\nlivekit default: %s\n" "http://localhost:$WEB_PORT/" "http://$DEV_HOST:$WEB_PORT/" "$API_URL" "${LIVEKIT_URL:-ws://localhost:7880}"
}

stop() {
	stop_service web
	stop_service api
}

status() {
	for name in api web; do
		if is_running "$name"; then
			printf "%s running, pid %s\n" "$name" "$(cat "$(pid_file "$name")")"
		else
			printf "%s stopped\n" "$name"
		fi
	done
}

logs() {
	name="${1:-}"
	if [ -z "$name" ]; then
		printf "logs are in %s\n" "$LOG_DIR"
		return
	fi
	tail -n 80 "$LOG_DIR/$name.log"
}

case "${1:-}" in
	start) start ;;
	stop) stop ;;
	restart) stop; start ;;
	status) status ;;
	logs) logs "${2:-}" ;;
	*)
		printf "Usage: %s {start|stop|restart|status|logs [api|web]}\n" "$0"
		exit 2
		;;
esac
