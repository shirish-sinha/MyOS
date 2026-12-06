import type {
  Task,
  Project,
  ChatMessage,
  ChatSession,
  DeterministicStats,
  UserProfile,
  FocusGoal,
  AiSettings,
  FocusSession,
  FocusStats,
  Habit,
  HabitCompletion,
  HabitStats,
  WeeklyReviewRecord,
  WeeklyReviewAnalytics,
  WorkingProfile,
} from '../types';
import type { MigrationPreview } from './migrationComparison';

export interface BackendServicesStatus {
  backend: string;
  databaseEngine: string;
  mongo: {
    connected: boolean;
    latencyMs: number;
    database: string;
    collections?: string[];
    error?: string;
  };
  lmStudio: {
    connected: boolean;
    latencyMs: number;
    models: Array<{ id: string }>;
    error?: string;
  };
  migration?: {
    status: string;
    migratedAt?: string;
    destinationCounts?: Record<string, number>;
  } | null;
}

function getBaseUrl(): string {
  if (typeof window !== 'undefined') return '/api';
  return process.env.API_BASE_URL || 'http://127.0.0.1:3001/api';
}

/**
 * Health & Backend Services Status
 */
export async function getBackendStatus(): Promise<BackendServicesStatus> {
  const res = await fetch(`${getBaseUrl()}/status`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

/**
 * Migration APIs
 */
export async function getMigrationStatus(): Promise<{
  migrated: boolean;
  details?: Record<string, unknown>;
}> {
  const res = await fetch(`${getBaseUrl()}/migration/status`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return await res.json();
}

/** Read-only legacy comparison; this never calls the import endpoint. */
export async function apiPreviewLegacyMigration(payload: {
  tasks: unknown[];
  projects: unknown[];
  habits: unknown[];
  settings: unknown[];
  chatSessions: unknown[];
  chatMessages: unknown[];
}): Promise<MigrationPreview> {
  const res = await fetch(`${getBaseUrl()}/migration/preview`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Preview failed (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function executeIndexedDbMigration(payload: {
  tasks: Task[];
  projects: Project[];
  habits: unknown[];
  settings: unknown[];
  chatSessions: ChatSession[];
  chatMessages: ChatMessage[];
}): Promise<{
  success: boolean;
  report: Record<string, unknown>;
}> {
  const res = await fetch(`${getBaseUrl()}/migration/indexeddb`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || `Migration failed (HTTP ${res.status})`);
  }
  return await res.json();
}

/**
 * Tasks APIs (MongoDB)
 */
export async function apiGetTasks(): Promise<Task[]> {
  const res = await fetch(`${getBaseUrl()}/tasks`);
  if (!res.ok) throw new Error(`Failed to fetch tasks: ${res.statusText}`);
  return await res.json();
}

export async function apiCreateTask(taskData: Partial<Task>): Promise<Task> {
  const res = await fetch(`${getBaseUrl()}/tasks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(taskData),
  });
  if (!res.ok) throw new Error(`Failed to create task: ${res.statusText}`);
  return await res.json();
}

export async function apiUpdateTask(id: string, updates: Partial<Task>): Promise<Task> {
  const res = await fetch(`${getBaseUrl()}/tasks/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error(`Failed to update task: ${res.statusText}`);
  return await res.json();
}

export async function apiToggleTask(id: string): Promise<Task> {
  const res = await fetch(`${getBaseUrl()}/tasks/${id}/toggle`, {
    method: 'PATCH',
  });
  if (!res.ok) throw new Error(`Failed to toggle task: ${res.statusText}`);
  return await res.json();
}

export async function apiDeleteTask(id: string): Promise<{ success: boolean; id: string }> {
  const res = await fetch(`${getBaseUrl()}/tasks/${id}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Failed to delete task: ${res.statusText}`);
  return await res.json();
}

/**
 * Projects APIs (MongoDB)
 */
export async function apiGetProjects(): Promise<Project[]> {
  const res = await fetch(`${getBaseUrl()}/projects`);
  if (!res.ok) throw new Error(`Failed to fetch projects: ${res.statusText}`);
  return await res.json();
}

export async function apiCreateProject(projectData: Partial<Project>): Promise<Project> {
  const res = await fetch(`${getBaseUrl()}/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(projectData),
  });
  if (!res.ok) throw new Error(`Failed to create project: ${res.statusText}`);
  return await res.json();
}

export async function apiUpdateProject(id: string, updates: Partial<Project>): Promise<Project> {
  const res = await fetch(`${getBaseUrl()}/projects/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error(`Failed to update project: ${res.statusText}`);
  return await res.json();
}

export async function apiDeleteProject(id: string): Promise<{ success: boolean; id: string }> {
  const res = await fetch(`${getBaseUrl()}/projects/${id}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Failed to delete project: ${res.statusText}`);
  return await res.json();
}

export async function apiAddMilestone(
  projectId: string,
  milestone: { title: string; dueDate?: string }
): Promise<Project> {
  const res = await fetch(`${getBaseUrl()}/projects/${projectId}/milestones`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(milestone),
  });
  if (!res.ok) throw new Error(`Failed to add milestone: ${res.statusText}`);
  return await res.json();
}

export async function apiToggleMilestone(
  projectId: string,
  milestoneId: string
): Promise<Project> {
  const res = await fetch(`${getBaseUrl()}/projects/${projectId}/milestones/${milestoneId}/toggle`, {
    method: 'PATCH',
  });
  if (!res.ok) throw new Error(`Failed to toggle milestone: ${res.statusText}`);
  return await res.json();
}

export async function apiDeleteMilestone(
  projectId: string,
  milestoneId: string
): Promise<Project> {
  const res = await fetch(`${getBaseUrl()}/projects/${projectId}/milestones/${milestoneId}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Failed to delete milestone: ${res.statusText}`);
  return await res.json();
}

/**
 * Habits APIs (MongoDB)
 */
export async function apiGetHabits(date?: string): Promise<Habit[]> {
  const url = date ? `${getBaseUrl()}/habits?date=${encodeURIComponent(date)}` : `${getBaseUrl()}/habits`;
  const res = await fetch(url);
  if (!res.ok) return [];
  return await res.json();
}

export async function apiCreateHabit(habitData: Partial<Habit>): Promise<Habit> {
  const res = await fetch(`${getBaseUrl()}/habits`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(habitData),
  });
  if (!res.ok) throw new Error(`Failed to create habit: ${res.statusText}`);
  return await res.json();
}

export async function apiUpdateHabit(id: string, updates: Partial<Habit>): Promise<Habit> {
  const res = await fetch(`${getBaseUrl()}/habits/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error(`Failed to update habit: ${res.statusText}`);
  return await res.json();
}

export async function apiUpdateHabitStatus(
  id: string,
  status: 'active' | 'paused' | 'archived'
): Promise<Habit> {
  const res = await fetch(`${getBaseUrl()}/habits/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  if (!res.ok) throw new Error(`Failed to update habit status: ${res.statusText}`);
  return await res.json();
}

export async function apiDeleteHabit(id: string): Promise<{ success: boolean; id: string }> {
  const res = await fetch(`${getBaseUrl()}/habits/${id}`, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Failed to delete habit: ${res.statusText}`);
  return await res.json();
}

export async function apiCompleteHabit(
  id: string,
  date?: string
): Promise<{ success: boolean; completion: HabitCompletion }> {
  const res = await fetch(`${getBaseUrl()}/habits/${id}/complete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ date }),
  });
  if (!res.ok) throw new Error(`Failed to complete habit: ${res.statusText}`);
  return await res.json();
}

export async function apiUndoHabitCompletion(
  id: string,
  date?: string
): Promise<{ success: boolean; habitId: string; completionDate: string }> {
  const url = date
    ? `${getBaseUrl()}/habits/${id}/complete?date=${encodeURIComponent(date)}`
    : `${getBaseUrl()}/habits/${id}/complete`;
  const res = await fetch(url, {
    method: 'DELETE',
  });
  if (!res.ok) throw new Error(`Failed to undo habit completion: ${res.statusText}`);
  return await res.json();
}

export async function apiToggleHabit(id: string): Promise<Habit> {
  const res = await fetch(`${getBaseUrl()}/habits/${id}/toggle`, {
    method: 'PATCH',
  });
  if (!res.ok) throw new Error(`Failed to toggle habit`);
  return await res.json();
}

export async function apiGetHabitCompletions(
  habitId?: string,
  startDate?: string,
  endDate?: string
): Promise<HabitCompletion[]> {
  const params = new URLSearchParams();
  if (habitId) params.append('habitId', habitId);
  if (startDate) params.append('startDate', startDate);
  if (endDate) params.append('endDate', endDate);
  const query = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${getBaseUrl()}/habits/completions${query}`);
  if (!res.ok) return [];
  return await res.json();
}

export async function apiGetHabitStats(date?: string): Promise<HabitStats> {
  const url = date
    ? `${getBaseUrl()}/habits/stats?date=${encodeURIComponent(date)}`
    : `${getBaseUrl()}/habits/stats`;
  const res = await fetch(url);
  if (!res.ok) {
    return {
      activeHabitsCount: 0,
      scheduledTodayCount: 0,
      completedTodayCount: 0,
      todayCompletionRate: 0,
      weeklyCompletions: 0,
      overallConsistency: 0,
    };
  }
  return await res.json();
}

/**
 * Weekly Review & Analytics APIs (MongoDB)
 */
export async function apiGetWeeklyReviewAnalytics(
  startDate?: string,
  endDate?: string
): Promise<WeeklyReviewAnalytics> {
  const params = new URLSearchParams();
  if (startDate) params.append('startDate', startDate);
  if (endDate) params.append('endDate', endDate);
  const query = params.toString() ? `?${params.toString()}` : '';
  const res = await fetch(`${getBaseUrl()}/weekly-reviews/analytics${query}`);
  if (!res.ok) throw new Error(`Failed to fetch weekly analytics: ${res.statusText}`);
  return await res.json();
}

export async function apiGetWeeklyReview(weekStart: string): Promise<WeeklyReviewRecord | null> {
  const res = await fetch(`${getBaseUrl()}/weekly-reviews?weekStart=${encodeURIComponent(weekStart)}`);
  if (!res.ok) return null;
  return await res.json();
}

export async function apiSaveWeeklyReview(
  reviewData: Partial<WeeklyReviewRecord>
): Promise<WeeklyReviewRecord> {
  const res = await fetch(`${getBaseUrl()}/weekly-reviews`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(reviewData),
  });
  if (!res.ok) throw new Error(`Failed to save weekly review: ${res.statusText}`);
  return await res.json();
}

/**
 * Deterministic Stats API (MongoDB)
 */
export async function apiGetDeterministicStats(): Promise<DeterministicStats> {
  const res = await fetch(`${getBaseUrl()}/stats`);
  if (!res.ok) throw new Error(`Failed to compute statistics`);
  return await res.json();
}

/**
 * Focus Sessions API (MongoDB)
 */
export async function apiGetFocusSessions(): Promise<FocusSession[]> {
  const res = await fetch(`${getBaseUrl()}/focus-sessions`);
  if (!res.ok) throw new Error(`Failed to fetch focus sessions: ${res.statusText}`);
  return await res.json();
}

export async function apiGetFocusStats(): Promise<FocusStats> {
  const res = await fetch(`${getBaseUrl()}/focus-sessions/stats`);
  if (!res.ok) throw new Error(`Failed to fetch focus stats: ${res.statusText}`);
  return await res.json();
}

export async function apiCreateFocusSession(session: {
  durationMs: number;
  taskId?: string | null;
  taskTitle?: string | null;
}): Promise<FocusSession> {
  const res = await fetch(`${getBaseUrl()}/focus-sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(session),
  });
  if (!res.ok) throw new Error(`Failed to create focus session: ${res.statusText}`);
  return await res.json();
}

export async function apiUpdateFocusSession(
  id: string,
  updates: Partial<FocusSession>
): Promise<FocusSession> {
  const res = await fetch(`${getBaseUrl()}/focus-sessions/${id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) throw new Error(`Failed to update focus session: ${res.statusText}`);
  return await res.json();
}



/**
 * Settings APIs (MongoDB)
 */
export async function apiGetSetting(key: string): Promise<any> {
  try {
    const res = await fetch(`${getBaseUrl()}/settings/${key}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data?.value || null;
  } catch {
    return null;
  }
}

export async function apiSaveSetting(key: string, value: unknown): Promise<void> {
  const res = await fetch(`${getBaseUrl()}/settings/${key}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${res.status}: Failed to save setting "${key}" to MongoDB`);
  }
}

