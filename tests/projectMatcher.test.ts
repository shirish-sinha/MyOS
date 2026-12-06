/**
 * Unit Test Suite for Project Matcher & Intent Classification (Phase 6.3.3.3.2.1)
 *
 * Verifies all matching requirements using isolated test data:
 * 1. Exact project name match
 * 2. Case-insensitive matching
 * 3. Unambiguous partial project name matching
 * 4. Project names with spaces and punctuation
 * 5. Ambiguous partial matches (multiple candidates)
 * 6. Very short fragments (< 3 characters)
 * 7. Two projects with identical normalized names (ambiguous)
 * 8. Empty or whitespace-only queries
 * 9. Exact unique match takes precedence over partial candidates
 * 10. Explicit trigger extraction ("tasks for", "which tasks belong to", etc.)
 * 11. Project prefix stripping ("Project Alpha" -> "Alpha")
 * 12. Non-project queries are NOT classified as project-specific ("Help me work on my assignments", etc.)
 */

import {
  normalize,
  findMatchingProjects,
  extractProjectNameFromQuery,
  detectProjectIntent,
} from '../src/services/projectMatcher';
import type { Project } from '../src/types';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`FAIL: ${message}`);
  }
}

const mockProjects: Project[] = [
  {
    id: 'proj-1',
    title: 'SurplusLink',
    category: 'Engineering',
    progress: 40,
    totalTasks: 5,
    completedTasks: 2,
    dueDate: '2026-12-01',
    status: 'active',
  },
  {
    id: 'proj-2',
    title: 'SevaSathi',
    category: 'Social Impact',
    progress: 75,
    totalTasks: 8,
    completedTasks: 6,
    dueDate: '2026-11-30',
    status: 'active',
  },
  {
    id: 'proj-3',
    title: 'Project Alpha',
    category: 'Research',
    progress: 10,
    totalTasks: 3,
    completedTasks: 0,
    dueDate: '2026-12-15',
    status: 'active',
  },
  {
    id: 'proj-4',
    title: 'Project Beta: Redesign (v2)',
    category: 'Design',
    progress: 90,
    totalTasks: 10,
    completedTasks: 9,
    dueDate: '2026-11-20',
    status: 'active',
  },
  {
    id: 'proj-5',
    title: 'Alpha',
    category: 'Core',
    progress: 50,
    totalTasks: 2,
    completedTasks: 1,
    dueDate: '2026-12-31',
    status: 'active',
  },
];

console.log('================================================================');
console.log('PROJECT MATCHER & INTENT DETECTION TEST SUITE (PHASE 6.3.3.3.2.1)');
console.log('================================================================\n');

let passCount = 0;

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`✓ PASS: ${name}`);
    passCount++;
  } catch (err: any) {
    console.error(`✗ FAIL: ${name}\n  Error: ${err.message}`);
    process.exitCode = 1;
  }
}

// 1. Exact matching
test('Exact project matching', () => {
  const res = findMatchingProjects('SurplusLink', mockProjects);
  assert(res.kind === 'exact', `Expected exact match, got ${res.kind}`);
  assert(res.matches.length === 1, `Expected 1 match, got ${res.matches.length}`);
  assert(res.matches[0].id === 'proj-1', `Expected proj-1, got ${res.matches[0].id}`);
});

// 2. Case-insensitive matching
test('Case-insensitive matching', () => {
  const res1 = findMatchingProjects('surpluslink', mockProjects);
  assert(res1.kind === 'exact', `Expected exact match for surpluslink, got ${res1.kind}`);
  assert(res1.matches[0].id === 'proj-1', 'ID mismatch');

  const res2 = findMatchingProjects('SEVASATHI', mockProjects);
  assert(res2.kind === 'exact', `Expected exact match for SEVASATHI, got ${res2.kind}`);
  assert(res2.matches[0].id === 'proj-2', 'ID mismatch');
});

// 3. Unambiguous partial matching
test('Unambiguous partial matching', () => {
  const res = findMatchingProjects('Seva', mockProjects);
  assert(res.kind === 'partial', `Expected partial match for "Seva", got ${res.kind}`);
  assert(res.matches.length === 1, 'Expected 1 candidate');
  assert(res.matches[0].id === 'proj-2', 'ID mismatch');
});

