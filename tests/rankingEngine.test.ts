/**
 * Unit Test Suite — rankingEngine.ts (Phase 6.3.3.4 / Stage 7.2)
 *
 * Verifies all requirements of the deterministic task ranking engine:
 *  A. Plan alignment scoring (Today, Tomorrow, This Week, daily vs general planning)
 *  B. Deadline urgency scoring (overdue, today, tomorrow, within 7 days, beyond 7 days, ambiguous, completed)
 *  C. Priority scoring (urgent, high, medium, low, unrecognized, missing)
 *  D. Keyword relevance scoring (exact title token, notes match, partial-word rejection, no double-counting)
 *  E. Maximum combined score (capped at 100) and zero-score tasks (0)
 *  F. Local calendar boundary edge cases (midnight, end-of-day, month rollover, year rollover)
 *  G. Deterministic three-tier sorting & tie-breaking (score desc -> createdAt desc -> ID asc)
 *  H. Missing & invalid createdAt timestamps
 *  I. Input immutability
 *  J. Empty arrays & edge inputs
 */

import {
  scoreTask,
  rankTasks,
  calculatePlanScore,
  calculateDeadlineScore,
  calculatePriorityScore,
  calculateKeywordScore,
  extractKeywords,
  tokenMatches,
  parseCreatedAt,
} from '../src/services/rankingEngine';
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
    title: 'Test task title',
    completed: false,
    priority: 'medium',
    createdAt: '2026-11-17T09:00:00Z',
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// A. Plan Alignment Scoring
// ---------------------------------------------------------------------------

section('A. Plan Alignment Scoring');

{
  // A1: 'Today' awards +35 in both daily and general planning
  assertEqual(calculatePlanScore('Today', false), 35, 'A1a: "Today" in general planning = 35');
  assertEqual(calculatePlanScore('today', true),  35, 'A1b: "today" (lowercase) in daily planning = 35');
  assertEqual(calculatePlanScore('TODAY', false), 35, 'A1c: "TODAY" (uppercase) in general planning = 35');

  // A2: 'Tomorrow' awards +10 in daily planning, 0 in general
  assertEqual(calculatePlanScore('Tomorrow', true),  10, 'A2a: "Tomorrow" in daily planning = 10');
  assertEqual(calculatePlanScore('tomorrow', false), 0,  'A2b: "tomorrow" in general planning = 0');

  // A3: 'This Week' awards +5 in daily planning, 0 in general
  assertEqual(calculatePlanScore('This Week', true),   5, 'A3a: "This Week" in daily planning = 5');
  assertEqual(calculatePlanScore('this-week', true),   5, 'A3b: "this-week" in daily planning = 5');
  assertEqual(calculatePlanScore('This Week', false),  0, 'A3c: "This Week" in general planning = 0');

  // A4: Unrecognized / other / missing plan values = 0
  assertEqual(calculatePlanScore('Someday', true),     0, 'A4a: "Someday" in daily planning = 0');
  assertEqual(calculatePlanScore('Next Month', true),  0, 'A4b: "Next Month" in daily planning = 0');
  assertEqual(calculatePlanScore(undefined, true),     0, 'A4c: undefined in daily planning = 0');
  assertEqual(calculatePlanScore('', false),           0, 'A4d: empty string = 0');
}

// ---------------------------------------------------------------------------
// B. Deadline Urgency Scoring
// ---------------------------------------------------------------------------

section('B. Deadline Urgency Scoring');

