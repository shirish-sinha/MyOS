/**
 * Unit Test Suite — contextTruncation.ts (Phase 6.3.3.4 / Stage 7.4)
 *
 * Verifies all requirements of the section-aware context truncation utility:
 *  A. Context comfortably under the limit (no truncation)
 *  B. Context above the limit (truncation occurred, lower priority dropped first)
 *  C. Record integrity: oversized records are NEVER sliced halfway
 *  D. Evaluation continues for smaller later records when a large record is skipped
 *  E. Section-priority ordering (Statistics -> Scope -> Tasks -> Projects -> Focus -> Habits -> Profile)
 *  F. Multiple sections competing for space
 *  G. Omission disclosure lines & counts
 *  H. Essential metadata exceeding the limit
 *  I. Duplicate record deduplication
 *  J. Empty context & empty sections
 *  K. Input immutability (frozen inputs)
 *  L. Deterministic output across repeated calls
 */

import {
  truncateContext,
  DEFAULT_SOFT_CHARACTER_LIMIT,
  SECTION_PRIORITIES,
  SECTION_DISPLAY_TITLES,
  type ContextSectionInput,
} from '../src/services/contextTruncation';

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

// ---------------------------------------------------------------------------
// Sample Test Fixtures
// ---------------------------------------------------------------------------

const sampleStatsSection: ContextSectionInput = {
  type: 'statistics',
  headerText: '- Total Tasks: 10 (Completed: 4, Pending: 6)\n- Active Projects: 2',
};

const sampleScopeSection: ContextSectionInput = {
  type: 'scope',
  headerText: 'GROUNDING DIRECTIVE: Answer using confirmed data only.',
};

const sampleTasksSection: ContextSectionInput = {
  type: 'tasks',
  records: [
    { id: 'task-1', content: '- [ID: task-1] "High priority urgent task" | Priority: URGENT' },
    { id: 'task-2', content: '- [ID: task-2] "Prepare quarterly review" | Priority: HIGH' },
    { id: 'task-3', content: '- [ID: task-3] "Update user documentation" | Priority: MEDIUM' },
    { id: 'task-4', content: '- [ID: task-4] "Clean up temporary workspace" | Priority: LOW' },
  ],
};

const sampleProjectsSection: ContextSectionInput = {
  type: 'projects',
  records: [
    { id: 'proj-1', content: '- [ID: proj-1] "Better LinkedIn" (Engineering) | Progress: 20%' },
    { id: 'proj-2', content: '- [ID: proj-2] "Local Tourist Guide" (Social Impact) | Progress: 50%' },
  ],
};

const sampleFocusSection: ContextSectionInput = {
  type: 'focus',
  headerText: 'Sessions: 3 | Focus minutes: 75',
};

const sampleHabitsSection: ContextSectionInput = {
  type: 'habits',
  records: [
    { id: 'habit-1', content: '- "Morning Exercise" (Health) | Streak: 12 days' },
    { id: 'habit-2', content: '- "Daily Reading" (Learning) | Streak: 5 days' },
  ],
};

const sampleProfileSection: ContextSectionInput = {
  type: 'profile',
  headerText: 'CONFIRMED_PREFERENCES:\n  * Planning style: top-3-priorities\n  * Focus duration: 25 minutes\n  * Communication style: concise\n  * Assistance: proactive breakdown\n  * Break style: Pomodoro 5m',
};

// ---------------------------------------------------------------------------
// A. Context Under the Limit
// ---------------------------------------------------------------------------

section('A. Context Under the Limit');

{
  const input = [
    sampleStatsSection,
    sampleScopeSection,
    sampleTasksSection,
    sampleProjectsSection,
    sampleFocusSection,
    sampleHabitsSection,
    sampleProfileSection,
  ];

  const summary = truncateContext(input, { maxChars: DEFAULT_SOFT_CHARACTER_LIMIT });

  assert(!summary.isTruncated, 'A1: isTruncated is false when everything fits');
  assert(!summary.essentialMetadataExceededLimit, 'A2: essentialMetadataExceededLimit is false');
  assertEqual(summary.totalRecordsOmitted, 0, 'A3: 0 records omitted');
  assertEqual(summary.totalRecordsIncluded, 8, 'A4: all 8 records included (4 tasks + 2 projects + 2 habits)');
  assert(summary.totalChars < DEFAULT_SOFT_CHARACTER_LIMIT, 'A5: total chars within 8000 limit');
  assert(summary.formattedContext.includes('CONFIRMED RELEVANT TASKS'), 'A6: tasks section present');
  assert(summary.formattedContext.includes('PERSONAL WORKING PROFILE'), 'A7: profile section present');
  assert(summary.formattedContext.includes('=== END CONTEXT ==='), 'A8: envelope footer present');
}

