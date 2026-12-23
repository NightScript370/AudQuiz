import { useEffect, useState } from "react";
import { useT } from "../i18n";

/** A second tap sooner than this is taken as the same (double) tap. */
const SECOND_TAP_MS = 400;

/**
 * The confirm button of a "select all correct answers" question. With something ticked one press
 * sends it. With nothing ticked it reads "None of these", and only a second press sends that.
 */
export default function ConfirmPicks({ count, onConfirm, pointer, disabled }: {
  /** How many answers are ticked. */
  count: number;
  onConfirm: () => void;
  /** How the second press is worded: a phone is tapped, the projector is clicked. */
  pointer: "tap" | "click";
  disabled?: boolean;
}) {
  const t = useT().play;
  const [armedAt, setArmedAt] = useState(0);
  useEffect(() => setArmedAt(0), [count]);
  const armed = count === 0 && armedAt > 0;
  const press = () => {
    if (count > 0) return onConfirm();
    if (!armedAt) setArmedAt(Date.now());
    else if (Date.now() - armedAt >= SECOND_TAP_MS) onConfirm();
  };
  return (
    <button type="button" className={`primary big confirm-picks ${armed ? "armed" : ""}`} disabled={disabled} onClick={press}>
      <span aria-live="polite">{count > 0 ? t.confirmPicks(count) : armed ? (pointer === "tap" ? t.noneAgainTap : t.noneAgainClick) : t.none}</span>
    </button>
  );
}
