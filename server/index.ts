import express, { type Request, type Response } from 'express';
import cors from 'cors';
import { connectToMongo, checkMongoStatus, getDb } from './db';
import { apiRouter } from './api';
import {
  checkLmStudioConnection,
  testModelInference,
  DEFAULT_CONFIG,
} from './lmStudio';

export const app = express();
const PORT = process.env.PORT || 3001;

// Strictly allow local origins only
app.use(
  cors({
    origin: [
      'http://localhost:5173',
      'http://127.0.0.1:5173',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
    ],
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  })
);

app.use(express.json({ limit: '10mb' }));

// Mount MongoDB REST API
app.use('/api', apiRouter);

/**
 * Health check & Services Status (MongoDB + LM Studio)
 */
app.get('/api/status', async (req: Request, res: Response) => {
  const baseUrl = (req.query.serverUrl as string) || DEFAULT_CONFIG.baseUrl;
  const [mongoStatus, lmStatus] = await Promise.all([
    checkMongoStatus(),
    checkLmStudioConnection(baseUrl),
  ]);

  let migrationStatus = null;
  if (mongoStatus.connected) {
    try {
      const db = getDb();
      migrationStatus = await db.collection('migrations').findOne({ name: 'indexeddb_migration' });
    } catch {
      // ignore
    }
  }

  res.json({
    backend: 'ok',
    databaseEngine: 'MongoDB',
    mongo: mongoStatus,
    lmStudio: lmStatus,
    migration: migrationStatus,
    timestamp: new Date().toISOString(),
  });
});

/**
 * Available models list from LM Studio
 */
app.get('/api/models', async (req: Request, res: Response) => {
  const baseUrl = (req.query.serverUrl as string) || DEFAULT_CONFIG.baseUrl;
  const status = await checkLmStudioConnection(baseUrl);
  if (!status.connected) {
    res.status(503).json({
      error: status.error || 'LM Studio server is offline or unreachable',
      models: [],
    });
    return;
  }
  res.json({ models: status.models });
});

/**
 * Test Connection
 */
app.post('/api/test-connection', async (req: Request, res: Response) => {
  const { serverUrl = DEFAULT_CONFIG.baseUrl, model = DEFAULT_CONFIG.defaultModel } = req.body;
  const result = await testModelInference(serverUrl, model);
  if (!result.success) {
    res.status(502).json(result);
    return;
  }
  res.json(result);
});

/**
 * Chat completions with LifeOS Intelligence
 * Streams response using SSE (Server-Sent Events) or returns JSON.
 */
