import { Router, type Request, type Response } from 'express';
import { getDb, checkMongoStatus } from './db';
import {
  LEGACY_MIGRATION_NAME,
  LEGACY_MIGRATION_RESERVATION_ID,
  reserveFirstTimeLegacyMigration,
} from './migrationGuard';
import { createMigrationPreview, validateLegacySnapshot } from './migrationPreview';
import { createDurableBackup } from './mongodbBackup';

export const apiRouter = Router();

/**
 * Health & Services Status (MongoDB + LM Studio)
 */
apiRouter.get('/health', async (_req: Request, res: Response) => {
  const mongoStatus = await checkMongoStatus();
  res.json({
    status: 'ok',
    mongo: mongoStatus,
    timestamp: new Date().toISOString(),
  });
});

/**
 * Helper: Recalculate project progress dynamically in MongoDB
 */
async function recalculateMongoProjectProgress(projectId: string): Promise<void> {
  const db = getDb();
  const project = await db.collection('projects').findOne({ id: projectId });
  if (!project) return;

  const linkedTasks = await db.collection('tasks').find({ projectId }).toArray();
  const totalTasks = linkedTasks.length;
  const completedTasks = linkedTasks.filter((t) => t.completed).length;

  const milestones = Array.isArray(project.milestones) ? project.milestones : [];
  const totalMilestones = milestones.length;
  const completedMilestones = milestones.filter((m: { completed: boolean }) => m.completed).length;

  const totalItems = totalTasks + totalMilestones;
  const completedItems = completedTasks + completedMilestones;
  const progress = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : (project.progress || 0);

  await db.collection('projects').updateOne(
    { id: projectId },
    {
      $set: {
        totalTasks,
        completedTasks,
        progress,
        updatedAt: new Date().toISOString(),
      },
    }
  );
}

// ==========================================
// TASKS CRUD
// ==========================================

/**
 * Focus Sessions CRUD & Statistics (MongoDB)
 */
