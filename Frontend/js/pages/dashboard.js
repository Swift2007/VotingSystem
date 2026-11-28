// Dashboard overview: GET /elections via services/, rendered into the election list.
// When the backend is unavailable, show a friendly message instead of mock data.
import { refreshIcons } from "../shared/icons.js";
import { getSessionName, getSessionUser } from "../../services/auth.service.js";
import { requireAuth } from "../shared/session.js";
import { listElections } from "../../services/elections.service.js";
import { listMyReceipts } from "../../services/receipt.service.js";
import { emptyState } from "../shared/dom.js";

// Signed-out visitors bounce to sign-in; sign-out links clear the token.
requireAuth();

const who = getSessionName() || getSessionUser();
const heading = document.querySelector("#page-title");
if (heading && who) heading.textContent = `Welcome, ${who}`;

refreshIcons();
window.addEventListener("load", refreshIcons, { once: true });

// Delegated: covers API-rendered links.
const onReceiptLinkClick = (event) => {
  const link = event.target instanceof Element ? event.target.closest("[data-code]") : null;
  if (!link || !(link instanceof HTMLElement)) return;
  try {
    window.sessionStorage.setItem("votex-verify-code", link.dataset.code ?? "");
  } catch {
    // Non-essential convenience only.
  }
};
document.addEventListener("click", onReceiptLinkClick);
(window.__spaCleanups ??= []).push(() => document.removeEventListener("click", onReceiptLinkClick));

/** Status → pill class + action link for one election card. */
function electionChrome(status, id) {
  if (status === "open") return { pill: "pill-counted", label: "Open", action: "Vote now", href: `./election.html?id=${encodeURIComponent(id)}`, primary: true };
  if (status === "upcoming") return { pill: "pill-recorded", label: "Upcoming", action: "", href: "", primary: false };
  return { pill: "pill-closed", label: "Closed", action: "View results", href: "./results.html", primary: false };
}

/** "Closes <time>. Results are revealed after voting closes." (server times are UTC without a zone). */
function closesLine(item) {
  if (!item?.closes_at) return "";
  const raw = item.closes_at;
  const when = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(raw) ? raw : `${raw}Z`).toLocaleString();
  if (item.status === "closed") return item.results_published ? "Results are published." : "Voting closed. Results will be revealed soon.";
  if (item.status === "upcoming") return `Opens ${new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(item.opens_at) ? item.opens_at : `${item.opens_at}Z`).toLocaleString()}. Results are revealed after voting closes.`;
  return `Closes ${when}. Results are revealed after voting closes.`;
}

/** Build one .election-card from an API item (textContent only). */
function electionCard(item) {
  const status = String(item?.status ?? "upcoming").toLowerCase();
  const chrome = electionChrome(status, item?.id);

  const li = document.createElement("li");
  li.className = "election-card";

  const head = document.createElement("div");
  const h3 = document.createElement("h3");
  h3.textContent = item?.title ?? "Election";
  const meta = document.createElement("p");
  meta.className = "receipt-meta";
  meta.textContent = closesLine(item);
  head.append(h3, meta);

  const side = document.createElement("div");
  side.className = "election-side";
  const pill = document.createElement("span");
  pill.className = `pill ${chrome.pill}`;
  const pillIconName = status === "open" ? "check" : status === "upcoming" ? "clock" : "";
  if (pillIconName) {
    const pillIcon = document.createElement("i");
    pillIcon.dataset.lucide = pillIconName;
    pillIcon.setAttribute("aria-hidden", "true");
    pill.append(pillIcon);
  }
  pill.append(item?.status_label ?? chrome.label);
  side.appendChild(pill);

  if (chrome.action) {
    const link = document.createElement("a");
    link.className = `button ${chrome.primary ? "button-primary" : "button-outline"} button-small`;
    link.href = chrome.href;
    link.textContent = chrome.action;
    side.appendChild(link);
  }

  li.append(head, side);
  return li;
}

/** Update the three stat tiles from API counts (skips tiles that are missing). */
function paintStats(items) {
  const tiles = document.querySelectorAll(".stats-grid .stat-card .stat-value");
  if (tiles.length < 3) return;
  const by = (s) => items.filter((e) => String(e?.status ?? "").toLowerCase() === s).length;
  // Order in dashboard.html: Open elections, Votes cast, Upcoming.
  // Votes-cast has no elections endpoint yet, only open/upcoming refresh.
  if (tiles[0]) tiles[0].textContent = String(by("open"));
  if (tiles[2]) tiles[2].textContent = String(by("upcoming"));
}

// API-first: replace cards with API results when available.
// Expected: an array, or { elections: [...] }.
try {
  const data = await listElections();
  const items = Array.isArray(data) ? data : data?.elections;
  const list = document.querySelector(".election-cards");
  if (Array.isArray(items) && list) {
    list.textContent = "";
    if (items.length === 0) {
      list.appendChild(emptyState({
        icon: "vote",
        title: "Nothing to vote on right now",
        text: "When an election opens, you’ll see it here and can jump right in.",
        tag: "li",
      }));
    } else {
      for (const item of items) list.appendChild(electionCard(item));
    }
    paintStats(items);
    refreshIcons();
  }
} catch {
  const list = document.querySelector(".election-cards");
  if (list) {
    list.textContent = "";
    list.appendChild(emptyState({
      icon: "vote",
      title: "We couldn’t load elections",
      text: "Check your connection, then give it another try.",
      tag: "li",
    }));
    paintStats([]);
    refreshIcons();
  }
}

// Recent receipts: render from local browser storage, with a friendly empty state.
try {
  const receipts = await listMyReceipts();
  const recentList = document.querySelector(".mini-receipts");
  if (recentList) {
    recentList.textContent = "";
    const recent = Array.isArray(receipts) ? receipts.slice(0, 3) : [];
    if (recent.length === 0) {
      recentList.appendChild(emptyState({
        icon: "receipt-text",
        title: "No receipts here yet",
        text: "Once you cast a vote, your receipt will show up here so you can check it anytime.",
        tag: "li",
      }));
    } else {
      for (const item of recent) {
        const li = document.createElement("li");
        const left = document.createElement("div");
        const code = document.createElement("p");
        code.className = "mini-code";
        code.textContent = item?.code ?? "";
        const meta = document.createElement("p");
        meta.className = "receipt-meta";
        const title = item?.election_title ?? "Election";
        const when = item?.cast_at ? new Date(item.cast_at).toLocaleDateString() : "";
        meta.textContent = when ? `${title} · ${when}` : title;
        left.append(code, meta);
        const verify = document.createElement("a");
        verify.className = "inline-link";
        verify.href = "./verify-receipt.html";
        verify.dataset.code = item?.code ?? "";
        verify.textContent = "Verify →";
        li.append(left, verify);
        recentList.appendChild(li);
      }
    }
    refreshIcons();
  }
} catch {
  const recentList = document.querySelector(".mini-receipts");
  if (recentList) {
    recentList.textContent = "";
    recentList.appendChild(emptyState({
      icon: "receipt-text",
      title: "No receipts yet",
      text: "Receipts are provided by the server when available.",
      tag: "li",
    }));
    refreshIcons();
  }
}
