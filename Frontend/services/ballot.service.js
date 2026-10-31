// One-shot ballot submit. Picks stay in memory in js/pages/election.js and
// are sent only on Review-and-confirm. The server enforces eligibility,
// window and one-vote atomically (a resubmit gets 409), so no client
// idempotency key is sent, the backend's CORS policy doesn't allow one.
import { request } from "./http.js";

/**
 * Cast the ballot once.
 * @param {number|string} electionId Target election (integer id).
 * @param {Record<string,number>} choices Position name → candidate id.
 * @returns {Promise<{receipt_code:string, ballot_hash:string, status:string, message:string}>}
 */
export function submitBallot(electionId, choices) {
  return request(`/elections/${encodeURIComponent(electionId)}/vote`, {
    method: "POST",
    auth: true,
    body: { choices },
  });
}
