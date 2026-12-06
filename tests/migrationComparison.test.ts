import { planMigrationPreview, MIGRATION_COLLECTIONS } from '../src/services/migrationComparison';

let passed = 0;
function check(condition: unknown, label: string): void {
  if (!condition) throw new Error(`FAILED: ${label}`);
  passed++;
}
const emptyLocal = () => Object.fromEntries(MIGRATION_COLLECTIONS.map(({ name }) => [name, [] as unknown[]]));
const emptyMongo = () => Object.fromEntries(MIGRATION_COLLECTIONS.map(({ name }) => [name, [] as Record<string, unknown>[]]));
function plan(local: Record<string, unknown[]>, mongo: Record<string, Record<string, unknown>[]>, history = false) {
  return planMigrationPreview(local, mongo, { migrationHistory: { exists: history, ...(history ? { status: 'completed' } : {}) }, generatedAt: '2026-01-01T00:00:00.000Z' });
}
function classes(local: Record<string, unknown[]>, mongo: Record<string, Record<string, unknown>[]>, group = 'tasks', history = false) {
  return plan(local, mongo, history).collections.find((item) => item.name === group)!.entries;
}

const l = emptyLocal(); const m = emptyMongo();
l.tasks = [{ id: 'a', title: 'Task', priority: 'high' }];
m.tasks = [{ _id: 'mongo-a', priority: 'high', title: 'Task', id: 'a' }];
check(classes(l, m)[0].classification === 'identical', 'object key order and generated root _id do not change equality');

