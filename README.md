# WebCall

Browser-first voice and video calling app. The current repository contains the first foundation block: architecture docs, Go API skeleton, React/Vite web demo, and local infrastructure manifests.

## Development

Start the API:

```sh
./scripts/dev-api.sh
```

Start the web app:

```sh
npm run dev:web
```

Run tests:

```sh
npm run test:api
npm run test:web
```

Start local infrastructure:

```sh
docker compose -f deploy/docker-compose.yml up
```

## Current Demo

- Anonymous session creation.
- Numeric user ID display.
- WebSocket presence connection.
- Call request API by target numeric ID or email.
- Incoming call event delivery when the callee is online.

Real audio/video transport through LiveKit is planned for the next development block.
