/**
 * Deterministic Task Hard Filters for My Life OS — Phase 6.3.3.4 / Stage 7.3
 *
 * Implements composable, AND-combined hard filtering across three orthogonal dimensions:
 *  1. Project scope (all, standalone, specific project ID)
 *  2. Completion scope (pending, completed, all)
 *  3. Temporal scope (all, overdue, today, overdue_or_today)
 *
 * Design guarantees:
 *  - Strict AND composition: a task must satisfy every active dimension filter.
 *  - Overdue logic requires confirmed exact date < localMidnight(nowRef) AND !completed.
 *  - Due today logic requires confirmed exact date in [localMidnight(nowRef), localMidnightNext(nowRef)).
 *  - Ambiguous / unconfirmed / missing dates NEVER qualify for overdue or today.
 *  - Standalone tasks are never included in project-specific filtering.
 *  - Empty / missing target project yields empty array (never falls back to unrelated tasks).
 *  - Input immutability: returns a new array; does not mutate input tasks or alter ordering.
 */

import type { Task } from '../types';
import {
  parseTaskDueDate,
  localMidnight,
  localMidnightNext,
} from './dateParser';

// ---------------------------------------------------------------------------
// Types & Public Interfaces
// ---------------------------------------------------------------------------

export type ProjectFilterScope =
  | 'all'
  | 'standalone'
  | { kind: 'project'; projectId: string }
  | { projectId: string };

export type CompletionFilterScope = 'pending' | 'completed' | 'all';

export type TemporalFilterScope = 'all' | 'overdue' | 'today' | 'overdue_or_today';

export interface TaskFilterOptions {
  /**
   * Project scope:
   * - 'all': no project restriction (includes both project-linked and standalone tasks)
   * - 'standalone': only tasks with no projectId
   * - { projectId: string } or { kind: 'project', projectId: string }: only tasks matching the given projectId
   */
  projectScope?: ProjectFilterScope;
  project?: ProjectFilterScope;

  /**
   * Explicit project ID when projectScope is not an object.
   */
  projectId?: string;

  /**
   * Completion scope:
   * - 'pending' (default): tasks with completed === false (or falsey)
   * - 'completed': tasks with completed === true
   * - 'all': both pending and completed tasks
   */
  completionScope?: CompletionFilterScope;
  completion?: CompletionFilterScope;

  /**
   * Temporal scope:
   * - 'all' (default): no temporal restriction
   * - 'overdue': confirmed exact deadline before local midnight today, incomplete only
   * - 'today': confirmed exact deadline on local calendar today
   * - 'overdue_or_today': overdue OR due today
   */
  temporalScope?: TemporalFilterScope;
  temporal?: TemporalFilterScope;

  /**
   * Injected reference date for calendar boundary calculations.
   * Defaults to new Date() if omitted.
   */
  now?: Date;
}

// ---------------------------------------------------------------------------
// Dimension Filter Helpers
// ---------------------------------------------------------------------------

/**
 * Checks if a task is confirmed overdue:
 * - Deadline parsed as exact date
 * - Date < localMidnight(nowRef)
 * - Task is NOT completed (completed tasks are never overdue)
 */
export function isTaskOverdue(task: Task, nowRef: Date): boolean {
  if (task.completed === true) {
    return false;
  }
  const parsed = parseTaskDueDate(task.dueDate, nowRef);
  if (parsed.kind !== 'exact') {
    return false;
  }
  return parsed.date < localMidnight(nowRef);
}

/**
 * Checks if a task is confirmed due today:
 * - Deadline parsed as exact date
 * - Date in [localMidnight(nowRef), localMidnightNext(nowRef))
 */
export function isTaskDueToday(task: Task, nowRef: Date): boolean {
  const parsed = parseTaskDueDate(task.dueDate, nowRef);
  if (parsed.kind !== 'exact') {
    return false;
  }
  const todayStart = localMidnight(nowRef);
  const tomorrowStart = localMidnightNext(nowRef);
  return parsed.date >= todayStart && parsed.date < tomorrowStart;
}

/**
 * Matches a task against project scope requirements.
 */
export function matchesProjectScope(
  task: Task,
  scope?: ProjectFilterScope,
  explicitProjectId?: string
): boolean {
  // Normalize scope option
  if (!scope || scope === 'all') {
    return true;
  }

  if (scope === 'standalone') {
    return !task.projectId || task.projectId.trim() === '';
  }

  let targetId: string | undefined;

  if (typeof scope === 'object') {
    targetId = 'projectId' in scope ? scope.projectId : undefined;
  } else if (scope === 'project' && explicitProjectId) {
    targetId = explicitProjectId;
  }

  if (!targetId || targetId.trim() === '') {
    // If target project ID is missing or invalid, no task should match
    return false;
  }

  // Exact ID match; standalone tasks (no projectId) NEVER match
  return task.projectId === targetId.trim();
}

/**
 * Matches a task against completion status requirements.
 * Missing or undefined `completed` field is safely treated as pending (false).
 */
export function matchesCompletionScope(
  task: Task,
  scope: CompletionFilterScope = 'pending'
): boolean {
  const isCompleted = task.completed === true;

  switch (scope) {
    case 'completed':
      return isCompleted;
    case 'pending':
      return !isCompleted;
    case 'all':
      return true;
    default:
      return !isCompleted;
  }
}

/**
 * Matches a task against temporal constraints.
 */
export function matchesTemporalScope(
  task: Task,
  scope: TemporalFilterScope = 'all',
  nowRef: Date = new Date()
): boolean {
  switch (scope) {
    case 'all':
      return true;
    case 'overdue':
      return isTaskOverdue(task, nowRef);
    case 'today':
      return isTaskDueToday(task, nowRef);
    case 'overdue_or_today':
      return isTaskOverdue(task, nowRef) || isTaskDueToday(task, nowRef);
    default:
      return true;
  }
}

// ---------------------------------------------------------------------------
// Main Public Filter Pipeline
// ---------------------------------------------------------------------------

/**
 * Filters an array of tasks using composable, AND-combined constraints:
 *  `matchesProjectScope && matchesCompletionScope && matchesTemporalScope`
 *
 * Pure function:
 *  - Does NOT mutate input array or task objects.
 *  - Preserves original task object references.
 *  - Preserves input order (deterministic, does NOT sort).
 *  - Empty input returns empty array.
 */
export function filterTasks(
  tasks: Task[],
  options: TaskFilterOptions = {}
): Task[] {
  if (!tasks || tasks.length === 0) {
    return [];
  }

  const nowRef = options.now ?? new Date();

  // Resolve options with friendly aliases
  const projectScope = options.projectScope ?? options.project ?? 'all';
  const explicitProjectId = options.projectId;
  const completionScope = options.completionScope ?? options.completion ?? 'pending';
  const temporalScope = options.temporalScope ?? options.temporal ?? 'all';

  return tasks.filter(task => {
    // Dimension 1: Project Scope
    if (!matchesProjectScope(task, projectScope, explicitProjectId)) {
      return false;
    }

    // Dimension 2: Completion Scope
    if (!matchesCompletionScope(task, completionScope)) {
      return false;
    }

    // Dimension 3: Temporal Scope
    if (!matchesTemporalScope(task, temporalScope, nowRef)) {
      return false;
    }

    return true;
  });
}
