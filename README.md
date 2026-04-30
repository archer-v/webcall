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
docker compose -f deploy/docker-compose.yml up
```

Redis is exposed on host port `6380` to avoid colliding with a locally installed Redis. Containers still reach it as `redis:6379`.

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
LIVEKIT_URL=ws://localhost:7880 LIVEKIT_API_KEY=devkey LIVEKIT_API_SECRET=devsecretdevsecretdevsecretdevsecret npm run dev:restart
```
