export type PageId =
  | 'dashboard'
  | 'tasks'
  | 'projects'
  | 'focus'
  | 'habits'
  | 'review'
  | 'settings'
  | 'intelligence';

export interface NavigationItem {
  id: PageId;
  label: string;
  iconName: string;
  badge?: string | number;
}

export type Priority = 'low' | 'medium' | 'high' | 'urgent';

export interface Subtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface Task {
  id: string;
  title: string;
  completed: boolean;
  dueDate?: string; // Deadline (hard due date)
  planFor?: string; // Planned work date (separate from deadline)
  priority: Priority;
  projectId?: string;
  projectName?: string;
  estimatedMinutes?: number;
  postponeCount?: number;
  subtasks?: Subtask[];
  notes?: string;
  createdAt: string;
  completedAt?: string;
  isDemo?: boolean; // Distinguishes sample records from real user records
}

export interface ProjectMilestone {
  id: string;
  title: string;
  completed: boolean;
  dueDate?: string;
}

export interface Project {
  id: string;
  title: string;
  category: string;
  progress: number; // 0 - 100
  totalTasks: number;
  completedTasks: number;
  dueDate: string;
  status: 'active' | 'on-hold' | 'completed';
  description?: string;
  milestones?: ProjectMilestone[];
  isDemo?: boolean; // Distinguishes sample records from real user records
}

export interface FocusGoal {
  id: string;
  title: string;
  subtitle: string;
  targetMinutes: number;
  completedMinutes: number;
  isComplete: boolean;
}

export type FocusSessionStatus = 'idle' | 'running' | 'paused' | 'completed' | 'cancelled';

export interface FocusSession {
  id: string;
  taskId?: string | null;
  taskTitle?: string | null;
  durationMs: number;
  durationMinutes: number;
  remainingMs?: number;
  startTime: string;
  endTime: string;
  status: FocusSessionStatus;
  pausedAt?: string;
  resumedAt?: string;
  completedAt?: string;
  actualDurationMs?: number;
  createdAt: string;
  updatedAt?: string;
}

export interface FocusStats {
  totalCompletedSessions: number;
  totalFocusMinutes: number;
  todayCompletedSessions: number;
  todayFocusMinutes: number;
  averageDurationMinutes: number;
}

export type HabitCategory =
  | 'Fitness'
  | 'Learning'
  | 'Personal Development'
  | 'Health'
  | 'Productivity'
  | 'Sleep'
  | 'Other';

export type HabitFrequency = 'daily' | 'weekdays' | 'weekly_target';

export type HabitStatus = 'active' | 'paused' | 'archived';

export interface Habit {
  id: string;
  name: string;
  description?: string;
  category: HabitCategory | string;
  icon?: string;
  frequency: HabitFrequency;
  selectedWeekdays?: string[]; // e.g. ['Mon', 'Wed', 'Fri']
  weeklyTarget?: number; // e.g. 3
  status: HabitStatus;
  streak?: number;
  completedToday?: boolean;
  isScheduledToday?: boolean;
  completionsThisWeek?: number;
  totalCompletionsCount?: number;
  createdAt: string;
  updatedAt?: string;
  isDemo?: boolean;
}

export interface HabitCompletion {
  id: string;
  habitId: string;
  completionDate: string; // YYYY-MM-DD
  completedAt: string; // ISO timestamp
  createdAt: string;
}

export interface HabitStats {
  activeHabitsCount: number;
  completedTodayCount: number;
  scheduledTodayCount: number;
  todayCompletionRate: number;
  weeklyCompletions: number;
  overallConsistency: number;
}

export interface DayProgress {
  day: string; // e.g. "Mon"
  fullDate: string;
  isoDate?: string; // YYYY-MM-DD, used for live progress calculation
  completedCount: number;
  targetCount: number;
  rate: number; // percentage
}

export interface WeeklyReviewMetric {
  completionRate: number;
  focusHours: number;
  activeHabitStreak: number;
  tasksCompleted: number;
}

