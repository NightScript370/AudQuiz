import { useEffect, useState } from "react";
import { emit } from "../lib";
import { KickButton, PlayerNameEdit } from "./Players";
import Modal from "./Modal";
import { teamLabel, useT } from "../i18n";
import Field from "./Field";
import {
  TEAM_SIZING_LIMITS,
  MAX_TEAM_NAME_LENGTH,
  type HostState,
  type TeamConfig,
  type TeamStanding,
} from "../../../shared/types";

type Tab = "setup" | "drag" | "list";

const ASSIGNMENTS: TeamConfig["assignment"][] = ["shuffle", "manual", "choose"];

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
  const t = useT();
  const tt = t.teamsDialog;
  const teams = state.teams;
  const [tab, setTab] = useState<Tab>(teams ? "drag" : "setup");
  const [error, setError] = useState("");

  async function send(event: string, payload: unknown = {}) {
    setError("");
    const ack = await emit(event, payload);
    if (!ack.ok) setError(ack.error ?? t.errors.generic);
    return ack.ok;
  }

  // On the projector, secret teams are never shown: only a pointer to the Teams window.
  if (mode === "modal" && teams?.secret) {
    return (
      <Frame mode={mode} onClose={onClose}>
        <p><span aria-hidden="true">🙈 </span>{tt.hiddenNotice}</p>
        <div className="row">
          <button className="primary" onClick={() => onPopOut?.(true)}>{tt.openWindow}</button>
          <button className="danger" onClick={async () => { if (confirm(tt.offConfirm)) await send("host:teams:off"); }}>
            {tt.turnOff}
          </button>
        </div>
        {error && <p className="error" role="alert" style={{ margin: 0 }}>{error}</p>}
      </Frame>
    );
  }

  return (
    <Frame mode={mode} onClose={onClose}>
        <div className="tabs" role="group" aria-label={tt.views}>
          <button className={tab === "setup" ? "active" : ""} aria-pressed={tab === "setup"} onClick={() => setTab("setup")}>{tt.setup}</button>
          <button className={tab === "drag" ? "active" : ""} aria-pressed={tab === "drag"} onClick={() => setTab("drag")} disabled={!teams}>{tt.drag}</button>
          <button className={tab === "list" ? "active" : ""} aria-pressed={tab === "list"} onClick={() => setTab("list")} disabled={!teams}>{tt.list}</button>
        </div>
        {error && <p className="error" role="alert" style={{ margin: 0 }}>{error}</p>}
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
  const t = useT();
  const head = (
    <div className="row">
      <h2 id="teams-title" style={{ margin: 0 }}><span aria-hidden="true">👥 </span>{t.host.teams}</h2>
      <div className="spacer" />
      <button onClick={onClose}>{t.common.close}</button>
    </div>
  );
  if (mode === "window") return <main className="modal teams-window">{head}{children}</main>;
  return <Modal onClose={onClose} labelledBy="teams-title">{head}{children}</Modal>;
}

type Send = (event: string, payload?: unknown) => Promise<boolean>;

