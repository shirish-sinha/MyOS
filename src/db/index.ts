import Dexie, { type Table } from 'dexie';
import type {
  Task,
  Project,
  AiSettings,
  ChatMessage,
  ChatSession,
  ProjectMilestone,
  DeterministicStats,
  BackupData,
} from '../types';

export interface SettingRecord {
  key: string;
  value: unknown;
  updatedAt: string;
}

export interface HabitRecord {
  id: string;
  name: string;
  category: string;
  streak: number;
  completedToday: boolean;
  isDemo?: boolean;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  serverUrl: 'http://127.0.0.1:1234',
  model: 'qwen/qwen3-8b',
  contextLength: 4096,
  streamResponse: true,
};

export class LifeOSDatabase extends Dexie {
  tasks!: Table<Task, string>;
  projects!: Table<Project, string>;
  habits!: Table<HabitRecord, string>;
  settings!: Table<SettingRecord, string>;
  chatSessions!: Table<ChatSession, string>;
  chatMessages!: Table<ChatMessage, string>;

  constructor(databaseName = 'MyLifeOSDatabase') {
    super(databaseName);

    // Schema version 1
    this.version(1).stores({
      tasks: 'id, title, completed, priority, projectId, dueDate, planFor, createdAt',
      projects: 'id, title, category, status, dueDate',
      habits: 'id, name, category, streak',
      settings: 'key, updatedAt',
    });

    // Schema version 2: Adds chatMessages
    this.version(2).stores({
      tasks: 'id, title, completed, priority, projectId, dueDate, planFor, createdAt',
      projects: 'id, title, category, status, dueDate',
      habits: 'id, name, category, streak',
      settings: 'key, updatedAt',
      chatMessages: 'id, role, timestamp',
    });

    // Schema version 3: Adds chatSessions, sessionId index on chatMessages, and isDemo index
    this.version(3).stores({
      tasks: 'id, title, completed, priority, projectId, dueDate, planFor, isDemo, createdAt',
      projects: 'id, title, category, status, dueDate, isDemo',
      habits: 'id, name, category, streak, isDemo',
      settings: 'key, updatedAt',
      chatSessions: 'id, updatedAt, createdAt',
      chatMessages: 'id, sessionId, role, timestamp',
    });
  }
}

export const db = new LifeOSDatabase();

/**
 * Initializes only missing local defaults. This function must be safe to run
 * during startup or fallback activation and must never remove existing records.
 */
export async function initializeDatabase(database: LifeOSDatabase = db): Promise<void> {
  // One read-write transaction serializes concurrent startup/fallback calls.
  // add() also prevents an existing setting from being overwritten by defaults.
  await database.transaction('rw', database.settings, database.chatSessions, async () => {
    const ensureSetting = async (record: SettingRecord) => {
      if (!(await database.settings.get(record.key))) {
        await database.settings.add(record);
      }
    };

    await ensureSetting({
      key: 'ai_settings',
      value: DEFAULT_AI_SETTINGS,
      updatedAt: new Date().toISOString(),
    });

    if ((await database.chatSessions.count()) === 0) {
      const now = new Date().toISOString();
      const defaultSession: ChatSession = {
        id: 'session-main',
        title: 'General Planning & Focus',
        createdAt: now,
        updatedAt: now,
        messageCount: 0,
      };
      await database.chatSessions.add(defaultSession);
    }
  });
}

/**
 * Accurately counts ONLY genuine, real user-created data in IndexedDB.
 * Filters out:
 *  - Demo records (isDemo: true or demo IDs)
 *  - Internal settings flags (demo_data_cleared, demo_data_seeded, ai_settings)
 *  - Default empty chat sessions (session-main with 0 messages)
 */
