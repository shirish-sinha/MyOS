/**
 * Unit Test Suite — hardFilters.ts (Phase 6.3.3.4 / Stage 7.3)
 *
 * Verifies all requirements of the deterministic hard-filtering layer:
 *  A. Project scope filtering (all, standalone, specific project ID, missing IDs)
 *  B. Completion status filtering (pending, completed, all, missing field fallback)
 *  C. Temporal scope filtering (all, overdue, today, overdue_or_today)
 *  D. Completed tasks never qualify as overdue
 *  E. Ambiguous and missing dates never qualify for overdue or today
 *  F. Local calendar boundaries (midnight, 23:59:59.999, month rollover, year rollover)
 *  G. Composable AND combinations across all three dimensions
 *  H. Input immutability & order preservation
 *  I. Empty arrays and edge inputs
 */

import {
  filterTasks,
  isTaskOverdue,
  isTaskDueToday,
  matchesProjectScope,
  matchesCompletionScope,
  matchesTemporalScope,
} from '../src/services/hardFilters';
import type { Task } from '../src/types';

// ---------------------------------------------------------------------------
// Test harness
// ---------------------------------------------------------------------------

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string): void {
  if (condition) {
    console.log(`  ✓ ${label}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${label}`);
    failed++;
  }
}

function assertEqual<T>(actual: T, expected: T, label: string): void {
  assert(
    actual === expected,
    `${label} [expected: ${JSON.stringify(expected)}, got: ${JSON.stringify(actual)}]`
  );
}

function section(name: string): void {
  console.log(`\n${name}`);
}

// Fixed reference date: Tuesday, Nov 17, 2026, 10:00:00 Local
const FIXED_NOW = new Date(2026, 10, 17, 10, 0, 0);

function createMockTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-mock-1',
    title: 'Test task',
    completed: false,
    priority: 'medium',
    createdAt: '2026-11-17T09:00:00Z',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// A. Project Scope Filtering
// ---------------------------------------------------------------------------

section('A. Project Scope Filtering');

{
  const projAId = 'proj-1794912422541-3ub2';
  const projBId = 'proj-1794912479994-80wc';

  const taskProjA = createMockTask({ id: 't-1', projectId: projAId });
  const taskProjB = createMockTask({ id: 't-2', projectId: projBId });
  const taskStandalone1 = createMockTask({ id: 't-3', projectId: undefined });
  const taskStandalone2 = createMockTask({ id: 't-4', projectId: '' });
  const taskStandalone3 = createMockTask({ id: 't-5', projectId: '   ' });

  const allTasks = [taskProjA, taskProjB, taskStandalone1, taskStandalone2, taskStandalone3];

  // A1: 'all' scope passes all tasks (with completion 'all' so pending check doesn't interfere)
  const resAll = filterTasks(allTasks, { projectScope: 'all', completionScope: 'all' });
  assertEqual(resAll.length, 5, 'A1: "all" project scope returns all tasks');

  // A2: 'standalone' scope passes only tasks without a projectId
  const resStandalone = filterTasks(allTasks, { projectScope: 'standalone', completionScope: 'all' });
  assertEqual(resStandalone.length, 3, 'A2a: "standalone" returns only 3 tasks');
  assertEqual(resStandalone.map(t => t.id).join(','), 't-3,t-4,t-5', 'A2b: includes undefined, empty, and whitespace projectIds');

  // A3: Specific project ID matching
  const resProjA = filterTasks(allTasks, {
    projectScope: { kind: 'project', projectId: projAId },
    completionScope: 'all',
  });
  assertEqual(resProjA.length, 1, 'A3a: specific project matches exactly 1 task');
  assertEqual(resProjA[0].id, 't-1', 'A3b: correct task returned');

  // A4: Specific project ID with short syntax { projectId }
  const resProjB = filterTasks(allTasks, {
    projectScope: { projectId: projBId },
    completionScope: 'all',
  });
  assertEqual(resProjB.length, 1, 'A4a: { projectId } object matches');
  assertEqual(resProjB[0].id, 't-2', 'A4b: correct task returned');

  // A5: Non-existent project ID returns empty array (never falls back to standalone or generic)
  const resNonExistent = filterTasks(allTasks, {
    projectScope: { kind: 'project', projectId: 'proj-does-not-exist' },
    completionScope: 'all',
  });
  assertEqual(resNonExistent.length, 0, 'A5: non-existent project returns empty array, no fallback');

  // A6: Standalone tasks are never included in project-specific filtering
  assert(
    !resProjA.some(t => !t.projectId),
    'A6: standalone tasks are never included in project-specific results'
  );
}