// ---------------------------------------------------------------------------
// B. Context Above the Limit (Priority-Based Truncation)
// ---------------------------------------------------------------------------

section('B. Context Above the Limit');

{
  // Use 8 tasks so that higher-priority tasks consume budget and squeeze out lower-priority profile
  const eightTasksSection: ContextSectionInput = {
    type: 'tasks',
    records: Array.from({ length: 8 }, (_, i) => ({
      id: `task-${i + 1}`,
      content: `- [ID: task-${i + 1}] "Descriptive task ${i + 1} with realistic length"`,
    })),
  };

  const input = [
    sampleStatsSection,
    sampleScopeSection,
    eightTasksSection,
    sampleProjectsSection,
    sampleHabitsSection,
    sampleProfileSection,
  ];

  const summary = truncateContext(input, { maxChars: 650 });

  assert(summary.isTruncated, 'B1: isTruncated is true when content exceeds limit');
  assert(summary.totalChars <= 650, `B2: totalChars (${summary.totalChars}) <= limit (650)`);
  assert(summary.totalRecordsOmitted > 0, 'B3: some records are omitted');

  // Verify that higher priority (statistics, scope) are included
  const statsReport = summary.sections.find(s => s.type === 'statistics');
  assert(statsReport?.isIncluded === true, 'B4: statistics is included');

  const scopeReport = summary.sections.find(s => s.type === 'scope');
  assert(scopeReport?.isIncluded === true, 'B5: scope is included');

  // Verify that lower priority sections are marked omitted
  const profileReport = summary.sections.find(s => s.type === 'profile');
  assert(profileReport?.isOmitted === true, 'B6: profile (priority 7) is omitted under tight budget');
  assert(summary.formattedContext.includes('[Section omitted: PERSONAL WORKING PROFILE'), 'B7: profile omission disclosed in context');
}

// ---------------------------------------------------------------------------
// C. Record Integrity: No Slicing Halfway
// ---------------------------------------------------------------------------

section('C. Record Integrity: No Slicing Halfway');

{
  const longTaskContent = '- [ID: task-long] "This is an extremely long and detailed task description that should never be split halfway across lines" | Priority: URGENT';
  const shortTaskContent = '- [ID: task-short] "Short task"';

  const sectionWithVaryingSizes: ContextSectionInput = {
    type: 'tasks',
    records: [
      { id: 't-1', content: shortTaskContent },
      { id: 't-2', content: longTaskContent },
    ],
  };

  // Limit that fits envelope + t-1, but cannot fit t-2
  const limit = 320;
  const summary = truncateContext([sampleStatsSection, sectionWithVaryingSizes], { maxChars: limit });

  // If t-2 is in the text, it must be the FULL string, never a substring
  if (summary.formattedContext.includes('task-long')) {
    assert(summary.formattedContext.includes(longTaskContent), 'C1a: if included, long task is 100% complete');
  } else {
    assert(!summary.formattedContext.includes('task-long'), 'C1b: if omitted, long task is completely omitted (no partial slicing)');
    assert(!summary.formattedContext.includes('This is an extremely'), 'C1c: no partial fragment leaked');
  }
}

// ---------------------------------------------------------------------------
// D. Evaluation Continues for Smaller Later Records
// ---------------------------------------------------------------------------

section('D. Evaluation Continues for Smaller Later Records');

{
  const hugeRecord = '- [ID: huge] ' + 'X'.repeat(300);
  const smallRecord = '- [ID: small] "Quick task"';

  const sectionWithOversizedFirst: ContextSectionInput = {
    type: 'tasks',
    records: [
      { id: 'r-huge', content: hugeRecord },
      { id: 'r-small', content: smallRecord },
    ],
  };

  // Budget allows header + smallRecord, but NOT hugeRecord
  const limit = 400;
  const summary = truncateContext([sectionWithOversizedFirst], { maxChars: limit });

  assert(!summary.formattedContext.includes('huge'), 'D1: huge record was omitted');
  assert(summary.formattedContext.includes('Quick task'), 'D2: evaluation continued and included smaller later record');
}

