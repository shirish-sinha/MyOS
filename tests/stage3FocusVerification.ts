/**
 * Stage 3 Focus Mode Verification Test Suite
 *
 * Verifies:
 *  1. Focus Session creation in MongoDB with accurate timestamp targets
 *  2. Duration validation (rejects invalid, negative, or zero durations)
 *  3. Task association (links existing task and taskTitle)
 *  4. Single active session enforcement (cancels previous uncompleted session)
 *  5. Pause and Resume transitions with accurate remainingMs tracking
 *  6. Session completion and accurate statistics calculation (only completed sessions count)
 *  7. Reset/Cancellation behavior (uncompleted sessions do not count towards stats)
 */

process.env.NODE_ENV = 'test';

import http from 'http';
import { app } from '../server/index';
import { connectToMongo, closeMongo, getDb } from '../server/db';

const PORT = 3014;
const BASE = `http://127.0.0.1:${PORT}/api`;

async function main() {
  console.log('================================================================');
  console.log('PHASE 3 — FOCUS MODE & PERSISTENT TIMER VERIFICATION');
  console.log('================================================================\n');

  let server: http.Server | null = null;
  const createdTestSessionIds: string[] = [];

  try {
    await connectToMongo();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(PORT, '127.0.0.1', () => resolve()));
    console.log(`✓ Test Express server listening on http://127.0.0.1:${PORT}\n`);

    const db = getDb();

    // -------------------------------------------------------------
    // Test 1: Duration validation
    // -------------------------------------------------------------
    console.log('[Test 1/7] Testing duration validation on POST /api/focus-sessions...');
    const invalidRes1 = await fetch(`${BASE}/focus-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationMs: 0 }),
    });
    if (invalidRes1.status !== 400) {
      throw new Error(`Expected HTTP 400 for durationMs=0, got ${invalidRes1.status}`);
    }

    const invalidRes2 = await fetch(`${BASE}/focus-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationMs: -5000 }),
    });
    if (invalidRes2.status !== 400) {
      throw new Error(`Expected HTTP 400 for durationMs=-5000, got ${invalidRes2.status}`);
    }

    const invalidRes3 = await fetch(`${BASE}/focus-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationMs: 'invalid' }),
    });
    if (invalidRes3.status !== 400) {
      throw new Error(`Expected HTTP 400 for non-numeric durationMs, got ${invalidRes3.status}`);
    }
    console.log('✓ PASS: Invalid, negative, and non-numeric durations rejected with HTTP 400.\n');

    // -------------------------------------------------------------
    // Test 2: Start session with accurate timestamp target & task linking
    // -------------------------------------------------------------
    console.log('[Test 2/7] Creating valid focus session with task association...');
    // Create or find a test task
    const testTaskId = `test-task-${Date.now()}`;
    await db.collection('tasks').insertOne({
      _id: testTaskId,
      id: testTaskId,
      title: 'Focus Mode Verification Task',
      completed: false,
      priority: 'high',
      createdAt: new Date().toISOString(),
    });

    const duration25Min = 25 * 60 * 1000;
    const createRes = await fetch(`${BASE}/focus-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        durationMs: duration25Min,
        taskId: testTaskId,
      }),
    });

    if (createRes.status !== 201) {
      throw new Error(`Failed to create session: HTTP ${createRes.status}`);
    }
    const session1 = await createRes.json();
    createdTestSessionIds.push(session1.id);

    if (session1.status !== 'running') {
      throw new Error(`Expected status 'running', got '${session1.status}'`);
    }
    if (session1.taskId !== testTaskId) {
      throw new Error(`Expected taskId '${testTaskId}', got '${session1.taskId}'`);
    }
    if (session1.taskTitle !== 'Focus Mode Verification Task') {
      throw new Error(`Expected resolved taskTitle 'Focus Mode Verification Task', got '${session1.taskTitle}'`);
    }

    const startTimeMs = new Date(session1.startTime).getTime();
    const endTimeMs = new Date(session1.endTime).getTime();
    const targetDiff = endTimeMs - startTimeMs;
    if (Math.abs(targetDiff - duration25Min) > 100) {
      throw new Error(`Expected endTime - startTime = ${duration25Min}, got ${targetDiff}`);
    }
    console.log(`✓ PASS: Session created (${session1.id}) with accurate target timestamp & linked task title.\n`);

    // -------------------------------------------------------------
    // Test 3: Prevention of multiple concurrent active timers
    // -------------------------------------------------------------
    console.log('[Test 3/7] Verifying single active session enforcement...');
    const createRes2 = await fetch(`${BASE}/focus-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationMs: 15 * 60 * 1000 }),
    });
    const session2 = await createRes2.json();
    createdTestSessionIds.push(session2.id);

    // Verify session1 was automatically transitioned to 'cancelled' in MongoDB
    const session1Reload = await db.collection('focus_sessions').findOne({ id: session1.id });
    if (session1Reload?.status !== 'cancelled') {
      throw new Error(`Expected session1 to be cancelled when session2 started, got ${session1Reload?.status}`);
    }
    if (session2.status !== 'running') {
      throw new Error(`Expected session2 to be running, got ${session2.status}`);
    }
    console.log('✓ PASS: Previous active session automatically cancelled to prevent duplicate running timers.\n');

    // -------------------------------------------------------------
    // Test 4: Pause and Resume transitions
    // -------------------------------------------------------------
    console.log('[Test 4/7] Testing Pause and Resume lifecycle...');
    const remainingTime = 12 * 60 * 1000;
    const pauseRes = await fetch(`${BASE}/focus-sessions/${session2.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'paused',
        pausedAt: new Date().toISOString(),
        remainingMs: remainingTime,
      }),
    });
    const session2Paused = await pauseRes.json();
    if (session2Paused.status !== 'paused' || session2Paused.remainingMs !== remainingTime) {
      throw new Error(`Pause failed: status=${session2Paused.status}, remainingMs=${session2Paused.remainingMs}`);
    }

    const newEndTime = new Date(Date.now() + remainingTime).toISOString();
    const resumeRes = await fetch(`${BASE}/focus-sessions/${session2.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'running',
        resumedAt: new Date().toISOString(),
        endTime: newEndTime,
      }),
    });
    const session2Resumed = await resumeRes.json();
    if (session2Resumed.status !== 'running' || session2Resumed.endTime !== newEndTime) {
      throw new Error(`Resume failed: status=${session2Resumed.status}`);
    }
    console.log('✓ PASS: Pause and Resume accurately update session status, remainingMs, and endTime in MongoDB.\n');

    // -------------------------------------------------------------
    // Test 5: Session completion
    // -------------------------------------------------------------
    console.log('[Test 5/7] Testing session completion...');
    const completeRes = await fetch(`${BASE}/focus-sessions/${session2.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        status: 'completed',
        completedAt: new Date().toISOString(),
        actualDurationMs: 15 * 60 * 1000,
      }),
    });
    const session2Completed = await completeRes.json();
    if (session2Completed.status !== 'completed' || !session2Completed.completedAt) {
      throw new Error(`Completion failed: status=${session2Completed.status}`);
    }
    console.log('✓ PASS: Session marked completed with completedAt and actualDurationMs recorded.\n');

    // -------------------------------------------------------------
    // Test 6: Reset / Cancel does not count as completed
    // -------------------------------------------------------------
    console.log('[Test 6/7] Testing reset/cancellation on active session...');
    const createRes3 = await fetch(`${BASE}/focus-sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ durationMs: 30 * 60 * 1000 }),
    });
    const session3 = await createRes3.json();
    createdTestSessionIds.push(session3.id);

    // Cancel / Reset session3
    const cancelRes = await fetch(`${BASE}/focus-sessions/${session3.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'cancelled' }),
    });
    const session3Cancelled = await cancelRes.json();
    if (session3Cancelled.status !== 'cancelled') {
      throw new Error(`Cancel failed: status=${session3Cancelled.status}`);
    }
    console.log('✓ PASS: Session reset marks session as cancelled in MongoDB.\n');

    // -------------------------------------------------------------
    // Test 7: Real MongoDB statistics calculation
    // -------------------------------------------------------------
    console.log('[Test 7/7] Verifying statistics from completed MongoDB records...');
    const statsRes = await fetch(`${BASE}/focus-sessions/stats`);
    const statsData = await statsRes.json();

    // From our test runs, exactly session2 was completed (15 mins)
    // session1 was cancelled, session3 was cancelled
    const dbCompletedCount = await db.collection('focus_sessions').countDocuments({ status: 'completed' });
    if (statsData.totalCompletedSessions !== dbCompletedCount) {
      throw new Error(
        `Stats mismatch: endpoint returned ${statsData.totalCompletedSessions}, but DB has ${dbCompletedCount}`
      );
    }

    if (statsData.totalFocusMinutes < 15) {
      throw new Error(`Expected at least 15 focus minutes, got ${statsData.totalFocusMinutes}`);
    }
    console.log(`✓ PASS: Focus stats accurately calculated from completed sessions (${statsData.totalCompletedSessions} completed, ${statsData.totalFocusMinutes} min total, ${statsData.todayFocusMinutes} min today).\n`);

    // Clean up test data
    console.log('Cleaning up test records from MongoDB...');
    await db.collection('focus_sessions').deleteMany({ id: { $in: createdTestSessionIds } });
    await db.collection('tasks').deleteOne({ id: testTaskId });
    console.log('✓ Cleaned up test sessions and test task.\n');

    console.log('================================================================');
    console.log('ALL PHASE 3 FOCUS TIMER TESTS PASSED SUCCESSFULLY!');
    console.log('================================================================');
  } catch (err) {
    console.error('\n❌ TEST FAILED:', err);
    process.exitCode = 1;
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await closeMongo();
    process.exit(process.exitCode || 0);
  }
}

main();
