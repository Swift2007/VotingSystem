// Client-side session guard. Server remains the enforcer for eligibility,
// one-vote, and windows, this only keeps the UI honest (redirects,
// sign-out clearing, avatar initials).
import { getSessionName, getSessionRole, getSessionUser, isSignedIn, logout, me, rememberProfile } from "../../services/auth.service.js";
import { refreshIcons } from "./icons.js";
import { goTo } from "./nav.js";

const SIGN_IN_PAGE = "./sign-in.html";

/** Filenames allowed as ?next= targets (same folder, no external URLs). */
function isSafeNext(value) {
  if (!value) return false;
  if (/^(https?:)?\/\//i.test(value) || value.includes("\\") || value.includes(":")) return false;
  const clean = value.split("?")[0].split("#")[0];
  return /^[A-Za-z0-9][A-Za-z0-9._-]*\.html?$/.test(clean) || /^\.\/[A-Za-z0-9][A-Za-z0-9._-]*\.html?$/.test(clean);
}

/** Where to send the user after sign-in (?next= when safe, else dashboard). */
export function loginRedirectTarget(fallback = "./dashboard.html") {
  try {
    const next = new URLSearchParams(window.location.search).get("next") ?? "";
    if (isSafeNext(next)) return next.startsWith("./") ? next : `./${next}`;
  } catch {
    // Ignore malformed URLs.
  }
  return fallback;
}

/** Clear token on every sign-out link without breaking its navigation. */
export function wireSignOut(selector = ".sign-out") {
  document.querySelectorAll(selector).forEach((link) => {
    if (link instanceof HTMLElement && link.dataset.wired) return;
    if (link instanceof HTMLElement) link.dataset.wired = "1";
    link.addEventListener("click", () => logout());
  });
}

/** Show stored name/ID initials in the topbar avatar (leaves demo text when unknown). */
export function updateAccountUI() {
  const name = getSessionName().trim();
  const user = getSessionUser().trim();
  const display = name || user;
  if (!display) return;
  // Registration numbers ("CEN/01/05/24") show their department letters.
  const initials = !name && /^[A-Za-z]{3}\/\d/.test(display)
    ? display.slice(0, 2).toUpperCase()
    : display
      .split(/[\s@._-]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  document.querySelectorAll(".account-avatar").forEach((el) => {
    el.textContent = initials || display.slice(0, 2).toUpperCase();
    el.setAttribute("aria-label", `Signed in as ${display}`);
  });
}

export const ADMIN_ROLES = ["election_admin", "system_admin", "auditor"];

/** Add Administration to staff sidebars. */
function addRoleNav() {
  const list = document.querySelector(".side-nav");
  if (!list) return;
  // Keep sidebar icons stable even if something mutates the nav later.
  if (!list.dataset.iconObserver) {
    list.dataset.iconObserver = "1";
    const obs = new MutationObserver(() => {
      try { refreshIcons(list); } catch (_) {}
    });
    obs.observe(list, { childList: true, subtree: true });
  }
  if (list.dataset.roleNav) return;
  list.dataset.roleNav = "1";
  const current = window.location.pathname.split("/").pop();
  const items = [];
  if (ADMIN_ROLES.includes(getSessionRole())) items.push(["./admin.html", "landmark", "Administration"]);
  let added = false;
  for (const [href, icon, label] of items) {
    if (list.querySelector(`a[href="${href}"]`)) continue;
    const li = document.createElement("li");
    const a = document.createElement("a");
    a.href = href;
    if (current === href.slice(2)) a.setAttribute("aria-current", "page");
    const i = document.createElement("i");
    i.dataset.lucide = icon;
    i.setAttribute("aria-hidden", "true");
    a.append(i, label);
    li.appendChild(a);
    list.appendChild(li);
    added = true;
  }
  if (added) refreshIcons(list);
}

/** Where a signed-in user starts: staff go to Administration. */
export function homePage() {
  return ADMIN_ROLES.includes(getSessionRole()) ? "./admin.html" : "./dashboard.html";
}

/**
 * Protect an app page. Redirects to sign-in when no token exists.
 * When a stale token exists, validates in the background via GET /auth/me
 * and signs out + redirects on 401.
 * @returns {boolean} false when redirecting away.
 */
export function requireAuth() {
  wireSignOut();
  updateAccountUI();
  addRoleNav();
  if (!isSignedIn()) {
    const current = window.location.pathname.split("/").pop() || "dashboard.html";
    const next = isSafeNext(current) ? `./${current}` : "./dashboard.html";
    goTo(`${SIGN_IN_PAGE}?next=${encodeURIComponent(next)}`, { replace: true });
    return false;
  }
  // Background revalidation only, never blocks the page on network errors.
  me().then((profile) => {
    rememberProfile(profile);
    updateAccountUI();
    const heading = document.querySelector("#page-title");
    const onDashboard = (window.location.pathname.split("/").pop() || "") === "dashboard.html";
    if (heading && onDashboard) heading.textContent = "Welcome back";
  }).catch((error) => {
    if (error?.status === 401) {
      logout();
      goTo(SIGN_IN_PAGE, { replace: true });
    }
  });
  return true;
}

/** Sign-in page helper: already signed in → skip straight to the app. */
export function redirectIfSignedIn() {
  if (isSignedIn()) {
    goTo(loginRedirectTarget(homePage()), { replace: true });
    return true;
  }
  return false;
}
