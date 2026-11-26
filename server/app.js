// Express app: shared by the Vercel function (api/index.js) and the local server (server/dev.js).
import express from 'express';
import { ObjectId } from 'mongodb';
import { randomInt } from 'node:crypto';
import { getCollections } from './db.js';
import { adminLogin, requireAdmin } from './auth.js';
import {
  BLOCK_TYPES,
  canAppend,
  computeNullifier,
  createGenesisBlock,
  createNextBlock,
  getChainHead,
  hashVoterCode,
  parseDifficulty,
  tallyResults,
  verifyChain,
} from './ledger.js';

// ---------- helpers ----------

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no I, O, 0, 1
const MAX_CODES_PER_REQUEST = 200;
const MAX_APPEND_RETRIES = 10;

const isDemoMode = () => String(process.env.DEMO_MODE ?? '').trim().toLowerCase() === 'true';

function generateCode() {
  const pick = () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
  const part = () => Array.from({ length: 4 }, pick).join('');
  return `${part()}-${part()}`;
}

function cleanString(value, field, { min = 1, max }) {
  if (typeof value !== 'string') throw new HttpError(400, `${field} must be a string`);
  const v = value.trim();
  if (v.length < min) throw new HttpError(400, `${field} is required`);
  if (v.length > max) throw new HttpError(400, `${field} must be at most ${max} characters`);
  return v;
}

function cleanInt(value, field, { min, max }) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new HttpError(400, `${field} must be a whole number from ${min} to ${max}`);
  }
  return value;
}

function parseElectionId(raw) {
  if (typeof raw !== 'string' || !/^[0-9a-f]{24}$/i.test(raw)) {
    throw new HttpError(404, 'Election not found');
  }
  return new ObjectId(raw);
}

/** Block as sent to clients (no Mongo _id). */
export function toPublicBlock(b) {
  const { _id, ...rest } = b;
  return rest;
}

/** `tampered` is only exposed while DEMO_MODE is on. */
function toPublicElection(e, voteCount) {
  return {
    id: e._id.toString(),
    title: e.title,
    description: e.description,
    candidates: e.candidates,
    status: e.status,
    createdAt: e.createdAt,
    voteCount,
    ...(isDemoMode() ? { tampered: Boolean(e.tamper) } : {}),
  };
}

