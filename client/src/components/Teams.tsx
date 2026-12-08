import { useEffect, useState } from "react";
import { emit } from "../lib";
import { KickButton, PlayerNameEdit } from "./Players";
import {
  TEAM_SIZING_LIMITS,
  MAX_TEAM_NAME_LENGTH,
  type HostState,
  type TeamConfig,
  type TeamStanding,
} from "../../../shared/types";

type Tab = "setup" | "drag" | "list";

const ASSIGNMENT_LABELS: Record<TeamConfig["assignment"], [string, string]> = {
  shuffle: ["Shuffle", "Players are split randomly and evenly; you can still move them afterwards."],
  manual: ["Place by hand", "You put every player into a team yourself."],
  choose: ["Players choose", "Each player picks a team on their phone."],
};

/**
 * Host teams controls: set up teams, then move players by drag and drop or from a list.
 * "modal" = pop-up over the projector screen; "window" = the separate Teams window, the only
 * place hidden teams can be seen before the game starts.
 */
export function TeamsDialog({
  state, onClose, mode = "modal", onPopOut, startHidden = false,
}: {
  state: HostState;
  onClose: () => void;
  mode?: "modal" | "window";
  /** Opens the separate Teams window (modal mode only). */
  onPopOut?: (hidden: boolean) => void;
  startHidden?: boolean;
}) {
  const teams = state.teams;
  const [tab, setTab] = useState<Tab>(teams ? "drag" : "setup");
  const [error, setError] = useState("");

  useEffect(() => {
    if (mode === "window") return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, mode]);

  async function send(event: string, payload: unknown = {}) {
    setError("");
    const ack = await emit(event, payload);
    if (!ack.ok) setError(ack.error ?? "Something went wrong");
    return ack.ok;
  }

  // On the projector, secret teams are never shown: only a pointer to the Teams window.
  if (mode === "modal" && teams?.secret) {
    return (
      <Frame mode={mode} onClose={onClose}>
        <p>🙈 These teams are <strong>hidden</strong>. They are managed in the separate Teams window so nobody can see them on this screen. They are revealed when you press Start.</p>
        <div className="row">
          <button className="primary" onClick={() => onPopOut?.(true)}>Open the Teams window</button>
          <button className="danger" onClick={async () => { if (confirm("Turn teams off? Every player's team will be cleared.")) await send("host:teams:off"); }}>
            Turn teams off
          </button>
        </div>
        {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
      </Frame>
    );
  }

  return (
    <Frame mode={mode} onClose={onClose}>
        <div className="tabs">
          <button className={tab === "setup" ? "active" : ""} onClick={() => setTab("setup")}>Setup</button>
          <button className={tab === "drag" ? "active" : ""} onClick={() => setTab("drag")} disabled={!teams}>Drag &amp; drop</button>
          <button className={tab === "list" ? "active" : ""} onClick={() => setTab("list")} disabled={!teams}>List</button>
        </div>
        {error && <p className="error" style={{ margin: 0 }}>{error}</p>}
        <div className="modal-body">
          {tab === "setup" && (
            <SetupTab state={state} send={send} onCreated={() => setTab("drag")} mode={mode} onPopOut={onPopOut} startHidden={startHidden} />
          )}
          {tab === "drag" && teams && <DragTab state={state} send={send} />}
          {tab === "list" && teams && <ListTab state={state} send={send} onError={setError} />}
        </div>
    </Frame>
  );
}

function Frame({ mode, onClose, children }: { mode: "modal" | "window"; onClose: () => void; children: React.ReactNode }) {
  const head = (
    <div className="row">
      <h2 style={{ margin: 0 }}>👥 Teams</h2>
      <div className="spacer" />
      <button onClick={onClose}>Close</button>
    </div>
  );
  if (mode === "window") return <div className="modal teams-window">{head}{children}</div>;
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal" role="dialog" aria-label="Teams">{head}{children}</div>
    </div>
  );
}

type Send = (event: string, payload?: unknown) => Promise<boolean>;

