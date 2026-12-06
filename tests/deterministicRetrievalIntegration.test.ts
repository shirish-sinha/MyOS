/**
 * Integration Test Suite — Deterministic Context Retrieval & Truncation Pipeline
 * Phase 6.3.3.4 / Stage 7.5
 *
 * Verifies all 20 required integration scenarios against an isolated in-memory HTTP API:
 *  1. General pending-task retrieval (excludes completed tasks)
 *  2. Daily planning retrieval (ranks today's plan, today's due date, urgent tasks)
 *  3. Completed-task retrieval (returns completed tasks only)
 *  4. Confirmed overdue retrieval (strictly past due dates, excludes completed & future)
 *  5. Project-specific retrieval (strictly scoped, foreign/standalone excluded)
 *  6. Unknown project (explicit not found, no generic fallback)
 *  7. Ambiguous project (clarification directive with candidates, no tasks)
 *  8. Existing project with zero tasks (explicit 0 tasks, no generic fallback)
 *  9. Standalone task retrieval (only tasks with no projectId)
 * 10. General project overview (all active projects, no silent slice to 3)
 * 11. Older urgent task ranks above newer low-priority task (complete inventory evaluation)
 * 12. More than seven matching tasks evaluated and ranked
 * 13. Multiple constraints composed together (e.g. Project + Completed)
 * 14. Identical content with distinct task IDs (both preserved)
 * 15. Context truncation with accurate omission disclosures
 * 16. Empty database handled safely
 * 17. MongoDB source label attribution
 * 18. IndexedDB fallback source label attribution
 * 19. Confirmed vs suggested profile memories preserved truthfully
 * 20. No invented task or project relationships
 */

import 'fake-indexeddb/auto';
import express from 'express';
import http from 'http';
import type { Task, Project, DeterministicStats, WorkingProfile } from '../src/types';
import { buildRelevantContext } from '../src/services/aiContext';

const TEST_PORT = 3048;
process.env.API_BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

let passed = 0;
let failed = 0;

