// Pure ledger module: no database, no HTTP, no env access.
// Builds blocks, mines them, checks append rules, verifies chains, tallies results.
import { createHash } from 'node:crypto';

export const GENESIS_PREV_HASH = '0'.repeat(64);
export const DEFAULT_DIFFICULTY = 2;
export const MAX_DIFFICULTY = 5;
export const BLOCK_TYPES = Object.freeze({
  GENESIS: 'GENESIS',
  VOTE: 'VOTE',
  CLOSE: 'CLOSE',
});

const sha256 = (text) => createHash('sha256').update(text).digest('hex');

/** Turn a raw DIFFICULTY env value into a safe integer (blank -> default). */
export function parseDifficulty(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return DEFAULT_DIFFICULTY;
  }
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n > MAX_DIFFICULTY) {
    throw new RangeError(
      `DIFFICULTY must be an integer from 0 to ${MAX_DIFFICULTY}, got "${raw}"`
    );
  }
  return n;
}

/** Voter codes are compared case-insensitively and without surrounding spaces. */
export function normalizeCode(code) {
  return String(code ?? '').trim().toUpperCase();
}

/** SHA-256 of the voter code. This is what the voters collection stores (codeHash). */
export function hashVoterCode(code) {
  return sha256(normalizeCode(code));
}

/** SHA-256 of voter code and election ID. This is what a VOTE block stores. */
export function computeNullifier(code, electionId) {
  return sha256(JSON.stringify([normalizeCode(code), String(electionId)]));
}

/**
 * SHA-256 of index, electionId, timestamp, type, nullifier, candidateId,
 * prevHash, nonce. JSON encoding keeps field boundaries unambiguous.
 * Missing nullifier/candidateId hash as null.
 */
export function calculateHash(block) {
  return sha256(
    JSON.stringify([
      block.index,
      block.electionId,
      block.timestamp,
      block.type,
      block.nullifier ?? null,
      block.candidateId ?? null,
      block.prevHash,
      block.nonce,
    ])
  );
}

export function meetsDifficulty(hash, difficulty = DEFAULT_DIFFICULTY) {
  return (
    typeof hash === 'string' &&
    /^[0-9a-f]{64}$/.test(hash) &&
    hash.startsWith('0'.repeat(difficulty))
  );
}

/**
 * Proof-of-work: try nonces from 0 until the hash has `difficulty` leading zeros.
 * `fields`: { index, electionId, type, prevHash, timestamp?, nullifier?, candidateId? }
 * Returns a plain block object including nonce and hash.
 */
export function mineBlock(fields, difficulty = DEFAULT_DIFFICULTY) {
  const block = {
    index: fields.index,
    electionId: String(fields.electionId),
    timestamp: fields.timestamp ?? new Date().toISOString(),
    type: fields.type,
  };
  if (fields.type === BLOCK_TYPES.VOTE) {
    block.nullifier = fields.nullifier;
    block.candidateId = fields.candidateId;
  }
  block.prevHash = fields.prevHash;
  block.nonce = 0;
  let hash = calculateHash(block);
  while (!meetsDifficulty(hash, difficulty)) {
    block.nonce += 1;
    hash = calculateHash(block);
  }
  block.hash = hash;
  return block;
}

export function createGenesisBlock(electionId, difficulty = DEFAULT_DIFFICULTY, timestamp) {
  return mineBlock(
    {
      index: 0,
      electionId,
      timestamp,
      type: BLOCK_TYPES.GENESIS,
      prevHash: GENESIS_PREV_HASH,
    },
    difficulty
  );
}

/**
 * Mine the block that follows `prevBlock`.
 * `fields`: { type, nullifier?, candidateId?, timestamp? }
 * This does NOT check the append rules; call canAppend first.
 */
export function createNextBlock(prevBlock, fields, difficulty = DEFAULT_DIFFICULTY) {
  return mineBlock(
    {
      ...fields,
      index: prevBlock.index + 1,
      electionId: prevBlock.electionId,
      prevHash: prevBlock.hash,
    },
    difficulty
  );
}

export function getChainHead(chain) {
  return chain.length ? chain[chain.length - 1] : null;
}

export function isClosed(chain) {
  return chain.some((b) => b.type === BLOCK_TYPES.CLOSE);
}

/**
 * Check the ledger's append rules for a block that has not been mined yet.
 * `fields`: { type, nullifier?, candidateId? }
 * `candidateIds`: valid candidate ids (needed for VOTE blocks).
 * Returns { ok: true } or { ok: false, code, reason }.
 * Codes: BAD_TYPE, NO_GENESIS, ALREADY_STARTED, CLOSED, BAD_CANDIDATE, BAD_NULLIFIER, DUPLICATE_NULLIFIER
 */
