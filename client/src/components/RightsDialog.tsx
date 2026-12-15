// Asked before the first music, video or 3D model upload (see askRights in lib.ts).
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { setRightsAsker } from "../lib";
import Modal from "./Modal";
import { useT } from "../i18n";

export default function RightsDialog() {
  const all = useT();
  const t = all.rights;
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
    <Modal onClose={() => close(false)} labelledBy="rights-title">
      <h2 id="rights-title">{t.title}</h2>
      <div className="modal-body stack">
        <p>{t.intro}</p>
        <ul>
          <li>{t.own}</li>
          <li>{t.events}</li>
        </ul>
        <p className="muted">
          {t.removedBefore}<Link to="/copyright" target="_blank">{t.copyrightPolicy}</Link>{t.removedAfter}
        </p>
      </div>
      <div className="row spread">
        <button onClick={() => close(false)}>{all.common.cancel}</button>
        <button className="primary" autoFocus onClick={() => close(true)}>{t.confirm}</button>
      </div>
    </Modal>
  );
}