function SetupTab({
  state, send, onCreated, mode, onPopOut, startHidden,
}: {
  state: HostState; send: Send; onCreated: () => void;
  mode: "modal" | "window"; onPopOut?: (hidden: boolean) => void; startHidden: boolean;
}) {
  const t = useT();
  const tt = t.teamsDialog;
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
    if (state.teams && !confirm(tt.replaceConfirm)) return;
    if (await send("host:teams:setup", { ...config, hidden })) onCreated();
  }

  async function turnOff() {
    if (!confirm(tt.offConfirm)) return;
    await send("host:teams:off");
  }

  return (
    <div className="stack">
      <fieldset className="choice-group">
        <legend>{tt.makeBy}</legend>
        <label><input type="radio" name="team-by" checked={config.by === "count"} onChange={() => set({ by: "count", value: 2 })} /> {tt.byCount}</label>
        <label><input type="radio" name="team-by" checked={config.by === "size"} onChange={() => set({ by: "size", value: 4 })} /> {tt.bySize}</label>
        <Field label={<>{config.by === "count" ? t.host.teams : tt.bySize} ({limits.min}–{limits.max})</>} style={{ maxWidth: 200 }}>
          <input
            type="number"
            min={limits.min}
            max={limits.max}
            value={config.value}
            onChange={(e) => set({ value: Number(e.target.value) })}
          />
        </Field>
        {config.by === "size" && (
          <p className="muted" style={{ margin: 0 }}>{tt.sizeHelp}</p>
        )}
      </fieldset>

      <fieldset className="choice-group">
        <legend>{tt.whoPlaces}</legend>
        {ASSIGNMENTS.map((a) => (
          <label key={a} className={hidden && a === "choose" ? "muted" : ""}>
            <input
              type="radio"
              name="team-assignment"
              checked={config.assignment === a}
              disabled={hidden && a === "choose"}
              onChange={() => set({ assignment: a })}
            />{" "}
            <strong>{tt.assignments[a][0]}</strong> <span className="muted">— {tt.assignments[a][1]}</span>
          </label>
        ))}
        <p className="muted" style={{ margin: 0 }}>{tt.laterJoiners}</p>
      </fieldset>

      <fieldset className="choice-group">
        <legend>{tt.names}</legend>
        <label><input type="radio" name="team-names" checked={config.nameStyle === "colors"} onChange={() => set({ nameStyle: "colors" })} /> {tt.colors}</label>
        <label><input type="radio" name="team-names" checked={config.nameStyle === "numbers"} onChange={() => set({ nameStyle: "numbers" })} /> {tt.numbers}</label>
        <p className="muted" style={{ margin: 0 }}>{tt.renameLater}</p>
      </fieldset>

      {canHide && (
        <fieldset className="choice-group">
          <legend>{tt.hidden}</legend>
          <label className={config.assignment === "choose" ? "muted" : ""}>
            <input
              type="checkbox"
              checked={config.hidden}
              disabled={config.assignment === "choose"}
              onChange={(e) => set({ hidden: e.target.checked })}
            />{" "}
            {tt.keepSecret}
          </label>
          <p className="muted" style={{ margin: 0 }}>{tt.hiddenHelp}</p>
        </fieldset>
      )}

      <div className="row">
        <button className="primary" onClick={create}>
          {!createHere ? tt.openWindow : state.teams ? tt.recreate : tt.create}
        </button>
        {state.teams && <button className="danger" onClick={turnOff}>{tt.turnOff}</button>}
      </div>

      {state.teams && (
        <fieldset className="choice-group">
          <legend>{tt.renameTeams}</legend>
          {state.teams.teams.map((team) => <RenameField key={team.id} team={team} send={send} />)}
        </fieldset>
      )}
    </div>
  );
}

