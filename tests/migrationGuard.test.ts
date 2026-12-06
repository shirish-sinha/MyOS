import { LEGACY_MIGRATION_NAME, LEGACY_MIGRATION_RESERVATION_ID, reserveFirstTimeLegacyMigration } from '../server/migrationGuard';
import { canStartLegacyImport } from '../src/services/migrationStatus';

let passed = 0;

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAIL: ${message}`);
  passed += 1;
}

function createMockDatabase(options: { migrationStatus?: string; existingTask?: Record<string, unknown> } = {}) {
  const records: Record<string, Record<string, any>[]> = {
    migrations: options.migrationStatus
      ? [{ _id: 'prior-migration-record', name: LEGACY_MIGRATION_NAME, status: options.migrationStatus }]
      : [],
    tasks: options.existingTask ? [{ ...options.existingTask }] : [],
    projects: [],
    habits: [],
    settings: [],
    chat_sessions: [],
    chat_messages: [],
  };

  const database = {
    collection(name: string) {
      const collectionRecords = records[name] || (records[name] = []);
      return {
        async findOne(query: Record<string, unknown>) {
          await Promise.resolve();
          return collectionRecords.find((record) =>
            Object.entries(query).every(([key, value]) => record[key] === value)
          ) || null;
        },
        async insertOne(document: Record<string, any>) {
          if (collectionRecords.some((record) =>
            record._id === document._id || (name === 'migrations' && record.name === document.name)
          )) {
            throw Object.assign(new Error('duplicate key'), { code: 11000 });
          }
          collectionRecords.push({ ...document });
          return { acknowledged: true, insertedId: document._id };
        },
        async updateOne(query: Record<string, unknown>, update: { $set?: Record<string, unknown> }) {
          const record = collectionRecords.find((item) =>
            Object.entries(query).every(([key, value]) => item[key] === value)
          );
          if (!record) return { matchedCount: 0, modifiedCount: 0 };
          Object.assign(record, update.$set || {});
          return { matchedCount: 1, modifiedCount: 1 };
        },
        async countDocuments() {
          return collectionRecords.length;
        },
      };
    },
    records,
  };

  return database;
}

async function run(): Promise<void> {
  const firstTimeDb = createMockDatabase();
  const firstTime = await reserveFirstTimeLegacyMigration(firstTimeDb as any);
  check(firstTime.allowed, 'first-time import is accepted when no marker exists and target collections are empty');
  check(
    firstTime.allowed && firstTime.reservationId === LEGACY_MIGRATION_RESERVATION_ID &&
      firstTimeDb.records.migrations[0]?.status === 'in_progress',
    'accepted import atomically records an in-progress reservation'
  );

  for (const status of ['completed', 'in_progress', 'failed']) {
    const db = createMockDatabase({ migrationStatus: status });
    const result = await reserveFirstTimeLegacyMigration(db as any);
    check(!result.allowed && result.status === status, `${status} migration is rejected`);
    check(db.records.migrations.length === 1 && db.records.tasks.length === 0, `${status} rejection leaves records unchanged`);
  }

  const occupiedDb = createMockDatabase({ existingTask: { _id: 'task-existing', id: 'task-existing', title: 'Keep me' } });
  const occupiedBefore = JSON.stringify(occupiedDb.records.tasks);
  const occupiedResult = await reserveFirstTimeLegacyMigration(occupiedDb as any);
  check(!occupiedResult.allowed && occupiedResult.status === 'blocked', 'existing MongoDB application data blocks first import');
  check(JSON.stringify(occupiedDb.records.tasks) === occupiedBefore, 'blocked first import preserves existing application records');

  const concurrentDb = createMockDatabase();
  const concurrentResults = await Promise.all([
    reserveFirstTimeLegacyMigration(concurrentDb as any),
    reserveFirstTimeLegacyMigration(concurrentDb as any),
  ]);
  check(concurrentResults.filter((result) => result.allowed).length === 1, 'only one concurrent request acquires the import reservation');
  check(concurrentDb.records.migrations.length === 1, 'concurrent requests create exactly one migration marker');

  check(
    !canStartLegacyImport({ migrated: true, needsMigration: true, details: { status: 'completed' } }),
    'completed migration has no frontend repeat-import action'
  );
  check(
    !canStartLegacyImport({ migrated: false, needsMigration: true, details: { status: 'failed' } }),
    'previous failed/in-progress/blocked status has no frontend import action'
  );
  check(
    canStartLegacyImport({ migrated: false, needsMigration: true, details: null }),
    'frontend offers review only for an eligible first-time import'
  );

  console.log(`PASS: ${passed} focused F-02 Phase 1 checks`);
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
