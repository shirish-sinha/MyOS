import 'fake-indexeddb/auto';
import { LifeOSDatabase, initializeDatabase } from '../src/db';
import { loadWithFallback } from '../src/utils/loadWithFallback';

let passed = 0;

function check(condition: boolean, message: string): void {
  if (!condition) throw new Error(`FAIL: ${message}`);
  passed += 1;
}

async function run(): Promise<void> {
  const dataDb = new LifeOSDatabase('MyLifeOSDatabaseF01DataTest');
  const concurrencyDb = new LifeOSDatabase('MyLifeOSDatabaseF01ConcurrencyTest');

  try {
    await dataDb.open();
    await concurrencyDb.open();

    await dataDb.tasks.bulkAdd([
      { id: 'task-1', title: 'Legacy ID task', completed: false, isDemo: false } as any,
      { id: 'task-user-demo-flag', title: 'Flagged task', completed: false, isDemo: true } as any,
    ]);
    await dataDb.projects.bulkAdd([
      { id: 'proj-1', title: 'Legacy ID project', isDemo: false } as any,
      { id: 'project-user-demo-flag', title: 'Flagged project', isDemo: true } as any,
    ]);
    await dataDb.habits.bulkAdd([
      { id: 'h-1', name: 'Legacy ID habit', isDemo: false } as any,
      { id: 'habit-user-demo-flag', name: 'Flagged habit', isDemo: true } as any,
    ]);
    await dataDb.settings.bulkAdd([
      { key: 'ai_settings', value: { serverUrl: 'http://preserve-me', custom: true }, updatedAt: 'old' },
      { key: 'demo_data_cleared', value: false, updatedAt: 'old' },
      { key: 'user_preference', value: 'keep', updatedAt: 'old' },
    ]);
    await dataDb.chatSessions.add({
      id: 'existing-session',
      title: 'Existing history',
      createdAt: 'old',
      updatedAt: 'old',
      messageCount: 2,
    });

    await initializeDatabase(dataDb);
    check((await dataDb.tasks.count()) === 2, 'initialization preserves all tasks');
    check((await dataDb.projects.count()) === 2, 'initialization preserves all projects');
    check((await dataDb.habits.count()) === 2, 'initialization preserves all habits');
    check((await dataDb.tasks.get('task-user-demo-flag'))?.isDemo === true, 'isDemo tasks are preserved');
    check((await dataDb.projects.get('project-user-demo-flag'))?.isDemo === true, 'isDemo projects are preserved');
    check((await dataDb.habits.get('habit-user-demo-flag'))?.isDemo === true, 'isDemo habits are preserved');
    check(!!(await dataDb.tasks.get('task-1')) && !!(await dataDb.projects.get('proj-1')) && !!(await dataDb.habits.get('h-1')), 'legacy IDs are preserved');

    const aiSettingsBefore = await dataDb.settings.get('ai_settings');
    const clearedFlagBefore = await dataDb.settings.get('demo_data_cleared');
    await initializeDatabase(dataDb);
    check(JSON.stringify(await dataDb.settings.get('ai_settings')) === JSON.stringify(aiSettingsBefore), 'existing AI settings are not overwritten');
    check(JSON.stringify(await dataDb.settings.get('demo_data_cleared')) === JSON.stringify(clearedFlagBefore), 'existing settings flags are not overwritten');
    check((await dataDb.chatSessions.count()) === 1 && !!(await dataDb.chatSessions.get('existing-session')), 'existing chat history is not duplicated or replaced');

    let fallbackCalls = 0;
    const fallbackLoad = () => loadWithFallback(
      async () => { throw new Error('simulated backend request failure'); },
      async () => {
        fallbackCalls += 1;
        await initializeDatabase(dataDb);
        return { tasks: await dataDb.tasks.toArray(), projects: await dataDb.projects.toArray() };
      }
    );

    const firstFallback = await fallbackLoad();
    check(firstFallback.isFallback && firstFallback.data.tasks.length === 2, 'backend failure enters fallback without deleting local records');
    await fallbackLoad();
    check(fallbackCalls === 2 && (await dataDb.habits.count()) === 2, 'repeated fallback activation preserves local records');

    let mongoFallbackCalls = 0;
    const primaryResult = await loadWithFallback(
      async () => ({ source: 'MongoDB' }),
      async () => { mongoFallbackCalls += 1; return { source: 'IndexedDB' }; }
    );
    check(!primaryResult.isFallback && primaryResult.data.source === 'MongoDB' && mongoFallbackCalls === 0, 'successful MongoDB load remains primary');

    await Promise.all(Array.from({ length: 4 }, () => initializeDatabase(concurrencyDb)));
    check((await concurrencyDb.settings.count()) === 1 && !!(await concurrencyDb.settings.get('ai_settings')), 'concurrent initialization creates the default AI setting once');
    check(!(await concurrencyDb.settings.get('demo_data_cleared')), 'initialization does not mark demo records cleared');
    check((await concurrencyDb.chatSessions.count()) === 1 && !!(await concurrencyDb.chatSessions.get('session-main')), 'concurrent initialization creates one default chat session');

    console.log(`PASS: ${passed} focused IndexedDB initialization checks`);
  } finally {
    await Promise.all([dataDb.delete(), concurrencyDb.delete()]);
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
