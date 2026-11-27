// SPA navigation: same-origin page links load without a full refresh.
// Falls back to normal navigation when fetch fails (e.g. opened via file://).
// Page scripts re-execute per visit (cache-busted import) and register
// interval/listener cleanup on window.__spaCleanups, which runs before swap.
import { refreshIcons } from "./icons.js";

const MODULE_BY_PAGE = {
  "index.html": "landing",
  "sign-in.html": "sign-in",
  "sign-up.html": "sign-up",
  "verify-email.html": "verify-email",
  "sign-up-done.html": "sign-up-done",
  "dashboard.html": "dashboard",
  "election.html": "election",
  "my-receipts.html": "my-receipts",
  "verify-receipt.html": "verify-receipt",
  "results.html": "results",
  "profile.html": "profile",
  "chain.html": "chain",
  "admin.html": "admin",
  "admin-election.html": "admin-election",
};

let navId = 0;

function pageName(pathname) {
  const file = pathname.split("/").pop() || "index.html";
  return MODULE_BY_PAGE[file] ?? null;
}

async function bootPage(url) {
  const name = pageName(new URL(url, location.href).pathname);
  if (!name) return;
  navId += 1;
  await import(new URL(`../pages/${name}.js?spa=${navId}`, import.meta.url));
  refreshIcons();
}

function runCleanups() {
  const cleanups = window.__spaCleanups;
  if (Array.isArray(cleanups)) {
    cleanups.splice(0).forEach((fn) => {
      try {
        fn();
      } catch {
        // Cleanup is best-effort.
      }
    });
  }
}

// Rewrite relative href/src against the fetched URL so injected markup
// resolves assets and links correctly from any current location.
function resolveRelativeUrls(doc, base) {
  doc.querySelectorAll("[href],[src]").forEach((el) => {
    for (const attr of ["href", "src"]) {
      const value = el.getAttribute(attr);
      if (!value || value.startsWith("#") || /^[a-z][a-z0-9+.-]*:/i.test(value)) continue;
      el.setAttribute(attr, new URL(value, base).href);
    }
  });
}

function currentStylesheets() {
  return [...document.querySelectorAll('link[rel="stylesheet"]')];
}

function absoluteHref(link) {
  return new URL(link.getAttribute("href"), document.baseURI).href;
}

function syncStylesheets(doc) {
  const wanted = [...doc.querySelectorAll('link[rel="stylesheet"]')]
    .map((link) => new URL(link.getAttribute("href"), doc.baseURI).href);
  currentStylesheets().forEach((link) => {
    if (!wanted.includes(absoluteHref(link))) link.remove();
  });
  wanted.forEach((href) => {
    const exists = currentStylesheets().some((link) => absoluteHref(link) === href);
    if (!exists) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = href;
      document.head.appendChild(link);
    }
  });
}

function syncMeta(doc) {
  const next = doc.querySelector('meta[name="description"]');
  const current = document.querySelector('meta[name="description"]');
  if (next && current) current.setAttribute("content", next.getAttribute("content") ?? "");
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

async function navigate(url, { push = true, replace = false } = {}) {
  const target = new URL(url, location.href);
  const animate = !reducedMotion();
  if (animate) document.body.classList.add("page-leaving");

  runCleanups();
  let html;
  try {
    const fetchPromise = fetch(target.href).then((response) => {
      if (!response.ok) throw new Error("bad status");
      return response.text();
    });
    if (animate) await sleep(160);
    html = await fetchPromise;
  } catch {
    document.body.classList.remove("page-leaving");
    location.href = target.href; // fallback: full page load
    return;
  }
  const doc = new DOMParser().parseFromString(html, "text/html");
  resolveRelativeUrls(doc, target.href);
  syncStylesheets(doc);
  syncMeta(doc);
  document.title = doc.title;
  document.body.innerHTML = doc.body.innerHTML;
  document.body.classList.remove("page-leaving");
  if (!reducedMotion()) {
    document.body.classList.add("page-enter");
    window.setTimeout(() => document.body.classList.remove("page-enter"), 220);
  }
  refreshIcons(); // show icons immediately; bootPage may await data
  if (replace) history.replaceState({}, "", target.href);
  else if (push) history.pushState({}, "", target.href);
  try {
    await bootPage(target.href);
  } finally {
    refreshIcons();
  }
  if (target.hash) {
    document.querySelector(target.hash)?.scrollIntoView();
  } else {
    window.scrollTo(0, 0);
  }
  const heading = document.querySelector("h1");
  if (heading) {
    heading.setAttribute("tabindex", "-1");
    heading.focus({ preventScroll: true });
  }
}

document.addEventListener("click", (event) => {
  if (event.defaultPrevented || event.button !== 0) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
  if (!anchor || anchor.target || anchor.hasAttribute("download")) return;
  const href = anchor.getAttribute("href");
  if (!href || href.startsWith("#")) return;
  const target = new URL(href, location.href);
  if (target.origin !== location.origin) return;
  if (target.pathname === location.pathname) return; // same-page anchors jump natively
  if (!/\.html?$/.test(target.pathname)) return; // unknown targets load normally
  event.preventDefault();
  navigate(target.href);
});

window.addEventListener("popstate", () => {
  navigate(location.href, { push: false });
});

window.__votexNavigate = navigate;

if (!reducedMotion()) {
  document.body.classList.add("page-enter");
  window.setTimeout(() => document.body.classList.remove("page-enter"), 220);
}

// Boot the page we landed on (covers full loads and back/forward).
bootPage(location.href);