{
  // B1: Confirmed overdue (+35)
  // Yesterday: 2026-11-16
  const overdueScore = calculateDeadlineScore('2026-11-16', false, FIXED_NOW);
  assertEqual(overdueScore, 35, 'B1a: uncompleted task due yesterday is overdue (+35)');

  // Relative "yesterday"
  assertEqual(calculateDeadlineScore('yesterday', false, FIXED_NOW), 35, 'B1b: "yesterday" keyword is overdue (+35)');

  // B2: Overdue task that is already completed = 0 (completed tasks are not overdue)
  const completedOverdueScore = calculateDeadlineScore('2026-11-16', true, FIXED_NOW);
  assertEqual(completedOverdueScore, 0, 'B2: completed task with past date = 0 (not overdue)');

  // B3: Due today (+25)
  assertEqual(calculateDeadlineScore('2026-11-17', false, FIXED_NOW), 25, 'B3a: ISO date-only today = 25');
  assertEqual(calculateDeadlineScore('today', false, FIXED_NOW),      25, 'B3b: "today" keyword = 25');
  assertEqual(calculateDeadlineScore('2026-11-17T18:00:00', false, FIXED_NOW), 25, 'B3c: ISO datetime today = 25');

  // B4: Due tomorrow (+18)
  assertEqual(calculateDeadlineScore('2026-11-18', false, FIXED_NOW), 18, 'B4a: ISO date-only tomorrow = 18');
  assertEqual(calculateDeadlineScore('tomorrow', false, FIXED_NOW),   18, 'B4b: "tomorrow" keyword = 18');

  // B5: Within the next 7 days (+10)
  // FIXED_NOW is Nov 17. Days 2–7 are Nov 19, 20, 21, 22, 23, 24.
  assertEqual(calculateDeadlineScore('2026-11-19', false, FIXED_NOW), 10, 'B5a: Nov 19 (+2 days) = 10');
  assertEqual(calculateDeadlineScore('2026-11-21', false, FIXED_NOW), 10, 'B5b: Nov 21 (+4 days) = 10');
  assertEqual(calculateDeadlineScore('2026-11-24', false, FIXED_NOW), 10, 'B5c: Nov 24 (+7 days) = 10');

  // B6: Beyond 7 days = 0
  assertEqual(calculateDeadlineScore('2026-11-25', false, FIXED_NOW), 0, 'B6a: Nov 25 (+8 days) = 0');
  assertEqual(calculateDeadlineScore('2026-11-30', false, FIXED_NOW), 0, 'B6b: Nov 30 (+13 days) = 0');
  assertEqual(calculateDeadlineScore('2027-01-01', false, FIXED_NOW), 0, 'B6c: Next year = 0');

  // B7: Ambiguous and unconfirmed dates = 0
  assertEqual(calculateDeadlineScore('19th Nov', false, FIXED_NOW),     0, 'B7a: "19th Nov" (ambiguous) = 0');
  assertEqual(calculateDeadlineScore('Nov 19', false, FIXED_NOW),       0, 'B7b: "Nov 19" (ambiguous) = 0');
  assertEqual(calculateDeadlineScore('next Friday', false, FIXED_NOW),   0, 'B7c: "next Friday" (ambiguous) = 0');
  assertEqual(calculateDeadlineScore('sometime soon', false, FIXED_NOW), 0, 'B7d: "sometime soon" (ambiguous) = 0');

  // B8: Missing or empty dates = 0
  assertEqual(calculateDeadlineScore(undefined, false, FIXED_NOW), 0, 'B8a: undefined = 0');
  assertEqual(calculateDeadlineScore('', false, FIXED_NOW),        0, 'B8b: empty string = 0');
  assertEqual(calculateDeadlineScore('   ', false, FIXED_NOW),     0, 'B8c: whitespace = 0');

  // B9: Invalid calendar date (e.g. 2026-02-30) = 0
  assertEqual(calculateDeadlineScore('2026-02-30', false, FIXED_NOW), 0, 'B9: invalid calendar date = 0');
}

// ---------------------------------------------------------------------------
// C. Priority Scoring
// ---------------------------------------------------------------------------

section('C. Priority Scoring');

{
  assertEqual(calculatePriorityScore('urgent'), 20, 'C1: urgent = 20');
  assertEqual(calculatePriorityScore('URGENT'), 20, 'C2: URGENT (case-insensitive) = 20');
  assertEqual(calculatePriorityScore('high'),   15, 'C3: high = 15');
  assertEqual(calculatePriorityScore('HIGH'),   15, 'C4: HIGH (case-insensitive) = 15');
  assertEqual(calculatePriorityScore('medium'), 8,  'C5: medium = 8');
  assertEqual(calculatePriorityScore('MEDIUM'), 8,  'C6: MEDIUM (case-insensitive) = 8');
  assertEqual(calculatePriorityScore('low'),    3,  'C7: low = 3');
  assertEqual(calculatePriorityScore('LOW'),    3,  'C8: LOW (case-insensitive) = 3');
  assertEqual(calculatePriorityScore('none'),   0,  'C9: unrecognized = 0');
  assertEqual(calculatePriorityScore(undefined),0,  'C10: undefined = 0');
  assertEqual(calculatePriorityScore(''),       0,  'C11: empty string = 0');
}

// ---------------------------------------------------------------------------
// D. Keyword Relevance Scoring
// ---------------------------------------------------------------------------

section('D. Keyword Relevance Scoring');

