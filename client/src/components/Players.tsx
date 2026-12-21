import { useEffect, useState } from "react";
import { emit } from "../lib";
import { MAX_NAME_LENGTH, type HostState } from "../../../shared/types";
import { TeamDot } from "./Teams";
import Modal from "./Modal";
import { tNow, useT } from "../i18n";
import Field from "./Field";
import ConfirmButton from "./ConfirmButton";

type HostPlayer = HostState["players"][number];

/** Sends a host command; returns an error message, or "" on success. */
async function command(event: string, payload: unknown): Promise<string> {
  const ack = await emit(event, payload);
  return ack.ok ? "" : ack.error ?? tNow().errors.generic;
}

/** A player's name as an editable field: renames on Enter or when the field loses focus. */
export function PlayerNameEdit({ player, onError, autoFocus }: { player: HostPlayer; onError: (e: string) => void; autoFocus?: boolean }) {
  const t = useT();
  const [name, setName] = useState(player.name);
  useEffect(() => setName(player.name), [player.name]);
  async function save() {
    const clean = name.replace(/\s+/g, " ").trim();
    if (clean === player.name) return;
    const err = await command("host:player:rename", { playerId: player.id, name: clean });
    onError(err);
    if (err) setName(player.name);
  }
  return (
    <input
      className="player-name-edit"
      value={name}
      maxLength={MAX_NAME_LENGTH}
      autoFocus={autoFocus}
      aria-label={t.playersDialog.rename(player.name)}
      dir="auto"
      onChange={(e) => setName(e.target.value)}
      onBlur={save}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setName(player.name);
      }}
    />
  );
}

/** Removes a player after the host confirms. They may join again as a new player. */
export function KickButton({ player, onError, onDone }: { player: HostPlayer; onError: (e: string) => void; onDone?: () => void }) {
  const t = useT();
  return (
    <ConfirmButton
      ask={t.playersDialog.removeConfirm(player.name)}
      label={t.playersDialog.removeName(player.name)}
      onConfirm={async () => {
        const err = await command("host:player:kick", { playerId: player.id });
        onError(err);
        if (!err) onDone?.();
      }}
    >
      {t.common.remove}
    </ConfirmButton>
  );
}

function Frame({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const t = useT();
  return (
    <Modal onClose={onClose} labelledBy="players-title">
      <div className="row">
        <h2 id="players-title" style={{ margin: 0 }} dir="auto">{title}</h2>
        <div className="spacer" />
        <button onClick={onClose}>{t.common.close}</button>
      </div>
      {children}
    </Modal>
  );
}

/** Host "Players" pop-up: rename or remove anyone, at any point of the game. */
export function PlayersDialog({ state, onClose }: { state: HostState; onClose: () => void }) {
  const t = useT();
  const [error, setError] = useState("");
  const players = [...state.players].sort((a, b) => a.name.localeCompare(b.name));
  const scores = new Map(state.leaderboard.map((e) => [e.playerId, e.score]));
  return (
    <Frame title={t.host.players} onClose={onClose}>
      <p className="muted" style={{ margin: 0 }}>{t.playersDialog.help}</p>
      {error && <p className="error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <div className="modal-body">
        {players.length === 0 ? (
          <p className="muted">{t.teamsDialog.noPlayers}</p>
        ) : (
          <div className="player-list">
            {players.map((p) => (
              <div key={p.id} className="player-list-row">
                <span className={`status-dot ${p.connected ? "on" : ""}`} role="img" aria-label={p.left ? t.playersDialog.left : p.connected ? t.playersDialog.connected : t.playersDialog.disconnected} title={p.left ? t.playersDialog.left : p.connected ? t.playersDialog.connected : t.playersDialog.disconnected} />
                <TeamDot state={state} teamId={p.teamId} />
                <PlayerNameEdit player={p} onError={setError} />
                <span className="muted">{p.left ? t.playersDialog.leftShort : t.common.pts(scores.get(p.id) ?? 0)}</span>
                <KickButton player={p} onError={setError} />
              </div>
            ))}
          </div>
        )}
      </div>
    </Frame>
  );
}

/** Rename or remove one player, opened by clicking their name in the lobby. */
export function PlayerActions({ state, playerId, onClose }: { state: HostState; playerId: string; onClose: () => void }) {
  const t = useT();
  const [error, setError] = useState("");
  const player = state.players.find((p) => p.id === playerId);
  useEffect(() => {
    if (!player) onClose(); // removed meanwhile
  }, [player, onClose]);
  if (!player) return null;
  return (
    <Frame title={player.name} onClose={onClose}>
      <Field label={t.playersDialog.name}>
        <PlayerNameEdit player={player} onError={setError} autoFocus />
      </Field>
      {error && <p className="error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <div className="row">
        <KickButton player={player} onError={setError} onDone={onClose} />
      </div>
    </Frame>
  );
}