apiRouter.get('/focus-sessions', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const sessions = await db.collection('focus_sessions').find({}).sort({ createdAt: -1 }).toArray();
    res.json(sessions);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.get('/focus-sessions/stats', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const completedSessions = await db
      .collection('focus_sessions')
      .find({ status: 'completed' })
      .sort({ completedAt: -1 })
      .toArray();

    const totalCompletedSessions = completedSessions.length;
    const totalFocusMinutes = Math.round(
      completedSessions.reduce((acc, s) => acc + (s.actualDurationMs || s.durationMs || 0), 0) / 60000
    );

    const todayIsoPrefix = new Date().toISOString().split('T')[0];
    const todaySessions = completedSessions.filter((s) => {
      const dateStr = s.completedAt || s.createdAt || '';
      return dateStr.startsWith(todayIsoPrefix);
    });

    const todayCompletedSessions = todaySessions.length;
    const todayFocusMinutes = Math.round(
      todaySessions.reduce((acc, s) => acc + (s.actualDurationMs || s.durationMs || 0), 0) / 60000
    );

    const averageDurationMinutes =
      totalCompletedSessions > 0 ? Math.round(totalFocusMinutes / totalCompletedSessions) : 0;

    res.json({
      totalCompletedSessions,
      totalFocusMinutes,
      todayCompletedSessions,
      todayFocusMinutes,
      averageDurationMinutes,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/focus-sessions', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { durationMs, taskId, taskTitle } = req.body;
    if (typeof durationMs !== 'number' || durationMs <= 0 || isNaN(durationMs)) {
      res.status(400).json({ error: 'Invalid durationMs: must be a positive number' });
      return;
    }

    // Resolve task title if taskId was given without taskTitle
    let resolvedTaskTitle = taskTitle || null;
    if (taskId && !resolvedTaskTitle) {
      const task = await db.collection('tasks').findOne({ id: taskId });
      if (task) {
        resolvedTaskTitle = task.title;
      }
    }

    // Cancel any previous uncompleted sessions to prevent concurrent active sessions
    await db.collection('focus_sessions').updateMany(
      { status: { $in: ['running', 'paused'] } },
      { $set: { status: 'cancelled', updatedAt: new Date().toISOString() } }
    );

    const now = new Date();
    const endTime = new Date(now.getTime() + durationMs);
    const id = `focus-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const session = {
      _id: id,
      id,
      taskId: taskId || null,
      taskTitle: resolvedTaskTitle,
      durationMs,
      durationMinutes: Math.round(durationMs / 60000),
      remainingMs: durationMs,
      startTime: now.toISOString(),
      endTime: endTime.toISOString(),
      status: 'running',
      createdAt: now.toISOString(),
      updatedAt: now.toISOString(),
    };

    await db.collection('focus_sessions').insertOne(session);
    res.status(201).json(session);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.patch('/focus-sessions/:id', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const updates = { ...req.body };
    delete updates._id;
    delete updates.id;

    const existing = await db.collection('focus_sessions').findOne({ id });
    if (!existing) {
      res.status(404).json({ error: 'Focus session not found' });
      return;
    }

    // If session is already completed, prevent modifying its status
    if (existing.status === 'completed' && updates.status && updates.status !== 'completed') {
      res.status(400).json({ error: 'Cannot modify a completed session' });
      return;
    }

    // When marking completed, set completedAt and actualDurationMs
    if (updates.status === 'completed') {
      if (!updates.completedAt) {
        updates.completedAt = new Date().toISOString();
      }
      if (!updates.actualDurationMs) {
        updates.actualDurationMs = existing.durationMs;
      }
    }

    updates.updatedAt = new Date().toISOString();

    await db.collection('focus_sessions').updateOne({ id }, { $set: updates });
    const updated = await db.collection('focus_sessions').findOne({ id });
    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});


apiRouter.get('/tasks', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const tasks = await db.collection('tasks').find({}).sort({ createdAt: -1 }).toArray();
    res.json(tasks);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/tasks', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const taskData = req.body;

    if (!taskData.title || typeof taskData.title !== 'string') {
      res.status(400).json({ error: 'Task title is required' });
      return;
    }

    const id = taskData.id || `task-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    const task = {
      _id: id,
      id,
      title: taskData.title.trim(),
      completed: !!taskData.completed,
      priority: taskData.priority || 'medium',
      planFor: taskData.planFor || 'Today',
      dueDate: taskData.dueDate || undefined,
      projectId: taskData.projectId || undefined,
      projectName: taskData.projectName || undefined,
      notes: taskData.notes || undefined,
      estimatedMinutes: taskData.estimatedMinutes ? Number(taskData.estimatedMinutes) : undefined,
      subtasks: Array.isArray(taskData.subtasks) ? taskData.subtasks : [],
      createdAt: taskData.createdAt || new Date().toISOString(),
      isDemo: taskData.isDemo || false,
    };

    await db.collection('tasks').insertOne(task);

    if (task.projectId) {
      await recalculateMongoProjectProgress(task.projectId);
    }

    res.status(201).json(task);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.put('/tasks/:id', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const updates = req.body;

    delete updates._id; // Prevent immutable _id modification
    delete updates.id;

    const prevTask = await db.collection('tasks').findOne({ id });
    if (!prevTask) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }

    await db.collection('tasks').updateOne({ id }, { $set: updates });
    const updated = await db.collection('tasks').findOne({ id });

    if (prevTask.projectId) {
      await recalculateMongoProjectProgress(prevTask.projectId);
    }
    if (updated?.projectId && updated.projectId !== prevTask.projectId) {
      await recalculateMongoProjectProgress(updated.projectId);
    }

    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.patch('/tasks/:id/toggle', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const task = await db.collection('tasks').findOne({ id });

    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }

    const newCompleted = !task.completed;
    await db.collection('tasks').updateOne(
      { id },
      {
        $set: {
          completed: newCompleted,
          completedAt: newCompleted ? new Date().toISOString() : null,
        },
      }
    );

    if (task.projectId) {
      await recalculateMongoProjectProgress(task.projectId);
    }

    const updated = await db.collection('tasks').findOne({ id });
    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.delete('/tasks/:id', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const task = await db.collection('tasks').findOne({ id });

    if (!task) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }

    await db.collection('tasks').deleteOne({ id });

    if (task.projectId) {
      await recalculateMongoProjectProgress(task.projectId);
    }

    res.json({ success: true, id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// PROJECTS CRUD
// ==========================================

apiRouter.get('/projects', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const projects = await db.collection('projects').find({}).toArray();
    res.json(projects);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/projects', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const projData = req.body;

    if (!projData.title || typeof projData.title !== 'string') {
      res.status(400).json({ error: 'Project title is required' });
      return;
    }

    const id = projData.id || `proj-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    const project = {
      _id: id,
      id,
      title: projData.title.trim(),
      category: projData.category || 'Engineering',
      dueDate: projData.dueDate || 'Ongoing',
      description: projData.description || undefined,
      status: projData.status || 'active',
      progress: projData.progress || 0,
      totalTasks: 0,
      completedTasks: 0,
      milestones: Array.isArray(projData.milestones) ? projData.milestones : [],
      isDemo: projData.isDemo || false,
      createdAt: new Date().toISOString(),
    };

    await db.collection('projects').insertOne(project);
    res.status(201).json(project);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.put('/projects/:id', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const updates = req.body;

    delete updates._id;
    delete updates.id;

    await db.collection('projects').updateOne({ id }, { $set: updates });
    await recalculateMongoProjectProgress(id);
    const updated = await db.collection('projects').findOne({ id });

    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.delete('/projects/:id', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;

    await db.collection('projects').deleteOne({ id });

    // Unlink tasks assigned to this project safely without deleting tasks
    await db.collection('tasks').updateMany(
      { projectId: id },
      { $unset: { projectId: '', projectName: '' } }
    );

    res.json({ success: true, id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/projects/:id/milestones', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const { title, dueDate } = req.body;

    if (!title || typeof title !== 'string') {
      res.status(400).json({ error: 'Milestone title is required' });
      return;
    }

    const milestone = {
      id: `m-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`,
      title: title.trim(),
      dueDate: dueDate || undefined,
      completed: false,
    };

    await db.collection('projects').updateOne(
      { id },
      { $push: { milestones: milestone as any } }
    );

    await recalculateMongoProjectProgress(id);
    const updated = await db.collection('projects').findOne({ id });
    res.status(201).json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.patch('/projects/:id/milestones/:mId/toggle', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id, mId } = req.params;
    const project = await db.collection('projects').findOne({ id });

    if (!project || !Array.isArray(project.milestones)) {
      res.status(404).json({ error: 'Project or milestones not found' });
      return;
    }

    const updatedMilestones = project.milestones.map((m: any) =>
      m.id === mId ? { ...m, completed: !m.completed } : m
    );

    await db.collection('projects').updateOne(
      { id },
      { $set: { milestones: updatedMilestones } }
    );

    await recalculateMongoProjectProgress(id);
    const updated = await db.collection('projects').findOne({ id });
    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.delete('/projects/:id/milestones/:mId', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id, mId } = req.params;

    await db.collection('projects').updateOne(
      { id },
      { $pull: { milestones: { id: mId } as any } }
    );

    await recalculateMongoProjectProgress(id);
    const updated = await db.collection('projects').findOne({ id });
    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// ==========================================
// HABITS & HABIT COMPLETIONS CRUD & ANALYTICS
// ==========================================

const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function getLocalDateString(d = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDateString(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function getWeekdayForDate(dateStr: string): string {
  const d = parseDateString(dateStr);
  return WEEKDAY_NAMES[d.getDay()];
}

function isHabitScheduledForDate(habit: any, dateStr: string): boolean {
  if (habit.status === 'paused' || habit.status === 'archived') {
    return false;
  }
  const freq = habit.frequency || 'daily';
  if (freq === 'daily') {
    return true;
  }
  if (freq === 'weekdays') {
    const selected = Array.isArray(habit.selectedWeekdays) ? habit.selectedWeekdays : [];
    const weekday = getWeekdayForDate(dateStr);
    return selected.includes(weekday);
  }
  if (freq === 'weekly_target') {
    return true;
  }
  return true;
}

function getStartOfWeek(dateStr: string): string {
  const d = parseDateString(dateStr);
  const day = d.getDay();
  const diff = d.getDate() - day + (day === 0 ? -6 : 1);
  const monday = new Date(d.setDate(diff));
  return getLocalDateString(monday);
}

function calculateHabitStreak(
  habit: any,
  completions: any[],
  todayStr: string
): {
  streak: number;
  completionsThisWeek: number;
} {
  const completionDates = new Set(completions.map((c) => c.completionDate));

  const startOfWeek = getStartOfWeek(todayStr);
  const completionsThisWeek = completions.filter(
    (c) => c.completionDate >= startOfWeek && c.completionDate <= todayStr
  ).length;

  if (habit.frequency === 'weekly_target') {
    return {
      streak: completionsThisWeek >= (habit.weeklyTarget || 3) ? 1 : 0,
      completionsThisWeek,
    };
  }

  let streak = 0;
  const isCompletedToday = completionDates.has(todayStr);
  if (isCompletedToday) {
    streak = 1;
  }

  const curr = parseDateString(todayStr);
  curr.setDate(curr.getDate() - 1);

  for (let i = 0; i < 180; i++) {
    const checkDateStr = getLocalDateString(curr);

    const scheduled = isHabitScheduledForDate(habit, checkDateStr);
    if (scheduled) {
      if (completionDates.has(checkDateStr)) {
        streak++;
      } else {
        break;
      }
    }
    curr.setDate(curr.getDate() - 1);
  }

  return { streak, completionsThisWeek };
}

apiRouter.get('/habits/stats', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const todayStr = (req.query.date as string) || getLocalDateString();
    const allHabits = await db.collection('habits').find({}).toArray();
    const activeHabits = allHabits.filter((h) => (h.status || 'active') === 'active');
    const allCompletions = await db.collection('habit_completions').find({}).toArray();

    const todayCompletions = allCompletions.filter((c) => c.completionDate === todayStr);
    const todayCompletedHabitIds = new Set(todayCompletions.map((c) => c.habitId));

    const scheduledTodayHabits = activeHabits.filter((h) => isHabitScheduledForDate(h, todayStr));
    const completedTodayScheduled = scheduledTodayHabits.filter((h) =>
      todayCompletedHabitIds.has(h.id)
    );

    const scheduledTodayCount = scheduledTodayHabits.length;
    const completedTodayCount = completedTodayScheduled.length;
    const todayCompletionRate =
      scheduledTodayCount > 0
        ? Math.round((completedTodayCount / scheduledTodayCount) * 100)
        : completedTodayCount > 0
        ? 100
        : 0;

    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);
    const sevenDaysAgoStr = getLocalDateString(sevenDaysAgo);
    const weeklyCompletions = allCompletions.filter(
      (c) => c.completionDate >= sevenDaysAgoStr && c.completionDate <= todayStr
    ).length;

    let totalScheduledSlots = 0;
    let totalCompletedSlots = 0;
    const past14 = new Date();
    past14.setDate(past14.getDate() - 13);

    for (let d = new Date(past14); d <= new Date(); d.setDate(d.getDate() + 1)) {
      const dayStr = getLocalDateString(d);
      for (const h of activeHabits) {
        if (isHabitScheduledForDate(h, dayStr)) {
          totalScheduledSlots++;
          if (allCompletions.some((c) => c.habitId === h.id && c.completionDate === dayStr)) {
            totalCompletedSlots++;
          }
        }
      }
    }

    const overallConsistency =
      totalScheduledSlots > 0
        ? Math.round((totalCompletedSlots / totalScheduledSlots) * 100)
        : 0;

    res.json({
      activeHabitsCount: activeHabits.length,
      scheduledTodayCount,
      completedTodayCount,
      todayCompletionRate,
      weeklyCompletions,
      overallConsistency,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.get('/habits/completions', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const filter: Record<string, any> = {};
    if (req.query.habitId) {
      filter.habitId = String(req.query.habitId);
    }
    if (req.query.startDate && req.query.endDate) {
      filter.completionDate = {
        $gte: String(req.query.startDate),
        $lte: String(req.query.endDate),
      };
    }
    const completions = await db
      .collection('habit_completions')
      .find(filter)
      .sort({ completionDate: -1 })
      .toArray();
    res.json(completions);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.get('/habits', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const todayStr = (req.query.date as string) || getLocalDateString();
    const allHabits = await db.collection('habits').find({}).sort({ createdAt: 1 }).toArray();
    const allCompletions = await db.collection('habit_completions').find({}).toArray();

    const completionsByHabit = new Map<string, any[]>();
    for (const c of allCompletions) {
      const list = completionsByHabit.get(c.habitId) || [];
      list.push(c);
      completionsByHabit.set(c.habitId, list);
    }

    const enhanced = allHabits.map((habit) => {
      const hCompletions = completionsByHabit.get(habit.id) || [];
      const completedToday = hCompletions.some((c) => c.completionDate === todayStr);
      const isScheduledToday = isHabitScheduledForDate(habit, todayStr);
      const { streak, completionsThisWeek } = calculateHabitStreak(habit, hCompletions, todayStr);

      return {
        ...habit,
        frequency: habit.frequency || 'daily',
        selectedWeekdays: habit.selectedWeekdays || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        weeklyTarget: habit.weeklyTarget || 3,
        status: habit.status || 'active',
        completedToday,
        isScheduledToday,
        streak,
        completionsThisWeek,
        totalCompletionsCount: hCompletions.length,
      };
    });

    res.json(enhanced);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/habits', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { name, description, category, frequency, selectedWeekdays, weeklyTarget, icon } =
      req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      res.status(400).json({ error: 'Habit name is required' });
      return;
    }

    const validFreqs = ['daily', 'weekdays', 'weekly_target'];
    const resolvedFreq = validFreqs.includes(frequency) ? frequency : 'daily';

    const id = `habit-${Date.now()}-${Math.random().toString(36).substr(2, 6)}`;
    const now = new Date().toISOString();

    const habit = {
      _id: id,
      id,
      name: name.trim(),
      description: description ? String(description).trim() : undefined,
      category: category ? String(category).trim() : 'Fitness',
      icon: icon || undefined,
      frequency: resolvedFreq,
      selectedWeekdays:
        resolvedFreq === 'weekdays' &&
        Array.isArray(selectedWeekdays) &&
        selectedWeekdays.length > 0
          ? selectedWeekdays
          : ['Mon', 'Wed', 'Fri'],
      weeklyTarget:
        resolvedFreq === 'weekly_target'
          ? Math.max(1, Math.min(7, Number(weeklyTarget) || 3))
          : 3,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };

    await db.collection('habits').insertOne(habit);
    res.status(201).json(habit);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.put('/habits/:id', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const updates = { ...req.body };
    delete updates._id;
    delete updates.id;

    if (updates.name !== undefined && (!updates.name || !String(updates.name).trim())) {
      res.status(400).json({ error: 'Habit name cannot be empty' });
      return;
    }

    updates.updatedAt = new Date().toISOString();

    const result = await db.collection('habits').updateOne({ id }, { $set: updates });
    if (result.matchedCount === 0) {
      res.status(404).json({ error: 'Habit not found' });
      return;
    }

    const updated = await db.collection('habits').findOne({ id });
    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.patch('/habits/:id/status', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const { status } = req.body;

    if (!['active', 'paused', 'archived'].includes(status)) {
      res.status(400).json({ error: 'Invalid status. Must be active, paused, or archived' });
      return;
    }

    const result = await db
      .collection('habits')
      .updateOne({ id }, { $set: { status, updatedAt: new Date().toISOString() } });

    if (result.matchedCount === 0) {
      res.status(404).json({ error: 'Habit not found' });
      return;
    }

    const updated = await db.collection('habits').findOne({ id });
    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.delete('/habits/:id', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;

    const delResult = await db.collection('habits').deleteOne({ id });
    if (delResult.deletedCount === 0) {
      res.status(404).json({ error: 'Habit not found' });
      return;
    }

    await db.collection('habit_completions').deleteMany({ habitId: id });
    res.json({ success: true, id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/habits/:id/complete', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const habit = await db.collection('habits').findOne({ id });
    if (!habit) {
      res.status(404).json({ error: 'Habit not found' });
      return;
    }

    const completionDate = (req.body?.date as string) || getLocalDateString();
    const now = new Date();
    const completionId = `hc-${id}-${completionDate}`;

    const completionDoc = {
      _id: completionId,
      id: completionId,
      habitId: id,
      completionDate,
      completedAt: now.toISOString(),
      createdAt: now.toISOString(),
    };

    await db.collection('habit_completions').updateOne(
      { habitId: id, completionDate },
      { $setOnInsert: completionDoc },
      { upsert: true }
    );

    if (completionDate === getLocalDateString()) {
      await db.collection('habits').updateOne({ id }, { $set: { completedToday: true } });
    }

    res.json({ success: true, completion: completionDoc });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.delete('/habits/:id/complete', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const completionDate =
      (req.query.date as string) || (req.body?.date as string) || getLocalDateString();

    await db.collection('habit_completions').deleteOne({ habitId: id, completionDate });

    if (completionDate === getLocalDateString()) {
      await db.collection('habits').updateOne({ id }, { $set: { completedToday: false } });
    }

    res.json({ success: true, habitId: id, completionDate });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.patch('/habits/:id/toggle', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const habit = await db.collection('habits').findOne({ id });

    if (!habit) {
      res.status(404).json({ error: 'Habit not found' });
      return;
    }

    const todayStr = getLocalDateString();
    const existing = await db
      .collection('habit_completions')
      .findOne({ habitId: id, completionDate: todayStr });

    if (existing) {
      await db
        .collection('habit_completions')
        .deleteOne({ habitId: id, completionDate: todayStr });
      await db.collection('habits').updateOne({ id }, { $set: { completedToday: false } });
    } else {
      const completionDoc = {
        _id: `hc-${id}-${todayStr}`,
        id: `hc-${id}-${todayStr}`,
        habitId: id,
        completionDate: todayStr,
        completedAt: new Date().toISOString(),
        createdAt: new Date().toISOString(),
      };
      await db.collection('habit_completions').updateOne(
        { habitId: id, completionDate: todayStr },
        { $setOnInsert: completionDoc },
        { upsert: true }
      );
      await db.collection('habits').updateOne({ id }, { $set: { completedToday: true } });
    }

    const updated = await db.collection('habits').findOne({ id });
    res.json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// SETTINGS
// ==========================================

apiRouter.get('/profile', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const setting = await db.collection('settings').findOne({
      $or: [{ _id: 'user_profile' }, { key: 'user_profile' }],
    });
    if (setting) {
      const displayName =
        setting.displayName || setting.name || setting.value?.displayName || setting.value?.name || 'User';
      const role = setting.role || setting.value?.role || 'Personal Workspace';
      const email = setting.email !== undefined ? setting.email : (setting.value?.email || '');
      const initials =
        setting.initials ||
        setting.value?.initials ||
        (displayName
          ? displayName.split(' ').map((w: string) => w[0]).filter(Boolean).slice(0, 2).join('').toUpperCase()
          : 'U');

      res.json({
        name: displayName,
        displayName,
        role,
        email,
        initials,
      });
    } else {
      res.json({
        name: 'User',
        displayName: 'User',
        role: 'Personal Workspace',
        email: '',
        initials: 'U',
      });
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.put('/profile', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const profile = req.body || {};
    const displayName = (profile.displayName || profile.name || 'User').trim();
    const role = (profile.role || 'Personal Workspace').trim();
    const email = (profile.email || '').trim();
    const initials =
      displayName
        .split(' ')
        .map((w: string) => w[0])
        .filter(Boolean)
        .slice(0, 2)
        .join('')
        .toUpperCase() || 'U';

    const cleanProfile = {
      _id: 'user_profile',
      key: 'user_profile',
      displayName,
      name: displayName,
      role,
      email,
      initials,
      updatedAt: new Date().toISOString(),
      value: {
        name: displayName,
        displayName,
        role,
        email,
        initials,
      },
    };

    await db.collection('settings').updateOne(
      { _id: 'user_profile' },
      { $set: cleanProfile },
      { upsert: true }
    );

    res.json({
      name: displayName,
      displayName,
      role,
      email,
      initials,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.get('/focus', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const setting = await db.collection('settings').findOne({ key: 'focus_goal' });
    res.json(setting?.value || null);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.put('/focus', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const focusData = req.body;
    if (!focusData || !focusData.title) {
      await db.collection('settings').deleteOne({ key: 'focus_goal' });
      res.json(null);
      return;
    }

    const focusGoal = {
      id: focusData.id || `focus-${Date.now()}`,
      title: String(focusData.title).trim(),
      subtitle: String(focusData.subtitle || '').trim(),
      targetMinutes: Number(focusData.targetMinutes) || 60,
      completedMinutes: Number(focusData.completedMinutes) || 0,
      isComplete: !!focusData.isComplete,
      updatedAt: new Date().toISOString(),
    };

    await db.collection('settings').updateOne(
      { key: 'focus_goal' },
      {
        $set: {
          _id: 'focus_goal',
          key: 'focus_goal',
          value: focusGoal,
          updatedAt: new Date().toISOString(),
        },
      },
      { upsert: true }
    );

    res.json(focusGoal);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.delete('/focus', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    await db.collection('settings').deleteOne({ key: 'focus_goal' });
    res.json({ success: true });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.get('/settings', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const settings = await db.collection('settings').find({}).toArray();
    res.json(settings);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.get('/settings/:key', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { key } = req.params;
    const setting = await db.collection('settings').findOne({
      $or: [{ _id: key }, { key }],
    });
    res.json(setting || null);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.put('/settings/:key', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { key } = req.params;
    const { value } = req.body;

    const doc: Record<string, unknown> = {
      _id: key,
      key,
      value,
      updatedAt: new Date().toISOString(),
    };

    if (value && typeof value === 'object' && !Array.isArray(value)) {
      Object.assign(doc, value);
    }

    await db.collection('settings').updateOne(
      { _id: key },
      { $set: doc },
      { upsert: true }
    );

    const record = await db.collection('settings').findOne({ _id: key });
    res.json(record);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// DETERMINISTIC STATS
// ==========================================

apiRouter.get('/stats', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const allTasks = await db.collection('tasks').find({}).toArray();
    const allProjects = await db.collection('projects').find({}).toArray();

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

    res.json({
      totalTasks,
      completedTasks,
      pendingTasks,
      overdueTasksCount,
      plannedTodayCount,
      highPriorityCount,
      activeProjectsCount,
      avgProjectCompletion,
      weeklyCompletedCount: completedTasks,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// CHAT SESSIONS & MESSAGES
// ==========================================

apiRouter.get('/chat-sessions', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const sessions = await db.collection('chat_sessions').find({}).sort({ updatedAt: -1 }).toArray();
    res.json(sessions);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/chat-sessions', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { title = 'New Conversation' } = req.body;
    const id = `session-${Date.now()}`;

    const session = {
      _id: id,
      id,
      title,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      messageCount: 0,
    };

    await db.collection('chat_sessions').insertOne(session);
    res.status(201).json(session);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.delete('/chat-sessions/:id', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;

    await db.collection('chat_messages').deleteMany({ sessionId: id });
    await db.collection('chat_sessions').deleteOne({ id });

    res.json({ success: true, id });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.get('/chat-sessions/:id/messages', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { id } = req.params;
    const messages = await db.collection('chat_messages').find({ sessionId: id }).sort({ timestamp: 1 }).toArray();
    res.json(messages);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/chat-messages', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const msgData = req.body;

    if (!msgData.sessionId || !msgData.content || !msgData.role) {
      res.status(400).json({ error: 'sessionId, role, and content are required' });
      return;
    }

    const id = msgData.id || `msg-${Date.now()}-${Math.random().toString(36).substr(2, 4)}`;
    const message = {
      _id: id,
      id,
      sessionId: msgData.sessionId,
      role: msgData.role,
      content: msgData.content,
      reasoning: msgData.reasoning || undefined,
      actions: Array.isArray(msgData.actions) ? msgData.actions : undefined,
      timestamp: msgData.timestamp || new Date().toISOString(),
    };

    await db.collection('chat_messages').insertOne(message);

    const count = await db.collection('chat_messages').countDocuments({ sessionId: msgData.sessionId });
    const session = await db.collection('chat_sessions').findOne({ id: msgData.sessionId });

    let title = session?.title || 'Conversation';
    if (session && session.messageCount === 0 && message.role === 'user' && title === 'New Conversation') {
      title = message.content.slice(0, 36) + (message.content.length > 36 ? '...' : '');
    }

    await db.collection('chat_sessions').updateOne(
      { id: msgData.sessionId },
      {
        $set: {
          updatedAt: new Date().toISOString(),
          messageCount: count,
          title,
        },
      }
    );

    res.status(201).json(message);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// ONE-TIME MIGRATION FROM INDEXEDDB
// ==========================================

apiRouter.get('/migration/status', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const record = await db.collection('migrations').findOne({ name: LEGACY_MIGRATION_NAME });
    res.json({
      migrated: !!record && record.status === 'completed',
      details: record || null,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

/** Read-only comparison planner. This route does not reserve or update migration state. */
apiRouter.post('/migration/preview', async (req: Request, res: Response) => {
  const validation = validateLegacySnapshot(req.body);
  if (!validation.valid) {
    res.status(400).json({ error: validation.error, code: 'INVALID_PREVIEW_SNAPSHOT' });
    return;
  }
  try {
    const preview = await createMigrationPreview(getDb(), validation.snapshot);
    res.json(preview);
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    // Do not include submitted records or database documents in logs/errors.
    console.error('[Migration preview] Read-only comparison failed:', message);
    res.status(500).json({ error: 'Unable to create migration preview.' });
  }
});

apiRouter.post('/migration/indexeddb', async (req: Request, res: Response) => {
  let reservationAcquired = false;
  try {
    const db = getDb();
    const payload = req.body || {};
    const tasks = payload.tasks ?? [];
    const projects = payload.projects ?? [];
    const habits = payload.habits ?? [];
    const settings = payload.settings ?? [];
    const chatSessions = payload.chatSessions ?? [];
    const chatMessages = payload.chatMessages ?? [];

    if ([tasks, projects, habits, settings, chatSessions, chatMessages].some((value) => !Array.isArray(value))) {
      res.status(400).json({ error: 'Migration payload collections must be arrays.', code: 'INVALID_MIGRATION_PAYLOAD' });
      return;
    }
    if (![tasks, projects, habits, settings, chatSessions, chatMessages].some((value) => value.length > 0)) {
      res.status(400).json({ error: 'An empty payload is not a legacy import.', code: 'EMPTY_MIGRATION_PAYLOAD' });
      return;
    }

    const reservation = await reserveFirstTimeLegacyMigration(db);
    if (!reservation.allowed) {
      res.status(409).json({
        error: reservation.message,
        code: 'MIGRATION_BLOCKED',
        status: reservation.status,
        reviewRequired: true,
      });
      return;
    }
    reservationAcquired = true;

    console.log(`[Migration] Starting IndexedDB -> MongoDB migration...`);
    console.log(`Payload received: ${tasks.length} tasks, ${projects.length} projects, ${habits.length} habits, ${chatSessions.length} chat sessions, ${chatMessages.length} messages.`);

    // First-time import only: inserts cannot overwrite existing MongoDB values.
    if (tasks.length > 0) {
      const taskOps = tasks.map((t: any) => ({
        insertOne: { document: { ...t, _id: t.id } },
      }));
      await db.collection('tasks').bulkWrite(taskOps);
    }

    if (projects.length > 0) {
      const projOps = projects.map((p: any) => ({
        insertOne: { document: { ...p, _id: p.id } },
      }));
      await db.collection('projects').bulkWrite(projOps);
    }

    if (habits.length > 0) {
      const habitOps = habits.map((h: any) => ({
        insertOne: { document: { ...h, _id: h.id } },
      }));
      await db.collection('habits').bulkWrite(habitOps);
    }

    if (settings.length > 0) {
      const settingOps = settings.map((s: any) => ({
        insertOne: { document: { ...s, _id: s.key } },
      }));
      await db.collection('settings').bulkWrite(settingOps);
    }

    if (chatSessions.length > 0) {
      const sessionOps = chatSessions.map((cs: any) => ({
        insertOne: { document: { ...cs, _id: cs.id } },
      }));
      await db.collection('chat_sessions').bulkWrite(sessionOps);
    }

    if (chatMessages.length > 0) {
      const msgOps = chatMessages.map((cm: any) => ({
        insertOne: { document: { ...cm, _id: cm.id } },
      }));
      await db.collection('chat_messages').bulkWrite(msgOps);
    }

    // Verification Counts
    const destCounts = {
      tasks: await db.collection('tasks').countDocuments(),
      projects: await db.collection('projects').countDocuments(),
      habits: await db.collection('habits').countDocuments(),
      settings: await db.collection('settings').countDocuments(),
      chatSessions: await db.collection('chat_sessions').countDocuments(),
      chatMessages: await db.collection('chat_messages').countDocuments(),
    };

    // Mark migration completed
    const migrationReport = {
      name: LEGACY_MIGRATION_NAME,
      status: 'completed',
      migratedAt: new Date().toISOString(),
      sourceCounts: {
        tasks: tasks.length,
        projects: projects.length,
        habits: habits.length,
        settings: settings.length,
        chatSessions: chatSessions.length,
        chatMessages: chatMessages.length,
      },
      destinationCounts: destCounts,
    };

    await db.collection<any>('migrations').updateOne(
      { _id: LEGACY_MIGRATION_RESERVATION_ID },
      { $set: migrationReport }
    );

    console.log(`[Migration] Completed successfully:`, migrationReport);
    res.json({ success: true, report: migrationReport });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`[Migration] Failed:`, msg);

    try {
      const db = getDb();
      if (reservationAcquired) {
        await db.collection<any>('migrations').updateOne(
          { _id: LEGACY_MIGRATION_RESERVATION_ID },
          {
            $set: {
              name: LEGACY_MIGRATION_NAME,
              status: 'failed',
              failedAt: new Date().toISOString(),
              error: msg,
            },
          }
        );
      }
    } catch {
      // ignore
    }

    res.status(500).json({ error: `Migration failed: ${msg}` });
  }
});

// ==========================================
// DEMO DATA CLEANUP
// ==========================================

apiRouter.get('/demo/status', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const demoTasks = await db.collection('tasks').countDocuments({ isDemo: true });
    const demoProjects = await db.collection('projects').countDocuments({ isDemo: true });
    res.json({ hasDemo: demoTasks > 0 || demoProjects > 0 });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/demo/clear', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const delTasks = await db.collection('tasks').deleteMany({
      $or: [{ isDemo: true }, { id: { $in: ['task-1', 'task-2', 'task-3', 'task-4'] } }],
    });
    const delProjects = await db.collection('projects').deleteMany({
      $or: [{ isDemo: true }, { id: { $in: ['proj-1', 'proj-2', 'proj-3'] } }],
    });
    const delHabits = await db.collection('habits').deleteMany({
      $or: [{ isDemo: true }, { id: { $in: ['h-1', 'h-2', 'h-3', 'h-4'] } }],
    });

    await db.collection('settings').updateOne(
      { key: 'demo_data_cleared' },
      {
        $set: {
          _id: 'demo_data_cleared',
          key: 'demo_data_cleared',
          value: true,
          updatedAt: new Date().toISOString(),
        },
      },
      { upsert: true }
    );

    res.json({
      success: true,
      tasksRemoved: delTasks.deletedCount,
      projectsRemoved: delProjects.deletedCount,
      habitsRemoved: delHabits.deletedCount,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// BACKUP EXPORT & IMPORT (MONGODB)
// ==========================================

apiRouter.post('/backup/create', async (_req: Request, res: Response) => {
  try {
    const result = await createDurableBackup(getDb());
    res.status(201).json(result);
  } catch (err: unknown) {
    // Error output is deliberately kept independent of collection/document contents.
    console.error('[Durable backup] Creation or verification failed:', err instanceof Error ? err.name : 'UnknownError');
    res.status(500).json({ error: 'The local backup could not be created and verified. Check available disk space and backup folder permissions.' });
  }
});

apiRouter.get('/backup/export', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const [tasks, projects, habits, settings, chatSessions, chatMessages] = await Promise.all([
      db.collection('tasks').find({}).toArray(),
      db.collection('projects').find({}).toArray(),
      db.collection('habits').find({}).toArray(),
      db.collection('settings').find({}).toArray(),
      db.collection('chat_sessions').find({}).toArray(),
      db.collection('chat_messages').find({}).toArray(),
    ]);

    res.json({
      version: 2,
      source: 'MongoDB',
      database: 'my_life_os',
      appName: 'My Life OS',
      exportedAt: new Date().toISOString(),
      tasks,
      projects,
      habits,
      settings,
      chatSessions,
      chatMessages,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/backup/import', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { backup, mode = 'merge' } = req.body;

    if (!backup || typeof backup !== 'object' || !Array.isArray(backup.tasks)) {
      res.status(400).json({ error: 'Invalid backup structure' });
      return;
    }

    if (mode === 'replace') {
      await db.collection('tasks').deleteMany({});
      await db.collection('projects').deleteMany({});
      await db.collection('habits').deleteMany({});
      await db.collection('chat_sessions').deleteMany({});
      await db.collection('chat_messages').deleteMany({});
    }

    if (Array.isArray(backup.tasks) && backup.tasks.length > 0) {
      const ops = backup.tasks.map((t: any) => ({
        updateOne: {
          filter: { _id: t.id },
          update: { $set: { ...t, _id: t.id } },
          upsert: true,
        },
      }));
      await db.collection('tasks').bulkWrite(ops);
    }

    if (Array.isArray(backup.projects) && backup.projects.length > 0) {
      const ops = backup.projects.map((p: any) => ({
        updateOne: {
          filter: { _id: p.id },
          update: { $set: { ...p, _id: p.id } },
          upsert: true,
        },
      }));
      await db.collection('projects').bulkWrite(ops);
    }

    if (Array.isArray(backup.habits) && backup.habits.length > 0) {
      const ops = backup.habits.map((h: any) => ({
        updateOne: {
          filter: { _id: h.id },
          update: { $set: { ...h, _id: h.id } },
          upsert: true,
        },
      }));
      await db.collection('habits').bulkWrite(ops);
    }

    if (Array.isArray(backup.chatSessions) && backup.chatSessions.length > 0) {
      const ops = backup.chatSessions.map((s: any) => ({
        updateOne: {
          filter: { _id: s.id },
          update: { $set: { ...s, _id: s.id } },
          upsert: true,
        },
      }));
      await db.collection('chat_sessions').bulkWrite(ops);
    }

    if (Array.isArray(backup.chatMessages) && backup.chatMessages.length > 0) {
      const ops = backup.chatMessages.map((m: any) => ({
        updateOne: {
          filter: { _id: m.id },
          update: { $set: { ...m, _id: m.id } },
          upsert: true,
        },
      }));
      await db.collection('chat_messages').bulkWrite(ops);
    }

    res.json({
      success: true,
      tasksCount: backup.tasks?.length || 0,
      projectsCount: backup.projects?.length || 0,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// WEEKLY REVIEW & ANALYTICS (MONGODB)
// ==========================================

apiRouter.get('/weekly-reviews/analytics', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const todayStr = getLocalDateString();
    const startDate = (req.query.startDate as string) || getStartOfWeek(todayStr);

    let endDate = req.query.endDate as string;
    if (!endDate) {
      const startD = parseDateString(startDate);
      const endD = new Date(startD);
      endD.setDate(endD.getDate() + 6);
      endDate = getLocalDateString(endD);
    }

    const startD = parseDateString(startDate);
    const endD = parseDateString(endDate);
    const durationDays = Math.max(1, Math.round((endD.getTime() - startD.getTime()) / (24 * 3600 * 1000)) + 1);

    const prevStartD = new Date(startD);
    prevStartD.setDate(prevStartD.getDate() - durationDays);
    const prevEndD = new Date(startD);
    prevEndD.setDate(prevEndD.getDate() - 1);
    const prevStartDate = getLocalDateString(prevStartD);
    const prevEndDate = getLocalDateString(prevEndD);

    const [allTasks, allProjects, completedSessions, allHabits, allCompletions] = await Promise.all([
      db.collection('tasks').find({}).toArray(),
      db.collection('projects').find({}).toArray(),
      db.collection('focus_sessions').find({ status: 'completed' }).toArray(),
      db.collection('habits').find({}).toArray(),
      db.collection('habit_completions').find({}).toArray(),
    ]);

    const calculatePeriodMetrics = (wStart: string, wEnd: string) => {
      const tasksCreated = allTasks.filter(
        (t) => t.createdAt && t.createdAt.split('T')[0] >= wStart && t.createdAt.split('T')[0] <= wEnd
      );
      const tasksCompleted = allTasks.filter(
        (t) => t.completed && t.completedAt && t.completedAt.split('T')[0] >= wStart && t.completedAt.split('T')[0] <= wEnd
      );
      const missingTimestampTasks = allTasks.filter((t) => t.completed && !t.completedAt);
      const tasksPending = allTasks.filter(
        (t) => !t.completed && (!t.createdAt || t.createdAt.split('T')[0] <= wEnd)
      );
      const tasksOverdue = allTasks.filter((t) => {
        if (t.completed || !t.dueDate) return false;
        const dueStr = t.dueDate.split('T')[0];
        return dueStr < wEnd;
      });

      const totalActiveTasks = tasksCompleted.length + tasksPending.length;
      const taskCompletionRate = totalActiveTasks > 0
        ? Math.round((tasksCompleted.length / totalActiveTasks) * 100)
        : (tasksCompleted.length > 0 ? 100 : 0);

      const periodSessions = completedSessions.filter((s) => {
        const dateStr = (s.completedAt || s.startTime || s.createdAt || '').split('T')[0];
        return dateStr >= wStart && dateStr <= wEnd;
      });

      const totalFocusMinutes = Math.round(
        periodSessions.reduce((acc, s) => acc + (s.actualDurationMs || s.durationMs || 0), 0) / 60000
      );
      const avgSessionMinutes = periodSessions.length > 0
        ? Math.round(totalFocusMinutes / periodSessions.length)
        : 0;

      const activeHabits = allHabits.filter((h) => (h.status || 'active') === 'active');
      const periodCompletions = allCompletions.filter(
        (c) => c.completionDate >= wStart && c.completionDate <= wEnd
      );

      let scheduledOpportunities = 0;
      const curDate = parseDateString(wStart);
      const targetEndDate = parseDateString(wEnd);

      while (curDate <= targetEndDate) {
        const dStr = getLocalDateString(curDate);
        for (const h of activeHabits) {
          if (isHabitScheduledForDate(h, dStr)) {
            scheduledOpportunities++;
          }
        }
        curDate.setDate(curDate.getDate() + 1);
      }

      const habitCompletionRate = scheduledOpportunities > 0
        ? Math.round((periodCompletions.length / scheduledOpportunities) * 100)
        : (periodCompletions.length > 0 ? 100 : 0);

      return {
        tasksCreatedCount: tasksCreated.length,
        tasksCompletedCount: tasksCompleted.length,
        tasksPendingCount: tasksPending.length,
        tasksOverdueCount: tasksOverdue.length,
        taskCompletionRate,
        missingTimestampCount: missingTimestampTasks.length,
        focusSessionsCount: periodSessions.length,
        totalFocusMinutes,
        avgSessionMinutes,
        focusSessions: periodSessions,
        habitCompletionsCount: periodCompletions.length,
        scheduledOpportunities,
        habitCompletionRate,
      };
    };

    const currentMetrics = calculatePeriodMetrics(startDate, endDate);
    const prevMetrics = calculatePeriodMetrics(prevStartDate, prevEndDate);

    const activeProjects = allProjects.filter((p) => p.status === 'active');
    const updatedProjects = activeProjects.filter((p) => {
      const upStr = (p.updatedAt || p.createdAt || '').split('T')[0];
      return upStr >= startDate && upStr <= endDate;
    });

    let completedMilestonesCount = 0;
    for (const p of activeProjects) {
      if (Array.isArray(p.milestones)) {
        completedMilestonesCount += p.milestones.filter((m: any) => m.completed).length;
      }
    }

    const avgProjectProgress = activeProjects.length > 0
      ? Math.round(activeProjects.reduce((acc, p) => acc + (p.progress || 0), 0) / activeProjects.length)
      : 0;

    const activeHabits = allHabits.filter((h) => (h.status || 'active') === 'active');
    const periodCompletions = allCompletions.filter(
      (c) => c.completionDate >= startDate && c.completionDate <= endDate
    );

    const habitBreakdown = activeHabits.map((h) => {
      let habitTarget = 0;
      const cD = parseDateString(startDate);
      const tD = parseDateString(endDate);
      while (cD <= tD) {
        const dStr = getLocalDateString(cD);
        if (isHabitScheduledForDate(h, dStr)) {
          habitTarget++;
        }
        cD.setDate(cD.getDate() + 1);
      }

      const habitComps = periodCompletions.filter((c) => c.habitId === h.id).length;
      const rate = habitTarget > 0 ? Math.round((habitComps / habitTarget) * 100) : (habitComps > 0 ? 100 : 0);

      return {
        id: h.id,
        name: h.name,
        category: h.category || 'Other',
        frequency: h.frequency || 'daily',
        targetCount: habitTarget,
        completedCount: habitComps,
        rate,
      };
    });

    const dailyBreakdown: any[] = [];
    const dailyLoop = parseDateString(startDate);
    const dailyEnd = parseDateString(endDate);

    while (dailyLoop <= dailyEnd) {
      const dStr = getLocalDateString(dailyLoop);
      const dayName = getWeekdayForDate(dStr);

      const dayTasks = allTasks.filter(
        (t) => t.completed && t.completedAt && t.completedAt.split('T')[0] === dStr
      ).length;

      const dayFocus = Math.round(
        completedSessions
          .filter((s) => (s.completedAt || s.startTime || s.createdAt || '').split('T')[0] === dStr)
          .reduce((acc, s) => acc + (s.actualDurationMs || s.durationMs || 0), 0) / 60000
      );

      const dayHabits = allCompletions.filter((c) => c.completionDate === dStr).length;

      dailyBreakdown.push({
        date: dStr,
        dayName,
        tasksCompleted: dayTasks,
        focusMinutes: dayFocus,
        habitsCompleted: dayHabits,
      });

      dailyLoop.setDate(dailyLoop.getDate() + 1);
    }

    const hasPreviousData =
      prevMetrics.tasksCompletedCount > 0 ||
      prevMetrics.focusSessionsCount > 0 ||
      prevMetrics.habitCompletionsCount > 0;

    const comparison = {
      hasPreviousData,
      tasksCompletedDiff: currentMetrics.tasksCompletedCount - prevMetrics.tasksCompletedCount,
      focusMinutesDiff: currentMetrics.totalFocusMinutes - prevMetrics.totalFocusMinutes,
      focusSessionsDiff: currentMetrics.focusSessionsCount - prevMetrics.focusSessionsCount,
      habitRateDiff: currentMetrics.habitCompletionRate - prevMetrics.habitCompletionRate,
    };

    res.json({
      startDate,
      endDate,
      tasks: {
        createdCount: currentMetrics.tasksCreatedCount,
        completedCount: currentMetrics.tasksCompletedCount,
        pendingCount: currentMetrics.tasksPendingCount,
        overdueCount: currentMetrics.tasksOverdueCount,
        completionRate: currentMetrics.taskCompletionRate,
        missingTimestampCount: currentMetrics.missingTimestampCount,
      },
      projects: {
        activeCount: activeProjects.length,
        updatedCount: updatedProjects.length,
        completedMilestonesCount,
        avgProgress: avgProjectProgress,
        projects: activeProjects.map((p) => ({
          id: p.id,
          title: p.title,
          progress: p.progress || 0,
          totalTasks: p.totalTasks || 0,
          completedTasks: p.completedTasks || 0,
          updatedInPeriod: updatedProjects.some((up) => up.id === p.id),
        })),
      },
      focus: {
        completedSessionsCount: currentMetrics.focusSessionsCount,
        totalFocusMinutes: currentMetrics.totalFocusMinutes,
        avgSessionMinutes: currentMetrics.avgSessionMinutes,
        dailyBreakdown: dailyBreakdown.map((d) => d.focusMinutes),
        recentSessions: currentMetrics.focusSessions.slice(0, 10).map((s: any) => ({
          id: s.id,
          taskTitle: s.taskTitle || null,
          durationMinutes: Math.round((s.actualDurationMs || s.durationMs || 0) / 60000),
          completedAt: s.completedAt || s.createdAt,
        })),
      },
      habits: {
        activeHabitsCount: activeHabits.length,
        totalCompletions: currentMetrics.habitCompletionsCount,
        scheduledOpportunities: currentMetrics.scheduledOpportunities,
        completionRate: currentMetrics.habitCompletionRate,
        habits: habitBreakdown,
      },
      dailyBreakdown,
      comparison,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.get('/weekly-reviews', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { weekStart } = req.query;
    if (!weekStart || typeof weekStart !== 'string') {
      res.status(400).json({ error: 'weekStart query parameter is required' });
      return;
    }

    const review = await db.collection('weekly_reviews').findOne({ weekStart });
    res.json(review || null);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

apiRouter.post('/weekly-reviews', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const {
      weekStart,
      weekEnd,
      wentWell,
      challenges,
      nextWeekMainPriority,
      nextWeekSecondaryPriorities,
      nextWeekImprovement,
    } = req.body;

    if (!weekStart || !weekEnd) {
      res.status(400).json({ error: 'weekStart and weekEnd are required' });
      return;
    }

    const id = `review-${weekStart}`;
    const now = new Date().toISOString();

    const reviewDoc = {
      _id: id,
      id,
      weekStart,
      weekEnd,
      wentWell: wentWell !== undefined ? String(wentWell) : '',
      challenges: challenges !== undefined ? String(challenges) : '',
      nextWeekMainPriority: nextWeekMainPriority !== undefined ? String(nextWeekMainPriority) : '',
      nextWeekSecondaryPriorities: Array.isArray(nextWeekSecondaryPriorities)
        ? nextWeekSecondaryPriorities
        : [],
      nextWeekImprovement: nextWeekImprovement !== undefined ? String(nextWeekImprovement) : '',
      updatedAt: now,
    };

    await db.collection('weekly_reviews').updateOne(
      { weekStart },
      {
        $set: reviewDoc,
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );

    const saved = await db.collection('weekly_reviews').findOne({ weekStart });
    res.status(200).json(saved);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// PHASE 6.2 — PERSONAL WORKING PROFILE CRUD
// ==========================================

const DEFAULT_PROFILE_ID = 'default-profile';

function createInitialProfileDoc(): any {
  const now = new Date().toISOString();
  return {
    _id: DEFAULT_PROFILE_ID,
    id: DEFAULT_PROFILE_ID,
    workingPreferences: {},
    productivityDifficulties: {
      selectedDifficulties: [],
      description: '',
    },
    planningPreferences: {},
    assistancePreferences: {},
    observations: [],
    memories: [],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * GET /personal-profile
 * Retrieve current user's working profile from MongoDB.
 */
apiRouter.get('/personal-profile', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    let profile = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    if (!profile) {
      // Don't auto-create with fabricated data, but ensure an empty schema container if user has never visited
      profile = null;
    }
    res.json(profile);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

/**
 * POST /personal-profile/init
 * Explicitly create initial working profile
 */
apiRouter.post('/personal-profile/init', async (_req: Request, res: Response) => {
  try {
    const db = getDb();
    const existing = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    if (existing) {
      res.status(200).json(existing);
      return;
    }
    const newDoc = createInitialProfileDoc();
    await db.collection('personal_profiles').insertOne(newDoc);
    res.status(201).json(newDoc);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

/**
 * PATCH /personal-profile/section/:sectionName
 * Update an individual section without overwriting other sections
 */
apiRouter.patch('/personal-profile/section/:sectionName', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { sectionName } = req.params;
    const allowedSections = [
      'workingPreferences',
      'productivityDifficulties',
      'planningPreferences',
      'assistancePreferences',
    ];

    if (!allowedSections.includes(sectionName)) {
      res.status(400).json({
        error: `Invalid section name. Must be one of: ${allowedSections.join(', ')}`,
      });
      return;
    }

    const payload = req.body;
    if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
      res.status(400).json({ error: 'Section payload must be a non-null object' });
      return;
    }

    // Specific validation for productivityDifficulties
    if (sectionName === 'productivityDifficulties') {
      if (payload.selectedDifficulties !== undefined && !Array.isArray(payload.selectedDifficulties)) {
        res.status(400).json({ error: 'selectedDifficulties must be an array of strings' });
        return;
      }
      if (Array.isArray(payload.selectedDifficulties)) {
        const allStrings = payload.selectedDifficulties.every((item: unknown) => typeof item === 'string');
        if (!allStrings) {
          res.status(400).json({ error: 'All items in selectedDifficulties must be strings' });
          return;
        }
      }
    }

    // Specific validation for numbers
    if (sectionName === 'workingPreferences' && payload.focusDurationMinutes !== undefined) {
      if (typeof payload.focusDurationMinutes !== 'number' || payload.focusDurationMinutes <= 0) {
        res.status(400).json({ error: 'focusDurationMinutes must be a positive number' });
        return;
      }
    }
    if (sectionName === 'planningPreferences') {
      if (payload.suggestedPrioritiesCount !== undefined && (typeof payload.suggestedPrioritiesCount !== 'number' || payload.suggestedPrioritiesCount <= 0)) {
        res.status(400).json({ error: 'suggestedPrioritiesCount must be a positive number' });
        return;
      }
      if (payload.preferredTaskDurationMinutes !== undefined && (typeof payload.preferredTaskDurationMinutes !== 'number' || payload.preferredTaskDurationMinutes <= 0)) {
        res.status(400).json({ error: 'preferredTaskDurationMinutes must be a positive number' });
        return;
      }
    }

    const now = new Date().toISOString();
    const updateObj: Record<string, unknown> = {
      [sectionName]: payload,
      updatedAt: now,
    };

    // Build $setOnInsert defaults excluding the section being updated to avoid path conflict
    const insertDefaults: Record<string, unknown> = {
      _id: DEFAULT_PROFILE_ID,
      id: DEFAULT_PROFILE_ID,
      createdAt: now,
    };
    if (sectionName !== 'workingPreferences') {
      insertDefaults.workingPreferences = {};
    }
    if (sectionName !== 'productivityDifficulties') {
      insertDefaults.productivityDifficulties = { selectedDifficulties: [], description: '' };
    }
    if (sectionName !== 'planningPreferences') {
      insertDefaults.planningPreferences = {};
    }
    if (sectionName !== 'assistancePreferences') {
      insertDefaults.assistancePreferences = {};
    }
    insertDefaults.observations = [];
    insertDefaults.memories = [];

    await db.collection('personal_profiles').updateOne(
      { id: DEFAULT_PROFILE_ID },
      {
        $set: updateObj,
        $setOnInsert: insertDefaults,
      },
      { upsert: true }
    );

    const updated = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    res.status(200).json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

/**
 * POST /personal-profile/observations
 * Add a new observation (defaults to 'suggested')
 */
apiRouter.post('/personal-profile/observations', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { observationText, evidenceOrSource, confidenceLevel } = req.body;

    if (!observationText || typeof observationText !== 'string' || !observationText.trim()) {
      res.status(400).json({ error: 'observationText is required and must be non-empty' });
      return;
    }

    const validConfidence = ['low', 'medium', 'high'];
    const confidence = validConfidence.includes(confidenceLevel) ? confidenceLevel : 'medium';

    const newObservation = {
      id: `obs-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      observationText: observationText.trim(),
      evidenceOrSource: (evidenceOrSource && typeof evidenceOrSource === 'string') ? evidenceOrSource.trim() : 'User self-report',
      dateRecorded: new Date().toISOString().split('T')[0],
      confidenceLevel: confidence,
      status: 'suggested', // Never auto-confirmed
    };

    const now = new Date().toISOString();
    await db.collection('personal_profiles').updateOne(
      { id: DEFAULT_PROFILE_ID },
      {
        $push: { observations: newObservation as any },
        $set: { updatedAt: now },
        $setOnInsert: {
          _id: DEFAULT_PROFILE_ID,
          id: DEFAULT_PROFILE_ID,
          workingPreferences: {},
          productivityDifficulties: { selectedDifficulties: [], description: '' },
          planningPreferences: {},
          assistancePreferences: {},
          createdAt: now,
        },
      },
      { upsert: true }
    );

    const updated = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    res.status(201).json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

/**
 * PATCH /personal-profile/observations/:obsId
 * Confirm, reject, or edit an observation
 */
apiRouter.patch('/personal-profile/observations/:obsId', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { obsId } = req.params;
    const { status, observationText, confidenceLevel } = req.body;

    const profile = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    if (!profile) {
      res.status(404).json({ error: 'Working profile not found' });
      return;
    }

    const obsList = Array.isArray(profile.observations) ? profile.observations : [];
    const obsIndex = obsList.findIndex((o: any) => o.id === obsId);
    if (obsIndex === -1) {
      res.status(404).json({ error: 'Observation not found' });
      return;
    }

    if (status !== undefined) {
      const validStatuses = ['suggested', 'confirmed', 'rejected'];
      if (!validStatuses.includes(status)) {
        res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
        return;
      }
      obsList[obsIndex].status = status;
    }

    if (observationText !== undefined) {
      if (typeof observationText !== 'string' || !observationText.trim()) {
        res.status(400).json({ error: 'observationText must be a non-empty string' });
        return;
      }
      obsList[obsIndex].observationText = observationText.trim();
    }

    if (confidenceLevel !== undefined) {
      const validConfidence = ['low', 'medium', 'high'];
      if (!validConfidence.includes(confidenceLevel)) {
        res.status(400).json({ error: `Invalid confidenceLevel. Must be one of: ${validConfidence.join(', ')}` });
        return;
      }
      obsList[obsIndex].confidenceLevel = confidenceLevel;
    }

    const now = new Date().toISOString();
    await db.collection('personal_profiles').updateOne(
      { id: DEFAULT_PROFILE_ID },
      {
        $set: {
          observations: obsList,
          updatedAt: now,
        },
      }
    );

    const updated = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    res.status(200).json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

/**
 * DELETE /personal-profile/observations/:obsId
 * Delete an observation
 */
apiRouter.delete('/personal-profile/observations/:obsId', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { obsId } = req.params;

    const now = new Date().toISOString();
    const result = await db.collection('personal_profiles').updateOne(
      { id: DEFAULT_PROFILE_ID },
      {
        $pull: { observations: { id: obsId } as any },
        $set: { updatedAt: now },
      }
    );

    if (result.matchedCount === 0) {
      res.status(404).json({ error: 'Working profile not found' });
      return;
    }

    const updated = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    res.status(200).json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

/**
 * POST /personal-profile/reset
 * Reset profile preferences after explicit user confirmation
 */
apiRouter.post('/personal-profile/reset', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { confirm } = req.body;
    if (confirm !== true) {
      res.status(400).json({ error: 'Explicit confirmation { confirm: true } is required to reset profile preferences.' });
      return;
    }

    const now = new Date().toISOString();
    const resetDoc = {
      workingPreferences: {},
      productivityDifficulties: { selectedDifficulties: [], description: '' },
      planningPreferences: {},
      assistancePreferences: {},
      observations: [],
      memories: [],
      updatedAt: now,
    };

    await db.collection('personal_profiles').updateOne(
      { id: DEFAULT_PROFILE_ID },
      { $set: resetDoc },
      { upsert: true }
    );

    const updated = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    res.status(200).json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

// ==========================================
// CONVERSATIONAL MEMORIES CRUD & DEDUPLICATION (PHASE 6.2.2)
// ==========================================

/**
 * Check for duplicate or conflicting memory against profile
 */
function checkMemoryConflictOrDuplicate(
  memoryText: string,
  category: string,
  profile: any
): { isDuplicate: boolean; hasConflict: boolean; conflictDetails?: string } {
  const normText = memoryText.trim().toLowerCase().replace(/[.,!?;:'"]/g, '');
  
  // 1. Check duplicate against existing memories
  const existingMemories: any[] = Array.isArray(profile.memories) ? profile.memories : [];
  for (const m of existingMemories) {
    const existingNorm = (m.memoryText || '').trim().toLowerCase().replace(/[.,!?;:'"]/g, '');
    if (normText === existingNorm) {
      return { isDuplicate: true, hasConflict: false };
    }
  }

  // 2. Check duplicate against existing observations
  const existingObservations: any[] = Array.isArray(profile.observations) ? profile.observations : [];
  for (const o of existingObservations) {
    const obsNorm = (o.observationText || '').trim().toLowerCase().replace(/[.,!?;:'"]/g, '');
    if (normText === obsNorm) {
      return { isDuplicate: true, hasConflict: false };
    }
  }

  // 3. Check if information is already represented in confirmed profile fields (Phase 6.2.3 Section 2 & 7)
  const wp = profile.workingPreferences || {};
  const pd = profile.productivityDifficulties || { selectedDifficulties: [] };
  const pp = profile.planningPreferences || {};

  // Check priorities count
  const prioritiesMatch = memoryText.match(/(\d+)\s*(?:important\s*)?tasks/i);
  if (prioritiesMatch) {
    const count = parseInt(prioritiesMatch[1], 10);
    // If user confirmed top-3 or suggestedPrioritiesCount === 3 and user mentions 3, it's already confirmed
    if (
      (pp.suggestedPrioritiesCount === count) ||
      (count === 3 && wp.planningStyle === 'top-3-priorities')
    ) {
      return { isDuplicate: true, hasConflict: false };
    }
    // If it mentions a DIFFERENT number of priorities, it's a conflict requiring approval
    if (
      (pp.suggestedPrioritiesCount && pp.suggestedPrioritiesCount !== count) ||
      (wp.planningStyle === 'top-3-priorities' && count !== 3)
    ) {
      const oldCount = pp.suggestedPrioritiesCount || (wp.planningStyle === 'top-3-priorities' ? 3 : undefined);
      return {
        isDuplicate: false,
        hasConflict: true,
        conflictDetails: `Contradicts current confirmed daily priority limit of ${oldCount} tasks (proposed: ${count} tasks).`,
      };
    }
  }

  // Check flexible vs structured planning
  if (pp.flexibleVsStructured) {
    if (normText.includes('flexib') && pp.flexibleVsStructured === 'flexible') {
      return { isDuplicate: true, hasConflict: false };
    }
    if (normText.includes('structur') && pp.flexibleVsStructured === 'structured') {
      return { isDuplicate: true, hasConflict: false };
    }
  }

  // 4. Focus duration conflicts / duplicate
  const durationMatch = memoryText.match(/(\d+)\s*(?:-| )(?:minute|min)/i);
  if (durationMatch && wp.focusDurationMinutes) {
    const mins = parseInt(durationMatch[1], 10);
    if (!isNaN(mins)) {
      if (mins === wp.focusDurationMinutes) {
        return { isDuplicate: true, hasConflict: false };
      }
      return {
        isDuplicate: false,
        hasConflict: true,
        conflictDetails: `Contradicts current confirmed focus duration preference of ${wp.focusDurationMinutes} minutes.`
      };
    }
  }

  // Check if user says they don't struggle with something that is in confirmed difficulties
  if (category === 'correction' || category === 'difficulty' || category === 'preference') {
    for (const diff of pd.selectedDifficulties || []) {
      const cleanDiff = diff.replace(/-/g, ' ');
      if (
        (normText.includes(`dont struggle with ${cleanDiff}`) ||
         normText.includes(`do not struggle with ${cleanDiff}`) ||
         normText.includes(`no difficulty with ${cleanDiff}`) ||
         normText.includes(`not struggle with ${cleanDiff}`))
      ) {
        return {
          isDuplicate: false,
          hasConflict: true,
          conflictDetails: `Contradicts confirmed difficulty '${diff}'. Clarification requested before modifying confirmed profile.`
        };
      }
    }
  }

  return { isDuplicate: false, hasConflict: false };
}

/**
 * POST /personal-profile/memories
 * Add candidate memory extracted from conversation
 */
apiRouter.post('/personal-profile/memories', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { memoryText, category, sourceContext, confidenceLevel } = req.body;

    if (!memoryText || typeof memoryText !== 'string' || !memoryText.trim()) {
      res.status(400).json({ error: 'memoryText is required and must be non-empty' });
      return;
    }

    const validCategories = [
      'preference',
      'difficulty',
      'working_pattern',
      'situational',
      'hypothesis',
      'correction',
    ];
    const cat = validCategories.includes(category) ? category : 'hypothesis';
    const validConfidence = ['low', 'medium', 'high'];
    const conf = validConfidence.includes(confidenceLevel) ? confidenceLevel : 'medium';

    let profile = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    if (!profile) {
      profile = createInitialProfileDoc();
      await db.collection('personal_profiles').insertOne(profile);
    }

    const { isDuplicate, hasConflict, conflictDetails } = checkMemoryConflictOrDuplicate(memoryText, cat, profile);
    if (isDuplicate) {
      // Prevent duplicate saving
      res.status(200).json({
        duplicate: true,
        message: 'Identical memory or observation already exists in profile.',
        profile,
      });
      return;
    }

    const now = new Date().toISOString();
    const newMemory = {
      id: `mem-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`,
      memoryText: memoryText.trim(),
      category: cat,
      sourceContext: (sourceContext && typeof sourceContext === 'string') ? sourceContext.trim() : 'Conversation snippet',
      dateRecorded: now.split('T')[0],
      lastUpdated: now,
      status: 'suggested', // Never auto-confirmed
      confidenceLevel: conf,
      hasConflict,
      conflictDetails: conflictDetails || undefined,
    };

    await db.collection('personal_profiles').updateOne(
      { id: DEFAULT_PROFILE_ID },
      {
        $push: { memories: newMemory as any },
        $set: { updatedAt: now },
      }
    );

    const updated = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    res.status(201).json({
      memory: newMemory,
      hasConflict,
      conflictDetails,
      profile: updated,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

/**
 * PATCH /personal-profile/memories/:memId
 * Confirm, reject, or edit a conversational memory
 */
apiRouter.patch('/personal-profile/memories/:memId', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { memId } = req.params;
    const { status, memoryText, category, confidenceLevel } = req.body;

    const profile = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    if (!profile) {
      res.status(404).json({ error: 'Working profile not found' });
      return;
    }

    const memList = Array.isArray(profile.memories) ? profile.memories : [];
    const memIndex = memList.findIndex((m: any) => m.id === memId);
    if (memIndex === -1) {
      res.status(404).json({ error: 'Conversational memory not found' });
      return;
    }

    const now = new Date().toISOString();

    if (status !== undefined) {
      const validStatuses = ['suggested', 'confirmed', 'rejected'];
      if (!validStatuses.includes(status)) {
        res.status(400).json({ error: `Invalid status. Must be one of: ${validStatuses.join(', ')}` });
        return;
      }
      memList[memIndex].status = status;
    }

    if (memoryText !== undefined) {
      if (typeof memoryText !== 'string' || !memoryText.trim()) {
        res.status(400).json({ error: 'memoryText must be a non-empty string' });
        return;
      }
      memList[memIndex].memoryText = memoryText.trim();
    }

    if (category !== undefined) {
      const validCategories = [
        'preference',
        'difficulty',
        'working_pattern',
        'situational',
        'hypothesis',
        'correction',
      ];
      if (!validCategories.includes(category)) {
        res.status(400).json({ error: `Invalid category. Must be one of: ${validCategories.join(', ')}` });
        return;
      }
      memList[memIndex].category = category;
    }

    if (confidenceLevel !== undefined) {
      const validConfidence = ['low', 'medium', 'high'];
      if (!validConfidence.includes(confidenceLevel)) {
        res.status(400).json({ error: `Invalid confidenceLevel. Must be one of: ${validConfidence.join(', ')}` });
        return;
      }
      memList[memIndex].confidenceLevel = confidenceLevel;
    }

    memList[memIndex].lastUpdated = now;

    await db.collection('personal_profiles').updateOne(
      { id: DEFAULT_PROFILE_ID },
      {
        $set: {
          memories: memList,
          updatedAt: now,
        },
      }
    );

    const updated = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    res.status(200).json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});

/**
 * DELETE /personal-profile/memories/:memId
 * Delete a conversational memory
 */
apiRouter.delete('/personal-profile/memories/:memId', async (req: Request, res: Response) => {
  try {
    const db = getDb();
    const { memId } = req.params;

    const now = new Date().toISOString();
    const result = await db.collection('personal_profiles').updateOne(
      { id: DEFAULT_PROFILE_ID },
      {
        $pull: { memories: { id: memId } as any },
        $set: { updatedAt: now },
      }
    );

    if (result.matchedCount === 0) {
      res.status(404).json({ error: 'Working profile not found' });
      return;
    }

    const updated = await db.collection('personal_profiles').findOne({ id: DEFAULT_PROFILE_ID });
    res.status(200).json(updated);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    res.status(500).json({ error: msg });
  }
});
