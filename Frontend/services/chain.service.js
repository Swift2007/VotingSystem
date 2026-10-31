// Simulated blockchain API (backend/app/api/chain.py). Chains hold only hashes.
import { request } from "./http.js";

const base = (electionId) => `/chain/${encodeURIComponent(electionId)}`;

/** { height, head_hash, finalized, pending_ballots, node_count, difficulty, block_size, last_seal_error } */
export function getChainStatus(electionId) {
  return request(`${base(electionId)}/status`);
}

/** Block headers, genesis first. */
export function listBlocks(electionId, { offset = 0, limit = 200 } = {}) {
  return request(`${base(electionId)}/blocks?offset=${offset}&limit=${limit}`);
}

/** One block including its transaction hashes. */
export function getBlock(electionId, height) {
  return request(`${base(electionId)}/blocks/${encodeURIComponent(height)}`);
}

/** Audit of every node's copy + the database copy: { healthy, nodes[], database_copy, … }. */
export function verifyChain(electionId) {
  return request(`${base(electionId)}/verify`);
}

/** system_admin: copy the majority chain onto out-of-sync nodes. */
export function resyncChain(electionId) {
  return request(`${base(electionId)}/resync`, { method: "POST", auth: true });
}

/** system_admin, dev only: corrupt one node's copy. mode: edit | remine | drop. */
export function tamperNode(electionId, { nodeId, height, mode }) {
  return request(`${base(electionId)}/simulate/tamper`, {
    method: "POST",
    auth: true,
    body: { node_id: nodeId, height, mode },
  });
}
