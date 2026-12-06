import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BSON, type Document } from 'mongodb';
import { createDurableBackup, BACKUP_FILE_NAME, BACKUP_MANIFEST_NAME } from '../server/mongodbBackup';
import {
  BsonRestoreError,
  RESTORE_TEST_DATABASE_NAME,
  restoreBsonBackupToIsolatedDatabase,
} from '../server/mongodbRestore';

let checks = 0;
function check(condition: unknown, message: string): void {
  assert.ok(condition, message);
  checks++;
}

async function rejects(action: () => Promise<unknown>, messageIncludes?: string): Promise<BsonRestoreError> {
  let caught: unknown;
  try { await action(); } catch (error) { caught = error; }
  check(caught instanceof BsonRestoreError, 'restore fails with a structured BsonRestoreError');
  if (!(caught instanceof BsonRestoreError)) throw caught;
  if (messageIncludes) check(caught.message.includes(messageIncludes), `failure explains ${messageIncludes}`);
  return caught;
}

type FixtureData = Record<string, Document[]>;

async function createBackup(root: string, data: FixtureData, id: string): Promise<string> {
  const source = {
    databaseName: 'my_life_os',
    listCollections() {
      return { toArray: async () => Object.keys(data).map((name) => ({ name, type: 'collection' })) };
    },
    collection(name: string) {
      return { find: () => ({ toArray: async () => data[name] ?? [] }) };
    },
  };
  const backupRoot = path.join(root, 'backups');
  const result = await createDurableBackup(source as never, {
    backupRoot,
    now: () => new Date('2026-11-21T07:22:11.289Z'),
    uuid: () => id,
  });
  return path.join(backupRoot, result.backupId);
}

interface MockOptions {
  databaseName?: string;
  existing?: Record<string, Document[]>;
  failIndexCollection?: string;
  failInsertCollection?: string;
}

function mockDestination(options: MockOptions = {}) {
  const collections = new Map<string, Document[]>(Object.entries(options.existing ?? {}).map(([name, docs]) => [name, [...docs]]));
  const writes: string[] = [];
  const indexes: string[] = [];
  const db = {
    databaseName: options.databaseName ?? RESTORE_TEST_DATABASE_NAME,
    listCollections() {
      return { toArray: async () => [...collections.keys()].map((name) => ({ name, type: 'collection' })) };
    },
    async createCollection(name: string) {
      writes.push(`createCollection:${name}`);
      if (collections.has(name)) throw new Error(`Collection ${name} already exists`);
      collections.set(name, []);
      return {};
    },
    collection(name: string) {
      return {
        async createIndex(keys: Record<string, unknown>, opts?: { unique?: boolean }) {
          writes.push(`createIndex:${name}`);
          indexes.push(`${name}:${JSON.stringify(keys)}:${Boolean(opts?.unique)}`);
          if (options.failIndexCollection === name) throw new Error(`simulated index failure in ${name}`);
          return 'mock_index';
        },
        async insertMany(docs: Document[], opts?: { ordered?: boolean }) {
          writes.push(`insertMany:${name}:${Boolean(opts?.ordered)}`);
          if (options.failInsertCollection === name) throw new Error(`simulated document write failure in ${name}`);
          const target = collections.get(name);
          if (!target) throw new Error(`Collection ${name} was not created`);
          for (const doc of docs) {
            const duplicate = target.some((existing) => {
              if (existing._id instanceof BSON.ObjectId && doc._id instanceof BSON.ObjectId) return existing._id.equals(doc._id);
              return existing._id === doc._id;
            });
            if (duplicate) {
              const duplicateError = new Error('E11000 duplicate key error on _id') as Error & { code: number };
              duplicateError.code = 11000;
              throw duplicateError;
            }
            target.push(doc);
          }
          return { acknowledged: true, insertedCount: docs.length, insertedIds: {} };
        },
        async countDocuments() {
          return collections.get(name)?.length ?? 0;
        },
      };
    },
  };
  return { db, collections, writes, indexes };
}

async function assertNoWritesOnFailure(backupDirectory: string, destination: ReturnType<typeof mockDestination>, includes?: string) {
  await rejects(() => restoreBsonBackupToIsolatedDatabase(destination.db as never, backupDirectory), includes);
  check(destination.writes.length === 0, 'invalid backup or unsafe destination causes zero database writes');
}