// ---------------------------------------------------------------------------
// B. Completion Status Filtering
// ---------------------------------------------------------------------------

section('B. Completion Status Filtering');

{
  const tPendingExplicit = createMockTask({ id: 't-pend', completed: false });
  const tPendingImplicit = createMockTask({ id: 't-undef', completed: undefined as any });
  const tCompleted = createMockTask({ id: 't-comp', completed: true });

  const tasks = [tPendingExplicit, tPendingImplicit, tCompleted];

  // B1: Default completion scope is 'pending'
  const resDefault = filterTasks(tasks);
  assertEqual(resDefault.length, 2, 'B1a: default completion scope is pending (2 tasks)');
  assertEqual(resDefault.map(t => t.id).join(','), 't-pend,t-undef', 'B1b: undefined completed treated as pending');

  // B2: Explicit 'pending'
  const resPending = filterTasks(tasks, { completionScope: 'pending' });
  assertEqual(resPending.length, 2, 'B2: explicit "pending" returns incomplete tasks');

  // B3: Explicit 'completed'
  const resCompleted = filterTasks(tasks, { completionScope: 'completed' });
  assertEqual(resCompleted.length, 1, 'B3a: "completed" returns completed tasks only');
  assertEqual(resCompleted[0].id, 't-comp', 'B3b: correct completed task returned');

  // B4: Explicit 'all'
  const resAll = filterTasks(tasks, { completionScope: 'all' });
  assertEqual(resAll.length, 3, 'B4: "all" returns both pending and completed');
}

// ---------------------------------------------------------------------------
// C. Temporal Scope Filtering
// ---------------------------------------------------------------------------

section('C. Temporal Scope Filtering');

{
  const tOverdueIso = createMockTask({ id: 't-overdue-iso', dueDate: '2026-11-16' }); // yesterday
  const tOverdueKeyword = createMockTask({ id: 't-overdue-kw', dueDate: 'yesterday' });
  const tTodayIso = createMockTask({ id: 't-today-iso', dueDate: '2026-11-17' }); // today
  const tTodayKeyword = createMockTask({ id: 't-today-kw', dueDate: 'today' });
  const tTodayDatetime = createMockTask({ id: 't-today-dt', dueDate: '2026-11-17T15:30:00' });
  const tTomorrowIso = createMockTask({ id: 't-tomorrow', dueDate: '2026-11-18' });
  const tFutureIso = createMockTask({ id: 't-future', dueDate: '2026-11-30' });

  const tasks = [
    tOverdueIso,
    tOverdueKeyword,
    tTodayIso,
    tTodayKeyword,
    tTodayDatetime,
    tTomorrowIso,
    tFutureIso,
  ];

  // C1: 'all' temporal scope (passes all)
  const resAll = filterTasks(tasks, { temporalScope: 'all', now: FIXED_NOW });
  assertEqual(resAll.length, 7, 'C1: "all" temporal returns all tasks');

  // C2: 'overdue' temporal scope (only confirmed overdue)
  const resOverdue = filterTasks(tasks, { temporalScope: 'overdue', now: FIXED_NOW });
  assertEqual(resOverdue.length, 2, 'C2a: "overdue" returns 2 tasks');
  assertEqual(resOverdue.map(t => t.id).join(','), 't-overdue-iso,t-overdue-kw', 'C2b: correct overdue tasks');

  // C3: 'today' temporal scope (only due today)
  const resToday = filterTasks(tasks, { temporalScope: 'today', now: FIXED_NOW });
  assertEqual(resToday.length, 3, 'C3a: "today" returns 3 tasks');
  assertEqual(
    resToday.map(t => t.id).join(','),
    't-today-iso,t-today-kw,t-today-dt',
    'C3b: correct today tasks (ISO, keyword, and datetime)'
  );

  // C4: 'overdue_or_today' temporal scope (compound OR)
  const resCompound = filterTasks(tasks, { temporalScope: 'overdue_or_today', now: FIXED_NOW });
  assertEqual(resCompound.length, 5, 'C4a: "overdue_or_today" returns 5 tasks (2 overdue + 3 today)');
  assert(!resCompound.some(t => t.id === 't-tomorrow'), 'C4b: tomorrow is excluded');
  assert(!resCompound.some(t => t.id === 't-future'), 'C4c: future is excluded');
}

