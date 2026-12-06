import {
  apiGetTasks,
  apiGetProjects,
  apiGetDeterministicStats,
  apiGetHabits,
  apiGetPersonalProfile,
} from './api';
import {
  getDbTasks,
  getDbProjects,
  computeDeterministicStats,
  db,
} from '../db';
import type { Task, Project, AiActionProposal, DeterministicStats, WorkingProfile } from '../types';
import { detectProjectIntent } from './projectMatcher';
import {
  filterTasks,
  type ProjectFilterScope,
  type CompletionFilterScope,
  type TemporalFilterScope,
} from './hardFilters';
import { rankTasks } from './rankingEngine';
import {
  truncateContext,
  type ContextSectionInput,
} from './contextTruncation';

export interface RetrievedContext {
  formattedContext: string;
  stats: DeterministicStats;
  relevantTaskCount: number;
  relevantProjectCount: number;
  tasks: Task[];
  projects: Project[];
}

// Helper formatters
function formatTaskRecord(t: Task, matchedProjectTitle?: string): string {
  const statusStr = t.completed ? 'COMPLETED' : 'PENDING';
  const dueStr = t.dueDate ? `Deadline: ${t.dueDate}` : 'No deadline';
  const planStr = t.planFor ? `Plan For: ${t.planFor}` : 'No plan date';
  const estStr = t.estimatedMinutes ? `Est: ${t.estimatedMinutes}m` : '';
  const postStr = t.postponeCount ? `Postponed: ${t.postponeCount} times` : '';
  const projTitle = t.projectName ?? matchedProjectTitle;
  const projStr = projTitle ? `Project: [${projTitle}]` : (t.projectId ? `Project: [${t.projectId}]` : '');
  const notesStr = t.notes ? `Notes: "${t.notes}"` : '';

  let line = `- [ID: ${t.id}] "${t.title}" | Status: ${statusStr} | Priority: ${t.priority.toUpperCase()} | ${planStr} | ${dueStr} | ${projStr} ${estStr} ${postStr} ${notesStr}`.replace(/\s+/g, ' ').trim();
  if (t.subtasks && t.subtasks.length > 0) {
    line += `\n  Subtasks: ${t.subtasks.map((s) => `[${s.completed ? 'x' : ' '}] ${s.title}`).join(', ')}`;
  }
  return line;
}

function formatProjectRecord(p: Project): string {
  let line = `- [ID: ${p.id}] "${p.title}" (${p.category}) | Progress: ${p.progress}% (${p.completedTasks}/${p.totalTasks} tasks) | Due: ${p.dueDate} | Status: ${p.status}`;
  if (p.milestones && p.milestones.length > 0) {
    line += `\n  Milestones: ${p.milestones.map((m) => `${m.title} (${m.completed ? 'Done' : 'Incomplete'})`).join(', ')}`;
  }
  return line;
}

function formatHabitRecord(h: any): string {
  return `- "${h.name}" (${h.category}) | Current Streak: ${h.streak} days | Today: ${h.completedToday ? 'Completed' : 'Pending'}`;
}

