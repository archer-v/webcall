# Development Plan

## Block 1: Foundation

- Create monorepo structure.
- Record architecture decisions.
- Add Go API skeleton.
- Add React/Vite web skeleton.
- Add local deploy files for Postgres, Redis, LiveKit, and coturn.
- Add basic backend and frontend tests.
- Build a simple demonstrator for anonymous identity, online status, and call request events.

## Block 2: LiveKit Integration

- Add LiveKit token issuing to Go backend.
- Issue short-lived room tokens after callee accepts a call.
- Send caller credentials through realtime `call.accepted`.
- Connect browser clients through LiveKit JS SDK.
- Add basic audio/video publish and remote track rendering.

Status: initial implementation is in place. Remaining work in this block is better device handling, reject/hangup propagation, and UI polish around browser media permissions.

## Block 3: Persistence and Redis Presence

- Add PostgreSQL migrations.
- Replace in-memory user/session/call state with repository interfaces and persistent stores.
- Add Redis-backed presence and pub/sub event fan-out.

## Block 4: Registration

- Add registered accounts by email.
- Keep anonymous flow as the default.
- Allow registered users to reserve email and numeric ID.

## Block 5: Production Hardening

- Add observability, structured logs, metrics, and tracing.
- Add rate limiting and abuse protection.
- Add TURN credential rotation.
- Add deployment manifests and CI.
