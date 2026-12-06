/** Pure, deterministic comparison of an IndexedDB snapshot with Mongo records. */
export type MigrationClass = 'identical' | 'localOnly' | 'mongoOnly' | 'conflict' | 'invalid' | 'possibleResurrection';
export type MigrationDifference = { field: string; local: unknown; mongo: unknown };
export type MigrationEntry = {
  classification: MigrationClass;
  identity: string;
  label: string;
  differences?: MigrationDifference[];
  reason?: string;
};
export type MigrationCollectionResult = {
  name: string;
  identity: string;
  counts: Record<MigrationClass, number>;
  entries: MigrationEntry[];
};
export type MigrationPreview = {
  readOnly: true;
  generatedAt: string;
  totalRecords: number;
  counts: Record<MigrationClass, number>;
  collections: MigrationCollectionResult[];
  coverage: { name: string; status: string; mongoCount?: number }[];
  migrationHistory: { exists: boolean; status?: string };
};

export const MIGRATION_COLLECTIONS = [
  { name: 'tasks', identity: 'id', labelField: 'title' },
  { name: 'projects', identity: 'id', labelField: 'name' },
  { name: 'habits', identity: 'id', labelField: 'name' },
  { name: 'settings', identity: 'key', labelField: 'key' },
  { name: 'chatSessions', identity: 'id', labelField: 'title' },
  { name: 'chatMessages', identity: 'id', labelField: 'role' },
] as const;

const MISSING = '[missing]';

function canonical(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, canonical(record[key])]));
  }
  return value;
}

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
}

/**
 * Settings have a collection-specific persistence envelope. MongoDB also keeps
 * matching setting.value object properties at the document root; discard only
 * those verified duplicates. Preserve divergent/extra root fields as conflicts.
 */
function normalizeSettingsRecord(record: Record<string, unknown>): Record<string, unknown> {
  const normalized = { ...record };
  delete normalized._id;
  // Both stores stamp their own envelope independently during the same save.
  delete normalized.updatedAt;

  const value = record.value;
  if (value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)) {
    const semanticValue = value as Record<string, unknown>;
    for (const [key, rootValue] of Object.entries(record)) {
      if (key === '_id' || key === 'key' || key === 'value' || key === 'updatedAt') continue;
      if (Object.prototype.hasOwnProperty.call(semanticValue, key) && equal(rootValue, semanticValue[key])) {
        delete normalized[key];
      }
    }
  }
  return normalized;
}

function display(value: unknown): unknown {
  if (value === MISSING) return MISSING;
  const normalized = canonical(value);
  const json = JSON.stringify(normalized);
  return json.length > 600 ? `${json.slice(0, 600)}… [truncated]` : normalized;
}

function diff(local: unknown, mongo: unknown, path = ''): MigrationDifference[] {
  if (equal(local, mongo)) return [];
  const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
  if (isPlainObject(local) && isPlainObject(mongo)) {
    const keys = [...new Set([...Object.keys(local), ...Object.keys(mongo)])].filter((key) => key !== '_id').sort();
    return keys.flatMap((key) => diff(
      Object.prototype.hasOwnProperty.call(local, key) ? local[key] : MISSING,
      Object.prototype.hasOwnProperty.call(mongo, key) ? mongo[key] : MISSING,
      path ? `${path}.${key}` : key,
    ));
  }
  if (Array.isArray(local) && Array.isArray(mongo) && local.length === mongo.length) {
    return local.flatMap((value, index) => diff(value, mongo[index], `${path}[${index}]`));
  }
  return [{ field: path || '(record)', local: display(local), mongo: display(mongo) }];
}

function validId(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 256;
}

function labelFor(record: Record<string, unknown>, id: string, field: string): string {
  const label = record[field];
  return `${String(label ?? '').slice(0, 80) || '(untitled)'} · ${id.slice(0, 80)}`;
}

function zeroCounts(): Record<MigrationClass, number> {
  return { identical: 0, localOnly: 0, mongoOnly: 0, conflict: 0, invalid: 0, possibleResurrection: 0 };
}