function buildProfileText(workingProfile: WorkingProfile, queryLower: string): string {
  const profileLines: string[] = [];

  // CATEGORY 1: CONFIRMED_PREFERENCES (Explicitly chosen by user)
  const wp = workingProfile.workingPreferences || {};
  const confirmedPrefs: string[] = [];
  if (wp.planningStyle) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Planning style: ${wp.planningStyle}`);
  if (wp.taskBreakdownSize) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Task breakdown size: ${wp.taskBreakdownSize}`);
  if (wp.focusDurationMinutes) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Focus session duration: ${wp.focusDurationMinutes} minutes`);
  if (wp.breakStyle) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Break style: ${wp.breakStyle}`);
  if (wp.communicationStyle) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Communication style: ${wp.communicationStyle}`);
  if (wp.guidanceLevel) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Guidance level: ${wp.guidanceLevel}`);

  const pp = workingProfile.planningPreferences || {};
  if (pp.flexibleVsStructured) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Planning structure: ${pp.flexibleVsStructured}`);
  if (pp.dailyPlanningApproach) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Daily planning approach: ${pp.dailyPlanningApproach}`);
  if (pp.suggestedPrioritiesCount) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Suggested priorities limit: ${pp.suggestedPrioritiesCount}`);
  if (pp.preferredTaskDurationMinutes) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Preferred task duration: ${pp.preferredTaskDurationMinutes}m`);
  if (pp.unfinishedTasksHandling) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Handling unfinished tasks: ${pp.unfinishedTasksHandling}`);
  if (pp.nextActionChoiceStyle) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Next action style: ${pp.nextActionChoiceStyle}`);

  const ap = workingProfile.assistancePreferences || {};
  if (ap.initiationHelp) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Task initiation help: ${ap.initiationHelp}`);
  if (ap.overwhelmResponse) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Overwhelm response: ${ap.overwhelmResponse}`);
  if (ap.missedPlansHandling) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] When plans are missed: ${ap.missedPlansHandling}`);
  if (ap.resumeWorkHelp) confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Resuming work help: ${ap.resumeWorkHelp}`);
  if (ap.proactiveSmallerAlternatives !== undefined) {
    confirmedPrefs.push(`[CONFIRMED_PREFERENCE] Proactively suggest smaller alternatives: ${ap.proactiveSmallerAlternatives ? 'Yes' : 'No'}`);
  }

  profileLines.push('CONFIRMED_PREFERENCES (User-defined facts):');
  if (confirmedPrefs.length > 0) {
    confirmedPrefs.forEach((entry) => profileLines.push(`  * ${entry}`));
  } else {
    profileLines.push('  * None explicitly specified by user.');
  }

  // CATEGORY 2: CONFIRMED_DIFFICULTIES
  const pd = workingProfile.productivityDifficulties || { selectedDifficulties: [] };
  profileLines.push('');
  profileLines.push('CONFIRMED_DIFFICULTIES (Self-reported challenges; treat as conditional tendencies, NEVER assume active in every session or on any given day):');
  if (pd.selectedDifficulties && pd.selectedDifficulties.length > 0) {
    pd.selectedDifficulties.forEach((d) => profileLines.push(`  * [CONFIRMED_DIFFICULTY: ${d}]`));
    if (pd.description && pd.description.trim()) {
      profileLines.push(`  * User Context: "${pd.description.trim()}"`);
    }
  } else {
    profileLines.push('  * None recorded.');
  }

  // CATEGORY 3: CONFIRMED_OBSERVATIONS
  const confirmedObs = (workingProfile.observations || []).filter((o) => o.status === 'confirmed');
  profileLines.push('');
  profileLines.push('CONFIRMED_OBSERVATIONS (User-verified patterns):');
  if (confirmedObs.length > 0) {
    confirmedObs.forEach((o) => {
      profileLines.push(`  * [CONFIRMED] ${o.observationText} [CONFIRMED_OBSERVATION] (ID: ${o.id}, Confidence: ${o.confidenceLevel}, Source: ${o.evidenceOrSource})`);
    });
  } else {
    profileLines.push('  * None confirmed yet.');
  }

  // CATEGORY 4: SUGGESTED_OBSERVATIONS (Unconfirmed hypotheses)
  const suggestedObs = (workingProfile.observations || []).filter((o) => o.status === 'suggested');
  profileLines.push('');
  profileLines.push('SUGGESTED_OBSERVATIONS (Unconfirmed hypotheses - NEVER state these as facts. Only discuss as tentative observations):');
  if (suggestedObs.length > 0) {
    suggestedObs.forEach((o) => {
      profileLines.push(`  * [SUGGESTED_OBSERVATION (UNCONFIRMED HYPOTHESIS): ${o.observationText}] (ID: ${o.id}, Evidence: ${o.evidenceOrSource})`);
    });
  } else {
    profileLines.push('  * None currently suggested.');
  }

  // CATEGORY 5: REJECTED_OBSERVATIONS (Excluded from active evidence/personalization)
  const rejectedObs = (workingProfile.observations || []).filter((o) => o.status === 'rejected');
  const rejectedMemories = (workingProfile.memories || []).filter((m) => m.status === 'rejected');
  const isPatternOrProfileQuery =
    queryLower.includes('pattern') ||
    queryLower.includes('working') ||
    queryLower.includes('profile') ||
    queryLower.includes('observation') ||
    queryLower.includes('memory') ||
    queryLower.includes('correction') ||
    queryLower.includes('dispute') ||
    queryLower.includes('hour') ||
    queryLower.includes('review');

  if (isPatternOrProfileQuery) {
    profileLines.push('');
    profileLines.push('REJECTED_OBSERVATIONS (Disputed / Invalidated by user - EXCLUDED from evidence and personalization):');
    if (rejectedObs.length > 0 || rejectedMemories.length > 0) {
      rejectedObs.forEach((o) => {
        profileLines.push(`  * [REJECTED_OBSERVATION: "${o.observationText}"] (DO NOT USE AS EVIDENCE OR PERSONALIZATION BASIS)`);
      });
      rejectedMemories.forEach((m) => {
        profileLines.push(`  * [REJECTED_MEMORY: "${m.memoryText}"] (DO NOT USE AS EVIDENCE OR PERSONALIZATION BASIS)`);
      });
    } else {
      profileLines.push('  * None rejected.');
    }
  }

  // CATEGORY 5B: CONVERSATIONAL_MEMORIES (Phase 6.2.2)
  const confirmedMemories = (workingProfile.memories || []).filter((m) => m.status === 'confirmed');
  const suggestedMemories = (workingProfile.memories || []).filter((m) => m.status === 'suggested');

  profileLines.push('');
  profileLines.push('CONFIRMED_CONVERSATIONAL_MEMORIES (Verified insights learned from past conversations):');
  if (confirmedMemories.length > 0) {
    confirmedMemories.forEach((m) => {
      profileLines.push(`  * [CONFIRMED MEMORY] ${m.memoryText} (Category: ${m.category}, Recorded: ${m.dateRecorded})`);
    });
  } else {
    profileLines.push('  * None confirmed yet.');
  }

  profileLines.push('');
  profileLines.push('SUGGESTED_CONVERSATIONAL_MEMORIES (Tentative conversational observations - unconfirmed):');
  if (suggestedMemories.length > 0) {
    suggestedMemories.forEach((m) => {
      const conflictNote = m.hasConflict ? ` [CONFLICT: ${m.conflictDetails}]` : '';
      profileLines.push(`  * [SUGGESTED MEMORY: "${m.memoryText}"] (${m.category}, Evidence: ${m.sourceContext})${conflictNote}`);
    });
  } else {
    profileLines.push('  * None currently suggested.');
  }

  // CATEGORY 6: UNKNOWN_INFORMATION (Grounding: explicitly state what is not known)
  const missingKeys: string[] = [];
  if (!wp.planningStyle) missingKeys.push('Planning style: Not specified by user (do not fabricate)');
  if (!wp.taskBreakdownSize) missingKeys.push('Task breakdown size: Not specified by user (do not fabricate)');
  if (!wp.focusDurationMinutes) missingKeys.push('Focus duration: Not specified by user (do not fabricate)');
  if (!wp.breakStyle) missingKeys.push('Break style: Not specified by user (do not fabricate)');
  if (!wp.communicationStyle) missingKeys.push('Communication style: Not specified by user (do not fabricate)');
  if (!wp.guidanceLevel) missingKeys.push('Guidance level: Not specified by user (do not fabricate)');

  profileLines.push('');
  profileLines.push('UNKNOWN_INFORMATION (Explicitly unrecorded - state as unknown if asked; do not assume or fabricate):');
  if (missingKeys.length > 0) {
    missingKeys.forEach((k) => profileLines.push(`  * ${k}`));
  } else {
    profileLines.push('  * All core profile dimensions have been recorded by user.');
  }

  return profileLines.join('\n');
}

