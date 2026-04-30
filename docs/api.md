# API Draft

## HTTP

### `GET /healthz`

Returns service health.

### `POST /api/sessions/anonymous`

Creates an anonymous user session.

Response:

```json
{
  "userId": "usr_...",
  "numericId": "12345678",
  "sessionToken": "..."
}
```

### `POST /api/calls`

Creates a call request.

Request:

```json
{
  "target": "12345678"
}
```

### `POST /api/calls/{callId}/accept`

Accepts an incoming call. The authenticated user must be the callee.

Response:

```json
{
  "room": {
    "roomId": "room_...",
    "url": "ws://localhost:7880",
    "token": "..."
  }
}
```

The caller receives a `call.accepted` WebSocket event with its own room token.

Response:

```json
{
  "callId": "call_...",
  "roomId": "room_...",
  "status": "ringing"
}
```

## WebSocket

Connect:

```text
GET /ws?token=<sessionToken>
```

Server events:

- `presence.online`
- `call.incoming`
- `call.accepted`
- `call.unavailable`

Client events:

- `ping`
- `call.accept`
- `call.reject`
- `call.end`
