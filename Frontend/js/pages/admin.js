// Administration: election list (all staff roles) + create form (election_admin).
import { refreshIcons } from "../shared/icons.js";
import { ADMIN_ROLES, requireAuth } from "../shared/session.js";
import { getSessionRole } from "../../services/auth.service.js";
import { listElections } from "../../services/elections.service.js";
import { createElection, getStats } from "../../services/admin.service.js";
import { el, fmtTime, emptyState } from "../shared/dom.js";
import { goTo } from "../shared/nav.js";

requireAuth();
refreshIcons();
window.addEventListener("load", refreshIcons, { once: true });

const role = getSessionRole();
if (!ADMIN_ROLES.includes(role)) goTo("./dashboard.html", { replace: true });

const list = document.querySelector("#admin-elections");
const form = document.querySelector("#create-form");
const note = document.querySelector("#create-note");

function say(text) {
  note.hidden = !text;
  note.textContent = text ?? "";
}

const PILL = { open: "pill-counted", upcoming: "pill-recorded", closed: "pill-closed" };

function card(e) {
  const li = el("li", "election-card");
  const head = el("div");
  head.append(el("h3", "", e.title), el("p", "receipt-meta",
    `${fmtTime(e.opens_at)} → ${fmtTime(e.closes_at)} · ${e.positions.length} position${e.positions.length === 1 ? "" : "s"}${e.results_published ? " · results published" : e.tallied ? " · tallied" : ""}`));
  const side = el("div", "election-side");
  side.appendChild(el("span", `pill ${PILL[e.status] ?? "pill-recorded"}`, e.status));
  const manage = el("a", "button button-primary button-small", "Manage");
  manage.href = `./admin-election.html?id=${e.id}`;
  const chain = el("a", "button button-outline button-small", "Chain");
  chain.href = `./chain.html?id=${e.id}`;
  side.append(manage, chain);
  li.append(head, side);
  return li;
}

function tile(label, value) {
  const li = el("li", "stat-card");
  li.append(el("span", "stat-label", label), el("span", "stat-value", String(value)));
  return li;
}

async function loadStats() {
  const box = document.querySelector("#stats");
  try {
    const s = await getStats();
    box.textContent = "";
    box.append(
      tile("Registered users", s.users_total),
      tile("Students", s.users_by_role.student ?? 0),
      tile("Open elections", s.elections_by_status.open),
      tile("Votes cast", s.votes_cast_total),
      tile("Blocks on chain", s.blocks_total),
    );
  } catch {
    box.hidden = true;
  }
}

async function load() {
  try {
    const elections = await listElections();
    list.textContent = "";
    if (elections.length === 0) {
      list.appendChild(emptyState({
        icon: "calendar-plus",
        title: "No elections yet",
        text: "Create your first election to get started with candidates, voting, and results.",
        tag: "li",
      }));
    }
    [...elections].reverse().forEach((e) => list.appendChild(card(e)));
    refreshIcons();
  } catch (error) {
    if (error?.status === 401) goTo("./sign-in.html", { replace: true });
    else list.appendChild(el("li", "receipt-meta", error?.message || "Could not load elections."));
  }
}

/** datetime-local value for `minutes` from now. */
function localValue(minutes) {
  const d = new Date(Date.now() + minutes * 60_000);
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

if (role !== "election_admin") {
  document.querySelector("#create-panel").hidden = true;
} else {
  document.querySelector("#new-opens").value = localValue(3);
  document.querySelector("#new-closes").value = localValue(63);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    if (submit?.disabled) return;
    const title = document.querySelector("#new-title").value.trim();
    const opens = document.querySelector("#new-opens").value;
    const closes = document.querySelector("#new-closes").value;
    if (!title || !opens || !closes) return say("Fill in the title and both times.");
    if (submit) { submit.disabled = true; submit.textContent = "Creating…"; }
    try {
      const e = await createElection(title, new Date(opens).toISOString(), new Date(closes).toISOString());
      goTo(`./admin-election.html?id=${e.id}`);
    } catch (error) {
      say(error?.status === 422 ? "Check the title and dates (closing must be after opening)." : error?.status === 0 ? "Can’t reach the server. Check your connection and try again." : error?.message || "Could not create the election.");
      if (submit) { submit.disabled = false; submit.textContent = "Create"; }
    }
  });
}

await Promise.all([load(), loadStats()]);
