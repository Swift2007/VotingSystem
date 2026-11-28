import { refreshIcons } from "../shared/icons.js";
import { requireAuth } from "../shared/session.js";
import { submitBallot } from "../../services/ballot.service.js";
import { getElection, listCandidates, getVoterState, listElections } from "../../services/elections.service.js";
import { saveReceipt } from "../../services/receipt.service.js";
import { goTo } from "../shared/nav.js";

// Signed-out visitors bounce to sign-in; sign-out links clear the token.
requireAuth();

// Election page: election id comes from ?id=, candidates from the API.
// Picks stay in memory only, never stored, and the backend enforces
// eligibility, one-vote and the election window.
refreshIcons();
window.addEventListener("load", refreshIcons, { once: true });

let ELECTION_ID = Number(new URLSearchParams(window.location.search).get("id"));

const countdownEl = document.querySelector("#countdown");
const titleEl = document.querySelector("#election-title");
const crumbEl = document.querySelector("#crumb-title");
const subEl = document.querySelector("#election-sub");
const loadNote = document.querySelector("#load-note");
const positionsEl = document.querySelector("#positions");
const rowsEl = document.querySelector("#ballot-rows");
const progressText = document.querySelector("#progress-text");
const progressBar = document.querySelector("#progress-bar");
const reviewButton = document.querySelector("#review-btn");
const reviewNote = document.querySelector("#review-note");

// --- Closing countdown (driven by the election's closes_at) ---
let closeAt = 0;

function pad(n) {
  return String(n).padStart(2, "0");
}

function tickCountdown() {
  if (!countdownEl || !closeAt) return;
  const left = closeAt - Date.now();
  if (left <= 0) {
    countdownEl.textContent = "Closed";
    return;
  }
  const h = Math.floor(left / 3_600_000);
  const m = Math.floor((left % 3_600_000) / 60_000);
  const s = Math.floor((left % 60_000) / 1000);
  countdownEl.textContent = `${pad(h)}h ${pad(m)}m ${pad(s)}s`;
}

const countdownId = window.setInterval(tickCountdown, 1000);
(window.__spaCleanups ??= []).push(() => window.clearInterval(countdownId));

// --- Selection state (memory only) ---
/** @type {string[]} Position names, in display order. */
let POSITIONS = [];
/** @type {Record<string, {id:number, name:string}|null>} */
const picks = {};

// Two-step confirm: first click arms ("Confirm ballot"), second submits.
// Any pick change disarms back to "Review and confirm".
const REVIEW_LABEL = "Review and confirm";
const CONFIRM_LABEL = "Confirm ballot";
let reviewArmed = false;
let submitted = false;
let electionTitle = "";
let revealText = "";

function showNote(text) {
  if (!reviewNote) return;
  reviewNote.hidden = false;
  reviewNote.textContent = text;
}

function refreshPosition(index) {
  const name = POSITIONS[index];
  const scope = document.querySelector(`#pos-${index}`);
  if (!scope) return;
  scope.querySelectorAll(".candidate").forEach((label) => {
    const input = label.querySelector('input[type="radio"]');
    label.classList.toggle("is-selected", Boolean(input?.checked));
  });
  const value = picks[name];
  const badge = scope.querySelector("[data-badge]");
  if (badge) {
    badge.textContent = value ? "Selected" : "Not answered";
    badge.classList.toggle("is-answered", Boolean(value));
  }
  const slot = document.querySelector(`#pick-${index}`);
  if (slot) {
    slot.textContent = "";
    if (value) {
      slot.textContent = value.name;
    } else {
      const a = document.createElement("a");
      a.href = `#pos-${index}`;
      a.textContent = "Choose";
      slot.appendChild(a);
    }
  }
}

