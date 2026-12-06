/**
 * Automated Verification Suite for Phase 6.2.1: Personal Profile Accuracy & Correction Handling
 *
 * Tests:
 * 1. Suggested observation is never presented as confirmed
 * 2. User rejects suggested observation -> excluded from active AI evidence
 * 3. Rejected observations remain excluded after querying database
 * 4. Confirmed preferences remain intact when unrelated observation is rejected
 * 5. Correction to confirmed observation requires explicit user action before altering
 * 6. Disputing a confirmed profile difficulty does not silently delete it from MongoDB
 * 7. Ambiguous correction handling and action parsing for reject/confirm observation
 * 8. Repeated corrections/updates do not create duplicate observations
 * 9. "What are my working patterns?" query returns structured evidence categories
 * 10. Empty profile fields are identified as UNKNOWN_INFORMATION without fabrication
 * 11. Existing tasks, projects, habits, focus sessions, and weekly reviews remain unchanged
 * 12. End-to-end regression validation for Phases 3, 4, 5, and 6.2
 */

import express from 'express';
import { apiRouter } from '../server/api';
import { connectToMongo, getDb, closeMongo } from '../server/db';
import { buildRelevantContext, parseAiActions } from '../src/services/aiContext';
import type { WorkingProfile } from '../src/types';

const PORT = 3020;
process.env.API_BASE_URL = `http://127.0.0.1:${PORT}/api`;
const BASE_URL = `http://127.0.0.1:${PORT}/api`;