// ---------------------------------------------------------------------------
// D. Completed Tasks Never Qualify as Overdue
// ---------------------------------------------------------------------------

section('D. Completed Tasks Never Qualify as Overdue');

{
  const tOverduePending = createMockTask({
    id: 't-past-pending',
    dueDate: '2026-11-16',
    completed: false,
  });

  const tOverdueCompleted = createMockTask({
    id: 't-past-completed',
    dueDate: '2026-11-16',
    completed: true,
  });

  assert(isTaskOverdue(tOverduePending, FIXED_NOW), 'D1a: pending past task IS overdue');
  assert(!isTaskOverdue(tOverdueCompleted, FIXED_NOW), 'D1b: completed past task is NOT overdue');

  // When filtering with temporalScope: 'overdue' and completionScope: 'all'
  const res = filterTasks([tOverduePending, tOverdueCompleted], {
    temporalScope: 'overdue',
    completionScope: 'all',
    now: FIXED_NOW,
  });
  assertEqual(res.length, 1, 'D2a: only 1 task passes overdue filter');
  assertEqual(res[0].id, 't-past-pending', 'D2b: completed past task was rejected');
}

// ---------------------------------------------------------------------------
// E. Ambiguous and Missing Dates Never Qualify
// ---------------------------------------------------------------------------

section('E. Ambiguous and Missing Dates Never Qualify');

{
  const ambiguousCases = [
    createMockTask({ id: 't-amb-1', dueDate: '19th Nov' }),
    createMockTask({ id: 't-amb-2', dueDate: 'Nov 19' }),
    createMockTask({ id: 't-amb-3', dueDate: 'next Friday' }),
    createMockTask({ id: 't-amb-4', dueDate: 'sometime soon' }),
    createMockTask({ id: 't-amb-5', dueDate: 'asap' }),
    createMockTask({ id: 't-invalid', dueDate: '2026-02-30' }), // impossible calendar date
    createMockTask({ id: 't-missing-undef', dueDate: undefined }),
    createMockTask({ id: 't-missing-empty', dueDate: '' }),
    createMockTask({ id: 't-missing-ws', dueDate: '   ' }),
  ];

  // None of these should qualify for 'overdue'
  const resOverdue = filterTasks(ambiguousCases, { temporalScope: 'overdue', now: FIXED_NOW });
  assertEqual(resOverdue.length, 0, 'E1: 0 ambiguous/missing tasks satisfy overdue filter');

  // None of these should qualify for 'today'
  const resToday = filterTasks(ambiguousCases, { temporalScope: 'today', now: FIXED_NOW });
  assertEqual(resToday.length, 0, 'E2: 0 ambiguous/missing tasks satisfy today filter');

  // None of these should qualify for 'overdue_or_today'
  const resCompound = filterTasks(ambiguousCases, { temporalScope: 'overdue_or_today', now: FIXED_NOW });
  assertEqual(resCompound.length, 0, 'E3: 0 ambiguous/missing tasks satisfy overdue_or_today filter');
}

// ---------------------------------------------------------------------------
// F. Local Calendar Boundary Edge Cases
// ---------------------------------------------------------------------------

section('F. Local Calendar Boundary Edge Cases');