// 4. Punctuation and spaces tolerance
test('Punctuation and spaces tolerance in project names', () => {
  // Target: "Project Beta: Redesign (v2)"
  const res1 = findMatchingProjects('Project Beta Redesign v2', mockProjects);
  assert(res1.kind === 'exact', `Expected exact match without punctuation, got ${res1.kind}`);
  assert(res1.matches[0].id === 'proj-4', 'ID mismatch');

  const res2 = findMatchingProjects('project-beta-redesign', mockProjects);
  assert(res2.kind === 'partial', `Expected partial match with hyphens, got ${res2.kind}`);
  assert(res2.matches[0].id === 'proj-4', 'ID mismatch');
});

// 5. Ambiguous partial matching
test('Ambiguous partial matching returns all candidates without guessing', () => {
  // Query "Project" matches "Project Alpha" and "Project Beta: Redesign (v2)"
  const res = findMatchingProjects('Project', mockProjects);
  assert(res.kind === 'ambiguous', `Expected ambiguous for "Project", got ${res.kind}`);
  assert(res.matches.length >= 2, `Expected at least 2 matches, got ${res.matches.length}`);
});

// 6. Very short fragments (< 3 characters) are rejected as partial matches
test('Short fragments (< 3 chars) do not match partially', () => {
  const res = findMatchingProjects('p', mockProjects);
  assert(res.kind === 'none', `Expected none for single char fragment, got ${res.kind}`);
  assert(res.matches.length === 0, 'Expected 0 matches');

  const res2 = findMatchingProjects('pr', mockProjects);
  assert(res2.kind === 'none', `Expected none for 2-char fragment, got ${res2.kind}`);
  assert(res2.matches.length === 0, 'Expected 0 matches');
});

// 7. Duplicate / identical normalized titles return ambiguous
test('Two projects with identical normalized names return ambiguous', () => {
  const duplicateProjects: Project[] = [
    { ...mockProjects[0], id: 'proj-a', title: 'Gamma Project' },
    { ...mockProjects[1], id: 'proj-b', title: 'gamma-project' },
  ];
  const res = findMatchingProjects('Gamma Project', duplicateProjects);
  assert(res.kind === 'ambiguous', `Expected ambiguous for duplicate titles, got ${res.kind}`);
  assert(res.matches.length === 2, 'Expected 2 matches');
});

// 8. Empty or whitespace-only queries
test('Empty or whitespace-only queries return none', () => {
  assert(findMatchingProjects('', mockProjects).kind === 'none', 'Empty string must return none');
  assert(findMatchingProjects('   ', mockProjects).kind === 'none', 'Whitespace must return none');
  assert(findMatchingProjects('  \t\n  ', mockProjects).kind === 'none', 'Whitespace must return none');
});

// 9. Exact unique match takes precedence over partial candidates
test('Exact unique match takes precedence over partial candidates', () => {
  // mockProjects has both "Alpha" (proj-5) and "Project Alpha" (proj-3)
  // Query "Alpha" exactly equals "Alpha"
  const res = findMatchingProjects('Alpha', mockProjects);
  assert(res.kind === 'exact', `Expected exact match for "Alpha", got ${res.kind}`);
  assert(res.matches.length === 1, 'Expected 1 exact match');
  assert(res.matches[0].id === 'proj-5', `Expected proj-5, got ${res.matches[0].id}`);
});

// 10. Explicit trigger extraction
test('Trigger extraction for project targets', () => {
  assert(
    extractProjectNameFromQuery('Show me tasks for SurplusLink.') === 'SurplusLink',
    'Failed to extract from "Show me tasks for SurplusLink."'
  );
  assert(
    extractProjectNameFromQuery('Which tasks belong to Project ThatDoesNotExist?') === 'ThatDoesNotExist',
    'Failed to extract from "Which tasks belong to Project ThatDoesNotExist?"'
  );
  assert(
    extractProjectNameFromQuery('Show me the remaining work for Nonexistent') === 'Nonexistent',
    'Failed to extract from "Show me the remaining work for Nonexistent"'
  );
  assert(
    extractProjectNameFromQuery('What work remains in SevaSathi?') === 'SevaSathi',
    'Failed to extract from "What work remains in SevaSathi?"'
  );
});

// 11. Project prefix stripping
test('Project prefix stripping when searching', () => {
  // Query: "Project SurplusLink" when title in DB is "SurplusLink"
  const res = findMatchingProjects('Project SurplusLink', mockProjects);
  assert(res.kind === 'exact', `Expected exact match via prefix stripping, got ${res.kind}`);
  assert(res.matches[0].id === 'proj-1', 'ID mismatch');
});