// ---------------------------------------------------------------------------
// E. Section Priority Ordering
// ---------------------------------------------------------------------------

section('E. Section Priority Ordering');

{
  // Pass sections in reverse priority order: Profile (7), Habits (6), Tasks (3), Statistics (1)
  const reversedInput: ContextSectionInput[] = [
    sampleProfileSection,
    sampleHabitsSection,
    sampleTasksSection,
    sampleStatsSection,
  ];

  const summary = truncateContext(reversedInput, { maxChars: DEFAULT_SOFT_CHARACTER_LIMIT });

  const statsIndex = summary.formattedContext.indexOf('### DETERMINISTIC STATISTICS');
  const tasksIndex = summary.formattedContext.indexOf('### CONFIRMED RELEVANT TASKS');
  const habitsIndex = summary.formattedContext.indexOf('### CONFIRMED HABITS & CONSISTENCY');
  const profileIndex = summary.formattedContext.indexOf('### PERSONAL WORKING PROFILE');

  assert(statsIndex !== -1, 'E1: statistics present');
  assert(tasksIndex !== -1, 'E2: tasks present');
  assert(habitsIndex !== -1, 'E3: habits present');
  assert(profileIndex !== -1, 'E4: profile present');

  assert(statsIndex < tasksIndex, 'E5: statistics precedes tasks in output');
  assert(tasksIndex < habitsIndex, 'E6: tasks precedes habits in output');
  assert(habitsIndex < profileIndex, 'E7: habits precedes profile in output');
}

// ---------------------------------------------------------------------------
// F. Multiple Sections Competing for Space
// ---------------------------------------------------------------------------

section('F. Multiple Sections Competing for Space');

{
  const manyTasksSection: ContextSectionInput = {
    type: 'tasks',
    records: Array.from({ length: 15 }, (_, i) => ({
      id: `task-${i + 1}`,
      content: `- [ID: task-${i + 1}] "Task number ${i + 1} with realistic character length" | Status: PENDING`,
    })),
  };

  const projectsSection: ContextSectionInput = {
    type: 'projects',
    records: [
      { id: 'proj-1', content: '- [ID: proj-1] "High value project A"' },
      { id: 'proj-2', content: '- [ID: proj-2] "High value project B"' },
    ],
  };

  const habitsSection: ContextSectionInput = {
    type: 'habits',
    records: [
      { id: 'habit-1', content: '- "Daily Meditation" | Streak: 10' },
      { id: 'habit-2', content: '- "Gym workout" | Streak: 4' },
    ],
  };

  // Intermediate budget: 900 chars
  const summary = truncateContext([sampleStatsSection, sampleScopeSection, manyTasksSection, projectsSection, habitsSection], { maxChars: 900 });

  assert(summary.isTruncated, 'F1: context was truncated');
  assert(summary.totalChars <= 900, 'F2: totalChars within 900 limit');

  // Verify task truncation disclosure format
  assert(summary.formattedContext.includes('additional task(s) omitted'), 'F3: task omission line appended');
}

// ---------------------------------------------------------------------------
// G. Omission Disclosure Lines & Counts
// ---------------------------------------------------------------------------

section('G. Omission Disclosure Lines & Counts');

{
  const input = [sampleStatsSection, sampleTasksSection];
  const summary = truncateContext(input, { maxChars: 380 });

  assert(summary.totalRecordsAvailable === 4, 'G1: totalRecordsAvailable = 4');
  assert(summary.totalRecordsIncluded < 4, 'G2: some records omitted');
  assertEqual(
    summary.totalRecordsIncluded + summary.totalRecordsOmitted,
    summary.totalRecordsAvailable,
    'G3: included + omitted = available'
  );
  assert(summary.disclosures.length > 0, 'G4: disclosure lines recorded in summary');
}

// ---------------------------------------------------------------------------
// H. Essential Metadata Exceeding Limit
// ---------------------------------------------------------------------------

section('H. Essential Metadata Exceeding Limit');

