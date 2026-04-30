# Development Session 2026-04-30

## Context

The goal is a simple browser-based 1-to-1 voice/video calling app with a Go backend and React/Vite frontend. Calls are addressed by numeric ID or email. The architecture is room-based from the start so conferences can be added later.

Current stack decisions:

- Backend: Go, chi, gorilla/websocket.
- Frontend: React, TypeScript, Vite, livekit-client.
- Media: LiveKit self-hosted in Docker Compose.
- Local infra: PostgreSQL, Redis, coturn, LiveKit, nginx HTTPS gateway.
- Development URL: `https://webcall.test`.
- LiveKit development URL: `wss://livekit.webcall.test`.

## Implemented Foundation

Initial monorepo structure was created:

- `apps/api` for Go API.
- `apps/web` for React frontend.
- `deploy` for Docker Compose and service configs.
- `docs` for architecture and API notes.
- `scripts` for local development helpers.

The demo supports:

- anonymous session creation;
- numeric ID assignment;
- WebSocket presence;
- call creation by target ID/email;
- incoming call notification;
- call accept;
- LiveKit token issuing;
- LiveKit room connect;
- local/remote audio/video publication and subscription;
- call end notification to the peer;
- browser-side telemetry sent to backend logs.

## Dev Environment

The dev environment was wrapped in scripts to prevent forgotten background processes:

- `npm run dev:start`
- `npm run dev:stop`
- `npm run dev:restart`
- `npm run dev:status`
- `npm run infra:start`
- `npm run infra:stop`
- `npm run infra:restart`
- `npm run infra:status`

The dev manager stores PID and log files in `.dev/` and stops process groups.

## HTTPS And LAN Testing

Camera and microphone access failed on `http://192.168.x.x` because browsers expose `navigator.mediaDevices.getUserMedia` only in secure contexts. `localhost` is a development exception, LAN HTTP is not.

The chosen durable dev solution:

- Use stable local DNS names instead of raw IP addresses.
- Terminate HTTPS in nginx.
- Generate a local development certificate.
- Trust the development CA on desktop and mobile test devices.

Implemented names:

- `webcall.test`
- `livekit.webcall.test`
- optional node-specific names such as `dev1.webcall.test` and `livekit-dev1.webcall.test`.

`npm run certs:dev` creates certificates in `deploy/certs/`. If `mkcert` is available it is used; otherwise a local OpenSSL CA is generated. Certificate files are excluded from git.

## Media Stability Investigation

Observed behavior: after accepting a call, media periodically stopped and reconnected every 15-30 seconds.

Log findings:

- Browser telemetry showed repeated `livekit.connection.state` transitions to `reconnecting`, followed by `connected`.
- LiveKit logs showed `participant closing` with `reason=CLIENT_REQUEST_LEAVE`, then a new `starting RTC session` for the same identity.
- nginx logs showed requests to `/rtc/v1...` returning `404` with LiveKit server `v1.8.4`.

Actions taken:

- Updated self-hosted LiveKit image from `livekit/livekit-server:v1.8` to `v1.9.12` to better match `livekit-client 2.18.8`.
- Changed media publishing from parallel audio/video publication to sequential publication to avoid SDP negotiation conflicts.
- Removed the outer timeout around `localParticipant.publishTrack`, because it did not cancel the underlying LiveKit operation and could leave in-flight publish work behind.

## UI And Session Improvements

Added:

- `peerNumericId` in frontend telemetry events.
- Numeric IDs of caller/callee in call payloads.
- A pulsing incoming call banner.
- A simple generated ringtone for incoming calls.
- Cookie-based session token persistence via `webcall_session`.
- Backend endpoint `GET /api/sessions/current` to restore the current anonymous identity from the saved session token.

Known limitation:

- Sessions are still stored in memory. A Go API restart invalidates saved session cookies and causes a new numeric ID to be assigned. Durable identity persistence requires moving sessions/users to PostgreSQL.

## Verification

The following checks were run successfully after the latest changes:

- `npm --workspace apps/web run build`
- `npm run test:web -- --run`
- `npm run test:api`
- Docker Compose infra status showed LiveKit `v1.9.12`, nginx, coturn, PostgreSQL, and Redis running.

## Current Open Risks

- Media stability should be retested after the LiveKit upgrade and sequential publish change.
- If reconnects continue, collect clean logs from a fresh call and compare browser telemetry with LiveKit logs.
- Persistent anonymous identity should be moved from in-memory storage to PostgreSQL in a later block.
