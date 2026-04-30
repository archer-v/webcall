# WebCall Architecture

## Goal

WebCall is a browser-first application for fast 1-to-1 voice and video calls without mandatory registration. A user opens the app, gets an online identity, enters another user's numeric ID or email, and starts a call if the target user is online.

The first product scope is direct calls between two participants. The domain model is room-based from the start so group calls can be added later without replacing the core architecture.

## Accepted Decisions

- Backend language: Go.
- Frontend stack: React, TypeScript, Vite.
- Browser app should be PWA-ready.
- Media architecture: LiveKit as the WebRTC room/media layer.
- Go backend owns identity, sessions, presence, call orchestration, room metadata, and LiveKit token issuing.
- Redis will be used for distributed presence and event fan-out when multiple backend instances are deployed.
- PostgreSQL will be used for durable users, rooms, calls, and registered accounts.
- coturn will be used as STUN/TURN infrastructure.
- Users can be anonymous or registered.
- Calls are addressed by numeric ID first, email optionally for registered users.
- Local network development uses stable DNS names (`webcall.test`, `livekit.webcall.test`, and optional node names such as `dev1.webcall.test` / `livekit-dev1.webcall.test`) behind an HTTPS nginx gateway. Developer devices trust a local development CA; IP addresses are handled only by LAN DNS/hosts records and are not embedded into frontend code.

## Logical Components

- Web client: React PWA, call controls, incoming call dialog, LiveKit client integration.
- API service: REST endpoints for identity, lookup, call creation, and room/token operations.
- Realtime gateway: WebSocket connection for presence and call events.
- Call service: validates target availability, creates rooms, tracks call lifecycle.
- Identity service: anonymous sessions now, registered users later.
- LiveKit: WebRTC rooms, media transport, reconnect behavior, future conference support.
- Dev HTTPS gateway: nginx terminates local TLS for the web app and LiveKit WSS endpoint.
- Redis: presence and cross-instance realtime delivery.
- PostgreSQL: durable application state.

## Call Flow

1. Browser opens the app and creates or restores a session.
2. Backend returns user ID, numeric ID, and session token.
3. Browser opens a WebSocket using the session token.
4. Backend marks the user online.
5. Caller enters callee numeric ID or email.
6. Backend checks whether the callee is online and not busy.
7. Backend creates a logical room and call.
8. Backend sends `call.incoming` to the callee through the realtime gateway.
9. Callee accepts or rejects.
10. On accept, backend issues LiveKit room tokens for both participants.
11. Clients connect to LiveKit and publish/subscribe to audio/video tracks.

The current demo implements the first complete LiveKit-oriented path with an in-memory store: anonymous identity, online presence, call request, incoming call event, call accept, token issuing, and browser-side LiveKit room connection. Persistence, Redis fan-out, and production LiveKit room administration are still later blocks.

## Scalability Model

The Go API is stateless except for WebSocket connections. In production, all mutable shared state required by multiple instances must move to Redis and PostgreSQL.

For thousands of simultaneous calls:

- Go API instances scale horizontally behind a load balancer.
- Redis stores online status and routes events between API instances.
- LiveKit nodes handle media rooms and can be scaled independently.
- coturn capacity is scaled separately because TURN relays media traffic for difficult networks.
- PostgreSQL stores durable records and is not in the hot path for media packets.

## Monorepo Layout

```text
apps/
  api/     Go backend and its own Go module
  web/     React frontend
deploy/   local and production deployment assets
docs/     architecture and API notes
scripts/  developer helper scripts
```
