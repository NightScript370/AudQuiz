import { useEffect, useRef, useState } from "react";
import type { MediaKind } from "../../../shared/types";
import { useT } from "../i18n";
import { mediaSrc } from "../lib";

/**
 * A question's picture, video or audio clip on the projector.
 * Clips play once on their own (when `autoPlay`) and have a replay button;
 * `onPlayingChange` lets the host pause the background music while a clip plays.
 */
export default function QuestionMedia({
  media, autoPlay = false, onPlayingChange, onEnded,
}: {
  media: { url: string; kind: MediaKind };
  autoPlay?: boolean;
  onPlayingChange?: (playing: boolean) => void;
  onEnded?: () => void;
}) {
  const t = useT();
  const el = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [blocked, setBlocked] = useState(false);

  const play = () => {
    const m = el.current;
    if (!m) return;
    m.currentTime = 0;
    m.play()
      .then(() => setBlocked(false))
      // Autoplay with sound can be blocked until the host clicks the page.
      .catch((e: DOMException) => e.name === "NotAllowedError" && setBlocked(true));
  };

  useEffect(() => {
    if (media.kind === "image") return;
    if (autoPlay) play();
    // The question screen stays on into the answer reveal: a clip still playing stops there.
    else el.current?.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [media.url, autoPlay]);

  useEffect(() => onPlayingChange?.(playing), [playing, onPlayingChange]);
  // Leaving the screen mid-clip must give the music back.
  useEffect(() => () => onPlayingChange?.(false), [onPlayingChange]);

  if (media.kind === "image") {
    return <div className="question-media"><img src={mediaSrc(media.url)} alt="" /></div>;
  }

  const events = {
    onPlay: () => setPlaying(true),
    onPause: () => setPlaying(false),
    onEnded: () => {
      setPlaying(false);
      onEnded?.();
    },
  };

  return (
    <div className="question-media">
      {media.kind === "video" ? (
        <video ref={el} src={mediaSrc(media.url)} playsInline preload="auto" {...events} />
      ) : (
        <>
          <audio ref={el} src={mediaSrc(media.url)} preload="auto" {...events} />
          <div className={`audio-clip ${playing ? "playing" : ""}`} aria-hidden>🔊</div>
        </>
      )}
      <button className="media-replay" onClick={play}>
        {blocked ? t.stage.playClip : playing ? t.stage.restart : t.stage.replay}
      </button>
    </div>
  );
}