function SetupTab({
  state, send, onCreated, mode, onPopOut, startHidden,
}: {
  state: HostState; send: Send; onCreated: () => void;
  mode: "modal" | "window"; onPopOut?: (hidden: boolean) => void; startHidden: boolean;
}) {
  const current = state.teams?.config;
  const [config, setConfig] = useState<TeamConfig>(
    current ?? { by: "count", value: 2, assignment: "shuffle", nameStyle: "colors", hidden: startHidden },
  );
  // Hidden teams only make sense before the game starts.
  const canHide = state.phase === "lobby";
  const hidden = config.hidden && canHide;
  // On the projector, hidden teams are created in the separate window instead.
  const createHere = !(hidden && mode === "modal");
  const limits = TEAM_SIZING_LIMITS[config.by];
  const set = (patch: Partial<TeamConfig>) => setConfig((c) => ({ ...c, ...patch }));

  async function create() {
    if (!createHere) return onPopOut?.(true);
    if (state.teams && !confirm("This replaces the current teams and clears every player's team. Continue?")) return;
    if (await send("host:teams:setup", { ...config, hidden })) onCreated();
  }

  async function turnOff() {
    if (!confirm("Turn teams off? Every player's team will be cleared.")) return;
    await send("host:teams:off");
  }

  return (
    <div className="stack">
      <fieldset className="choice-group">
        <legend>Make teams by</legend>
        <label><input type="radio" checked={config.by === "count"} onChange={() => set({ by: "count", value: 2 })} /> Number of teams</label>
        <label><input type="radio" checked={config.by === "size"} onChange={() => set({ by: "size", value: 4 })} /> People per team</label>
        <label className="field" style={{ maxWidth: 200 }}>
          {config.by === "count" ? "Teams" : "People per team"} ({limits.min}–{limits.max})
          <input
            type="number"
            min={limits.min}
            max={limits.max}
            value={config.value}
            onChange={(e) => set({ value: Number(e.target.value) })}
          />
        </label>
        {config.by === "size" && (
          <p className="muted" style={{ margin: 0 }}>
            Teams are opened to fit everyone in the room; when every team is full, a new one opens for the next player.
          </p>
        )}
      </fieldset>

      <fieldset className="choice-group">
        <legend>Who places players</legend>
        {(Object.keys(ASSIGNMENT_LABELS) as TeamConfig["assignment"][]).map((a) => (
          <label key={a} className={hidden && a === "choose" ? "muted" : ""}>
            <input
              type="radio"
              checked={config.assignment === a}
              disabled={hidden && a === "choose"}
              onChange={() => set({ assignment: a })}
            />{" "}
            <strong>{ASSIGNMENT_LABELS[a][0]}</strong> <span className="muted">— {ASSIGNMENT_LABELS[a][1]}</span>
          </label>
        ))}
        <p className="muted" style={{ margin: 0 }}>
          Players who join later go into the smallest team. Anyone still without a team when the next question starts is placed automatically.
        </p>
      </fieldset>

      <fieldset className="choice-group">
        <legend>Team names</legend>
        <label><input type="radio" checked={config.nameStyle === "colors"} onChange={() => set({ nameStyle: "colors" })} /> Colors (Red, Blue, Green…)</label>
        <label><input type="radio" checked={config.nameStyle === "numbers"} onChange={() => set({ nameStyle: "numbers" })} /> Numbers (Team 1, Team 2…)</label>
        <p className="muted" style={{ margin: 0 }}>You can rename any team once it's created.</p>
      </fieldset>

      {canHide && (
        <fieldset className="choice-group">
          <legend>Hidden teams</legend>
          <label className={config.assignment === "choose" ? "muted" : ""}>
            <input
              type="checkbox"
              checked={config.hidden}
              disabled={config.assignment === "choose"}
              onChange={(e) => set({ hidden: e.target.checked })}
            />{" "}
            Keep teams secret until the game starts
          </label>
          <p className="muted" style={{ margin: 0 }}>
            Teams are set up in a separate window you can drag to another monitor. Nobody sees them, on the big screen or on
            phones, until you press Start, which shows a team reveal screen first. Not available with "Players choose".
          </p>
        </fieldset>
      )}

      <div className="row">
        <button className="primary" onClick={create}>
          {!createHere ? "Open the Teams window" : state.teams ? "Re-create teams" : "Create teams"}
        </button>
        {state.teams && <button className="danger" onClick={turnOff}>Turn teams off</button>}
      </div>

      {state.teams && (
        <fieldset className="choice-group">
          <legend>Rename teams</legend>
          {state.teams.teams.map((t) => <RenameField key={t.id} team={t} send={send} />)}
        </fieldset>
      )}
    </div>
  );
}

