import { useEffect, useState } from "react";
import { useT } from "../i18n";
import QRCode from "qrcode";

/** QR code that opens the join page with the room code filled in. */
export default function JoinQr({ url, size }: { url: string; size: number }) {
  const t = useT();
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let live = true;
    QRCode.toString(url, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } })
      .then((s) => live && setSvg(s))
      .catch(() => live && setSvg(""));
    return () => {
      live = false;
    };
  }, [url]);
  if (!svg) return null;
  return (
    <div
      className="join-qr"
      style={{ width: size, height: size }}
      role="img"
      aria-label={t.host.qrLabel(url)}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
