// Results: GET /elections/{id}/results via services/, rendered as .result-election sections.
// Published totals only, the backend 404s open elections, which render as
// the locked "Not yet published" card. Static demo HTML stays when the
// backend is unreachable, so the page still previews offline.
import { refreshIcons } from "../shared/icons.js";
import { requireAuth } from "../shared/session.js";
import { listResults } from "../../services/results.service.js";
import { emptyState } from "../shared/dom.js";
import { goTo } from "../shared/nav.js";

// Signed-out visitors bounce to sign-in; sign-out links clear the token.
requireAuth();

refreshIcons();
window.addEventListener("load", refreshIcons, { once: true });

/** Animate .bar fills from data-votes/data-total (demo + API markup share this). */
function paintBars(scope = document) {
  scope.querySelectorAll(".bar span[data-votes]").forEach((fill) => {
    const votes = Number(fill.dataset.votes) || 0;
    const total = Number(fill.dataset.total) || 1;
    requestAnimationFrame(() => {
      fill.style.width = `${Math.min(100, (votes / total) * 100)}%`;
    });
  });
}

paintBars();

/** One published election: a block per position with winner(s) + per-candidate bars. */
function resultSection(item) {
  const total = Number(item?.total_ballots) || 1;
  const section = document.createElement("section");
  section.className = "result-election";

  const head = document.createElement("div");
  head.className = "result-head";
  const titleWrap = document.createElement("div");
  const h2 = document.createElement("h2");
  h2.textContent = item?.title ?? "Election";
  const meta = document.createElement("p");
  meta.className = "receipt-meta";
  meta.textContent = `Closed · ${item?.total_ballots ?? 0} ballots`;
  titleWrap.append(h2, meta);
  const pill = document.createElement("span");
  pill.className = "pill pill-counted";
  const pillIcon = document.createElement("i");
  pillIcon.dataset.lucide = "check";
  pillIcon.setAttribute("aria-hidden", "true");
  pill.append(pillIcon, "Published");
  head.append(titleWrap, pill);
  section.appendChild(head);

  for (const pos of Array.isArray(item?.positions) ? item.positions : []) {
    const rows = Array.isArray(pos?.candidates) ? pos.candidates : [];
    const posTitle = document.createElement("h3");
    posTitle.textContent = pos?.position ?? "Position";
    section.appendChild(posTitle);

    const winners = rows.filter((r) => (pos.winner_ids ?? []).includes(r.candidate_id));
    const winnerCard = document.createElement("p");
    winnerCard.className = "winner-card";
    const winnerIcon = document.createElement("i");
    winnerIcon.dataset.lucide = "trophy";
    winnerIcon.setAttribute("aria-hidden", "true");
    const strong = document.createElement("strong");
    strong.textContent = pos?.tie
      ? `Tie: ${winners.map((w) => w.full_name).join(", ")}`
      : `Winner: ${winners[0]?.full_name ?? "n/a"}`;
    const sub = document.createElement("span");
    sub.className = "winner-sub";
    sub.textContent = `${winners[0]?.votes ?? 0} votes`;
    const wrap = document.createElement("span");
    wrap.append(strong, sub);
    winnerCard.append(winnerIcon, wrap);

    const bars = document.createElement("ul");
    bars.className = "bars";
    for (const row of rows) {
      const li = document.createElement("li");
      const barRow = document.createElement("div");
      barRow.className = "bar-row";
      const name = document.createElement("span");
      name.textContent = row?.full_name ?? "n/a";
      const count = document.createElement("span");
      count.textContent = `${row?.votes ?? 0}`;
      barRow.append(name, count);
      const bar = document.createElement("div");
      bar.className = "bar";
      const fill = document.createElement("span");
      fill.dataset.votes = String(row?.votes ?? 0);
      fill.dataset.total = String(total);
      bar.appendChild(fill);
      li.append(barRow, bar);
      bars.appendChild(li);
    }
    section.append(winnerCard, bars);
  }

  const note = document.createElement("p");
  note.className = "certified-note";
  const noteIcon = document.createElement("i");
  noteIcon.dataset.lucide = "shield-check";
  noteIcon.setAttribute("aria-hidden", "true");
  note.append(noteIcon, "Certified from the tamper-evident record. Individual choices are never shown.");
  section.appendChild(note);
  return section;
}

// Replace the static preview sections with whatever the backend has published.
try {
  const items = await listResults();
  const page = document.querySelector(".page");
  if (page) {
    page.querySelectorAll(".result-election").forEach((node) => node.remove());
    if (items.length === 0) {
      page.appendChild(emptyState({
        icon: "trophy",
        title: "No results published yet",
        text: "Once an election closes and results are published, they’ll appear here for everyone to see.",
      }));
    }
    for (const item of items) page.appendChild(resultSection(item));
    paintBars(page);
    refreshIcons();
  }
} catch (error) {
  if (error?.status === 401) goTo("./sign-in.html", { replace: true });
  // Otherwise (offline): static preview HTML remains.
}