{
  // D1: Exact token match in title = +10
  const taskTitle = createMockTask({
    title: 'Complete my part in hackathon',
    notes: 'Some general notes',
  });
  assertEqual(calculateKeywordScore(taskTitle, ['hackathon']), 10, 'D1a: exact token in title = 10');
  assertEqual(calculateKeywordScore(taskTitle, ['HACKATHON']), 10, 'D1b: case-insensitive title token = 10');

  // D2: Partial word inside another word must NOT match
  // "hack" inside "hackathon" should reject
  assert(!tokenMatches('hack', taskTitle.title), 'D2a: tokenMatches("hack", "hackathon") is false');
  assertEqual(calculateKeywordScore(taskTitle, ['hack']), 0, 'D2b: "hack" inside "hackathon" does not match title (0 pts)');

  // "plan" inside "explanation"
  const taskExplanation = createMockTask({ title: 'Explanation of system design' });
  assert(!tokenMatches('plan', taskExplanation.title), 'D2c: "plan" inside "explanation" is false');
  assertEqual(calculateKeywordScore(taskExplanation, ['plan']), 0, 'D2d: substring token = 0');

  // D3: Relevant match in task notes = +5 (when title does not match)
  const taskNotes = createMockTask({
    title: 'Weekly sync meeting',
    notes: 'Remember to review the quarterly budget allocation',
  });
  assertEqual(calculateKeywordScore(taskNotes, ['budget']), 5, 'D3: notes match without title match = 5');

  // D4: Both title and notes match -> capped at 10 (no double-counting 10+5)
  const taskBoth = createMockTask({
    title: 'Review quarterly budget allocation',
    notes: 'The budget must be approved by Friday',
  });
  assertEqual(calculateKeywordScore(taskBoth, ['budget']), 10, 'D4: both title and notes match = 10 (no double-counting)');

  // D5: Neither matches = 0
  assertEqual(calculateKeywordScore(taskBoth, ['unrelated']), 0, 'D5: unrelated keyword = 0');

  // D6: Empty keywords array = 0
  assertEqual(calculateKeywordScore(taskBoth, []), 0, 'D6: empty keywords = 0');

  // D7: Query string extraction helper
  const extracted = extractKeywords('Show me tasks for hackathon and budget');
  assert(extracted.includes('hackathon'), 'D7a: extracts hackathon');
  assert(extracted.includes('budget'),    'D7b: extracts budget');
  assert(!extracted.includes('and'),      'D7c: stop word "and" filtered');
  assert(!extracted.includes('tasks'),    'D7d: stop word "tasks" filtered');
}

// ---------------------------------------------------------------------------
// E. Maximum Combined Score & Zero-Score Tasks
// ---------------------------------------------------------------------------

section('E. Maximum Combined Score & Zero-Score Tasks');

{
  // E1: Maximum score task:
  // Plan: Today (+35) + Deadline: Overdue (+35) + Priority: Urgent (+20) + Keyword: Title (+10) = 100
  const maxTask = createMockTask({
    title: 'Urgent critical hackathon task',
    planFor: 'Today',
    dueDate: '2026-11-16', // overdue
    priority: 'urgent',
    completed: false,
  });

  const maxResult = scoreTask(maxTask, {
    now: FIXED_NOW,
    keywords: ['hackathon'],
    isDailyPlanning: true,
  });

  assertEqual(maxResult.breakdown.planAlignment, 35, 'E1a: planAlignment = 35');
  assertEqual(maxResult.breakdown.deadline,      35, 'E1b: deadline = 35');
  assertEqual(maxResult.breakdown.priority,      20, 'E1c: priority = 20');
  assertEqual(maxResult.breakdown.keyword,       10, 'E1d: keyword = 10');
  assertEqual(maxResult.score,                  100,'E1e: total maximum score = 100');

  // E2: Zero-score task:
  // No plan, missing date, unrecognized priority, no keywords
  const zeroTask = createMockTask({
    title: 'Vague task',
    planFor: undefined,
    dueDate: undefined,
    priority: 'none' as any,
    notes: undefined,
  });

  const zeroResult = scoreTask(zeroTask, { now: FIXED_NOW });
  assertEqual(zeroResult.score, 0, 'E2a: zero score = 0');
  assertEqual(zeroResult.breakdown.planAlignment, 0, 'E2b: plan = 0');
  assertEqual(zeroResult.breakdown.deadline, 0, 'E2c: deadline = 0');
  assertEqual(zeroResult.breakdown.priority, 0, 'E2d: priority = 0');
  assertEqual(zeroResult.breakdown.keyword, 0, 'E2e: keyword = 0');
}