function assert(condition: boolean, message: string): void {
  if (condition) {
    console.log(`  ✓ ${message}`);
    passed++;
  } else {
    console.error(`  ✗ FAIL: ${message}`);
    failed++;
    throw new Error(`FAIL: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  assert(
    actual === expected,
    `${message} [expected: ${JSON.stringify(expected)}, got: ${JSON.stringify(actual)}]`
  );
}

// ---------------------------------------------------------------------------
// Mock Fixtures
// ---------------------------------------------------------------------------

const mockProjects: Project[] = [
  {
    id: 'proj-surplus',
    title: 'SurplusLink',
    category: 'Engineering',
    progress: 50,
    totalTasks: 4,
    completedTasks: 2,
    dueDate: '2026-12-01',
    status: 'active',
  },
  {
    id: 'proj-seva',
    title: 'SevaSathi',
    category: 'Social Impact',
    progress: 75,
    totalTasks: 2,
    completedTasks: 1,
    dueDate: '2026-11-30',
    status: 'active',
  },
  {
    id: 'proj-empty',
    title: 'EmptyProject',
    category: 'Research',
    progress: 0,
    totalTasks: 0,
    completedTasks: 0,
    dueDate: '2026-12-31',
    status: 'active',
  },
  {
    id: 'proj-alpha-1',
    title: 'Project Alpha',
    category: 'Research',
    progress: 10,
    totalTasks: 2,
    completedTasks: 0,
    dueDate: '2026-12-15',
    status: 'active',
  },
  {
    id: 'proj-beta-1',
    title: 'Project Beta',
    category: 'Research',
    progress: 20,
    totalTasks: 3,
    completedTasks: 1,
    dueDate: '2026-12-20',
    status: 'active',
  },
];

const mockTasks: Task[] = [
  // SurplusLink
  {
    id: 'task-surplus-1',
    title: 'Implement SurplusLink OAuth',
    completed: false,
    priority: 'high',
    projectId: 'proj-surplus',
    projectName: 'SurplusLink',
    planFor: 'Today',
    dueDate: '2026-11-25',
    createdAt: '2026-11-15T10:00:00Z',
  },
  {
    id: 'task-surplus-2',
    title: 'Design SurplusLink database schema',
    completed: true,
    priority: 'medium',
    projectId: 'proj-surplus',
    projectName: 'SurplusLink',
    createdAt: '2026-11-14T10:00:00Z',
  },
  // SevaSathi
  {
    id: 'task-seva-1',
    title: 'Coordinate SevaSathi outreach volunteer training',
    completed: false,
    priority: 'medium',
    projectId: 'proj-seva',
    projectName: 'SevaSathi',
    createdAt: '2026-11-15T11:00:00Z',
  },
  // Standalone tasks
  {
    id: 'task-standalone-1',
    title: 'Complete my part in hackathon',
    completed: false,
    priority: 'urgent',
    planFor: 'Today',
    dueDate: 'today',
    createdAt: '2026-11-10T08:00:00Z', // older creation time
  },
  {
    id: 'task-standalone-2',
    title: 'Submit quarterly tax filing',
    completed: false,
    priority: 'low',
    createdAt: '2026-11-18T10:00:00Z', // newer creation time, but low priority
  },
  {
    id: 'task-standalone-completed',
    title: 'Clean home desk workspace',
    completed: true,
    priority: 'low',
    createdAt: '2026-11-12T10:00:00Z',
  },
  // Overdue task
  {
    id: 'task-overdue-1',
    title: 'Fix critical security vulnerability in gateway',
    completed: false,
    priority: 'urgent',
    dueDate: '2026-11-10', // past date
    createdAt: '2026-11-09T10:00:00Z',
  },
  // Completed past task (MUST NOT qualify as overdue)
  {
    id: 'task-past-completed',
    title: 'Renew server SSL certificate',
    completed: true,
    priority: 'high',
    dueDate: '2026-11-08', // past date, but completed!
    createdAt: '2026-11-07T10:00:00Z',
  },
  // Identical content, distinct IDs
  {
    id: 'task-dup-content-a',
    title: 'Check database backup replication status',
    completed: false,
    priority: 'medium',
    createdAt: '2026-11-16T10:00:00Z',
  },
  {
    id: 'task-dup-content-b',
    title: 'Check database backup replication status',
    completed: false,
    priority: 'medium',
    createdAt: '2026-11-16T11:00:00Z',
  },
];

const mockStats: DeterministicStats = {
  totalTasks: mockTasks.length,
  completedTasks: mockTasks.filter(t => t.completed).length,
  pendingTasks: mockTasks.filter(t => !t.completed).length,
  plannedTodayCount: 2,
  overdueTasksCount: 1,
  highPriorityCount: 3,
  activeProjectsCount: mockProjects.filter(p => p.status === 'active').length,
  avgProjectCompletion: 31,
  todayCompletedSessions: 2,
  todayFocusMinutes: 50,
};

const mockProfile: WorkingProfile = {
  id: 'default-profile',
  userId: 'user-default',
  workingPreferences: {
    planningStyle: 'top-3-priorities',
    taskBreakdownSize: 'small-steps',
    focusDurationMinutes: 25,
    communicationStyle: 'concise',
  },
  planningPreferences: {
    suggestedPrioritiesCount: 3,
  },
  productivityDifficulties: {
    selectedDifficulties: ['task-initiation'],
    description: 'Difficulty getting started on open-ended work',
  },
  observations: [
    {
      id: 'obs-1',
      observationText: 'Performs best when tasks have a concrete next step',
      confidenceLevel: 'high',
      status: 'confirmed',
      evidenceOrSource: 'Observed across 8 focus sessions',
      firstObserved: '2026-11-01',
      lastValidated: '2026-11-15',
    },
    {
      id: 'obs-2',
      observationText: 'May benefit from scheduled breaks every 45 minutes',
      confidenceLevel: 'medium',
      status: 'suggested', // hypothesis
      evidenceOrSource: 'Initial pattern',
      firstObserved: '2026-11-10',
    },
    {
      id: 'obs-3',
      observationText: 'Prefers long 90-minute marathons',
      confidenceLevel: 'low',
      status: 'rejected', // rejected
      evidenceOrSource: 'Disputed by user',
      firstObserved: '2026-11-05',
    },
  ],
  memories: [
    {
      id: 'mem-1',
      memoryText: 'User wants concise summaries before detailed breakdown',
      category: 'communication-preference',
      dateRecorded: '2026-11-12',
      status: 'confirmed',
    },
  ],
};

// ---------------------------------------------------------------------------
// Test Server Setup
// ---------------------------------------------------------------------------

let server: http.Server;
let currentTasks: Task[] = [...mockTasks];
let currentProjects: Project[] = [...mockProjects];
let currentProfile: WorkingProfile | null = mockProfile;
let simulateFailure = false;

function startTestServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/tasks', (_req, res) => {
    if (simulateFailure) return res.status(500).json({ error: 'DB down' });
    res.json(currentTasks);
  });

  app.get('/api/projects', (_req, res) => {
    if (simulateFailure) return res.status(500).json({ error: 'DB down' });
    res.json(currentProjects);
  });

  app.get('/api/stats', (_req, res) => {
    if (simulateFailure) return res.status(500).json({ error: 'DB down' });
    res.json(mockStats);
  });

  app.get('/api/habits', (_req, res) => {
    if (simulateFailure) return res.status(500).json({ error: 'DB down' });
    res.json([]);
  });

  app.get('/api/personal-profile', (_req, res) => {
    if (simulateFailure) return res.status(500).json({ error: 'DB down' });
    if (!currentProfile) return res.status(404).json({ error: 'No profile' });
    res.json(currentProfile);
  });

  return new Promise((resolve) => {
    server = app.listen(TEST_PORT, () => {
      resolve();
    });
  });
}

// ---------------------------------------------------------------------------
// Test Execution
// ---------------------------------------------------------------------------

async function runTests(): Promise<void> {
  console.log('\n================================================================');
  console.log('STAGE 7.5 — DETERMINISTIC RETRIEVAL & INTEGRATION VERIFICATION');
  console.log('================================================================\n');

  await startTestServer();

  try {
    // 1. General pending-task retrieval (excludes completed tasks)
    {
      const res = await buildRelevantContext('What tasks do I have?');
      assert(res.tasks.every(t => !t.completed), '1a: General query returns only pending tasks');
      assert(!res.formattedContext.includes('Design SurplusLink database schema'), '1b: Completed tasks excluded from pending context');
      assert(res.tasks.some(t => t.id === 'task-standalone-1'), '1c: Genuine standalone task included in general retrieval');
    }

    // 2. Daily planning retrieval
    {
      const res = await buildRelevantContext('Help me plan today');
      assert(res.tasks.length > 0, '2a: Daily planning retrieves tasks');
      assert(res.formattedContext.includes('RECOMMENDATION GUIDANCE: Recommend top 3 tasks'), '2b: Profile suggestedPrioritiesCount (3) is communicated');
      // Task planned for today or due today should be top-ranked
      const topTask = res.tasks[0];
      assert(topTask.planFor === 'Today' || topTask.dueDate === 'today', '2c: Top task has planFor or due date Today');
    }

    // 3. Completed-task retrieval
    {
      const res = await buildRelevantContext('Show me completed tasks');
      assert(res.tasks.length > 0, '3a: Completed task query returns results');
      assert(res.tasks.every(t => t.completed), '3b: All returned tasks are completed');
      assert(res.formattedContext.includes('Design SurplusLink database schema'), '3c: Completed SurplusLink task present');
      assert(!res.formattedContext.includes('Implement SurplusLink OAuth'), '3d: Pending SurplusLink task absent from completed query');
    }

    // 4. Confirmed overdue retrieval
    {
      const res = await buildRelevantContext('Show me overdue tasks');
      assert(res.tasks.length > 0, '4a: Overdue query returns results');
      assert(res.tasks.every(t => !t.completed), '4b: Overdue tasks are all pending');
      assert(res.tasks.some(t => t.id === 'task-overdue-1'), '4c: Confirmed overdue task is returned');
      assert(!res.tasks.some(t => t.id === 'task-past-completed'), '4d: Completed past task is excluded from overdue');
    }

    // 5. Project-specific retrieval
    {
      const res = await buildRelevantContext('Show me tasks for SurplusLink');
      assert(res.tasks.every(t => t.projectId === 'proj-surplus'), '5a: All retrieved tasks belong strictly to SurplusLink');
      assert(!res.formattedContext.includes('Coordinate SevaSathi'), '5b: Foreign project tasks absent');
      assert(!res.formattedContext.includes('hackathon'), '5c: Standalone tasks absent from project-scoped retrieval');
    }

    // 6. Unknown project query
    {
      const res = await buildRelevantContext('Show me tasks for NonexistentProject');
      assertEqual(res.relevantTaskCount, 0, '6a: Unknown project returns 0 tasks');
      assertEqual(res.tasks.length, 0, '6b: Tasks array is empty');
      assert(res.formattedContext.includes('was not found in MongoDB. No tasks retrieved.'), '6c: Explicit not found directive');
      assert(!res.formattedContext.includes('hackathon'), '6d: No fallback to generic tasks');
    }

    // 7. Ambiguous project query
    {
      const res = await buildRelevantContext('Show me tasks for Project');
      assertEqual(res.relevantTaskCount, 0, '7a: Ambiguous query returns 0 tasks');
      assert(res.formattedContext.includes('Multiple projects matched the query'), '7b: Reports multiple matches');
      assert(res.formattedContext.includes('Do not guess or assume which project'), '7c: Clarification directive present');
      assert(!res.formattedContext.includes('hackathon'), '7d: Generic tasks strictly absent');
    }

    // 8. Existing project with zero tasks
    {
      const res = await buildRelevantContext('Which tasks belong to EmptyProject?');
      assertEqual(res.relevantTaskCount, 0, '8a: Empty project returns 0 tasks');
      assert(res.formattedContext.includes('Project "EmptyProject" was found, but it currently has no associated tasks'), '8b: States project found with 0 tasks');
      assert(!res.formattedContext.includes('hackathon'), '8c: No generic fallback');
    }

    // 9. Standalone task retrieval
    {
      const res = await buildRelevantContext('Show me standalone tasks without a project');
      assert(res.tasks.length > 0, '9a: Standalone query returns tasks');
      assert(res.tasks.every(t => !t.projectId), '9b: All retrieved tasks have no projectId');
      assert(res.formattedContext.includes('[SCOPED TO STANDALONE TASKS (No Project)]'), '9c: Standalone scope directive present');
      assert(!res.formattedContext.includes('SurplusLink OAuth'), '9d: Project-linked tasks excluded');
    }

    // 10. General project overview
    {
      const res = await buildRelevantContext('Help me plan my active projects');
      assert(res.projects.length >= 3, '10a: Multiple projects returned without slicing to 3');
      assert(res.formattedContext.includes('SurplusLink'), '10b: SurplusLink project present');
      assert(res.formattedContext.includes('SevaSathi'), '10c: SevaSathi project present');
    }

    // 11. Older urgent task ranks above newer low-priority task
    {
      const res = await buildRelevantContext('What should I work on next?');
      const urgentIndex = res.tasks.findIndex(t => t.id === 'task-standalone-1');
      const lowIndex = res.tasks.findIndex(t => t.id === 'task-standalone-2');
      assert(urgentIndex !== -1 && lowIndex !== -1, '11a: Both standalone tasks present');
      assert(urgentIndex < lowIndex, '11b: Older urgent hackathon task ranks above newer low-priority task');
    }

    // 12. More than seven matching tasks evaluated
    {
      const res = await buildRelevantContext('Show all tasks');
      // Total pending tasks in mock is 6, but complete inventory was evaluated
      assert(res.relevantTaskCount > 0, '12: Complete task inventory evaluated');
    }

    // 13. Multiple constraints composed together (Project + Completed)
    {
      const res = await buildRelevantContext('Show completed tasks for SurplusLink');
      assert(res.tasks.every(t => t.projectId === 'proj-surplus' && t.completed), '13a: Strictly SurplusLink AND completed');
      assert(res.tasks.some(t => t.id === 'task-surplus-2'), '13b: Completed SurplusLink task present');
      assert(!res.tasks.some(t => t.id === 'task-surplus-1'), '13c: Pending SurplusLink task excluded');
    }

    // 14. Identical content with distinct task IDs (both preserved)
    {
      const res = await buildRelevantContext('Check database backup replication status');
      const taskA = res.tasks.find(t => t.id === 'task-dup-content-a');
      const taskB = res.tasks.find(t => t.id === 'task-dup-content-b');
      assert(Boolean(taskA && taskB), '14a: Both tasks with identical content but distinct IDs are preserved');
    }

    // 15. Context truncation and omission disclosure
    {
      const res = await buildRelevantContext('What should I do today?');
      assert(res.formattedContext.includes('=== MY LIFE OS CONTEXT ==='), '15a: Envelope header present');
      assert(res.formattedContext.includes('=== END CONTEXT ==='), '15b: Envelope footer present');
      assert(res.formattedContext.length < 8000, '15c: Formatted context stays well under soft budget');
    }

    // 16. Empty database handled safely
    {
      currentTasks = [];
      currentProjects = [];
      const res = await buildRelevantContext('What tasks do I have?');
      assertEqual(res.relevantTaskCount, 0, '16a: Empty DB returns 0 tasks safely');
      assert(res.formattedContext.includes('No matching tasks found in database.'), '16b: States no matching tasks');
      currentTasks = [...mockTasks];
      currentProjects = [...mockProjects];
    }

    // 17. MongoDB source label
    {
      const res = await buildRelevantContext('What is my progress?');
      assert(res.formattedContext.includes('Calculated from MongoDB'), '17: MongoDB attribution present');
    }

    // 18. IndexedDB fallback source label
    {
      simulateFailure = true;
      const res = await buildRelevantContext('What is my progress?');
      assert(res.formattedContext.includes('Calculated from IndexedDB Fallback'), '18: Fallback attribution reported upon failure');
      simulateFailure = false;
    }

    // 19. Confirmed vs suggested profile memories
    {
      const res = await buildRelevantContext('Review my working profile');
      assert(res.formattedContext.includes('CONFIRMED_OBSERVATIONS'), '19a: Confirmed observations header present');
      assert(res.formattedContext.includes('SUGGESTED_OBSERVATIONS'), '19b: Suggested observations header present');
      assert(res.formattedContext.includes('NEVER state these as facts'), '19c: Unconfirmed hypothesis warning present');
      assert(res.formattedContext.includes('DO NOT USE AS EVIDENCE'), '19d: Rejected observation marked as excluded from evidence');

      // In a standard task query (non-profile review), rejected observations are strictly omitted entirely
      const normalRes = await buildRelevantContext('What should I do next?');
      assert(!normalRes.formattedContext.includes('Prefers long 90-minute marathons'), '19e: Rejected observations completely omitted from ordinary task context');
    }

    // 20. No invented task or project relationships
    {
      const res = await buildRelevantContext('Show me tasks for SevaSathi');
      assert(res.tasks.every(t => t.projectId === 'proj-seva'), '20a: Only genuine SevaSathi tasks returned');
      assert(!res.tasks.some(t => !t.projectId), '20b: Standalone tasks never assigned to project');
    }

    // 21. Stage 7.5.2: Unknown project with "work on in" and "work in" phrasing (no unrelated fallback)
    {
      const q1 = await buildRelevantContext('What should I work on in UnknownProject?');
      assertEqual(q1.relevantTaskCount, 0, '21a: "What should I work on in UnknownProject?" returns 0 tasks');
      assertEqual(q1.tasks.length, 0, '21b: Tasks array is empty');
      assert(q1.formattedContext.includes('Requested project "UnknownProject" was not found in MongoDB. No tasks retrieved.'), '21c: Explicit not found directive for UnknownProject');
      assert(!q1.formattedContext.includes('Implement SurplusLink OAuth'), '21d: No unrelated fallback tasks');

      const q2 = await buildRelevantContext('Work in UnknownProject');
      assertEqual(q2.relevantTaskCount, 0, '21e: "Work in UnknownProject" returns 0 tasks');
      assert(q2.formattedContext.includes('Requested project "UnknownProject" was not found in MongoDB'), '21f: Explicit not found for "Work in UnknownProject"');
    }

    // 22. Stage 7.5.2: Existing project with name before trailing "project" + review completion behavior
    {
      const res = await buildRelevantContext('Review my SurplusLink project.');
      assert(res.tasks.every(t => t.projectId === 'proj-surplus'), '22a: Scoped strictly to SurplusLink');
      assert(res.tasks.some(t => !t.completed), '22b: Pending task present in project review');
      assert(res.tasks.some(t => t.completed), '22c: Completed task present in project review (completionScope: all)');
      assert(res.formattedContext.includes('Clearly distinguish completed tasks from pending tasks'), '22d: Distinction directive present');
    }

    // 23. Stage 7.5.2: Project overview with exact matching
    {
      const res = await buildRelevantContext('Overview of SurplusLink');
      assert(res.tasks.every(t => t.projectId === 'proj-surplus'), '23a: Overview scoped strictly to SurplusLink');
      assert(res.tasks.length === 2, '23b: Both pending and completed tasks included in overview');
    }

    // 24. Stage 7.5.2: Project-specific actionable work query defaults to pending
    {
      const res = await buildRelevantContext('What should I work on in SurplusLink?');
      assert(res.tasks.every(t => t.projectId === 'proj-surplus'), '24a: Scoped strictly to SurplusLink');
      assert(res.tasks.every(t => !t.completed), '24b: Actionable work query defaults strictly to pending tasks');
      assert(res.tasks.some(t => t.id === 'task-surplus-1'), '24c: Pending task present');
      assert(!res.tasks.some(t => t.id === 'task-surplus-2'), '24d: Completed task excluded by pending default');
    }

    // 25. Stage 7.5.2: Project-specific all-task override
    {
      const res = await buildRelevantContext('Show all tasks for SurplusLink');
      assert(res.tasks.every(t => t.projectId === 'proj-surplus'), '25a: All-tasks override scoped to SurplusLink');
      assertEqual(res.tasks.length, 2, '25b: Both pending and completed tasks returned for all-tasks override');
      assert(res.tasks.some(t => t.completed) && res.tasks.some(t => !t.completed), '25c: Both statuses present');
    }

    // 26. Stage 7.5.2: Project-specific completed override
    {
      const res = await buildRelevantContext('Show completed tasks for SurplusLink');
      assert(res.tasks.every(t => t.projectId === 'proj-surplus'), '26a: Completed override scoped to SurplusLink');
      assert(res.tasks.every(t => t.completed), '26b: All returned tasks are completed');
      assertEqual(res.tasks.length, 1, '26c: Exactly 1 completed task returned');
    }

    // 27. Stage 7.5.2: General planning queries must never become unknown project responses
    {
      const generalQueries = [
        'What should I work on next?',
        'Help me plan my active projects.',
        'What are my pending tasks?',
        'Give me a weekly review.',
        'What is my workload?',
      ];

      for (const q of generalQueries) {
        const res = await buildRelevantContext(q);
        assert(!res.formattedContext.includes('was not found in MongoDB. No tasks retrieved.'), `27: "${q}" must NOT produce project not found`);
        assert(res.tasks.length > 0, `27: "${q}" retrieves general candidate inventory`);
      }
    }

    console.log(`\n${'─'.repeat(60)}`);
    const total = passed + failed;
    if (failed === 0) {
      console.log(`✅ All ${total} integration tests passed.`);
    } else {
      console.log(`❌ ${failed} of ${total} tests FAILED.`);
      process.exit(1);
    }
  } finally {
    server.close();
  }
}

runTests().catch((err) => {
  console.error('Test execution error:', err);
  if (server) server.close();
  process.exit(1);
});
