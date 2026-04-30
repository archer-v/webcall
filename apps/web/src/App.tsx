import React from "react";
import { Mic, MicOff, Phone, PhoneOff, Video, Wifi } from "lucide-react";
import { createLocalAudioTrack, createLocalVideoTrack, Room, RoomEvent, Track } from "livekit-client";
import type { LocalTrack, RemoteTrack } from "livekit-client";

type Session = {
  userId: string;
  numericId: string;
  sessionToken: string;
};

type AppEvent = {
  eventId?: string;
  timestamp?: string;
  clientId?: string;
  userId?: string;
  numericId?: string;
  callId?: string;
  roomId?: string;
  peerNumericId?: string;
  type: string;
  data?: Record<string, unknown>;
};

type RoomCredentials = {
  roomId: string;
  url: string;
  token: string;
};

type IncomingCall = {
  callId: string;
  roomId: string;
  callerId: string;
  callerNumericId: string;
};

type RingHandle = {
  context: AudioContext;
  timer: ReturnType<typeof setInterval>;
};

type AudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

export function App() {
  const [session, setSession] = React.useState<Session | null>(null);
  const [target, setTarget] = React.useState("");
  const [events, setEvents] = React.useState<AppEvent[]>([]);
  const [status, setStatus] = React.useState("offline");
  const [incomingCall, setIncomingCall] = React.useState<IncomingCall | null>(null);
  const [callState, setCallState] = React.useState("idle");
  const [mediaError, setMediaError] = React.useState("");
  const [room, setRoom] = React.useState<Room | null>(null);
  const joiningRef = React.useRef(false);
  const roomRef = React.useRef<Room | null>(null);
  const sessionRef = React.useRef<Session | null>(null);
  const activeCallIDRef = React.useRef("");
  const activeRoomIDRef = React.useRef("");
  const localTracksRef = React.useRef<LocalTrack[]>([]);
  const clientIDRef = React.useRef(getClientID());
  const activePeerNumericIDRef = React.useRef("");
  const ringtoneRef = React.useRef<RingHandle | null>(null);
  const localVideoRef = React.useRef<HTMLVideoElement | null>(null);
  const remoteMediaRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    void createSession().then((nextSession) => {
      sessionRef.current = nextSession;
      setSession(nextSession);
      pushEvent({ type: "session.created" }, nextSession);
    });
  }, []);

  React.useEffect(() => {
    if (!session) return;
    const protocol = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${protocol}://${location.host}/ws?token=${session.sessionToken}`);
    socket.onopen = () => setStatus("online");
    socket.onclose = () => setStatus("offline");
    socket.onmessage = (message) => {
      const event = JSON.parse(message.data) as AppEvent;
      pushEvent({ type: `ws.${event.type}`, data: event.data });
      if (event.type === "call.incoming") {
        const incoming = event.data as IncomingCall;
        activeCallIDRef.current = incoming.callId;
        activeRoomIDRef.current = incoming.roomId;
        activePeerNumericIDRef.current = incoming.callerNumericId;
        setIncomingCall(incoming);
      }
      if (event.type === "call.accepted") {
        const accepted = event.data as { callId: string; room: RoomCredentials; calleeNumericId?: string };
        activeCallIDRef.current = accepted.callId;
        activeRoomIDRef.current = accepted.room.roomId;
        activePeerNumericIDRef.current = accepted.calleeNumericId ?? activePeerNumericIDRef.current;
        void joinRoom(accepted.room, accepted.callId);
      }
      if (event.type === "call.ended") {
        const ended = event.data as { callId: string; roomId: string; endedBy: string };
        pushEvent({ type: "call.ended.remote", callId: ended.callId, roomId: ended.roomId, data: { endedBy: ended.endedBy } });
        cleanupCall();
      }
    };
    return () => socket.close();
  }, [session]);

  React.useEffect(() => {
    if (incomingCall) {
      startRingtone(ringtoneRef);
      return () => stopRingtone(ringtoneRef);
    }
    stopRingtone(ringtoneRef);
    return undefined;
  }, [incomingCall]);

  React.useEffect(() => {
    return () => {
      roomRef.current?.disconnect();
    };
  }, []);

  async function startCall() {
    if (!session || !target.trim()) return;
    const targetValue = target.trim();
    setCallState("ringing");
    activePeerNumericIDRef.current = targetValue;
    const response = await fetch("/api/calls", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.sessionToken}`,
      },
      body: JSON.stringify({ target: targetValue }),
    });
    const data = await response.json();
    if (response.ok) {
      activeCallIDRef.current = data.callId;
      activeRoomIDRef.current = data.roomId;
      activePeerNumericIDRef.current = data.calleeNumericId ?? targetValue;
    }
    pushEvent({ type: response.ok ? "call.created" : "call.failed", callId: data.callId, roomId: data.roomId, data });
    if (!response.ok) {
      setCallState("idle");
    }
  }

  async function acceptCall() {
    if (!session || !incomingCall) return;
    const response = await fetch(`/api/calls/${incomingCall.callId}/accept`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session.sessionToken}`,
      },
    });
    const data = await response.json();
    pushEvent({ type: response.ok ? "call.accepted.local" : "call.accept.failed", data });
    if (response.ok) {
      stopRingtone(ringtoneRef);
      setIncomingCall(null);
      const credentials = (data as { room: RoomCredentials }).room;
      activeRoomIDRef.current = credentials.roomId;
      await joinRoom(credentials, incomingCall.callId);
    }
  }

  async function joinRoom(credentials: RoomCredentials, callID = activeCallIDRef.current) {
    if (joiningRef.current || roomRef.current) {
      pushEvent({ type: "livekit.join.ignored", callId: callID, roomId: credentials.roomId, data: { reason: "already_joining_or_connected" } });
      return;
    }

    let nextRoom: Room | null = null;
    try {
      joiningRef.current = true;
      setMediaError("");
      setCallState("connecting");
      activeCallIDRef.current = callID;
      activeRoomIDRef.current = credentials.roomId;
      const liveKitURL = resolveLiveKitURL(credentials.url);
      pushEvent({ type: "livekit.connect.start", callId: callID, roomId: credentials.roomId, data: { url: liveKitURL, originalUrl: credentials.url } });
      nextRoom = new Room({ adaptiveStream: true, dynacast: true });

      nextRoom.on(RoomEvent.ConnectionStateChanged, (state) => {
        pushEvent({ type: "livekit.connection.state", callId: callID, roomId: credentials.roomId, data: { state } });
      });
      nextRoom.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        pushEvent({ type: "livekit.track.subscribed", callId: callID, roomId: credentials.roomId, data: { kind: track.kind, source: track.source } });
        attachRemoteTrack(track);
      });
      nextRoom.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        pushEvent({ type: "livekit.track.unsubscribed", callId: callID, roomId: credentials.roomId, data: { kind: track.kind, source: track.source } });
        track.detach().forEach((element) => element.remove());
      });
      nextRoom.on(RoomEvent.Disconnected, (reason) => {
        pushEvent({ type: "livekit.disconnected", callId: activeCallIDRef.current, roomId: activeRoomIDRef.current, data: { reason } });
        setCallState("idle");
        setRoom(null);
        roomRef.current = null;
        joiningRef.current = false;
        stopLocalTracks();
        clearRemoteMedia();
      });

      await nextRoom.connect(liveKitURL, credentials.token);
      roomRef.current = nextRoom;
      setRoom(nextRoom);
      setCallState("active");
      pushEvent({ type: "livekit.connect.ok", callId: callID, roomId: credentials.roomId });
      joiningRef.current = false;

      void publishLocalMedia(nextRoom, callID, credentials.roomId);
    } catch (error) {
      joiningRef.current = false;
      roomRef.current = null;
      nextRoom?.disconnect();
      setCallState("idle");
      setMediaError(error instanceof Error ? error.message : "Не удалось подключиться к комнате");
      pushEvent({ type: "livekit.connect.failed", callId: callID, roomId: credentials.roomId, data: { message: errorMessage(error) } });
    }
  }

  async function publishLocalMedia(activeRoom: Room, callID: string, roomID: string) {
    await publishTrack(activeRoom, callID, roomID, "audio", async () => createLocalAudioTrack());
    await publishTrack(activeRoom, callID, roomID, "video", async () =>
      createLocalVideoTrack({
        resolution: {
          width: 640,
          height: 360,
          frameRate: 24,
        },
      }),
    );
  }

  async function publishTrack(activeRoom: Room, callID: string, roomID: string, name: "audio" | "video", createTrack: () => Promise<LocalTrack>) {
    try {
      pushEvent({ type: `livekit.${name}.create.start`, callId: callID, roomId: roomID });
      assertMediaDevicesAvailable();
      const track = await withTimeout(createTrack(), 10_000, `${name} track create timeout`);
      localTracksRef.current = [...localTracksRef.current, track];
      attachLocalTrack(track);
      pushEvent({ type: `livekit.${name}.publish.start`, callId: callID, roomId: roomID, data: { kind: track.kind, source: track.source, mediaStreamTrackId: track.mediaStreamTrack.id } });
      await activeRoom.localParticipant.publishTrack(track);
      pushEvent({ type: `livekit.${name}.publish.ok`, callId: callID, roomId: roomID, data: { kind: track.kind, source: track.source, mediaStreamTrackId: track.mediaStreamTrack.id } });
    } catch (error) {
      const message = errorMessage(error);
      setMediaError((current) => [current, `${name}: ${message}`].filter(Boolean).join("; "));
      pushEvent({ type: `livekit.${name}.publish.failed`, callId: callID, roomId: roomID, data: { message } });
    }
  }

  async function hangup() {
    const callID = activeCallIDRef.current;
    const roomID = activeRoomIDRef.current;
    pushEvent({ type: "call.end.local", callId: callID, roomId: roomID });
    cleanupCall();
    if (sessionRef.current && callID) {
      try {
        await fetch(`/api/calls/${callID}/end`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${sessionRef.current.sessionToken}`,
          },
        });
      } catch (error) {
        pushEvent({ type: "call.end.failed", callId: callID, roomId: roomID, data: { message: errorMessage(error) } });
      }
    }
  }

  function cleanupCall() {
    roomRef.current?.disconnect();
    joiningRef.current = false;
    roomRef.current = null;
    setRoom(null);
    setCallState("idle");
    setIncomingCall(null);
    stopRingtone(ringtoneRef);
    activeCallIDRef.current = "";
    activeRoomIDRef.current = "";
    activePeerNumericIDRef.current = "";
    stopLocalTracks();
    clearRemoteMedia();
  }

  function attachLocalTrack(track: LocalTrack) {
    if (track.kind === Track.Kind.Video && localVideoRef.current) {
      track.attach(localVideoRef.current);
      void localVideoRef.current.play();
      pushEvent({
        type: "local.video.attached",
        data: {
          mediaStreamTrackId: track.mediaStreamTrack.id,
          readyState: track.mediaStreamTrack.readyState,
          muted: track.mediaStreamTrack.muted,
        },
      });
    }
  }

  function attachRemoteTrack(track: RemoteTrack) {
    const container = remoteMediaRef.current;
    if (!container) return;
    const element = track.attach();
    element.autoplay = true;
    if (element instanceof HTMLVideoElement) {
      element.playsInline = true;
    }
    container.appendChild(element);
  }

  function clearRemoteMedia() {
    remoteMediaRef.current?.replaceChildren();
  }

  function stopLocalTracks() {
    for (const track of localTracksRef.current) {
      track.detach().forEach((element) => element.remove());
      track.stop();
    }
    localTracksRef.current = [];
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
  }

  function pushEvent(event: AppEvent, explicitSession = sessionRef.current) {
    const enriched: AppEvent = {
      eventId: createClientID(),
      timestamp: new Date().toISOString(),
      clientId: clientIDRef.current,
      userId: explicitSession?.userId,
      numericId: explicitSession?.numericId,
      callId: event.callId ?? activeCallIDRef.current,
      roomId: event.roomId ?? activeRoomIDRef.current,
      peerNumericId: event.peerNumericId ?? activePeerNumericIDRef.current,
      ...event,
    };
    setEvents((current) => [enriched, ...current].slice(0, 30));
    void sendClientEvent(enriched, explicitSession);
  }

  return (
    <main className="shell">
      <section className="panel">
        <header className="topbar">
          <div>
            <h1>WebCall</h1>
            <p>Быстрый звонок 1 на 1 по цифровому ID или email</p>
          </div>
          <span className={`status ${status}`}>
            <Wifi size={16} />
            {status}
          </span>
        </header>

        <div className="identity">
          <span>Ваш ID</span>
          <strong>{session?.numericId ?? "создается..."}</strong>
        </div>

        {incomingCall ? (
          <div className="incoming ringing">
            <div>
              <span>Входящий звонок</span>
              <strong>{incomingCall.callerNumericId}</strong>
            </div>
            <button onClick={acceptCall}>
              <Phone size={18} />
              Принять
            </button>
          </div>
        ) : null}

        <div className="callbar">
          <input
            aria-label="ID или email абонента"
            value={target}
            onChange={(event) => setTarget(event.target.value)}
            placeholder="ID или email абонента"
          />
          <button onClick={startCall} disabled={!session || !target.trim()}>
            <Phone size={18} />
            Позвонить
          </button>
        </div>

        <div className="stage">
          <div className="video-tile local">
            <video ref={localVideoRef} autoPlay muted playsInline />
            <span>
              <Video size={18} />
              Локальное видео
            </span>
          </div>
          <div className="video-tile remote" ref={remoteMediaRef}>
            <span>
              <Video size={18} />
              Видео абонента
            </span>
          </div>
        </div>

        <div className="controls">
          <span className={`call-state ${callState}`}>
            {callState === "active" ? <Mic size={16} /> : <MicOff size={16} />}
            {callState}
          </span>
          <button onClick={() => void hangup()} disabled={callState === "idle"}>
            <PhoneOff size={18} />
            Завершить
          </button>
        </div>

        {mediaError ? <p className="error">{mediaError}</p> : null}

        <section className="events" aria-label="События">
          {events.length === 0 ? <p>События звонков появятся здесь.</p> : null}
          {events.map((event, index) => (
            <pre key={index}>{JSON.stringify(event, null, 2)}</pre>
          ))}
        </section>
      </section>
    </main>
  );
}

function startRingtone(ringtoneRef: React.MutableRefObject<RingHandle | null>) {
  if (ringtoneRef.current) return;

  const AudioContextClass = window.AudioContext ?? (window as AudioWindow).webkitAudioContext;
  if (!AudioContextClass) return;

  const context = new AudioContextClass();
  const beep = () => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = 760;
    gain.gain.setValueAtTime(0.0001, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.08, context.currentTime + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.34);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + 0.36);
  };

  void context.resume().then(beep).catch(() => undefined);
  const timer = setInterval(() => {
    void context.resume().then(beep).catch(() => undefined);
  }, 1400);
  ringtoneRef.current = { context, timer };
}

function stopRingtone(ringtoneRef: React.MutableRefObject<RingHandle | null>) {
  const handle = ringtoneRef.current;
  if (!handle) return;
  clearInterval(handle.timer);
  void handle.context.close().catch(() => undefined);
  ringtoneRef.current = null;
}

async function sendClientEvent(event: AppEvent, session: Session | null) {
  if (!session) return;
  try {
    await fetch("/api/client-events", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.sessionToken}`,
      },
      body: JSON.stringify(event),
    });
  } catch {
    // Client-side telemetry must never affect the call flow.
  }
}

