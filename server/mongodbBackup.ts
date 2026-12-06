/**
 * Durable local MongoDB backup format v1.
 * `database.backup` is a magic prefix followed by big-endian length-prefixed
 * BSON frames: one header, then one frame per document. BSON preserves native
 * MongoDB values (ObjectId, Date, Long, Decimal128, Binary, arrays and objects).
 * `manifest.json` contains the independently verifiable inventory and SHA-256.
 */
import { createHash, randomUUID } from 'node:crypto';
import { mkdir, open, readFile, realpath, rename, stat, lstat } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BSON, type Db } from 'mongodb';

export const BACKUP_FORMAT_VERSION = 1;
export const BACKUP_FILE_NAME = 'database.backup';
export const BACKUP_MANIFEST_NAME = 'manifest.json';
const MAGIC = Buffer.from('MYLIFEBSON1\n', 'ascii');

export interface BackupCollectionManifest {
  name: string;
  documentCount: number;
}

export interface DurableBackupManifest {
  formatVersion: number;
  databaseName: string;
  createdAt: string;
  backupFile: string;
  backupSizeBytes: number;
  checksumAlgorithm: 'sha256';
  checksum: string;
  collectionCount: number;
  documentCount: number;
  collections: BackupCollectionManifest[];
}

export interface DurableBackupResult {
  backupId: string;
  createdAt: string;
  fileSizeBytes: number;
  collectionCount: number;
  documentCount: number;
  verified: true;
  formatVersion: number;
}

export interface DecodedDatabaseBackup {
  formatVersion: number;
  databaseName: string;
  createdAt: string;
  collections: BackupCollectionManifest[];
  documents: Array<{ collection: string; document: Record<string, unknown> }>;
}

export interface BackupSummary {
  manifest: DurableBackupManifest;
  verified: true;
}

export interface BackupOptions {
  backupRoot?: string;
  now?: () => Date;
  uuid?: () => string;
  projectRoot?: string;
}

function defaultBackupRoot(): string {
  return path.join(process.env.LOCALAPPDATA || homedir(), 'MyLifeOS', 'Backups');
}

function isWithinDirectory(parent: string, candidate: string): boolean {
  let relative = path.relative(parent, candidate);
  if (process.platform === 'win32') relative = relative.toLowerCase();
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

async function canonicalizePathIncludingMissing(target: string): Promise<string> {
  const missingParts: string[] = [];
  let existing = path.resolve(target);
  while (true) {
    try {
      await lstat(existing);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const parent = path.dirname(existing);
      if (parent === existing) throw error;
      missingParts.unshift(path.basename(existing));
      existing = parent;
    }
  }
  return path.resolve(await realpath(existing), ...missingParts);
}

async function assertBackupRootIsExternal(backupRoot: string, projectRoot: string): Promise<void> {
  const [canonicalBackupRoot, canonicalProjectRoot] = await Promise.all([
    canonicalizePathIncludingMissing(backupRoot),
    realpath(projectRoot),
  ]);
  if (isWithinDirectory(canonicalProjectRoot, canonicalBackupRoot)) {
    throw new Error('Backup directory must be outside the project directory.');
  }
}

function encodeFrame(record: Record<string, unknown>): Buffer {
  const payload = Buffer.from(BSON.serialize(record));
  if (payload.length > 0xffffffff) throw new Error('A backup BSON frame exceeds the supported size.');
  const length = Buffer.allocUnsafe(4);
  length.writeUInt32BE(payload.length, 0);
  return Buffer.concat([length, payload]);
}

export function encodeDatabaseBackup(input: {
  databaseName: string;
  createdAt: string;
  collections: Array<{ name: string; documents: Record<string, unknown>[] }>;
}): Buffer {
  const inventory = input.collections.map(({ name, documents }) => ({ name, documentCount: documents.length }));
  const header = encodeFrame({
    recordType: 'header',
    formatVersion: BACKUP_FORMAT_VERSION,
    databaseName: input.databaseName,
    createdAt: input.createdAt,
    collections: inventory,
  });
  const frames: Buffer[] = [MAGIC, header];
  for (const collection of input.collections) {
    for (const document of collection.documents) {
      frames.push(encodeFrame({ recordType: 'document', collection: collection.name, document }));
    }
  }
  return Buffer.concat(frames);
}

export function decodeDatabaseBackup(buffer: Buffer): DecodedDatabaseBackup {
  if (buffer.length <= MAGIC.length || !buffer.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('Backup file header is invalid or truncated.');
  }
  let offset = MAGIC.length;
  let header: Record<string, unknown> | null = null;
  let inventory: BackupCollectionManifest[] = [];
  const documents: Array<{ collection: string; document: Record<string, unknown> }> = [];
  const counts = new Map<string, number>();
  const numericValue = (value: unknown): number | undefined => {
    if (typeof value === 'number') return value;
    if (value instanceof BSON.Int32 || value instanceof BSON.Double) return value.value;
    return undefined;
  };
  while (offset < buffer.length) {
    if (offset + 4 > buffer.length) throw new Error('Backup frame length is truncated.');
    const frameLength = buffer.readUInt32BE(offset);
    offset += 4;
    if (frameLength === 0 || offset + frameLength > buffer.length) throw new Error('Backup frame is truncated or invalid.');
    const frame = BSON.deserialize(buffer.subarray(offset, offset + frameLength), { promoteLongs: false, promoteValues: false }) as Record<string, unknown>;
    offset += frameLength;
    if (!header) {
      if (frame.recordType !== 'header' || numericValue(frame.formatVersion) !== BACKUP_FORMAT_VERSION) {
        throw new Error('Backup format version is unsupported.');
      }
      if (typeof frame.databaseName !== 'string' || typeof frame.createdAt !== 'string' || !Array.isArray(frame.collections)) {
        throw new Error('Backup header metadata is invalid.');
      }
      header = frame;
      for (const item of frame.collections as unknown[]) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) throw new Error('Backup collection inventory is invalid.');
        const collection = item as Record<string, unknown>;
        const documentCount = numericValue(collection.documentCount);
        if (typeof collection.name !== 'string' || documentCount === undefined || !Number.isSafeInteger(documentCount) || documentCount < 0 || counts.has(collection.name)) {
          throw new Error('Backup collection inventory is invalid.');
        }
        counts.set(collection.name, 0);
        inventory.push({ name: collection.name, documentCount });
      }
      continue;
    }
    if (frame.recordType !== 'document' || typeof frame.collection !== 'string' || !frame.document || typeof frame.document !== 'object' || Array.isArray(frame.document)) {
      throw new Error('Backup contains an invalid document frame.');
    }
    const collectionName = frame.collection;
    if (!counts.has(collectionName)) throw new Error(`Backup contains an unlisted collection: ${collectionName}`);
    counts.set(collectionName, counts.get(collectionName)! + 1);
    documents.push({ collection: collectionName, document: frame.document as Record<string, unknown> });
  }
  if (!header) throw new Error('Backup header is missing.');
  for (const item of inventory) {
    if (counts.get(item.name) !== item.documentCount) throw new Error(`Backup count mismatch for collection ${item.name}.`);
  }
  return {
    formatVersion: numericValue(header.formatVersion)!,
    databaseName: header.databaseName as string,
    createdAt: header.createdAt as string,
    collections: inventory,
    documents,
  };
}

