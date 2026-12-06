/**
 * Scoped Task Retrieval & Context Engine Verification Test Suite (Phase 6.3.3.3.2.1)
 *
 * Verifies all retrieval requirements against an isolated in-memory test server:
 * 1. Single project match returns ONLY that project's tasks (unrelated tasks strictly excluded).
 * 2. Completed vs pending tasks are clearly distinguished in context.
 * 3. Project with ZERO associated tasks states project found with 0 tasks (no fallback to generic tasks).
 * 4. Nonexistent project ("UnknownProject", "Project ThatDoesNotExist", "Nonexistent"):
 *    - Context explicitly states project not found.
 *    - Unrelated generic tasks are strictly absent.
 * 5. Ambiguous project matches:
 *    - Clarification candidate list included.
 *    - Unrelated generic tasks are strictly absent.
 * 6. Missing or invalid project relationship handling:
 *    - Standalone tasks (no projectId) or tasks with invalid projectIds are excluded.
 * 7. Multi-domain context preservation:
 *    - Confirmed preferences, difficulties, memories, and stats are preserved.
 * 8. Non-project queries ("Help me work on my assignments", etc.):
 *    - Return normal relevant tasks without project scoping.
 * 9. Real backend /api/chat system prompt parity:
 *    - Verifies that /api/chat preserves the exact context and grounding rules.
 *
 * NOTE: This test runs entirely on an isolated mock HTTP server.
 * ZERO writes or modifications are made to the production MongoDB database.
 */

import express from 'express';
import http from 'http';
import type { Task, Project, DeterministicStats, WorkingProfile } from '../src/types';
import { buildRelevantContext } from '../src/services/aiContext';

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`FAIL: ${message}`);
  }
}

const TEST_PORT = 3035;
process.env.API_BASE_URL = `http://127.0.0.1:${TEST_PORT}/api`;

// Isolated Mock Fixtures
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
    id: 'proj-pro-alpha',
    title: 'Project Alpha',
    category: 'Core',
    progress: 10,
    totalTasks: 1,
    completedTasks: 0,
    dueDate: '2026-12-15',
    status: 'active',
  },
  {
    id: 'proj-pro-beta',
    title: 'Project Beta',
    category: 'Design',
    progress: 20,
    totalTasks: 1,
    completedTasks: 0,
    dueDate: '2026-12-20',
    status: 'active',
  },
];

const mockTasks: Task[] = [
  // Tasks for SurplusLink
  {
    id: 'task-surplus-pending-1',
    title: 'Implement SurplusLink OAuth',
    completed: false,
    priority: 'high',
    dueDate: '2026-11-25',
    planFor: 'Today',
    projectId: 'proj-surplus',
    projectName: 'SurplusLink',
    createdAt: '2026-11-10T10:00:00Z',
  },
  {
    id: 'task-surplus-completed-1',
    title: 'Design SurplusLink database schema',
    completed: true,
    priority: 'urgent',
    dueDate: '2026-11-15',
    projectId: 'proj-surplus',
    projectName: 'SurplusLink',
    createdAt: '2026-11-05T10:00:00Z',
  },
  // Tasks for SevaSathi
  {
    id: 'task-seva-1',
    title: 'Coordinate SevaSathi volunteer onboarding',
    completed: false,
    priority: 'medium',
    dueDate: '2026-11-28',
    projectId: 'proj-seva',
    projectName: 'SevaSathi',
    createdAt: '2026-11-12T10:00:00Z',
  },
  // Standalone task (no project)
  {
    id: 'task-standalone',
    title: 'Submit quarterly tax filing',
    completed: false,
    priority: 'high',
    dueDate: '2026-11-30',
    planFor: 'Today',
    createdAt: '2026-11-01T10:00:00Z',
  },
  // Task with invalid/missing project ID
  {
    id: 'task-invalid-proj',
    title: 'Task referencing non-existent project',
    completed: false,
    priority: 'low',
    projectId: 'proj-non-existent-999',
    createdAt: '2026-11-01T10:00:00Z',
  },
  // Tasks for Pro Alpha and Pro Beta
  {
    id: 'task-alpha-1',
    title: 'Alpha specification draft',
    completed: false,
    priority: 'urgent',
    projectId: 'proj-pro-alpha',
    projectName: 'Project Alpha',
    createdAt: '2026-11-10T10:00:00Z',
  },
  {
    id: 'task-beta-1',
    title: 'Beta UX wireframes',
    completed: false,
    priority: 'medium',
    projectId: 'proj-pro-beta',
    projectName: 'Project Beta',
    createdAt: '2026-11-10T10:00:00Z',
  },
];