async function main(): Promise<void> {
  const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'my-life-os-restore-fixture-'));
  try {
    const objectId = new BSON.ObjectId('64b000000000000000000001');
    const nestedObjectId = new BSON.ObjectId('64b000000000000000000002');
    const createdAt = new Date('2025-02-03T04:05:06.007Z');
    const longValue = BSON.Long.fromString('9007199254740993');
    const decimalValue = BSON.Decimal128.fromString('1234.5678');
    const validBackup = await createBackup(fixtureRoot, {
      tasks: [{
        _id: objectId,
        id: 'fixture-task',
        createdAt,
        nested: { when: createdAt, child: { id: nestedObjectId }, values: [1, 'two', { ok: true }] },
        longValue,
        decimalValue,
      }],
      empty_fixture_collection: [],
    }, 'valid');

    // Successful restore, including empty collections and exact BSON preservation.
    const destination = mockDestination();
    const result = await restoreBsonBackupToIsolatedDatabase(destination.db as never, validBackup);
    check(result.verified && result.databaseName === RESTORE_TEST_DATABASE_NAME, 'successful restore reports the exact isolated destination');
    check(result.collectionCount === 2 && result.documentCount === 1, 'restore result reports manifest totals');
    check(destination.collections.has('empty_fixture_collection') && destination.collections.get('empty_fixture_collection')!.length === 0, 'empty manifest collection is created and remains empty');
    check(destination.collections.has('tasks') && destination.collections.get('tasks')!.length === 1, 'document collection is restored');
    const restored = destination.collections.get('tasks')![0];
    check((restored._id as BSON.ObjectId).equals(objectId), 'BSON ObjectId _id is preserved');
    check((restored.createdAt as Date) instanceof Date && (restored.createdAt as Date).getTime() === createdAt.getTime(), 'BSON date is preserved');
    const nested = restored.nested as { when: Date; child: { id: BSON.ObjectId }; values: unknown[] };
    check(nested.when instanceof Date && nested.child.id.equals(nestedObjectId) && (nested.values[2] as { ok: boolean }).ok, 'nested dates, ObjectIds, arrays, and objects are preserved');
    check(BSON.Long.isLong(restored.longValue) && (restored.longValue as BSON.Long).equals(longValue), 'BSON Long is preserved');
    check((restored.decimalValue as BSON.Decimal128).toString() === decimalValue.toString(), 'BSON Decimal128 is preserved');
    check(destination.writes.some((operation) => operation.startsWith('createIndex:tasks')), 'application indexes are created');
    check(result.collections.every((item) => destination.collections.get(item.name)?.length === item.documentCount), 'post-restore counts match every manifest collection');

    // Wrong database name is rejected before any database write or file read.
    const wrongDatabase = mockDestination({ databaseName: 'my_life_os' });
    const wrongError = await rejects(() => restoreBsonBackupToIsolatedDatabase(wrongDatabase.db as never, validBackup), 'must be exactly');
    check(wrongError.phase === 'destination' && wrongDatabase.writes.length === 0, 'production database name is rejected with zero writes');
    const otherDatabase = mockDestination({ databaseName: 'some_other_database' });
    await assertNoWritesOnFailure(validBackup, otherDatabase, 'must be exactly');

    // Non-empty or pre-created destinations are never cleared.
    const nonEmpty = mockDestination({ existing: { tasks: [{ _id: 'existing' }] } });
    const nonEmptyError = await rejects(() => restoreBsonBackupToIsolatedDatabase(nonEmpty.db as never, validBackup), 'must be empty');
    check(nonEmptyError.phase === 'destination' && nonEmpty.writes.length === 0 && nonEmpty.collections.get('tasks')!.length === 1, 'non-empty destination is left untouched');
    const existingEmpty = mockDestination({ existing: { unexpected_empty_collection: [] } });
    await assertNoWritesOnFailure(validBackup, existingEmpty, 'must be empty');

    // Checksum mismatch.
    const checksumBackup = await createBackup(fixtureRoot, { tasks: [{ _id: 'checksum' }] }, 'checksum');
    const checksumBytes = await readFile(path.join(checksumBackup, BACKUP_FILE_NAME));
    checksumBytes[checksumBytes.length - 1] ^= 1;
    await writeFile(path.join(checksumBackup, BACKUP_FILE_NAME), checksumBytes);
    await assertNoWritesOnFailure(checksumBackup, mockDestination(), 'checksum');

    // Invalid and unsupported manifest.
    const invalidManifest = await createBackup(fixtureRoot, { tasks: [{ _id: 'manifest' }] }, 'bad-manifest');
    await writeFile(path.join(invalidManifest, BACKUP_MANIFEST_NAME), '{not-json');
    await assertNoWritesOnFailure(invalidManifest, mockDestination(), 'manifest');
    const unsupportedManifest = await createBackup(fixtureRoot, { tasks: [{ _id: 'unsupported' }] }, 'unsupported');
    const unsupported = JSON.parse(await readFile(path.join(unsupportedManifest, BACKUP_MANIFEST_NAME), 'utf8'));
    unsupported.formatVersion = 999;
    await writeFile(path.join(unsupportedManifest, BACKUP_MANIFEST_NAME), JSON.stringify(unsupported));
    await assertNoWritesOnFailure(unsupportedManifest, mockDestination(), 'unsupported');

    // Corrupt the BSON header but update the checksum, proving BSON parsing is validated before writes.
    const corruptBson = await createBackup(fixtureRoot, { tasks: [{ _id: 'corrupt' }] }, 'corrupt-bson');
    const corruptBytes = await readFile(path.join(corruptBson, BACKUP_FILE_NAME));
    corruptBytes.writeUInt32BE(0, Buffer.byteLength('MYLIFEBSON1\n'));
    await writeFile(path.join(corruptBson, BACKUP_FILE_NAME), corruptBytes);
    const corruptManifest = JSON.parse(await readFile(path.join(corruptBson, BACKUP_MANIFEST_NAME), 'utf8'));
    corruptManifest.checksum = createHash('sha256').update(corruptBytes).digest('hex');
    await writeFile(path.join(corruptBson, BACKUP_MANIFEST_NAME), JSON.stringify(corruptManifest));
    await assertNoWritesOnFailure(corruptBson, mockDestination(), 'frame');

    // Missing data file.
    const missingFile = await createBackup(fixtureRoot, { tasks: [{ _id: 'missing' }] }, 'missing-file');
    await unlink(path.join(missingFile, BACKUP_FILE_NAME));
    await assertNoWritesOnFailure(missingFile, mockDestination(), 'ENOENT');

    // Manifest totals can be internally valid but still disagree with decoded BSON inventory.
    const countMismatch = await createBackup(fixtureRoot, { tasks: [{ _id: 'count' }] }, 'count-mismatch');
    const mismatch = JSON.parse(await readFile(path.join(countMismatch, BACKUP_MANIFEST_NAME), 'utf8'));
    mismatch.collections[0].documentCount = 0;
    mismatch.documentCount = 0;
    await writeFile(path.join(countMismatch, BACKUP_MANIFEST_NAME), JSON.stringify(mismatch));
    await assertNoWritesOnFailure(countMismatch, mockDestination(), 'inventory');

    // Unique _id violation reports a partial write without deleting or retrying.
    const duplicateBackup = await createBackup(fixtureRoot, { tasks: [{ _id: 'dup' }, { _id: 'dup' }] }, 'duplicate-id');
    const duplicateDestination = mockDestination();
    const duplicateError = await rejects(() => restoreBsonBackupToIsolatedDatabase(duplicateDestination.db as never, duplicateBackup), 'duplicate key');
    check(duplicateError.phase === 'documents' && duplicateError.partial, 'duplicate-key failure is identified as a possible partial restore');
    check(duplicateDestination.collections.get('tasks')!.length === 1, 'ordered duplicate-key fixture shows earlier insert can remain');
    check(!duplicateDestination.writes.some((operation) => operation.startsWith('drop') || operation.startsWith('delete')), 'duplicate failure triggers no cleanup or destructive retry');

    // Index failures are propagated and do not silently continue to document insertion.
    const indexBackup = await createBackup(fixtureRoot, { tasks: [{ _id: 'index-failure' }] }, 'index-failure');
    const indexDestination = mockDestination({ failIndexCollection: 'tasks' });
    const indexError = await rejects(() => restoreBsonBackupToIsolatedDatabase(indexDestination.db as never, indexBackup), 'index creation failed');
    check(indexError.phase === 'indexes' && indexError.partial, 'index error clearly marks the destination as partially initialized');
    check(!indexDestination.writes.some((operation) => operation.startsWith('insertMany')), 'index failure stops before document insertion');

    // A later collection write failure reports earlier writes and never cleans them up.
    const partialBackup = await createBackup(fixtureRoot, { first: [{ _id: 'first' }], second: [{ _id: 'second' }] }, 'partial');
    const partialDestination = mockDestination({ failInsertCollection: 'second' });
    const partialError = await rejects(() => restoreBsonBackupToIsolatedDatabase(partialDestination.db as never, partialBackup), 'partially restored');
    check(partialError.phase === 'documents' && partialError.partial, 'later write failure is explicitly reported as partial');
    check(partialDestination.collections.get('first')!.length === 1, 'successful earlier collection write remains visible for investigation');
    check(!partialDestination.writes.some((operation) => operation.startsWith('drop') || operation.startsWith('delete')), 'partial failure does not drop, delete, or retry');

    console.log(`mongodbRestore: ${checks} isolated checks passed`);
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
}

void main();
