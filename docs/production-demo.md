# Production Demo Deployment

This deployment is intended for a small public or private demo node. It builds one application image with the Go API and the compiled React frontend, then runs nginx, LiveKit, Redis, and coturn with Docker Compose.

## Prerequisites

- A Linux host with Docker and Docker Compose.
- DNS records for two names pointing to the host:
  - `webcall.example.com`
  - `livekit.webcall.example.com`
- TLS certificate files mounted as:
  - `deploy/prod/certs/fullchain.pem`
  - `deploy/prod/certs/privkey.pem`
- Open firewall ports:
  - `80/tcp`, `443/tcp`
  - `7881/tcp`
  - `55000-55100/udp`
  - `3478/tcp`, `3478/udp`
  - `56000-56100/udp`

## Configure

```sh
cp deploy/prod.env.example deploy/prod.env
```

Edit `deploy/prod.env` and set real domains, public IP, LiveKit secrets, and TURN credentials. The compose file generates LiveKit and coturn configs from this env file at startup.

## Run

```sh
docker compose --env-file deploy/prod.env -f deploy/docker-compose.prod.yml up -d --build
```

Check services:

```sh
docker compose --env-file deploy/prod.env -f deploy/docker-compose.prod.yml ps
docker compose --env-file deploy/prod.env -f deploy/docker-compose.prod.yml logs -f app nginx livekit
```

Stop:

```sh
docker compose --env-file deploy/prod.env -f deploy/docker-compose.prod.yml down
```

## Host Nginx Deployment

For a server that already has nginx on the host, use the server deployment script instead of the self-contained nginx compose file.

The current demo server parameters are stored in `deploy/server.env.example`:

- host: `103.251.167.74`
- SSH port: `27015`
- SSH user: `root`
- app directory: `/opt/webcall`
- public domain: `call.serverdown.ru`

Create the real local config with secrets:

```sh
cp deploy/server.env.example deploy/server.env
```

`deploy/server.env` is gitignored. Set strong values for `LIVEKIT_API_SECRET` and `TURN_PASSWORD`.

Prepare a fresh server:

```sh
npm run deploy:server:prepare
```

Update only the application and compose files:

```sh
npm run deploy:server:update
```

Refresh/reinstall nginx certificate config only:

```sh
npm run deploy:server:cert
```

The script installs Docker/certbot when needed, writes runtime files to `/opt/webcall`, installs `/etc/nginx/sites-enabled/webcall.conf`, opens the required firewall ports when the server uses the existing `SYSTEM_SERVICES` iptables chain, issues a Let's Encrypt certificate, and starts Docker Compose.

By default `IMAGE_SOURCE=local-image`, so the script builds `deploy/app.Dockerfile` locally, saves the image, and loads it on the server over SSH. For CI/CD, set `IMAGE_SOURCE=pull` and `APP_IMAGE` to a registry image that the server can pull.

## Notes

- The current application state is still in-memory inside the Go API. Restarting `app` clears anonymous sessions and active calls.
- Redis is used by LiveKit. The Go API will move presence and call state to Redis/PostgreSQL in a later block.
- For a real public production service, replace demo secrets, add persistent application storage, and run more than one LiveKit/TURN node as traffic grows.