/**
 * AI Settings APIs (MongoDB)
 */
export async function apiGetAiSettings(): Promise<AiSettings | null> {
  try {
    const res = await fetch(`${getBaseUrl()}/settings/ai_settings`);
    if (!res.ok) return null;
    const data = await res.json();
    if (!data) return null;
    const val = data.value || data;
    return {
      serverUrl: val.serverUrl || 'http://127.0.0.1:1234',
      model: val.model || 'qwen/qwen3-8b',
      contextLength: Number(val.contextLength) || 4096,
      streamResponse: val.streamResponse !== false,
    };
  } catch {
    return null;
  }
}

export async function apiSaveAiSettings(settings: AiSettings): Promise<void> {
  const res = await fetch(`${getBaseUrl()}/settings/ai_settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ value: settings }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${res.status}: Failed to save AI configuration to MongoDB`);
  }
}

/**
 * Profile APIs (MongoDB)
 */
export async function apiGetProfile(): Promise<UserProfile> {
  const res = await fetch(`${getBaseUrl()}/profile`);
  if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to fetch profile from MongoDB`);
  return await res.json();
}

export async function apiUpdateProfile(profile: Partial<UserProfile>): Promise<UserProfile> {
  const res = await fetch(`${getBaseUrl()}/profile`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(profile),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${res.status}: Failed to save profile to MongoDB`);
  }
  return await res.json();
}