{
  // Very tiny limit: 50 characters (envelope + stats alone is ~150 chars)
  const tinyLimit = 50;
  const summary = truncateContext([sampleStatsSection, sampleScopeSection], { maxChars: tinyLimit });

  assert(summary.essentialMetadataExceededLimit, 'H1: essentialMetadataExceededLimit is true');
  assert(summary.isTruncated, 'H2: isTruncated is true');
  assert(summary.formattedContext.includes('WARNING: Essential metadata alone exceeds'), 'H3: explicit warning rendered in context');
  assert(summary.formattedContext.includes('DETERMINISTIC STATISTICS'), 'H4: essential statistics still preserved (not silently wiped)');
}

// ---------------------------------------------------------------------------
// I. Duplicate Record Deduplication
// ---------------------------------------------------------------------------

section('I. Duplicate Record Deduplication');

{
  const sectionWithDups: ContextSectionInput = {
    type: 'tasks',
    records: [
      { id: 'dup-1', content: '- [ID: dup-1] "Duplicate task"' },
      { id: 'dup-1', content: '- [ID: dup-1] "Duplicate task with same ID"' }, // duplicate ID -> deduplicated
      { id: 'diff-id', content: '- "Same task content but different ID"' },     // distinct ID -> PRESERVED!
      { content: '- "Task with no ID identical content"' },
      { content: '- "Task with no ID identical content"' },                     // no ID, same content -> deduplicated
    ],
  };

  const summary = truncateContext([sectionWithDups], { maxChars: 1000 });

  // Out of 5 records:
  // - dup-1 (first) kept, dup-1 (second) dropped (same ID)
  // - diff-id kept (distinct ID preserved even if content matches another)
  // - no ID (first) kept, no ID (second) dropped (same content)
  // Total unique: 3
  assertEqual(summary.totalRecordsAvailable, 3, 'I1: records deduplicated per ID and content rules');
  assertEqual(summary.totalRecordsIncluded, 3, 'I2: all 3 unique records included');
}

// ---------------------------------------------------------------------------
// J. Empty Context & Empty Sections
// ---------------------------------------------------------------------------

section('J. Empty Context & Empty Sections');

{
  // J1: Completely empty context array
  const emptySummary = truncateContext([]);
  assertEqual(emptySummary.totalRecordsAvailable, 0, 'J1a: empty context available = 0');
  assertEqual(emptySummary.totalRecordsIncluded, 0, 'J1b: empty context included = 0');
  assert(!emptySummary.isTruncated, 'J1c: empty context not truncated');
  assert(emptySummary.formattedContext.includes('=== END CONTEXT ==='), 'J1d: valid envelope generated');

  // J2: Empty section (records: [])
  const emptySection: ContextSectionInput = {
    type: 'tasks',
    records: [],
  };
  const summaryWithEmpty = truncateContext([emptySection]);
  assertEqual(summaryWithEmpty.totalRecordsAvailable, 0, 'J2: empty section safely processed');
}

// ---------------------------------------------------------------------------
// K. Input Immutability
// ---------------------------------------------------------------------------

section('K. Input Immutability');

{
  const rec1 = { id: 'r1', content: '- Task 1' };
  const rec2 = { id: 'r2', content: '- Task 2' };
  const sectionInput: ContextSectionInput = {
    type: 'tasks',
    records: [rec1, rec2],
  };
  const inputArray = [sectionInput];

  // Freeze all inputs to guarantee no mutation occurs
  Object.freeze(rec1);
  Object.freeze(rec2);
  Object.freeze(sectionInput.records);
  Object.freeze(sectionInput);
  Object.freeze(inputArray);

  const summary = truncateContext(inputArray, { maxChars: 1000 });
  assertEqual(summary.totalRecordsIncluded, 2, 'K1: frozen input successfully processed without mutation');
}

// ---------------------------------------------------------------------------
// L. Deterministic Output Across Repeated Calls
// ---------------------------------------------------------------------------

section('L. Deterministic Output Across Repeated Calls');

{
  const input = [sampleStatsSection, sampleScopeSection, sampleTasksSection];
  const run1 = truncateContext(input, { maxChars: 500 });
  const run2 = truncateContext(input, { maxChars: 500 });

  assertEqual(run1.formattedContext, run2.formattedContext, 'L1: output strings are byte-for-byte identical');
  assertEqual(run1.totalChars, run2.totalChars, 'L2: totalChars identical');
  assertEqual(run1.totalRecordsIncluded, run2.totalRecordsIncluded, 'L3: records included identical');
  assertEqual(run1.totalRecordsOmitted, run2.totalRecordsOmitted, 'L4: records omitted identical');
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
