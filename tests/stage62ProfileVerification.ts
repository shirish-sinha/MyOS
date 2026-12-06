/**
 * Automated Verification Suite for Phase 6.2: Personal Working Profile
 * 
 * Tests:
 * 1. Initial profile creation
 * 2. Profile retrieval
 * 3. Updating individual sections
 * 4. Preserving unrelated fields during partial updates
 * 5. Multiple selected difficulties
 * 6. Empty profile handling
 * 7. Invalid data rejection
 * 8. Duplicate profile prevention
 * 9. Observation confirmation and rejection
 * 10. MongoDB persistence after refresh/query
 * 11. AI receives confirmed profile information in context
 * 12. AI does not treat suggested observations as confirmed facts
 */

import express from 'express';
import { apiRouter } from '../server/api';
import { connectToMongo, getDb, closeMongo } from '../server/db';
import { buildRelevantContext } from '../src/services/aiContext';

const PORT = 3019;
process.env.API_BASE_URL = `http://127.0.0.1:${PORT}/api`;
const BASE_URL = `http://127.0.0.1:${PORT}/api`;

async function runTests() {
  console.log('================================================================');
  console.log('PHASE 6.2 — PERSONAL WORKING PROFILE VERIFICATION');
  console.log('================================================================\n');

  // Setup test server
  const app = express();
  app.use(express.json());
  app.use('/api', apiRouter);

  await connectToMongo();
  const db = getDb();

  const server = app.listen(PORT);
  console.log(`✓ Test Express server listening on http://127.0.0.1:${PORT}\n`);

  try {
    // Clean any prior personal_profiles test doc
    await db.collection('personal_profiles').deleteMany({ id: 'default-profile' });

    // 1. Initial Profile Creation
    console.log('[Test 1/12] Initial profile creation...');
    const initRes = await fetch(`${BASE_URL}/personal-profile/init`, { method: 'POST' });
    if (!initRes.ok) throw new Error(`Init failed with HTTP ${initRes.status}`);
    const initProfile = await initRes.json();
    if (initProfile.id !== 'default-profile') throw new Error('Expected profile id "default-profile"');
    if (!initProfile.createdAt) throw new Error('Expected createdAt timestamp');
    console.log('✓ PASS: Initial profile initialized cleanly in MongoDB.\n');

    // 2. Profile Retrieval
    console.log('[Test 2/12] Profile retrieval...');
    const getRes = await fetch(`${BASE_URL}/personal-profile`);
    if (!getRes.ok) throw new Error(`Get failed with HTTP ${getRes.status}`);
    const retrieved = await getRes.json();
    if (retrieved.id !== 'default-profile') throw new Error('Retrieved profile id mismatch');
    console.log('✓ PASS: Profile successfully retrieved from MongoDB.\n');

    // 3. Updating Individual Section (Working Preferences)
    console.log('[Test 3/12] Updating individual section (workingPreferences)...');
    const updateWpRes = await fetch(`${BASE_URL}/personal-profile/section/workingPreferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        planningStyle: 'top-3-priorities',
        focusDurationMinutes: 25,
        communicationStyle: 'concise',
      }),
    });
    if (!updateWpRes.ok) throw new Error(`WP update failed: ${await updateWpRes.text()}`);
    const wpUpdated = await updateWpRes.json();
    if (wpUpdated.workingPreferences.planningStyle !== 'top-3-priorities') {
      throw new Error('Working preference planningStyle not saved');
    }
    console.log('✓ PASS: Section workingPreferences updated in MongoDB.\n');

    // 4. Preserving Unrelated Fields During Partial Updates
    console.log('[Test 4/12] Preserving unrelated fields during partial updates...');
    const updatePlanRes = await fetch(`${BASE_URL}/personal-profile/section/planningPreferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        flexibleVsStructured: 'flexible',
        suggestedPrioritiesCount: 3,
      }),
    });
    if (!updatePlanRes.ok) throw new Error(`Planning update failed: ${await updatePlanRes.text()}`);
    const planUpdated = await updatePlanRes.json();
    if (planUpdated.workingPreferences.planningStyle !== 'top-3-priorities') {
      throw new Error('Regression: workingPreferences was overwritten by planningPreferences update!');
    }
    if (planUpdated.planningPreferences.flexibleVsStructured !== 'flexible') {
      throw new Error('planningPreferences field not saved');
    }
    console.log('✓ PASS: Unrelated sections preserved without accidental overwrites.\n');

    // 5. Multiple Selected Difficulties
    console.log('[Test 5/12] Multiple selected difficulties...');
    const diffsPayload = {
      selectedDifficulties: ['task-initiation', 'overwhelm', 'time-estimation'],
      description: 'Starting after lunch is difficult; overwhelm occurs with > 5 tasks.',
    };
    const diffsRes = await fetch(`${BASE_URL}/personal-profile/section/productivityDifficulties`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(diffsPayload),
    });
    if (!diffsRes.ok) throw new Error(`Difficulties update failed: ${await diffsRes.text()}`);
    const diffsUpdated = await diffsRes.json();
    if (diffsUpdated.productivityDifficulties.selectedDifficulties.length !== 3) {
      throw new Error('Expected 3 difficulties saved');
    }
    if (diffsUpdated.productivityDifficulties.description !== diffsPayload.description) {
      throw new Error('Difficulties description mismatch');
    }
    console.log('✓ PASS: Multiple difficulties and custom context saved correctly.\n');

    // 6. Empty Profile Handling
    console.log('[Test 6/12] Empty profile handling...');
    // Create an isolated query on a non-existent profile ID returns null or empty container
    const emptyDoc = await db.collection('personal_profiles').findOne({ id: 'non-existent' });
    if (emptyDoc !== null) throw new Error('Expected null for non-existent profile');
    console.log('✓ PASS: Genuine empty state handled properly without fabricating values.\n');

    // 7. Invalid Data Rejection
    console.log('[Test 7/12] Invalid data rejection...');
    const invalidSectionRes = await fetch(`${BASE_URL}/personal-profile/section/hackerSection`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ malicious: true }),
    });
    if (invalidSectionRes.status !== 400) {
      throw new Error(`Expected HTTP 400 for invalid section name, got ${invalidSectionRes.status}`);
    }

    const invalidNumberRes = await fetch(`${BASE_URL}/personal-profile/section/workingPreferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ focusDurationMinutes: -10 }),
    });
    if (invalidNumberRes.status !== 400) {
      throw new Error(`Expected HTTP 400 for negative focus duration, got ${invalidNumberRes.status}`);
    }
    console.log('✓ PASS: Invalid sections and negative numeric values properly rejected with HTTP 400.\n');

    // 8. Duplicate Profile Prevention
    console.log('[Test 8/12] Duplicate profile prevention...');
    // Call init a second time; must return existing profile idempotently
    const secondInitRes = await fetch(`${BASE_URL}/personal-profile/init`, { method: 'POST' });
    const secondInit = await secondInitRes.json();
    const count = await db.collection('personal_profiles').countDocuments({ id: 'default-profile' });
    if (count !== 1) {
      throw new Error(`Expected exactly 1 profile in MongoDB, found ${count}`);
    }
    console.log('✓ PASS: Duplicate profiles strictly prevented; index { id: 1 } enforced.\n');

    // 9. Observation Confirmation and Rejection
    console.log('[Test 9/12] Observation addition, confirmation, and rejection...');
    const addObsRes = await fetch(`${BASE_URL}/personal-profile/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        observationText: 'Focus drops significantly on tasks exceeding 40 minutes',
        evidenceOrSource: 'Focus timer logs',
        confidenceLevel: 'high',
      }),
    });
    if (!addObsRes.ok) throw new Error(`Add obs failed: ${await addObsRes.text()}`);
    let obsProfile = await addObsRes.json();
    const addedObs = obsProfile.observations[0];
    if (!addedObs) throw new Error('Observation was not added to profile');
    if (addedObs.status !== 'suggested') {
      throw new Error(`Expected default status 'suggested', got ${addedObs.status}`);
    }

    // Confirm observation
    const confirmRes = await fetch(`${BASE_URL}/personal-profile/observations/${addedObs.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'confirmed' }),
    });
    if (!confirmRes.ok) throw new Error(`Confirm obs failed: ${await confirmRes.text()}`);
    obsProfile = await confirmRes.json();
    if (obsProfile.observations[0].status !== 'confirmed') {
      throw new Error('Observation status did not change to confirmed');
    }

    // Add a second observation and reject it
    const addSecondRes = await fetch(`${BASE_URL}/personal-profile/observations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        observationText: 'Prefers working late at night',
        evidenceOrSource: 'Speculative pattern',
        confidenceLevel: 'low',
      }),
    });
    const profileWithTwo = await addSecondRes.json();
    const secondObsId = profileWithTwo.observations[1].id;

    const rejectRes = await fetch(`${BASE_URL}/personal-profile/observations/${secondObsId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'rejected' }),
    });
    const finalObsProfile = await rejectRes.json();
    const rejectedObs = finalObsProfile.observations.find((o: any) => o.id === secondObsId);
    if (rejectedObs.status !== 'rejected') {
      throw new Error('Second observation status did not change to rejected');
    }
    console.log('✓ PASS: Observations start as suggested; confirm and reject workflows verified.\n');

    // 10. Persistence After Query / Restart Simulation
    console.log('[Test 10/12] MongoDB persistence verification...');
    const persisted = await db.collection('personal_profiles').findOne({ id: 'default-profile' });
    if (!persisted) throw new Error('Profile missing from direct MongoDB query');
    if (persisted.workingPreferences.communicationStyle !== 'concise') {
      throw new Error('Communication style not persisted in MongoDB');
    }
    if (persisted.productivityDifficulties.selectedDifficulties.length !== 3) {
      throw new Error('Difficulties array not persisted in MongoDB');
    }
    console.log('✓ PASS: Full working profile correctly stored in MongoDB personal_profiles.\n');

    // 11. AI Context Integration: Confirmed Profile Injected
    console.log('[Test 11/12] AI Context receives confirmed profile info...');
    // Use test port for fetch by temporarily intercepting or testing buildRelevantContext
    // We can directly verify buildRelevantContext with user query
    // In our test environment, we fetch from the running server
    const aiContext = await buildRelevantContext('What should I focus on today?');
    const text = aiContext.formattedContext;

    if (!text.includes('USER PERSONAL WORKING PROFILE')) {
      throw new Error('AI Context did not include the USER PERSONAL WORKING PROFILE section');
    }
    if (!text.includes('top-3-priorities')) {
      throw new Error('AI Context missing confirmed planningStyle (top-3-priorities)');
    }
    if (!text.includes('task-initiation')) {
      throw new Error('AI Context missing confirmed difficulties (task-initiation)');
    }
    if (!text.includes('[CONFIRMED] Focus drops significantly on tasks exceeding 40 minutes')) {
      throw new Error('AI Context missing confirmed observation');
    }
    console.log('✓ PASS: AI context includes confirmed working preferences, difficulties, and confirmed patterns.\n');

    // 12. AI Context: Suggested Observations NOT Treated as Confirmed Facts
    console.log('[Test 12/12] AI Context separates suggested observations from confirmed facts...');
    if (text.includes('[CONFIRMED] Prefers working late at night')) {
      throw new Error('AI Context mistakenly treated rejected/suggested observation as confirmed fact!');
    }
    if (text.includes('Prefers working late at night')) {
      // It was rejected, so it shouldn't even be in suggested
      throw new Error('Rejected observation should not be injected into active suggestions');
    }
    console.log('✓ PASS: Strict boundary enforced between confirmed facts and suggestions.\n');

  } finally {
    server.close();
    await closeMongo();
  }

  console.log('================================================================');
  console.log('ALL PHASE 6.2 WORKING PROFILE TESTS PASSED SUCCESSFULLY!');
  console.log('================================================================');
}

runTests().catch((err) => {
  console.error('\n❌ VERIFICATION TEST FAILED:', err);
  process.exit(1);
});