// ---------------------------------------------------------------------------
// F. Local Calendar Boundary Edge Cases
// ---------------------------------------------------------------------------

section('F. Local Calendar Boundary Edge Cases');

{
  // F1: Midnight boundary (00:00:00.000)
  const midnightNow = new Date(2026, 10, 17, 0, 0, 0, 0);

  // Due today (2026-11-17) evaluated at midnight of today
  const scoreAtMidnight = calculateDeadlineScore('2026-11-17', false, midnightNow);
  assertEqual(scoreAtMidnight, 25, 'F1a: task due today evaluated at 00:00:00 today is Due Today (+25)');

  // Due yesterday (2026-11-16) evaluated at midnight of today
  const overdueAtMidnight = calculateDeadlineScore('2026-11-16', false, midnightNow);
  assertEqual(overdueAtMidnight, 35, 'F1b: task due yesterday evaluated at 00:00:00 today is Overdue (+35)');

  // F2: End-of-day boundary (23:59:59.999)
  const endOfDayNow = new Date(2026, 10, 17, 23, 59, 59, 999);
  const scoreAtEndOfDay = calculateDeadlineScore('2026-11-17', false, endOfDayNow);
  assertEqual(scoreAtEndOfDay, 25, 'F2a: task due today evaluated at 23:59:59.999 is still Due Today (+25, not overdue)');

  const overdueAtEndOfDay = calculateDeadlineScore('2026-11-16', false, endOfDayNow);
  assertEqual(overdueAtEndOfDay, 35, 'F2b: task due yesterday evaluated at 23:59:59.999 is Overdue (+35)');

  // F3: Month rollover (Nov 30 -> Dec 1)
  const nov30Now = new Date(2026, 10, 30, 12, 0, 0); // Nov 30
  const dec1Score = calculateDeadlineScore('2026-12-01', false, nov30Now);
  assertEqual(dec1Score, 18, 'F3a: Dec 1 evaluated on Nov 30 is Tomorrow (+18)');

  const dec2Score = calculateDeadlineScore('2026-12-02', false, nov30Now);
  assertEqual(dec2Score, 10, 'F3b: Dec 2 evaluated on Nov 30 is within 7 days (+10)');

  // F4: Year rollover (Dec 31 -> Jan 1)
  const dec31Now = new Date(2026, 11, 31, 15, 0, 0); // Dec 31, 2026
  const jan1Score = calculateDeadlineScore('2027-01-01', false, dec31Now);
  assertEqual(jan1Score, 18, 'F4a: Jan 1, 2027 evaluated on Dec 31, 2026 is Tomorrow (+18)');

  const jan5Score = calculateDeadlineScore('2027-01-05', false, dec31Now);
  assertEqual(jan5Score, 10, 'F4b: Jan 5, 2027 evaluated on Dec 31, 2026 is within 7 days (+10)');

  const jan10Score = calculateDeadlineScore('2027-01-10', false, dec31Now);
  assertEqual(jan10Score, 0, 'F4c: Jan 10, 2027 evaluated on Dec 31, 2026 is beyond 7 days (0)');
}

// ---------------------------------------------------------------------------
// G. Deterministic Three-Tier Sorting & Tie-Breaking
// ---------------------------------------------------------------------------

section('G. Deterministic Three-Tier Sorting & Tie-Breaking');