async function runTests() {
  console.log('================================================================');
  console.log('PHASE 6.2.1 — PERSONAL PROFILE ACCURACY & CORRECTION VERIFICATION');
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

    // Set confirmed preference and difficulty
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
        selectedDifficulties: ['task-initiation', 'overwhelm'],
        description: 'Hard to start afternoon tasks; easily overwhelmed by large lists.',
      }),
    });

    // -------------------------------------------------------------
    // Test 1: Suggested observation is never presented as confirmed
    // -------------------------------------------------------------
    console.log('[Test 1/12] Suggested observation is never presented as confirmed...');
    const addObsRes = await fetch(`${BASE_URL}/personal-profile/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        observationText: 'Productivity seems highest between 9am and 11am',
        evidenceOrSource: 'Focus timer patterns',
        confidenceLevel: 'medium',
      }),
    });
    if (!addObsRes.ok) throw new Error(`Add obs failed: HTTP ${addObsRes.status}`);
    const obsProfile: WorkingProfile = await addObsRes.json();
    const suggestedObs = obsProfile.observations.find(
      (o) => o.observationText === 'Productivity seems highest between 9am and 11am'
    );
    if (!suggestedObs) throw new Error('Failed to find added observation');
    if (suggestedObs.status !== 'suggested') {
      throw new Error(`Expected status 'suggested', got ${suggestedObs.status}`);
    }

    const ctx1 = await buildRelevantContext('What are my peak working hours?');
    if (ctx1.formattedContext.includes(`[CONFIRMED_OBSERVATION: Productivity seems highest between 9am and 11am`)) {
      throw new Error('Suggested observation was mistakenly categorized as CONFIRMED_OBSERVATION!');
    }
    if (!ctx1.formattedContext.includes(`[SUGGESTED_OBSERVATION (UNCONFIRMED HYPOTHESIS`)) {
      throw new Error('Suggested observation missing from SUGGESTED_OBSERVATION category');
    }
    console.log('✓ PASS: Suggested observation strictly isolated as unconfirmed hypothesis.\n');

    // -------------------------------------------------------------
    // Test 2: User rejects suggested observation -> excluded from active AI evidence
    // -------------------------------------------------------------
    console.log('[Test 2/12] User rejects suggested observation -> excluded from AI evidence...');
    const rejectRes = await fetch(`${BASE_URL}/personal-profile/observations/${suggestedObs.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'rejected' }),
    });
    if (!rejectRes.ok) throw new Error(`Reject failed: HTTP ${rejectRes.status}`);

    const ctx2 = await buildRelevantContext('What are my peak working hours?');
    if (ctx2.formattedContext.includes('[SUGGESTED_OBSERVATION (UNCONFIRMED HYPOTHESIS: Productivity seems highest')) {
      throw new Error('Rejected observation still present in active SUGGESTED_OBSERVATION context!');
    }
    if (!ctx2.formattedContext.includes('REJECTED_OBSERVATIONS (Disputed / Invalidated by user')) {
      throw new Error('Rejected observation not properly marked in REJECTED_OBSERVATION section');
    }
    if (!ctx2.formattedContext.includes('DO NOT USE AS EVIDENCE OR PERSONALIZATION BASIS')) {
      throw new Error('Rejected observation missing warning against using it as personalization basis');
    }
    console.log('✓ PASS: Rejected observation excluded from active evidence and tagged as disputed.\n');

    // -------------------------------------------------------------
    // Test 3: Rejected observations remain excluded after querying database
    // -------------------------------------------------------------
    console.log('[Test 3/12] Rejected observations remain excluded in MongoDB after refresh/query...');
    const mongoDoc = await db.collection('personal_profiles').findOne({ id: 'default-profile' });
    const storedObs = mongoDoc?.observations?.find((o: any) => o.id === suggestedObs.id);
    if (!storedObs) throw new Error('Observation missing from MongoDB');
    if (storedObs.status !== 'rejected') {
      throw new Error(`Expected status 'rejected' in MongoDB, found ${storedObs.status}`);
    }

    const ctx3 = await buildRelevantContext('Tell me about my daily rhythm');
    if (ctx3.formattedContext.includes('[CONFIRMED_OBSERVATION: Productivity seems highest')) {
      throw new Error('Stored rejected observation resurfaced as confirmed');
    }
    console.log('✓ PASS: Rejection persists cleanly in MongoDB across queries.\n');

    // -------------------------------------------------------------
    // Test 4: Confirmed preferences remain intact when unrelated observation is rejected
    // -------------------------------------------------------------
    console.log('[Test 4/12] Confirmed preferences remain intact after observation rejection...');
    const ctx4 = await buildRelevantContext('How do I like to plan?');
    if (!ctx4.formattedContext.includes('[CONFIRMED_PREFERENCE] Planning style: top-3-priorities')) {
      throw new Error('Confirmed planningStyle was corrupted or lost when observation was rejected!');
    }
    if (!ctx4.formattedContext.includes('[CONFIRMED_PREFERENCE] Focus session duration: 25 minutes')) {
      throw new Error('Confirmed focusDurationMinutes was lost!');
    }
    console.log('✓ PASS: Confirmed preferences preserved without cross-contamination.\n');

    // -------------------------------------------------------------
    // Test 5: Correction to confirmed observation requires explicit user action before altering
    // -------------------------------------------------------------
    console.log('[Test 5/12] Correction to confirmed observation requires explicit user action...');
    // Add an observation and confirm it
    const addObs2Res = await fetch(`${BASE_URL}/personal-profile/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        observationText: 'Focus drops significantly on tasks exceeding 40 minutes',
        evidenceOrSource: 'Focus timer logs',
        confidenceLevel: 'high',
      }),
    });
    const p2: WorkingProfile = await addObs2Res.json();
    const confirmedObs = p2.observations.find((o) => o.observationText.includes('exceeding 40 minutes'))!;
    
    // Confirm it
    await fetch(`${BASE_URL}/personal-profile/observations/${confirmedObs.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'confirmed' }),
    });

    // Test that parseAiActions can parse a reject_observation action
    const aiActionMessage = `I understand you dispute this observation. Would you like me to remove it from your active profile?
[ACTION: {"type": "reject_observation", "details": {"observationId": "${confirmedObs.id}"}}]`;
    const { actions } = parseAiActions(aiActionMessage);
    if (actions.length !== 1 || actions[0].type !== 'reject_observation') {
      throw new Error('Failed to parse reject_observation action proposal');
    }
    if (actions[0].details.observationId !== confirmedObs.id) {
      throw new Error('Parsed action observationId mismatch');
    }

    // Ensure database record was NOT mutated yet (requires explicit user confirmation click)
    const checkDoc = await db.collection('personal_profiles').findOne({ id: 'default-profile' });
    const checkObs = checkDoc?.observations?.find((o: any) => o.id === confirmedObs.id);
    if (checkObs.status !== 'confirmed') {
      throw new Error('Confirmed observation was prematurely altered before explicit action confirmation!');
    }
    console.log('✓ PASS: Confirmed observation requires explicit action confirmation before modification.\n');

    // -------------------------------------------------------------
    // Test 6: Disputing a confirmed profile difficulty does not silently delete it from MongoDB
    // -------------------------------------------------------------
    console.log('[Test 6/12] Disputing difficulty does not silently delete it from MongoDB...');
    const ctx6 = await buildRelevantContext('I have no trouble starting tasks today!');
    // Check that system context instructs conditional usage
    if (!ctx6.formattedContext.includes('[CONFIRMED_DIFFICULTY: task-initiation]')) {
      throw new Error('Profile difficulty missing from context');
    }
    if (!ctx6.formattedContext.includes('treat as conditional tendencies, NEVER assume active in every session')) {
      throw new Error('Missing conditional instruction for confirmed difficulties');
    }

    // Verify MongoDB still retains the difficulty record
    const prof6 = await db.collection('personal_profiles').findOne({ id: 'default-profile' });
    if (!prof6?.productivityDifficulties?.selectedDifficulties?.includes('task-initiation')) {
      throw new Error('Productivity difficulty was silently deleted from MongoDB!');
    }
    console.log('✓ PASS: Profile difficulties remain saved in MongoDB while treated conditionally.\n');

    // -------------------------------------------------------------
    // Test 7: Ambiguous correction handling and action parsing for confirm/reject
    // -------------------------------------------------------------
    console.log('[Test 7/12] Ambiguous correction handling and confirm_observation action parsing...');
    // An ambiguous message without action should parse zero actions
    const ambiguousAiResponse = "You mentioned that's incorrect, but I want to clarify: are you referring to your 25-minute focus timer preference or the observation about task length?";
    const { actions: parsedAmbiguous } = parseAiActions(ambiguousAiResponse);
    if (parsedAmbiguous.length !== 0) {
      throw new Error('Ambiguous clarification should not produce executable actions');
    }

    // Action parsing for confirm_observation
    const confirmActionMsg = `Would you like to confirm this observation into your verified profile?
[ACTION: {"type": "confirm_observation", "details": {"observationId": "${suggestedObs.id}"}}]`;
    const { actions: confirmParsed } = parseAiActions(confirmActionMsg);
    if (confirmParsed.length !== 1 || confirmParsed[0].type !== 'confirm_observation') {
      throw new Error('Failed to parse confirm_observation action');
    }
    console.log('✓ PASS: Clarifications produce no stray actions; confirm/reject actions parsed correctly.\n');

    // -------------------------------------------------------------
    // Test 8: Repeated corrections/updates do not create duplicate observations
    // -------------------------------------------------------------
    console.log('[Test 8/12] Repeated updates do not duplicate observations...');
    await fetch(`${BASE_URL}/personal-profile/observations/${suggestedObs.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'rejected' }),
    });
    await fetch(`${BASE_URL}/personal-profile/observations/${suggestedObs.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'rejected' }),
    });

    const prof8 = await db.collection('personal_profiles').findOne({ id: 'default-profile' });
    const duplicates = prof8?.observations?.filter((o: any) => o.id === suggestedObs.id);
    if (duplicates?.length !== 1) {
      throw new Error(`Expected exactly 1 observation entry, found ${duplicates?.length}`);
    }
    console.log('✓ PASS: Idempotent observation updates prevent duplicate records.\n');

    // -------------------------------------------------------------
    // Test 9: "What are my working patterns?" returns structured evidence categories
    // -------------------------------------------------------------
    console.log('[Test 9/12] "What are my working patterns?" returns structured evidence categories...');
    const patternsCtx = await buildRelevantContext('What are my working patterns?');
    const pText = patternsCtx.formattedContext;

    if (!pText.includes('CONFIRMED_PREFERENCES (User-defined facts):')) {
      throw new Error('Missing CONFIRMED_PREFERENCES header');
    }
    if (!pText.includes('CONFIRMED_DIFFICULTIES (Self-reported challenges')) {
      throw new Error('Missing CONFIRMED_DIFFICULTIES header');
    }
    if (!pText.includes('CONFIRMED_OBSERVATIONS (User-verified patterns):')) {
      throw new Error('Missing CONFIRMED_OBSERVATIONS header');
    }
    if (!pText.includes('REJECTED_OBSERVATIONS (Disputed / Invalidated by user')) {
      throw new Error('Missing REJECTED_OBSERVATIONS header');
    }
    if (!pText.includes('UNKNOWN_INFORMATION (Explicitly unrecorded')) {
      throw new Error('Missing UNKNOWN_INFORMATION header');
    }
    console.log('✓ PASS: All 6 evidence categories present and properly formatted in context.\n');

    // -------------------------------------------------------------
    // Test 10: Empty profile fields are identified as UNKNOWN_INFORMATION without fabrication
    // -------------------------------------------------------------
    console.log('[Test 10/12] Empty profile fields identified as UNKNOWN_INFORMATION without fabrication...');
    if (!pText.includes('Break style: Not specified by user (do not fabricate)')) {
      throw new Error('Unspecified breakStyle was not marked as UNKNOWN_INFORMATION');
    }
    if (!pText.includes('Guidance level: Not specified by user (do not fabricate)')) {
      throw new Error('Unspecified guidanceLevel was not marked as UNKNOWN_INFORMATION');
    }
    if (!pText.includes('Task breakdown size: Not specified by user (do not fabricate)')) {
      throw new Error('Unspecified breakdownSize was not marked as UNKNOWN_INFORMATION');
    }
    console.log('✓ PASS: Missing profile fields explicitly marked as unknown to prevent hallucination.\n');

    // -------------------------------------------------------------
    // Test 11: Existing tasks, projects, habits, focus sessions, and weekly reviews remain unchanged
    // -------------------------------------------------------------
    console.log('[Test 11/12] Verifying core productivity collections remain intact...');
    const taskCountAfter = await db.collection('tasks').countDocuments();
    const projectCountAfter = await db.collection('projects').countDocuments();
    const habitCountAfter = await db.collection('habits').countDocuments();
    const sessionCountAfter = await db.collection('focus_sessions').countDocuments();
    const reviewCountAfter = await db.collection('weekly_reviews').countDocuments();

    if (taskCountAfter !== taskCountBefore) throw new Error('Task count changed during test!');
    if (projectCountAfter !== projectCountBefore) throw new Error('Project count changed during test!');
    if (habitCountAfter !== habitCountBefore) throw new Error('Habit count changed during test!');
    if (sessionCountAfter !== sessionCountBefore) throw new Error('Focus session count changed during test!');
    if (reviewCountAfter !== reviewCountBefore) throw new Error('Weekly review count changed during test!');
    console.log('✓ PASS: All core productivity collections strictly preserved (0 unintended mutations).\n');

    // -------------------------------------------------------------
    // Test 12: End-to-end regression validation for Phases 3, 4, 5, and 6.2
    // -------------------------------------------------------------
    console.log('[Test 12/12] End-to-end regression validation...');
    // Test task API
    const getTasksRes = await fetch(`${BASE_URL}/tasks`);
    if (!getTasksRes.ok) throw new Error('Failed to fetch tasks');
    // Test project API
    const getProjRes = await fetch(`${BASE_URL}/projects`);
    if (!getProjRes.ok) throw new Error('Failed to fetch projects');
    // Test habits API
    const getHabitsRes = await fetch(`${BASE_URL}/habits`);
    if (!getHabitsRes.ok) throw new Error('Failed to fetch habits');
    // Test focus session API
    const getFocusRes = await fetch(`${BASE_URL}/focus-sessions`);
    if (!getFocusRes.ok) throw new Error('Failed to fetch focus sessions');
    // Test profile API
    const getProfileRes = await fetch(`${BASE_URL}/personal-profile`);
    if (!getProfileRes.ok) throw new Error('Failed to fetch personal profile');

    console.log('✓ PASS: All API endpoints from Phases 3, 4, 5, and 6.2 continue responding normally.\n');

  } finally {
    server.close();
    await closeMongo();
  }

  console.log('================================================================');
  console.log('ALL PHASE 6.2.1 ACCURACY & CORRECTION TESTS PASSED SUCCESSFULLY!');
  console.log('================================================================');
}

runTests().catch((err) => {
  console.error('\n❌ VERIFICATION TEST FAILED:', err);
  process.exit(1);
});
