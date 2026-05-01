import React from "react";
import { Bug, Expand, Eye, EyeOff, MessageSquare, Mic, MicOff, Phone, PhoneOff, Send, Volume2, VolumeX, Video, VideoOff, Wifi } from "lucide-react";
import { createLocalAudioTrack, createLocalVideoTrack, Room, RoomEvent, Track } from "livekit-client";
import type { LocalTrack, Participant, RemoteParticipant, RemoteTrack, TrackPublication } from "livekit-client";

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

type ChatMessage = {
  id: string;
  senderNumericId: string;
  text: string;
  timestamp: string;
  local: boolean;
};

type RingHandle = {
  context: AudioContext;
  timer: ReturnType<typeof setInterval>;
};

type AudioWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

const SHOW_LOCAL_VIDEO_LABEL = false;

export function App() {
  const [session, setSession] = React.useState<Session | null>(null);
  const [target, setTarget] = React.useState("");
  const [events, setEvents] = React.useState<AppEvent[]>([]);
  const [status, setStatus] = React.useState("offline");
  const [incomingCall, setIncomingCall] = React.useState<IncomingCall | null>(null);
  const [callState, setCallState] = React.useState("idle");
  const [mediaError, setMediaError] = React.useState("");
  const [callNotice, setCallNotice] = React.useState("");
  const [room, setRoom] = React.useState<Room | null>(null);
  const [isMicEnabled, setIsMicEnabled] = React.useState(true);
  const [isCameraEnabled, setIsCameraEnabled] = React.useState(true);
  const [isLocalPreviewVisible, setIsLocalPreviewVisible] = React.useState(true);
  const [hasLocalVideoTrack, setHasLocalVideoTrack] = React.useState(false);
  const [isSpeakerEnabled, setIsSpeakerEnabled] = React.useState(true);
  const [remoteMediaState, setRemoteMediaState] = React.useState({ audio: true, video: true });
  const [localMediaNotice, setLocalMediaNotice] = React.useState("");
  const [chatMessages, setChatMessages] = React.useState<ChatMessage[]>([]);
  const [chatText, setChatText] = React.useState("");
  const [isChatOpen, setIsChatOpen] = React.useState(true);
  const [unreadChatCount, setUnreadChatCount] = React.useState(0);
  const [copyNotice, setCopyNotice] = React.useState("");
  const [isDebugOpen, setIsDebugOpen] = React.useState(false);
  const joiningRef = React.useRef(false);
  const roomRef = React.useRef<Room | null>(null);
  const sessionRef = React.useRef<Session | null>(null);
  const activeCallIDRef = React.useRef("");
  const activeRoomIDRef = React.useRef("");
  const localTracksRef = React.useRef<LocalTrack[]>([]);
  const mediaPrefsRef = React.useRef({ audio: true, video: true });
  const clientIDRef = React.useRef(getClientID());
  const activePeerNumericIDRef = React.useRef("");
  const ringtoneRef = React.useRef<RingHandle | null>(null);
  const isChatOpenRef = React.useRef(false);
  const localVideoRef = React.useRef<HTMLVideoElement | null>(null);
  const stageRef = React.useRef<HTMLDivElement | null>(null);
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

  React.useEffect(() => {
    isChatOpenRef.current = isChatOpen;
    if (isChatOpen) {
      setUnreadChatCount(0);
    }
  }, [isChatOpen]);

  React.useEffect(() => {
    if (!hasLocalVideoTrack || !isLocalPreviewVisible) return;
    const videoTrack = localTracksRef.current.find((track) => track.kind === Track.Kind.Video);
    if (videoTrack) {
      attachLocalTrack(videoTrack);
    }
  }, [hasLocalVideoTrack, isLocalPreviewVisible]);

  React.useEffect(() => {
    if (!copyNotice) return undefined;
    const timer = window.setTimeout(() => setCopyNotice(""), 1800);
    return () => window.clearTimeout(timer);
  }, [copyNotice]);

  async function startCall() {
    if (!session || !target.trim()) return;
    const targetValue = target.trim();
    setCallNotice("");
    setMediaError("");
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
      setCallNotice(response.status === 409 ? "Абонент не в сети или номер не существует." : "Не удалось начать звонок.");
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
      nextRoom.on(RoomEvent.TrackMuted, (publication: TrackPublication, participant: Participant) => {
        handleRemoteMuteState(publication, participant, true);
      });
      nextRoom.on(RoomEvent.TrackUnmuted, (publication: TrackPublication, participant: Participant) => {
        handleRemoteMuteState(publication, participant, false);
      });
      nextRoom.on(RoomEvent.DataReceived, (payload: Uint8Array, participant?: RemoteParticipant, _kind?: unknown, topic?: string) => {
        if (topic !== "room-chat") return;
        const message = decodeChatMessage(payload);
        if (!message) return;
        pushEvent({
          type: "chat.message.received",
          callId: callID,
          roomId: credentials.roomId,
          data: { senderIdentity: participant?.identity, senderNumericId: message.senderNumericId },
        });
        setChatMessages((current) => [...current, { ...message, local: false }].slice(-100));
        if (!isChatOpenRef.current) {
          setUnreadChatCount((current) => current + 1);
        }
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
    if (mediaPrefsRef.current.audio) {
      await publishTrack(activeRoom, callID, roomID, "audio", async () => createLocalAudioTrack());
    }
    if (mediaPrefsRef.current.video) {
      await publishTrack(activeRoom, callID, roomID, "video", createVideoTrack);
    }
  }

  async function publishTrack(activeRoom: Room, callID: string, roomID: string, name: "audio" | "video", createTrack: () => Promise<LocalTrack>) {
    try {
      pushEvent({ type: `livekit.${name}.create.start`, callId: callID, roomId: roomID });
      assertMediaDevicesAvailable();
      const track = await withTimeout(createTrack(), 10_000, `${name} track create timeout`);
      localTracksRef.current = [...localTracksRef.current, track];
      if (track.kind === Track.Kind.Video) {
        setHasLocalVideoTrack(true);
      }
      attachLocalTrack(track);
      pushEvent({ type: `livekit.${name}.publish.start`, callId: callID, roomId: roomID, data: { kind: track.kind, source: track.source, mediaStreamTrackId: track.mediaStreamTrack.id } });
      await activeRoom.localParticipant.publishTrack(track);
      pushEvent({ type: `livekit.${name}.publish.ok`, callId: callID, roomId: roomID, data: { kind: track.kind, source: track.source, mediaStreamTrackId: track.mediaStreamTrack.id } });
    } catch (error) {
      const message = errorMessage(error);
      setLocalMediaNotice(mediaAccessMessage(name, error));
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

  async function toggleMicrophone() {
    const activeRoom = roomRef.current;
    if (!activeRoom) return;
    const nextEnabled = !isMicEnabled;
    mediaPrefsRef.current.audio = nextEnabled;
    setIsMicEnabled(nextEnabled);
    try {
      const publication = await activeRoom.localParticipant.setMicrophoneEnabled(nextEnabled);
      const track = publication?.track;
      if (track && !localTracksRef.current.includes(track)) {
        localTracksRef.current = [...localTracksRef.current, track];
      }
      pushEvent({ type: "media.microphone.toggled", data: { enabled: nextEnabled } });
    } catch (error) {
      mediaPrefsRef.current.audio = !nextEnabled;
      setIsMicEnabled(!nextEnabled);
      setMediaError(`microphone: ${errorMessage(error)}`);
      pushEvent({ type: "media.microphone.toggle.failed", data: { enabled: nextEnabled, message: errorMessage(error) } });
    }
  }

  async function toggleCamera() {
    const activeRoom = roomRef.current;
    if (!activeRoom) return;
    const nextEnabled = !isCameraEnabled;
    mediaPrefsRef.current.video = nextEnabled;
    setIsCameraEnabled(nextEnabled);
    try {
      const publication = await activeRoom.localParticipant.setCameraEnabled(nextEnabled, {
        resolution: {
          width: 640,
          height: 360,
          frameRate: 24,
        },
      });
      const track = publication?.track;
      if (track) {
        if (!localTracksRef.current.includes(track)) {
          localTracksRef.current = [...localTracksRef.current, track];
        }
        setHasLocalVideoTrack(true);
        attachLocalTrack(track);
      }
      if (!nextEnabled) {
        setHasLocalVideoTrack(false);
      }
      if (!nextEnabled && localVideoRef.current) {
        localVideoRef.current.srcObject = null;
      }
      pushEvent({ type: "media.camera.toggled", data: { enabled: nextEnabled } });
    } catch (error) {
      mediaPrefsRef.current.video = !nextEnabled;
      setIsCameraEnabled(!nextEnabled);
      setLocalMediaNotice(mediaAccessMessage("video", error));
      setMediaError(`camera: ${errorMessage(error)}`);
      pushEvent({ type: "media.camera.toggle.failed", data: { enabled: nextEnabled, message: errorMessage(error) } });
    }
  }

  function toggleLocalPreview() {
    setIsLocalPreviewVisible((current) => !current);
  }

  function toggleChat() {
    setIsChatOpen((current) => !current);
  }

  function toggleSpeaker() {
    const nextEnabled = !isSpeakerEnabled;
    setIsSpeakerEnabled(nextEnabled);
    setRemoteElementsMuted(!nextEnabled);
    pushEvent({ type: "media.speaker.toggled", data: { enabled: nextEnabled } });
  }

  async function copyNumericID() {
    const numericID = sessionRef.current?.numericId;
    if (!numericID) return;
    try {
      await navigator.clipboard.writeText(numericID);
      setCopyNotice("ID скопирован");
      pushEvent({ type: "identity.copied" });
    } catch (error) {
      setCopyNotice("Не удалось скопировать ID");
      pushEvent({ type: "identity.copy.failed", data: { message: errorMessage(error) } });
    }
  }

  async function enterFullscreen() {
    const stage = stageRef.current;
    if (!stage) return;
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await stage.requestFullscreen();
      }
      pushEvent({ type: "ui.fullscreen.toggled" });
    } catch (error) {
      setMediaError(`fullscreen: ${errorMessage(error)}`);
      pushEvent({ type: "ui.fullscreen.failed", data: { message: errorMessage(error) } });
    }
  }

  async function sendChatMessage(event?: React.FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    const activeRoom = roomRef.current;
    const activeSession = sessionRef.current;
    const text = chatText.trim();
    if (!activeRoom || !activeSession || !text) return;

    const message: ChatMessage = {
      id: createClientID(),
      senderNumericId: activeSession.numericId,
      text,
      timestamp: new Date().toISOString(),
      local: true,
    };

    setChatText("");
    setChatMessages((current) => [...current, message].slice(-100));
    try {
      await activeRoom.localParticipant.publishData(encodeChatMessage(message), {
        reliable: true,
        topic: "room-chat",
      });
      pushEvent({ type: "chat.message.sent", data: { messageId: message.id } });
    } catch (error) {
      setMediaError(`chat: ${errorMessage(error)}`);
      pushEvent({ type: "chat.message.failed", data: { messageId: message.id, message: errorMessage(error) } });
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
    setRemoteMediaState({ audio: true, video: true });
  }

  function attachLocalTrack(track: LocalTrack) {
    if (track.kind === Track.Kind.Video && localVideoRef.current) {
      track.attach(localVideoRef.current);
      void localVideoRef.current.play();
      setHasLocalVideoTrack(true);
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
    element.muted = !isSpeakerEnabled;
    if (element instanceof HTMLVideoElement) {
      element.playsInline = true;
    }
    container.appendChild(element);
  }

  function handleRemoteMuteState(publication: TrackPublication, participant: Participant, muted: boolean) {
    if (participant.identity === roomRef.current?.localParticipant.identity) return;
    if (publication.kind === Track.Kind.Audio) {
      setRemoteMediaState((current) => ({ ...current, audio: !muted }));
    }
    if (publication.kind === Track.Kind.Video) {
      setRemoteMediaState((current) => ({ ...current, video: !muted }));
    }
    pushEvent({ type: muted ? "remote.track.muted" : "remote.track.unmuted", data: { kind: publication.kind, participantIdentity: participant.identity } });
  }

  function setRemoteElementsMuted(muted: boolean) {
    const elements = remoteMediaRef.current?.querySelectorAll<HTMLMediaElement>("audio, video") ?? [];
    elements.forEach((element) => {
      element.muted = muted;
    });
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
    setHasLocalVideoTrack(false);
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
            <h1>Быстрый звонок 1 на 1</h1>
          </div>
        </header>

        <div className="identity">
          <div className="identity-number">
            <span>Ваш ID</span>
            <button type="button" onClick={() => void copyNumericID()} disabled={!session} title="Скопировать ID">
              {session?.numericId ?? "создается..."}
            </button>
          </div>
          <span className={`status ${status}`}>
            <Wifi size={16} />
            {status}
          </span>
        </div>
        {copyNotice ? <p className="copy-notice">{copyNotice}</p> : null}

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

        {callNotice ? <p className="notice">{callNotice}</p> : null}

        <div className={`workarea ${isChatOpen ? "chat-open" : ""}`}>
          <div className="video-area">
            <div className="stage" ref={stageRef}>
              <button className="fullscreen-button" onClick={() => void enterFullscreen()} disabled={!room} title="На весь экран" aria-label="На весь экран">
                <Expand size={18} />
              </button>
              <div className="video-tile remote" ref={remoteMediaRef}>
                <div className="remote-status">
                  {!remoteMediaState.audio ? (
                    <span title="Абонент отключил микрофон">
                      <MicOff size={18} />
                    </span>
                  ) : null}
                  {!remoteMediaState.video ? (
                    <span title="Абонент отключил камеру">
                      <VideoOff size={18} />
                    </span>
                  ) : null}
                </div>
                <span>
                  <Video size={18} />
                  Видео абонента
                </span>
              </div>
              {hasLocalVideoTrack && isLocalPreviewVisible ? (
                <div className="video-tile local-overlay">
                  <video ref={localVideoRef} autoPlay muted playsInline />
                  {SHOW_LOCAL_VIDEO_LABEL ? (
                    <span>
                      <Video size={18} />
                      Локальное видео
                    </span>
                  ) : null}
                  <button className="preview-toggle" onClick={toggleLocalPreview} title="Скрыть свое видео" aria-label="Скрыть свое видео">
                    <EyeOff size={16} />
                  </button>
                </div>
              ) : hasLocalVideoTrack ? (
                <button className="preview-toggle preview-hidden" onClick={toggleLocalPreview} title="Показать свое видео" aria-label="Показать свое видео">
                  <Eye size={16} />
                </button>
              ) : null}
            </div>

            {localMediaNotice ? <p className="notice">{localMediaNotice}</p> : null}

            <div className="controls">
              <span className={`call-state ${callState}`}>
                {callState === "active" ? <Mic size={16} /> : <MicOff size={16} />}
                {callState}
              </span>
              <div className="media-controls">
                <button className="secondary icon-only" onClick={() => void toggleMicrophone()} disabled={!room} title={isMicEnabled ? "Выключить микрофон" : "Включить микрофон"} aria-label={isMicEnabled ? "Выключить микрофон" : "Включить микрофон"}>
                  {isMicEnabled ? <Mic size={18} /> : <MicOff size={18} />}
                </button>
                <button className="secondary icon-only" onClick={() => void toggleCamera()} disabled={!room} title={isCameraEnabled ? "Выключить камеру" : "Включить камеру"} aria-label={isCameraEnabled ? "Выключить камеру" : "Включить камеру"}>
                  {isCameraEnabled ? <Video size={18} /> : <VideoOff size={18} />}
                </button>
                <button className="secondary icon-only" onClick={toggleSpeaker} disabled={!room} title={isSpeakerEnabled ? "Выключить динамик" : "Включить динамик"} aria-label={isSpeakerEnabled ? "Выключить динамик" : "Включить динамик"}>
                  {isSpeakerEnabled ? <Volume2 size={18} /> : <VolumeX size={18} />}
                </button>
              </div>
              <button className="hangup-button" onClick={() => void hangup()} disabled={callState === "idle"}>
                <PhoneOff size={18} />
                <span className="button-label">Завершить</span>
              </button>
            </div>
          </div>

          <section className={`chat ${isChatOpen ? "open" : "collapsed"}`} aria-label="Чат комнаты">
            <button className="chat-toggle" type="button" onClick={toggleChat} aria-expanded={isChatOpen} title={isChatOpen ? "Свернуть чат" : "Открыть чат"} aria-label={isChatOpen ? "Свернуть чат" : "Открыть чат"}>
              <MessageSquare size={19} />
              {unreadChatCount > 0 ? <span className="chat-badge">{unreadChatCount > 9 ? "9+" : unreadChatCount}</span> : null}
            </button>
            <div className="chat-body">
              <div className="chat-messages">
                {chatMessages.length === 0 ? <p>Сообщения появятся здесь.</p> : null}
                {chatMessages.map((message) => (
                  <article className={message.local ? "local" : ""} key={message.id}>
                    <span>{message.local ? "Вы" : message.senderNumericId}</span>
                    <p>{message.text}</p>
                  </article>
                ))}
              </div>
              <form className="chat-form" onSubmit={(event) => void sendChatMessage(event)}>
                <input
                  aria-label="Сообщение в чат"
                  value={chatText}
                  onChange={(event) => setChatText(event.target.value)}
                  placeholder="Сообщение"
                  disabled={!room}
                />
                <button className="chat-send-button" disabled={!room || !chatText.trim()} title="Отправить" aria-label="Отправить">
                  <Send size={18} />
                </button>
              </form>
            </div>
          </section>
        </div>

        {mediaError ? <p className="error">{mediaError}</p> : null}

        <details className="events" open={isDebugOpen} onToggle={(event) => setIsDebugOpen(event.currentTarget.open)}>
          <summary>
            <Bug size={18} />
            Отладочный лог
          </summary>
          <div className="event-list">
            {events.length === 0 ? <p>События звонков появятся здесь.</p> : null}
            {events.map((event, index) => (
              <pre key={index}>{JSON.stringify(event, null, 2)}</pre>
            ))}
          </div>
        </details>
      </section>
    </main>
  );
}

function createVideoTrack() {
  return createLocalVideoTrack({
    resolution: {
      width: 640,
      height: 360,
      frameRate: 24,
    },
  });
}

function encodeChatMessage(message: ChatMessage): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      id: message.id,
      senderNumericId: message.senderNumericId,
      text: message.text,
      timestamp: message.timestamp,
    }),
  );
}

