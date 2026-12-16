import { useEffect, useMemo, useState } from "react";
import { TeamsDialog } from "../components/Teams";
import { emit, getSocket } from "../lib";
import type { HostState } from "../../../shared/types";
import { useT } from "../i18n";
import { useLiveGame } from "../reveal";
import ConnectionNotice from "../components/ConnectionNotice";

/**
 * The separate Teams window, opened from the host screen. It can be dragged to another
 * monitor; hidden teams are only ever shown here before the game starts.
 */
export default function HostTeamsWindow() {
  const params = useMemo(() => new URLSearchParams(window.location.hash.slice(1)), []);
  const t = useT();
  const [state, setState] = useState<HostState | null>(null);
  const [error, setError] = useState<"closed" | string>("");
  useLiveGame(true);

  useEffect(() => {
    document.title = `AudQuiz · ${t.host.teams}`;
    const socket = getSocket();
    const onState = (s: HostState) => setState(s);
    const onClosed = () => setError("closed");
    const attach = async () => {
      const ack = await emit("host:attach", { code: params.get("code"), hostToken: params.get("token") });
      if (!ack.ok) setError(ack.error ?? t.teamsWindow.couldNotConnect);
    };
    socket.on("host:state", onState);
    socket.on("room:closed", onClosed);
    socket.on("connect", attach); // re-attach after a network drop
    attach();
    return () => {
      socket.off("host:state", onState);
      socket.off("room:closed", onClosed);
      socket.off("connect", attach);
    };
  }, [params]);

  if (error || !state) {
    return (
      <div className="page">
        <div className="card" style={{ maxWidth: 480, margin: "40px auto", textAlign: "center" }}>
          {error ? <p className="error" role="alert">{error === "closed" ? t.teamsWindow.closed : error}</p> : <p className="muted" role="status">{t.teamsWindow.connecting}</p>}
          {error && <button onClick={() => window.close()}>{t.teamsWindow.closeWindow}</button>}
        </div>
      </div>
    );
  }

  return (
    <>
      <ConnectionNotice />
      {state.phase === "final" ? (
        <div className="page"><p className="muted">{t.teamsWindow.finished}</p></div>
      ) : (
        <TeamsDialog state={state} mode="window" startHidden={params.get("hidden") === "1"} onClose={() => window.close()} />
      )}
    </>
  );
}
