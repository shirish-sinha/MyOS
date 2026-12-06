/**
 * Project name matching & intent detection utility for My Life OS.
 *
 * Normalises user queries and project titles (case-insensitive, trimmed,
 * collapsed punctuation / whitespace). Supports exact, case-insensitive,
 * and unambiguous partial matches while avoiding overly broad substring
 * matches from short fragments.
 *
 * Distinguishes:
 * - Exact unique matches (takes precedence over partial matches).
 * - Unambiguous partial matches (single candidate).
 * - Ambiguous matches (multiple candidates -> requires clarification).
 * - No matches (explicit project query target not found).
 * - Non-project queries (general daily planning, general work queries).
 */
import type { Project } from '../types';

/** Minimum normalised query length to attempt a partial (substring) match. */
const MIN_PARTIAL_LENGTH = 3;

/** Common stop words that should never trigger project matching by themselves. */
const COMMON_WORDS = new Set([
  'a', 'an', 'the', 'in', 'on', 'at', 'for', 'to', 'of', 'by', 'my', 'me', 'i',
  'is', 'are', 'was', 'were', 'be', 'do', 'does', 'did', 'work', 'working',
  'task', 'tasks', 'plan', 'planning', 'project', 'projects', 'today', 'tomorrow',
  'next', 'active', 'all', 'any', 'some', 'this', 'that', 'these', 'those',
  'show', 'tell', 'help', 'what', 'which', 'who', 'how', 'when', 'where',
  'assignment', 'assignments', 'reminder', 'reminders', 'focus', 'review',
  'day', 'week', 'weekly', 'schedule', 'workload', 'progress', 'overview',
  'priority', 'priorities', 'life', 'habit', 'habits', 'goal', 'goals',
  'pending', 'done', 'completed', 'unfinished', 'check', 'current'
]);

/**
 * Checks whether a candidate phrase consists entirely of common words / stop words
 * or generic query vocabulary (e.g. "active projects", "pending tasks", "weekly review", "my workload").
 */
export function isGenericPhrase(phrase: string): boolean {
  const norm = normalize(phrase);
  if (!norm) return true;
  if (COMMON_WORDS.has(norm)) return true;
  const words = norm.split(' ');
  return words.length > 0 && words.every((w) => COMMON_WORDS.has(w));
}

/**
 * Strips leading/trailing punctuation, quotes, possessives, and trailing "project" markers.
 */
