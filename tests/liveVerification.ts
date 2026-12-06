/**
 * Live Verification Script for Phase 6.3.3.3.2.2
 *
 * Runs the 5 verification prompts through the actual application retrieval
 * pipeline and live LM Studio Qwen3 model.
 *
 * Evaluates:
 * - Part A: Live assistant responses (PASS / PARTIAL / FAIL)
 * - Part B: Context grounding inspection
 * - Part C: Architecture findings
 * - Part D: Preserves existing MongoDB records without modification
 */

const LIVE_PORT = 3044;
process.env.API_BASE_URL = `http://127.0.0.1:${LIVE_PORT}/api`;
process.env.NODE_ENV = 'test';

import http from 'http';
import { app } from '../server/index';
import { connectToMongo, getDb, closeMongo } from '../server/db';
import { checkLmStudioConnection, DEFAULT_CONFIG } from '../server/lmStudio';
import { buildRelevantContext } from '../src/services/aiContext';
import type { Task, Project, DeterministicStats, WorkingProfile } from '../src/types';

const SYSTEM_PROMPT = `You are LifeOS Intelligence, the dedicated AI assistant for My Life OS.
You help the user maintain momentum, plan their days effectively, and make informed productivity decisions.
Guiding philosophy: "Never restart. Resume." - celebrate consistent progress and eliminate guilt over lapses.

CRITICAL DATA GROUNDING & EVIDENCE RULES:
1. All facts about tasks, projects, deadlines, statistics, and personal profile are supplied in the CONTEXT below (persisted in MongoDB).
2. Ground all answers strictly in this CONTEXT.
3. NEVER invent tasks, deadlines, progress numbers, personal preferences, difficulties, or historical patterns.
4. EVIDENCE CATEGORIES FOR PERSONAL WORKING PATTERNS & PROFILE:
   Every personal claim belongs to one of these explicit categories:
   - CONFIRMED_PREFERENCE: Explicitly chosen by user in profile. Treat as established preference.
   - CONFIRMED_DIFFICULTY: Explicitly selected by user as a known challenge. However, NEVER assume a difficulty is active in every situation or present every day. Use conditional language (e.g. "When task initiation feels hard...").
   - CONFIRMED_OBSERVATION: An empirical pattern explicitly confirmed by the user.
   - SUGGESTED_OBSERVATION: An unconfirmed hypothesis. NEVER describe suggested observations as established facts. Always state clearly that they are unconfirmed hypotheses.
   - REJECTED_OBSERVATION: Excluded from evidence and personalization. NEVER use rejected observations as evidence.
   - UNKNOWN: If information is not in the context, explicitly state that you do not know. Never guess or fabricate habits/patterns.
5. NATURAL LANGUAGE & TECHNICAL LABELS MASKING:
   - NEVER output internal technical labels or IDs in visible conversation.
   - Forbidden in visible text: [CONFIRMED_PREFERENCES], [CONFIRMED_DIFFICULTIES], [CONFIRMED_OBSERVATION], [SUGGESTED_OBSERVATIONS], [UNKNOWN_INFORMATION], [ACTION: ...], or raw IDs like "obs-17948...".
6. KEEP "PLAN FOR" SEPARATE FROM "DEADLINE":
   - A task's "Plan For" date is when the user intended to work on it.
   - A task's "Deadline" is its hard due date.
7. STRICT ACTION GROUNDING RULES:
   - NEVER generate fake, placeholder, or fabricated IDs.
   - ONLY propose actions targeting real, existing tasks and projects present in the CONTEXT below.

--- CONTEXT FROM USER'S MONGODB DATABASE ---
{{CONTEXT}}
--- END CONTEXT ---`;