{
  // Setup 5 tasks with specific scores, creation times, and IDs
  const tLowScore = createMockTask({
    id: 'task-low',
    title: 'Low priority task',
    priority: 'low', // 3 pts
    createdAt: '2026-11-17T12:00:00Z',
  });

  const tHighScoreOld = createMockTask({
    id: 'task-high-old',
    title: 'High priority old task',
    priority: 'urgent', // 20 pts
    createdAt: '2026-11-17T08:00:00Z',
  });

  const tHighScoreNew = createMockTask({
    id: 'task-high-new',
    title: 'High priority new task',
    priority: 'urgent', // 20 pts
    createdAt: '2026-11-17T14:00:00Z', // newer than old
  });

  const tHighIdenticalA = createMockTask({
    id: 'task-alpha',
    title: 'Urgent task alpha',
    priority: 'urgent', // 20 pts
    createdAt: '2026-11-17T10:00:00Z', // same timestamp
  });

  const tHighIdenticalB = createMockTask({
    id: 'task-beta',
    title: 'Urgent task beta',
    priority: 'urgent', // 20 pts
    createdAt: '2026-11-17T10:00:00Z', // same timestamp
  });

  const ranked = rankTasks(
    [tLowScore, tHighScoreOld, tHighScoreNew, tHighIdenticalB, tHighIdenticalA],
    { now: FIXED_NOW }
  );

  // Expected order:
  // 1. tHighScoreNew (score 20, newest: 14:00)
  // 2. tHighIdenticalA (score 20, 10:00, id 'task-alpha' < 'task-beta')
  // 3. tHighIdenticalB (score 20, 10:00, id 'task-beta')
  // 4. tHighScoreOld (score 20, oldest: 08:00)
  // 5. tLowScore (score 3)

  assertEqual(ranked[0].task.id, 'task-high-new',    'G1: newest urgent task ranks 1st');
  assertEqual(ranked[1].task.id, 'task-alpha',       'G2: identical score & time tie-broken by ID asc (alpha before beta)');
  assertEqual(ranked[2].task.id, 'task-beta',        'G3: beta comes after alpha');
  assertEqual(ranked[3].task.id, 'task-high-old',    'G4: older urgent task ranks after newer urgent tasks');
  assertEqual(ranked[4].task.id, 'task-low',         'G5: lowest score ranks last');
}

// ---------------------------------------------------------------------------
// H. Missing & Invalid CreatedAt Timestamps
// ---------------------------------------------------------------------------

section('H. Missing & Invalid CreatedAt Timestamps');

{
  assertEqual(parseCreatedAt(undefined), 0, 'H1: undefined createdAt = 0');
  assertEqual(parseCreatedAt(''), 0,        'H2: empty createdAt = 0');
  assertEqual(parseCreatedAt('invalid-date'), 0, 'H3: invalid date string = 0');

  const validTime = '2026-11-17T10:00:00Z';
  assert(parseCreatedAt(validTime) > 0, 'H4: valid createdAt returns positive epoch timestamp');

  // Verify sort does not crash when createdAt is missing/invalid
  const taskValid = createMockTask({
    id: 'task-valid',
    priority: 'high',
    createdAt: '2026-11-17T10:00:00Z',
  });

  const taskMissing = createMockTask({
    id: 'task-missing',
    priority: 'high',
    createdAt: undefined as any,
  });

  const taskInvalid = createMockTask({
    id: 'task-invalid',
    priority: 'high',
    createdAt: 'garbage-date',
  });

  const ranked = rankTasks([taskMissing, taskValid, taskInvalid], { now: FIXED_NOW });

  // All 3 have identical score (15).
  // taskValid has valid timestamp (> 0) -> comes 1st
  // taskInvalid and taskMissing both have timestamp 0 -> tie-broken by ID: 'task-invalid' < 'task-missing'
  assertEqual(ranked[0].task.id, 'task-valid',   'H5a: valid timestamp ranks before missing/invalid');
  assertEqual(ranked[1].task.id, 'task-invalid', 'H5b: invalid timestamp falls back to ID ascending');
  assertEqual(ranked[2].task.id, 'task-missing', 'H5c: missing timestamp falls back to ID ascending');
}

// ---------------------------------------------------------------------------
// I. Input Immutability
// ---------------------------------------------------------------------------

section('I. Input Immutability');

{
  const task1 = createMockTask({ id: 'task-1', priority: 'low' });
  const task2 = createMockTask({ id: 'task-2', priority: 'urgent' });
  const originalList = [task1, task2];

  // Freeze objects to guarantee runtime exception if mutated
  Object.freeze(task1);
  Object.freeze(task2);
  Object.freeze(originalList);

  const ranked = rankTasks(originalList as Task[], { now: FIXED_NOW });

  assertEqual(originalList[0].id, 'task-1', 'I1: original list order unchanged');
  assertEqual(originalList[1].id, 'task-2', 'I2: original list elements unchanged');
  assertEqual(ranked[0].task.id, 'task-2',  'I3: ranked output is a new sorted array');
}

// ---------------------------------------------------------------------------
// J. Empty Arrays & Edge Inputs
// ---------------------------------------------------------------------------

section('J. Empty Arrays & Edge Inputs');

{
  const emptyRanked = rankTasks([], { now: FIXED_NOW });
  assert(Array.isArray(emptyRanked), 'J1: empty array returns array');
  assertEqual(emptyRanked.length, 0, 'J2: empty array returns empty array');

  const nullRanked = rankTasks(null as any, { now: FIXED_NOW });
  assertEqual(nullRanked.length, 0, 'J3: null input safely returns empty array');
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
