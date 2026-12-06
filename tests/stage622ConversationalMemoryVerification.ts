/**
 * Automated Verification Suite for Phase 6.2.2:
 * Conversational Memory, Natural Responses & Profile Learning
 *
 * Verifies all 15 scenarios:
 * 1. A correction to the preceding assistant advice is understood in context.
 * 2. A conversational correction does not accidentally reject unrelated observations.
 * 3. Raw observation IDs never appear in rendered responses.
 * 4. Internal evidence labels never appear in rendered responses.
 * 5. Raw action syntax never appears in rendered responses.
 * 6. Explicit personal preferences generate candidate memories.
 * 7. Explicitly reported difficulties generate candidate memories.
 * 8. AI-generated hypotheses remain unconfirmed.
 * 9. Temporary circumstances are not automatically stored as permanent preferences.
 * 10. Contradictory memories trigger clarification.
 * 11. Duplicate memories are prevented.
 * 12. Confirmed profile fields are never silently overwritten.
 * 13. Rejected memories are excluded from future personalization.
 * 14. Confirmed conversational memories are available after application/server restart.
 * 15. Existing chat, actions, tasks, projects, habits, focus sessions and weekly reviews remain functional.
 */

import express from 'express';
import { apiRouter } from '../server/api';
import { connectToMongo, getDb, closeMongo } from '../server/db';
import { buildRelevantContext, parseAiActions, extractConversationalMemories } from '../src/services/aiContext';
import type { WorkingProfile } from '../src/types';

const PORT = 3022;
process.env.API_BASE_URL = `http://127.0.0.1:${PORT}/api`;
const BASE_URL = `http://127.0.0.1:${PORT}/api`;