/**
 * Focus Goal APIs (MongoDB)
 */
export async function apiGetFocusGoal(): Promise<FocusGoal | null> {
  try {
    const res = await fetch(`${getBaseUrl()}/focus`);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function apiUpdateFocusGoal(goal: Partial<FocusGoal> | null): Promise<FocusGoal | null> {
  const res = await fetch(`${getBaseUrl()}/focus`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(goal),
  });
  if (!res.ok) throw new Error(`Failed to update focus goal`);
  return await res.json();
}

export async function apiClearFocusGoal(): Promise<void> {
  await fetch(`${getBaseUrl()}/focus`, { method: 'DELETE' });
}

/**
 * Chat History APIs (MongoDB)
 */
export async function apiGetChatSessions(): Promise<ChatSession[]> {
  const res = await fetch(`${getBaseUrl()}/chat-sessions`);
  if (!res.ok) return [];
  return await res.json();
}

export async function apiCreateChatSession(title = 'New Conversation'): Promise<ChatSession> {
  const res = await fetch(`${getBaseUrl()}/chat-sessions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });
  if (!res.ok) throw new Error(`Failed to create chat session`);
  return await res.json();
}

export async function apiDeleteChatSession(id: string): Promise<void> {
  await fetch(`${getBaseUrl()}/chat-sessions/${id}`, {
    method: 'DELETE',
  });
}

export async function apiGetChatMessages(sessionId: string): Promise<ChatMessage[]> {
  const res = await fetch(`${getBaseUrl()}/chat-sessions/${sessionId}/messages`);
  if (!res.ok) return [];
  return await res.json();
}

export async function apiSaveChatMessage(message: ChatMessage): Promise<void> {
  await fetch(`${getBaseUrl()}/chat-messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
  });
}

