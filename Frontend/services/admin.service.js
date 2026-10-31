// Election-admin / overseer API (backend/app/api/admin.py). Server checks roles.
import { request } from "./http.js";

const e = (id) => `/admin/elections/${encodeURIComponent(id)}`;
const call = (path, method, body) => request(path, { method, auth: true, body });

/** Dates are sent as ISO strings. */
export const createElection = (title, opensAt, closesAt) =>
  call("/admin/elections", "POST", { title, opens_at: opensAt, closes_at: closesAt });

export const updateElection = (id, fields) => call(e(id), "PATCH", fields);

export const addCandidate = (id, fullName, position, manifesto) =>
  call(`${e(id)}/candidates`, "POST", { full_name: fullName, position, manifesto: manifesto || null });

export const deleteCandidate = (id, candidateId) => call(`${e(id)}/candidates/${candidateId}`, "DELETE");

/** Returns { added, already_eligible, unknown, not_student }. */
export const addVoters = (id, studentIds) => call(`${e(id)}/voters`, "POST", { student_ids: studentIds });

/** { election_id, eligible, voted }, counts only, never who voted for what. */
export const getTurnout = (id) => call(`${e(id)}/turnout`, "GET");

export const closeElection = (id) => call(`${e(id)}/close`, "POST");
export const tallyElection = (id) => call(`${e(id)}/tally`, "POST");
export const publishResults = (id) => call(`${e(id)}/publish`, "POST");

/** Staff dashboard numbers: users by role, elections by status, votes cast, chain size. */
export const getStats = () => call("/admin/stats", "GET");
