// Integration test: the real Express app (server/app.js) over HTTP, backed by a small
// in-memory stand-in for MongoDB that enforces the same unique indexes as server/db.js.
// Covers README section 15 (application level) and the section 17 demo flow.
import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';

process.env.ADMIN_PASSWORD = 'test-admin-password';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret';
process.env.DIFFICULTY = '2';
process.env.DEMO_MODE = 'true';

const { createApp } = await import('../server/app.js');
const { hashVoterCode } = await import('../server/ledger.js');

// ---------- minimal in-memory MongoDB stand-in ----------

const tick = () => new Promise((r) => setImmediate(r)); // lets concurrent requests interleave

function dupError() {
  return Object.assign(new Error('E11000 duplicate key'), { code: 11000 });
}

function matches(doc, filter) {
  return Object.entries(filter).every(([key, cond]) => {
    const v = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !('_bsontype' in cond)) {
      if ('$in' in cond) return cond.$in.some((x) => String(x) === String(v));
      throw new Error(`fake db: unsupported operator in ${JSON.stringify(cond)}`);
    }
    return String(v) === String(cond);
  });
}

class FakeCollection {
  constructor(uniques = []) {
    this.docs = [];
    this.uniques = uniques; // each: { fields: [..], onlyIfString?: field }
    this.nextId = 1;
    this.failNextInsert = false; // test hook: simulate a database outage once
  }

  #checkUnique(doc, ignore) {
    for (const u of this.uniques) {
      if (u.onlyIfString && typeof doc[u.onlyIfString] !== 'string') continue;
      const clash = this.docs.some((d) => d !== ignore && u.fields.every((f) => String(d[f]) === String(doc[f])));
      if (clash) throw dupError();
    }
  }

  async insertOne(doc) {
    await tick();
    if (this.failNextInsert) {
      this.failNextInsert = false;
      throw new Error('simulated database outage');
    }
    const stored = { ...doc, _id: doc._id ?? String(this.nextId++).padStart(24, '0') };
    this.#checkUnique(stored);
    this.docs.push(stored);
    doc._id = stored._id;
    return { insertedId: stored._id };
  }

  async insertMany(docs) {
    await tick();
    for (const d of docs) await this.insertOne({ ...d });
    return { insertedCount: docs.length };
  }

  find(filter = {}) {
    let rows = this.docs.filter((d) => matches(d, filter));
    const cursor = {
      sort: (spec) => {
        const [[k, dir]] = Object.entries(spec);
        rows = [...rows].sort((a, b) => (a[k] > b[k] ? 1 : a[k] < b[k] ? -1 : 0) * dir);
        return cursor;
      },
      limit: (n) => {
        rows = rows.slice(0, n);
        return cursor;
      },
      toArray: async () => {
        await tick();
        return rows.map((d) => ({ ...d }));
      },
    };
    return cursor;
  }

  async findOne(filter) {
    await tick();
    const d = this.docs.find((x) => matches(x, filter));
    return d ? { ...d } : null;
  }

  async countDocuments(filter = {}) {
    await tick();
    return this.docs.filter((d) => matches(d, filter)).length;
  }

  #apply(doc, update) {
    if (update.$set) Object.assign(doc, update.$set);
    if (update.$unset) for (const k of Object.keys(update.$unset)) delete doc[k];
  }

  async findOneAndUpdate(filter, update) {
    await tick();
    const d = this.docs.find((x) => matches(x, filter));
    if (!d) return null;
    const before = { ...d };
    this.#apply(d, update);
    return before;
  }

  async updateOne(filter, update) {
    await tick();
    const d = this.docs.find((x) => matches(x, filter));
    if (d) this.#apply(d, update);
    return { matchedCount: d ? 1 : 0 };
  }

  async deleteMany(filter) {
    await tick();
    this.docs = this.docs.filter((d) => !matches(d, filter));
    return {};
  }

  async deleteOne(filter) {
    await tick();
    const i = this.docs.findIndex((d) => matches(d, filter));
    if (i >= 0) this.docs.splice(i, 1);
    return {};
  }
}

function makeDb() {
  return {
    elections: new FakeCollection(),
    voters: new FakeCollection([{ fields: ['electionId', 'codeHash'] }]),
    blocks: new FakeCollection([
      { fields: ['electionId', 'index'] },
      { fields: ['electionId', 'nullifier'], onlyIfString: 'nullifier' },
    ]),
  };
}

// ---------- HTTP helpers ----------

let db;
let server;
let base;
let adminToken;

before(async () => {
  db = makeDb();
  // The fake stores ids as strings; the app parses 24-hex ids into ObjectIds, which the
  // matcher compares by string, so the same code path runs as with a real database.
  const app = createApp({ getCollections: async () => db });
  await new Promise((resolve) => {
    server = app.listen(0, '127.0.0.1', resolve);
  });
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => new Promise((resolve) => server.close(resolve)));

async function call(method, path, { body, token } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* empty body */
  }
  return { status: res.status, data };
}

