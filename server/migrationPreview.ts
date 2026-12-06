import type { Db } from 'mongodb';
import { LEGACY_MIGRATION_NAME } from './migrationGuard';
import { MIGRATION_COLLECTIONS, planMigrationPreview } from '../src/services/migrationComparison';

const COLLECTION_MAP: Record<string, string> = {
  tasks: 'tasks', projects: 'projects', habits: 'habits', settings: 'settings',
  chatSessions: 'chat_sessions', chatMessages: 'chat_messages',
};
const MONGO_ONLY = [
  ['focus_sessions', 'MongoDB-only collection; there is no IndexedDB store in the legacy migration snapshot.'],
  ['habit_completions', 'MongoDB-only collection; there is no IndexedDB store in the legacy migration snapshot.'],
  ['weekly_reviews', 'MongoDB-only collection; there is no IndexedDB store in the legacy migration snapshot.'],
  ['personal_profiles', 'MongoDB-only collection; there is no IndexedDB store in the legacy migration snapshot.'],
] as const;
const MAX_PAYLOAD_BYTES = 8 * 1024 * 1024;
const MAX_RECORDS_PER_GROUP = 5000;

export type LegacySnapshot = Record<string, unknown[]>;

export function validateLegacySnapshot(value: unknown): { valid: true; snapshot: LegacySnapshot } | { valid: false; error: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { valid: false, error: 'Expected a snapshot object.' };
  let size: number;
  try { size = Buffer.byteLength(JSON.stringify(value), 'utf8'); } catch { return { valid: false, error: 'Snapshot must contain JSON-safe values.' }; }
  if (size > MAX_PAYLOAD_BYTES) return { valid: false, error: 'Snapshot exceeds the 8 MB preview limit.' };
  const body = value as Record<string, unknown>;
  const snapshot: LegacySnapshot = {};
  for (const { name } of MIGRATION_COLLECTIONS) {
    const records = body[name];
    if (!Array.isArray(records)) return { valid: false, error: `Snapshot collection ${name} must be an array.` };
    if (records.length > MAX_RECORDS_PER_GROUP) return { valid: false, error: `Snapshot collection ${name} exceeds the ${MAX_RECORDS_PER_GROUP} record preview limit.` };
    if (records.some((record) => !record || typeof record !== 'object' || Array.isArray(record))) return { valid: false, error: `Snapshot collection ${name} contains a non-object record.` };
    snapshot[name] = records;
  }
  return { valid: true, snapshot };
}

/** Performs read-only queries only; never mutates migration metadata or user records. */
export async function createMigrationPreview(db: Db, snapshot: LegacySnapshot) {
  const mongoGroups: Record<string, Record<string, unknown>[]> = {};
  await Promise.all(MIGRATION_COLLECTIONS.map(async ({ name }) => {
    mongoGroups[name] = await db.collection(COLLECTION_MAP[name]).find({}).toArray() as Record<string, unknown>[];
  }));
  const [marker, ...extraCounts] = await Promise.all([
    db.collection('migrations').findOne({ name: LEGACY_MIGRATION_NAME }),
    ...MONGO_ONLY.map(([name]) => db.collection(name).countDocuments()),
  ]);
  const history = marker ? { exists: true, ...(typeof marker.status === 'string' ? { status: marker.status } : {}) } : { exists: false };
  const coverage = MONGO_ONLY.map(([name, status], index) => ({ name, status, mongoCount: extraCounts[index] }));
  return planMigrationPreview(snapshot, mongoGroups, { migrationHistory: history, coverage });
}

