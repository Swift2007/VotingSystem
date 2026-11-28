// Blockchain explorer: live status, block list, per-block re-hash in the
// browser, whole-network integrity check, and the tamper/repair demo.
import { refreshIcons } from "../shared/icons.js";
import { requireAuth } from "../shared/session.js";
import { getSessionRole } from "../../services/auth.service.js";
import { listElections } from "../../services/elections.service.js";
import { getBlock, getChainStatus, listBlocks, resyncChain, tamperNode, verifyChain } from "../../services/chain.service.js";
import { computeBlockHash, merkleRoot } from "../shared/merkle.js";
import { el, fmtTime, hashSpan, poll, emptyState } from "../shared/dom.js";
import { goTo } from "../shared/nav.js";

requireAuth();
refreshIcons();
window.addEventListener("load", refreshIcons, { once: true });

const select = document.querySelector("#election-select");
const stats = document.querySelector("#chain-stats");
const note = document.querySelector("#chain-note");
const list = document.querySelector("#block-list");
const detailPanel = document.querySelector("#detail-panel");
const detail = document.querySelector("#block-detail");
const verifyPanel = document.querySelector("#verify-panel");
const verifyResult = document.querySelector("#verify-result");
const tamperPanel = document.querySelector("#tamper-panel");
const tamperNote = document.querySelector("#tamper-note");

let electionId = 0;
let selectedHeight = null;

function say(node, text) {
  node.hidden = !text;
  node.textContent = text ?? "";
}

function statTile(label, value) {
  const li = el("li", "stat-card");
  li.append(el("span", "stat-label", label), el("span", "stat-value", String(value)));
  return li;
}

async function refreshStatus() {
  try {
    const s = await getChainStatus(electionId);
    stats.textContent = "";
    stats.append(
      statTile("Blocks", s.height === null ? 0 : s.height + 1),
      statTile("Waiting to be sealed", s.pending_ballots),
      statTile("Nodes", s.node_count),
      statTile("Difficulty", `${s.difficulty} zeros`),
    );
    say(note, s.last_seal_error ? `Last sealing error: ${s.last_seal_error}` :
      s.finalized ? "This chain is final: the results block has been added." :
      `Ballots are sealed into a block every ${s.block_size} votes or after a short wait.`);
    return s;
  } catch (error) {
    say(note, error?.message || "Could not load chain status.");
    return null;
  }
}

function blockCard(b) {
  const li = el("li", `block${b.height === selectedHeight ? " is-selected" : ""}`);
  li.tabIndex = 0;
  const head = el("div", "block-head");
  head.append(el("strong", "", `Block ${b.height}`), el("span", "pill pill-recorded", b.kind),
    el("span", "receipt-meta", `${b.tx_count} tx · ${fmtTime(b.timestamp)}`));
  const grid = el("div", "block-grid");
  const row = (label, hash) => {
    const d = el("div");
    d.append(el("b", "", label), hashSpan(hash));
    return d;
  };
  grid.append(row("hash", b.block_hash), row("prev", b.prev_hash), row("merkle", b.merkle_root),
    (() => { const d = el("div"); d.append(el("b", "", "nonce"), el("span", "", `${b.nonce} · sealed by ${b.sealed_by}`)); return d; })());
  li.append(head, grid);
  const open = () => { selectedHeight = b.height; showBlock(b.height); refreshBlocks(); };
  li.addEventListener("click", open);
  li.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
  return li;
}

let lastSignature = "";
async function refreshBlocks() {
  try {
    const blocks = await listBlocks(electionId);
    const signature = JSON.stringify([blocks.map((b) => b.block_hash), selectedHeight]);
    if (signature === lastSignature) return;
    lastSignature = signature;
    list.textContent = "";
    if (blocks.length === 0) {
      list.appendChild(emptyState({
        icon: "link",
        title: "No blocks here yet",
        text: "The first block will appear here as soon as someone casts a vote in this election.",
        tag: "li",
      }));
    }
    blocks.forEach((b) => list.appendChild(blockCard(b)));
    refreshIcons();
  } catch (error) {
    list.textContent = "";
    list.appendChild(el("li", "receipt-meta", error?.message || "Could not load blocks."));
  }
}

function check(ok, label) {
  const row = el("p", "", `${ok ? "✓" : "✗"} ${label}`);
  row.style.color = ok ? "var(--ok)" : "var(--warn)";
  return row;
}