function RenameField({ team, send }: { team: TeamStanding; send: Send }) {
  const t = useT();
  const label = teamLabel(t, team);
  const [name, setName] = useState(label);
  useEffect(() => setName(label), [label]);
  const save = () => name.trim() !== label && send("host:teams:rename", { teamId: team.id, name });
  return (
    <label className="row" style={{ gap: 8 }}>
      <span className="team-dot" style={{ background: team.color }} />
      <input
        aria-label={t.teamsDialog.renameTeam(label)}
        dir="auto"
        value={name}
        maxLength={MAX_TEAM_NAME_LENGTH}
        onChange={(e) => setName(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
      />
      <span className="muted">{t.common.players(team.memberIds.length)}</span>
    </label>
  );
}

/** Columns per team; drag a name, or tap a name and then tap a column. */
function DragTab({ state, send }: { state: HostState; send: Send }) {
  const t = useT();
  const tt = t.teamsDialog;
  const [picked, setPicked] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const teams = state.teams!.teams;
  const columns: { id: string | null; name: string; color: string; capacity: number | null }[] = [
    ...teams.map((x) => ({ id: x.id, name: teamLabel(t, x), color: x.color, capacity: x.capacity })),
    { id: null, name: tt.noTeam, color: "#475569", capacity: null },
  ];
  const pickedName = picked ? state.players.find((p) => p.id === picked)?.name ?? "" : "";

  async function move(playerId: string, teamId: string | null) {
    setPicked(null);
    const p = state.players.find((x) => x.id === playerId);
    if (p && p.teamId !== teamId) await send("host:teams:move", { playerId, teamId });
  }

  return (
    <>
      <p className="muted" style={{ marginTop: 0 }}>{tt.dragHelp}</p>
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
                <strong dir="auto">{c.name}</strong>
                <span className="muted">{members.length}{c.capacity !== null ? ` / ${c.capacity}` : ""}</span>
              </div>
              {/* Keyboard: pick a name (Enter), then the "Move here" button of a team. */}
              {picked && !members.some((p) => p.id === picked) && (
                <button className="team-move-here" onClick={(e) => { e.stopPropagation(); move(picked, c.id); }}>
                  {tt.moveHere(pickedName, c.name)}
                </button>
              )}
              {members.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className={`team-member ${picked === p.id ? "picked" : ""} ${p.connected ? "" : "off"}`}
                  aria-pressed={picked === p.id}
                  draggable
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", p.id); setPicked(null); }}
                  onClick={(e) => { e.stopPropagation(); setPicked((x) => (x === p.id ? null : p.id)); }}
                >
                  <bdi>{p.name}</bdi>
                </button>
              ))}
            </div>
          );
        })}
      </div>
      {state.players.length === 0 && <p className="muted">{tt.noPlayers}</p>}
    </>
  );
}

/** One row per player: rename, team picker, remove. */
function ListTab({ state, send, onError }: { state: HostState; send: Send; onError: (e: string) => void }) {
  const t = useT();
  const teams = state.teams!.teams;
  const players = [...state.players].sort((a, b) => a.name.localeCompare(b.name));
  if (players.length === 0) return <p className="muted">{t.teamsDialog.noPlayers}</p>;
  return (
    <div className="team-list">
      {players.map((p) => (
        <div key={p.id} className={`team-list-row ${p.connected ? "" : "off"}`}>
          <PlayerNameEdit player={p} onError={onError} />
          <select
            aria-label={t.teamsDialog.teamOf(p.name)}
            value={p.teamId ?? ""}
            onChange={(e) => send("host:teams:move", { playerId: p.id, teamId: e.target.value || null })}
          >
            <option value="">— {t.teamsDialog.noTeam} —</option>
            {teams.map((x) => (
              <option key={x.id} value={x.id}>
                {teamLabel(t, x)} ({x.memberIds.length}{x.capacity !== null ? ` / ${x.capacity}` : ""})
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
  const tr = useT();
  const rows = (state.teams?.teams ?? [])
    .filter((t) => t.memberIds.length > 0)
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name))
    .slice(0, limit);
  if (rows.length === 0) return null;
  return (
    <div className="leaderboard">
      {rows.map((t, i) => (
        <div key={t.id} className="lb-row team-row" style={{ animationDelay: `${i * 60}ms`, borderInlineStartColor: t.color, fontSize: compact ? "1.2rem" : undefined }}>
          <span>#{t.rank}</span>
          <span><bdi>{teamLabel(tr, t)}</bdi> <span className="team-count">{tr.common.players(t.memberIds.length)}</span></span>
          <span />
          <span title={tr.teamsDialog.average}>{t.score}</span>
        </div>
      ))}
    </div>
  );
}

/** Small color dot for a player's team, if any. */
export function TeamDot({ state, teamId }: { state: HostState; teamId: string | null }) {
  const tr = useT();
  const t = teamId ? state.teams?.teams.find((x) => x.id === teamId) : undefined;
  return t ? <span className="team-dot" style={{ background: t.color }} title={teamLabel(tr, t)} role="img" aria-label={teamLabel(tr, t)} /> : null;
}
