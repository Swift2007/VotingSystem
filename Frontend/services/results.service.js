// Published results. Backend 404s until an admin publishes, so the frontend
// never infers partial totals. Shape: backend/app/services/tally.py results_view().
import { request } from "./http.js";
import { listElections } from "./elections.service.js";

/** Published results for one election: { title, total_ballots, positions: [...] }. */
export function getResult(electionId) {
  return request(`/elections/${encodeURIComponent(electionId)}/results`, { auth: true });
}

/** Results for every election whose results are published. */
export async function listResults() {
  const elections = await listElections();
  const published = elections.filter((e) => e.results_published);
  return Promise.all(published.map((e) => getResult(e.id)));
}
