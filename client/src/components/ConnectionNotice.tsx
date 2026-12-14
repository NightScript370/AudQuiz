import { useEffect, useState } from "react";
import { getSocket } from "../lib";
import { useT } from "../i18n";

/** Wait this long before showing the notice, so a brief network blip doesn't flash it. */
const SHOW_AFTER_MS = 1200;

/**
 * A small "Reconnecting…" notice while the connection to the server is lost (a network drop, or the
 * server restarting during a deploy). The game resumes on its own once the connection is back.
 */
export default function ConnectionNotice() {
  const t = useT();
  const [away, setAway] = useState(false);
  useEffect(() => {
    const socket = getSocket();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const down = () => {
      if (!timer) timer = setTimeout(() => setAway(true), SHOW_AFTER_MS);
    };
    const up = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      setAway(false);
    };
    if (!socket.connected) down();
    socket.on("disconnect", down);
    socket.on("connect", up);
    return () => {
      if (timer) clearTimeout(timer);
      socket.off("disconnect", down);
      socket.off("connect", up);
    };
  }, []);
  return (
    <div className="connection-notice-slot" role="status" aria-live="polite">
      {away && (
        <div className="connection-notice">
          <span className="connection-spinner" aria-hidden="true" />
          {t.common.reconnecting}
        </div>
      )}
    </div>
  );
}
