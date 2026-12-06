/**
 * Deterministic Task Ranking Engine for My Life OS — Phase 6.3.3.4 / Stage 7.2
 *
 * Implements intent-aware relevance scoring (0–100) and three-tier deterministic
 * sorting based on the Phase 6.3.3.3.3.4 specification.
 *
 * Scoring breakdown (Max 100 points):
 *  1. Plan alignment (0–35):
 *     - 'Today': +35 (both daily planning and general ranking)
 *     - 'Tomorrow': +10 (daily planning only)
 *     - 'This Week': +5 (daily planning only)
 *     - Other values / missing: 0
 *
 *  2. Deadline urgency (0–35):
 *     - Confirmed overdue: +35 (exact date < localMidnight(now) && !completed)
 *     - Due today: +25 (localMidnight(now) <= date < localMidnightNext(now))
 *     - Due tomorrow: +18 (localMidnightNext(now) <= date < dayAfterTomorrow)
 *     - Within next 7 days: +10 (dayAfterTomorrow <= date < eightDaysLater)
 *     - Beyond 7 days: 0
 *     - Missing / ambiguous / tentative: 0
 *
 *  3. Priority (0–20):
 *     - Urgent: +20
 *     - High: +15
 *     - Medium: +8
 *     - Low: +3
 *     - Missing / unrecognized: 0
 *
 *  4. Keyword relevance (0–10):
 *     - Exact token match in task title: +10
 *     - Relevant match in task notes: +5 (only if not matched in title)
 *     - Non-word substrings (e.g. "plan" in "explanation") are rejected.
 *     - Double-counting same match is prevented.
 *
 * Three-tier deterministic sorting:
 *  1. Total score descending
 *  2. createdAt descending (recency tie-breaker; recency is NOT in the score)
 *  3. Task ID ascending (lexicographical stable tie-breaker)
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

export interface ScoreBreakdown {
  planAlignment: number;
  deadline: number;
  priority: number;
  keyword: number;
}

export interface ScoredTask {
  task: Task;
  score: number;
  breakdown: ScoreBreakdown;
}

export interface RankingOptions {
  /** Injected reference date for calendar boundaries. Defaults to new Date(). */
  now?: Date;
  /** Whether the query intent is daily planning (enables Tomorrow and This Week plan points). */
  isDailyPlanning?: boolean;
  /** Free-text user query to extract search keywords from. */
  query?: string;
  /** Explicit keyword tokens to match against task title and notes. */
  keywords?: string[];
}

// ---------------------------------------------------------------------------
// Stop Words for Query Keyword Extraction
// ---------------------------------------------------------------------------

const STOP_WORDS = new Set([
  'a', 'an', 'the', 'in', 'on', 'at', 'for', 'to', 'of', 'by', 'my', 'me', 'i',
  'is', 'are', 'was', 'were', 'be', 'do', 'does', 'did', 'work', 'working',
  'task', 'tasks', 'plan', 'planning', 'project', 'projects', 'today', 'tomorrow',
  'next', 'active', 'all', 'any', 'some', 'this', 'that', 'these', 'those',
  'show', 'tell', 'help', 'what', 'which', 'who', 'how', 'when', 'where',
  'and', 'or', 'not', 'with', 'from', 'about', 'get', 'give', 'can', 'will',
]);

// ---------------------------------------------------------------------------
// Helper Functions
// ---------------------------------------------------------------------------

/**
 * Extracts clean, lowercased keyword tokens from a free-text search query.
 * Filters out common stop words unless every word is a stop word.
 */
export function extractKeywords(query: string): string[] {
  if (!query || typeof query !== 'string') return [];
  const words = query
    .toLowerCase()
    .split(/[^a-z0-9_-]+/)
    .map(w => w.trim())
    .filter(w => w.length > 0);

  const meaningful = words.filter(w => !STOP_WORDS.has(w) && w.length >= 2);
  return meaningful.length > 0 ? meaningful : words.filter(w => w.length >= 2);
}

/**
 * Checks whether an exact token exists in the given text.
 * Uses regex word boundaries (\b) for alphanumeric tokens to prevent
 * substring false positives (e.g., "plan" inside "explanation").
 */
export function tokenMatches(token: string, text: string | undefined): boolean {
  if (!token || !text) return false;
  const trimmedToken = token.trim().toLowerCase();
  if (!trimmedToken) return false;

  const escaped = trimmedToken.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (/^[\w-]+$/.test(trimmedToken)) {
    const rx = new RegExp(`(^|[^a-zA-Z0-9_-])${escaped}([^a-zA-Z0-9_-]|$)`, 'i');
    return rx.test(text);
  }

  // Fallback for tokens with arbitrary symbols
  const words = text.toLowerCase().split(/[^a-z0-9_-]+/);
  return words.includes(trimmedToken);
}

/**
 * Parses a createdAt timestamp into epoch milliseconds.
 * Returns 0 if missing or invalid, ensuring safe and deterministic sorting.
 */
export function parseCreatedAt(raw: string | undefined): number {
  if (!raw || typeof raw !== 'string') return 0;
  const t = new Date(raw).getTime();
  return isNaN(t) ? 0 : t;
}

// ---------------------------------------------------------------------------
// Component Scoring Functions
// ---------------------------------------------------------------------------

/**
 * 1. Plan Alignment (0–35 points)
 */