function refreshSummary() {
  const answered = POSITIONS.filter((name) => picks[name]).length;
  if (progressText) progressText.textContent = `${answered} of ${POSITIONS.length} positions answered`;
  if (progressBar) progressBar.style.width = `${POSITIONS.length ? (answered / POSITIONS.length) * 100 : 0}%`;
  if (reviewButton) reviewButton.disabled = POSITIONS.length === 0 || answered !== POSITIONS.length;
}

/** Reset the confirm step whenever picks change (keeps the action honest). */
function disarmReview() {
  reviewArmed = false;
  if (reviewButton && !submitted) reviewButton.textContent = REVIEW_LABEL;
}

function initials(name) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("");
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** One candidate card (textContent only, names and manifestos are untrusted). */
function candidateCard(index, candidate) {
  const label = el("label", "candidate");
  const input = document.createElement("input");
  input.type = "radio";
  input.name = `pos-${index}`;
  input.value = String(candidate.id);
  const top = el("span", "cand-top");
  const avatar = el("span", "avatar", initials(candidate.full_name));
  avatar.setAttribute("aria-hidden", "true");
  const radio = el("span", "radio");
  radio.setAttribute("aria-hidden", "true");
  top.append(avatar, radio);
  label.append(input, top, el("span", "cand-name", candidate.full_name));

  if (candidate.manifesto) {
    const toggle = el("button", "manifesto-toggle", "Read manifesto");
    toggle.type = "button";
    toggle.setAttribute("aria-expanded", "false");
    const text = el("span", "manifesto", candidate.manifesto);
    text.hidden = true;
    toggle.addEventListener("click", (event) => {
      event.preventDefault(); // inside a label: don't trigger the radio
      const expanded = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!expanded));
      text.hidden = expanded;
      toggle.textContent = expanded ? "Read manifesto" : "Hide manifesto";
    });
    label.append(toggle, text);
  }

  input.addEventListener("change", () => {
    picks[POSITIONS[index]] = { id: candidate.id, name: candidate.full_name };
    refreshPosition(index);
    refreshSummary();
    disarmReview();
    if (reviewNote) {
      reviewNote.hidden = true;
      reviewNote.textContent = "";
    }
  });
  return label;
}

function renderBallot(candidates) {
  const byPosition = new Map();
  for (const c of candidates) {
    if (!byPosition.has(c.position)) byPosition.set(c.position, []);
    byPosition.get(c.position).push(c);
  }
  POSITIONS = [...byPosition.keys()].sort();
  positionsEl.textContent = "";
  rowsEl.textContent = "";
  POSITIONS.forEach((name, index) => {
    picks[name] = null;
    const set = el("fieldset", "position");
    set.id = `pos-${index}`;
    const legend = el("legend");
    legend.append(el("span", "", `${index + 1} of ${POSITIONS.length} · ${name}`));
    const badge = el("span", "pos-badge", "Not answered");
    badge.dataset.badge = "";
    legend.appendChild(badge);
    const grid = el("div", "cand-grid");
    for (const c of byPosition.get(name)) grid.appendChild(candidateCard(index, c));
    set.append(legend, grid);
    positionsEl.appendChild(set);

    const row = el("li");
    const slot = el("span");
    slot.id = `pick-${index}`;
    row.append(el("span", "", name), slot);
    rowsEl.appendChild(row);
    refreshPosition(index);
  });
  refreshSummary();
}