function decodeChatMessage(payload: Uint8Array): ChatMessage | null {
  try {
    const parsed = JSON.parse(new TextDecoder().decode(payload)) as Partial<ChatMessage>;
    if (!parsed.id || !parsed.senderNumericId || !parsed.text || !parsed.timestamp) {
      return null;
    }
    return {
      id: parsed.id,
      senderNumericId: parsed.senderNumericId,
      text: parsed.text,
      timestamp: parsed.timestamp,
      local: false,
    };
  } catch {
    return null;
  }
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

function mediaAccessMessage(kind: "audio" | "video", error: unknown): string {
  if (!(error instanceof Error)) {
    return kind === "video" ? "Не удалось включить камеру." : "Не удалось включить микрофон.";
  }

  if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
    return kind === "video" ? "Доступ к камере запрещен в браузере." : "Доступ к микрофону запрещен в браузере.";
  }
  if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
    return kind === "video" ? "Камера не найдена на устройстве." : "Микрофон не найден на устройстве.";
  }
  if (error.name === "NotReadableError" || error.name === "TrackStartError") {
    return kind === "video" ? "Камера занята другим приложением или браузером." : "Микрофон занят другим приложением или браузером.";
  }
  return kind === "video" ? "Не удалось включить камеру." : "Не удалось включить микрофон.";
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
