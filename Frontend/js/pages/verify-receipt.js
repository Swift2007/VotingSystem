// Verify Receipt: format check + POST /receipts/verify via services/.
// An unknown code comes back as { valid: false } (never reveals choices).
import { refreshIcons } from "../shared/icons.js";
import { requireAuth } from "../shared/session.js";
import { getBlock } from "../../services/chain.service.js";
import { computeBlockHash, merkleRootFromProof } from "../shared/merkle.js";
import { el, hashSpan } from "../shared/dom.js";
import { normalizeReceiptCode, verifyReceipt } from "../../services/receipt.service.js";
import { goTo } from "../shared/nav.js";

// Signed-out visitors bounce to sign-in; sign-out links clear the token.
requireAuth();

refreshIcons();
window.addEventListener("load", refreshIcons, { once: true });

const form = document.querySelector("#verify-form");
const input = document.querySelector("#receipt-code");
const hint = document.querySelector("#code-hint");
const submitButton = form?.querySelector('[type="submit"]');
const resultOk = document.querySelector("#result-ok");
const resultBad = document.querySelector("#result-bad");
const resultElection = document.querySelector("#result-election");

function clearResults() {
  if (resultOk) resultOk.hidden = true;
  if (resultBad) resultBad.hidden = true;
  input?.removeAttribute("aria-invalid");
  if (hint) {
    hint.textContent = "Codes look like VC · XXXX · XXXX · XXXX";
    hint.classList.add("field-note");
  }
}

const resultTitle = document.querySelector("#result-title");
const resultStatus = document.querySelector("#result-status");
const proofBox = document.querySelector("#proof");

function proofLine(ok, text) {
  const p = el("p", "", `${ok ? "✓" : "✗"} ${text}`);
  p.style.color = ok ? "var(--ok)" : "var(--warn)";
  return p;
}

/** Re-check the Merkle proof and block hash in the browser, no trust in the server's "valid". */
async function showProof(data) {
  proofBox.textContent = "";
  if (!data?.block || !data?.merkle_proof) return;
  try {
    const { root, steps } = await merkleRootFromProof(data.ballot_hash, data.merkle_proof);
    proofBox.appendChild(proofLine(root === data.block.merkle_root,
      `Your ballot hash + ${steps.length} sibling hash${steps.length === 1 ? "" : "es"} rebuild the block's Merkle root`));
    const full = await getBlock(data.election_id, data.block.height);
    proofBox.appendChild(proofLine(await computeBlockHash(full) === full.block_hash,
      `Block ${full.height} header re-hashes to its stored hash`));
    const line = el("p", "receipt-meta", "Block hash: ");
    line.appendChild(hashSpan(full.block_hash));
    proofBox.appendChild(line);
    const ol = el("ol", "proof-steps");
    steps.forEach((st) => {
      const li = el("li", "", `+ ${st.side === "L" ? "left" : "right"} sibling → `);
      li.appendChild(hashSpan(st.result));
      ol.appendChild(li);
    });
    proofBox.appendChild(ol);
  } catch {
    proofBox.appendChild(proofLine(false, "Could not re-check the proof right now."));
  }
}

/** Show the valid state with the election and where the ballot sits on the chain. */
function showValid(data) {
  const counted = Boolean(data?.counted);
  if (resultTitle) {
    resultTitle.textContent = data?.status === "confirmed"
      ? (counted ? "Receipt valid: ballot counted" : "Receipt valid: ballot is on the chain")
      : "Receipt valid: waiting to be sealed";
  }
  if (resultElection) resultElection.textContent = data?.election_title ?? "";
  if (resultStatus) {
    resultStatus.textContent = data?.block
      ? `Recorded in block ${data.block.height}${counted ? " and included in the final tally." : "; it will be counted when the election is tallied."}`
      : data?.message ?? "";
  }
  if (resultOk) resultOk.hidden = false;
  void showProof(data);
}

// Prefill when coming from My Receipts (never via URL).
try {
  const saved = window.sessionStorage.getItem("votex-verify-code");
  if (saved && input && !input.value) {
    input.value = saved;
    window.sessionStorage.removeItem("votex-verify-code");
  }
} catch {
  // Storage unavailable, manual entry still works.
}

input?.addEventListener("input", clearResults);

form?.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!form || !submitButton || !input || submitButton.disabled) return;
  clearResults();

  const code = normalizeReceiptCode(input.value);
  if (!/^VC[A-Z0-9]{6,}$/.test(code)) {
    input.setAttribute("aria-invalid", "true");
    if (hint) {
      hint.textContent = "Enter the full code from your receipt.";
      hint.classList.remove("field-note");
    }
    input.focus();
    return;
  }

  // Honest pending state. Never claim validity before the API confirms.
  submitButton.disabled = true;
  const originalLabel = submitButton.textContent;
  submitButton.textContent = "Verifying…";

  try {
    const data = await verifyReceipt(code);
    if (data?.valid) {
      showValid(data);
    } else if (resultBad) {
      resultBad.hidden = false;
    }
  } catch (error) {
    if (error?.status === 401) {
      goTo("./sign-in.html", { replace: true });
      return;
    }
    input.setAttribute("aria-invalid", "true");
    if (hint) {
      hint.textContent = error?.message || "Verification failed. Try again.";
      hint.classList.remove("field-note");
    }
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = originalLabel;
  }
});
