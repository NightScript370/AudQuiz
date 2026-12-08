import { useEffect, useState } from "react";
import { emit } from "../lib";
import { MAX_NAME_LENGTH, type HostState } from "../../../shared/types";
import { TeamDot } from "./Teams";

type HostPlayer = HostState["players"][number];

/** Sends a host command; returns an error message, or "" on success. */
async function command(event: string, payload: unknown): Promise<string> {
  const ack = await emit(event, payload);
  return ack.ok ? "" : ack.error ?? "Something went wrong";
}

/** A player's name as an editable field: renames on Enter or when the field loses focus. */
export function PlayerNameEdit({ player, onError, autoFocus }: { player: HostPlayer; onError: (e: string) => void; autoFocus?: boolean }) {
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
      aria-label={`Rename ${player.name}`}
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
  return (
    <button
      className="danger"
      onClick={async () => {
        if (!confirm(`Remove ${player.name} from the game?`)) return;
        const err = await command("host:player:kick", { playerId: player.id });
        onError(err);
        if (!err) onDone?.();
      }}
    >
      Remove
    </button>
  );
}

function Frame({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label={title}>
        <div className="row">
          <h2 style={{ margin: 0 }}>{title}</h2>
          <div className="spacer" />
          <button onClick={onClose}>Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Host "Players" pop-up: rename or remove anyone, at any point of the game. */
export function PlayersDialog({ state, onClose }: { state: HostState; onClose: () => void }) {
  const [error, setError] = useState("");
  const players = [...state.players].sort((a, b) => a.name.localeCompare(b.name));
  const scores = new Map(state.leaderboard.map((e) => [e.playerId, e.score]));
  return (
    <Frame title="🧑 Players" onClose={onClose}>
      <p className="muted" style={{ margin: 0 }}>Click a name to rename the player. Removed players can join again as a new player with 0 points.</p>
      {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
      <div className="modal-body">
        {players.length === 0 ? (
          <p className="muted">No players yet.</p>
        ) : (
          <div className="player-list">
            {players.map((p) => (
              <div key={p.id} className="player-list-row">
                <span className={`status-dot ${p.connected ? "on" : ""}`} title={p.left ? "Left the game" : p.connected ? "Connected" : "Disconnected"} />
                <TeamDot state={state} teamId={p.teamId} />
                <PlayerNameEdit player={p} onError={setError} />
                <span className="muted">{p.left ? "left" : `${scores.get(p.id) ?? 0} pts`}</span>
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
  const [error, setError] = useState("");
  const player = state.players.find((p) => p.id === playerId);
  useEffect(() => {
    if (!player) onClose(); // removed meanwhile
  }, [player, onClose]);
  if (!player) return null;
  return (
    <Frame title={player.name} onClose={onClose}>
      <label className="field">
        Name
        <PlayerNameEdit player={player} onError={setError} autoFocus />
      </label>
      {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
      <div className="row">
        <KickButton player={player} onError={setError} onDone={onClose} />
      </div>
    </Frame>
  );
}