async function login() {
  const r = await call('POST', '/api/admin/login', { body: { password: process.env.ADMIN_PASSWORD } });
  assert.equal(r.status, 200);
  return r.data.token;
}

async function createElection(over = {}) {
  const r = await call('POST', '/api/admin/elections', {
    token: adminToken,
    body: { title: 'Class president', candidates: ['Alice', 'Bob', 'Cara'], voterCount: 5, ...over },
  });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  return r.data;
}

// ---------- section 15 + section 17, in demo-script order ----------

describe('application level (README section 15)', () => {
  let election; // { id, candidates, ... }
  let codes;
  let receipts = [];

  test('admin login with wrong password is rejected', async () => {
    const r = await call('POST', '/api/admin/login', { body: { password: 'nope' } });
    assert.equal(r.status, 401);
    assert.equal(r.data.token, undefined);
    adminToken = await login();
  });

  test('admin routes need a token', async () => {
    const r = await call('POST', '/api/admin/elections', {
      body: { title: 'x', candidates: ['a', 'b'], voterCount: 1 },
    });
    assert.equal(r.status, 401);
    const bad = await call('POST', '/api/admin/elections', {
      token: 'not-a-jwt',
      body: { title: 'x', candidates: ['a', 'b'], voterCount: 1 },
    });
    assert.equal(bad.status, 401);
  });

  test('create election: genesis block and voter codes', async () => {
    const r = await createElection();
    election = r.election;
    codes = r.codes;
    assert.equal(codes.length, 5);
    assert.equal(new Set(codes).size, 5);
    assert.equal(r.genesis.type, 'GENESIS');
    assert.equal(r.genesis.index, 0);
    assert.equal(r.genesis.prevHash, '0'.repeat(64));
    assert.equal(election.candidates.length, 3);
    assert.equal(election.status, 'open');

    // Only hashes are stored, never the plain codes.
    const stored = db.voters.docs.filter((v) => v.electionId === election.id);
    assert.equal(stored.length, 5);
    for (const c of codes) {
      assert.ok(stored.some((v) => v.codeHash === hashVoterCode(c)));
      assert.ok(!JSON.stringify(db.voters.docs).includes(c));
    }
    assert.ok(stored.every((v) => v.used === false && !('candidateId' in v)));
  });

  test('create election validates input', async () => {
    const bad = [
      { title: '' },
      { candidates: ['only one'] },
      { candidates: ['Same', 'same'] },
      { voterCount: 0 },
      { voterCount: 201 },
      { voterCount: '5' },
    ];
    for (const over of bad) {
      const r = await call('POST', '/api/admin/elections', {
        token: adminToken,
        body: { title: 'T', candidates: ['A', 'B'], voterCount: 2, ...over },
      });
      assert.equal(r.status, 400, JSON.stringify(over));
    }
    assert.equal(db.elections.docs.length, 1, 'rejected requests must not leave elections behind');
  });

  test('valid code votes: VOTE block appended, receipt returned', async () => {
    const r = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: codes[0], candidateId: 'c1' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.receipt.blockIndex, 1);
    assert.match(r.data.receipt.hash, /^00[0-9a-f]{62}$/);
    assert.ok(r.data.receipt.timestamp);
    receipts.push(r.data.receipt);
  });

  test('code is accepted in lower case with spaces (normalised)', async () => {
    const r = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: `  ${codes[1].toLowerCase()} `, candidateId: 'c2' },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.receipt.blockIndex, 2);
    receipts.push(r.data.receipt);
  });

  test('same code votes again: rejected', async () => {
    const r = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: codes[0], candidateId: 'c2' },
    });
    assert.equal(r.status, 403);
    const r2 = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: codes[1].toLowerCase(), candidateId: 'c2' },
    });
    assert.equal(r2.status, 403);
  });

  test('unknown code: rejected', async () => {
    const r = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: 'ZZZZ-ZZZZ', candidateId: 'c1' },
    });
    assert.equal(r.status, 403);
  });

  test('code from another election does not work here', async () => {
    const other = await createElection({ title: 'Other', voterCount: 1 });
    const r = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: other.codes[0], candidateId: 'c1' },
    });
    assert.equal(r.status, 403);
    await call('DELETE', `/api/admin/elections/${other.election.id}`, { token: adminToken });
  });

  test('invalid candidate: rejected, and the code is not burned', async () => {
    const r = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: codes[2], candidateId: 'c99' },
    });
    assert.equal(r.status, 400);
    const ok = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: codes[2], candidateId: 'c1' },
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.receipt.blockIndex, 3);
  });

  test('malformed vote bodies are rejected', async () => {
    for (const body of [{}, { code: 'AAAA-BBBB' }, { candidateId: 'c1' }, { code: 5, candidateId: 'c1' }]) {
      const r = await call('POST', `/api/elections/${election.id}/vote`, { body });
      assert.equal(r.status, 400, JSON.stringify(body));
    }
    const missing = await call('POST', '/api/elections/000000000000000000000000/vote', {
      body: { code: 'AAAA-BBBB', candidateId: 'c1' },
    });
    assert.equal(missing.status, 404);
    const junk = await call('GET', '/api/elections/not-an-id');
    assert.equal(junk.status, 404);
  });

  test('results come from the chain and match the votes cast', async () => {
    const r = await call('GET', `/api/elections/${election.id}`);
    assert.equal(r.status, 200);
    assert.equal(r.data.results.total, 3);
    assert.deepEqual(
      r.data.results.results.map((x) => [x.id, x.votes]),
      [['c1', 2], ['c2', 1], ['c3', 0]]
    );
    assert.equal(r.data.verification.valid, true);
    assert.equal(r.data.election.voteCount, 3);
    assert.equal(r.data.headHash, receipts.at(-1) && r.data.headHash); // head exists
    // The election document never stores totals.
    assert.ok(!('results' in db.elections.docs[0]) && !('votes' in db.elections.docs[0]));
  });

  test('chain endpoint returns every block without Mongo ids; blocks hold no code', async () => {
    const r = await call('GET', `/api/elections/${election.id}/chain`);
    assert.equal(r.status, 200);
    assert.equal(r.data.blocks.length, 4);
    assert.deepEqual(r.data.blocks.map((b) => b.type), ['GENESIS', 'VOTE', 'VOTE', 'VOTE']);
    assert.ok(r.data.blocks.every((b) => !('_id' in b)));
    for (const c of codes) assert.ok(!JSON.stringify(r.data).includes(c));
  });

  test('verify untouched chain: valid', async () => {
    const r = await call('GET', `/api/elections/${election.id}/verify`);
    assert.equal(r.status, 200);
    assert.equal(r.data.valid, true);
    assert.equal(r.data.length, 4);
  });

  test('tamper then verify: invalid, first broken block shown; results ignore it', async () => {
    const t = await call('POST', `/api/admin/elections/${election.id}/tamper`, { token: adminToken });
    assert.equal(t.status, 200);
    assert.equal(t.data.tampered, true);
    assert.equal(t.data.blockIndex, 1);

    const v = await call('GET', `/api/elections/${election.id}/verify`);
    assert.equal(v.data.valid, false);
    assert.equal(v.data.brokenIndex, 1);
    assert.match(v.data.reason, /hash/i);

    const d = await call('GET', `/api/elections/${election.id}`);
    assert.equal(d.data.verification.valid, false);
    assert.equal(d.data.results.total, 0, 'only blocks before the break are counted');
    assert.equal(d.data.election.tampered, true);

    const list = await call('GET', '/api/elections');
    assert.equal(list.data.demoMode, true);
    assert.equal(list.data.elections.find((e) => e.id === election.id).tampered, true);
  });

  test('restore then verify: valid again', async () => {
    const t = await call('POST', `/api/admin/elections/${election.id}/tamper`, { token: adminToken });
    assert.equal(t.data.tampered, false);
    const v = await call('GET', `/api/elections/${election.id}/verify`);
    assert.equal(v.data.valid, true);
    const d = await call('GET', `/api/elections/${election.id}`);
    assert.equal(d.data.results.total, 3);
    assert.equal(d.data.election.tampered, false);
  });

  test('more voter codes can be generated while open', async () => {
    const r = await call('POST', `/api/admin/elections/${election.id}/voters`, {
      token: adminToken,
      body: { count: 2 },
    });
    assert.equal(r.status, 201);
    assert.equal(r.data.codes.length, 2);
    assert.ok(r.data.codes.every((c) => !codes.includes(c)));
    codes.push(...r.data.codes);
    const noAuth = await call('POST', `/api/admin/elections/${election.id}/voters`, { body: { count: 1 } });
    assert.equal(noAuth.status, 401);
  });

  test('close election: CLOSE block appended; second close rejected', async () => {
    const r = await call('POST', `/api/admin/elections/${election.id}/close`, { token: adminToken });
    assert.equal(r.status, 200);
    assert.equal(r.data.block.type, 'CLOSE');
    assert.equal(r.data.block.index, 4);
    assert.equal(r.data.election.status, 'closed');
    const again = await call('POST', `/api/admin/elections/${election.id}/close`, { token: adminToken });
    assert.equal(again.status, 409);
  });

  test('vote after election closed: rejected; no more codes either', async () => {
    const r = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: codes[3], candidateId: 'c1' },
    });
    assert.equal(r.status, 409);
    const more = await call('POST', `/api/admin/elections/${election.id}/voters`, {
      token: adminToken,
      body: { count: 1 },
    });
    assert.equal(more.status, 409);
    // The rejected vote must not have burned the code.
    const stored = db.voters.docs.find((v) => v.codeHash === hashVoterCode(codes[3]));
    assert.equal(stored.used, false);
  });

  test('final state: valid chain, final results, CLOSE block last (demo steps 7-8)', async () => {
    const v = await call('GET', `/api/elections/${election.id}/verify`);
    assert.equal(v.data.valid, true);
    assert.equal(v.data.length, 5);
    const d = await call('GET', `/api/elections/${election.id}`);
    assert.equal(d.data.election.status, 'closed');
    assert.equal(d.data.results.total, 3);
    const chain = await call('GET', `/api/elections/${election.id}/chain`);
    assert.equal(chain.data.blocks.at(-1).type, 'CLOSE');
  });

  test('delete election removes its blocks, codes and record', async () => {
    const r = await call('DELETE', `/api/admin/elections/${election.id}`, { token: adminToken });
    assert.equal(r.status, 200);
    assert.equal(db.blocks.docs.filter((b) => b.electionId === election.id).length, 0);
    assert.equal(db.voters.docs.filter((v) => v.electionId === election.id).length, 0);
    const gone = await call('GET', `/api/elections/${election.id}`);
    assert.equal(gone.status, 404);
  });
});

