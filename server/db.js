import { MongoClient } from 'mongodb';

// Cache on globalThis so a warm serverless instance (and node --watch reloads)
// reuse one connection instead of opening a new one per request.
const cache = (globalThis.__votingMongo ??= {
  connecting: null, // Promise<{ client, db }>
  indexing: null, // Promise<void>
});

/**
 * Create every index the app relies on. Safe to call repeatedly.
 *
 * Note: electionId is stored as a STRING (the election _id's hex string) in
 * voters and blocks, so it can be used directly as ledger hash input.
 */
async function ensureIndexes(db) {
  await Promise.all([
    db.collection('elections').createIndex({ createdAt: -1 }),

    // One voter record per code per election.
    db
      .collection('voters')
      .createIndex({ electionId: 1, codeHash: 1 }, { unique: true }),

    // Two blocks can never take the same position in a chain.
    db
      .collection('blocks')
      .createIndex({ electionId: 1, index: 1 }, { unique: true }),

    // A nullifier can appear only once per election. Partial so that
    // GENESIS and CLOSE blocks (no nullifier) are not indexed.
    db.collection('blocks').createIndex(
      { electionId: 1, nullifier: 1 },
      {
        unique: true,
        partialFilterExpression: { nullifier: { $type: 'string' } },
      }
    ),
  ]);
}

function connect() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    return Promise.reject(new Error('MONGODB_URI is not set'));
  }
  const client = new MongoClient(uri, {
    maxPoolSize: 5,
    serverSelectionTimeoutMS: 8000,
  });
  return client.connect().then(() => ({ client, db: client.db() }));
}

/**
 * Returns the connected Db. Connects and creates indexes on first call;
 * later calls reuse the cached connection. A failed attempt is not cached,
 * so the next request retries.
 */
export async function getDb() {
  if (!cache.connecting) {
    cache.connecting = connect().catch((err) => {
      cache.connecting = null;
      throw err;
    });
  }
  const { db } = await cache.connecting;

  if (!cache.indexing) {
    cache.indexing = ensureIndexes(db).catch((err) => {
      cache.indexing = null;
      throw err;
    });
  }
  await cache.indexing;

  return db;
}

/** Shortcut for the three collections: { elections, voters, blocks }. */
export async function getCollections() {
  const db = await getDb();
  return {
    elections: db.collection('elections'),
    voters: db.collection('voters'),
    blocks: db.collection('blocks'),
  };
}

/** Close the connection (local shutdown and scripts; not used on Vercel). */
export async function closeDb() {
  if (!cache.connecting) return;
  const pending = cache.connecting;
  cache.connecting = null;
  cache.indexing = null;
  try {
    const { client } = await pending;
    await client.close();
  } catch {
    // connection never succeeded; nothing to close
  }
}
