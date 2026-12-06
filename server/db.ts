import { MongoClient, type Db, type IndexSpecification } from 'mongodb';

export const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017';
export const DB_NAME = process.env.DB_NAME || 'my_life_os';

let client: MongoClient | null = null;
let db: Db | null = null;

/**
 * Connect to local MongoDB instance
 */
export async function connectToMongo(): Promise<Db> {
  if (db && client) {
    return db;
  }

  client = new MongoClient(MONGO_URI, {
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
  });

  await client.connect();
  db = client.db(DB_NAME);
  console.log(`[MongoDB] Connected successfully to ${MONGO_URI}/${DB_NAME}`);

  await initMongoIndexes(db);
  return db;
}

/**
 * Get active MongoDB Db instance
 */
export function getDb(): Db {
  if (!db) {
    throw new Error('Database not connected. Call connectToMongo() first.');
  }
  return db;
}

/**
 * Check MongoDB connection status and latency
 */
export async function checkMongoStatus(): Promise<{
  connected: boolean;
  latencyMs: number;
  database: string;
  collections?: string[];
  error?: string;
}> {
  const startTime = Date.now();
  try {
    const activeDb = await connectToMongo();
    await activeDb.command({ ping: 1 });
    const latencyMs = Date.now() - startTime;
    const collectionsList = await activeDb.listCollections().toArray();
    return {
      connected: true,
      latencyMs,
      database: DB_NAME,
      collections: collectionsList.map((c) => c.name),
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      connected: false,
      latencyMs: Date.now() - startTime,
      database: DB_NAME,
      error: `MongoDB unreachable on ${MONGO_URI}: ${msg}`,
    };
  }
}

const APPLICATION_INDEXES: Array<{
  collection: string;
  keys: IndexSpecification;
  options?: { unique?: boolean };
}> = [
  { collection: 'focus_sessions', keys: { id: 1 }, options: { unique: true } },
  { collection: 'focus_sessions', keys: { status: 1 } },
  { collection: 'focus_sessions', keys: { createdAt: -1 } },
  { collection: 'tasks', keys: { id: 1 }, options: { unique: true } },
  { collection: 'tasks', keys: { completed: 1, priority: 1 } },
  { collection: 'tasks', keys: { projectId: 1 } },
  { collection: 'tasks', keys: { createdAt: -1 } },
  { collection: 'projects', keys: { id: 1 }, options: { unique: true } },
  { collection: 'projects', keys: { status: 1 } },
  { collection: 'habits', keys: { id: 1 }, options: { unique: true } },
  { collection: 'habits', keys: { status: 1 } },
  { collection: 'habits', keys: { createdAt: -1 } },
  { collection: 'habit_completions', keys: { habitId: 1, completionDate: 1 }, options: { unique: true } },
  { collection: 'habit_completions', keys: { completionDate: 1 } },
  { collection: 'habit_completions', keys: { habitId: 1 } },
  { collection: 'settings', keys: { key: 1 }, options: { unique: true } },
  { collection: 'chat_sessions', keys: { id: 1 }, options: { unique: true } },
  { collection: 'chat_sessions', keys: { updatedAt: -1 } },
  { collection: 'chat_messages', keys: { id: 1 }, options: { unique: true } },
  { collection: 'chat_messages', keys: { sessionId: 1, timestamp: 1 } },
  { collection: 'migrations', keys: { name: 1 }, options: { unique: true } },
  { collection: 'weekly_reviews', keys: { weekStart: 1 }, options: { unique: true } },
  { collection: 'weekly_reviews', keys: { createdAt: -1 } },
  { collection: 'personal_profiles', keys: { id: 1 }, options: { unique: true } },
  { collection: 'personal_profiles', keys: { updatedAt: -1 } },
];

/** Create application indexes and propagate failures to callers that need strict verification. */
export async function createMongoIndexes(database: Db, collectionNames?: readonly string[]): Promise<void> {
  const selected = collectionNames ? new Set(collectionNames) : undefined;
  for (const index of APPLICATION_INDEXES) {
    if (selected && !selected.has(index.collection)) continue;
    try {
      await database.collection(index.collection).createIndex(index.keys, index.options);
    } catch (err) {
      const details = err instanceof Error ? err.message : String(err);
      throw new Error(`Failed to create index on ${index.collection} ${JSON.stringify(index.keys)}: ${details}`);
    }
  }
}

/**
 * Initialize collection indexes for normal application startup. This preserves
 * the existing best-effort startup behavior; isolated restore calls the strict
 * createMongoIndexes function directly and receives any index error.
 */
export async function initMongoIndexes(database: Db): Promise<void> {
  try {
    await createMongoIndexes(database);
  } catch (err) {
    console.warn('[MongoDB] Index initialization notice:', err);
  }
}

/**
 * Close MongoDB connection gracefully
 */
export async function closeMongo(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    db = null;
    console.log('[MongoDB] Connection closed.');
  }
}