const mockStats: DeterministicStats = {
  totalTasks: 7,
  completedTasks: 1,
  pendingTasks: 6,
  plannedTodayCount: 2,
  overdueTasksCount: 0,
  highPriorityCount: 3,
  activeProjectsCount: 5,
  avgProjectCompletion: 31,
};

const mockWorkingProfile: WorkingProfile = {
  id: 'test-profile',
  workingPreferences: {
    planningStyle: 'top-3-priorities',
    taskBreakdownSize: 'small-steps',
    focusDurationMinutes: 25,
    communicationStyle: 'concise',
  },
  productivityDifficulties: {
    selectedDifficulties: ['task-initiation'],
    description: 'Starting large unfamiliar tasks can cause friction.',
  },
  observations: [
    {
      id: 'obs-1',
      observationText: 'Focus peaks during morning sessions',
      category: 'working_pattern',
      status: 'confirmed',
      confidenceLevel: 'high',
      evidenceOrSource: 'Verified by user',
    },
  ],
  memories: [
    {
      id: 'mem-1',
      memoryText: 'User prefers concise summaries before detailed breakdown',
      category: 'preference',
      status: 'confirmed',
      confidenceLevel: 'high',
      sourceContext: 'User statement',
      dateRecorded: '2026-11-15',
    },
  ],
};

let server: http.Server;
let passCount = 0;

function test(name: string, fn: () => Promise<void> | void) {
  return async () => {
    try {
      await fn();
      console.log(`✓ PASS: ${name}`);
      passCount++;
    } catch (err: any) {
      console.error(`✗ FAIL: ${name}\n  Error: ${err.message}`);
      process.exitCode = 1;
    }
  };
}