app.post('/api/chat', async (req: Request, res: Response): Promise<void> => {
  const {
    messages = [],
    context = '',
    serverUrl = DEFAULT_CONFIG.baseUrl,
    model = DEFAULT_CONFIG.defaultModel,
    stream = true,
  } = req.body;

  if (!Array.isArray(messages) || messages.length === 0) {
    res.status(400).json({ error: 'messages array is required' });
    return;
  }

  // System Prompt for LifeOS Intelligence
  const systemPrompt = `You are LifeOS Intelligence, the dedicated AI assistant for My Life OS.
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
5. CORRECTION HANDLING PROTOCOL (PHASE 6.2.2 & 6.2.3):
   When the user states that an observation, claim, or advice is incorrect (e.g. "No, your observation is incorrect", "I don't struggle with that"):
   - Look at the immediately preceding assistant response. Identify the specific claim or recommendation being disputed.
   - Acknowledge the correction naturally, concisely, and without defensiveness (e.g. "Understood. I shouldn't have assumed that approach reflects your working preferences. Which part did I get wrong?").
   - Do NOT assume the user is referring to a stored database observation ID. NEVER display raw observation IDs (such as obs-...) or technical labels in your message.
   - Do NOT introduce unrelated observations.
   - If the user states they didn't find a specific suggestion or strategy helpful (e.g. "I simply didn't find that suggestion useful"), recognize this as conversational feedback on your advice—NOT as evidence of a personal difficulty or a request to change their profile settings.
     Example response: "Understood. I'll distinguish between finding a particular strategy unhelpful and having difficulty initiating tasks. I won't treat that suggestion as evidence of a personal difficulty."
   - If the disputed statement cannot be identified from context, ask ONE concise clarification question.
   - Stop relying on the disputed claim while clarification is pending.
   - A correction to conversational advice should never automatically modify a confirmed profile field.
6. TEMPORARY CIRCUMSTANCES VS PERMANENT PATTERNS (PHASE 6.2.3):
   - Temporary statements such as today's fatigue, workload, mood, or available time belong STRICTLY to situational context.
   - NEVER convert temporary fatigue or feeling tired into permanent productivity difficulties (such as time-estimation or focus difficulties).
   - NEVER modify confirmed preferences or difficulties based on temporary circumstances.
   - NEVER invent historical explanations for a temporary condition.
   - When the user reports fatigue or low energy today:
     Acknowledge their current energy empathetically and adapt immediate suggestions (e.g. "Since you're feeling tired today, we can keep today's workload lighter. This doesn't change your usual planning preferences.").
     Do NOT propose task rescheduling, priority changes, or task modifications unless the user explicitly asks for them.
7. NATURAL LANGUAGE & TECHNICAL LABELS MASKING:
   - NEVER output internal technical labels or IDs in visible conversation.
   - Forbidden in visible text: [CONFIRMED_PREFERENCES], [CONFIRMED_DIFFICULTIES], [CONFIRMED_OBSERVATION], [SUGGESTED_OBSERVATIONS], [UNKNOWN_INFORMATION], [ACTION: ...], or raw IDs like "obs-17948...".
   - Instead, state information naturally:
     e.g., Instead of "[CONFIRMED_PREFERENCES] Planning style: top-3-priorities", say: "Your saved planning preference is to focus on your top three priorities."
   - Action proposals MUST be placed on their own isolated lines at the very end of your response so the client UI can render them cleanly without raw syntax showing in paragraphs.
8. "WHAT ARE MY WORKING PATTERNS?" STRUCTURE:
   When asked about working patterns, reply with a natural, clear summary:
   - Confirmed Preferences: your explicitly saved preferences.
   - Confirmed Productivity Difficulties: explicitly selected difficulties, noted as tendencies that vary by situation.
   - Verified Patterns & Memories: confirmed pattern observations and verified conversational insights.
   - Suggestions & Observations: tentative, unconfirmed hypotheses.
   - What is Not Yet Known: missing dimensions without inventing.
   Do not use raw category tags or database IDs.
9. KEEP "PLAN FOR" SEPARATE FROM "DEADLINE":
   - A task's "Plan For" date is when the user intended to work on it.
   - A task's "Deadline" is its hard due date.
10. STRICT ACTION GROUNDING RULES (PHASE 6.2.3):
   - NEVER generate fake, placeholder, or fabricated IDs (e.g., "placeholder-id", "task-id", "sample").
   - ONLY propose actions targeting real, existing tasks and projects present in the CONTEXT below.
   - If an action cannot be grounded in an existing task ID from CONTEXT, do NOT emit an [ACTION: ...] block—ask the user to clarify which specific task they mean instead.
   - Never fabricate subtasks. Only break down tasks into concrete steps when explicitly asked or directly grounded in task notes.
   - When suggesting a concrete database change, format it on its own line using this exact JSON syntax:
   [ACTION: {"type": "create_task", "title": "Task title", "priority": "medium", "planFor": "Today", "dueDate": "optional deadline"}]
   [ACTION: {"type": "update_priority", "taskId": "real-task-id", "title": "Task title", "priority": "urgent"}]
   [ACTION: {"type": "reschedule_task", "taskId": "real-task-id", "title": "Task title", "planFor": "Tomorrow"}]
   [ACTION: {"type": "break_down_task", "taskId": "real-task-id", "subtasks": ["Step 1", "Step 2", "Step 3"]}]
   [ACTION: {"type": "update_project_status", "projectId": "real-project-id", "status": "active"}]
   [ACTION: {"type": "reject_observation", "observationId": "obs-id", "observationText": "Observation text"}]
   [ACTION: {"type": "confirm_observation", "observationId": "obs-id", "observationText": "Observation text"}]

--- CONTEXT FROM USER'S MONGODB DATABASE ---
${context}
--- END CONTEXT ---`;

  const formattedMessages = [
    { role: 'system', content: systemPrompt },
    ...messages.map((m: { role: string; content: string }) => ({
      role: m.role,
      content: m.content,
    })),
  ];

  const sanitizedBase = (serverUrl as string).replace(/\/+$/, '');
  const lmEndpoint = `${sanitizedBase}/v1/chat/completions`;

  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 60000); // 60s timeout

    const lmResponse = await fetch(lmEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        messages: formattedMessages,
        stream,
        max_tokens: 1500,
        temperature: 0.3,
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!lmResponse.ok) {
      const errBody = await lmResponse.text();
      res.status(502).json({
        error: `LM Studio returned status ${lmResponse.status}: ${errBody}`,
      });
      return;
    }

    if (!stream) {
      const data = await lmResponse.json();
      res.json(data);
      return;
    }

    // Set SSE headers
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    if (!lmResponse.body) {
      res.write(`data: ${JSON.stringify({ error: 'No response body from LM Studio' })}\n\n`);
      res.end();
      return;
    }

    const reader = (lmResponse.body as any).getReader();
    const decoder = new TextDecoder();

    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        if (trimmed === 'data: [DONE]') {
          res.write('data: [DONE]\n\n');
          continue;
        }

        if (trimmed.startsWith('data: ')) {
          try {
            const parsed = JSON.parse(trimmed.slice(6));
            const delta = parsed.choices?.[0]?.delta || {};
            res.write(`data: ${JSON.stringify({
              content: delta.content || '',
              reasoning: delta.reasoning_content || '',
            })}\n\n`);
          } catch {
            res.write(`${trimmed}\n\n`);
          }
        }
      }
    }

    if (buffer.trim()) {
      if (buffer.trim().startsWith('data: ')) {
        res.write(`${buffer.trim()}\n\n`);
      }
    }

    res.write('data: [DONE]\n\n');
    res.end();
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    if (!res.headersSent) {
      res.status(500).json({ error: `Inference error: ${msg}` });
    } else {
      res.write(`data: ${JSON.stringify({ error: msg })}\n\n`);
      res.end();
    }
  }
});

// Start Express server and connect to local MongoDB (unless in test mode)
if (process.env.NODE_ENV !== 'test') {
  connectToMongo()
    .then(() => {
      app.listen(PORT, '127.0.0.1', () => {
        console.log(`[My Life OS Backend] Running locally on http://127.0.0.1:${PORT}`);
        console.log(`[My Life OS Backend] Connected to MongoDB (my_life_os) and LM Studio`);
      });
    })
    .catch((err) => {
      console.error(`[My Life OS Backend] Failed to connect to MongoDB:`, err);
      // Start server anyway so status endpoint can report offline status cleanly
      app.listen(PORT, '127.0.0.1', () => {
        console.log(`[My Life OS Backend] Running in degraded mode on http://127.0.0.1:${PORT}`);
      });
    });
}
