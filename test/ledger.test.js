import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCK_TYPES,
  GENESIS_PREV_HASH,
  DEFAULT_DIFFICULTY,
  calculateHash,
  canAppend,
  computeNullifier,
  createGenesisBlock,
  createNextBlock,
  hashVoterCode,
  isClosed,
  meetsDifficulty,
  mineBlock,
  normalizeCode,
  parseDifficulty,
  tallyResults,
  verifyChain,
} from '../server/ledger.js';

const ELECTION = 'election-abc123';
const D = DEFAULT_DIFFICULTY;
const CANDIDATES = [
  { id: 'c1', name: 'Alice' },
  { id: 'c2', name: 'Bob' },
  { id: 'c3', name: 'Cara' },
];
const IDS = CANDIDATES.map((c) => c.id);
const TS = '2026-01-01T00:00:00.000Z';

const vote = (prev, code, candidateId) =>
  createNextBlock(
    prev,
    { type: BLOCK_TYPES.VOTE, nullifier: computeNullifier(code, ELECTION), candidateId, timestamp: TS },
    D
  );
const close = (prev) => createNextBlock(prev, { type: BLOCK_TYPES.CLOSE, timestamp: TS }, D);

/** genesis + 3 votes (c1, c2, c1) */
function buildChain() {
  const g = createGenesisBlock(ELECTION, D, TS);
  const v1 = vote(g, 'AAAA-1111', 'c1');
  const v2 = vote(v1, 'BBBB-2222', 'c2');
  const v3 = vote(v2, 'CCCC-3333', 'c1');
  return [g, v1, v2, v3];
}
const clone = (chain) => structuredClone(chain);
const verify = (chain) => verifyChain(chain, { electionId: ELECTION, candidateIds: IDS, difficulty: D });

test('hashes are deterministic and meet the difficulty', () => {
  const a = mineBlock({ index: 0, electionId: ELECTION, timestamp: TS, type: 'GENESIS', prevHash: GENESIS_PREV_HASH }, D);
  const b = mineBlock({ index: 0, electionId: ELECTION, timestamp: TS, type: 'GENESIS', prevHash: GENESIS_PREV_HASH }, D);
  assert.deepEqual(a, b);
  assert.equal(calculateHash(a), a.hash);
  assert.equal(calculateHash(a), calculateHash({ ...a }));
  assert.ok(a.hash.startsWith('0'.repeat(D)));
  assert.ok(meetsDifficulty(a.hash, D));
  for (const blk of buildChain()) assert.ok(meetsDifficulty(blk.hash, D));
});

test('genesis block has index 0, GENESIS type and 64-zero prevHash', () => {
  const g = createGenesisBlock(ELECTION, D, TS);
  assert.equal(g.index, 0);
  assert.equal(g.type, 'GENESIS');
  assert.equal(g.prevHash, '0'.repeat(64));
  assert.ok(!('nullifier' in g) && !('candidateId' in g));
});

test('an untouched chain verifies', () => {
  const chain = buildChain();
  const r = verify(chain);
  assert.equal(r.valid, true);
  assert.equal(r.length, 4);
  assert.equal(r.headHash, chain[3].hash);
  assert.equal(verify([...chain, close(chain[3])]).valid, true);
});

test('extra fields such as a Mongo _id do not affect hashing or verification', () => {
  const chain = buildChain().map((b, i) => ({ ...b, _id: `id-${i}` }));
  assert.equal(verify(chain).valid, true);
});

test('changing any field of any block fails verification at that block', () => {
  const base = buildChain();
  const fields = ['index', 'electionId', 'timestamp', 'type', 'nullifier', 'candidateId', 'prevHash', 'nonce', 'hash'];
  for (let i = 0; i < base.length; i++) {
    for (const field of fields) {
      const chain = clone(base);
      const old = chain[i][field];
      chain[i][field] = typeof old === 'number' ? old + 1 : `${old ?? ''}x`;
      const r = verify(chain);
      assert.equal(r.valid, false, `block ${i} field ${field} should be detected`);
      assert.equal(r.brokenIndex, i, `block ${i} field ${field} should break at ${i}`);
    }
  }
});

test('changing prevHash fails verification', () => {
  const chain = clone(buildChain());
  // Re-mine block 2 with a wrong prevHash so only the link is wrong.
  const { hash, nonce, ...rest } = chain[2];
  chain[2] = mineBlock({ ...rest, prevHash: 'f'.repeat(64) }, D);
  const r = verify(chain);
  assert.equal(r.valid, false);
  assert.equal(r.brokenIndex, 2);
  assert.match(r.reason, /prevHash/);
});

test('rewriting a vote and re-mining it breaks the next block', () => {
  const chain = clone(buildChain());
  const { hash, nonce, ...rest } = chain[1];
  chain[1] = mineBlock({ ...rest, candidateId: 'c3' }, D); // valid on its own
  const r = verify(chain);
  assert.equal(r.valid, false);
  assert.equal(r.brokenIndex, 2);
});