{
  const tNov16 = createMockTask({ id: 't-nov16', dueDate: '2026-11-16' });
  const tNov17 = createMockTask({ id: 't-nov17', dueDate: '2026-11-17' });
  const tNov18 = createMockTask({ id: 't-nov18', dueDate: '2026-11-18' });

  // F1: Midnight boundary (00:00:00.000 on Nov 17)
  const midnightNow = new Date(2026, 10, 17, 0, 0, 0, 0);
  assert(isTaskDueToday(tNov17, midnightNow), 'F1a: task due today is due today at 00:00:00');
  assert(!isTaskOverdue(tNov17, midnightNow), 'F1b: task due today is NOT overdue at 00:00:00');
  assert(isTaskOverdue(tNov16, midnightNow),  'F1c: task due yesterday IS overdue at 00:00:00');

  // F2: End-of-day boundary (23:59:59.999 on Nov 17)
  const endOfDayNow = new Date(2026, 10, 17, 23, 59, 59, 999);
  assert(isTaskDueToday(tNov17, endOfDayNow), 'F2a: task due today is still due today at 23:59:59.999');
  assert(!isTaskOverdue(tNov17, endOfDayNow), 'F2b: task due today is NOT overdue at 23:59:59.999');
  assert(isTaskOverdue(tNov16, endOfDayNow),  'F2c: task due yesterday IS overdue at 23:59:59.999');
  assert(!isTaskDueToday(tNov18, endOfDayNow),'F2d: task due tomorrow is NOT due today at 23:59:59.999');

  // F3: Month rollover (Nov 30 -> Dec 1)
  const nov30Now = new Date(2026, 10, 30, 10, 0, 0); // Nov 30
  const tNov30 = createMockTask({ id: 't-nov30', dueDate: '2026-11-30' });
  const tDec01 = createMockTask({ id: 't-dec01', dueDate: '2026-12-01' });

  assert(isTaskDueToday(tNov30, nov30Now), 'F3a: Nov 30 task is due today on Nov 30');
  assert(!isTaskOverdue(tNov30, nov30Now), 'F3b: Nov 30 task is NOT overdue on Nov 30');
  assert(!isTaskDueToday(tDec01, nov30Now),'F3c: Dec 01 task is NOT due today on Nov 30');

  // F4: Year rollover (Dec 31, 2026 -> Jan 1, 2027)
  const dec31Now = new Date(2026, 11, 31, 14, 0, 0); // Dec 31
  const tDec31 = createMockTask({ id: 't-dec31', dueDate: '2026-12-31' });
  const tJan01 = createMockTask({ id: 't-jan01', dueDate: '2027-01-01' });

  assert(isTaskDueToday(tDec31, dec31Now), 'F4a: Dec 31 task is due today on Dec 31');
  assert(!isTaskOverdue(tDec31, dec31Now), 'F4b: Dec 31 task is NOT overdue on Dec 31');
  assert(!isTaskDueToday(tJan01, dec31Now),'F4c: Jan 01 task is NOT due today on Dec 31');
}

// ---------------------------------------------------------------------------
// G. Composable AND Combinations Across Dimensions
// ---------------------------------------------------------------------------

section('G. Composable AND Combinations Across Dimensions');

