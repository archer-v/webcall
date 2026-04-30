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
- `call.unavailable`

Client events:

- `ping`
- `call.accept`
- `call.reject`
- `call.end`
