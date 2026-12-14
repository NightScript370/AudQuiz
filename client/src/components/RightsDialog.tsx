// Asked before the first music or video upload (see askRights in lib.ts).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { setRightsAsker } from "../lib";

export default function RightsDialog() {
  const [answer, setAnswer] = useState<((ok: boolean) => void) | null>(null);
  useEffect(() => {
    setRightsAsker((fn) => setAnswer(() => fn));
    return () => setRightsAsker(null);
  }, []);
  if (!answer) return null;
  const close = (ok: boolean) => {
    answer(ok);
    setAnswer(null);
  };
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close(false)}>
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="rights-title">
        <h2 id="rights-title">Music and videos</h2>
        <div className="modal-body stack">
          <p>Before you upload music or videos, please confirm that:</p>
          <ul>
            <li>you made it yourself, it's licensed for this use, or you have the owner's permission; or</li>
            <li>you'll only play it at your own events, where the law allows that use.</li>
          </ul>
          <p className="muted">
            Files reported as infringing are removed (see the <Link to="/copyright" target="_blank">Copyright policy</Link>).
            Public quizzes are shared with everyone, so they need music you're allowed to share. We ask only once.
          </p>
        </div>
        <div className="row spread">
          <button onClick={() => close(false)}>Cancel</button>
          <button className="primary" autoFocus onClick={() => close(true)}>I confirm</button>
        </div>
      </div>
    </div>
  );
}