export function createApp(deps = {}) {
  const db = deps.getCollections ?? getCollections;
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '20kb' }));

  // ---------- data helpers (need the collections) ----------

  async function loadChain(electionId) {
    const { blocks } = await db();
    return blocks.find({ electionId }).sort({ index: 1 }).toArray();
  }

  async function countVotes(electionId) {
    const { blocks } = await db();
    return blocks.countDocuments({ electionId, type: BLOCK_TYPES.VOTE });
  }

  async function getElectionOr404(rawId) {
    const _id = parseElectionId(rawId);
    const { elections } = await db();
    const election = await elections.findOne({ _id });
    if (!election) throw new HttpError(404, 'Election not found');
    return election;
  }

  function verifyElectionChain(election, chain) {
    return verifyChain(chain, {
      electionId: election._id.toString(),
      candidateIds: election.candidates.map((c) => c.id),
      difficulty: parseDifficulty(process.env.DIFFICULTY),
    });
  }

  /**
   * Check the ledger rules, mine the next block, insert it. If another request
   * took the same index (unique index, error 11000), reload the chain and retry.
   * Returns { block } or { rejected: { code, reason } }.
   */
  async function appendBlock(electionId, fields, candidateIds) {
    const { blocks } = await db();
    const difficulty = parseDifficulty(process.env.DIFFICULTY);
    for (let attempt = 0; attempt < MAX_APPEND_RETRIES; attempt++) {
      const chain = await loadChain(electionId);
      const check = canAppend(chain, fields, candidateIds);
      if (!check.ok) return { rejected: check };
      const block = createNextBlock(getChainHead(chain), fields, difficulty);
      try {
        await blocks.insertOne({ ...block }); // copy: the driver adds _id to what it inserts
        return { block };
      } catch (err) {
        if (err?.code !== 11000) throw err;
      }
    }
    throw new HttpError(503, 'Too many simultaneous requests, please try again');
  }

  /** Create `count` new unique codes for an election; returns plain-text codes. */
  async function issueCodes(electionId, count) {
    const { voters } = await db();
    const issued = [];
    for (let round = 0; issued.length < count && round < 5; round++) {
      const fresh = new Map(); // codeHash -> code
      while (fresh.size < count - issued.length) {
        const code = generateCode();
        fresh.set(hashVoterCode(code), code);
      }
      const clash = await voters
        .find({ electionId, codeHash: { $in: [...fresh.keys()] } })
        .toArray();
      for (const v of clash) fresh.delete(v.codeHash);
      if (fresh.size === 0) continue;
      await voters.insertMany(
        [...fresh.keys()].map((codeHash) => ({ electionId, codeHash, used: false })),
        { ordered: false }
      );
      issued.push(...fresh.values());
    }
    if (issued.length < count) throw new HttpError(500, 'Could not generate unique codes');
    return issued;
  }

  /** Give a code back so the voter can retry. Never throws. */
  async function releaseCode(electionId, codeHash) {
    try {
      const { voters } = await db();
      await voters.updateOne({ electionId, codeHash }, { $set: { used: false } });
    } catch (err) {
      console.error('Failed to release voter code', err);
    }
  }

  // ---------- routes: public ----------

  app.post('/api/admin/login', adminLogin);

  app.get('/api/elections', async (req, res) => {
    const { elections } = await db();
    const list = await elections.find({}).sort({ createdAt: -1 }).limit(100).toArray();
    const counts = await Promise.all(list.map((e) => countVotes(e._id.toString())));
    res.json({
      elections: list.map((e, i) => toPublicElection(e, counts[i])),
      demoMode: isDemoMode(),
    });
  });

  // Details plus results. Results are counted from the chain only, never from a stored
  // counter. If verification fails, only blocks BEFORE the first broken block are counted.
  app.get('/api/elections/:id', async (req, res) => {
    const election = await getElectionOr404(req.params.id);
    const chain = await loadChain(election._id.toString());
    const verification = verifyElectionChain(election, chain);
    const trusted = verification.valid ? chain : chain.slice(0, verification.brokenIndex);
    const voteCount = chain.filter((b) => b.type === BLOCK_TYPES.VOTE).length;
    res.json({
      election: toPublicElection(election, voteCount),
      results: tallyResults(trusted, election.candidates),
      verification,
      headHash: chain.length ? getChainHead(chain).hash : null,
    });
  });

  app.get('/api/elections/:id/chain', async (req, res) => {
    const election = await getElectionOr404(req.params.id);
    const chain = await loadChain(election._id.toString());
    res.json({ electionId: election._id.toString(), blocks: chain.map(toPublicBlock) });
  });

  app.get('/api/elections/:id/verify', async (req, res) => {
    const election = await getElectionOr404(req.params.id);
    const chain = await loadChain(election._id.toString());
    res.json(verifyElectionChain(election, chain));
  });

  app.post('/api/elections/:id/vote', async (req, res) => {
    const code = cleanString(req.body?.code, 'code', { max: 64 });
    const candidateId = cleanString(req.body?.candidateId, 'candidateId', { max: 40 });

    const election = await getElectionOr404(req.params.id);
    const electionId = election._id.toString();
    if (election.status !== 'open') throw new HttpError(409, 'Election is closed');
    const candidateIds = election.candidates.map((c) => c.id);
    // Check the candidate before touching the code, so a bad request never burns a code.
    if (!candidateIds.includes(candidateId)) throw new HttpError(400, 'Invalid candidate');

    // One atomic update: only an unused, matching code can be claimed.
    const { voters } = await db();
    const codeHash = hashVoterCode(code);
    const claimed = await voters.findOneAndUpdate(
      { electionId, codeHash, used: false },
      { $set: { used: true } }
    );
    if (!claimed) throw new HttpError(403, 'Invalid or already used code');

    let result;
    try {
      result = await appendBlock(
        electionId,
        { type: BLOCK_TYPES.VOTE, nullifier: computeNullifier(code, electionId), candidateId },
        candidateIds
      );
    } catch (err) {
      await releaseCode(electionId, codeHash); // append failed: let the voter retry
      throw err;
    }

    if (result.rejected) {
      const { code: reason, reason: message } = result.rejected;
      if (reason === 'DUPLICATE_NULLIFIER') {
        // This code's vote is already on the chain, so the code must stay used.
        throw new HttpError(409, 'This code has already voted');
      }
      await releaseCode(electionId, codeHash);
      throw new HttpError(reason === 'CLOSED' ? 409 : 400, message);
    }

    const { block } = result;
    res.status(201).json({
      receipt: { blockIndex: block.index, hash: block.hash, timestamp: block.timestamp },
    });
  });

  // ---------- routes: admin ----------

  app.post('/api/admin/elections', requireAdmin, async (req, res) => {
    const body = req.body ?? {};
    const title = cleanString(body.title, 'title', { max: 120 });
    const description =
      body.description == null || body.description === ''
        ? ''
        : cleanString(body.description, 'description', { max: 500 });
    if (!Array.isArray(body.candidates)) throw new HttpError(400, 'candidates must be a list');
    cleanInt(body.candidates.length, 'number of candidates', { min: 2, max: 10 });
    const names = body.candidates.map((n) => cleanString(n, 'candidate name', { max: 80 }));
    if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) {
      throw new HttpError(400, 'candidate names must be unique');
    }
    const voterCount = cleanInt(body.voterCount, 'voterCount', { min: 1, max: MAX_CODES_PER_REQUEST });

    const { elections, blocks, voters } = await db();
    const candidates = names.map((name, i) => ({ id: `c${i + 1}`, name }));
    const doc = { title, description, candidates, status: 'open', createdAt: new Date() };
    const { insertedId } = await elections.insertOne(doc);
    const electionId = insertedId.toString();

    try {
      const genesis = createGenesisBlock(electionId, parseDifficulty(process.env.DIFFICULTY));
      await blocks.insertOne({ ...genesis });
      const codes = await issueCodes(electionId, voterCount);
      res.status(201).json({
        election: toPublicElection({ ...doc, _id: insertedId }, 0),
        codes, // plain-text codes are returned this one time only
        genesis: toPublicBlock(genesis),
      });
    } catch (err) {
      // Undo a half-created election so nothing is left behind.
      await Promise.allSettled([
        blocks.deleteMany({ electionId }),
        voters.deleteMany({ electionId }),
        elections.deleteOne({ _id: insertedId }),
      ]);
      throw err;
    }
  });

  app.post('/api/admin/elections/:id/voters', requireAdmin, async (req, res) => {
    const election = await getElectionOr404(req.params.id);
    if (election.status !== 'open') throw new HttpError(409, 'Election is closed');
    const count = cleanInt(req.body?.count, 'count', { min: 1, max: MAX_CODES_PER_REQUEST });
    const codes = await issueCodes(election._id.toString(), count);
    res.status(201).json({ codes });
  });

  app.post('/api/admin/elections/:id/close', requireAdmin, async (req, res) => {
    const election = await getElectionOr404(req.params.id);
    const electionId = election._id.toString();
    const { elections } = await db();

    const result = await appendBlock(electionId, { type: BLOCK_TYPES.CLOSE }, []);
    if (result.rejected) {
      if (result.rejected.code === 'CLOSED') {
        // Chain says closed; make sure the election record agrees.
        await elections.updateOne({ _id: election._id }, { $set: { status: 'closed' } });
        throw new HttpError(409, 'Election is already closed');
      }
      throw new HttpError(409, result.rejected.reason);
    }
    await elections.updateOne({ _id: election._id }, { $set: { status: 'closed' } });
    res.json({
      election: toPublicElection({ ...election, status: 'closed' }, await countVotes(electionId)),
      block: toPublicBlock(result.block),
    });
  });

  // Demo only: toggles tampering with the first VOTE block (flips its candidate without
  // re-hashing). Call again to restore the original value. The original is kept on the
  // election record, never in the blocks collection.
  app.post('/api/admin/elections/:id/tamper', requireAdmin, async (req, res) => {
    if (!isDemoMode()) throw new HttpError(403, 'Tamper demo is disabled (set DEMO_MODE=true)');
    const election = await getElectionOr404(req.params.id);
    const electionId = election._id.toString();
    const { elections, blocks } = await db();

    if (election.tamper) {
      const { index, originalCandidateId } = election.tamper;
      await blocks.updateOne({ electionId, index }, { $set: { candidateId: originalCandidateId } });
      await elections.updateOne({ _id: election._id }, { $unset: { tamper: '' } });
      return res.json({ tampered: false, blockIndex: index });
    }

    const chain = await loadChain(electionId);
    const target = chain.find((b) => b.type === BLOCK_TYPES.VOTE);
    if (!target) throw new HttpError(409, 'No vote blocks to tamper with yet');
    const other = election.candidates.find((c) => c.id !== target.candidateId);
    // Record the original first, so a half-finished toggle can always be restored.
    await elections.updateOne(
      { _id: election._id },
      { $set: { tamper: { index: target.index, originalCandidateId: target.candidateId } } }
    );
    await blocks.updateOne({ electionId, index: target.index }, { $set: { candidateId: other.id } });
    return res.json({ tampered: true, blockIndex: target.index });
  });

  app.delete('/api/admin/elections/:id', requireAdmin, async (req, res) => {
    const election = await getElectionOr404(req.params.id);
    const electionId = election._id.toString();
    const { elections, blocks, voters } = await db();
    // Election record last, so a failed delete can simply be retried.
    await blocks.deleteMany({ electionId });
    await voters.deleteMany({ electionId });
    await elections.deleteOne({ _id: election._id });
    res.json({ deleted: true });
  });

  // ---------- fallbacks ----------

  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Invalid JSON body' });
    if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body too large' });
    console.error(err);
    return res.status(500).json({ error: 'Internal server error' });
  });

  return app;
}

const app = createApp();
export default app;