// ---------------------------------------------------------------------------
// Main Public Function: buildRelevantContext
// ---------------------------------------------------------------------------

/**
 * Builds a concise, relevant, grounded context package for Qwen3 8B.
 * Source of truth: MongoDB (with IndexedDB fallback).
 */
export async function buildRelevantContext(userQuery: string): Promise<RetrievedContext> {
  const queryLower = userQuery.toLowerCase();

  let allTasks: Task[] = [];
  let allProjects: Project[] = [];
  let stats: DeterministicStats;
  let habits: any[] = [];
  let workingProfile: WorkingProfile | null = null;
  let sourceLabel = 'MongoDB';

  try {
    // Primary Source of Truth: MongoDB via Express API
    const [fetchedTasks, fetchedProjects, fetchedStats, fetchedHabits, fetchedProfile] = await Promise.all([
      apiGetTasks(),
      apiGetProjects(),
      apiGetDeterministicStats(),
      apiGetHabits(),
      apiGetPersonalProfile().catch(() => null),
    ]);
    allTasks = fetchedTasks;
    allProjects = fetchedProjects;
    stats = fetchedStats;
    habits = fetchedHabits;
    workingProfile = fetchedProfile;
  } catch (err) {
    // Graceful fallback to local IndexedDB if MongoDB connection is interrupted
    console.warn('[AI Context] Falling back to IndexedDB records:', err);
    sourceLabel = 'IndexedDB Fallback';
    const [localTasks, localProjects, localStats, localHabits] = await Promise.all([
      getDbTasks(),
      getDbProjects(),
      computeDeterministicStats(),
      db.habits.toArray(),
    ]);
    allTasks = localTasks;
    allProjects = localProjects;
    stats = localStats;
    habits = localHabits;
  }

  // 1. Project-aware intent classification
  const projectIntent = detectProjectIntent(userQuery, allProjects);

  // 2. Intent classification heuristics
  const isCompletedQuery =
    queryLower.includes('completed') ||
    queryLower.includes('finished') ||
    queryLower.includes('done') ||
    queryLower.includes('what i did') ||
    queryLower.includes('what have i done') ||
    queryLower.includes('history');

  const isStandaloneQuery =
    queryLower.includes('standalone') ||
    queryLower.includes('without project') ||
    queryLower.includes('no project') ||
    queryLower.includes('unassigned');

  const isDailyPlanning =
    queryLower.includes('today') ||
    queryLower.includes('focus') ||
    queryLower.includes('plan') ||
    queryLower.includes('next') ||
    queryLower.includes('order') ||
    queryLower.includes('what should i') ||
    queryLower.includes('daily');

  const isStrictOverdueQuery =
    (queryLower.includes('behind') ||
     queryLower.includes('overdue') ||
     queryLower.includes('late') ||
     queryLower.includes('stuck') ||
     queryLower.includes('postpone') ||
     queryLower.includes('resume')) &&
    !isDailyPlanning;

  const isProjectFocus =
    queryLower.includes('project') ||
    queryLower.includes('projects') ||
    queryLower.includes('milestone') ||
    queryLower.includes('initiative');

  const isWeeklyOrReview =
    queryLower.includes('week') ||
    queryLower.includes('review') ||
    queryLower.includes('summar') ||
    queryLower.includes('progress');

  const isAllTasksQuery =
    queryLower.includes('all task') ||
    queryLower.includes('all the task') ||
    queryLower.includes('every task') ||
    queryLower.includes('both pending and completed') ||
    queryLower.includes('all work') ||
    queryLower.includes('entire task') ||
    queryLower.includes('entire project');

  const isOverviewOrReview =
    queryLower.includes('overview') ||
    queryLower.includes('review') ||
    queryLower.includes('progress') ||
    queryLower.includes('status') ||
    queryLower.includes('summary') ||
    queryLower.includes('summar');

  // 3. Composable Hard Filtering
  let projectFilterScope: ProjectFilterScope = 'all';
  let completionFilterScope: CompletionFilterScope = 'pending';
  let temporalFilterScope: TemporalFilterScope = 'all';

  let isSpecificProject = false;
  let matchedProject: Project | null = null;

  if (projectIntent.isProjectSpecific) {
    if (projectIntent.matchResult.kind === 'exact' || projectIntent.matchResult.kind === 'partial') {
      isSpecificProject = true;
      matchedProject = projectIntent.matchResult.matches[0];
      projectFilterScope = { kind: 'project', projectId: matchedProject.id };

      if (isCompletedQuery) {
        completionFilterScope = 'completed';
      } else if (isAllTasksQuery) {
        completionFilterScope = 'all';
      } else if (isOverviewOrReview) {
        completionFilterScope = 'all';
      } else {
        // Project-specific actionable work/planning requests default to pending
        completionFilterScope = 'pending';
      }
    }
  } else {
    if (isStandaloneQuery) {
      projectFilterScope = 'standalone';
    } else {
      projectFilterScope = 'all';
    }

    if (isCompletedQuery) {
      completionFilterScope = 'completed';
    } else if (isWeeklyOrReview || isAllTasksQuery) {
      completionFilterScope = 'all';
    } else {
      completionFilterScope = 'pending';
    }
  }

  // Strict overdue temporal filter applies orthogonally across both project and non-project scopes
  if (isStrictOverdueQuery) {
    temporalFilterScope = 'overdue';
    completionFilterScope = 'pending'; // Overdue tasks must strictly be pending
  }

  let filteredTasks: Task[] = [];
  if (projectIntent.isProjectSpecific && (projectIntent.matchResult.kind === 'none' || projectIntent.matchResult.kind === 'ambiguous')) {
    filteredTasks = [];
  } else {
    filteredTasks = filterTasks(allTasks, {
      projectScope: projectFilterScope,
      completionScope: completionFilterScope,
      temporalScope: temporalFilterScope,
      now: new Date(),
    });
  }

  // 4. Deterministic Relevance Ranking (complete inventory evaluated)
  const rankedScoredTasks = rankTasks(filteredTasks, {
    now: new Date(),
    isDailyPlanning,
    query: userQuery,
  });
  const rankedTasks = rankedScoredTasks.map((st) => st.task);

  // 5. Projects resolution
  let relevantProjects: Project[] = [];
  if (projectIntent.isProjectSpecific) {
    if (projectIntent.matchResult.kind === 'exact' || projectIntent.matchResult.kind === 'partial') {
      relevantProjects = [matchedProject!];
    } else if (projectIntent.matchResult.kind === 'ambiguous') {
      relevantProjects = projectIntent.matchResult.matches;
    } else {
      relevantProjects = [];
    }
  } else {
    if (isProjectFocus || isWeeklyOrReview) {
      relevantProjects = allProjects;
    } else {
      relevantProjects = allProjects.filter((p) => p.status === 'active');
    }
  }

  // 6. Scope & Intent Directive Construction
  const scopeDirectiveLines: string[] = [];

  if (projectIntent.isProjectSpecific) {
    if (projectIntent.matchResult.kind === 'none') {
      const target = projectIntent.targetName ? `"${projectIntent.targetName}"` : 'the requested name';
      scopeDirectiveLines.push(`Requested project ${target} was not found in ${sourceLabel}. No tasks retrieved.`);
      scopeDirectiveLines.push(`GROUNDING DIRECTIVE: Clearly inform the user that the requested project was not found in ${sourceLabel}. Do not invent tasks or projects, and do not substitute unrelated tasks.`);
    } else if (projectIntent.matchResult.kind === 'ambiguous') {
      const candidateList = projectIntent.matchResult.matches.map((p) => `"${p.title}"`).join(', ');
      scopeDirectiveLines.push(`Multiple projects matched the query: [${candidateList}].`);
      scopeDirectiveLines.push('GROUNDING DIRECTIVE: Do not guess or assume which project the user meant. Ask the user to clarify which project they are referring to among the candidate projects. Do not retrieve or propose tasks from any project until clarified.');
    } else if (matchedProject) {
      if (rankedTasks.length === 0) {
        scopeDirectiveLines.push(`Project "${matchedProject.title}" was found, but it currently has no associated tasks recorded in ${sourceLabel}.`);
        scopeDirectiveLines.push('GROUNDING DIRECTIVE: Inform the user that this project exists but has zero associated tasks. Do not invent tasks.');
      } else {
        scopeDirectiveLines.push(`[SCOPED TO PROJECT: "${matchedProject.title}" (ID: ${matchedProject.id})]`);
        if (isCompletedQuery) {
          scopeDirectiveLines.push('GROUNDING DIRECTIVE: The user asked for completed tasks for this project. These tasks represent past accomplishments. Do not present them as pending work.');
        } else if (isStrictOverdueQuery) {
          scopeDirectiveLines.push(`GROUNDING DIRECTIVE: Strictly confirmed overdue pending tasks for project "${matchedProject.title}". Do not include completed tasks or tasks due in the future.`);
        } else if (completionFilterScope === 'all') {
          scopeDirectiveLines.push(`GROUNDING DIRECTIVE: Both pending and completed tasks are included for project context. Clearly distinguish completed tasks from pending tasks. Do not recommend completed tasks as unfinished work.`);
        } else {
          scopeDirectiveLines.push(`GROUNDING DIRECTIVE: Only discuss and act on pending tasks associated with project "${matchedProject.title}". Do not introduce tasks from other projects.`);
        }
      }
    }
  } else {
    const suggestedCount = workingProfile?.planningPreferences?.suggestedPrioritiesCount ?? 7;
    if (isStandaloneQuery) {
      scopeDirectiveLines.push('[SCOPED TO STANDALONE TASKS (No Project)]');
      scopeDirectiveLines.push('GROUNDING DIRECTIVE: The user asked for standalone tasks without an assigned project. Only standalone tasks are retrieved.');
    } else if (isCompletedQuery) {
      scopeDirectiveLines.push('[COMPLETED TASKS RETRIEVAL]');
      scopeDirectiveLines.push('GROUNDING DIRECTIVE: The user asked for completed tasks. These tasks represent past accomplishments. Do not present them as pending work.');
    } else if (isStrictOverdueQuery) {
      scopeDirectiveLines.push('[OVERDUE TASKS RETRIEVAL]');
      scopeDirectiveLines.push('GROUNDING DIRECTIVE: Strictly confirmed overdue pending tasks with deadlines in the past. Do not include tasks due today or future tasks.');
    } else {
      scopeDirectiveLines.push('[GENERAL PLANNING & TASK RETRIEVAL]');
      scopeDirectiveLines.push(`RECOMMENDATION GUIDANCE: Recommend top ${suggestedCount} tasks to the user based on relevance score, priority, and deadlines.`);
      scopeDirectiveLines.push(`GROUNDING DIRECTIVE: Base answers strictly on confirmed tasks and projects from ${sourceLabel}.`);
    }
  }

  // 7. Tasks Section Records & Header
  let taskHeaderText: string | undefined = undefined;
  if (isSpecificProject && matchedProject && rankedTasks.length > 0) {
    taskHeaderText = `[SCOPED TO PROJECT: "${matchedProject.title}" (ID: ${matchedProject.id})]`;
  } else if (!projectIntent.isProjectSpecific && rankedTasks.length === 0) {
    taskHeaderText = 'No matching tasks found in database.';
  }

  const taskRecords = rankedTasks.map((t, idx) => ({
    id: t.id,
    content: formatTaskRecord(t, matchedProject?.title),
    rank: idx + 1,
  }));

  // 8. Projects Section Records & Header
  let projectHeaderText: string | undefined = undefined;
  if (projectIntent.isProjectSpecific) {
    if (projectIntent.matchResult.kind === 'none') {
      const target = projectIntent.targetName ? `"${projectIntent.targetName}"` : 'the requested name';
      projectHeaderText = `No project matching ${target} exists in ${sourceLabel}.`;
    } else if (projectIntent.matchResult.kind === 'ambiguous') {
      projectHeaderText = 'AMBIGUOUS MATCH - CANDIDATE PROJECTS FOR CLARIFICATION:';
    }
  } else if (relevantProjects.length === 0) {
    projectHeaderText = 'No matching projects found.';
  }

  const projectRecords = relevantProjects.map((p) => ({
    id: p.id,
    content: formatProjectRecord(p),
  }));

  // 9. Focus Section (Conditional: only if sessions > 0)
  let focusSection: ContextSectionInput | null = null;
  if (stats && (stats as any).todayCompletedSessions > 0) {
    focusSection = {
      type: 'focus',
      title: 'TODAY FOCUS SESSIONS',
      headerText: `Sessions: ${(stats as any).todayCompletedSessions} | Focus minutes: ${(stats as any).todayFocusMinutes ?? 0}`,
    };
  }

  // 10. Habits Section
  let habitsSection: ContextSectionInput | null = null;
  if (habits.length > 0 && (isWeeklyOrReview || queryLower.includes('habit') || queryLower.includes('streak'))) {
    habitsSection = {
      type: 'habits',
      title: 'CONFIRMED HABITS & CONSISTENCY',
      records: habits.map((h) => ({
        id: h.id ?? h.name,
        content: formatHabitRecord(h),
      })),
    };
  }

  // 11. Profile Section
  let profileSection: ContextSectionInput | null = null;
  if (workingProfile) {
    const profileText = buildProfileText(workingProfile, queryLower);
    profileSection = {
      type: 'profile',
      title: `USER PERSONAL WORKING PROFILE & EVIDENCE CATEGORIES (Persisted in ${sourceLabel})`,
      headerText: `GROUNDING DIRECTIVE: Distinguish confirmed preferences from difficulties, confirmed observations from suggestions, and strictly respect rejected observations.\n${profileText}`,
    };
  }

  // 12. Statistics Section
  const statsHeader = [
    `- Total Tasks: ${stats.totalTasks} (Completed: ${stats.completedTasks}, Pending: ${stats.pendingTasks})`,
    `- Planned For Today: ${stats.plannedTodayCount}`,
    `- Overdue Tasks: ${stats.overdueTasksCount}`,
    `- High/Urgent Priority Pending: ${stats.highPriorityCount}`,
    `- Active Projects: ${stats.activeProjectsCount} (Avg Progress: ${stats.avgProjectCompletion}%)`,
  ].join('\n');

  const statsSection: ContextSectionInput = {
    type: 'statistics',
    title: `DETERMINISTIC STATISTICS (Calculated from ${sourceLabel})`,
    headerText: statsHeader,
    isEssential: true,
  };

  // 13. Assemble Sections and Truncate (~8,000 chars soft limit)
  const sections: ContextSectionInput[] = [
    statsSection,
    {
      type: 'scope',
      title: 'SCOPE & INTENT DIRECTIVE',
      headerText: scopeDirectiveLines.join('\n'),
      isEssential: true,
    },
    {
      type: 'tasks',
      title: 'CONFIRMED RELEVANT TASKS',
      headerText: taskHeaderText,
      records: taskRecords,
    },
    {
      type: 'projects',
      title: 'CONFIRMED RELEVANT PROJECTS',
      headerText: projectHeaderText,
      records: projectRecords,
    },
  ];

  if (focusSection) sections.push(focusSection);
  if (habitsSection) sections.push(habitsSection);
  if (profileSection) sections.push(profileSection);

  const summary = truncateContext(sections, {
    maxChars: 8000,
    sourceLabel,
  });

  const includedTaskCount = summary.sections.find((s) => s.type === 'tasks')?.recordsIncluded ?? rankedTasks.length;
  const includedProjectCount = summary.sections.find((s) => s.type === 'projects')?.recordsIncluded ?? relevantProjects.length;

  return {
    formattedContext: summary.formattedContext,
    stats,
    relevantTaskCount: includedTaskCount,
    relevantProjectCount: includedProjectCount,
    tasks: rankedTasks,
    projects: relevantProjects,
  };
}