function totalDocuments(collections: BackupCollectionManifest[]): number {
  return collections.reduce((total, collection) => total + collection.documentCount, 0);
}

function validateManifest(value: unknown): DurableBackupManifest {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Backup manifest is missing or invalid.');
  const manifest = value as Partial<DurableBackupManifest>;
  if (manifest.formatVersion !== BACKUP_FORMAT_VERSION) throw new Error('Backup format version is unsupported.');
  if (typeof manifest.databaseName !== 'string' || typeof manifest.createdAt !== 'string' || manifest.backupFile !== BACKUP_FILE_NAME || manifest.checksumAlgorithm !== 'sha256' || typeof manifest.checksum !== 'string') {
    throw new Error('Backup manifest metadata is invalid.');
  }
  if (!Array.isArray(manifest.collections) || !Number.isSafeInteger(manifest.collectionCount) || !Number.isSafeInteger(manifest.documentCount) || !Number.isSafeInteger(manifest.backupSizeBytes)) {
    throw new Error('Backup manifest inventory is invalid.');
  }
  const names = new Set<string>();
  for (const item of manifest.collections) {
    if (!item || typeof item.name !== 'string' || !Number.isSafeInteger(item.documentCount) || item.documentCount < 0 || names.has(item.name)) {
      throw new Error('Backup manifest inventory is invalid.');
    }
    names.add(item.name);
  }
  if (manifest.collectionCount !== manifest.collections.length || manifest.documentCount !== totalDocuments(manifest.collections)) {
    throw new Error('Backup manifest totals do not match its inventory.');
  }
  return manifest as DurableBackupManifest;
}