/** Second click: POST the ballot once (Idempotency-Key makes retries safe). */
async function confirmBallot() {
  if (!reviewButton || !reviewNote || submitted) return;
  reviewButton.disabled = true;
  reviewButton.textContent = "Submitting…";
  try {
    const choices = Object.fromEntries(POSITIONS.map((name) => [name, picks[name].id]));
    const data = await submitBallot(ELECTION_ID, choices);
    submitted = true;
    const receipt = data?.receipt_code ?? "";
    if (receipt) {
      saveReceipt({
        code: receipt,
        electionTitle,
        ballotHash: data.ballot_hash,
        castAt: new Date().toISOString(),
      });
    }
    reviewNote.hidden = false;
    reviewNote.textContent = receipt
      ? `Vote recorded. Your receipt: ${receipt}. It is shown only once, so keep it to verify counting. ${revealText}`
      : "Vote recorded.";
    reviewButton.textContent = "Ballot submitted";
  } catch (error) {
    if (error?.status === 401) {
      // Stale token: session guard will bounce to sign-in on next boot.
      goTo("./sign-in.html", { replace: true });
      return;
    }
    reviewArmed = false;
    reviewNote.hidden = false;
    if (error?.status === 409) {
      reviewNote.textContent = "This ballot was already recorded. Each student votes once.";
    } else if (error?.status === 422) {
      reviewNote.textContent = "Ballot rejected. Re-check your picks and try again.";
    } else if (error?.status === 0) {
      reviewNote.textContent = "Cannot reach the server. Check My Receipts before retrying, because your vote may not have been recorded.";
    } else {
      reviewNote.textContent = error?.message || "Submit failed. Nothing was submitted. Try again.";
    }
    refreshSummary(); // re-enables the button when the ballot is complete
    reviewButton.textContent = REVIEW_LABEL;
  }
}

reviewButton?.addEventListener("click", () => {
  if (!reviewButton || reviewButton.disabled || submitted) return;
  if (!reviewArmed) {
    // First click: show the exact picks for review, arm the confirm step.
    reviewArmed = true;
    if (reviewNote) {
      const summary = POSITIONS.map((name) => `${name}: ${picks[name].name}`).join(" · ");
      reviewNote.hidden = false;
      reviewNote.textContent = `Review: ${summary}. Click "${CONFIRM_LABEL}" to cast it (cannot be changed).`;
    }
    reviewButton.textContent = CONFIRM_LABEL;
    return;
  }
  void confirmBallot();
});

/** Fetch election + candidates + voter state, then render or explain why not. */
async function init() {
  try {
    if (!Number.isInteger(ELECTION_ID) || ELECTION_ID <= 0) {
      // Opened from the sidebar: go straight to the open election.
      const open = (await listElections()).filter((e) => e.status === "open");
      if (open.length === 0) {
        loadNote.textContent = "There is no open election right now. Check the dashboard for upcoming ones.";
        return;
      }
      ELECTION_ID = open[0].id;
    }
    const [election, candidates, state] = await Promise.all([
      getElection(ELECTION_ID),
      listCandidates(ELECTION_ID),
      getVoterState(ELECTION_ID),
    ]);
    electionTitle = election.title;
    document.title = `${election.title} | VoteX`;
    titleEl.textContent = election.title;
    crumbEl.textContent = election.title;
    closeAt = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(election.closes_at) ? election.closes_at : `${election.closes_at}Z`).getTime();
    tickCountdown();
    revealText = `Results are revealed after voting closes on ${new Date(election.closes_at + (/[zZ]|[+-]\d\d:?\d\d$/.test(election.closes_at) ? "" : "Z")).toLocaleString()}.`;
    subEl.textContent = `${election.positions.length} positions. Pick one candidate for each. ${revealText}`;

    if (state.has_voted) {
      loadNote.textContent = "You have already voted in this election. Check My Receipts to verify it.";
    } else if (!state.eligible) {
      loadNote.textContent = "You are not on the voter list for this election.";
    } else if (election.status !== "open") {
      loadNote.textContent = election.status === "upcoming" ? "Voting has not opened yet." : "Voting is closed.";
    } else {
      renderBallot(candidates);
      if (POSITIONS.length === 0) {
        loadNote.hidden = false;
        loadNote.textContent = "No candidates have been added to this election yet. Check back a little later.";
      } else {
        loadNote.hidden = true;
      }
    }
  } catch (error) {
    if (error?.status === 401) {
      goTo("./sign-in.html", { replace: true });
      return;
    }
    loadNote.textContent = error?.status === 404
      ? "Election not found."
      : error?.message || "Could not load the ballot. Try again.";
  }
}

await init();
