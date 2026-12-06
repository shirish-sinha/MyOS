import { useState, useEffect, useCallback } from 'react';
import {
  apiGetTasks,
  apiCreateTask,
  apiUpdateTask,
  apiToggleTask,
  apiDeleteTask,
  apiGetProjects,
  apiCreateProject,
  apiUpdateProject,
  apiDeleteProject,
  apiAddMilestone,
  apiToggleMilestone,
  apiDeleteMilestone,
  apiGetDeterministicStats,
  apiGetDemoStatus,
  apiClearDemoData,
  apiGetProfile,
  apiUpdateProfile,
  apiGetFocusGoal,
  apiUpdateFocusGoal,
  apiClearFocusGoal,
  apiUpdateProfileObservation,
  getMigrationStatus,
  executeIndexedDbMigration,
  apiPreviewLegacyMigration,
} from '../services/api';
import type { MigrationPreview } from '../services/migrationComparison';
import {
  initializeDatabase,
  getDbTasks,
  getDbProjects,
  computeDeterministicStats,
  exportBackupData,
  countGenuineLegacyUserData,
  removeDemoData,
} from '../db';
import { buildEmptyWeekProgress } from '../data/demoData';
import { loadWithFallback } from '../utils/loadWithFallback';
import type {
  Task,
  Project,
  ProjectMilestone,
  FocusGoal,
  DayProgress,
  UserProfile,
  Priority,
  AiActionProposal,
  DeterministicStats,
} from '../types';

/**
 * Calculates real daily completion rates across the past 7 days based on
 * actual task records from MongoDB. Zero hardcoded placeholder values.
 */
function computeLiveWeeklyProgress(allTasks: Task[]): DayProgress[] {
  const baseWeek = buildEmptyWeekProgress();
  return baseWeek.map((day) => {
    // Tasks completed on this specific calendar date
    const completedOnDay = allTasks.filter((t) => {
      if (!t.completed) return false;
      const compDateStr = t.completedAt
        ? t.completedAt.split('T')[0]
        : t.createdAt
        ? t.createdAt.split('T')[0]
        : '';
      return compDateStr === day.isoDate;
    }).length;

    // Tasks that were planned, due, or created on this date
    const targetedOnDay = allTasks.filter((t) => {
      const planStr = t.planFor || '';
      const dueStr = t.dueDate || '';
      const createStr = t.createdAt ? t.createdAt.split('T')[0] : '';
      return (
        planStr.includes(day.day) ||
        (day.isoDate && dueStr.includes(day.isoDate)) ||
        createStr === day.isoDate
      );
    }).length;

    const targetCount = Math.max(completedOnDay, targetedOnDay);
    const rate = targetCount > 0 ? Math.round((completedOnDay / targetCount) * 100) : (completedOnDay > 0 ? 100 : 0);

    return {
      ...day,
      completedCount: completedOnDay,
      targetCount,
      rate,
    };
  });
}

