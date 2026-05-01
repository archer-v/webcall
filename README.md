# WebCall

Browser-first voice and video calling app. The current repository contains the first foundation block: architecture docs, Go API skeleton, React/Vite web demo, and local infrastructure manifests.

## Development

Start the API:

```sh
npm run dev:start
```

Stop the dev environment:

```sh
npm run dev:stop
```

Restart the dev environment:

```sh
npm run dev:restart
```

Check status:

```sh
npm run dev:status
```

The dev manager stores PID and log files under `.dev/` and stops full process groups, including child processes created by `go run` and Vite.

You can still run services manually when needed:

```sh
./scripts/dev-api.sh
npm run dev:web
```

Run tests:

```sh
npm run test:api
npm run test:web
```

Start local infrastructure:

```sh
npm run certs:dev
npm run infra:start
```

Redis is exposed on host port `6380` to avoid colliding with a locally installed Redis. Containers still reach it as `redis:6379`.
The infra manager detects the LAN IP and passes it to LiveKit as `LIVEKIT_NODE_IP`, so phones on the same local network can reach media ports.

### LAN media testing

Browsers expose camera and microphone APIs only in a secure context. `http://localhost` is treated as secure for development, but `http://192.168.x.x` is not. For local network testing use the repository HTTPS gateway:

```sh
npm run certs:dev
npm run infra:restart
npm run dev:https:restart
```

The development URLs are:

- `https://webcall.test`
- `wss://livekit.webcall.test`

For multiple development nodes in the same LAN, use one-label node names under the same zone:

- node 1 app: `https://dev1.webcall.test`
- node 1 LiveKit: `wss://livekit-dev1.webcall.test`
- node 2 app: `https://dev2.webcall.test`
- node 2 LiveKit: `wss://livekit-dev2.webcall.test`

The generated certificate covers `webcall.test` and `*.webcall.test`.

The nginx gateway listens on host HTTPS port `443`. Plain HTTP redirect is exposed on `8088` by default to avoid collisions with local web servers. Override with `DEV_HTTP_PORT` or `DEV_HTTPS_PORT` when needed.

The names must resolve to the developer machine running Docker. The recommended setup is a local DNS override on the router or LAN DNS server:

```text
<developer-machine-lan-ip> webcall.test livekit.webcall.test
```

For named nodes, add the matching node records, for example:

```text
<node-1-lan-ip> dev1.webcall.test livekit-dev1.webcall.test
<node-2-lan-ip> dev2.webcall.test livekit-dev2.webcall.test
```

For single-machine testing, `/etc/hosts` is enough. For phone testing, configure the LAN DNS/router so mobile devices receive the same mapping.

`npm run certs:dev` creates certificates under `deploy/certs/`. If `mkcert` is installed, it uses mkcert. Otherwise it creates a local OpenSSL CA and prints the CA file path. Trust that CA on every browser/device used for LAN tests.

When using a node-specific LiveKit domain, start the app with the matching URL:

```sh
LIVEKIT_URL=wss://livekit-dev1.webcall.test npm run dev:restart
```

Temporary browser-only workaround, useful when HTTPS is not configured:

- Chrome desktop: open `chrome://flags/#unsafely-treat-insecure-origin-as-secure`, add `http://192.168.x.x:5173`, enable the flag, and restart the browser.
- Chrome Android: use the same flag page on the phone.

For production and realistic staging, replace the local CA with a certificate from a trusted public or private PKI.

## Production Demo

The repository includes a Docker Compose setup for a single-node demo deployment. It builds one application image containing the Go API and compiled React frontend, then starts nginx, LiveKit, Redis, and coturn.

See [docs/production-demo.md](docs/production-demo.md).

Short form:

```sh
cp deploy/prod.env.example deploy/prod.env
# edit deploy/prod.env and add TLS files under deploy/prod/certs/
npm run prod:up
```

## Current Demo

- Anonymous session creation.
- Numeric user ID display.
- WebSocket presence connection.
- Call request API by target numeric ID or email.
- Incoming call event delivery when the callee is online.
- Accept call flow with LiveKit room token issuing.
- Browser connection to LiveKit through `livekit-client`.

For local media calls, start LiveKit from `deploy/docker-compose.yml` and run the API with matching development credentials:

```sh
LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=devsecretdevsecretdevsecretdevsecret npm run dev:restart
```