/**
 * Demo Data APIs (MongoDB)
 */
export async function apiGetDemoStatus(): Promise<{ hasDemo: boolean }> {
  try {
    const res = await fetch(`${getBaseUrl()}/demo/status`);
    if (!res.ok) return { hasDemo: false };
    return await res.json();
  } catch {
    return { hasDemo: false };
  }
}

export async function apiClearDemoData(): Promise<{
  success: boolean;
  tasksRemoved: number;
  projectsRemoved: number;
}> {
  const res = await fetch(`${getBaseUrl()}/demo/clear`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(`Failed to clear demo data`);
  return await res.json();
}

/**
 * Backup APIs (MongoDB)
 */
export async function apiExportBackup(): Promise<any> {
  const res = await fetch(`${getBaseUrl()}/backup/export`);
  if (!res.ok) throw new Error(`Failed to export backup`);
  return await res.json();
}

export interface DurableBackupResult {
  backupId: string;
  createdAt: string;
  fileSizeBytes: number;
  collectionCount: number;
  documentCount: number;
  verified: true;
  formatVersion: number;
}

export async function apiCreateDurableBackup(): Promise<DurableBackupResult> {
  const res = await fetch(`${getBaseUrl()}/backup/create`, { method: 'POST' });
  if (!res.ok) {
    const error = await res.json().catch(() => ({}));
    throw new Error(error.error || `Local backup could not be created or verified (HTTP ${res.status}).`);
  }
  return await res.json();
}

export async function apiImportBackup(backup: any, mode: 'merge' | 'replace'): Promise<any> {
  const res = await fetch(`${getBaseUrl()}/backup/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ backup, mode }),
  });
  if (!res.ok) {
    const err = await res.json();
    throw new Error(err.error || `Failed to import backup`);
  }
  return await res.json();
}

/**
 * Personal Working Profile APIs (MongoDB)
 */
export async function apiGetPersonalProfile(): Promise<WorkingProfile | null> {
  const res = await fetch(`${getBaseUrl()}/personal-profile`);
  if (!res.ok) {
    throw new Error(`Failed to load working profile (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function apiInitPersonalProfile(): Promise<WorkingProfile> {
  const res = await fetch(`${getBaseUrl()}/personal-profile/init`, {
    method: 'POST',
  });
  if (!res.ok) {
    throw new Error(`Failed to initialize working profile (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function apiUpdateProfileSection<T extends keyof WorkingProfile>(
  sectionName: 'workingPreferences' | 'productivityDifficulties' | 'planningPreferences' | 'assistancePreferences',
  sectionData: WorkingProfile[T]
): Promise<WorkingProfile> {
  const res = await fetch(`${getBaseUrl()}/personal-profile/section/${sectionName}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sectionData),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to update ${sectionName} (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function apiAddProfileObservation(
  observationText: string,
  evidenceOrSource?: string,
  confidenceLevel: 'low' | 'medium' | 'high' = 'medium'
): Promise<WorkingProfile> {
  const res = await fetch(`${getBaseUrl()}/personal-profile/observations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ observationText, evidenceOrSource, confidenceLevel }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to add observation (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function apiUpdateProfileObservation(
  obsId: string,
  updates: { status?: 'suggested' | 'confirmed' | 'rejected'; observationText?: string; confidenceLevel?: 'low' | 'medium' | 'high' }
): Promise<WorkingProfile> {
  const res = await fetch(`${getBaseUrl()}/personal-profile/observations/${obsId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to update observation (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function apiDeleteProfileObservation(obsId: string): Promise<WorkingProfile> {
  const res = await fetch(`${getBaseUrl()}/personal-profile/observations/${obsId}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to delete observation (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function apiResetPersonalProfile(): Promise<WorkingProfile> {
  const res = await fetch(`${getBaseUrl()}/personal-profile/reset`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ confirm: true }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to reset profile (HTTP ${res.status})`);
  }
  return await res.json();
}

/**
 * Conversational Memories APIs (MongoDB) (Phase 6.2.2)
 */
export async function apiAddConversationalMemory(
  memoryText: string,
  category: 'preference' | 'difficulty' | 'working_pattern' | 'situational' | 'hypothesis' | 'correction' = 'hypothesis',
  sourceContext?: string,
  confidenceLevel: 'low' | 'medium' | 'high' = 'medium'
): Promise<{
  memory?: any;
  hasConflict?: boolean;
  conflictDetails?: string;
  duplicate?: boolean;
  message?: string;
  profile: WorkingProfile;
}> {
  const res = await fetch(`${getBaseUrl()}/personal-profile/memories`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ memoryText, category, sourceContext, confidenceLevel }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to add conversational memory (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function apiUpdateConversationalMemory(
  memId: string,
  updates: {
    status?: 'suggested' | 'confirmed' | 'rejected';
    memoryText?: string;
    category?: 'preference' | 'difficulty' | 'working_pattern' | 'situational' | 'hypothesis' | 'correction';
    confidenceLevel?: 'low' | 'medium' | 'high';
  }
): Promise<WorkingProfile> {
  const res = await fetch(`${getBaseUrl()}/personal-profile/memories/${memId}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to update conversational memory (HTTP ${res.status})`);
  }
  return await res.json();
}

export async function apiDeleteConversationalMemory(memId: string): Promise<WorkingProfile> {
  const res = await fetch(`${getBaseUrl()}/personal-profile/memories/${memId}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `Failed to delete conversational memory (HTTP ${res.status})`);
  }
  return await res.json();
}



