import { apiPreviewLegacyMigration } from '../src/services/api';
import { createMigrationPreview, validateLegacySnapshot } from '../server/migrationPreview';
import { MIGRATION_COLLECTIONS } from '../src/services/migrationComparison';

let passed = 0;
function check(condition: unknown, label: string): void {
  if (!condition) throw new Error(`FAILED: ${label}`);
  passed++;
}

async function main() {
  const snapshot = Object.fromEntries(MIGRATION_COLLECTIONS.map(({ name }) => [name, []])) as Record<string, unknown[]>;
  check(validateLegacySnapshot(snapshot).valid, 'valid six-group snapshot is accepted');
  check(!validateLegacySnapshot({ tasks: [] }).valid, 'missing groups are rejected');
  check(!validateLegacySnapshot({ ...snapshot, tasks: [null] }).valid, 'malformed records are rejected');
  check(!validateLegacySnapshot({ ...snapshot, tasks: Array(5001).fill({ id: 'x' }) }).valid, 'oversized record groups are rejected');

  const operations: string[] = [];
  const collections: Record<string, Record<string, unknown>[]> = {
    tasks: [{ id: 'mongo-task', title: 'Mongo only' }],
  };
  const mockDb = {
    collection(name: string) {
      return {
        find() { operations.push(`find:${name}`); return { toArray: async () => collections[name] ?? [] }; },
        findOne: async () => { operations.push(`findOne:${name}`); return name === 'migrations' ? { name: 'indexeddb_migration', status: 'completed' } : null; },
        countDocuments: async () => { operations.push(`countDocuments:${name}`); return 2; },
      };
    },
  };
  const preview = await createMigrationPreview(mockDb as never, snapshot);
  check(preview.readOnly === true && preview.migrationHistory.exists, 'preview returns read-only result and separate marker history');
  check(preview.collections.find((group) => group.name === 'tasks')?.entries[0]?.classification === 'mongoOnly', 'Mongo-only rows appear in preview');
  check(preview.coverage.length === 4 && preview.coverage.every((item) => item.mongoCount === 2), 'unsupported MongoDB groups are counted and disclosed');
  check(operations.every((operation) => operation.startsWith('find:') || operation.startsWith('findOne:') || operation.startsWith('countDocuments:')), 'preview service uses reads only');
  check(!operations.some((operation) => /insert|update|delete|bulkWrite|replace|drop|migration reservation/i.test(operation)), 'no database write operation was invoked');

  const originalFetch = globalThis.fetch;
  let requestedUrl = '';
  globalThis.fetch = (async (input: RequestInfo | URL) => {
    requestedUrl = String(input);
    return new Response(JSON.stringify({ readOnly: true }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }) as typeof fetch;
  try {
    await apiPreviewLegacyMigration(snapshot as never);
  } finally {
    globalThis.fetch = originalFetch;
  }
  check(requestedUrl.includes('/migration/preview'), 'frontend preview calls dedicated preview route');
  check(!requestedUrl.includes('/migration/indexeddb'), 'frontend preview never calls migration endpoint');
  console.log(`migrationPreview: ${passed} checks passed`);
}

void main();

