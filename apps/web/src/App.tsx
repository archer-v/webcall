import React from "react";
import { Phone, Video, Wifi } from "lucide-react";

type Session = {
  userId: string;
  numericId: string;
  sessionToken: string;
};

type AppEvent = {
  type: string;
  data?: Record<string, unknown>;
};

export function App() {
  const [session, setSession] = React.useState<Session | null>(null);
  const [target, setTarget] = React.useState("");
  const [events, setEvents] = React.useState<AppEvent[]>([]);
  const [status, setStatus] = React.useState("offline");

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
      setEvents((current) => [JSON.parse(message.data), ...current].slice(0, 8));
    };
    return () => socket.close();
  }, [session]);

  async function startCall() {
    if (!session || !target.trim()) return;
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
            <Video size={34} />
            <span>Локальное видео</span>
          </div>
          <div className="video-tile remote">
            <Video size={34} />
            <span>Видео абонента</span>
          </div>
        </div>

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