async function showBlock(height) {
  detailPanel.hidden = false;
  detail.textContent = "Loading…";
  try {
    const b = await getBlock(electionId, height);
    const [hash, root] = await Promise.all([computeBlockHash(b), merkleRoot(b.transactions ?? [])]);
    detail.textContent = "";
    detail.append(
      check(hash === b.block_hash, "Block hash re-computed in your browser matches the stored hash"),
      check(root === b.merkle_root, "Merkle root re-computed from the transactions matches the header"),
      check(b.block_hash.startsWith("0".repeat(b.difficulty)), `Hash starts with ${b.difficulty} zeros (proof-of-work)`),
    );
    const txTitle = el("p", "receipt-meta", b.kind === "ballots"
      ? "Transactions: shuffled ballot hashes (no names, no choices, no times)."
      : b.kind === "genesis" ? "Transaction: hash of the election setup." : "Transaction: hash of the results document.");
    const txs = el("ul", "tx-list");
    (b.transactions ?? []).forEach((t) => { const li = el("li"); li.appendChild(hashSpan(t)); txs.appendChild(li); });
    detail.append(txTitle, txs);
  } catch (error) {
    detail.textContent = error?.message || "Could not load the block.";
  }
}

async function runVerify() {
  verifyPanel.hidden = false;
  verifyResult.textContent = "Checking every node…";
  try {
    const r = await verifyChain(electionId);
    verifyResult.textContent = "";
    verifyResult.appendChild(check(r.healthy, r.healthy
      ? "All nodes and the database agree on one valid chain."
      : r.has_majority ? "A majority agrees, but at least one copy is damaged." : "No majority of nodes agrees: the chain cannot be trusted."));
    for (const n of r.nodes) {
      const row = el("div", "node-row");
      row.append(el("strong", "", n.node_id),
        el("span", `pill ${n.valid && n.in_majority ? "pill-counted" : "pill-recorded"}`, n.valid && n.in_majority ? "in sync" : "out of sync"),
        el("span", "receipt-meta", n.valid ? `${n.length} blocks` : `broken at block ${n.first_bad_height}: ${n.error ?? ""}`));
      verifyResult.appendChild(row);
    }
    const db = r.database_copy;
    const row = el("div", "node-row");
    row.append(el("strong", "", "database"),
      el("span", `pill ${db.valid && db.matches_majority ? "pill-counted" : "pill-recorded"}`, db.valid && db.matches_majority ? "matches majority" : "mismatch"));
    verifyResult.appendChild(row);
    return r;
  } catch (error) {
    verifyResult.textContent = error?.message || "Verification failed.";
    return null;
  }
}

function setupTamper(nodeCount) {
  if (getSessionRole() !== "system_admin") return;
  tamperPanel.hidden = false;
  const nodeSelect = document.querySelector("#tamper-node");
  if (nodeSelect.options.length === 0) {
    for (let i = 1; i <= nodeCount; i += 1) nodeSelect.add(new Option(`node-${i}`, `node-${i}`));
    nodeSelect.value = `node-${Math.min(2, nodeCount)}`;
  }
}

document.querySelector("#verify-btn").addEventListener("click", runVerify);

document.querySelector("#tamper-btn").addEventListener("click", async () => {
  try {
    const r = await tamperNode(electionId, {
      nodeId: document.querySelector("#tamper-node").value,
      height: Number(document.querySelector("#tamper-height").value),
      mode: document.querySelector("#tamper-mode").value,
    });
    say(tamperNote, `Tampered: ${r.tampered}. Chain healthy now? ${r.verify.healthy ? "yes" : "no, the damage was detected."}`);
    await runVerify();
  } catch (error) {
    say(tamperNote, error?.status === 404
      ? "Simulation tools are off. Start the backend with ENABLE_SIMULATION_TOOLS=true."
      : error?.message || "Tamper failed.");
  }
});

document.querySelector("#resync-btn").addEventListener("click", async () => {
  try {
    const r = await resyncChain(electionId);
    say(tamperNote, `Repaired nodes: ${r.repaired.length ? r.repaired.join(", ") : "none needed"}.`);
    await runVerify();
  } catch (error) {
    say(tamperNote, error?.message || "Repair failed.");
  }
});

async function selectElection(id) {
  electionId = id;
  selectedHeight = null;
  lastSignature = "";
  detailPanel.hidden = true;
  verifyPanel.hidden = true;
  const s = await refreshStatus();
  if (s) setupTamper(s.node_count);
  await refreshBlocks();
}

select.addEventListener("change", () => selectElection(Number(select.value)));

try {
  const elections = await listElections();
  if (elections.length === 0) {
    say(note, "");
    list.textContent = "";
    list.appendChild(emptyState({
      icon: "boxes",
      title: "No elections to explore yet",
      text: "Once an election is created, you’ll be able to explore its blockchain here, block by block.",
      tag: "li",
    }));
    refreshIcons();
  } else {
    elections.forEach((e) => select.add(new Option(e.title, String(e.id))));
    const wanted = Number(new URLSearchParams(window.location.search).get("id"));
    select.value = String(elections.some((e) => e.id === wanted) ? wanted : elections[elections.length - 1].id);
    await selectElection(Number(select.value));
    poll(() => { refreshStatus(); refreshBlocks(); }, 4000);
  }
} catch (error) {
  if (error?.status === 401) goTo("./sign-in.html", { replace: true });
  else say(note, error?.message || "Could not load elections.");
}
