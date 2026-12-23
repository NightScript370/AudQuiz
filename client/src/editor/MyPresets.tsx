import { useCallback, useEffect, useState } from "react";
import Field from "../components/Field";
import { useT } from "../i18n";
import { useMe } from "../lib";
import { personalPresets } from "../personalPresets";
import { MAX_PRESET_NAME_LENGTH, type MediaInfo, type PersonalPreset, type Theme } from "../../../shared/types";
import { PresetSwatch, keepExtras } from "./presets";

/** The person's own presets: apply, rename, delete, and save the quiz's look as a new one. */
export default function MyPresets({ theme, media, upload, onApply }: {
  theme: Theme;
  media: MediaInfo[];
  upload: (file: File) => Promise<MediaInfo>;
  onApply: (theme: Theme, name: string) => void;
}) {
  const p = useT().editor.myPresets;
  const me = useMe();
  const account = !!me?.user;
  const [list, setList] = useState<PersonalPreset[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const load = useCallback(() => personalPresets.list(account).then(setList), [account]);

  /** One action at a time; a failure is shown under the list. */
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => { if (me) load().catch((e) => { setList([]); setError(e.message); }); }, [me, load]);

  return (
    <div className="stack">
      {list?.length === 0 && <p className="muted hint">{p.none}</p>}
      {!!list?.length && (
        <div className="preset-grid">
          {list.map((x) => (
            <div key={x.id} className="my-preset">
              <button
                className="preset"
                disabled={busy}
                onClick={() => act(async () => onApply(keepExtras(theme, await personalPresets.themeFor(x, media, upload)), x.name))}
              >
                <PresetSwatch theme={x.theme} />
                <span dir="auto">{x.name}</span>
              </button>
              <div className="row my-preset-tools">
                <button
                  disabled={busy}
                  aria-label={p.renameOf(x.name)}
                  title={p.renameOf(x.name)}
                  onClick={() => {
                    const next = prompt(p.newName, x.name)?.trim().slice(0, MAX_PRESET_NAME_LENGTH);
                    if (next && next !== x.name) act(async () => { await personalPresets.rename(account, x.id, next); await load(); });
                  }}
                >✎</button>
                <button
                  disabled={busy}
                  aria-label={p.deleteOf(x.name)}
                  title={p.deleteOf(x.name)}
                  onClick={() => { if (confirm(p.deleteConfirm(x.name))) act(async () => { await personalPresets.remove(account, x.id); await load(); }); }}
                >✕</button>
              </div>
            </div>
          ))}
        </div>
      )}
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault();
          act(async () => { await personalPresets.save(account, name.trim(), theme, media); setName(""); await load(); });
        }}
      >
        <Field label={p.name}>
          <input value={name} maxLength={MAX_PRESET_NAME_LENGTH} dir="auto" onChange={(e) => setName(e.target.value)} />
        </Field>
        <button disabled={busy || !me || !name.trim()}>{busy ? p.working : p.save}</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="muted hint">{account ? p.hintAccount : p.hintDevice}</p>
    </div>
  );
}