test('a repeated nullifier fails verification', () => {
  const chain = buildChain();
  const dup = vote(chain[3], 'AAAA-1111', 'c2'); // same code as block 1, bypassing canAppend
  const r = verify([...chain, dup]);
  assert.equal(r.valid, false);
  assert.equal(r.brokenIndex, 4);
  assert.match(r.reason, /[Nn]ullifier/);
});

test('a block appended after CLOSE fails verification', () => {
  const chain = buildChain();
  const closed = close(chain[3]);
  assert.equal(verify([...chain, closed]).valid, true);
  const late = vote(closed, 'DDDD-4444', 'c1');
  const r = verify([...chain, closed, late]);
  assert.equal(r.valid, false);
  assert.equal(r.brokenIndex, 5);
  assert.match(r.reason, /CLOSE/);
});

test('a hash that is internally correct but misses the difficulty fails', () => {
  const g = createGenesisBlock(ELECTION, D, TS);
  const weak = { index: 1, electionId: ELECTION, timestamp: TS, type: 'CLOSE', prevHash: g.hash, nonce: 0 };
  while (meetsDifficulty(calculateHash(weak), D)) weak.nonce += 1;
  weak.hash = calculateHash(weak);
  const r = verify([g, weak]);
  assert.equal(r.valid, false);
  assert.equal(r.brokenIndex, 1);
  assert.match(r.reason, /difficulty/);
});

test('structural problems are reported', () => {
  assert.equal(verify([]).valid, false);
  const chain = buildChain();
  assert.equal(verify(chain.slice(1)).brokenIndex, 0); // genesis removed
  assert.equal(verify([chain[0], chain[2]]).brokenIndex, 1); // block removed from the middle
  const other = createGenesisBlock('other-election', D, TS);
  assert.equal(verify([other]).valid, false); // wrong election
});

test('results from the chain match the votes cast', () => {
  const chain = buildChain();
  const empty = tallyResults([chain[0]], CANDIDATES);
  assert.equal(empty.total, 0);

  const tally = tallyResults(chain, CANDIDATES);
  assert.equal(tally.total, 3);
  assert.deepEqual(tally.results, [
    { id: 'c1', name: 'Alice', votes: 2 },
    { id: 'c2', name: 'Bob', votes: 1 },
    { id: 'c3', name: 'Cara', votes: 0 },
  ]);
  assert.deepEqual(tallyResults([...chain, close(chain[3])], CANDIDATES), tally); // CLOSE adds no votes
});

test('canAppend enforces the ledger rules', () => {
  const chain = buildChain();
  const nul = (code) => computeNullifier(code, ELECTION);

  assert.equal(canAppend([], { type: 'GENESIS' }).ok, true);
  assert.equal(canAppend([], { type: 'VOTE', nullifier: nul('X'), candidateId: 'c1' }, IDS).code, 'NO_GENESIS');
  assert.equal(canAppend(chain, { type: 'GENESIS' }).code, 'ALREADY_STARTED');
  assert.equal(canAppend(chain, { type: 'NOPE' }).code, 'BAD_TYPE');

  assert.equal(canAppend(chain, { type: 'VOTE', nullifier: nul('NEW'), candidateId: 'c2' }, IDS).ok, true);
  assert.equal(canAppend(chain, { type: 'VOTE', nullifier: nul('NEW'), candidateId: 'zzz' }, IDS).code, 'BAD_CANDIDATE');
  assert.equal(canAppend(chain, { type: 'VOTE', candidateId: 'c1' }, IDS).code, 'BAD_NULLIFIER');
  assert.equal(canAppend(chain, { type: 'VOTE', nullifier: nul('AAAA-1111'), candidateId: 'c1' }, IDS).code, 'DUPLICATE_NULLIFIER');

  const closed = [...chain, close(chain[3])];
  assert.equal(isClosed(chain), false);
  assert.equal(isClosed(closed), true);
  assert.equal(canAppend(closed, { type: 'VOTE', nullifier: nul('NEW'), candidateId: 'c1' }, IDS).code, 'CLOSED');
  assert.equal(canAppend(closed, { type: 'CLOSE' }).code, 'CLOSED');
});

test('voter code helpers: normalised, deterministic, election-bound', () => {
  assert.equal(normalizeCode('  ab-12 '), 'AB-12');
  assert.equal(hashVoterCode(' ab-12'), hashVoterCode('AB-12'));
  assert.match(hashVoterCode('AB-12'), /^[0-9a-f]{64}$/);
  assert.equal(computeNullifier('ab-12', 'e1'), computeNullifier('AB-12', 'e1'));
  assert.notEqual(computeNullifier('AB-12', 'e1'), computeNullifier('AB-12', 'e2'));
  assert.notEqual(computeNullifier('AB-12', 'e1'), hashVoterCode('AB-12'));
});

test('parseDifficulty', () => {
  assert.equal(parseDifficulty(undefined), 2);
  assert.equal(parseDifficulty(''), 2);
  assert.equal(parseDifficulty('3'), 3);
  assert.equal(parseDifficulty('0'), 0);
  assert.throws(() => parseDifficulty('abc'), RangeError);
  assert.throws(() => parseDifficulty('9'), RangeError);
  assert.throws(() => parseDifficulty('-1'), RangeError);
});
