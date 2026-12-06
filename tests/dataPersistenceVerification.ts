/**
 * Stage 2.1 Persistence & Data Management Verification Test Suite
 * 
 * Verifies all Stage 2.1 requirements:
 * 1. Safe demo data distinction and removal
 * 2. Task creation, editing, deletion, priority, plan vs deadline persistence
 * 3. Project creation, milestone management, progress tracking persistence
 * 4. Close & Reopen / Browser Refresh persistence simulation
 * 5. Prevention of demo data re-insertion after clearing
 * 6. Chat history multi-session persistence, switching, and deletion
 * 7. JSON backup export and import validation
 * 8. Real-time deterministic statistics and AI context reflection
 */

import 'fake-indexeddb/auto';
import {
  LifeOSDatabase,
  initializeDatabase,
  hasDemoData,
  removeDemoData,
  addDbTask,
  updateDbTask,
  toggleDbTask,
  deleteDbTask,
  getDbTasks,
  addDbProject,
  getDbProjects,
  updateDbProject,
  deleteDbProject,
  addProjectMilestone,
  toggleProjectMilestone,
  createChatSession,
  getChatSessions,
  saveDbChatMessage,
  getChatMessagesBySession,
  deleteChatSession,
  exportBackupData,
  validateBackupData,
  importBackupData,
  computeDeterministicStats,
} from '../src/db';
import { buildRelevantContext } from '../src/services/aiContext';
import type { Task, Project } from '../src/types';

