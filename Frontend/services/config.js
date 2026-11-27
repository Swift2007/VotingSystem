// Frontend API base URL.
//
// Resolution order: <meta name="api-base"> → window.__VOTEX_API_BASE →
// local-dev default (page on localhost/127.0.0.1 → same host, port 8000) → "".
// Empty string means same-origin, which is correct once frontend and
// backend share a host (production).
//
// Note: cross-origin dev also needs FastAPI CORSMiddleware on the backend.

// `python3 -m http.server` prints http://0.0.0.0:5500/ (or http://[::]:5500/).
// Move to localhost so the API is found; otherwise requests hit the static
// server and fail with "Server error".
if (typeof window !== "undefined" && ["0.0.0.0", "[::]", "[::1]"].includes(window.location.hostname)) {
  const url = new URL(window.location.href);
  url.hostname = "localhost";
  window.location.replace(url.href);
}

/** Base URL without trailing slash. */
const fromMeta =
  typeof document !== "undefined"
    ? document.querySelector('meta[name="api-base"]')?.getAttribute("content")?.trim() ?? ""
    : "";

/** Manual override, useful in console: window.__VOTEX_API_BASE = "...". */
const fromGlobal =
  typeof window !== "undefined" && typeof window.__VOTEX_API_BASE === "string"
    ? window.__VOTEX_API_BASE.trim()
    : "";

/** Local dev: static server on any port, FastAPI on :8000 of the same host. */
const localDefault =
  typeof window !== "undefined" &&
  ["localhost", "127.0.0.1"].includes(window.location.hostname) &&
  window.location.port !== "8000"
    ? `${window.location.protocol}//${window.location.hostname}:8000`
    : "";

/** Avoid double slashes when joining base + path. */
function stripTrailingSlash(value) {
  return value.endsWith("/") && value.length > 1 ? value.slice(0, -1) : value;
}

/** Resolved API origin, e.g. "http://127.0.0.1:8000" or "" for same-origin. */
export const API_BASE = stripTrailingSlash(fromMeta || fromGlobal || localDefault);

/** Default per-request timeout; http.js aborts slower requests. */
export const API_TIMEOUT_MS = 10000;

/** sessionStorage key for the Bearer token (tab-scoped, never in URL). */
export const TOKEN_KEY = "votex-token";

/**
 * Join a backend path with the configured base.
 * @param {string} path Path starting with "/", e.g. "/auth/login".
 * @returns {string} Full URL to fetch.
 */
export function apiUrl(path) {
  const clean = path.startsWith("/") ? path : `/${path}`;
  return `${API_BASE}${clean}`;
}