export async function countGenuineLegacyUserData(): Promise<{
  hasData: boolean;
  tasks: number;
  projects: number;
  habits: number;
  chatMessages: number;
  totalRecords: number;
}> {
  try {
    const tasks = await db.tasks
      .filter((t) => t.isDemo !== true && !['task-1', 'task-2', 'task-3', 'task-4'].includes(t.id))
      .count();
    const projects = await db.projects
      .filter((p) => p.isDemo !== true && !['proj-1', 'proj-2', 'proj-3'].includes(p.id))
      .count();
    const habits = await db.habits
      .filter((h) => h.isDemo !== true && !['h-1', 'h-2', 'h-3', 'h-4'].includes(h.id))
      .count();
    const chatMessages = await db.chatMessages.count();

    const totalRecords = tasks + projects + habits + chatMessages;
    return {
      hasData: totalRecords > 0,
      tasks,
      projects,
      habits,
      chatMessages,
      totalRecords,
    };
  } catch (err) {
    console.warn('[IndexedDB] Could not count genuine legacy data:', err);
    return { hasData: false, tasks: 0, projects: 0, habits: 0, chatMessages: 0, totalRecords: 0 };
  }
}

/**
 * Checks if demo records currently exist in the database.
 */
export async function hasDemoData(): Promise<boolean> {
  const demoTasks = await db.tasks.filter((t) => t.isDemo === true).count();
  const demoProjects = await db.projects.filter((p) => p.isDemo === true).count();
  return demoTasks > 0 || demoProjects > 0;
}

/**
 * Safely removes only placeholder/demo data.
 * Does NOT delete or overwrite user-created records.
 * Marks demo_data_cleared: true so samples are never re-seeded.
 */
export async function removeDemoData(): Promise<{
  tasksRemoved: number;
  projectsRemoved: number;
  habitsRemoved: number;
}> {
  const demoTaskKeys = await db.tasks
    .filter((t) => t.isDemo === true || ['task-1', 'task-2', 'task-3', 'task-4'].includes(t.id))
    .primaryKeys();
  await db.tasks.bulkDelete(demoTaskKeys);

  const demoProjectKeys = await db.projects
    .filter((p) => p.isDemo === true || ['proj-1', 'proj-2', 'proj-3'].includes(p.id))
    .primaryKeys();
  await db.projects.bulkDelete(demoProjectKeys);

  const demoHabitKeys = await db.habits
    .filter((h) => h.isDemo === true || ['h-1', 'h-2', 'h-3', 'h-4'].includes(h.id))
    .primaryKeys();
  await db.habits.bulkDelete(demoHabitKeys);

  await db.settings.put({
    key: 'demo_data_cleared',
    value: true,
    updatedAt: new Date().toISOString(),
  });

  return {
    tasksRemoved: demoTaskKeys.length,
    projectsRemoved: demoProjectKeys.length,
    habitsRemoved: demoHabitKeys.length,
  };
}

/**
 * Task CRUD Operations
 */
export async function getDbTasks(): Promise<Task[]> {
  return await db.tasks.orderBy('createdAt').reverse().toArray();
}

export async function addDbTask(task: Task): Promise<void> {
  await db.tasks.add(task);
  if (task.projectId) {
    await recalculateProjectProgress(task.projectId);
  }
}

export async function updateDbTask(id: string, changes: Partial<Task>): Promise<void> {
  const prevTask = await db.tasks.get(id);
  await db.tasks.update(id, changes);
  const updatedTask = await db.tasks.get(id);

  if (prevTask?.projectId) {
    await recalculateProjectProgress(prevTask.projectId);
  }
  if (updatedTask?.projectId && updatedTask.projectId !== prevTask?.projectId) {
    await recalculateProjectProgress(updatedTask.projectId);
  }
}

export async function toggleDbTask(id: string): Promise<boolean> {
  const task = await db.tasks.get(id);
  if (!task) return false;
  const newCompleted = !task.completed;
  await db.tasks.update(id, {
    completed: newCompleted,
    completedAt: newCompleted ? new Date().toISOString() : undefined,
  });
  if (task.projectId) {
    await recalculateProjectProgress(task.projectId);
  }
  return newCompleted;
}

export async function deleteDbTask(id: string): Promise<void> {
  const task = await db.tasks.get(id);
  await db.tasks.delete(id);
  if (task?.projectId) {
    await recalculateProjectProgress(task.projectId);
  }
}

/**
 * Project CRUD Operations
 */
export async function getDbProjects(): Promise<Project[]> {
  return await db.projects.toArray();
}

export async function addDbProject(project: Project): Promise<void> {
  await db.projects.add(project);
}

export async function updateDbProject(id: string, changes: Partial<Project>): Promise<void> {
  await db.projects.update(id, changes);
}