// 12. Non-project queries are NOT classified as project-specific
test('Non-project queries are NOT classified as project-specific', () => {
  const q1 = detectProjectIntent('Help me work on my assignments.', mockProjects);
  assert(!q1.isProjectSpecific, 'Should not treat "work on assignments" as project-specific');

  const q2 = detectProjectIntent('What should I work on next?', mockProjects);
  assert(!q2.isProjectSpecific, 'Should not treat "work on next" as project-specific');

  const q3 = detectProjectIntent('Help me plan my active projects.', mockProjects);
  assert(!q3.isProjectSpecific, 'Should not treat "active projects" overview as single project-specific');
});

// 13. Project-specific queries with existing projects
test('Project-specific queries with existing projects resolve correctly', () => {
  const q1 = detectProjectIntent('Show me tasks for SurplusLink.', mockProjects);
  assert(q1.isProjectSpecific, 'Should be project-specific');
  assert(q1.matchResult.kind === 'exact', 'Should be exact match');
  assert(q1.matchResult.matches[0].id === 'proj-1', 'Should match SurplusLink');

  const q2 = detectProjectIntent('What work remains in SevaSathi?', mockProjects);
  assert(q2.isProjectSpecific, 'Should be project-specific');
  assert(q2.matchResult.kind === 'exact', 'Should be exact match');
  assert(q2.matchResult.matches[0].id === 'proj-2', 'Should match SevaSathi');
});

// 14. Project-specific queries with nonexistent projects return isProjectSpecific=true and kind=none
test('Project-specific queries with nonexistent projects return kind=none', () => {
  const q1 = detectProjectIntent('Show me tasks for UnknownProject.', mockProjects);
  assert(q1.isProjectSpecific, 'Should recognize project intent');
  assert(q1.matchResult.kind === 'none', `Expected none, got ${q1.matchResult.kind}`);
  assert(q1.targetName === 'UnknownProject', `Expected target UnknownProject, got ${q1.targetName}`);

  const q2 = detectProjectIntent('Which tasks belong to Project ThatDoesNotExist?', mockProjects);
  assert(q2.isProjectSpecific, 'Should recognize project intent');
  assert(q2.matchResult.kind === 'none', `Expected none, got ${q2.matchResult.kind}`);

  const q3 = detectProjectIntent('Show me the remaining work for Nonexistent.', mockProjects);
  assert(q3.isProjectSpecific, 'Should recognize project intent');
  assert(q3.matchResult.kind === 'none', `Expected none, got ${q3.matchResult.kind}`);
});

// 15. Stage 7.5.2: Phrasing regressions & intent distinctions
test('Stage 7.5.2: General planning queries must NEVER trigger project intent', () => {
  const generalQueries = [
    'What should I work on next?',
    'Help me plan my active projects.',
    'What are my pending tasks?',
    'Give me a weekly review.',
    'What is my workload?',
    'Review my day',
    'Review my pending tasks',
    'Review my working schedule',
  ];

  for (const q of generalQueries) {
    const res = detectProjectIntent(q, mockProjects);
    assert(!res.isProjectSpecific, `Query "${q}" must NOT be project-specific, got target: ${res.targetName}`);
    assert(res.matchResult.kind === 'none', `Query "${q}" match kind must be none`);
  }
});

