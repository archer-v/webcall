import React from "react";
import { Mic, MicOff, Phone, PhoneOff, Video, Wifi } from "lucide-react";
import { createLocalTracks, Room, RoomEvent, Track } from "livekit-client";
import type { LocalTrack, RemoteTrack } from "livekit-client";

type Session = {
  userId: string;
  numericId: string;
  sessionToken: string;
};

type AppEvent = {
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

export function App() {
  const [session, setSession] = React.useState<Session | null>(null);
  const [target, setTarget] = React.useState("");
  const [events, setEvents] = React.useState<AppEvent[]>([]);
  const [status, setStatus] = React.useState("offline");
  const [incomingCall, setIncomingCall] = React.useState<IncomingCall | null>(null);
  const [callState, setCallState] = React.useState("idle");
  const [mediaError, setMediaError] = React.useState("");
  const [room, setRoom] = React.useState<Room | null>(null);
  const localVideoRef = React.useRef<HTMLVideoElement | null>(null);
  const remoteMediaRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    void createSession().then(setSession);
  }, []);

  React.useEffect(() => {
    if (!session) return;
    const protocol = location.protocol === "https:" ? "wss" : "ws";
    const socket = new WebSocket(`${protocol}://${location.host}/ws?token=${session.sessionToken}`);
    socket.onopen = () => setStatus("online");
    socket.onclose = () => setStatus("offline");
    socket.onmessage = (message) => {
      const event = JSON.parse(message.data) as AppEvent;
      setEvents((current) => [event, ...current].slice(0, 8));
      if (event.type === "call.incoming") {
        setIncomingCall(event.data as IncomingCall);
      }
      if (event.type === "call.accepted") {
        void joinRoom((event.data as { room: RoomCredentials }).room);
      }
    };
    return () => socket.close();
  }, [session]);

  React.useEffect(() => {
    return () => {
      room?.disconnect();
    };
  }, [room]);

  async function startCall() {
    if (!session || !target.trim()) return;
    setCallState("ringing");
    const response = await fetch("/api/calls", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.sessionToken}`,
      },
      body: JSON.stringify({ target: target.trim() }),
    });
    const data = await response.json();
    setEvents((current) => [{ type: response.ok ? "call.created" : "call.failed", data }, ...current].slice(0, 8));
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
    setEvents((current) => [{ type: response.ok ? "call.accepted.local" : "call.accept.failed", data }, ...current].slice(0, 8));
    if (response.ok) {
      setIncomingCall(null);
      await joinRoom((data as { room: RoomCredentials }).room);
    }
  }

  async function joinRoom(credentials: RoomCredentials) {
    try {
      setMediaError("");
      setCallState("connecting");
      const nextRoom = new Room({ adaptiveStream: true, dynacast: true });

      nextRoom.on(RoomEvent.TrackSubscribed, (track: RemoteTrack) => {
        attachRemoteTrack(track);
      });
      nextRoom.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        track.detach().forEach((element) => element.remove());
      });
      nextRoom.on(RoomEvent.Disconnected, () => {
        setCallState("idle");
        setRoom(null);
        clearRemoteMedia();
      });

      await nextRoom.connect(credentials.url, credentials.token);
      const localTracks = await createLocalTracks({ audio: true, video: true });
      for (const track of localTracks) {
        await nextRoom.localParticipant.publishTrack(track);
        attachLocalTrack(track);
      }
      setRoom(nextRoom);
      setCallState("active");
    } catch (error) {
      setCallState("idle");
      setMediaError(error instanceof Error ? error.message : "Не удалось подключиться к комнате");
    }
  }

  function hangup() {
    room?.disconnect();
    setRoom(null);
    setCallState("idle");
    setIncomingCall(null);
    clearRemoteMedia();
  }

  function attachLocalTrack(track: LocalTrack) {
    if (track.kind === Track.Kind.Video && localVideoRef.current) {
      track.attach(localVideoRef.current);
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
          <div className="incoming">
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
          <button onClick={hangup} disabled={callState === "idle"}>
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

async function createSession(): Promise<Session> {
  const response = await fetch("/api/sessions/anonymous", { method: "POST" });
  if (!response.ok) {
    throw new Error("Failed to create session");
  }
  return response.json();
}