export async function deleteDbProject(id: string): Promise<void> {
  await db.projects.delete(id);
  // Unlink tasks assigned to this project so tasks are never orphaned or deleted
  const tasksToUnlink = await db.tasks.where('projectId').equals(id).toArray();
  for (const t of tasksToUnlink) {
    await db.tasks.update(t.id, { projectId: undefined, projectName: undefined });
  }
}

export async function addProjectMilestone(
  projectId: string,
  milestone: ProjectMilestone
): Promise<void> {
  const project = await db.projects.get(projectId);
  if (!project) return;
  const milestones = project.milestones ? [...project.milestones, milestone] : [milestone];
  await db.projects.update(projectId, { milestones });
  await recalculateProjectProgress(projectId);
}

export async function toggleProjectMilestone(
  projectId: string,
  milestoneId: string
): Promise<void> {
  const project = await db.projects.get(projectId);
  if (!project || !project.milestones) return;
  const updated = project.milestones.map((m) =>
    m.id === milestoneId ? { ...m, completed: !m.completed } : m
  );
  await db.projects.update(projectId, { milestones: updated });
  await recalculateProjectProgress(projectId);
}

export async function deleteProjectMilestone(
  projectId: string,
  milestoneId: string
): Promise<void> {
  const project = await db.projects.get(projectId);
  if (!project || !project.milestones) return;
  const updated = project.milestones.filter((m) => m.id !== milestoneId);
  await db.projects.update(projectId, { milestones: updated });
  await recalculateProjectProgress(projectId);
}

/**
 * Recalculates project completion percentage based on actual tasks and milestones.
 */
export async function recalculateProjectProgress(projectId: string): Promise<void> {
  const project = await db.projects.get(projectId);
  if (!project) return;

  const linkedTasks = await db.tasks.where('projectId').equals(projectId).toArray();
  const totalTasks = linkedTasks.length;
  const completedTasks = linkedTasks.filter((t) => t.completed).length;

  const milestones = project.milestones || [];
  const totalMilestones = milestones.length;
  const completedMilestones = milestones.filter((m) => m.completed).length;

  const totalItems = totalTasks + totalMilestones;
  const completedItems = completedTasks + completedMilestones;

  const progress = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : project.progress;

  await db.projects.update(projectId, {
    totalTasks,
    completedTasks,
    progress,
  });
}

/**
 * AI Settings Persistence
 */
export async function getDbAiSettings(): Promise<AiSettings> {
  const record = await db.settings.get('ai_settings');
  if (record && record.value) {
    return record.value as AiSettings;
  }
  return DEFAULT_AI_SETTINGS;
}