export function canAppend(chain, fields, candidateIds = []) {
  const no = (code, reason) => ({ ok: false, code, reason });
  const { type } = fields;

  if (!Object.values(BLOCK_TYPES).includes(type)) {
    return no('BAD_TYPE', `Unknown block type "${type}"`);
  }
  if (chain.length === 0) {
    return type === BLOCK_TYPES.GENESIS
      ? { ok: true }
      : no('NO_GENESIS', 'Chain has no genesis block yet');
  }
  if (type === BLOCK_TYPES.GENESIS) {
    return no('ALREADY_STARTED', 'Genesis block already exists');
  }
  if (isClosed(chain)) {
    return no('CLOSED', 'Election is closed; no blocks may follow CLOSE');
  }
  if (type === BLOCK_TYPES.VOTE) {
    if (typeof fields.nullifier !== 'string' || !fields.nullifier) {
      return no('BAD_NULLIFIER', 'VOTE block needs a nullifier');
    }
    if (!candidateIds.includes(fields.candidateId)) {
      return no('BAD_CANDIDATE', 'Candidate is not part of this election');
    }
    if (chain.some((b) => b.nullifier === fields.nullifier)) {
      return no('DUPLICATE_NULLIFIER', 'This nullifier has already voted');
    }
  }
  return { ok: true };
}

/**
 * Walk the chain and check every rule from README section 6.
 * Options: { electionId?, candidateIds?, difficulty? }
 * Returns { valid: true, length, headHash }
 *      or { valid: false, brokenIndex, reason, length }.
 */
export function verifyChain(chain, options = {}) {
  const { electionId, candidateIds, difficulty = DEFAULT_DIFFICULTY } = options;
  const length = Array.isArray(chain) ? chain.length : 0;
  const fail = (brokenIndex, reason) => ({ valid: false, brokenIndex, reason, length });

  if (length === 0) return fail(0, 'Chain is empty');

  const seen = new Set();
  let closed = false;

  for (let i = 0; i < length; i++) {
    const b = chain[i];
    if (!b || typeof b !== 'object') return fail(i, 'Block is missing or malformed');

    if (b.index !== i) return fail(i, `Index is ${b.index}, expected ${i}`);

    const expectedElection = electionId !== undefined ? String(electionId) : chain[0].electionId;
    if (b.electionId !== expectedElection) {
      return fail(i, 'Block belongs to a different election');
    }

    if (calculateHash(b) !== b.hash) {
      return fail(i, 'Hash does not match block contents');
    }

    const expectedPrev = i === 0 ? GENESIS_PREV_HASH : chain[i - 1].hash;
    if (b.prevHash !== expectedPrev) {
      return fail(i, i === 0 ? 'Genesis prevHash must be 64 zeros' : 'prevHash does not match previous block');
    }

    if (!meetsDifficulty(b.hash, difficulty)) {
      return fail(i, `Hash does not meet difficulty ${difficulty}`);
    }

    if (closed) return fail(i, 'Block found after CLOSE');

    if (i === 0) {
      if (b.type !== BLOCK_TYPES.GENESIS) return fail(i, 'First block must be GENESIS');
    } else if (b.type !== BLOCK_TYPES.VOTE && b.type !== BLOCK_TYPES.CLOSE) {
      return fail(i, `Unexpected block type "${b.type}"`);
    }

    if (b.type === BLOCK_TYPES.VOTE) {
      if (typeof b.nullifier !== 'string' || !b.nullifier || typeof b.candidateId !== 'string' || !b.candidateId) {
        return fail(i, 'VOTE block needs a nullifier and a candidateId');
      }
      if (candidateIds && !candidateIds.includes(b.candidateId)) {
        return fail(i, 'VOTE block names an unknown candidate');
      }
      if (seen.has(b.nullifier)) return fail(i, 'Nullifier already used in this chain');
      seen.add(b.nullifier);
    } else {
      if (b.nullifier != null || b.candidateId != null) {
        return fail(i, `${b.type} block must not carry a nullifier or candidateId`);
      }
      if (b.type === BLOCK_TYPES.CLOSE) closed = true;
    }
  }

  return { valid: true, length, headHash: chain[length - 1].hash };
}

/**
 * Count votes straight from the chain.
 * `candidates`: [{ id, name }]. Returns { total, results: [{ id, name, votes }] }
 * in candidate order. Only VOTE blocks for listed candidates are counted;
 * run verifyChain first so the counts can be trusted.
 */
export function tallyResults(chain, candidates) {
  const votes = new Map(candidates.map((c) => [c.id, 0]));
  for (const b of chain) {
    if (b.type === BLOCK_TYPES.VOTE && votes.has(b.candidateId)) {
      votes.set(b.candidateId, votes.get(b.candidateId) + 1);
    }
  }
  const results = candidates.map((c) => ({ id: c.id, name: c.name, votes: votes.get(c.id) }));
  return { total: results.reduce((sum, r) => sum + r.votes, 0), results };
}