export function calculatePlanScore(
  planFor: string | undefined,
  isDailyPlanning = false
): number {
  if (!planFor || typeof planFor !== 'string') return 0;
  const p = planFor.trim().toLowerCase();

  if (p === 'today') {
    return 35; // Both daily planning and general ranking
  }

  if (isDailyPlanning) {
    if (p === 'tomorrow') {
      return 10;
    }
    if (p === 'this week' || p === 'thisweek' || p === 'this-week') {
      return 5;
    }
  }

  return 0;
}

/**
 * 2. Deadline Urgency (0–35 points)
 * Uses local calendar-day boundaries without 24h millisecond shortcuts.
 */
export function calculateDeadlineScore(
  dueDate: string | undefined,
  completed: boolean,
  nowRef: Date
): number {
  const parsed = parseTaskDueDate(dueDate, nowRef);

  // Missing or ambiguous dates never receive deadline urgency points
  if (parsed.kind !== 'exact') {
    return 0;
  }

  const dt = parsed.date;

  // Local calendar boundaries
  const todayStart = localMidnight(nowRef);
  const tomorrowStart = localMidnightNext(nowRef);
  const dayAfterTomorrowStart = new Date(
    nowRef.getFullYear(),
    nowRef.getMonth(),
    nowRef.getDate() + 2
  );
  const eightDaysLaterStart = new Date(
    nowRef.getFullYear(),
    nowRef.getMonth(),
    nowRef.getDate() + 8
  );

  // Confirmed overdue: before local midnight today, and not already completed
  if (dt < todayStart) {
    return completed ? 0 : 35;
  }

  // Due today: [todayStart, tomorrowStart)
  if (dt >= todayStart && dt < tomorrowStart) {
    return 25;
  }

  // Due tomorrow: [tomorrowStart, dayAfterTomorrowStart)
  if (dt >= tomorrowStart && dt < dayAfterTomorrowStart) {
    return 18;
  }

  // Within the next 7 days: [dayAfterTomorrowStart, eightDaysLaterStart)
  if (dt >= dayAfterTomorrowStart && dt < eightDaysLaterStart) {
    return 10;
  }

  // Beyond 7 days: 0 points
  return 0;
}

/**
 * 3. Priority (0–20 points)
 */
export function calculatePriorityScore(priority: string | undefined): number {
  if (!priority || typeof priority !== 'string') return 0;
  switch (priority.trim().toLowerCase()) {
    case 'urgent':
      return 20;
    case 'high':
      return 15;
    case 'medium':
      return 8;
    case 'low':
      return 3;
    default:
      return 0;
  }
}

/**
 * 4. Keyword Relevance (0–10 points)
 * - Exact token match in task title: +10
 * - Relevant match in task notes: +5 (only if title did not match)
 * - Capped at 10; prevents double-counting the same match.
 */
export function calculateKeywordScore(
  task: Task,
  keywords: string[]
): number {
  if (!keywords || keywords.length === 0) return 0;

  // Title match (+10)
  const titleMatched = keywords.some(k => tokenMatches(k, task.title));
  if (titleMatched) {
    return 10;
  }

  // Notes match (+5)
  if (task.notes) {
    const notesMatched = keywords.some(k => tokenMatches(k, task.notes));
    if (notesMatched) {
      return 5;
    }
  }

  return 0;
}

// ---------------------------------------------------------------------------
// Main Public API
// ---------------------------------------------------------------------------

/**
 * Computes deterministic relevance score (0–100) and score breakdown for a task.
 */
export function scoreTask(
  task: Task,
  options: RankingOptions = {}
): ScoredTask {
  const nowRef = options.now ?? new Date();
  const isDailyPlanning = Boolean(options.isDailyPlanning);

  // Determine active keywords
  let keywords: string[] = [];
  if (options.keywords && options.keywords.length > 0) {
    keywords = options.keywords;
  } else if (options.query && options.query.trim().length > 0) {
    keywords = extractKeywords(options.query);
  }

  const planAlignment = calculatePlanScore(task.planFor, isDailyPlanning);
  const deadline = calculateDeadlineScore(task.dueDate, Boolean(task.completed), nowRef);
  const priority = calculatePriorityScore(task.priority);
  const keyword = calculateKeywordScore(task, keywords);

  const totalScore = Math.min(100, Math.max(0, planAlignment + deadline + priority + keyword));

  return {
    task,
    score: totalScore,
    breakdown: {
      planAlignment,
      deadline,
      priority,
      keyword,
    },
  };
}

/**
 * Ranks tasks deterministically according to:
 *  1. Total score descending
 *  2. createdAt descending (stable recency tie-breaker; recency is NOT in score)
 *  3. Task ID ascending (lexicographical stable tie-breaker)
 *
 * Pure function: does NOT mutate the input array or task objects.
 */
export function rankTasks(
  tasks: Task[],
  options: RankingOptions = {}
): ScoredTask[] {
  if (!tasks || tasks.length === 0) return [];

  const scored = tasks.map(t => scoreTask(t, options));

  return scored.sort((a, b) => {
    // 1. Total score descending
    if (b.score !== a.score) {
      return b.score - a.score;
    }

    // 2. createdAt descending
    const timeA = parseCreatedAt(a.task.createdAt);
    const timeB = parseCreatedAt(b.task.createdAt);
    if (timeB !== timeA) {
      return timeB - timeA;
    }

    // 3. Task ID ascending (lexicographical)
    const idA = a.task.id ?? '';
    const idB = b.task.id ?? '';
    return idA.localeCompare(idB);
  });
}