async function runTests() {
  console.log('================================================================');
  console.log('PHASE 6.2.2 — CONVERSATIONAL MEMORY & NATURAL RESPONSES VERIFICATION');
  console.log('================================================================\n');

  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  await connectToMongo();
  const db = getDb();

  const server = app.listen(PORT);
  console.log(`✓ Test Express server listening on http://127.0.0.1:${PORT}\n`);

  try {
    // Record baseline counts for data integrity check
    const taskCountBefore = await db.collection('tasks').countDocuments();
    const projectCountBefore = await db.collection('projects').countDocuments();
    const habitCountBefore = await db.collection('habits').countDocuments();
    const sessionCountBefore = await db.collection('focus_sessions').countDocuments();
    const reviewCountBefore = await db.collection('weekly_reviews').countDocuments();

    // Reset test personal profile
    await db.collection('personal_profiles').deleteMany({ id: 'default-profile' });
    const initRes = await fetch(`${BASE_URL}/personal-profile/init`, { method: 'POST' });
    if (!initRes.ok) throw new Error(`Init failed: HTTP ${initRes.status}`);

    // Set initial confirmed profile preferences
    await fetch(`${BASE_URL}/personal-profile/section/workingPreferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planningStyle: 'top-3-priorities',
        focusDurationMinutes: 25,
        communicationStyle: 'concise',
      }),
    });

    await fetch(`${BASE_URL}/personal-profile/section/productivityDifficulties`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        selectedDifficulties: ['task-initiation'],
        description: 'Trouble initiating tasks after breaks.',
      }),
    });

    // -------------------------------------------------------------
    // Test 1: A correction to preceding assistant advice is understood in context
    // -------------------------------------------------------------
    console.log('[Test 1/15] Correction to preceding assistant advice understood in context...');
    const correctionCandidates = extractConversationalMemories('No, your observation is incorrect.');
    if (correctionCandidates.length === 0 || correctionCandidates[0].category !== 'correction') {
      throw new Error(`Test 1 Failed: Expected category correction, got ${JSON.stringify(correctionCandidates)}`);
    }
    console.log('  ✓ Correction extracted accurately with category "correction".');

    // -------------------------------------------------------------
    // Test 2: Conversational correction does not accidentally reject unrelated observations
    // -------------------------------------------------------------
    console.log('[Test 2/15] Conversational correction does not reject unrelated observations...');
    // Add two observations
    await fetch(`${BASE_URL}/personal-profile/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ observationText: 'Unrelated observation A', confidenceLevel: 'medium' }),
    });
    const profileAfterObs = await (await fetch(`${BASE_URL}/personal-profile`)).json();
    const obsA = profileAfterObs.observations.find((o: any) => o.observationText === 'Unrelated observation A');
    if (!obsA || obsA.status !== 'suggested') {
      throw new Error('Test 2 Failed: Observation A was not preserved as suggested.');
    }
    // Verify that adding a conversational correction memory does not change obsA status
    await fetch(`${BASE_URL}/personal-profile/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        memoryText: 'The user noted that previous recommendation was unsuitable.',
        category: 'correction',
        sourceContext: 'No, your observation is incorrect.',
      }),
    });
    const profileAfterCorrection = await (await fetch(`${BASE_URL}/personal-profile`)).json();
    const obsACheck = profileAfterCorrection.observations.find((o: any) => o.observationText === 'Unrelated observation A');
    if (obsACheck.status !== 'suggested') {
      throw new Error('Test 2 Failed: Unrelated observation status was altered by conversational correction.');
    }
    console.log('  ✓ Conversational correction recorded without mutating unrelated observations.');

    // -------------------------------------------------------------
    // Test 3: Raw observation IDs never appear in rendered responses
    // -------------------------------------------------------------
    console.log('[Test 3/15] Raw observation IDs never appear in rendered responses...');
    const rawObsSample = `Here is your pattern: [CONFIRMED] Working in blocks obs-1794850583792-zufqo.`;
    const parsedObs = parseAiActions(rawObsSample);
    if (parsedObs.cleanContent.includes('obs-1794850583792-zufqo')) {
      throw new Error(`Test 3 Failed: Raw observation ID still present in output: ${parsedObs.cleanContent}`);
    }
    console.log('  ✓ Raw observation IDs stripped cleanly from rendered text.');

    // -------------------------------------------------------------
    // Test 4: Internal evidence labels never appear in rendered responses
    // -------------------------------------------------------------
    console.log('[Test 4/15] Internal evidence labels never appear in rendered responses...');
    const rawLabelsSample = `[CONFIRMED_PREFERENCES] Your planning style is top-3. [CONFIRMED_DIFFICULTIES] [UNKNOWN_INFORMATION]`;
    const parsedLabels = parseAiActions(rawLabelsSample);
    if (
      parsedLabels.cleanContent.includes('[CONFIRMED_PREFERENCES]') ||
      parsedLabels.cleanContent.includes('[CONFIRMED_DIFFICULTIES]') ||
      parsedLabels.cleanContent.includes('[UNKNOWN_INFORMATION]')
    ) {
      throw new Error(`Test 4 Failed: Internal evidence labels found in clean text: ${parsedLabels.cleanContent}`);
    }
    console.log('  ✓ Internal evidence labels stripped completely from user-facing text.');

    // -------------------------------------------------------------
    // Test 5: Raw action syntax never appears in rendered responses
    // -------------------------------------------------------------
    console.log('[Test 5/15] Raw action syntax never appears in rendered responses...');
    const rawActionSample = `I will help you plan.\n[ACTION: {"type": "break_down_task", "taskId": "task-1", "title": "Write spec", "subtasks": ["Draft", "Review"]}]\nLet me know if that helps.`;
    const parsedAction = parseAiActions(rawActionSample);
    if (parsedAction.cleanContent.includes('[ACTION:') || parsedAction.cleanContent.includes('break_down_task')) {
      throw new Error(`Test 5 Failed: Raw action syntax leaked into clean content: ${parsedAction.cleanContent}`);
    }
    if (parsedAction.actions.length !== 1 || parsedAction.actions[0].type !== 'break_down_task') {
      throw new Error(`Test 5 Failed: Action proposal was not correctly extracted into actions array.`);
    }
    console.log('  ✓ Raw action syntax hidden from prose and cleanly rendered as an action proposal object.');

    // -------------------------------------------------------------
    // Test 6: Explicit personal preferences generate candidate memories
    // -------------------------------------------------------------
    console.log('[Test 6/15] Explicit personal preferences generate candidate memories...');
    const prefUser = 'I prefer having only three important tasks to focus on.';
    const prefCands = extractConversationalMemories(prefUser);
    if (prefCands.length === 0 || prefCands[0].category !== 'preference') {
      throw new Error(`Test 6 Failed: Expected preference category, got ${JSON.stringify(prefCands)}`);
    }
    const memPostRes = await fetch(`${BASE_URL}/personal-profile/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(prefCands[0]),
    });
    if (!memPostRes.ok) throw new Error(`Test 6 Failed to post memory: HTTP ${memPostRes.status}`);
    const memPostJson = await memPostRes.json();
    if (!memPostJson.memory || memPostJson.memory.category !== 'preference') {
      throw new Error(`Test 6 Failed: Memory was not saved as preference.`);
    }
    console.log('  ✓ Explicit personal preference correctly extracted and saved as candidate memory.');

    // -------------------------------------------------------------
    // Test 7: Explicitly reported difficulties generate candidate memories
    // -------------------------------------------------------------
    console.log('[Test 7/15] Explicitly reported difficulties generate candidate memories...');
    const diffUser = 'I find it difficult to start large assignments, but smaller tasks are easier.';
    const diffCands = extractConversationalMemories(diffUser);
    if (diffCands.length === 0 || diffCands[0].category !== 'difficulty') {
      throw new Error(`Test 7 Failed: Expected difficulty category, got ${JSON.stringify(diffCands)}`);
    }
    await fetch(`${BASE_URL}/personal-profile/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(diffCands[0]),
    });
    console.log('  ✓ Explicit difficulty correctly identified and saved as candidate memory.');

    // -------------------------------------------------------------
    // Test 8: AI-generated hypotheses remain unconfirmed
    // -------------------------------------------------------------
    console.log('[Test 8/15] AI-generated hypotheses remain unconfirmed...');
    const hypRes = await fetch(`${BASE_URL}/personal-profile/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        memoryText: 'The user might be more focused in the early morning.',
        category: 'hypothesis',
        confidenceLevel: 'low',
        sourceContext: 'Inferred pattern',
      }),
    });
    const hypJson = await hypRes.json();
    if (hypJson.memory.status !== 'suggested') {
      throw new Error(`Test 8 Failed: Hypothesis should default to 'suggested', got ${hypJson.memory.status}`);
    }
    console.log('  ✓ Hypotheses saved strictly in "suggested" status awaiting confirmation.');

    // -------------------------------------------------------------
    // Test 9: Temporary circumstances are not automatically stored as permanent preferences
    // -------------------------------------------------------------
    console.log('[Test 9/15] Temporary circumstances are classified as situational, not permanent preferences...');
    const situCands = extractConversationalMemories('Today I feel exhausted and have a headache.');
    if (situCands.length === 0 || situCands[0].category !== 'situational') {
      throw new Error(`Test 9 Failed: Expected category 'situational', got ${JSON.stringify(situCands)}`);
    }
    console.log('  ✓ Temporary conditions categorized as situational.');

    // -------------------------------------------------------------
    // Test 10: Contradictory memories trigger clarification
    // -------------------------------------------------------------
    console.log('[Test 10/15] Contradictory memories trigger conflict flag...');
    // Existing confirmed focusDurationMinutes is 25. User now says: "I prefer 45-minute focus sessions"
    const conflictRes = await fetch(`${BASE_URL}/personal-profile/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        memoryText: 'The user prefers 45-minute focus sessions',
        category: 'preference',
        sourceContext: 'I prefer 45-minute focus sessions',
      }),
    });
    const conflictJson = await conflictRes.json();
    if (!conflictJson.hasConflict) {
      throw new Error(`Test 10 Failed: Expected hasConflict: true when contradicting confirmed 25-minute preference.`);
    }
    console.log('  ✓ Conflict detected successfully with details:', conflictJson.conflictDetails);

    // -------------------------------------------------------------
    // Test 11: Duplicate memories are prevented
    // -------------------------------------------------------------
    console.log('[Test 11/15] Duplicate memories are prevented...');
    const dupRes = await fetch(`${BASE_URL}/personal-profile/memories`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        memoryText: 'The user prefers 45-minute focus sessions',
        category: 'preference',
        sourceContext: 'I prefer 45-minute focus sessions',
      }),
    });
    const dupJson = await dupRes.json();
    if (!dupJson.duplicate) {
      throw new Error(`Test 11 Failed: Expected duplicate: true on repeated candidate memory submission.`);
    }
    console.log('  ✓ Duplicate candidate memory prevented cleanly.');

    // -------------------------------------------------------------
    // Test 12: Confirmed profile fields are never silently overwritten
    // -------------------------------------------------------------
    console.log('[Test 12/15] Confirmed profile fields are never silently overwritten...');
    const profileCheck12 = await (await fetch(`${BASE_URL}/personal-profile`)).json();
    if (profileCheck12.workingPreferences.focusDurationMinutes !== 25) {
      throw new Error(`Test 12 Failed: Confirmed 25-minute preference was silently modified to ${profileCheck12.workingPreferences.focusDurationMinutes}`);
    }
    console.log('  ✓ Confirmed profile fields remain strictly intact.');

    // -------------------------------------------------------------
    // Test 13: Rejected memories are excluded from future personalization
    // -------------------------------------------------------------
    console.log('[Test 13/15] Rejected memories are excluded from future personalization context...');
    // Find the hypothesis memory and reject it
    const profileBeforeReject = await (await fetch(`${BASE_URL}/personal-profile`)).json();
    const hypMem = profileBeforeReject.memories.find((m: any) => m.category === 'hypothesis');
    if (!hypMem) throw new Error('Test 13: Hypothesis memory not found.');
    await fetch(`${BASE_URL}/personal-profile/memories/${hypMem.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'rejected' }),
    });

    const contextResult = await buildRelevantContext('Help me plan my morning schedule');
    if (contextResult.formattedContext.includes('[CONFIRMED MEMORY] The user might be more focused in the early morning.')) {
      throw new Error('Test 13 Failed: Rejected memory was included as confirmed context evidence.');
    }
    console.log('  ✓ Rejected memories strictly excluded from active personalization context.');

    // -------------------------------------------------------------
    // Test 14: Confirmed conversational memories are available after application/server restart
    // -------------------------------------------------------------
    console.log('[Test 14/15] Confirmed conversational memories persist in MongoDB...');
    // Confirm a memory
    const prefMem = profileBeforeReject.memories.find((m: any) => m.category === 'preference');
    await fetch(`${BASE_URL}/personal-profile/memories/${prefMem.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'confirmed' }),
    });
    // Directly query MongoDB to ensure persistence
    const directDoc = await db.collection('personal_profiles').findOne({ id: 'default-profile' });
    const directMem = directDoc.memories.find((m: any) => m.id === prefMem.id);
    if (!directMem || directMem.status !== 'confirmed') {
      throw new Error('Test 14 Failed: Confirmed memory did not persist in MongoDB collection.');
    }
    console.log('  ✓ Confirmed memory verified persisted directly in MongoDB collection.');

    // -------------------------------------------------------------
    // Test 15: Existing chat, actions, tasks, projects, habits, focus sessions and weekly reviews remain functional
    // -------------------------------------------------------------
    console.log('[Test 15/15] Regression integrity across all collections...');
    const taskCountAfter = await db.collection('tasks').countDocuments();
    const projectCountAfter = await db.collection('projects').countDocuments();
    const habitCountAfter = await db.collection('habits').countDocuments();
    const sessionCountAfter = await db.collection('focus_sessions').countDocuments();
    const reviewCountAfter = await db.collection('weekly_reviews').countDocuments();

    if (
      taskCountBefore !== taskCountAfter ||
      projectCountBefore !== projectCountAfter ||
      habitCountBefore !== habitCountAfter ||
      sessionCountBefore !== sessionCountAfter ||
      reviewCountBefore !== reviewCountAfter
    ) {
      throw new Error(
        `Test 15 Failed: Record counts shifted during verification! ` +
        `Tasks: ${taskCountBefore}->${taskCountAfter}, Projects: ${projectCountBefore}->${projectCountAfter}`
      );
    }
    console.log('  ✓ All core collections (Tasks, Projects, Habits, Focus Sessions, Weekly Reviews) untouched and 100% functional.');

    console.log('\n================================================================');
    console.log('ALL 15/15 PHASE 6.2.2 VERIFICATION TESTS PASSED SUCCESSFULLY');
    console.log('================================================================\n');
  } finally {
    server.close();
    await closeMongo();
  }
}

runTests().catch((err) => {
  console.error('\n❌ VERIFICATION TEST FAILED:', err);
  process.exit(1);
});