// ---------- concurrency, failure handling, demo-mode switch ----------

describe('robustness', () => {
  test('parallel votes with different codes all succeed with consecutive blocks', async () => {
    const { election, codes } = await createElection({ voterCount: 8 });
    const results = await Promise.all(
      codes.map((code, i) =>
        call('POST', `/api/elections/${election.id}/vote`, { body: { code, candidateId: `c${(i % 3) + 1}` } })
      )
    );
    assert.deepEqual(results.map((r) => r.status), Array(8).fill(201));
    const indexes = results.map((r) => r.data.receipt.blockIndex).sort((a, b) => a - b);
    assert.deepEqual(indexes, [1, 2, 3, 4, 5, 6, 7, 8]);
    const v = await call('GET', `/api/elections/${election.id}/verify`);
    assert.equal(v.data.valid, true);
    assert.equal(v.data.length, 9);
  });

  test('same code raced in parallel: exactly one vote is recorded', async () => {
    const { election, codes } = await createElection({ voterCount: 1 });
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        call('POST', `/api/elections/${election.id}/vote`, { body: { code: codes[0], candidateId: 'c1' } })
      )
    );
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.equal(results.filter((r) => r.status === 403).length, 4);
    const chain = await call('GET', `/api/elections/${election.id}/chain`);
    assert.equal(chain.data.blocks.filter((b) => b.type === 'VOTE').length, 1);
  });

  test('append failure releases the code so the voter can retry', async () => {
    const { election, codes } = await createElection({ voterCount: 1 });
    db.blocks.failNextInsert = true;
    const fail = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: codes[0], candidateId: 'c1' },
    });
    assert.equal(fail.status, 500);
    assert.equal(fail.data.error, 'Internal server error');
    const stored = db.voters.docs.find((v) => v.codeHash === hashVoterCode(codes[0]));
    assert.equal(stored.used, false, 'code must be released after a failed append');
    const retry = await call('POST', `/api/elections/${election.id}/vote`, {
      body: { code: codes[0], candidateId: 'c1' },
    });
    assert.equal(retry.status, 201);
  });

  test('tamper with no votes yet is refused', async () => {
    const { election } = await createElection({ voterCount: 1 });
    const r = await call('POST', `/api/admin/elections/${election.id}/tamper`, { token: adminToken });
    assert.equal(r.status, 409);
  });

  test('tamper endpoint is disabled outside DEMO_MODE and the flag is hidden', async () => {
    const { election, codes } = await createElection({ voterCount: 1 });
    await call('POST', `/api/elections/${election.id}/vote`, { body: { code: codes[0], candidateId: 'c1' } });
    process.env.DEMO_MODE = 'false';
    try {
      const r = await call('POST', `/api/admin/elections/${election.id}/tamper`, { token: adminToken });
      assert.equal(r.status, 403);
      const list = await call('GET', '/api/elections');
      assert.equal(list.data.demoMode, false);
      assert.ok(list.data.elections.every((e) => !('tampered' in e)));
    } finally {
      process.env.DEMO_MODE = 'true';
    }
  });

  test('bad JSON and unknown routes return JSON errors', async () => {
    const res = await fetch(`${base}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{oops',
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).error, 'Invalid JSON body');
    const nf = await call('GET', '/api/nothing-here');
    assert.equal(nf.status, 404);
  });
});