export function cleanCandidate(raw: string): string {
  let fragment = raw.trim();
  fragment = fragment.replace(/[?.!,;:"']+$/, '').trim();
  fragment = fragment.replace(/^["']/, '').replace(/["']$/, '').trim();
  fragment = fragment.replace(/^(?:my|the|a|an)\s+/i, '').trim();
  fragment = fragment.replace(/\s+projects?$/i, '').trim();
  fragment = fragment.replace(/[?.!,;:"']+$/, '').trim();
  return fragment;
}

/**
 * Validates whether an extracted string represents a plausible project name.
 */
export function isValidProjectCandidate(candidate: string, projects: Project[] = []): boolean {
  const norm = normalize(candidate);
  if (!norm || norm.length < 2) return false;

  if (isGenericPhrase(norm)) {
    // Exception: If the candidate matches existing projects in the DB
    // (e.g. user asks "Show me tasks for Project", and DB has "Project Alpha", "Project Beta")
    const match = findMatchingProjects(candidate, projects);
    if (match.kind !== 'none') {
      return true;
    }
    return false;
  }
  return true;
}

/**
 * Normalise a string for matching:
 * - lowercase
 * - trim
 * - replace non-alphanumeric chars with a single space
 * - collapse multiple spaces
 */
export function normalize(str: string): string {
  return str
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface MatchResult {
  /** The projects that matched. Empty when nothing matched. */
  matches: Project[];
  /**
   * 'exact' = one project matched by exact normalised title equality.
   * 'partial' = one project matched by unambiguous substring.
   * 'ambiguous' = multiple projects matched; clarification required.
   * 'none' = nothing matched.
   */
  kind: 'exact' | 'partial' | 'ambiguous' | 'none';
}

/**
 * Find projects whose title matches the query or candidate string.
 *
 * Priority rules:
 * 1. Exact normalised title equality:
 *    - If exactly 1 project matches -> 'exact'
 *    - If > 1 projects match (e.g. duplicate titles) -> 'ambiguous'
 * 2. If no exact match and query length >= MIN_PARTIAL_LENGTH:
 *    - Check for substring matches (title contains query OR query contains title).
 *    - If exactly 1 project matches -> 'partial'
 *    - If > 1 projects match -> 'ambiguous'
 * 3. Otherwise -> 'none'
 */
export function findMatchingProjects(query: string, projects: Project[]): MatchResult {
  const normQuery = normalize(query);
  if (!normQuery) {
    return { matches: [], kind: 'none' };
  }

  // Also check if candidate has a leading "project " that can be stripped
  // e.g. user asks for "Project Alpha", but in DB the title is "Alpha"
  const normQueryNoPrefix = normQuery.startsWith('project ')
    ? normQuery.replace(/^project\s+/, '').trim()
    : null;

  // 1. Exact matches (exact normalised title equality)
  const exact = projects.filter((p) => {
    const normTitle = normalize(p.title);
    return normTitle === normQuery || (normQueryNoPrefix !== null && normTitle === normQueryNoPrefix);
  });

  if (exact.length === 1) {
    return { matches: exact, kind: 'exact' };
  }
  if (exact.length > 1) {
    return { matches: exact, kind: 'ambiguous' };
  }

  // 2. Guard: refuse partial matching for very short fragments (< 3 characters)
  if (normQuery.length < MIN_PARTIAL_LENGTH) {
    return { matches: [], kind: 'none' };
  }

  // 3. Partial / substring matches
  const partial = projects.filter((p) => {
    const normTitle = normalize(p.title);
    if (!normTitle) return false;

    // Direct substring in either direction
    if (normTitle.includes(normQuery) || normQuery.includes(normTitle)) {
      return true;
    }
    // Also try without "project " prefix
    if (normQueryNoPrefix && normQueryNoPrefix.length >= MIN_PARTIAL_LENGTH) {
      if (normTitle.includes(normQueryNoPrefix) || normQueryNoPrefix.includes(normTitle)) {
        return true;
      }
    }
    return false;
  });

  if (partial.length === 0) {
    return { matches: [], kind: 'none' };
  }
  if (partial.length === 1) {
    return { matches: partial, kind: 'partial' };
  }
  return { matches: partial, kind: 'ambiguous' };
}

/**
 * Extracts candidate project target from common project-query patterns.
 * Returns null if no explicit trigger phrase is matched.
 */
export function extractProjectNameFromQuery(query: string, projects: Project[] = []): string | null {
  const lower = query.toLowerCase();

  // Explicit trigger phrases ordered from most specific to least specific
  const triggers = [
    // Belongs to
    'which tasks belong to project ',
    'which tasks belong to ',
    'what tasks belong to project ',
    'what tasks belong to ',
    'tasks belonging to project ',
    'tasks belonging to ',

    // Work on in
    'what should i work on in project ',
    'what should i work on in ',
    'what to work on in project ',
    'what to work on in ',
    'work on in project ',
    'work on in ',

    // Work in
    'what should i work in project ',
    'what should i work in ',
    'what to work in project ',
    'what to work in ',
    'work in project ',
    'work in ',

    // Show tasks for / in
    'show me all tasks for project ',
    'show me all tasks for ',
    'show all tasks for project ',
    'show all tasks for ',
    'show me tasks for project ',
    'show me tasks for ',
    'show me the tasks for project ',
    'show me the tasks for ',
    'show tasks for project ',
    'show tasks for ',
    'tasks for project ',
    'tasks for ',
    'tasks in project ',
    'tasks in ',
    'tasks of project ',
    'tasks of ',

    // Remaining work
    'show me the remaining work for project ',
    'show me the remaining work for ',
    'show the remaining work for project ',
    'show the remaining work for ',
    'remaining work for project ',
    'remaining work for ',
    'remaining work in project ',
    'remaining work in ',
    'what work remains in project ',
    'what work remains in ',
    'work remains in project ',
    'work remains in ',
    'work for project ',
    'work for ',

    // Progress & Status
    'progress on project ',
    'progress of project ',
    'status of project ',
    'status of ',

    // Overview of
    'overview of project ',
    'overview of ',

    // Review / Check
    'review project ',
    'review ',
    'check project ',

    // Project descriptors
    'project called ',
    'project named ',
    'project titled ',
    'about project ',
    'details of project ',
    'details for project ',
  ];

  for (const trigger of triggers) {
    const idx = lower.indexOf(trigger);
    if (idx !== -1) {
      const rawCandidate = query.slice(idx + trigger.length);
      const candidate = cleanCandidate(rawCandidate);
      if (candidate.length > 0 && isValidProjectCandidate(candidate, projects)) {
        return candidate;
      }
    }
  }

  // Trailing project pattern (e.g. "Review my Local Tourist Guide project", "Check my UnknownProject project")
  const trailingProjectRegex = /\b(?:review|check|overview of|inspect|status of|progress on)\s+(?:my\s+|the\s+)?([a-zA-Z0-9_\- ]+?)\s+projects?(?:\?|\.|\!|$)/i;
  const trailingMatch = query.match(trailingProjectRegex);
  if (trailingMatch && trailingMatch[1]) {
    const candidate = cleanCandidate(trailingMatch[1]);
    if (candidate.length > 0 && isValidProjectCandidate(candidate, projects)) {
      return candidate;
    }
  }

  // Pattern: "project <Name>" at the end or enclosed in quotes
  const projectRegex = /\bproject\s+["']?([a-zA-Z0-9_\- ]+?)["']?(?:\?|\.|\!|$)/i;
  const match = query.match(projectRegex);
  if (match && match[1]) {
    const candidate = cleanCandidate(match[1]);
    if (candidate.length > 0 && isValidProjectCandidate(candidate, projects)) {
      return candidate;
    }
  }

  return null;
}

export interface ProjectIntentResult {
  /** Whether the query is specifically targeting a project */
  isProjectSpecific: boolean;
  /** The extracted target string (if an explicit target was parsed) */
  targetName?: string;
  /** Matching outcome */
  matchResult: MatchResult;
}

/**
 * Comprehensive project intent detection for a query.
 *
 * Resolves whether the user is asking about a specific project,
 * matches against existing projects, and returns the structured outcome.
 */
export function detectProjectIntent(
  userQuery: string,
  projects: Project[]
): ProjectIntentResult {
  const normQuery = normalize(userQuery);

  // 1. Try explicit trigger extraction
  const extractedTarget = extractProjectNameFromQuery(userQuery, projects);
  if (extractedTarget) {
    const matchResult = findMatchingProjects(extractedTarget, projects);
    return {
      isProjectSpecific: true,
      targetName: extractedTarget,
      matchResult,
    };
  }

  // 2. Check if the query explicitly mentions an existing project title
  // Only for titles with length >= MIN_PARTIAL_LENGTH and not common stop words
  const matchedExistingProjects: Project[] = [];
  for (const p of projects) {
    const normTitle = normalize(p.title);
    if (!normTitle || normTitle.length < MIN_PARTIAL_LENGTH || COMMON_WORDS.has(normTitle)) {
      continue;
    }

    // Check whole word / phrase boundary in query
    const regex = new RegExp(`\\b${normTitle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i');
    if (regex.test(normQuery)) {
      matchedExistingProjects.push(p);
    }
  }

  if (matchedExistingProjects.length === 1) {
    // If an existing project is specifically mentioned, check if query is asking for its tasks or info
    const isAskingAboutTasksOrProgress =
      normQuery.includes('task') ||
      normQuery.includes('work') ||
      normQuery.includes('progress') ||
      normQuery.includes('status') ||
      normQuery.includes('detail') ||
      normQuery.includes('milestone') ||
      normQuery.includes('belong') ||
      normQuery.includes('review') ||
      normQuery.includes('overview') ||
      normQuery.includes('check') ||
      normQuery.includes('project') ||
      normQuery.includes('plan');

    if (isAskingAboutTasksOrProgress) {
      return {
        isProjectSpecific: true,
        targetName: matchedExistingProjects[0].title,
        matchResult: {
          matches: matchedExistingProjects,
          kind: 'exact',
        },
      };
    }
  } else if (matchedExistingProjects.length > 1) {
    // Multiple existing projects mentioned
    return {
      isProjectSpecific: true,
      targetName: userQuery,
      matchResult: {
        matches: matchedExistingProjects,
        kind: 'ambiguous',
      },
    };
  }

  // Not a specific project query (e.g. general planning, "Help me work on my assignments", etc.)
  return {
    isProjectSpecific: false,
    matchResult: { matches: [], kind: 'none' },
  };
}