test('Stage 7.5.2: "Work on in" and "Work in" phrasings for both existing and unknown projects', () => {
  // Existing project: SurplusLink
  const q1 = detectProjectIntent('What should I work on in SurplusLink?', mockProjects);
  assert(q1.isProjectSpecific, 'Should recognize SurplusLink');
  assert(q1.matchResult.kind === 'exact', 'Should match SurplusLink exactly');
  assert(q1.matchResult.matches[0].id === 'proj-1', 'ID mismatch');

  const q2 = detectProjectIntent('Work on in SurplusLink', mockProjects);
  assert(q2.isProjectSpecific, 'Should recognize SurplusLink');
  assert(q2.matchResult.kind === 'exact', 'Should match SurplusLink');

  const q3 = detectProjectIntent('Work in SurplusLink', mockProjects);
  assert(q3.isProjectSpecific, 'Should recognize SurplusLink');
  assert(q3.matchResult.kind === 'exact', 'Should match SurplusLink');

  const q4 = detectProjectIntent('Work in project SurplusLink', mockProjects);
  assert(q4.isProjectSpecific, 'Should recognize SurplusLink');
  assert(q4.matchResult.kind === 'exact', 'Should match SurplusLink');

  // Unknown project: UnknownProject
  const q5 = detectProjectIntent('What should I work on in UnknownProject?', mockProjects);
  assert(q5.isProjectSpecific, 'Should recognize UnknownProject intent');
  assert(q5.matchResult.kind === 'none', 'Unknown project must have kind: none');
  assert(q5.targetName === 'UnknownProject', `Expected target UnknownProject, got ${q5.targetName}`);

  const q6 = detectProjectIntent('Work on in UnknownProject', mockProjects);
  assert(q6.isProjectSpecific, 'Should recognize UnknownProject intent');
  assert(q6.matchResult.kind === 'none', 'Unknown project must have kind: none');
  assert(q6.targetName === 'UnknownProject', `Expected target UnknownProject, got ${q6.targetName}`);

  const q7 = detectProjectIntent('Work in UnknownProject', mockProjects);
  assert(q7.isProjectSpecific, 'Should recognize UnknownProject intent');
  assert(q7.matchResult.kind === 'none', 'Unknown project must have kind: none');

  const q8 = detectProjectIntent('Work in project UnknownProject', mockProjects);
  assert(q8.isProjectSpecific, 'Should recognize UnknownProject intent');
  assert(q8.matchResult.kind === 'none', 'Unknown project must have kind: none');
});

test('Stage 7.5.2: Review, Overview, and Check phrasings', () => {
  // Trailing project with existing name
  const q1 = detectProjectIntent('Review my SurplusLink project.', mockProjects);
  assert(q1.isProjectSpecific, 'Should recognize SurplusLink');
  assert(q1.matchResult.kind === 'exact', 'Should match SurplusLink exactly');
  assert(q1.targetName === 'SurplusLink', `Expected SurplusLink, got ${q1.targetName}`);

  const q2 = detectProjectIntent('Check my SurplusLink project', mockProjects);
  assert(q2.isProjectSpecific, 'Should recognize SurplusLink');
  assert(q2.matchResult.kind === 'exact', 'Should match SurplusLink');

  const q3 = detectProjectIntent('Overview of SurplusLink.', mockProjects);
  assert(q3.isProjectSpecific, 'Should recognize SurplusLink');
  assert(q3.matchResult.kind === 'exact', 'Should match SurplusLink');

  const q4 = detectProjectIntent('Review SurplusLink', mockProjects);
  assert(q4.isProjectSpecific, 'Should recognize SurplusLink');
  assert(q4.matchResult.kind === 'exact', 'Should match SurplusLink');

  // Trailing project with unknown name
  const q5 = detectProjectIntent('Review my UnknownProject project.', mockProjects);
  assert(q5.isProjectSpecific, 'Should recognize UnknownProject intent');
  assert(q5.matchResult.kind === 'none', 'Unknown project must have kind: none');
  assert(q5.targetName === 'UnknownProject', `Expected target UnknownProject, got ${q5.targetName}`);

  const q6 = detectProjectIntent('Check my UnknownProject project', mockProjects);
  assert(q6.isProjectSpecific, 'Should recognize UnknownProject intent');
  assert(q6.matchResult.kind === 'none', 'Unknown project must have kind: none');

  const q7 = detectProjectIntent('Overview of UnknownProject', mockProjects);
  assert(q7.isProjectSpecific, 'Should recognize UnknownProject intent');
  assert(q7.matchResult.kind === 'none', 'Unknown project must have kind: none');
});

test('Stage 7.5.2: Show tasks for phrasing and ambiguous matching', () => {
  const q1 = detectProjectIntent('Show tasks for SurplusLink', mockProjects);
  assert(q1.isProjectSpecific, 'Should recognize SurplusLink');
  assert(q1.matchResult.kind === 'exact', 'Should match SurplusLink exactly');

  // "Show tasks for Project." matches Project Alpha & Project Beta -> ambiguous
  const q2 = detectProjectIntent('Show tasks for Project.', mockProjects);
  assert(q2.isProjectSpecific, 'Should recognize project intent');
  assert(q2.matchResult.kind === 'ambiguous', `Expected ambiguous, got ${q2.matchResult.kind}`);
  assert(q2.matchResult.matches.length >= 2, 'Should match both Project Alpha and Project Beta');
});

console.log(`\n================================================================`);
console.log(`PROJECT MATCHER TESTS COMPLETE: ${passCount} PASSED`);
console.log(`================================================================\n`);