export async function verifyBackupDirectory(directory: string): Promise<BackupSummary> {
  const manifestPath = path.join(directory, BACKUP_MANIFEST_NAME);
  const backupPath = path.join(directory, BACKUP_FILE_NAME);
  const [manifestBytes, backupBytes, backupStat] = await Promise.all([
    readFile(manifestPath),
    readFile(backupPath),
    stat(backupPath),
  ]);
  if (backupStat.size === 0) throw new Error('Backup file is empty.');
  let parsedManifest: unknown;
  try { parsedManifest = JSON.parse(manifestBytes.toString('utf8')); } catch { throw new Error('Backup manifest is not valid JSON.'); }
  const manifest = validateManifest(parsedManifest);
  if (backupStat.size !== manifest.backupSizeBytes) throw new Error('Backup file size does not match its manifest.');
  const checksum = createHash('sha256').update(backupBytes).digest('hex');
  if (checksum !== manifest.checksum) throw new Error('Backup checksum verification failed.');
  const decoded = decodeDatabaseBackup(backupBytes);
  const sameInventory = decoded.collections.length === manifest.collections.length && decoded.collections.every((item, index) =>
    item.name === manifest.collections[index].name && item.documentCount === manifest.collections[index].documentCount,
  );
  if (!sameInventory || decoded.databaseName !== manifest.databaseName || decoded.createdAt !== manifest.createdAt) {
    throw new Error('Backup contents do not match the manifest inventory.');
  }
  if (decoded.documents.length !== manifest.documentCount) throw new Error('Backup document total does not match the manifest.');
  return { manifest, verified: true };
}

async function writeFileExclusiveAndFlush(filePath: string, data: Buffer): Promise<void> {
  const handle = await open(filePath, 'wx');
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
}

export async function createDurableBackup(db: Db, options: BackupOptions = {}): Promise<DurableBackupResult> {
  const projectRoot = options.projectRoot ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const backupRoot = path.resolve(options.backupRoot ?? process.env.MY_LIFE_OS_BACKUP_DIR ?? defaultBackupRoot());
  await assertBackupRootIsExternal(backupRoot, projectRoot);
  await mkdir(backupRoot, { recursive: true });

  const createdAt = (options.now ?? (() => new Date()))().toISOString();
  const stamp = createdAt.replace(/[:.]/g, '-');
  const uuid = options.uuid ?? randomUUID;
  const backupId = `${stamp}-${uuid()}`;
  const incompleteDirectory = path.join(backupRoot, `${backupId}.incomplete`);
  const finalDirectory = path.join(backupRoot, backupId);
  await mkdir(incompleteDirectory);

  // Discover all database collections dynamically; preserve empty collections.
  const listed = await db.listCollections({}).toArray();
  if (listed.some((item) => item.type && item.type !== 'collection')) {
    throw new Error('A non-collection namespace was found and cannot be represented as a collection backup.');
  }
  const collectionNames = listed.map((item) => item.name).filter((name): name is string => typeof name === 'string').sort();
  if (collectionNames.length !== listed.length || new Set(collectionNames).size !== collectionNames.length) {
    throw new Error('MongoDB returned an invalid collection inventory.');
  }
  const collections: Array<{ name: string; documents: Record<string, unknown>[] }> = [];
  for (const name of collectionNames) {
    // Preserve BSON numeric wrappers rather than coercing them to JavaScript numbers.
    const documents = await db.collection(name).find({}, { promoteLongs: false, promoteValues: false }).toArray() as Record<string, unknown>[];
    collections.push({ name, documents });
  }

  const backupBytes = encodeDatabaseBackup({ databaseName: db.databaseName, createdAt, collections });
  const backupPath = path.join(incompleteDirectory, BACKUP_FILE_NAME);
  await writeFileExclusiveAndFlush(backupPath, backupBytes);

  // Read the completed file back before creating the manifest and finalizing.
  const savedBytes = await readFile(backupPath);
  const decoded = decodeDatabaseBackup(savedBytes);
  const sourceInventory = collections.map(({ name, documents }) => ({ name, documentCount: documents.length }));
  if (decoded.databaseName !== db.databaseName || decoded.createdAt !== createdAt || decoded.documents.length !== totalDocuments(sourceInventory) ||
      decoded.collections.length !== sourceInventory.length || decoded.collections.some((item, index) => item.name !== sourceInventory[index].name || item.documentCount !== sourceInventory[index].documentCount)) {
    throw new Error('Saved backup does not match the captured source snapshot.');
  }
  const manifest: DurableBackupManifest = {
    formatVersion: BACKUP_FORMAT_VERSION,
    databaseName: db.databaseName,
    createdAt,
    backupFile: BACKUP_FILE_NAME,
    backupSizeBytes: savedBytes.length,
    checksumAlgorithm: 'sha256',
    checksum: createHash('sha256').update(savedBytes).digest('hex'),
    collectionCount: sourceInventory.length,
    documentCount: totalDocuments(sourceInventory),
    collections: sourceInventory,
  };
  await writeFileExclusiveAndFlush(path.join(incompleteDirectory, BACKUP_MANIFEST_NAME), Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'));

  const verification = await verifyBackupDirectory(incompleteDirectory);
  try {
    await lstat(finalDirectory);
    throw new Error('A backup with this unique name already exists; it was not overwritten.');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  await rename(incompleteDirectory, finalDirectory);

  return {
    backupId,
    createdAt,
    fileSizeBytes: verification.manifest.backupSizeBytes,
    collectionCount: verification.manifest.collectionCount,
    documentCount: verification.manifest.documentCount,
    verified: true,
    formatVersion: verification.manifest.formatVersion,
  };
}

