import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { BSON } from 'mongodb';
import { BACKUP_FILE_NAME, BACKUP_MANIFEST_NAME, createDurableBackup, decodeDatabaseBackup, verifyBackupDirectory } from '../server/mongodbBackup';

const now = () => new Date('2026-11-20T10:11:12.123Z');
let checks = 0;
function check(condition: unknown, message: string): void {
  assert.ok(condition, message);
  checks++;
}

function mockDb(data: Record<string, Record<string, unknown>[]>) {
  const operations: string[] = [];
  return {
    operations,
    databaseName: 'isolated_backup_fixture',
    listCollections() {
      operations.push('listCollections');
      return { toArray: async () => Object.keys(data).map((name) => ({ name, type: 'collection' })) };
    },
    collection(name: string) {
      return {
        find(_filter: unknown, options: Record<string, unknown>) {
          operations.push(`find:${name}`);
          check(options.promoteLongs === false && options.promoteValues === false, 'Mongo reads preserve BSON numeric wrapper types');
          return { toArray: async () => data[name] ?? [] };
        },
      };
    },
  };
}

async function rejects(action: () => Promise<unknown>, includes?: string): Promise<void> {
  let error: unknown;
  try { await action(); } catch (caught) { error = caught; }
  check(error instanceof Error, 'operation rejects on invalid backup data');
  if (includes) check((error as Error).message.includes(includes), `error identifies ${includes}`);
}

