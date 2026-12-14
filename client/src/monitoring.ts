// Browser error reports (Sentry): loaded only when the server has them on (SENTRY_DSN), so other
// visitors download nothing extra. No cookies, user details or secret links are sent.
import { loadSiteConfig } from "./lib";

/** Secret keys travel in the URL fragment (#key=…) and some query strings: never send them. */
function scrubUrl(url: string): string {
  return url.replace(/#.*$/, "#…").replace(/([?&](?:key|token|hostToken)=)[^&#]*/gi, "$1…");
}

export async function startMonitoring() {
  const cfg = await loadSiteConfig();
  if (!cfg.sentry?.dsn) return;
  const Sentry = await import("@sentry/browser");
  Sentry.init({
    dsn: cfg.sentry.dsn,
    release: cfg.sentry.release,
    environment: import.meta.env.PROD ? "production" : "development",
    tracesSampleRate: 0,
    dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false },
    beforeSend(event) {
      if (event.request?.url) event.request.url = scrubUrl(event.request.url);
      if (event.request) {
        delete event.request.headers;
        delete event.request.cookies;
        delete event.request.query_string;
      }
      delete event.user;
      return event;
    },
    beforeBreadcrumb(b) {
      // Typed text and clicked labels can hold player names or quiz content: keep only navigation and requests.
      if (b.category === "ui.input" || b.category === "ui.click" || b.category === "console") return null;
      for (const k of ["url", "from", "to"]) if (typeof b.data?.[k] === "string") b.data[k] = scrubUrl(b.data[k]);
      return b;
    },
  });
}
