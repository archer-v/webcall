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

## Follow-up Development Summary

This section captures the subsequent work performed after the initial session notes.

### Call Controls And Room Chat

The web UI was extended from a basic media demo into a more complete call surface:

- Added microphone enable/disable.
- Added camera enable/disable.
- Added speaker mute/unmute.
- Added local preview hide/show.
- Added fullscreen mode for the video stage.
- Added remote participant indicators for disabled microphone and disabled camera.
- Added clearer local media error messages for permission denied, missing camera/microphone, and busy devices.
- Added "user unavailable" notification when calling an offline or non-existent number.
- Added a simple room chat using LiveKit data messages.
- Moved debug telemetry behind a collapsible log panel.

The UI controls were then compacted to icon-only buttons. The fullscreen control was placed directly on the video surface.

### UX Layout Iteration

The video layout was changed so the remote participant video is the primary surface:

- Remote video became the main video tile.
- Local video moved to a small overlay on top of the remote video.
- Local video overlay is rendered only after a local camera track is actually obtained.
- The local overlay label is disabled in UI, but left in code behind `SHOW_LOCAL_VIDEO_LABEL` for future reuse.
- Remote video width was reduced to a comfortable desktop size, then adjusted so video plus open chat use available desktop width.
- Chat opens by default on desktop.
- Chat collapses into a compact icon panel and shows an unread badge when messages arrive while collapsed.
- On mobile, the visual order was corrected to video, then call controls, then chat.
- Mobile call controls were restored to a horizontal compact layout.
- Chat send action became an icon-only blue circular button.
- The hangup icon size was normalized on mobile.

The top identity area was also simplified:

- App heading changed to `Быстрый звонок 1 на 1`.
- `Ваш ID` and online status were merged into one compact row.
- The numeric ID no longer looks like an input field.
- Clicking the numeric ID copies it to the clipboard and shows a short confirmation message.

Related commit:

- `540df7c Refine call layout UX`

### Production Packaging

The project was prepared for a single-node production demo deployment.

Added:

- `deploy/app.Dockerfile`: multi-stage Docker image that builds the React/Vite frontend and Go API into one runtime image.
- `.dockerignore`.
- Go static frontend serving through `STATIC_DIR`.
- SPA fallback to `index.html` for client-side routes.
- Tests for the static fallback.
- `deploy/docker-compose.prod.yml`: self-contained compose stack with app, nginx, LiveKit, Redis, and coturn.
- `deploy/nginx/prod.conf.template`: nginx gateway for app domain and LiveKit WSS domain.
- `deploy/prod.env.example`.
- `docs/production-demo.md`.
- npm scripts for production compose:
  - `prod:config`
  - `prod:up`
  - `prod:down`
  - `prod:logs`

The compose setup generates LiveKit and coturn runtime configs from environment variables instead of requiring manual secret synchronization in committed YAML files.

Related commit:

- `6efa666 Add production deployment tooling`

### Host-Nginx Server Deployment

For the real demonstration server, the deployment model was adjusted because nginx already runs on the host.

Server parameters:

- Server IP: `103.251.167.74`.
- SSH port: `27015`.
- SSH user: `root`.
- Deployment directory: `/opt/webcall`.
- Public domain: `call.serverdown.ru`.

Added:

- `deploy/docker-compose.server.yml`: compose stack without containerized nginx.
- `deploy/nginx/server-http.conf.template`: temporary HTTP config for ACME challenge.
- `deploy/nginx/server.conf.template`: HTTPS config for host nginx.
- `deploy/server.env.example`: server deployment parameters without secrets.
- `scripts/deploy-prod.sh`: server deployment script.

The server script supports:

- `prepare`: install missing packages, configure firewall, install nginx config, issue certificate, load or pull image, and start compose.
- `update`: sync config, update image, restart compose, and reload nginx.
- `cert`: install HTTP/HTTPS nginx config and issue or refresh the certificate path.

Image source modes:

- `local-image`: build the Docker image locally, stream it over SSH, and load it on the server.
- `pull`: pull `APP_IMAGE` directly on the server, intended for future CI/CD registry usage.

The production demo uses one public domain:

- App: `https://call.serverdown.ru/`
- LiveKit signaling: `wss://call.serverdown.ru/livekit`

nginx proxies:

- `/` to the app container on localhost.
- `/livekit/` to the LiveKit HTTP/WebSocket endpoint on localhost.

### Server Deployment Notes

During deployment, Let's Encrypt initially failed with a timeout on port `80`. Investigation showed:

- DNS resolved `call.serverdown.ru` to `103.251.167.74`.
- nginx was listening on port `80`.
- iptables allowed port `80` only from `tun+` interfaces.

The deploy script was updated to open and persist the required public ports when the server uses the existing `SYSTEM_SERVICES` iptables chain:

- `80/tcp`
- `443/tcp`
- `7881/tcp`
- `55000-55100/udp`
- `3478/tcp`
- `3478/udp`
- `56000-56100/udp`

The host nginx version was `1.22`, which does not support the newer `http2 on;` directive. The nginx templates were adjusted to use `listen 443 ssl http2;`.

The final server deployment succeeded:

- Docker was installed.
- Certbot was installed.
- Let's Encrypt certificate for `call.serverdown.ru` was issued.
- Certificate expiry: `2026-07-30`.
- App, Redis, LiveKit, and coturn containers started under `/opt/webcall`.
- Public checks passed for:
  - `https://call.serverdown.ru/`
  - `https://call.serverdown.ru/healthz`
  - `POST https://call.serverdown.ru/api/sessions/anonymous`
  - `https://call.serverdown.ru/livekit/`

### Verification Run

The following checks were run during this phase:

- `bash -n scripts/deploy-prod.sh`
- `docker compose --env-file deploy/prod.env.example -f deploy/docker-compose.prod.yml config --quiet`
- `docker compose --env-file deploy/server.env -f deploy/docker-compose.server.yml config --quiet`
- `docker compose --env-file deploy/prod.env.example -f deploy/docker-compose.prod.yml build app`
- temporary `docker run` smoke test for the app image
- `npm run test:api`
- `npm run test:web -- --run`
- `npm --workspace apps/web run build`

### Current Production Demo Limitations

- The Go API still uses in-memory session, user, presence, and call state.
- Restarting the app container invalidates anonymous sessions and active calls.
- The demo deployment is single-node.
- Redis is used by LiveKit now; application state migration to Redis/PostgreSQL remains a later architecture block.
- TURN credentials and LiveKit secrets are stored only in the local ignored `deploy/server.env` and in `/opt/webcall/server.env` on the server.
