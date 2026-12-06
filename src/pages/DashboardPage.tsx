import React from 'react';
import { GreetingSection } from '../components/dashboard/GreetingSection';
import { FocusSection } from '../components/dashboard/FocusSection';
import { QuickAddTask } from '../components/dashboard/QuickAddTask';
import { UpcomingDeadlines } from '../components/dashboard/UpcomingDeadlines';
import { ActiveProjects } from '../components/dashboard/ActiveProjects';
import { WeeklyProgress } from '../components/dashboard/WeeklyProgress';
import { ReminderBadge } from '../components/dashboard/ReminderBadge';
import { Brain, Sparkles, ArrowRight } from 'lucide-react';
import type { Task, Project, FocusGoal, DayProgress, UserProfile, Priority, PageId } from '../types';

interface DashboardPageProps {
  user: UserProfile;
  tasks: Task[];
  projects: Project[];
  focusGoal: FocusGoal | null;
  weeklyProgress: DayProgress[];
  onAddTask: (title: string, priority: Priority) => void;
  onToggleTask: (id: string) => void;
  onToggleFocus: () => void;
  onSaveFocusGoal?: (goal: { title: string; subtitle?: string; targetMinutes: number }) => void;
  onClearFocusGoal?: () => void;
  onNavigate: (page: PageId) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({
  user,
  tasks,
  projects,
  focusGoal,
  weeklyProgress,
  onAddTask,
  onToggleTask,
  onToggleFocus,
  onSaveFocusGoal,
  onClearFocusGoal,
  onNavigate,
}) => {
  const completedTasksCount = tasks.filter((t) => t.completed).length;

  return (
    <div className="space-y-6">
      {/* 1. Greeting and current date */}
      <GreetingSection
        user={user}
        completedTasksCount={completedTasksCount}
        totalTasksCount={tasks.length}
      />

      {/* 2. Today's Focus */}
      <FocusSection
        goal={focusGoal}
        onToggleComplete={onToggleFocus}
        onSaveGoal={onSaveFocusGoal}
        onClearGoal={onClearFocusGoal}
      />

      {/* AI Intelligence Spotlight Banner */}
      <div className="bg-white border border-blue-200/80 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
            <Brain className="w-4 h-4" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-900">LifeOS Intelligence</span>
              <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.2 rounded-full border border-blue-200">
                Qwen3 8B
              </span>
            </div>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Analyze daily priorities, break down tasks, or review progress using your actual local records.
            </p>
          </div>
        </div>
        <button
          onClick={() => onNavigate('intelligence')}
          className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium px-3.5 py-1.5 rounded-lg transition-colors shadow-xs shrink-0 self-start sm:self-auto"
        >
          <Sparkles className="w-3.5 h-3.5" />
          <span>Ask Assistant</span>
          <ArrowRight className="w-3 h-3 ml-0.5" />
        </button>
      </div>

      {/* 3. Core Action Grid: Quick Add Task + Upcoming Deadlines */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <QuickAddTask
            tasks={tasks}
            onAddTask={onAddTask}
            onToggleTask={onToggleTask}
          />
        </div>
        <div className="lg:col-span-1">
          <UpcomingDeadlines tasks={tasks} projects={projects} />
        </div>
      </div>

      {/* 4. Active Projects */}
      <ActiveProjects
        projects={projects}
        onSelectProject={() => onNavigate('projects')}
      />

      {/* 5. Weekly Progress */}
      <WeeklyProgress progressData={weeklyProgress} />

      {/* 6. Philosophy Reminder: "Never restart. Resume." */}
      <ReminderBadge />
    </div>
  );
};