export function useDashboardData() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [focusGoal, setFocusGoal] = useState<FocusGoal | null>(null);
  const [weeklyProgress, setWeeklyProgress] = useState<DayProgress[]>(buildEmptyWeekProgress);
  const [user, setUser] = useState<UserProfile>({
    name: 'User',
    role: 'Personal Workspace',
    email: '',
    initials: 'U',
  });
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [stats, setStats] = useState<DeterministicStats | null>(null);
  const [hasDemo, setHasDemo] = useState<boolean>(false);
  const [isUsingFallback, setIsUsingFallback] = useState<boolean>(false);
  const [migrationStatus, setMigrationStatus] = useState<{
    migrated: boolean;
    needsMigration: boolean;
    details?: Record<string, unknown>;
  }>({ migrated: false, needsMigration: false });

  // Load primary data from MongoDB (or fallback to IndexedDB)
  const reloadData = useCallback(async () => {
    try {
      setIsLoading(true);

      // Check migration status from backend against actual genuine IndexedDB user data
      try {
        const migStatus = await getMigrationStatus();
        const genuineData = await countGenuineLegacyUserData();
        const needsMig = !migStatus.migrated && !migStatus.details && genuineData.hasData;
        setMigrationStatus({
          migrated: migStatus.migrated,
          needsMigration: needsMig,
          details: migStatus.details,
        });
      } catch {
        // Backend not ready yet
      }

      const loadResult = await loadWithFallback(
        () =>
          Promise.all([
            apiGetTasks(),
            apiGetProjects(),
            apiGetDeterministicStats(),
            apiGetDemoStatus(),
            apiGetProfile(),
            apiGetFocusGoal(),
          ]),
        async () => {
          await initializeDatabase();
          const [localTasks, localProjects, localStats] = await Promise.all([
            getDbTasks(),
            getDbProjects(),
            computeDeterministicStats(),
          ]);
          return [localTasks, localProjects, localStats] as const;
        }
      );

      if (!loadResult.isFallback) {
        const [loadedTasks, loadedProjects, computedStats, demoStatus, loadedProfile, loadedFocus] = loadResult.data;
        setTasks(loadedTasks);
        setProjects(loadedProjects);
        setStats(computedStats);
        setHasDemo(demoStatus.hasDemo);
        setUser(loadedProfile);
        setFocusGoal(loadedFocus);
        setIsUsingFallback(false);

        // Compute live 7-day progress from actual task completion records
        setWeeklyProgress(computeLiveWeeklyProgress(loadedTasks));
      } else {
        // Graceful fallback: retain the existing local read path without cleanup.
        console.warn(
          '[useDashboardData] MongoDB API unavailable, operating in IndexedDB fallback mode:',
          loadResult.primaryError
        );
        setIsUsingFallback(true);
        const [localTasks, localProjects, localStats] = loadResult.data;
        setTasks(localTasks);
        setProjects(localProjects);
        setStats(localStats);
        setHasDemo(localTasks.some((t) => t.isDemo));
        setWeeklyProgress(computeLiveWeeklyProgress(localTasks));
      }
    } catch (err) {
      console.error('Failed to load productivity data:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    reloadData();
  }, [reloadData]);

  /**
   * One-time Migration from IndexedDB to MongoDB
   */
  const runMigration = useCallback(async (): Promise<{
    success: boolean;
    report?: Record<string, unknown>;
    error?: string;
  }> => {
    try {
      const backupSnapshot = await exportBackupData();
      const result = await executeIndexedDbMigration({
        tasks: backupSnapshot.tasks,
        projects: backupSnapshot.projects,
        habits: backupSnapshot.habits,
        settings: backupSnapshot.settings,
        chatSessions: backupSnapshot.chatSessions,
        chatMessages: backupSnapshot.chatMessages,
      });

      await reloadData();
      return { success: true, report: result.report };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      // Refresh migration status so a blocked or partially completed attempt
      // removes the first-time-import action from Settings immediately.
      await reloadData();
      return { success: false, error: msg };
    }
  }, [reloadData]);

  const previewLegacyMigration = useCallback(async (): Promise<MigrationPreview> => {
    const snapshot = await exportBackupData();
    return apiPreviewLegacyMigration({
      tasks: snapshot.tasks,
      projects: snapshot.projects,
      habits: snapshot.habits,
      settings: snapshot.settings,
      chatSessions: snapshot.chatSessions,
      chatMessages: snapshot.chatMessages,
    });
  }, []);

  /**
   * Safe removal of demo placeholder records from MongoDB and IndexedDB
   */
  const removeDemo = useCallback(async () => {
    try {
      await apiClearDemoData().catch(() => {});
      await removeDemoData().catch(() => {});
      await reloadData();
    } catch (err) {
      console.error('Failed to remove demo data:', err);
    }
  }, [reloadData]);

  /**
   * User Profile Update (Saved directly in MongoDB)
   */
  const updateUserProfile = useCallback(
    async (profile: Partial<UserProfile>) => {
      try {
        const updated = await apiUpdateProfile(profile);
        setUser(updated);
        setIsUsingFallback(false);
      } catch (err) {
        console.error('[useDashboardData] Failed to update profile in MongoDB:', err);
        throw err;
      }
    },
    []
  );

  /**
   * Focus Goal Operations (Saved directly in MongoDB)
   */
  const updateFocusGoal = useCallback(
    async (goal: Partial<FocusGoal> | null) => {
      try {
        if (!goal) {
          if (!isUsingFallback) {
            await apiClearFocusGoal();
          }
          setFocusGoal(null);
        } else {
          if (!isUsingFallback) {
            const saved = await apiUpdateFocusGoal(goal);
            setFocusGoal(saved);
          } else {
            setFocusGoal({
              id: goal.id || `focus-${Date.now()}`,
              title: goal.title || 'Main Focus',
              subtitle: goal.subtitle || '',
              targetMinutes: goal.targetMinutes || 60,
              completedMinutes: goal.completedMinutes || 0,
              isComplete: !!goal.isComplete,
            });
          }
        }
      } catch (err) {
        console.error('Failed to update focus goal:', err);
      }
    },
    [isUsingFallback]
  );

  const toggleFocus = useCallback(async () => {
    if (!focusGoal) return;
    const isNowComplete = !focusGoal.isComplete;
    const updated: FocusGoal = {
      ...focusGoal,
      isComplete: isNowComplete,
      completedMinutes: isNowComplete
        ? focusGoal.targetMinutes
        : Math.floor(focusGoal.targetMinutes / 2),
    };
    setFocusGoal(updated);
    if (!isUsingFallback) {
      await apiUpdateFocusGoal(updated);
    }
  }, [focusGoal, isUsingFallback]);

  /**
   * Task Management Operations (MongoDB)
   */
  const addTask = useCallback(
    async (
      title: string,
      priority: Priority = 'medium',
      planFor = 'Today',
      dueDate?: string,
      projectId?: string,
      projectName?: string,
      notes?: string,
      estimatedMinutes?: number
    ) => {
      const newTask: Partial<Task> = {
        title,
        priority,
        planFor,
        dueDate: dueDate || undefined,
        projectId,
        projectName,
        notes,
        estimatedMinutes,
        completed: false,
        createdAt: new Date().toISOString(),
        isDemo: false,
      };

      if (!isUsingFallback) {
        await apiCreateTask(newTask);
      }
      await reloadData();
    },
    [isUsingFallback, reloadData]
  );

  const editTask = useCallback(
    async (id: string, updates: Partial<Task>) => {
      if (!isUsingFallback) {
        await apiUpdateTask(id, updates);
      }
      await reloadData();
    },
    [isUsingFallback, reloadData]
  );

  const deleteTask = useCallback(
    async (id: string) => {
      if (!isUsingFallback) {
        await apiDeleteTask(id);
      }
      await reloadData();
    },
    [isUsingFallback, reloadData]
  );

  const toggleTask = useCallback(
    async (id: string) => {
      // Optimistic UI update
      setTasks((prev) =>
        prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
      );

      if (!isUsingFallback) {
        await apiToggleTask(id);
      }
      await reloadData();
    },
    [isUsingFallback, reloadData]
  );

  /**
   * Project Management Operations (MongoDB)
   */
  const createProject = useCallback(
    async (
      title: string,
      category: string,
      dueDate: string,
      description?: string,
      status: 'active' | 'on-hold' | 'completed' = 'active',
      milestones: ProjectMilestone[] = []
    ) => {
      const newProj: Partial<Project> = {
        title,
        category,
        dueDate,
        description,
        status,
        milestones,
        isDemo: false,
      };

      if (!isUsingFallback) {
        await apiCreateProject(newProj);
      }
      await reloadData();
    },
    [isUsingFallback, reloadData]
  );

  const editProject = useCallback(
    async (id: string, updates: Partial<Project>) => {
      if (!isUsingFallback) {
        await apiUpdateProject(id, updates);
      }
      await reloadData();
    },
    [isUsingFallback, reloadData]
  );

  const deleteProject = useCallback(
    async (id: string) => {
      if (!isUsingFallback) {
        await apiDeleteProject(id);
      }
      await reloadData();
    },
    [isUsingFallback, reloadData]
  );

  const addMilestone = useCallback(
    async (projectId: string, title: string, dueDate?: string) => {
      if (!isUsingFallback) {
        await apiAddMilestone(projectId, { title, dueDate });
      }
      await reloadData();
    },
    [isUsingFallback, reloadData]
  );

  const toggleMilestone = useCallback(
    async (projectId: string, milestoneId: string) => {
      if (!isUsingFallback) {
        await apiToggleMilestone(projectId, milestoneId);
      }
      await reloadData();
    },
    [isUsingFallback, reloadData]
  );

  const deleteMilestone = useCallback(
    async (projectId: string, milestoneId: string) => {
      if (!isUsingFallback) {
        await apiDeleteMilestone(projectId, milestoneId);
      }
      await reloadData();
    },
    [isUsingFallback, reloadData]
  );

  /**
   * Safe execution of AI-proposed actions (Stored in MongoDB)
   */
  const applyAiAction = useCallback(
    async (action: AiActionProposal): Promise<{ success: boolean; message: string }> => {
      try {
        const details = action.details;

        switch (action.type) {
          case 'create_task': {
            const title = String(details.title || 'New Task');
            const priority = (details.priority as Priority) || 'medium';
            const planFor = String(details.planFor || 'Today');
            const dueDate = details.dueDate ? String(details.dueDate) : undefined;
            const projectId = details.projectId ? String(details.projectId) : undefined;
            await addTask(title, priority, planFor, dueDate, projectId);
            return { success: true, message: `Task "${title}" created in MongoDB.` };
          }

          case 'update_priority': {
            const taskId = String(details.taskId);
            const priority = details.priority as Priority;
            await editTask(taskId, { priority });
            return { success: true, message: `Task priority updated to ${priority} in MongoDB.` };
          }

          case 'reschedule_task': {
            const taskId = String(details.taskId);
            const planFor = String(details.planFor || details.date || 'Tomorrow');
            await editTask(taskId, { planFor });
            return { success: true, message: `Task rescheduled to ${planFor} in MongoDB.` };
          }

          case 'break_down_task': {
            const taskId = String(details.taskId);
            const subtaskTitles = Array.isArray(details.subtasks)
              ? details.subtasks
              : [];
            const subtasks = subtaskTitles.map((t: string, i: number) => ({
              id: `sub-${Date.now()}-${i}`,
              title: String(t),
              completed: false,
            }));
            await editTask(taskId, { subtasks });
            return {
              success: true,
              message: `Added ${subtasks.length} subtasks to task in MongoDB.`,
            };
          }

          case 'update_project_status': {
            const projectId = String(details.projectId);
            const status = details.status as 'active' | 'on-hold' | 'completed';
            await editProject(projectId, { status });
            return { success: true, message: `Project status changed to ${status} in MongoDB.` };
          }

          case 'reject_observation': {
            const observationId = String(details.observationId || '');
            if (!observationId) {
              return { success: false, message: 'Missing observationId for rejection.' };
            }
            await apiUpdateProfileObservation(observationId, { status: 'rejected' });
            return { success: true, message: 'Observation rejected and excluded from AI evidence.' };
          }

          case 'confirm_observation': {
            const observationId = String(details.observationId || '');
            if (!observationId) {
              return { success: false, message: 'Missing observationId for confirmation.' };
            }
            await apiUpdateProfileObservation(observationId, { status: 'confirmed' });
            return { success: true, message: 'Observation confirmed and added to profile evidence.' };
          }

          default:
            return { success: false, message: 'Unrecognized action type.' };
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        return { success: false, message: `Failed to apply action: ${msg}` };
      }
    },
    [addTask, editTask, editProject]
  );

  return {
    tasks,
    projects,
    focusGoal,
    weeklyProgress,
    user,
    isLoading,
    stats,
    hasDemo,
    isUsingFallback,
    migrationStatus,
    runMigration,
    previewLegacyMigration,
    addTask,
    editTask,
    deleteTask,
    toggleTask,
    createProject,
    editProject,
    deleteProject,
    addMilestone,
    toggleMilestone,
    deleteMilestone,
    removeDemo,
    toggleFocus,
    updateFocusGoal,
    updateUserProfile,
    applyAiAction,
    reloadData,
  };
}
