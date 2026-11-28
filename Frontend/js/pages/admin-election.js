// Manage one election: candidates, voter list, turnout, and the
// close → tally → publish lifecycle. Mutations are election_admin only;
// auditors/system admins see the same page read-only.
import { refreshIcons } from "../shared/icons.js";
import { ADMIN_ROLES, requireAuth } from "../shared/session.js";
import { getSessionRole } from "../../services/auth.service.js";
import { getElection, listCandidates } from "../../services/elections.service.js";
import {
  addCandidate, closeElection, deleteCandidate, getTurnout, publishResults, tallyElection,
} from "../../services/admin.service.js";
import { el, fmtTime, emptyState } from "../shared/dom.js";
import { goTo } from "../shared/nav.js";

requireAuth();
refreshIcons();
window.addEventListener("load", refreshIcons, { once: true });

const role = getSessionRole();
if (!ADMIN_ROLES.includes(role)) goTo("./dashboard.html", { replace: true });
const canEdit = role === "election_admin";

const ID = Number(new URLSearchParams(window.location.search).get("id"));
const actionNote = document.querySelector("#action-note");

function say(node, text) {
  node.hidden = !text;
  node.textContent = text ?? "";
}

function tile(label, value) {
  const li = el("li", "stat-card");
  li.append(el("span", "stat-label", label), el("span", "stat-value", String(value)));
  return li;
}

function button(label, onClick, primary = true) {
  const b = el("button", `button ${primary ? "button-primary" : "button-outline"} button-small`, label);
  b.type = "button";
  b.addEventListener("click", async () => {
    b.disabled = true;
    try {
      await onClick();
    } catch (error) {
      say(actionNote, error?.message || "That action failed.");
    }
    await render();
  });
  return b;
}

async function render() {
  const [election, candidates] = await Promise.all([getElection(ID), listCandidates(ID)]);
  document.querySelector("#page-title").textContent = election.title;
  document.querySelector("#crumb-title").textContent = election.title;
  document.title = `${election.title} | VoteX`;
  document.querySelector("#election-meta").textContent =
    `${election.status} · ${fmtTime(election.opens_at)} → ${fmtTime(election.closes_at)}`;
  document.querySelector("#chain-link").href = `./chain.html?id=${ID}`;

  // Turnout: counts only.
  const turnout = document.querySelector("#turnout");
  turnout.textContent = "";
  try {
    const t = await getTurnout(ID);
    const pct = t.eligible ? Math.round((t.voted / t.eligible) * 100) : 0;
    turnout.append(tile("Registered students", t.eligible), tile("Votes cast", t.voted), tile("Turnout", `${pct}%`));
  } catch {
    turnout.appendChild(tile("Turnout", "n/a"));
  }

  // Lifecycle buttons, in the order the backend enforces.
  const life = document.querySelector("#lifecycle");
  life.textContent = "";
  if (election.results_published) {
    const link = el("a", "button button-primary button-small", "View published results");
    link.href = "./results.html";
    life.appendChild(link);
  } else if (!canEdit) {
    life.appendChild(el("p", "receipt-meta", "Read-only: only an election admin can run these steps."));
  } else if (election.status === "upcoming") {
    life.appendChild(el("p", "receipt-meta", "Voting opens automatically at the start time. Add the candidates first."));
  } else if (election.status === "open") {
    life.append(button("Close voting now", async () => {
      await closeElection(ID);
      say(actionNote, "Voting closed and every waiting ballot sealed into the chain.");
    }));
    life.appendChild(el("p", "receipt-meta", "Or wait for the closing time."));
  } else if (!election.tallied) {
    life.append(button("Close & seal (if needed)", async () => { await closeElection(ID); say(actionNote, "Chain sealed."); }, false),
      button("Verify chain and tally", async () => {
        await tallyElection(ID);
        say(actionNote, "Chain verified, ballots counted, results block added. Results are private until published.");
      }));
  } else {
    life.append(button("Publish results", async () => {
      await publishResults(ID);
      say(actionNote, "Results published. Students can now see them.");
    }));
  }

  // Candidates: editable only while upcoming.
  const editable = canEdit && election.status === "upcoming";
  document.querySelector("#cand-form").hidden = !editable;
  const list = document.querySelector("#cand-list");
  list.textContent = "";
  if (candidates.length === 0) {
    list.appendChild(emptyState({
      icon: "users",
      title: "No candidates yet",
      text: "Add candidates for each position so voters have clear choices when the election opens.",
      tag: "li",
    }));
  }
  for (const c of candidates) {
    const li = el("li");
    li.appendChild(el("span", "", `${c.position}, ${c.full_name}`));
    if (editable) li.appendChild(button("Remove", () => deleteCandidate(ID, c.id), false));
    list.appendChild(li);
  }

  refreshIcons();
}

document.querySelector("#cand-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = event.target.querySelector('[type="submit"]');
  if (submit?.disabled) return;
  const name = document.querySelector("#cand-name");
  const position = document.querySelector("#cand-position");
  const manifesto = document.querySelector("#cand-manifesto");
  if (!name.value.trim() || !position.value.trim()) return say(actionNote, "Enter a name and a position.");
  if (submit) { submit.disabled = true; submit.textContent = "Adding…"; }
  try {
    await addCandidate(ID, name.value.trim(), position.value.trim(), manifesto.value.trim());
    name.value = "";
    manifesto.value = "";
    say(actionNote, "");
    await render();
  } catch (error) {
    say(actionNote, error?.status === 0 ? "Can’t reach the server. Check your connection and try again." : error?.message || "Could not add the candidate.");
  } finally {
    if (submit) { submit.disabled = false; submit.textContent = "Add candidate"; }
  }
});

try {
  if (!Number.isInteger(ID) || ID <= 0) throw new Error("Choose an election from Administration.");
  await render();
} catch (error) {
  if (error?.status === 401) goTo("./sign-in.html", { replace: true });
  else say(actionNote, error?.message || "Could not load the election.");
}