check(classes({ ...emptyLocal(), tasks: [{ id: 'l' }] }, emptyMongo())[0].classification === 'localOnly', 'local-only record identified');
check(classes(emptyLocal(), { ...emptyMongo(), tasks: [{ id: 'm' }] })[0].classification === 'mongoOnly', 'Mongo-only record identified');
check(classes({ ...emptyLocal(), tasks: [{ id: 'a', priority: 'low' }] }, { ...emptyMongo(), tasks: [{ id: 'a', priority: 'high' }] })[0].classification === 'conflict', 'different values conflict');
check(classes({ ...emptyLocal(), tasks: [{ id: 'a', tags: [] }] }, { ...emptyMongo(), tasks: [{ id: 'a' }] })[0].differences?.[0].field === 'tags', 'empty array differs from missing');
check(classes({ ...emptyLocal(), tasks: [{ id: 'a', notes: null }] }, { ...emptyMongo(), tasks: [{ id: 'a' }] })[0].differences?.[0].field === 'notes', 'explicit null differs from missing');
const milestoneDiff = classes({ ...emptyLocal(), projects: [{ id: 'p', milestones: [{ id: 'm1', title: 'Plan', completed: false }] }] }, { ...emptyMongo(), projects: [{ id: 'p', milestones: [{ id: 'm1', title: 'Plan', completed: true }] }] }, 'projects')[0];
check(milestoneDiff.classification === 'conflict' && milestoneDiff.differences?.some((item) => item.field === 'milestones[0].completed'), 'nested project milestone field difference identified');
check(classes({ ...emptyLocal(), tasks: [{ title: 'No id' }] }, emptyMongo())[0].classification === 'invalid', 'missing application ID is unmatchable');
check(classes({ ...emptyLocal(), tasks: [{ id: 'old' }] }, emptyMongo(), 'tasks', true)[0].classification === 'possibleResurrection', 'local-only record with history warns of possible resurrection');
check(classes({ ...emptyLocal(), tasks: [{ id: 'a', createdAt: '2024-01-01' }] }, { ...emptyMongo(), tasks: [{ id: 'a', createdAt: '2025-01-01' }] })[0].classification === 'conflict', 'timestamps never resolve authority');
const ambiguous = classes({ ...emptyLocal(), tasks: [{ id: 'dup' }, { id: 'dup' }] }, { ...emptyMongo(), tasks: [{ id: 'dup' }] });
check(ambiguous.length === 1 && ambiguous[0].classification === 'invalid', 'duplicate/ambiguous identities are not matched');
check(classes({ ...emptyLocal(), settings: [{ key: 'theme', value: 'dark' }] }, { ...emptyMongo(), settings: [{ key: 'theme', value: 'dark' }] }, 'settings')[0].classification === 'identical', 'settings match by key');
const aiSettingsValue = { contextLength: 4096, model: 'fixture-model', serverUrl: 'http://localhost:1234', streamResponse: true };
const localAiSettings = { key: 'ai_settings', value: aiSettingsValue, updatedAt: '2026-01-01T00:00:00.000Z' };
const mongoAiSettings = {
  _id: 'ai_settings', key: 'ai_settings', value: { ...aiSettingsValue },
  ...aiSettingsValue, updatedAt: '2026-01-01T00:00:00.023Z',
};
check(classes({ ...emptyLocal(), settings: [localAiSettings] }, { ...emptyMongo(), settings: [mongoAiSettings] }, 'settings')[0].classification === 'identical', 'equivalent IndexedDB and MongoDB settings envelopes classify identical');
check(classes({ ...emptyLocal(), settings: [localAiSettings] }, { ...emptyMongo(), settings: [{ ...mongoAiSettings }] }, 'settings')[0].classification === 'identical', 'matching MongoDB root duplicates are ignored');
check(classes({ ...emptyLocal(), settings: [localAiSettings] }, { ...emptyMongo(), settings: [{ ...mongoAiSettings, updatedAt: '2027-04-05T06:07:08.000Z' }] }, 'settings')[0].classification === 'identical', 'settings updatedAt-only differences do not conflict');
const nestedConflict = classes(
  { ...emptyLocal(), settings: [{ ...localAiSettings, value: { ...aiSettingsValue, model: 'local-model' } }] },
  { ...emptyMongo(), settings: [mongoAiSettings] }, 'settings',
)[0];
check(nestedConflict.classification === 'conflict' && nestedConflict.differences?.some((item) => item.field === 'value.model'), 'genuine nested settings differences remain visible conflicts');
const missingSetting = { ...localAiSettings, value: { model: aiSettingsValue.model, serverUrl: aiSettingsValue.serverUrl, streamResponse: aiSettingsValue.streamResponse } };
const missingConflict = classes({ ...emptyLocal(), settings: [missingSetting] }, { ...emptyMongo(), settings: [mongoAiSettings] }, 'settings')[0];
check(missingConflict.classification === 'conflict' && missingConflict.differences?.some((item) => item.field === 'value.contextLength'), 'missing meaningful local settings remain conflicts');
const inconsistentDuplicate = classes(
  { ...emptyLocal(), settings: [localAiSettings] },
  { ...emptyMongo(), settings: [{ ...mongoAiSettings, model: 'different-root-model' }] }, 'settings',
)[0];
check(inconsistentDuplicate.classification === 'conflict' && inconsistentDuplicate.differences?.some((item) => item.field === 'model'), 'divergent Mongo root duplicate remains a conflict');
check(classes({ ...emptyLocal(), tasks: [{ id: 'a', createdAt: '2024-01-01' }] }, { ...emptyMongo(), tasks: [{ id: 'a', createdAt: '2024-01-01', updatedAt: '2025-01-01' }] })[0].classification === 'conflict', 'non-settings timestamp comparison remains unchanged');
const deterministic1 = plan({ ...emptyLocal(), tasks: [{ id: 'b' }, { id: 'a' }] }, emptyMongo());
const deterministic2 = plan({ ...emptyLocal(), tasks: [{ id: 'a' }, { id: 'b' }] }, emptyMongo());
check(JSON.stringify(deterministic1) === JSON.stringify(deterministic2), 'repeated previews produce stable ordering and content');
check(classes({ ...emptyLocal(), tasks: [{ id: 'a', dueDate: new Date('2025-01-01T00:00:00.000Z') }] }, { ...emptyMongo(), tasks: [{ id: 'a', dueDate: '2025-01-01T00:00:00.000Z' }] })[0].classification === 'identical', 'Date objects compare by ISO representation');
check(plan(emptyLocal(), emptyMongo()).totalRecords === 0, 'empty preview examines zero source records');
console.log(`migrationComparison: ${passed} checks passed`);

