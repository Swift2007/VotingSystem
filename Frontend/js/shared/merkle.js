// Browser-side re-check of the chain maths (WebCrypto). Mirrors
// backend/app/blockchain/merkle.py and hashing.py so a receipt can be
// verified without trusting the server's "valid: true".
const toBytes = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

async function sha256(...parts) {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const all = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    all.set(part, offset);
    offset += part.length;
  }
  return new Uint8Array(await crypto.subtle.digest("SHA-256", all));
}

/**
 * Walk a Merkle proof from a ballot hash to the root.
 * @param {string} txHash hex ballot hash
 * @param {[string,"L"|"R"][]} proof sibling hashes, leaf → root
 * @returns {Promise<{root:string, steps:{sibling:string, side:string, result:string}[]}>}
 */
export async function merkleRootFromProof(txHash, proof) {
  let current = await sha256(new Uint8Array([0]), toBytes(txHash));
  const steps = [];
  for (const [sibling, side] of proof) {
    const sib = toBytes(sibling);
    current = side === "L"
      ? await sha256(new Uint8Array([1]), sib, current)
      : await sha256(new Uint8Array([1]), current, sib);
    steps.push({ sibling, side, result: toHex(current) });
  }
  return { root: toHex(current), steps };
}

/** Python-style canonical JSON of the header: sorted keys, no spaces. */
function canonicalHeader(block) {
  const fields = ["election_id", "height", "kind", "timestamp", "prev_hash",
    "merkle_root", "tx_count", "nonce", "difficulty", "sealed_by"];
  const ordered = {};
  for (const key of [...fields].sort()) ordered[key] = block[key];
  return JSON.stringify(ordered);
}

/** sha256(canonical header), must equal block.block_hash. */
export async function computeBlockHash(block) {
  const data = new TextEncoder().encode(canonicalHeader(block));
  return toHex(await sha256(data));
}

/** Merkle root over a block's transaction hashes (odd levels pair the last node with itself). */
export async function merkleRoot(txHashes) {
  let level = await Promise.all(txHashes.map((t) => sha256(new Uint8Array([0]), toBytes(t))));
  while (level.length > 1) {
    if (level.length % 2 === 1) level = [...level, level[level.length - 1]];
    const next = [];
    for (let i = 0; i < level.length; i += 2) {
      next.push(await sha256(new Uint8Array([1]), level[i], level[i + 1]));
    }
    level = next;
  }
  return toHex(level[0]);
}
