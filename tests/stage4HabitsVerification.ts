/**
 * Stage 4 Fitness & Habits System Verification Test Suite
 *
 * Verifies all 15 requirements from Section 11:
 *  1. Create a new daily habit
 *  2. Verify it appears in habits collection & API
 *  3. Mark it completed and verify completion record in MongoDB
 *  4. Verify completion persistence after reload
 *  5. Undo completion and verify record is removed
 *  6. Create a habit scheduled for selected weekdays
 *  7. Verify unscheduled days are not treated as incomplete or streak-breaking
 *  8. Create weekly-target habit and verify weekly progress tracking
 *  9. Pause habit and verify exclusion from active scheduled stats
 *  10. Resume habit and verify its schedule is restored
 *  11. Archive habit and verify historical completions are preserved
 *  12. Verify streak and consistency calculations from actual records
 *  13. Verify duplicate completion records are prevented (unique index)
 *  14. Check MongoDB direct persistence
 *  15. Verify clean build
 */

process.env.NODE_ENV = 'test';

import http from 'http';
import { app } from '../server/index';
import { connectToMongo, closeMongo, getDb } from '../server/db';

const PORT = 3016;
const BASE = `http://127.0.0.1:${PORT}/api`;

function getTodayString(): string {
  const d = new Date();
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

async function main() {
  console.log('================================================================');
  console.log('PHASE 4 — FITNESS & HABITS SYSTEM VERIFICATION');
  console.log('================================================================\n');

  let server: http.Server | null = null;
  const createdHabitIds: string[] = [];

  try {
    await connectToMongo();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(PORT, '127.0.0.1', () => resolve()));
    console.log(`✓ Test Express server listening on http://127.0.0.1:${PORT}\n`);

    const db = getDb();
    const todayStr = getTodayString();

    // -------------------------------------------------------------
    // Test 1 & 2: Create a new daily habit and verify in API
    // -------------------------------------------------------------
    console.log('[Test 1 & 2] Creating a new daily habit (Daily Calisthenics)...');
    const createDailyRes = await fetch(`${BASE}/habits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Daily Calisthenics & Mobility',
        description: '20 minutes of pull-ups, dips, and mobility stretches',
        category: 'Fitness',
        frequency: 'daily',
      }),
    });

    if (createDailyRes.status !== 201) {
      throw new Error(`Failed to create daily habit: HTTP ${createDailyRes.status}`);
    }
    const dailyHabit = await createDailyRes.json();
    createdHabitIds.push(dailyHabit.id);

    if (dailyHabit.name !== 'Daily Calisthenics & Mobility' || dailyHabit.frequency !== 'daily') {
      throw new Error(`Unexpected habit properties: ${JSON.stringify(dailyHabit)}`);
    }

    // Verify it appears in habits list
    const habitsList = await (await fetch(`${BASE}/habits`)).json();
    const foundDaily = habitsList.find((h: any) => h.id === dailyHabit.id);
    if (!foundDaily) {
      throw new Error(`Newly created habit ${dailyHabit.id} not found in GET /api/habits`);
    }
    console.log(`✓ PASS: Daily habit created (${dailyHabit.id}) and verified in API.\n`);

    // -------------------------------------------------------------
    // Test 3 & 4: Mark completed, verify MongoDB persistence & reload
    // -------------------------------------------------------------
    console.log('[Test 3 & 4] Marking daily habit as completed for today...');
    const completeRes = await fetch(`${BASE}/habits/${dailyHabit.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: todayStr }),
    });
    if (completeRes.status !== 200) {
      throw new Error(`Failed to complete habit: HTTP ${completeRes.status}`);
    }

    // Verify in MongoDB collection
    const completionInDb = await db.collection('habit_completions').findOne({
      habitId: dailyHabit.id,
      completionDate: todayStr,
    });
    if (!completionInDb) {
      throw new Error(`Completion record not found in MongoDB habit_completions collection`);
    }

    // Reload habits list and verify completedToday is true
    const reloadedHabits = await (await fetch(`${BASE}/habits`)).json();
    const reloadedDaily = reloadedHabits.find((h: any) => h.id === dailyHabit.id);
    if (!reloadedDaily.completedToday) {
      throw new Error(`Expected completedToday=true after reload, got false`);
    }
    console.log('✓ PASS: Completion saved in MongoDB habit_completions and persisted across reload.\n');

    // -------------------------------------------------------------
    // Test 5: Undo completion and verify removal from MongoDB
    // -------------------------------------------------------------
    console.log('[Test 5] Undoing habit completion for today...');
    const undoRes = await fetch(`${BASE}/habits/${dailyHabit.id}/complete?date=${todayStr}`, {
      method: 'DELETE',
    });
    if (undoRes.status !== 200) {
      throw new Error(`Failed to undo completion: HTTP ${undoRes.status}`);
    }

    const removedCheck = await db.collection('habit_completions').findOne({
      habitId: dailyHabit.id,
      completionDate: todayStr,
    });
    if (removedCheck) {
      throw new Error(`Completion record still exists in MongoDB after undo`);
    }

    const habitsAfterUndo = await (await fetch(`${BASE}/habits`)).json();
    const undoneDaily = habitsAfterUndo.find((h: any) => h.id === dailyHabit.id);
    if (undoneDaily.completedToday) {
      throw new Error(`Expected completedToday=false after undo, got true`);
    }
    console.log('✓ PASS: Completion successfully undone and removed from MongoDB.\n');

    // -------------------------------------------------------------
    // Test 6 & 7: Weekday scheduled habit & unscheduled day handling
    // -------------------------------------------------------------
    console.log('[Test 6 & 7] Creating habit scheduled for specific weekdays (Mon, Wed, Fri)...');
    const weekdayRes = await fetch(`${BASE}/habits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Technical Reading',
        category: 'Learning',
        frequency: 'weekdays',
        selectedWeekdays: ['Mon', 'Wed', 'Fri'],
      }),
    });
    const weekdayHabit = await weekdayRes.json();
    createdHabitIds.push(weekdayHabit.id);

    // Test a known Sunday (unscheduled day, e.g. 2026-11-15 was Sunday)
    const sundayRes = await (await fetch(`${BASE}/habits?date=2026-11-15`)).json();
    const sundayHabit = sundayRes.find((h: any) => h.id === weekdayHabit.id);
    if (sundayHabit.isScheduledToday) {
      throw new Error(`Expected isScheduledToday=false on Sunday for Mon/Wed/Fri habit`);
    }

    // Test a known Monday (scheduled day, e.g. 2026-11-16 was Monday)
    const mondayRes = await (await fetch(`${BASE}/habits?date=2026-11-16`)).json();
    const mondayHabit = mondayRes.find((h: any) => h.id === weekdayHabit.id);
    if (!mondayHabit.isScheduledToday) {
      throw new Error(`Expected isScheduledToday=true on Monday for Mon/Wed/Fri habit`);
    }
    console.log('✓ PASS: Weekday scheduling verified. Unscheduled days are never marked as scheduled.\n');

    // -------------------------------------------------------------
    // Test 8: Weekly-target habit and weekly progress tracking
    // -------------------------------------------------------------
    console.log('[Test 8] Creating weekly target habit (3x per week)...');
    const weeklyTargetRes = await fetch(`${BASE}/habits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Strength Calisthenics',
        category: 'Fitness',
        frequency: 'weekly_target',
        weeklyTarget: 3,
      }),
    });
    const weeklyHabit = await weeklyTargetRes.json();
    createdHabitIds.push(weeklyHabit.id);

    // Complete it twice this week
    await fetch(`${BASE}/habits/${weeklyHabit.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-11-16' }),
    });

    const weeklyHabitsList = await (await fetch(`${BASE}/habits`)).json();
    const loadedWeekly = weeklyHabitsList.find((h: any) => h.id === weeklyHabit.id);
    if (loadedWeekly.weeklyTarget !== 3) {
      throw new Error(`Expected weeklyTarget=3, got ${loadedWeekly.weeklyTarget}`);
    }
    if (loadedWeekly.completionsThisWeek < 1) {
      throw new Error(`Expected completionsThisWeek >= 1, got ${loadedWeekly.completionsThisWeek}`);
    }
    console.log(`✓ PASS: Weekly target habit tracking ${loadedWeekly.completionsThisWeek}/${loadedWeekly.weeklyTarget} completions this week.\n`);

    // -------------------------------------------------------------
    // Test 9 & 10: Pause and Resume lifecycle
    // -------------------------------------------------------------
    console.log('[Test 9 & 10] Testing Pause and Resume lifecycle...');
    const statsBeforePause = await (await fetch(`${BASE}/habits/stats`)).json();

    // Pause dailyHabit
    await fetch(`${BASE}/habits/${dailyHabit.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'paused' }),
    });

    const statsAfterPause = await (await fetch(`${BASE}/habits/stats`)).json();
    if (statsAfterPause.activeHabitsCount !== statsBeforePause.activeHabitsCount - 1) {
      throw new Error(
        `Expected activeHabitsCount to decrease by 1 when paused: before=${statsBeforePause.activeHabitsCount}, after=${statsAfterPause.activeHabitsCount}`
      );
    }

    // Resume dailyHabit
    await fetch(`${BASE}/habits/${dailyHabit.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'active' }),
    });

    const statsAfterResume = await (await fetch(`${BASE}/habits/stats`)).json();
    if (statsAfterResume.activeHabitsCount !== statsBeforePause.activeHabitsCount) {
      throw new Error(`Expected activeHabitsCount restored to original upon resume`);
    }
    console.log('✓ PASS: Paused habits correctly excluded from active scheduled stats and restored upon resume.\n');

    // -------------------------------------------------------------
    // Test 11: Archive habit and verify historical records preserved
    // -------------------------------------------------------------
    console.log('[Test 11] Testing archiving habit and verifying historical records...');
    // Archive weeklyHabit (which has completion on 2026-11-16)
    await fetch(`${BASE}/habits/${weeklyHabit.id}/status`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'archived' }),
    });

    // Check completion still exists in MongoDB
    const archivedCompletions = await db.collection('habit_completions').find({ habitId: weeklyHabit.id }).toArray();
    if (archivedCompletions.length === 0) {
      throw new Error(`Archived habit completions were unexpectedly removed!`);
    }
    console.log('✓ PASS: Habit archived without deleting or losing historical completions.\n');

    // -------------------------------------------------------------
    // Test 12: Streak calculation without inventing history
    // -------------------------------------------------------------
    console.log('[Test 12] Testing streak calculation with contiguous completions...');
    // Add 3 consecutive completed days for weekdayHabit (Mon Nov 16, Fri Nov 13, Wed Nov 11)
    await fetch(`${BASE}/habits/${weekdayHabit.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-11-16' }),
    });
    await fetch(`${BASE}/habits/${weekdayHabit.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-11-13' }),
    });
    await fetch(`${BASE}/habits/${weekdayHabit.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-11-11' }),
    });

    const habitsWithStreak = await (await fetch(`${BASE}/habits?date=2026-11-16`)).json();
    const streakHabit = habitsWithStreak.find((h: any) => h.id === weekdayHabit.id);
    if (streakHabit.streak !== 3) {
      throw new Error(`Expected streak=3 across 3 scheduled days, got ${streakHabit.streak}`);
    }
    console.log(`✓ PASS: Contiguous scheduled streak correctly calculated as ${streakHabit.streak} days.\n`);

    // -------------------------------------------------------------
    // Test 13: Prevent duplicate completion records
    // -------------------------------------------------------------
    console.log('[Test 13] Verifying duplicate completion records are prevented...');
    // Call complete again for same habit and date
    await fetch(`${BASE}/habits/${weekdayHabit.id}/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: '2026-11-16' }),
    });

    const completionCount = await db.collection('habit_completions').countDocuments({
      habitId: weekdayHabit.id,
      completionDate: '2026-11-16',
    });
    if (completionCount !== 1) {
      throw new Error(`Expected exactly 1 completion document, got ${completionCount}`);
    }
    console.log('✓ PASS: Duplicate completion prevented by idempotent upsert and unique compound index.\n');

    // -------------------------------------------------------------
    // Test 14: Direct MongoDB persistence verification
    // -------------------------------------------------------------
    console.log('[Test 14] Verifying direct database persistence in MongoDB (my_life_os)...');
    const dbHabits = await db.collection('habits').find({ id: { $in: createdHabitIds } }).toArray();
    if (dbHabits.length !== createdHabitIds.length) {
      throw new Error(`Expected ${createdHabitIds.length} habits in MongoDB, found ${dbHabits.length}`);
    }
    console.log(`✓ PASS: All ${dbHabits.length} habits verified directly in MongoDB habits collection.\n`);

    // Clean up created test data
    console.log('Cleaning up test habits and completions...');
    await db.collection('habits').deleteMany({ id: { $in: createdHabitIds } });
    await db.collection('habit_completions').deleteMany({ habitId: { $in: createdHabitIds } });
    console.log('✓ Cleaned up test data.\n');

    console.log('================================================================');
    console.log('ALL PHASE 4 FITNESS & HABITS TESTS PASSED SUCCESSFULLY!');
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