export async function saveDbAiSettings(settings: AiSettings): Promise<void> {
  await db.settings.put({
    key: 'ai_settings',
    value: settings,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Chat Session & Message Persistence
 */
export async function getChatSessions(): Promise<ChatSession[]> {
  return await db.chatSessions.orderBy('updatedAt').reverse().toArray();
}

export async function createChatSession(title = 'New Conversation'): Promise<ChatSession> {
  const newSession: ChatSession = {
    id: `session-${Date.now()}`,
    title,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    messageCount: 0,
  };
  await db.chatSessions.add(newSession);
  return newSession;
}

export async function updateChatSessionTitle(sessionId: string, title: string): Promise<void> {
  await db.chatSessions.update(sessionId, { title, updatedAt: new Date().toISOString() });
}

export async function getChatMessagesBySession(sessionId: string): Promise<ChatMessage[]> {
  return await db.chatMessages.where('sessionId').equals(sessionId).sortBy('timestamp');
}

export async function saveDbChatMessage(message: ChatMessage): Promise<void> {
  await db.chatMessages.put(message);
  // Update session messageCount and timestamp
  const session = await db.chatSessions.get(message.sessionId);
  if (session) {
    const count = await db.chatMessages.where('sessionId').equals(message.sessionId).count();
    let title = session.title;
    // Auto-name untitled session after first user message
    if (session.messageCount === 0 && message.role === 'user' && title === 'New Conversation') {
      title = message.content.slice(0, 36) + (message.content.length > 36 ? '...' : '');
    }
    await db.chatSessions.update(message.sessionId, {
      updatedAt: new Date().toISOString(),
      messageCount: count,
      title,
    });
  }
}

export async function deleteChatSession(sessionId: string): Promise<void> {
  await db.chatMessages.where('sessionId').equals(sessionId).delete();
  await db.chatSessions.delete(sessionId);
}

export async function clearAllChatHistory(): Promise<void> {
  await db.chatMessages.clear();
  await db.chatSessions.clear();
  await createChatSession('General Planning & Focus');
}

/**
 * Deterministic Statistics Engine
 */
export async function computeDeterministicStats(): Promise<DeterministicStats> {
  const allTasks = await db.tasks.toArray();
  const allProjects = await db.projects.toArray();

  const totalTasks = allTasks.length;
  const completedTasks = allTasks.filter((t) => t.completed).length;
  const pendingTasks = totalTasks - completedTasks;

  const plannedTodayCount = allTasks.filter(
    (t) => !t.completed && (t.planFor?.toLowerCase().includes('today') || t.dueDate?.toLowerCase().includes('today'))
  ).length;

  const overdueTasksCount = allTasks.filter((t) => {
    if (t.completed || !t.dueDate) return false;
    const due = t.dueDate.toLowerCase();
    return due.includes('overdue') || due.includes('yesterday');
  }).length;

  const highPriorityCount = allTasks.filter(
    (t) => !t.completed && (t.priority === 'urgent' || t.priority === 'high')
  ).length;

  const activeProjects = allProjects.filter((p) => p.status === 'active');
  const activeProjectsCount = activeProjects.length;

  const avgProjectCompletion =
    activeProjects.length > 0
      ? Math.round(
          activeProjects.reduce((acc, p) => acc + (p.progress || 0), 0) /
            activeProjects.length
        )
      : 0;

  return {
    totalTasks,
    completedTasks,
    pendingTasks,
    overdueTasksCount,
    plannedTodayCount,
    highPriorityCount,
    activeProjectsCount,
    avgProjectCompletion,
    weeklyCompletedCount: completedTasks,
  };
}

/**
 * Backup Export and Restore
 */
export async function exportBackupData(): Promise<BackupData> {
  const [tasks, projects, habits, settings, chatSessions, chatMessages] = await Promise.all([
    db.tasks.toArray(),
    db.projects.toArray(),
    db.habits.toArray(),
    db.settings.toArray(),
    db.chatSessions.toArray(),
    db.chatMessages.toArray(),
  ]);

  return {
    version: 1,
    appName: 'My Life OS',
    exportedAt: new Date().toISOString(),
    tasks,
    projects,
    habits,
    settings,
    chatSessions,
    chatMessages,
  };
}

export function validateBackupData(data: unknown): { valid: boolean; error?: string } {
  if (!data || typeof data !== 'object') {
    return { valid: false, error: 'File is not a valid JSON object.' };
  }
  const obj = data as Partial<BackupData>;
  if (!Array.isArray(obj.tasks) || !Array.isArray(obj.projects)) {
    return { valid: false, error: 'Backup is missing required tasks or projects collections.' };
  }
  return { valid: true };
}

export async function importBackupData(
  backup: BackupData,
  mode: 'merge' | 'replace'
): Promise<{ tasksCount: number; projectsCount: number }> {
  if (mode === 'replace') {
    await db.tasks.clear();
    await db.projects.clear();
    await db.habits.clear();
    await db.chatSessions.clear();
    await db.chatMessages.clear();
  }

  if (backup.tasks && backup.tasks.length > 0) {
    await db.tasks.bulkPut(backup.tasks);
  }
  if (backup.projects && backup.projects.length > 0) {
    await db.projects.bulkPut(backup.projects);
  }
  if (backup.habits && backup.habits.length > 0) {
    await db.habits.bulkPut(backup.habits as HabitRecord[]);
  }
  if (backup.chatSessions && backup.chatSessions.length > 0) {
    await db.chatSessions.bulkPut(backup.chatSessions);
  }
  if (backup.chatMessages && backup.chatMessages.length > 0) {
    await db.chatMessages.bulkPut(backup.chatMessages);
  }

  // Mark as seeded/cleared according to imported data
  await db.settings.put({
    key: 'demo_data_cleared',
    value: true,
    updatedAt: new Date().toISOString(),
  });

  return {
    tasksCount: backup.tasks?.length || 0,
    projectsCount: backup.projects?.length || 0,
  };
}