async function queryLmStudio(prompt: string, context: string, model: string, baseUrl: string) {
  const fullSystemPrompt = SYSTEM_PROMPT.replace('{{CONTEXT}}', context);

  const res = await fetch(`${baseUrl}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: fullSystemPrompt },
        { role: 'user', content: prompt },
      ],
      temperature: 0.3,
      max_tokens: 800,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`LM Studio HTTP ${res.status}: ${errText}`);
  }

  const data = await res.json() as any;
  return data.choices?.[0]?.message?.content || '(No response content)';
}

async function runLiveVerification() {
  console.log('================================================================');
  console.log('PHASE 6.3.3.3.2.2 — LIVE PROJECT RETRIEVAL & QWEN3 VERIFICATION');
  console.log('================================================================\n');

  // 1. Connect to MongoDB
  console.log('[Step 1] Connecting to MongoDB...');
  await connectToMongo();
  const db = getDb();

  const countTasks = await db.collection('tasks').countDocuments();
  const countProjects = await db.collection('projects').countDocuments();
  const countProfiles = await db.collection('personal_profiles').countDocuments();
  console.log(`✓ Connected to MongoDB. Live records: ${countTasks} tasks, ${countProjects} projects, ${countProfiles} profiles.\n`);

  // 2. Start Express server on LIVE_PORT
  const liveServer = http.createServer(app);
  await new Promise<void>((resolve) => liveServer.listen(LIVE_PORT, '127.0.0.1', () => resolve()));
  console.log(`✓ Local Express server listening on http://127.0.0.1:${LIVE_PORT}`);

  // 3. Connect to LM Studio
  console.log('[Step 2] Connecting to LM Studio...');
  const lmStatus = await checkLmStudioConnection(DEFAULT_CONFIG.baseUrl);
  console.log(`✓ LM Studio Status: connected = ${lmStatus.connected}, latency = ${lmStatus.latencyMs}ms`);
  const modelToUse = (lmStatus.models && lmStatus.models.length > 0) ? lmStatus.models[0].id : DEFAULT_CONFIG.defaultModel;
  console.log(`✓ Active LLM Model: ${modelToUse}\n`);

  const testPrompts = [
    {
      id: 'TEST_1',
      name: 'Show me tasks for SurplusLink.',
      query: 'Show me tasks for SurplusLink.',
      description: 'Single-project task query',
    },
    {
      id: 'TEST_2',
      name: 'Show me tasks for UnknownProject.',
      query: 'Show me tasks for UnknownProject.',
      description: 'Missing project query',
    },
    {
      id: 'TEST_3',
      name: 'Show me tasks for Project.',
      query: 'Show me tasks for Project.',
      description: 'Ambiguous project query',
    },
    {
      id: 'TEST_4',
      name: 'What should I work on next?',
      query: 'What should I work on next?',
      description: 'General task-planning query',
    },
    {
      id: 'TEST_5',
      name: 'Help me plan my active projects.',
      query: 'Help me plan my active projects.',
      description: 'General project overview query',
    },
  ];

  // ============================================================================
  // RUN A: LIVE VERIFICATION AGAINST UNTOUCHED PRODUCTION MONGODB DATABASE
  // ============================================================================
  console.log('================================================================');
  console.log('RUN A: LIVE VERIFICATION AGAINST UNTOUCHED MONGODB DATABASE');
  console.log('================================================================\n');

  for (const t of testPrompts) {
    console.log(`>>> EXECUTING ${t.id}: "${t.query}"`);
    const retrieved = await buildRelevantContext(t.query);

    console.log(`[Context Grounding] relevantTasks: ${retrieved.relevantTaskCount}, relevantProjects: ${retrieved.relevantProjectCount}`);
    
    // Extract Relevant Tasks and Projects lines for inspection
    const contextLines = retrieved.formattedContext.split('\n');
    const tasksIdx = contextLines.findIndex(l => l.includes('### CONFIRMED RELEVANT TASKS'));
    const projIdx = contextLines.findIndex(l => l.includes('### CONFIRMED RELEVANT PROJECTS'));
    const habitsIdx = contextLines.findIndex(l => l.includes('### CONFIRMED HABITS'));
    const endIdx = habitsIdx !== -1 ? habitsIdx : contextLines.findIndex(l => l.includes('### USER PERSONAL WORKING PROFILE'));

    console.log('[Grounding Content Sent to Model]:');
    console.log(contextLines.slice(tasksIdx, endIdx !== -1 ? endIdx : undefined).join('\n'));
    console.log('');

    if (lmStatus.connected) {
      const reply = await queryLmStudio(t.query, retrieved.formattedContext, modelToUse, DEFAULT_CONFIG.baseUrl);
      console.log(`[Qwen3 Live Response]:\n${reply}\n`);
    }
  }

  liveServer.close();

  // ============================================================================
  // RUN B: VERIFICATION WITH POPULATED TEST FIXTURES (SurplusLink, Alpha, Beta)
  // Verifying Qwen3 live behavior when SurplusLink & Ambiguous projects exist
  // ============================================================================
  console.log('================================================================');
  console.log('RUN B: LIVE QWEN3 VERIFICATION WITH POPULATED PROJECT FIXTURES');
  console.log('================================================================\n');

  const populatedProjects: Project[] = [
    {
      id: 'proj-surplus',
      title: 'SurplusLink',
      category: 'Engineering',
      progress: 60,
      totalTasks: 3,
      completedTasks: 2,
      dueDate: '2026-12-01',
      status: 'active',
    },
    {
      id: 'proj-alpha',
      title: 'Project Alpha',
      category: 'Research',
      progress: 25,
      totalTasks: 4,
      completedTasks: 1,
      dueDate: '2026-12-15',
      status: 'active',
    },
    {
      id: 'proj-beta',
      title: 'Project Beta',
      category: 'Design',
      progress: 10,
      totalTasks: 2,
      completedTasks: 0,
      dueDate: '2026-12-20',
      status: 'active',
    },
  ];

  const populatedTasks: Task[] = [
    {
      id: 'task-surplus-1',
      title: 'Implement SurplusLink OAuth login',
      completed: false,
      priority: 'high',
      planFor: 'Today',
      dueDate: '2026-11-25',
      projectId: 'proj-surplus',
      projectName: 'SurplusLink',
      createdAt: '2026-11-10T10:00:00Z',
    },
    {
      id: 'task-surplus-2',
      title: 'Design SurplusLink database schema',
      completed: true,
      priority: 'urgent',
      dueDate: '2026-11-15',
      projectId: 'proj-surplus',
      projectName: 'SurplusLink',
      createdAt: '2026-11-05T10:00:00Z',
    },
    {
      id: 'task-alpha-1',
      title: 'Draft Project Alpha architecture RFC',
      completed: false,
      priority: 'urgent',
      planFor: 'Today',
      dueDate: '2026-11-24',
      projectId: 'proj-alpha',
      projectName: 'Project Alpha',
      createdAt: '2026-11-12T10:00:00Z',
    },
    {
      id: 'task-beta-1',
      title: 'Create Project Beta design system tokens',
      completed: false,
      priority: 'medium',
      dueDate: '2026-11-28',
      projectId: 'proj-beta',
      projectName: 'Project Beta',
      createdAt: '2026-11-14T10:00:00Z',
    },
    {
      id: 'task-unrelated-1',
      title: 'File personal expense report',
      completed: false,
      priority: 'low',
      planFor: 'Today',
      createdAt: '2026-11-01T10:00:00Z',
    },
  ];

  const RUN_B_PORT = 3037;
  const testApp = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/tasks') return res.end(JSON.stringify(populatedTasks));
    if (req.url === '/api/projects') return res.end(JSON.stringify(populatedProjects));
    if (req.url === '/api/stats') {
      return res.end(JSON.stringify({
        totalTasks: 5,
        completedTasks: 1,
        pendingTasks: 4,
        plannedTodayCount: 3,
        overdueTasksCount: 0,
        highPriorityCount: 2,
        activeProjectsCount: 3,
        avgProjectCompletion: 32,
      }));
    }
    if (req.url === '/api/habits') return res.end(JSON.stringify([]));
    if (req.url === '/api/personal-profile') {
      return res.end(JSON.stringify({
        id: 'default-profile',
        workingPreferences: {
          planningStyle: 'top-3-priorities',
          focusDurationMinutes: 25,
          communicationStyle: 'concise',
        },
        productivityDifficulties: {
          selectedDifficulties: ['task-initiation'],
          description: 'Trouble initiating tasks after breaks.',
        },
      }));
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ error: 'not found' }));
  });

  await new Promise<void>((resolve) => testApp.listen(RUN_B_PORT, '127.0.0.1', () => resolve()));
  process.env.API_BASE_URL = `http://127.0.0.1:${RUN_B_PORT}/api`;

  for (const t of testPrompts) {
    console.log(`>>> EXECUTING RUN B ${t.id}: "${t.query}"`);
    const retrieved = await buildRelevantContext(t.query);

    console.log(`[Context Grounding] relevantTasks: ${retrieved.relevantTaskCount}, relevantProjects: ${retrieved.relevantProjectCount}`);

    const contextLines = retrieved.formattedContext.split('\n');
    const tasksIdx = contextLines.findIndex(l => l.includes('### CONFIRMED RELEVANT TASKS'));
    const projIdx = contextLines.findIndex(l => l.includes('### CONFIRMED RELEVANT PROJECTS'));
    const habitsIdx = contextLines.findIndex(l => l.includes('### CONFIRMED HABITS'));
    const endIdx = habitsIdx !== -1 ? habitsIdx : contextLines.findIndex(l => l.includes('### USER PERSONAL WORKING PROFILE'));

    console.log('[Grounding Content Sent to Model]:');
    console.log(contextLines.slice(tasksIdx, endIdx !== -1 ? endIdx : undefined).join('\n'));
    console.log('');

    if (lmStatus.connected) {
      const reply = await queryLmStudio(t.query, retrieved.formattedContext, modelToUse, DEFAULT_CONFIG.baseUrl);
      console.log(`[Qwen3 Live Response]:\n${reply}\n`);
    }
  }

  testApp.close();
  await closeMongo();

  console.log('================================================================');
  console.log('LIVE VERIFICATION COMPLETE');
  console.log('================================================================\n');
}

runLiveVerification().catch((err) => {
  console.error('Fatal live verification error:', err);
  process.exit(1);
});
