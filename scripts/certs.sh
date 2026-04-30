#!/usr/bin/env sh
set -eu

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
CERT_DIR="$ROOT_DIR/deploy/certs"
CA_KEY="$CERT_DIR/webcall-dev-ca-key.pem"
CA_CERT="$CERT_DIR/webcall-dev-ca.pem"
SERVER_KEY="$CERT_DIR/webcall-dev-key.pem"
SERVER_CERT="$CERT_DIR/webcall-dev.pem"
CSR="$CERT_DIR/webcall-dev.csr"
EXT="$CERT_DIR/webcall-dev.ext"

ensure_dirs() {
	mkdir -p "$CERT_DIR"
}

generate_with_mkcert() {
	mkcert -cert-file "$SERVER_CERT" -key-file "$SERVER_KEY" webcall.test "*.webcall.test" localhost 127.0.0.1
	printf "certificates created with mkcert\n"
	printf "mkcert root CA: %s\n" "$(mkcert -CAROOT)"
}

generate_with_openssl() {
	if [ ! -f "$CA_CERT" ] || [ ! -f "$CA_KEY" ]; then
		openssl req -x509 -newkey rsa:4096 -sha256 -days 3650 -nodes \
			-keyout "$CA_KEY" \
			-out "$CA_CERT" \
			-subj "/CN=WebCall Dev CA"
	fi

	openssl req -new -newkey rsa:2048 -nodes \
		-keyout "$SERVER_KEY" \
		-out "$CSR" \
		-subj "/CN=webcall.test"

	cat >"$EXT" <<EOF
authorityKeyIdentifier=keyid,issuer
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:webcall.test,DNS:*.webcall.test,DNS:localhost,IP:127.0.0.1
EOF

	openssl x509 -req -in "$CSR" \
		-CA "$CA_CERT" \
		-CAkey "$CA_KEY" \
		-CAcreateserial \
		-out "$SERVER_CERT" \
		-days 825 \
		-sha256 \
		-extfile "$EXT"

	rm -f "$CSR" "$EXT"
	printf "certificates created with openssl local CA\n"
	printf "trust this CA on developer devices: %s\n" "$CA_CERT"
}

case "${1:-generate}" in
	generate)
		ensure_dirs
		if command -v mkcert >/dev/null 2>&1; then
			generate_with_mkcert
		else
			generate_with_openssl
		fi
		;;
	info)
		printf "certificate: %s\n" "$SERVER_CERT"
		printf "key:         %s\n" "$SERVER_KEY"
		printf "local CA:    %s\n" "$CA_CERT"
		;;
	*)
		printf "Usage: %s {generate|info}\n" "$0"
		exit 2
		;;
esac