async function main() {
  const fixtureRoot = await mkdtemp(path.join(tmpdir(), 'my-life-os-backup-fixture-'));
  try {
    const root = path.join(fixtureRoot, 'backups');
    const objectId = new BSON.ObjectId('64b000000000000000000001');
    const long = BSON.Long.fromString('9007199254740993');
    const decimal = BSON.Decimal128.fromString('1234.5678');
    const int32 = new BSON.Int32(17);
    const double = new BSON.Double(17);
    const date = new Date('2025-02-03T04:05:06.007Z');
    const source = mockDb({
      tasks: [{ _id: objectId, createdAt: date, count: long, price: decimal, int32, double, tags: ['one', 'two'], nested: { ok: true, items: [null, 3] } }],
      empty_fixture_collection: [],
    });

    const result = await createDurableBackup(source as never, { backupRoot: root, now, uuid: () => 'first' });
    check(result.verified && result.formatVersion === 1, 'creation reports success only after verification');
    check(result.collectionCount === 2 && result.documentCount === 1, 'dynamic inventory includes nonstandard and empty collections');
    check(source.operations[0] === 'listCollections' && source.operations.includes('find:tasks') && source.operations.includes('find:empty_fixture_collection'), 'all discovered collections are read');
    check(source.operations.every((operation) => operation === 'listCollections' || operation.startsWith('find:') || operation === 'assert:Mongo reads preserve BSON Long values'), 'database interaction uses read operations only');

    const directory = path.join(root, result.backupId);
    const verified = await verifyBackupDirectory(directory);
    check(verified.verified && /^[0-9a-f]{64}$/.test(verified.manifest.checksum), 'verification independently checks saved files and SHA-256');
    check(verified.manifest.collections.some((collection) => collection.name === 'empty_fixture_collection' && collection.documentCount === 0), 'empty collection appears in manifest');
    const encoded = await readFile(path.join(directory, BACKUP_FILE_NAME));
    const decoded = decodeDatabaseBackup(encoded);
    const backedUp = decoded.documents.find((item) => item.collection === 'tasks')!.document as Record<string, unknown>;
    check((backedUp._id as BSON.ObjectId).equals(objectId), 'ObjectId BSON type is preserved');
    check((backedUp.createdAt as Date).getTime() === date.getTime(), 'Date BSON type is preserved');
    check(BSON.Long.isLong(backedUp.count) && (backedUp.count as InstanceType<typeof BSON.Long>).equals(long), '64-bit Long BSON value is preserved without number coercion');
    check((backedUp.price as BSON.Decimal128).toString() === decimal.toString(), 'Decimal128 BSON type is preserved');
    check((backedUp.int32 as BSON.Int32).value === int32.value && backedUp.int32 instanceof BSON.Int32, 'BSON Int32 remains Int32');
    check((backedUp.double as BSON.Double).value === double.value && backedUp.double instanceof BSON.Double, 'BSON Double remains Double');
    check(JSON.stringify(backedUp.tags) === JSON.stringify(['one', 'two']) && (backedUp.nested as Record<string, unknown>).ok === true, 'arrays and nested fields are preserved');

    const second = await createDurableBackup(mockDb({ empty_fixture_collection: [] }) as never, { backupRoot: root, now });
    check(second.backupId !== result.backupId && (await readdir(root)).filter((name) => !name.endsWith('.incomplete')).length === 2, 'backup names are unique and previous backups remain present');

    const modified = Buffer.from(encoded);
    modified[modified.length - 1] ^= 1;
    await writeFile(path.join(directory, BACKUP_FILE_NAME), modified);
    await rejects(() => verifyBackupDirectory(directory), 'checksum');
    await writeFile(path.join(directory, BACKUP_FILE_NAME), encoded);
    await unlink(path.join(directory, BACKUP_MANIFEST_NAME));
    await rejects(() => verifyBackupDirectory(directory));

    const truncated = await createDurableBackup(mockDb({ tasks: [{ id: 'isolated' }] }) as never, { backupRoot: root, now });
    const truncatedPath = path.join(root, truncated.backupId, BACKUP_FILE_NAME);
    const fullBytes = await readFile(truncatedPath);
    await writeFile(truncatedPath, fullBytes.subarray(0, fullBytes.length - 1));
    await rejects(() => verifyBackupDirectory(path.join(root, truncated.backupId)));

    const unsupported = await createDurableBackup(mockDb({}) as never, { backupRoot: root, now });
    const unsupportedManifestPath = path.join(root, unsupported.backupId, BACKUP_MANIFEST_NAME);
    const manifest = JSON.parse(await readFile(unsupportedManifestPath, 'utf8'));
    manifest.formatVersion = 999;
    await writeFile(unsupportedManifestPath, JSON.stringify(manifest));
    await rejects(() => verifyBackupDirectory(path.join(root, unsupported.backupId)), 'unsupported');

    const failedRoot = path.join(fixtureRoot, 'failed-backups');
    const failedId = `${now().toISOString().replace(/[:.]/g, '-')}-write-failure`;
    const failedSource = mockDb({ tasks: [{ id: 'fixture' }] });
    failedSource.listCollections = () => ({ toArray: async () => {
      await mkdir(path.join(failedRoot, `${failedId}.incomplete`, BACKUP_FILE_NAME));
      return [{ name: 'tasks', type: 'collection' }];
    } });
    await rejects(() => createDurableBackup(failedSource as never, { backupRoot: failedRoot, now, uuid: () => 'write-failure' }));
    check((await readdir(failedRoot)).includes(`${failedId}.incomplete`), 'failed write leaves an identifiable incomplete artifact');

    const protectedRoot = path.join(fixtureRoot, 'protected-backups');
    await mkdir(protectedRoot, { recursive: true });
    const protectedId = `${now().toISOString().replace(/[:.]/g, '-')}-existing`;
    const existingDir = path.join(protectedRoot, protectedId);
    await mkdir(existingDir);
    await writeFile(path.join(existingDir, 'keep.txt'), 'existing backup marker');
    await rejects(() => createDurableBackup(mockDb({}) as never, { backupRoot: protectedRoot, now, uuid: () => 'existing' }), 'already exists');
    check(await readFile(path.join(existingDir, 'keep.txt'), 'utf8') === 'existing backup marker', 'an existing backup directory is never overwritten');

    await rejects(() => createDurableBackup(mockDb({}) as never, { backupRoot: path.resolve('dist', 'forbidden-backups'), now }), 'outside the project');
    console.log(`mongodbBackup: ${checks} isolated checks passed`);
  } finally {
    await rm(fixtureRoot, { recursive: true, force: true });
  }
}

void main();