function getClientID(): string {
  const key = "webcall.clientId";
  const existing = sessionStorage.getItem(key);
  if (existing) return existing;
  const next = createClientID();
  sessionStorage.setItem(key, next);
  return next;
}

function createClientID(): string {
  if (globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }

  const bytes = new Uint8Array(16);
  if (globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }

  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timeout = setTimeout(() => reject(new Error(message)), timeoutMs);
      }),
    ]);
  } finally {
    if (timeout) {
      clearTimeout(timeout);
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function resolveLiveKitURL(rawURL: string): string {
  const url = new URL(rawURL);
  if (["localhost", "127.0.0.1", "0.0.0.0"].includes(url.hostname)) {
    url.hostname = window.location.hostname;
  }
  return url.toString();
}

function assertMediaDevicesAvailable() {
  const mediaDevices = (navigator as Navigator & { mediaDevices?: MediaDevices }).mediaDevices;
  if (typeof mediaDevices?.getUserMedia === "function") {
    return;
  }

  throw new Error(
    "Камера и микрофон доступны только в secure context. Для LAN-теста откройте приложение по HTTPS или разрешите этот HTTP origin как secure в настройках браузера.",
  );
}

async function createSession(): Promise<Session> {
  const existingToken = getCookie("webcall_session");
  if (existingToken) {
    const response = await fetch("/api/sessions/current", {
      headers: {
        Authorization: `Bearer ${existingToken}`,
      },
    });
    if (response.ok) {
      const restored = (await response.json()) as Omit<Session, "sessionToken">;
      return { ...restored, sessionToken: existingToken };
    }
    setCookie("webcall_session", "", -1);
  }

  const response = await fetch("/api/sessions/anonymous", { method: "POST" });
  if (!response.ok) {
    throw new Error("Failed to create session");
  }
  const session = (await response.json()) as Session;
  setCookie("webcall_session", session.sessionToken, 30);
  return session;
}

function getCookie(name: string): string {
  const prefix = `${name}=`;
  return document.cookie
    .split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(prefix))
    ?.slice(prefix.length) ?? "";
}

function setCookie(name: string, value: string, days: number) {
  const maxAge = Math.max(0, days * 24 * 60 * 60);
  document.cookie = `${name}=${value}; Path=/; Max-Age=${maxAge}; SameSite=Lax`;
}
