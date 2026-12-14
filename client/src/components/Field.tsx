// A text box or menu with its label on the field's border (Material's "outlined" style).
// An empty text box shows the label inside it until it's focused; menus and filled boxes
// keep it on the border.
import { Children, cloneElement, isValidElement, type CSSProperties, type ReactElement, type ReactNode } from "react";

export default function Field({ label, className, style, children }: {
  label: ReactNode;
  className?: string;
  style?: CSSProperties;
  children: ReactNode;
}) {
  // The resting label needs :placeholder-shown, which only works when there is a placeholder.
  const kids = Children.map(children, (c) => {
    if (!isValidElement(c) || (c.type !== "input" && c.type !== "textarea")) return c;
    const el = c as ReactElement<{ placeholder?: string }>;
    return el.props.placeholder ? el : cloneElement(el, { placeholder: " " });
  });
  return (
    <label className={`field float${className ? ` ${className}` : ""}`} style={style}>
      <span className="field-label">{label}</span>
      {kids}
    </label>
  );
}
