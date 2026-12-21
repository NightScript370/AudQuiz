// A button that asks before it acts, in place. The browser's own confirm() box would throw the
// projector out of full screen and show the site's address to the audience.
import { useState, type ReactNode } from "react";
import { useT } from "../i18n";

export default function ConfirmButton({ ask, onConfirm, children, className = "danger", label }: {
  /** The question; null = act at once. */
  ask: string | null;
  onConfirm: () => void;
  children: ReactNode;
  className?: string;
  /** Spoken name, when the text alone isn't enough. */
  label?: string;
}) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  if (!asking || !ask) {
    return <button className={className} aria-label={label} onClick={() => (ask ? setAsking(true) : onConfirm())}>{children}</button>;
  }
  return (
    <span className="confirm-inline" role="group" aria-label={ask}>
      <span role="alert" dir="auto">{ask}</span>
      <button className={className} aria-label={label} onClick={() => { setAsking(false); onConfirm(); }}>{children}</button>
      {/* Last, where the button was: a double click cancels instead of confirming. */}
      <button autoFocus onClick={() => setAsking(false)}>{t.common.cancel}</button>
    </span>
  );
}