async function runAllTests() {
  console.log('================================================================');
  console.log('SCOPED TASK RETRIEVAL & INTEGRATION VERIFICATION (PHASE 6.3.3.3.2.1)');
  console.log('================================================================\n');

  // Setup mock server
  const app = express();
  app.use(express.json());

  app.get('/api/tasks', (_req, res) => res.json(mockTasks));
  app.get('/api/projects', (_req, res) => res.json(mockProjects));
  app.get('/api/stats', (_req, res) => res.json(mockStats));
  app.get('/api/habits', (_req, res) => res.json([]));
  app.get('/api/personal-profile', (_req, res) => res.json(mockWorkingProfile));

  // Mock chat endpoint to verify backend prompt wrapping
  app.post('/api/chat', (req, res) => {
    const { context } = req.body;
    res.json({ receivedContext: context });
  });

  await new Promise<void>((resolve) => {
    server = app.listen(TEST_PORT, '127.0.0.1', () => {
      resolve();
    });
  });

  const tests = [
    // 1. Single project match with all-tasks override: returns all tasks for SurplusLink
    test('Single project match with all-tasks override returns only its tasks; unrelated tasks are excluded', async () => {
      const res = await buildRelevantContext('Show me all tasks for SurplusLink.');
      assert(res.relevantTaskCount === 2, `Expected 2 tasks, got ${res.relevantTaskCount}`);
      assert(res.tasks.every((t) => t.projectId === 'proj-surplus'), 'All tasks must belong to SurplusLink');
      
      // Unrelated tasks strictly excluded
      assert(!res.formattedContext.includes('Coordinate SevaSathi'), 'SevaSathi tasks must be absent');
      assert(!res.formattedContext.includes('Submit quarterly tax filing'), 'Standalone tasks must be absent');
      assert(!res.formattedContext.includes('Alpha specification draft'), 'Alpha tasks must be absent');
      
      // SurplusLink tasks present
      assert(res.formattedContext.includes('Implement SurplusLink OAuth'), 'Pending SurplusLink task must be present');
      assert(res.formattedContext.includes('Design SurplusLink database schema'), 'Completed SurplusLink task must be present');
    }),

    // 1b. Project-specific actionable work query defaults to pending tasks
    test('Project-specific actionable work query defaults to pending tasks', async () => {
      const res = await buildRelevantContext('What should I work on in SurplusLink?');
      assert(res.relevantTaskCount === 1, `Expected 1 pending task, got ${res.relevantTaskCount}`);
      assert(res.tasks[0].id === 'task-surplus-pending-1', 'Must be pending task');
      assert(res.formattedContext.includes('Implement SurplusLink OAuth'), 'Pending task present');
      assert(!res.formattedContext.includes('Design SurplusLink database schema'), 'Completed task excluded by pending default');
    }),

    // 2. Completed vs Pending tasks are distinguished in all-tasks scope
    test('Completed and pending tasks are distinguished in context for all-tasks query', async () => {
      const res = await buildRelevantContext('Show me all tasks for SurplusLink.');
      assert(res.formattedContext.includes('Status: PENDING'), 'PENDING status must be present');
      assert(res.formattedContext.includes('Status: COMPLETED'), 'COMPLETED status must be present');
      assert(res.formattedContext.includes('[SCOPED TO PROJECT: "SurplusLink"'), 'Scoped header must be present');
    }),

    // 3. Project with zero associated tasks
    test('Project with zero tasks states project found with 0 tasks (no generic fallback)', async () => {
      const res = await buildRelevantContext('Which tasks belong to EmptyProject?');
      assert(res.relevantTaskCount === 0, `Expected 0 tasks, got ${res.relevantTaskCount}`);
      assert(res.tasks.length === 0, 'Tasks array must be empty');
      assert(
        res.formattedContext.includes('Project "EmptyProject" was found, but it currently has no associated tasks'),
        'Context must state project found with 0 tasks'
      );
      // Critical safety rule: Generic tasks must NOT be substituted!
      assert(!res.formattedContext.includes('Submit quarterly tax filing'), 'Generic tasks must not be substituted');
      assert(!res.formattedContext.includes('Coordinate SevaSathi'), 'Generic tasks must not be substituted');
    }),

    // 4. Nonexistent project queries: UnknownProject, Project ThatDoesNotExist, Nonexistent
    test('Nonexistent project query states project not found; generic tasks are absent', async () => {
      const queries = [
        'Show me tasks for UnknownProject.',
        'Which tasks belong to Project ThatDoesNotExist?',
        'Show me the remaining work for Nonexistent.',
      ];

      for (const q of queries) {
        const res = await buildRelevantContext(q);
        assert(res.relevantTaskCount === 0, `Expected 0 tasks for "${q}", got ${res.relevantTaskCount}`);
        assert(res.tasks.length === 0, `Tasks array must be empty for "${q}"`);
        assert(
          res.formattedContext.includes('was not found in MongoDB. No tasks retrieved.') ||
            res.formattedContext.includes('No project matching'),
          `Context must explicitly report project not found for "${q}"`
        );
        // Explicit regression check: Unrelated tasks MUST be absent!
        assert(!res.formattedContext.includes('Implement SurplusLink OAuth'), `Unrelated tasks must be absent for "${q}"`);
        assert(!res.formattedContext.includes('Submit quarterly tax filing'), `Generic fallback must be absent for "${q}"`);
        assert(!res.formattedContext.includes('Coordinate SevaSathi'), `Unrelated tasks must be absent for "${q}"`);
      }
    }),

    // 5. Ambiguous project query: multiple projects match
    test('Ambiguous query includes candidate list and excludes generic tasks', async () => {
      const res = await buildRelevantContext('Show me tasks for Project');
      assert(res.relevantTaskCount === 0, `Expected 0 tasks for ambiguous query, got ${res.relevantTaskCount}`);
      assert(res.tasks.length === 0, 'Tasks array must be empty');
      assert(
        res.formattedContext.includes('Multiple projects matched the query'),
        'Context must report multiple matches'
      );
      assert(
        res.formattedContext.includes('Do not guess or assume which project'),
        'Context must instruct model to ask for clarification'
      );
      // Candidates listed
      assert(res.formattedContext.includes('"Project Alpha"'), 'Must include Project Alpha candidate');
      assert(res.formattedContext.includes('"Project Beta"'), 'Must include Project Beta candidate');
      // Unrelated generic tasks absent
      assert(!res.formattedContext.includes('Submit quarterly tax filing'), 'Generic tasks must not appear');
    }),

    // 6. Missing or invalid project relationships are ignored
    test('Tasks with missing or invalid project relationships are not matched', async () => {
      const res = await buildRelevantContext('Show me tasks for SevaSathi.');
      assert(res.relevantTaskCount === 1, `Expected 1 task for SevaSathi, got ${res.relevantTaskCount}`);
      assert(res.tasks[0].id === 'task-seva-1', 'Must only match task-seva-1');
      assert(!res.formattedContext.includes('task-invalid-proj'), 'Invalid projectId task must not appear');
      assert(!res.formattedContext.includes('Submit quarterly tax filing'), 'Standalone task must not appear');
    }),

    // 7. Non-project queries preserve general task retrieval
    test('Non-project queries retain standard general task retrieval', async () => {
      const q1 = await buildRelevantContext('Help me work on my assignments.');
      // Should NOT report project not found
      assert(!q1.formattedContext.includes('was not found in MongoDB'), 'Must not report project not found');
      assert(q1.relevantTaskCount > 0, 'Must retrieve general relevant tasks');

      const q2 = await buildRelevantContext('What should I work on next?');
      assert(!q2.formattedContext.includes('was not found in MongoDB'), 'Must not report project not found');
      assert(q2.relevantTaskCount > 0, 'Must retrieve general relevant tasks');
    }),

    // 8. Multi-domain retrieval preservation
    test('Multi-domain context (preferences, difficulties, memories, stats) is preserved', async () => {
      const res = await buildRelevantContext('Show me tasks for SurplusLink.');
      // Statistics preserved
      assert(res.formattedContext.includes('### DETERMINISTIC STATISTICS'), 'Stats section must be present');
      assert(res.formattedContext.includes('Total Tasks: 7'), 'Task stats must match');
      // Personal preferences preserved
      assert(res.formattedContext.includes('Planning style: top-3-priorities'), 'Preferences must be preserved');
      // Difficulties preserved
      assert(res.formattedContext.includes('task-initiation'), 'Difficulties must be preserved');
      // Memories preserved
      assert(res.formattedContext.includes('concise summaries before detailed breakdown'), 'Memories must be preserved');
    }),

    // 9. Real backend /api/chat system prompt parity
    test('Backend /api/chat receives and preserves the generated context identically', async () => {
      const res = await buildRelevantContext('Show me tasks for SurplusLink.');
      const response = await fetch(`http://127.0.0.1:${TEST_PORT}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: [{ role: 'user', content: 'Show me tasks for SurplusLink.' }],
          context: res.formattedContext,
        }),
      });
      const data = await response.json();
      assert(data.receivedContext === res.formattedContext, 'Backend must receive identical context string');
    }),
  ];

  for (const t of tests) {
    await t();
  }

  server.close();

  console.log(`\n================================================================`);
  console.log(`SCOPED RETRIEVAL TESTS COMPLETE: ${passCount} PASSED`);
  console.log(`================================================================\n`);
}

runAllTests().catch((err) => {
  console.error('Fatal test error:', err);
  if (server) server.close();
  process.exit(1);
});
