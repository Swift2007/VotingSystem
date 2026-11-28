// SPA navigation: same-origin page links load without a full refresh.
// Falls back to normal navigation when fetch fails (e.g. opened via file://).
// Page scripts re-execute per visit (cache-busted import) and register
// interval/listener cleanup on window.__spaCleanups, which runs before swap.
//
// App-shell pages (.app > .sidebar + .main-col) use a persistent-shell swap:
// the sidebar stays mounted and only .main-col is replaced, avoiding the
// "full refresh" feel while keeping page scripts and styles in sync.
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

function isAppShell(root) {
  return Boolean(root?.querySelector?.(".app > .sidebar") && root?.querySelector?.(".app > .main-col"));
}

function updateSidebarActive(targetUrl) {
  const sideNav = document.querySelector(".side-nav");
  if (!sideNav) return;
  const targetFile = new URL(targetUrl, location.href).pathname.split("/").pop() || "";
  sideNav.querySelectorAll("a[href]").forEach((link) => {
    const href = link.getAttribute("href") ?? "";
    const linkFile = new URL(href, location.href).pathname.split("/").pop() || "";
    if (linkFile && linkFile === targetFile) {
      link.setAttribute("aria-current", "page");
    } else {
      link.removeAttribute("aria-current");
    }
  });
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const reducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ?? false;

async function navigate(url, { push = true, replace = false } = {}) {
  const target = new URL(url, location.href);
  const animate = !reducedMotion();
  const shellSwap = isAppShell(document);
  const leavingClass = shellSwap ? "shell-leaving" : "page-leaving";
  const mainCol = shellSwap ? document.querySelector(".app > .main-col") : null;

  // Instant feedback: update sidebar active state before fetch resolves.
  if (shellSwap) updateSidebarActive(target.href);

  if (animate) {
    if (shellSwap && mainCol) {
      mainCol.classList.add(leavingClass);
    } else {
      document.body.classList.add(leavingClass);
    }
  }

  const leaveDelay = animate ? sleep(120) : Promise.resolve();
  let html;
  try {
    const [response] = await Promise.all([
      fetch(target.href, { cache: "no-store" }),
      leaveDelay,
    ]);
    if (!response.ok) throw new Error("bad status");
    html = await response.text();
  } catch {
    if (shellSwap && mainCol) mainCol.classList.remove(leavingClass);
    document.body.classList.remove("page-leaving");
    location.href = target.href; // fallback: full page load
    return;
  }

  const doc = new DOMParser().parseFromString(html, "text/html");
  resolveRelativeUrls(doc, target.href);
  const targetIsShell = isAppShell(doc);
  const canShellSwap = shellSwap && targetIsShell && Boolean(mainCol) && Boolean(doc.querySelector(".app > .main-col"));

  runCleanups();
  syncStylesheets(doc);
  syncMeta(doc);
  document.title = doc.title;

  if (canShellSwap) {
    const nextMain = doc.querySelector(".app > .main-col");
    mainCol.innerHTML = nextMain.innerHTML;
    mainCol.classList.remove("shell-leaving");
    mainCol.style.willChange = "";
    updateSidebarActive(target.href);
    if (animate) {
      mainCol.classList.add("shell-enter");
      window.setTimeout(() => {
        mainCol.classList.remove("shell-enter");
        mainCol.style.willChange = "";
      }, 160);
    }
  } else {
    document.body.innerHTML = doc.body.innerHTML;
    document.body.classList.remove("page-leaving");
    if (animate) {
      document.body.classList.add("page-enter");
      window.setTimeout(() => document.body.classList.remove("page-enter"), 220);
    }
  }

  refreshIcons();

  if (replace) history.replaceState({}, "", target.href);
  else if (push) history.pushState({}, "", target.href);

  try {
    await bootPage(target.href);
  } finally {
    refreshIcons();
  }

  if (target.hash) {
    document.querySelector(target.hash)?.scrollIntoView();
  } else if (canShellSwap) {
    const page = mainCol.querySelector(".page");
    if (page) page.scrollTop = 0;
    window.scrollTo(0, 0);
  } else {
    window.scrollTo(0, 0);
  }

  const heading = (canShellSwap ? mainCol : document).querySelector("h1");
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
  const mainCol = document.querySelector(".app > .main-col");
  if (isAppShell(document) && mainCol) {
    mainCol.classList.add("shell-enter");
    window.setTimeout(() => mainCol.classList.remove("shell-enter"), 160);
  } else {
    document.body.classList.add("page-enter");
    window.setTimeout(() => document.body.classList.remove("page-enter"), 220);
  }
}

// Boot the page we landed on (covers full loads and back/forward).
bootPage(location.href);