{
  const projA = 'proj-A';
  const projB = 'proj-B';

  const t1 = createMockTask({ id: 't-1', projectId: projA, completed: false, dueDate: '2026-11-16' }); // Proj A, pending, overdue
  const t2 = createMockTask({ id: 't-2', projectId: projA, completed: false, dueDate: '2026-11-17' }); // Proj A, pending, today
  const t3 = createMockTask({ id: 't-3', projectId: projA, completed: true,  dueDate: '2026-11-16' }); // Proj A, completed, past
  const t4 = createMockTask({ id: 't-4', projectId: projB, completed: false, dueDate: '2026-11-16' }); // Proj B, pending, overdue
  const t5 = createMockTask({ id: 't-5', projectId: undefined, completed: false, dueDate: '2026-11-17' }); // Standalone, pending, today
  const t6 = createMockTask({ id: 't-6', projectId: undefined, completed: true, dueDate: '2026-11-17' }); // Standalone, completed, today

  const tasks = [t1, t2, t3, t4, t5, t6];

  // G1: Project A + pending + overdue
  const resG1 = filterTasks(tasks, {
    projectScope: { kind: 'project', projectId: projA },
    completionScope: 'pending',
    temporalScope: 'overdue',
    now: FIXED_NOW,
  });
  assertEqual(resG1.length, 1, 'G1a: Project A + pending + overdue = 1 task');
  assertEqual(resG1[0].id, 't-1', 'G1b: matches t-1');

  // G2: Standalone + pending + today
  const resG2 = filterTasks(tasks, {
    projectScope: 'standalone',
    completionScope: 'pending',
    temporalScope: 'today',
    now: FIXED_NOW,
  });
  assertEqual(resG2.length, 1, 'G2a: Standalone + pending + today = 1 task');
  assertEqual(resG2[0].id, 't-5', 'G2b: matches t-5');

  // G3: All projects + pending + overdue_or_today
  const resG3 = filterTasks(tasks, {
    projectScope: 'all',
    completionScope: 'pending',
    temporalScope: 'overdue_or_today',
    now: FIXED_NOW,
  });
  // Should match: t1 (projA overdue), t2 (projA today), t4 (projB overdue), t5 (standalone today)
  assertEqual(resG3.length, 4, 'G3a: All + pending + overdue_or_today = 4 tasks');
  assertEqual(resG3.map(t => t.id).join(','), 't-1,t-2,t-4,t-5', 'G3b: correct task set');

  // G4: Project B + completed + all temporal
  const resG4 = filterTasks(tasks, {
    projectScope: { kind: 'project', projectId: projB },
    completionScope: 'completed',
    temporalScope: 'all',
    now: FIXED_NOW,
  });
  assertEqual(resG4.length, 0, 'G4: Project B has no completed tasks -> returns empty array');

  // G5: Standalone + completed + all temporal
  const resG5 = filterTasks(tasks, {
    projectScope: 'standalone',
    completionScope: 'completed',
    temporalScope: 'all',
    now: FIXED_NOW,
  });
  assertEqual(resG5.length, 1, 'G5a: Standalone + completed = 1 task');
  assertEqual(resG5[0].id, 't-6', 'G5b: matches t-6');
}

// ---------------------------------------------------------------------------
// H. Input Immutability & Order Preservation
// ---------------------------------------------------------------------------

section('H. Input Immutability & Order Preservation');

{
  const tA = createMockTask({ id: 'task-a', projectId: 'p1' });
  const tB = createMockTask({ id: 'task-b', projectId: 'p1' });
  const tC = createMockTask({ id: 'task-c', projectId: 'p2' });
  const originalList = [tA, tB, tC];

  // Freeze original objects and array to detect any mutation
  Object.freeze(tA);
  Object.freeze(tB);
  Object.freeze(tC);
  Object.freeze(originalList);

  const filtered = filterTasks(originalList as Task[], {
    projectScope: { projectId: 'p1' },
    completionScope: 'all',
  });

  assertEqual(originalList.length, 3, 'H1a: original array length preserved');
  assertEqual(originalList[0].id, 'task-a', 'H1b: original array order unchanged');
  assertEqual(filtered.length, 2, 'H2a: filtered returns 2 tasks');
  assertEqual(filtered[0].id, 'task-a', 'H2b: input order preserved (task-a first)');
  assertEqual(filtered[1].id, 'task-b', 'H2c: input order preserved (task-b second)');
  assert(filtered[0] === tA, 'H3: original object references preserved');
}

// ---------------------------------------------------------------------------
// I. Empty Arrays & Edge Inputs
// ---------------------------------------------------------------------------

section('I. Empty Arrays & Edge Inputs');

{
  assertEqual(filterTasks([]).length, 0, 'I1: empty array returns empty array');
  assertEqual(filterTasks(null as any).length, 0, 'I2: null input returns empty array');
  assertEqual(filterTasks(undefined as any).length, 0, 'I3: undefined input returns empty array');
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

console.log(`\n${'─'.repeat(60)}`);
const total = passed + failed;
if (failed === 0) {
  console.log(`✅ All ${total} assertions passed.`);
} else {
  console.log(`❌ ${failed} of ${total} assertions FAILED.`);
  process.exit(1);
}