function RenameField({ team, send }: { team: TeamStanding; send: Send }) {
  const [name, setName] = useState(team.name);
  useEffect(() => setName(team.name), [team.name]);
  const save = () => name.trim() !== team.name && send("host:teams:rename", { teamId: team.id, name });
  return (
    <label className="row" style={{ gap: 8 }}>
      <span className="team-dot" style={{ background: team.color }} />
      <input
        value={name}
        maxLength={MAX_TEAM_NAME_LENGTH}
        onChange={(e) => setName(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      <span className="muted">{team.memberIds.length} player{team.memberIds.length === 1 ? "" : "s"}</span>
    </label>
  );
}

/** Columns per team; drag a name, or tap a name and then tap a column. */
function DragTab({ state, send }: { state: HostState; send: Send }) {
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const teams = state.teams!.teams;
  const columns: { id: string | null; name: string; color: string; capacity: number | null }[] = [
    ...teams.map((t) => ({ id: t.id, name: t.name, color: t.color, capacity: t.capacity })),
    { id: null, name: "No team", color: "#475569", capacity: null },
  ];

  async function move(playerId: string, teamId: string | null) {
    setPicked(null);
    const p = state.players.find((x) => x.id === playerId);
    if (p && p.teamId !== teamId) await send("host:teams:move", { playerId, teamId });
  }

  return (
    <>
      <p className="muted" style={{ marginTop: 0 }}>
        Drag a name into another team — or tap a name, then tap the team to move it to.
      </p>
      <div className="team-columns">
        {columns.map((c) => {
          const members = state.players.filter((p) => p.teamId === c.id);
          if (c.id === null && members.length === 0 && !picked) return null;
          const key = c.id ?? "none";
          return (
            <div
              key={key}
              className={`team-col ${over === key ? "over" : ""} ${picked ? "target" : ""}`}
              style={{ borderTopColor: c.color }}
              onDragOver={(e) => { e.preventDefault(); setOver(key); }}
              onDragLeave={() => setOver((o) => (o === key ? null : o))}
              onDrop={(e) => {
                e.preventDefault();
                setOver(null);
                const id = e.dataTransfer.getData("text/plain");
                if (id) move(id, c.id);
              }}
              onClick={() => picked && move(picked, c.id)}
            >
              <div className="team-col-head">
                <span className="team-dot" style={{ background: c.color }} />
                <strong>{c.name}</strong>
                <span className="muted">{members.length}{c.capacity !== null ? ` / ${c.capacity}` : ""}</span>
              </div>
              {members.map((p) => (
                <div
                  key={p.id}
                  className={`team-member ${picked === p.id ? "picked" : ""} ${p.connected ? "" : "off"}`}
                  draggable
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", p.id); setPicked(null); }}
                  onClick={(e) => { e.stopPropagation(); setPicked((x) => (x === p.id ? null : p.id)); }}
                >
                  {p.name}
                </div>
              ))}
            </div>
          );
        })}
      </div>
      {state.players.length === 0 && <p className="muted">No players yet.</p>}
    </>
  );
}

/** One row per player: rename, team picker, remove. */
function ListTab({ state, send, onError }: { state: HostState; send: Send; onError: (e: string) => void }) {
  const teams = state.teams!.teams;
  const players = [...state.players].sort((a, b) => a.name.localeCompare(b.name));
  if (players.length === 0) return <p className="muted">No players yet.</p>;
  return (
    <div className="team-list">
      {players.map((p) => (
        <div key={p.id} className={`team-list-row ${p.connected ? "" : "off"}`}>
          <PlayerNameEdit player={p} onError={onError} />
          <select
            aria-label={`Team of ${p.name}`}
            value={p.teamId ?? ""}
            onChange={(e) => send("host:teams:move", { playerId: p.id, teamId: e.target.value || null })}
          >
            <option value="">— No team —</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.memberIds.length}{t.capacity !== null ? ` / ${t.capacity}` : ""})
              </option>
            ))}
          </select>
          <KickButton player={p} onError={onError} />
        </div>
      ))}
    </div>
  );
}

/** Team standings for the projector: teams with members, best average first. */
export function TeamStandings({ state, limit = 12, compact = false }: { state: HostState; limit?: number; compact?: boolean }) {
  const rows = (state.teams?.teams ?? [])
    .filter((t) => t.memberIds.length > 0)
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
    .slice(0, limit);
  if (rows.length === 0) return null;
  return (
    <div className="leaderboard">
      {rows.map((t, i) => (
        <div key={t.id} className="lb-row team-row" style={{ animationDelay: `${i * 60}ms`, borderLeftColor: t.color, fontSize: compact ? "1.2rem" : undefined }}>
          <span>#{t.rank}</span>
          <span>{t.name} <span className="team-count">{t.memberIds.length} player{t.memberIds.length === 1 ? "" : "s"}</span></span>
          <span />
          <span title="Average points per member">{t.score}</span>
        </div>
      ))}
    </div>
  );
}

/** Small color dot for a player's team, if any. */
export function TeamDot({ state, teamId }: { state: HostState; teamId: string | null }) {
  const t = teamId ? state.teams?.teams.find((x) => x.id === teamId) : undefined;
  return t ? <span className="team-dot" style={{ background: t.color }} title={t.name} /> : null;
}