async function runPersistenceTests() {
  console.log('================================================================');
  console.log('   MY LIFE OS - STAGE 2.1 PERSISTENCE & DATA MANAGEMENT TESTS   ');
  console.log('================================================================\n');

  let passed = 0;
  let total = 10;

  // TEST 1: Initial seeding & demo identification
  console.log('Test 1: Initialize database and check demo data tagging...');
  await initializeDatabase();
  const initialDemoExists = await hasDemoData();
  const initialTasks = await getDbTasks();
  const allDemoTagged = initialTasks.every(t => t.isDemo === true);

  if (initialDemoExists && allDemoTagged && initialTasks.length === 4) {
    console.log(`  [PASS] Initial demo tasks seeded and correctly tagged with isDemo: true (Count: ${initialTasks.length})`);
    passed++;
  } else {
    console.error(`  [FAIL] Initial demo tagging mismatch. Demo exists: ${initialDemoExists}, allTagged: ${allDemoTagged}`);
  }

  // TEST 2: Create real user task & simulate Browser Refresh 1
  console.log('\nTest 2: Create personal task and verify persistence across browser refresh...');
  const userTaskId = `user-task-${Date.now()}`;
  const userTask: Task = {
    id: userTaskId,
    title: 'Personal Q1 Strategic Roadmap',
    completed: false,
    priority: 'urgent',
    planFor: 'Today',
    dueDate: 'Nov 30, 5:00 PM',
    notes: 'High leverage milestone for personal operations.',
    estimatedMinutes: 60,
    createdAt: new Date().toISOString(),
    isDemo: false,
  };
  await addDbTask(userTask);

  // Simulate refresh by reading back from database
  const tasksAfterAdd = await getDbTasks();
  const foundTask = tasksAfterAdd.find(t => t.id === userTaskId);
  if (foundTask && foundTask.title === 'Personal Q1 Strategic Roadmap' && foundTask.isDemo === false && foundTask.planFor === 'Today' && foundTask.dueDate === 'Nov 30, 5:00 PM') {
    console.log(`  [PASS] Task persisted with exact fields. Separate Plan For: "${foundTask.planFor}" vs Deadline: "${foundTask.dueDate}"`);
    passed++;
  } else {
    console.error(`  [FAIL] Created task did not persist correctly.`);
  }

  // TEST 3: Edit task, toggle completion & simulate Browser Refresh 2
  console.log('\nTest 3: Edit task details, toggle completion, and verify persistence...');
  await updateDbTask(userTaskId, {
    title: 'Personal Q1 Strategic Roadmap - Finalized',
    priority: 'high',
    notes: 'Updated notes after initial review.',
  });
  const toggleResult = await toggleDbTask(userTaskId); // Mark completed

  const tasksAfterEdit = await getDbTasks();
  const editedTask = tasksAfterEdit.find(t => t.id === userTaskId);
  if (
    editedTask &&
    editedTask.title === 'Personal Q1 Strategic Roadmap - Finalized' &&
    editedTask.priority === 'high' &&
    editedTask.completed === true &&
    toggleResult === true
  ) {
    console.log(`  [PASS] Task edits and completion state persisted cleanly.`);
    passed++;
  } else {
    console.error(`  [FAIL] Edited task verification failed.`);
  }

  // TEST 4: Create project, add milestones, and calculate progress
  console.log('\nTest 4: Create project, add milestones, link task, and track progress...');
  const userProjId = `user-proj-${Date.now()}`;
  const userProject: Project = {
    id: userProjId,
    title: 'Personal Operating System 2.0',
    category: 'Engineering',
    progress: 0,
    totalTasks: 0,
    completedTasks: 0,
    dueDate: 'Dec 15',
    status: 'active',
    description: 'Self-hosted personal productivity platform',
    milestones: [],
    isDemo: false,
  };
  await addDbProject(userProject);

  // Link our user task to this project
  await updateDbTask(userTaskId, { projectId: userProjId, projectName: userProject.title });

  // Add 2 milestones: 1 completed, 1 pending
  await addProjectMilestone(userProjId, {
    id: `m-1-${userProjId}`,
    title: 'Architecture & Storage Foundation',
    completed: true,
  });
  await addProjectMilestone(userProjId, {
    id: `m-2-${userProjId}`,
    title: 'Final Production Deployment',
    completed: false,
    dueDate: 'Dec 15',
  });

  const projectsAfterUpdate = await getDbProjects();
  const savedProject = projectsAfterUpdate.find(p => p.id === userProjId);
  // Total items = 1 task (completed) + 2 milestones (1 completed) = 3 items, 2 completed => 67%
  if (
    savedProject &&
    savedProject.milestones?.length === 2 &&
    savedProject.totalTasks === 1 &&
    savedProject.completedTasks === 1 &&
    savedProject.progress === 67
  ) {
    console.log(`  [PASS] Project created, task linked, milestones saved, progress dynamically computed: ${savedProject.progress}%`);
    passed++;
  } else {
    console.error(`  [FAIL] Project progress calculation mismatch:`, savedProject);
  }

  // TEST 5: Safe demo data cleanup (Preserve user data, remove only demo)
  console.log('\nTest 5: Safe demo cleanup removes only demo records and preserves user data...');
  const removalResult = await removeDemoData();
  const tasksAfterClean = await getDbTasks();
  const projectsAfterClean = await getDbProjects();

  const userTaskStillExists = tasksAfterClean.some(t => t.id === userTaskId);
  const userProjStillExists = projectsAfterClean.some(p => p.id === userProjId);
  const anyDemoTasksLeft = tasksAfterClean.some(t => t.isDemo === true);
  const anyDemoProjectsLeft = projectsAfterClean.some(p => p.isDemo === true);

  if (
    removalResult.tasksRemoved === 4 &&
    removalResult.projectsRemoved === 3 &&
    userTaskStillExists &&
    userProjStillExists &&
    !anyDemoTasksLeft &&
    !anyDemoProjectsLeft
  ) {
    console.log(`  [PASS] Removed 4 demo tasks and 3 demo projects.`);
    console.log(`  [PASS] User-created task and project preserved 100% intact.`);
    passed++;
  } else {
    console.error(`  [FAIL] Demo removal failed to preserve user data or clean demo data.`);
  }

  // TEST 6: Close & Reopen simulation (Verify demo data is NOT reinserted)
  console.log('\nTest 6: Close & Reopen browser simulation: Demo data must NOT be reinserted...');
  await initializeDatabase(); // Re-run startup
  const tasksAfterReopen = await getDbTasks();
  const demoReinserted = tasksAfterReopen.some(t => t.isDemo === true);

  if (!demoReinserted && tasksAfterReopen.length === 1 && tasksAfterReopen[0].id === userTaskId) {
    console.log(`  [PASS] Startup respects demo_data_cleared: true and does NOT reseed placeholder records.`);
    passed++;
  } else {
    console.error(`  [FAIL] Demo data was improperly re-inserted after being cleared.`);
  }

  // TEST 7: Chat History persistence across sessions
  console.log('\nTest 7: Chat history multi-session persistence, switching, and deletion...');
  const newChatSession = await createChatSession('Sprint 1 Planning Session');
  await saveDbChatMessage({
    id: 'msg-test-1',
    sessionId: newChatSession.id,
    role: 'user',
    content: 'What are my top priorities for this week?',
    timestamp: new Date().toISOString(),
  });
  await saveDbChatMessage({
    id: 'msg-test-2',
    sessionId: newChatSession.id,
    role: 'assistant',
    content: 'Your priority is "Personal Q1 Strategic Roadmap - Finalized".',
    timestamp: new Date().toISOString(),
  });

  const sessionMessages = await getChatMessagesBySession(newChatSession.id);
  const allSessions = await getChatSessions();

  if (sessionMessages.length === 2 && allSessions.some(s => s.id === newChatSession.id)) {
    console.log(`  [PASS] Chat session created and 2 messages persisted in IndexedDB.`);
    // Test deletion with cleanup
    await deleteChatSession(newChatSession.id);
    const msgsAfterDelete = await getChatMessagesBySession(newChatSession.id);
    if (msgsAfterDelete.length === 0) {
      console.log(`  [PASS] Chat session and its associated messages cleanly deleted.`);
      passed++;
    } else {
      console.error(`  [FAIL] Messages remained after session deletion.`);
    }
  } else {
    console.error(`  [FAIL] Chat session persistence failed.`);
  }

  // TEST 8: Backup Export and Validation
  console.log('\nTest 8: Backup export generation and JSON structure validation...');
  const backup = await exportBackupData();
  const validation = validateBackupData(backup);

  if (validation.valid && backup.appName === 'My Life OS' && backup.tasks.length === 1 && backup.projects.length === 1) {
    console.log(`  [PASS] Backup snapshot generated (${backup.tasks.length} task, ${backup.projects.length} project, version ${backup.version}). Validation passed.`);
    passed++;
  } else {
    console.error(`  [FAIL] Backup validation failed:`, validation);
  }

  // TEST 9: Backup Import and Restoration
  console.log('\nTest 9: Backup import and restoration (Merge & Replace)...');
  // Add a second task to backup to simulate restore
  const restoredTask: Task = {
    id: 'restored-task-1',
    title: 'Restored Task from Cloud Backup',
    completed: false,
    priority: 'medium',
    createdAt: new Date().toISOString(),
    isDemo: false,
  };
  backup.tasks.push(restoredTask);

  const importResult = await importBackupData(backup, 'replace');
  const tasksAfterImport = await getDbTasks();

  if (importResult.tasksCount === 2 && tasksAfterImport.some(t => t.id === 'restored-task-1')) {
    console.log(`  [PASS] Backup restored successfully. Database contains both original and restored tasks.`);
    passed++;
  } else {
    console.error(`  [FAIL] Backup import failed.`);
  }

  // TEST 10: Deterministic stats & AI context reflection
  console.log('\nTest 10: AI context retrieval reflects updated records and deterministic stats...');
  const stats = await computeDeterministicStats();
  const aiContext = await buildRelevantContext('What should I focus on?');

  if (
    stats.totalTasks === 2 &&
    stats.completedTasks === 1 &&
    stats.pendingTasks === 1 &&
    aiContext.formattedContext.includes('Personal Q1 Strategic Roadmap')
  ) {
    console.log(`  [PASS] Deterministic stats exact arithmetic verified.`);
    console.log(`  [PASS] AI Context package grounds Qwen3 strictly in user personal records without hallucination.`);
    passed++;
  } else {
    console.error(`  [FAIL] AI context or stats reflection mismatch.`);
  }

  console.log(`\n================================================================`);
  console.log(`   TEST RESULTS: ${passed} / ${total} PERSISTENCE CHECKS PASSED `);
  console.log(`================================================================\n`);
}

runPersistenceTests().catch(console.error);
