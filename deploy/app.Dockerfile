FROM node:22-alpine AS web-build

WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/package.json
RUN npm ci
COPY apps/web apps/web
RUN npm --workspace apps/web run build

FROM golang:1.25-alpine AS api-build

WORKDIR /src/apps/api
COPY apps/api/go.mod apps/api/go.sum ./
RUN go mod download
COPY apps/api ./
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/webcall-api ./cmd/api

FROM alpine:3.21

RUN addgroup -S webcall && adduser -S -G webcall webcall
WORKDIR /app

COPY --from=api-build /out/webcall-api /usr/local/bin/webcall-api
COPY --from=web-build /src/apps/web/dist /app/static

ENV ADDR=:8080
ENV STATIC_DIR=/app/static

EXPOSE 8080
USER webcall

CMD ["webcall-api"]
