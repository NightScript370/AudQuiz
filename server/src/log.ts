// Structured logs: one JSON line per event in production (searchable with journalctl), a short
// readable line in development. Errors also go to Sentry (when SENTRY_DSN is set) and to a small
// in-memory list that the admin Status panel shows.
import * as Sentry from "@sentry/node";

type Fields = Record<string, unknown>;
type Level = "info" | "warn" | "error";

const production = process.env.NODE_ENV === "production";

/** The latest errors, newest first, for the admin Status panel. */
export interface RecentError {
  at: string;
  event: string;
  message: string;
}
const RECENT_MAX = 30;
const recent: RecentError[] = [];
export const recentErrors = (): readonly RecentError[] => recent;

let sentryOn = false;

/** Secret keys travel in URL fragments (#key=…) and some query strings: never log or send them. */
export function scrubUrl(url: string): string {
  return url.replace(/#.*$/, "#…").replace(/([?&](?:key|token|hostToken)=)[^&#]*/gi, "$1…");
}

/**
 * Turns on Sentry error reports when SENTRY_DSN is set. Only errors are sent (no performance
 * tracing), without cookies, headers, request bodies or user details.
 */
export function initMonitoring(dsn: string, release: string) {
  if (!dsn) return;
  Sentry.init({
    dsn,
    release,
    environment: production ? "production" : "development",
    tracesSampleRate: 0,
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    beforeSend(event) {
      if (event.request) {
        if (event.request.url) event.request.url = scrubUrl(event.request.url);
        delete event.request.cookies;
        delete event.request.headers;
        delete event.request.data;
        delete event.request.query_string;
      }
      delete event.user;
      return event;
    },
    beforeBreadcrumb(b) {
      if (typeof b.data?.url === "string") b.data.url = scrubUrl(b.data.url);
      return b;
    },
  });
  sentryOn = true;
}

export const sentryEnabled = () => sentryOn;

function errorFields(err: unknown): Fields {
  if (err instanceof Error) return { error: err.message, stack: err.stack?.split("\n").slice(0, 8).join("\n") };
  return err === undefined ? {} : { error: String(err) };
}

function write(level: Level, event: string, fields: Fields) {
  if (production) {
    const line = JSON.stringify({ t: new Date().toISOString(), level, event, ...fields });
    (level === "info" ? process.stdout : process.stderr).write(line + "\n");
    return;
  }
  const { stack, ...rest } = fields;
  const extra = Object.entries(rest)
    .map(([k, v]) => `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`)
    .join(" ");
  const out = `[${level}] ${event}${extra ? " " + extra : ""}${stack ? "\n" + stack : ""}`;
  if (level === "error") console.error(out);
  else if (level === "warn") console.warn(out);
  else console.log(out);
}

export const log = {
  info: (event: string, fields: Fields = {}) => write("info", event, fields),
  warn: (event: string, fields: Fields = {}) => write("warn", event, fields),
  /** An error: logged, kept for the Status panel, and reported to Sentry. */
  error(event: string, err?: unknown, fields: Fields = {}) {
    const all = { ...fields, ...errorFields(err) };
    write("error", event, all);
    recent.unshift({ at: new Date().toISOString(), event, message: String(all.error ?? "") });
    recent.length = Math.min(recent.length, RECENT_MAX);
    if (sentryOn) {
      Sentry.withScope((scope) => {
        scope.setTag("event", event);
        scope.setContext("details", fields);
        Sentry.captureException(err instanceof Error ? err : new Error(`${event}: ${String(err ?? "")}`));
      });
    }
  },
};

/** Sends queued error reports before the process exits. */
export async function flushMonitoring() {
  if (sentryOn) await Sentry.flush(2000).catch(() => undefined);
}