/**
 * Parses action proposals in [ACTION: {...}] from LLM response
 */
export function parseAiActions(
  rawText: string,
  validEntities?: { validTaskIds?: string[]; validProjectIds?: string[] }
): {
  cleanContent: string;
  actions: AiActionProposal[];
} {
  const actions: AiActionProposal[] = [];
  const actionRegex = /\[ACTION:\s*(\{.+?\})\s*\]/g;

  let cleanContent = rawText;
  let match: RegExpExecArray | null;

  const validTaskIds = validEntities?.validTaskIds ? new Set(validEntities.validTaskIds) : null;
  const validProjectIds = validEntities?.validProjectIds ? new Set(validEntities.validProjectIds) : null;

  while ((match = actionRegex.exec(rawText)) !== null) {
    try {
      const jsonStr = match[1];
      const parsed = JSON.parse(jsonStr);

      if (parsed.type) {
        const details = parsed.details && typeof parsed.details === 'object' ? { ...parsed, ...parsed.details } : parsed;

        // Validation against placeholder/fake IDs (Phase 6.2.3 Section 6)
        const targetTaskId = String(details.taskId || '');
        const targetProjectId = String(details.projectId || '');

        const isFakeTaskId =
          targetTaskId.toLowerCase().includes('placeholder') ||
          targetTaskId.toLowerCase().includes('fake') ||
          targetTaskId === 'task-id' ||
          targetTaskId === 'sample' ||
          (validTaskIds !== null && targetTaskId && !validTaskIds.has(targetTaskId));

        const isFakeProjectId =
          targetProjectId.toLowerCase().includes('placeholder') ||
          targetProjectId.toLowerCase().includes('fake') ||
          targetProjectId === 'project-id' ||
          (validProjectIds !== null && targetProjectId && !validProjectIds.has(targetProjectId));

        // Skip ungrounded task actions targeting fake or non-existent tasks
        if (['update_priority', 'reschedule_task', 'break_down_task'].includes(parsed.type)) {
          if (!targetTaskId || isFakeTaskId) {
            continue;
          }
        }

        // Skip ungrounded project actions targeting fake or non-existent projects
        if (parsed.type === 'update_project_status') {
          if (!targetProjectId || isFakeProjectId) {
            continue;
          }
        }

        let title = 'Proposed Action';
        let description = '';

        switch (parsed.type) {
          case 'create_task':
            title = `Create Task: ${details.title || 'Untitled'}`;
            description = `Add new task with priority ${details.priority || 'medium'} ${details.planFor ? `planned for ${details.planFor}` : ''}`;
            break;
          case 'update_priority':
            title = `Update Priority: ${details.title || details.taskId}`;
            description = `Change priority to ${details.priority}`;
            break;
          case 'reschedule_task':
            title = `Reschedule Task: ${details.title || details.taskId}`;
            description = `Move planned work date to ${details.planFor || details.date}`;
            break;
          case 'break_down_task':
            title = `Break Down Task: ${details.title || details.taskId}`;
            description = `Add ${details.subtasks?.length || 0} actionable steps`;
            break;
          case 'update_project_status':
            title = `Update Project Status: ${details.projectId}`;
            description = `Change status to ${details.status}`;
            break;
          case 'reject_observation':
            title = `Reject Observation: "${details.observationText || details.observationId}"`;
            description = `Mark this observation as rejected so the AI will not use it as evidence.`;
            break;
          case 'confirm_observation':
            title = `Confirm Observation: "${details.observationText || details.observationId}"`;
            description = `Confirm this observation as a verified personal pattern.`;
            break;
          default:
            description = JSON.stringify(details);
        }

        actions.push({
          id: `act-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
          type: parsed.type,
          title,
          description,
          details,
          status: 'pending',
        });
      }
    } catch {
      // ignore malformed action JSON
    }
  }

  cleanContent = cleanContent.replace(actionRegex, '').trim();

  // Strip any accidental internal tag markers from cleanContent if present in generated assistant text
  cleanContent = cleanContent
    .replace(/\[?CONFIRMED_PREFERENCES?\]?:?\s*/gi, '')
    .replace(/\[?CONFIRMED_DIFFICULT(?:Y|IES)(?::\s*[^\]\n]+)?\]?:?\s*/gi, '')
    .replace(/\[?CONFIRMED_OBSERVATIONS?\]?:?\s*/gi, '')
    .replace(/\[?SUGGESTED_OBSERVATION(?:\s*\([^\]\n]+\))?:\s*([^\]\n]+)\]?/gi, '$1')
    .replace(/\[?SUGGESTED_OBSERVATIONS?\]?:?\s*/gi, '')
    .replace(/\[?REJECTED_OBSERVATION:\s*"?([^"\]\n]+)"?\]?/gi, '$1')
    .replace(/\[?UNKNOWN_INFORMATION\]?:?\s*/gi, '')
    .replace(/\[?CONFIRMED(?:_CONVERSATIONAL)?_MEMOR(?:Y|IES)\]?:?\s*/gi, '')
    .replace(/\[?SUGGESTED(?:_CONVERSATIONAL)?_MEMORY:\s*"?([^"\]\n]+)"?\]?/gi, '$1')
    .replace(/\[?SUGGESTED(?:_CONVERSATIONAL)?_MEMORIES\]?:?\s*/gi, '')
    .replace(/\[?REJECTED(?:_CONVERSATIONAL)?_MEMORY:\s*"?([^"\]\n]+)"?\]?/gi, '$1')
    .replace(/\[?REJECTED(?:_CONVERSATIONAL)?_MEMORIES\]?:?\s*/gi, '')
    .replace(/\bobs-\d+-[a-z0-9]+\b/gi, '')
    .replace(/\bmem-\d+-[a-z0-9]+\b/gi, '')
    .replace(/  +/g, ' ')
    .trim();

  return { cleanContent, actions };
}

/**
 * Client-side conversational memory extractor (Phase 6.2.2)
 * Inspects conversation exchange to extract candidate memories.
 */
export function extractConversationalMemories(
  userText: string,
  _assistantText?: string
): Array<{
  memoryText: string;
  category: 'preference' | 'difficulty' | 'working_pattern' | 'situational' | 'hypothesis' | 'correction';
  confidenceLevel: 'low' | 'medium' | 'high';
  sourceContext: string;
}> {
  const candidates: Array<{
    memoryText: string;
    category: 'preference' | 'difficulty' | 'working_pattern' | 'situational' | 'hypothesis' | 'correction';
    confidenceLevel: 'low' | 'medium' | 'high';
    sourceContext: string;
  }> = [];

  const trimmedUser = userText.trim();
  const lowerUser = trimmedUser.toLowerCase();

  // Check for jokes, questions, or purely conversational non-facts
  const isQuestion = trimmedUser.endsWith('?');
  const isHypotheticalOrJoke =
    lowerUser.includes('what if') ||
    lowerUser.includes('just kidding') ||
    lowerUser.includes('haha') ||
    lowerUser.includes('lol') ||
    lowerUser.includes('imagine if');

  if (isHypotheticalOrJoke || (isQuestion && !lowerUser.startsWith('can you remember'))) {
    return candidates;
  }

  // 1. Contextual correction to advice vs actual profile correction
  // If the user says they didn't like a specific suggestion or advice (e.g. "I simply didn't find that particular suggestion useful"),
  // this is conversational feedback, NOT a memory correction.
  const isConversationalAdviceFeedback =
    lowerUser.includes("didn't find that") ||
    lowerUser.includes("didnt find that") ||
    lowerUser.includes("didn't like your suggestion") ||
    lowerUser.includes("didnt like your suggestion") ||
    lowerUser.includes("didn't like that suggestion") ||
    lowerUser.includes("didnt like that suggestion") ||
    lowerUser.includes("suggestion useful") ||
    lowerUser.includes("suggestion wasn't helpful");

  if (isConversationalAdviceFeedback) {
    // Do not create a permanent memory or alter profile for advice feedback
    return candidates;
  }

  // 1b. Disputing an observation/claim
  if (
    lowerUser.includes('incorrect') ||
    lowerUser.includes("that's not true") ||
    lowerUser.includes('thats not true') ||
    lowerUser.includes("i don't struggle with") ||
    lowerUser.includes('i dont struggle with') ||
    lowerUser.includes("you're wrong") ||
    lowerUser.includes('you are wrong') ||
    lowerUser.includes('wrong assumption')
  ) {
    candidates.push({
      memoryText: `The user noted that previous assumption or claim was incorrect: "${trimmedUser}"`,
      category: 'correction',
      confidenceLevel: 'high',
      sourceContext: `User correction: "${trimmedUser}"`,
    });
    return candidates;
  }

  // 2. Temporary / Situational context (PRIORITIZED BEFORE GENERAL PATTERNS)
  // e.g. "Today has been particularly tiring, and I don't think I have much mental energy left for demanding work."
  // "Today I feel exhausted", "Feeling tired this afternoon"
  const isTemporaryOrSituational =
    lowerUser.includes('today has been') ||
    lowerUser.includes('today is') ||
    lowerUser.includes('today i feel') ||
    lowerUser.includes('feeling tired today') ||
    lowerUser.includes('this afternoon') ||
    lowerUser.includes('this morning') ||
    lowerUser.includes('tonight') ||
    lowerUser.includes('just for today') ||
    lowerUser.includes('have a headache') ||
    lowerUser.includes('mental energy left') ||
    lowerUser.includes('exhausted today') ||
    lowerUser.includes('particularly tiring');

  if (isTemporaryOrSituational) {
    candidates.push({
      memoryText: trimmedUser,
      category: 'situational',
      confidenceLevel: 'medium',
      sourceContext: `Temporary context: "${trimmedUser}"`,
    });
    return candidates;
  }

  // 3. Explicit Personal Preference (Supports multi-clause sentences)
  // e.g. "I prefer having only three important tasks to focus on each day. I don't like rigid schedules because I want flexibility in deciding when to complete my tasks."
  if (
    lowerUser.includes('i prefer ') ||
    lowerUser.includes('my preference is ') ||
    lowerUser.includes("i don't like ") ||
    lowerUser.includes('i dont like ') ||
    lowerUser.includes('i like having ') ||
    lowerUser.includes('i work best when ')
  ) {
    // Split on sentence boundaries to extract multiple distinct preferences
    const clauses = trimmedUser.split(/(?<=[.!?])\s+/);
    for (const clause of clauses) {
      const lowerClause = clause.toLowerCase();
      let cleanMemory: string | null = null;

      if (lowerClause.includes('i prefer ')) {
        const match = clause.match(/i prefer ([^.]+)/i);
        if (match) {
          cleanMemory = `The user prefers ${match[1].trim()}`;
        }
      } else if (lowerClause.includes("i don't like ") || lowerClause.includes('i dont like ')) {
        const match = clause.match(/i don'?t like ([^.]+)/i);
        if (match) {
          cleanMemory = `The user does not like ${match[1].trim()}`;
        }
      } else if (lowerClause.includes('i like having ')) {
        const match = clause.match(/i like having ([^.]+)/i);
        if (match) {
          cleanMemory = `The user likes having ${match[1].trim()}`;
        }
      }

      if (cleanMemory) {
        candidates.push({
          memoryText: cleanMemory,
          category: 'preference',
          confidenceLevel: 'high',
          sourceContext: `User explicitly stated: "${clause.trim()}"`,
        });
      }
    }

    if (candidates.length > 0) {
      return candidates;
    }
  }

  // 4. Explicit Difficulty
  // e.g. "I find it difficult to start large assignments, but smaller tasks are easier."
  // "I struggle with task switching"
  if (
    lowerUser.includes('difficult to ') ||
    lowerUser.includes('hard to ') ||
    lowerUser.includes('struggle with ') ||
    lowerUser.includes('struggling to ') ||
    lowerUser.includes('find it hard ')
  ) {
    let cleanMemory = trimmedUser;
    if (lowerUser.includes('difficult to ')) {
      const match = trimmedUser.match(/difficult to ([^.]+)/i);
      if (match) {
        cleanMemory = `The user may find it difficult to ${match[1].trim()}`;
      }
    } else if (lowerUser.includes('struggle with ')) {
      const match = trimmedUser.match(/struggle with ([^.]+)/i);
      if (match) {
        cleanMemory = `The user may struggle with ${match[1].trim()}`;
      }
    }
    candidates.push({
      memoryText: cleanMemory,
      category: 'difficulty',
      confidenceLevel: 'high',
      sourceContext: `User reported: "${trimmedUser}"`,
    });
    return candidates;
  }

  // 5. Working patterns
  if (
    lowerUser.includes('usually ') ||
    lowerUser.includes('always work best in the morning') ||
    lowerUser.includes('tend to ') ||
    lowerUser.includes('typically ')
  ) {
    candidates.push({
      memoryText: trimmedUser,
      category: 'working_pattern',
      confidenceLevel: 'medium',
      sourceContext: `User stated pattern: "${trimmedUser}"`,
    });
  }

  return candidates;
}