export interface WeeklyReviewRecord {
  id: string;
  weekStart: string; // YYYY-MM-DD (Monday)
  weekEnd: string; // YYYY-MM-DD (Sunday)
  wentWell?: string;
  challenges?: string;
  nextWeekMainPriority?: string;
  nextWeekSecondaryPriorities?: string[];
  nextWeekImprovement?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface DailyMetricBreakdown {
  date: string; // YYYY-MM-DD
  dayName: string; // Mon, Tue, etc.
  tasksCompleted: number;
  focusMinutes: number;
  habitsCompleted: number;
}

export interface WeeklyTaskAnalytics {
  createdCount: number;
  completedCount: number;
  pendingCount: number;
  overdueCount: number;
  completionRate: number;
  missingTimestampCount: number;
}

export interface WeeklyProjectAnalytics {
  activeCount: number;
  updatedCount: number;
  completedMilestonesCount: number;
  avgProgress: number;
  projects: Array<{
    id: string;
    title: string;
    progress: number;
    totalTasks: number;
    completedTasks: number;
    updatedInPeriod: boolean;
  }>;
}

export interface WeeklyFocusAnalytics {
  completedSessionsCount: number;
  totalFocusMinutes: number;
  avgSessionMinutes: number;
  dailyBreakdown: number[]; // 7 numbers (Mon..Sun)
  recentSessions: Array<{
    id: string;
    taskTitle?: string | null;
    durationMinutes: number;
    completedAt: string;
  }>;
}

export interface WeeklyHabitAnalytics {
  activeHabitsCount: number;
  totalCompletions: number;
  scheduledOpportunities: number;
  completionRate: number;
  habits: Array<{
    id: string;
    name: string;
    category: string;
    frequency: string;
    targetCount: number;
    completedCount: number;
    rate: number;
  }>;
}

export interface WeekComparison {
  hasPreviousData: boolean;
  tasksCompletedDiff: number;
  focusMinutesDiff: number;
  focusSessionsDiff: number;
  habitRateDiff: number;
}

export interface WeeklyReviewAnalytics {
  startDate: string;
  endDate: string;
  tasks: WeeklyTaskAnalytics;
  projects: WeeklyProjectAnalytics;
  focus: WeeklyFocusAnalytics;
  habits: WeeklyHabitAnalytics;
  dailyBreakdown: DailyMetricBreakdown[];
  comparison: WeekComparison;
}

export interface UserProfile {
  name: string;
  displayName?: string;
  role: string;
  email: string;
  initials: string;
}

export interface AiSettings {
  serverUrl: string;
  model: string;
  contextLength: number;
  streamResponse: boolean;
}

export type AiActionType =
  | 'create_task'
  | 'update_priority'
  | 'reschedule_task'
  | 'update_project_status'
  | 'break_down_task'
  | 'reject_observation'
  | 'confirm_observation';

export interface AiActionProposal {
  id: string;
  type: AiActionType;
  title: string;
  description: string;
  details: Record<string, unknown>;
  status: 'pending' | 'applied' | 'dismissed';
}

export interface ChatSession {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant' | 'system';
  content: string;
  reasoning?: string;
  actions?: AiActionProposal[];
  timestamp: string;
}

export interface DeterministicStats {
  totalTasks: number;
  completedTasks: number;
  pendingTasks: number;
  overdueTasksCount: number;
  plannedTodayCount: number;
  highPriorityCount: number;
  activeProjectsCount: number;
  avgProjectCompletion: number;
  weeklyCompletedCount: number;
}

export interface BackupData {
  version: number;
  exportedAt: string;
  appName: string;
  tasks: Task[];
  projects: Project[];
  habits: unknown[];
  settings: unknown[];
  chatSessions: ChatSession[];
  chatMessages: ChatMessage[];
}

// ==========================================
// PHASE 6.2 — PERSONAL WORKING PROFILE
// ==========================================

export interface WorkingPreferences {
  planningStyle?: string; // e.g. "time-blocking", "list-based", "top-3-priorities", "energy-based", "flexible"
  taskBreakdownSize?: string; // e.g. "micro (2-5m)", "small (10-15m)", "standard (25m)", "milestones-only"
  focusDurationMinutes?: number; // e.g. 15, 25, 30, 45, 60, 90
  breakStyle?: string; // e.g. "movement", "complete-disengagement", "short-pause", "screen-free"
  communicationStyle?: string; // e.g. "concise", "supportive", "direct", "coaching", "analytical"
  guidanceLevel?: string; // e.g. "high (step-by-step)", "medium (guided options)", "low (autonomous suggestions)"
}

export interface ProductivityDifficulties {
  selectedDifficulties: string[]; // e.g. ["task-initiation", "task-breakdown", "maintaining-focus", "task-switching", "time-estimation", "overwhelm", "consistency", "returning-after-interruptions"]
  description?: string; // User's personal description or context
}

export interface PlanningPreferences {
  flexibleVsStructured?: string; // "structured", "flexible", "hybrid"
  dailyPlanningApproach?: string; // "morning-routine", "night-before", "as-needed", "time-blocked"
  suggestedPrioritiesCount?: number; // e.g. 1, 3, 5
  preferredTaskDurationMinutes?: number; // e.g. 15, 25, 45, 60
  unfinishedTasksHandling?: string; // "rollover-to-today", "prompt-to-reschedule", "leave-in-backlog", "review-first"
  nextActionChoiceStyle?: string; // "single-next-action", "several-choices", "guided-selection"
}

export interface AssistancePreferences {
  initiationHelp?: string; // e.g. "suggest-2-min-starter", "break-into-micro-steps", "countdown-timer", "ask-clarifying-question"
  overwhelmResponse?: string; // e.g. "clear-plate-pick-one", "encourage-pause", "sort-by-effort", "validate-and-simplify"
  missedPlansHandling?: string; // e.g. "no-guilt-resume", "re-estimate-realistic", "drop-non-essential", "inquire-friction"
  resumeWorkHelp?: string; // e.g. "recap-last-state", "suggest-easiest-subtask", "fresh-start"
  proactiveSmallerAlternatives?: boolean; // true/false
}

export type ObservationStatus = 'suggested' | 'confirmed' | 'rejected';
export type ObservationConfidence = 'low' | 'medium' | 'high';

export interface WorkingPatternObservation {
  id: string;
  observationText: string;
  evidenceOrSource: string;
  dateRecorded: string;
  confidenceLevel: ObservationConfidence;
  status: ObservationStatus;
  category?: MemoryCategory;
  lastUpdated?: string;
  sourceContext?: string;
}

export type MemoryCategory =
  | 'preference'
  | 'difficulty'
  | 'working_pattern'
  | 'situational'
  | 'hypothesis'
  | 'correction';

export interface ConversationalMemory {
  id: string;
  memoryText: string;
  category: MemoryCategory;
  sourceContext: string;
  dateRecorded: string;
  lastUpdated?: string;
  status: 'suggested' | 'confirmed' | 'rejected';
  confidenceLevel: 'low' | 'medium' | 'high';
  hasConflict?: boolean;
  conflictDetails?: string;
}

export interface WorkingProfile {
  id: string; // e.g. "default-profile"
  workingPreferences: WorkingPreferences;
  productivityDifficulties: ProductivityDifficulties;
  planningPreferences: PlanningPreferences;
  assistancePreferences: AssistancePreferences;
  observations: WorkingPatternObservation[];
  memories: ConversationalMemory[];
  createdAt: string;
  updatedAt: string;
}

