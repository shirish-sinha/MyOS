import type { Db } from 'mongodb';

export const LEGACY_MIGRATION_NAME = 'indexeddb_migration';
export const LEGACY_MIGRATION_RESERVATION_ID = 'migration:indexeddb_migration';

const LEGACY_MIGRATION_TARGETS = [
  'tasks',
  'projects',
  'habits',
  'settings',
  'chat_sessions',
  'chat_messages',
] as const;

export type MigrationGuardResult =
  | { allowed: true; reservationId: string }
  | { allowed: false; status: string; message: string };

function blocked(status: unknown, message: string): MigrationGuardResult {
  return {
    allowed: false,
    status: typeof status === 'string' && status ? status : 'unknown',
    message,
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 11000;
}

/**
 * Atomically reserves the one-time legacy import and verifies that its MongoDB
 * destinations are empty. The fixed _id prevents simultaneous requests from
 * both acquiring the reservation, even if a secondary unique index is absent.
 */
export async function reserveFirstTimeLegacyMigration(db: Db): Promise<MigrationGuardResult> {
  const migrations = db.collection<any>('migrations');
  const previous = await migrations.findOne({ name: LEGACY_MIGRATION_NAME });
  if (previous) {
    return blocked(
      previous.status,
      'A previous legacy import attempt exists. Further attempts are blocked and require review.'
    );
  }

  try {
    await migrations.insertOne({
      _id: LEGACY_MIGRATION_RESERVATION_ID,
      name: LEGACY_MIGRATION_NAME,
      status: 'in_progress',
      startedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;
    const concurrentOrPrior = await migrations.findOne({ name: LEGACY_MIGRATION_NAME });
    return blocked(
      concurrentOrPrior?.status || 'in_progress',
      'Another legacy import attempt has already reserved this operation. Further attempts require review.'
    );
  }

  let destinationCounts: number[];
  try {
    destinationCounts = await Promise.all(
      LEGACY_MIGRATION_TARGETS.map((name) => db.collection<any>(name).countDocuments({}))
    );
  } catch {
    await migrations.updateOne(
      { _id: LEGACY_MIGRATION_RESERVATION_ID },
      {
        $set: {
          status: 'failed',
          failedAt: new Date().toISOString(),
          failureReason: 'Could not verify that the MongoDB destination collections are empty.',
        },
      }
    );
    return blocked(
      'failed',
      'The destination could not be verified. The import is blocked and requires review.'
    );
  }

  if (destinationCounts.some((count) => count > 0)) {
    await migrations.updateOne(
      { _id: LEGACY_MIGRATION_RESERVATION_ID },
      {
        $set: {
          status: 'blocked',
          blockedAt: new Date().toISOString(),
          failureReason: 'One or more MongoDB destination collections already contain records.',
          destinationCounts: Object.fromEntries(
            LEGACY_MIGRATION_TARGETS.map((name, index) => [name, destinationCounts[index]])
          ),
        },
      }
    );
    return blocked(
      'blocked',
      'MongoDB already contains application data. The legacy import is blocked and requires review.'
    );
  }

  return { allowed: true, reservationId: LEGACY_MIGRATION_RESERVATION_ID };
}
