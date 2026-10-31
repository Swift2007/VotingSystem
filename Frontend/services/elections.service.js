// Election catalog. Paths match backend/app/api/elections.py.
// ElectionOut: { id:int, title, status: "upcoming"|"open"|"closed", opens_at,
//   closes_at, positions: string[], key_fingerprint, tallied, results_published }.
import { request } from "./http.js";

/** Open + upcoming + closed elections. */
export function listElections() {
  return request("/elections", { auth: true });
}

/** Single election by integer id. */
export function getElection(electionId) {
  return request(`/elections/${encodeURIComponent(electionId)}`, { auth: true });
}

/** Candidates: [{ id, election_id, full_name, position, manifesto }]. */
export function listCandidates(electionId) {
  return request(`/elections/${encodeURIComponent(electionId)}/candidates`, { auth: true });
}

/** Signed-in voter state: { election_id, eligible, has_voted } (never the choice). */
export function getVoterState(electionId) {
  return request(`/elections/${encodeURIComponent(electionId)}/me`, { auth: true });
}
