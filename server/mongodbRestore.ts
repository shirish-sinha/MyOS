/**
 * Isolated restore support for the durable BSON backup format.
 *
 * This module deliberately has no Express route and never selects a database.
 * Callers must provide an explicit Db, and this initial utility only accepts
 * the named disposable restore-test database.
 */
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import type { Db, Document } from 'mongodb';
import { createMongoIndexes } from './db';
import {
  BACKUP_FILE_NAME,
  decodeDatabaseBackup,
  verifyBackupDirectory,
  type DurableBackupManifest,
} from './mongodbBackup';

export const RESTORE_TEST_DATABASE_NAME = 'my_life_os_restore_test';
const EXPECTED_BACKUP_SOURCE_DATABASE = 'my_life_os';

export type BsonRestorePhase = 'destination' | 'validation' | 'collections' | 'indexes' | 'documents' | 'verification';

export class BsonRestoreError extends Error {
  readonly phase: BsonRestorePhase;
  readonly partial: boolean;
  readonly cause?: unknown;

  constructor(message: string, phase: BsonRestorePhase, partial: boolean, cause?: unknown) {
    super(message);
    this.name = 'BsonRestoreError';
    this.phase = phase;
    this.partial = partial;
    this.cause = cause;
  }
}

export interface BsonRestoreResult {
  databaseName: typeof RESTORE_TEST_DATABASE_NAME;
  sourceDatabaseName: string;
  formatVersion: number;
  collectionCount: number;
  documentCount: number;
  verified: true;
  collections: DurableBackupManifest['collections'];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function assertSafeCollectionNames(collections: DurableBackupManifest['collections']): void {
  for (const collection of collections) {
    if (!collection.name || collection.name.includes('\0') || collection.name.startsWith('system.')) {
      throw new Error(`Unsupported collection name in backup inventory: ${JSON.stringify(collection.name)}`);
    }
  }
}

function assertInventoryMatches(
  decoded: ReturnType<typeof decodeDatabaseBackup>,
  manifest: DurableBackupManifest,
): void {
  if (decoded.databaseName !== manifest.databaseName || decoded.createdAt !== manifest.createdAt) {
    throw new Error('Backup header metadata does not match its manifest.');
  }
  if (decoded.collections.length !== manifest.collections.length || decoded.collections.some((item, index) =>
    item.name !== manifest.collections[index].name || item.documentCount !== manifest.collections[index].documentCount,
  )) {
    throw new Error('Decoded backup inventory does not match its manifest.');
  }
  if (decoded.documents.length !== manifest.documentCount) {
    throw new Error('Decoded backup document total does not match its manifest.');
  }
}

/**
 * Restore a durable backup into the one explicitly permitted isolated test DB.
 * No delete, drop, replacement, retry, transaction, or implicit DB selection is
 * performed. A write-stage error is reported as partial because MongoDB may
 * already have accepted earlier collection/index/document operations.
 */
export async function restoreBsonBackupToIsolatedDatabase(
  destination: Db,
  backupDirectory: string,
): Promise<BsonRestoreResult> {
  if (destination.databaseName !== RESTORE_TEST_DATABASE_NAME) {
    throw new BsonRestoreError(
      `Restore destination must be exactly "${RESTORE_TEST_DATABASE_NAME}"; received "${destination.databaseName}".`,
      'destination',
      false,
    );
  }

  let manifest: DurableBackupManifest;
  let decoded: ReturnType<typeof decodeDatabaseBackup>;
  try {
    // This validates manifest structure/version, file presence and size,
    // checksum, framing, BSON, inventory, and document counts before writes.
    const verified = await verifyBackupDirectory(backupDirectory);
    manifest = verified.manifest;
    if (manifest.databaseName !== EXPECTED_BACKUP_SOURCE_DATABASE) {
      throw new Error(`Backup source must be "${EXPECTED_BACKUP_SOURCE_DATABASE}".`);
    }
    assertSafeCollectionNames(manifest.collections);

    // Read the exact bytes we will restore and recheck their checksum. This
    // prevents a change between verification and deserialization from being
    // silently accepted; documents remain BSON values throughout.
    const backupBytes = await readFile(path.join(backupDirectory, BACKUP_FILE_NAME));
    const checksum = createHash('sha256').update(backupBytes).digest('hex');
    if (checksum !== manifest.checksum) throw new Error('Backup changed after verification; checksum no longer matches.');
    decoded = decodeDatabaseBackup(backupBytes);
    assertInventoryMatches(decoded, manifest);
  } catch (error) {
    if (error instanceof BsonRestoreError) throw error;
    throw new BsonRestoreError(`Backup validation failed: ${errorMessage(error)}`, 'validation', false, error);
  }

  const documentsByCollection = new Map<string, Document[]>();
  for (const { name } of manifest.collections) documentsByCollection.set(name, []);
  for (const item of decoded.documents) {
    const documents = documentsByCollection.get(item.collection);
    if (!documents) {
      throw new BsonRestoreError(`Decoded document references an unlisted collection "${item.collection}".`, 'validation', false);
    }
    documents.push(item.document as Document);
  }

  let existingCollections: Array<{ name: string }>;
  try {
    existingCollections = await destination.listCollections({}, { nameOnly: true }).toArray();
  } catch (error) {
    throw new BsonRestoreError(`Could not inspect the destination database: ${errorMessage(error)}`, 'destination', false, error);
  }
  if (existingCollections.length > 0) {
    throw new BsonRestoreError(
      `Destination database must be empty; found ${existingCollections.length} existing collection(s). Nothing was deleted.`,
      'destination',
      false,
    );
  }

  let writesStarted = false;
  try {
    for (const { name } of manifest.collections) {
      writesStarted = true;
      await destination.createCollection(name);
    }
  } catch (error) {
    throw new BsonRestoreError(`Collection creation failed: ${errorMessage(error)}`, 'collections', writesStarted, error);
  }

  try {
    await createMongoIndexes(destination, manifest.collections.map(({ name }) => name));
  } catch (error) {
    throw new BsonRestoreError(`Application index creation failed: ${errorMessage(error)}`, 'indexes', writesStarted, error);
  }

  try {
    for (const { name } of manifest.collections) {
      const documents = documentsByCollection.get(name)!;
      if (documents.length === 0) continue;
      writesStarted = true;
      await destination.collection(name).insertMany(documents, { ordered: true });
    }
  } catch (error) {
    throw new BsonRestoreError(
      `Document insertion failed; the isolated destination may be partially restored and was not cleared or retried: ${errorMessage(error)}`,
      'documents',
      writesStarted,
      error,
    );
  }

  try {
    const restoredCollections = await destination.listCollections({}, { nameOnly: true }).toArray();
    const restoredNames = restoredCollections.map(({ name }) => name).sort();
    const expectedNames = manifest.collections.map(({ name }) => name).sort();
    if (restoredNames.length !== expectedNames.length || restoredNames.some((name, index) => name !== expectedNames[index])) {
      throw new Error('Restored collection names do not match the backup manifest.');
    }
    for (const item of manifest.collections) {
      const count = await destination.collection(item.name).countDocuments({});
      if (count !== item.documentCount) {
        throw new Error(`Restored document count for "${item.name}" is ${count}; expected ${item.documentCount}.`);
      }
    }
  } catch (error) {
    throw new BsonRestoreError(
      `Post-restore verification failed; the isolated destination may contain partial or unverified data: ${errorMessage(error)}`,
      'verification',
      writesStarted,
      error,
    );
  }

  return {
    databaseName: RESTORE_TEST_DATABASE_NAME,
    sourceDatabaseName: manifest.databaseName,
    formatVersion: manifest.formatVersion,
    collectionCount: manifest.collectionCount,
    documentCount: manifest.documentCount,
    verified: true,
    collections: manifest.collections,
  };
}