export function planMigrationPreview(
  localGroups: Record<string, unknown[]>,
  mongoGroups: Record<string, Record<string, unknown>[]>,
  options: { migrationHistory: { exists: boolean; status?: string }; generatedAt?: string; coverage?: MigrationPreview['coverage'] },
): MigrationPreview {
  const collections: MigrationCollectionResult[] = [];
  const totals = zeroCounts();
  let totalRecords = 0;
  for (const spec of MIGRATION_COLLECTIONS) {
    const local = localGroups[spec.name] ?? [];
    const mongo = mongoGroups[spec.name] ?? [];
    totalRecords += local.length + mongo.length;
    const result: MigrationCollectionResult = { name: spec.name, identity: spec.identity, counts: zeroCounts(), entries: [] };
    const localIds = new Map<string, number[]>();
    const mongoIds = new Map<string, number[]>();
    const indexIds = (records: unknown[], field: string, map: Map<string, number[]>, side: string) => records.forEach((item, i) => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !validId((item as Record<string, unknown>)[field])) {
        result.entries.push({ classification: 'invalid', identity: `${side} record ${i + 1}`, label: `${side} record ${i + 1}`, reason: `Missing or malformed ${field}.` });
        return;
      }
      const id = (item as Record<string, unknown>)[field] as string;
      map.set(id, [...(map.get(id) ?? []), i]);
    });
    indexIds(local, spec.identity, localIds, 'IndexedDB');
    indexIds(mongo, spec.identity, mongoIds, 'MongoDB');
    const ambiguous = new Set([...localIds, ...mongoIds].filter(([, indexes]) => indexes.length > 1).map(([id]) => id));
    for (const id of ambiguous) {
      result.entries.push({ classification: 'invalid', identity: id, label: id.slice(0, 80), reason: 'Duplicate application identity on one or both sides; records are not matched.' });
    }
    const localUnique = new Map([...localIds].filter(([id, indexes]) => indexes.length === 1 && !ambiguous.has(id)).map(([id, indexes]) => [id, local[indexes[0]] as Record<string, unknown>]));
    const mongoUnique = new Map([...mongoIds].filter(([id, indexes]) => indexes.length === 1 && !ambiguous.has(id)).map(([id, indexes]) => [id, mongo[indexes[0]] as Record<string, unknown>]));
    for (const id of new Set([...localUnique.keys(), ...mongoUnique.keys()])) {
      const l = localUnique.get(id); const m = mongoUnique.get(id);
      let classification: MigrationClass;
      let differences: MigrationDifference[] | undefined;
      if (l && m) {
        let localContent = { ...l }; let mongoContent = { ...m };
        if (spec.name === 'settings') {
          localContent = normalizeSettingsRecord(localContent);
          mongoContent = normalizeSettingsRecord(mongoContent);
        } else {
          delete localContent._id;
          delete mongoContent._id;
        }
        differences = diff(localContent, mongoContent);
        classification = differences.length ? 'conflict' : 'identical';
      } else if (l) classification = options.migrationHistory.exists ? 'possibleResurrection' : 'localOnly';
      else classification = 'mongoOnly';
      result.entries.push({ classification, identity: id, label: labelFor(l ?? m!, id, spec.labelField), ...(differences?.length ? { differences } : {}), ...(classification === 'possibleResurrection' ? { reason: 'A migration marker exists, but no tombstone or baseline proves this record was deleted from MongoDB.' } : {}) });
    }
    result.entries.sort((a, b) => a.identity.localeCompare(b.identity) || a.classification.localeCompare(b.classification));
    result.entries.forEach((entry) => { result.counts[entry.classification]++; totals[entry.classification]++; });
    collections.push(result);
  }
  return { readOnly: true, generatedAt: options.generatedAt ?? new Date().toISOString(), totalRecords, counts: totals, collections, coverage: options.coverage ?? [], migrationHistory: options.migrationHistory };
}

