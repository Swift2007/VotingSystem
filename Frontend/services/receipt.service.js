// Receipt verification: proves counting without revealing the choice.
// Display format stays "VC · XXXX · XXXX · XXXX"; the API uses the
// normalized form (uppercase alphanumerics only). Verification is a POST so
// codes never land in URLs or access logs.
import { request } from "./http.js";

const STORE_KEY = "votex-receipts";

/** Per-account key so shared computers don't mix people's receipts. */
function storeKey() {
  let user = "";
  try {
    user = window.sessionStorage.getItem("votex-user") ?? "";
  } catch {
    // Falls back to the shared key.
  }
  return user ? `${STORE_KEY}:${user.toLowerCase()}` : STORE_KEY;
}

/** Strip separators/spaces: "VC · 7QK4…" → "VC7QK4…". Matches verify-receipt.js. */
export function normalizeReceiptCode(value) {
  return String(value ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/**
 * Check one receipt. Resolves { valid, message, election_title, status, counted, … };
 * an unknown code is `valid: false` (the backend answers 200, not 404).
 */
export function verifyReceipt(code) {
  return request("/receipts/verify", {
    method: "POST",
    body: { code: normalizeReceiptCode(code) },
  });
}

/**
 * Remember a receipt for this browser tab. The vote response holds the only
 * full copy of the code (the server keeps just its hash), so My Receipts is
 * client-side, kept in this browser (localStorage, per account) so it survives
 * closing the tab. It holds codes only, never choices.
 */
export function saveReceipt({ code, electionTitle, ballotHash, castAt }) {
  try {
    const all = JSON.parse(window.localStorage.getItem(storeKey()) ?? "[]");
    all.unshift({ code, election_title: electionTitle, ballot_hash: ballotHash, cast_at: castAt });
    window.localStorage.setItem(storeKey(), JSON.stringify(all));
  } catch {
    // Storage blocked: the receipt is still shown once on the election page.
  }
}

/** Receipts saved in this browser (codes only, never choices). */
export async function listMyReceipts() {
  try {
    const all = JSON.parse(window.localStorage.getItem(storeKey()) ?? "[]");
    return Array.isArray(all) ? all : [];
  } catch {
    return [];
  }
}
