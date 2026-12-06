import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Plus,
  Flame,
  CheckCircle2,
  Clock,
  Sparkles,
  Activity,
  PauseCircle,
  PlayCircle,
  Archive,
  Trash2,
  Edit2,
  History,
  Filter,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { HabitModal } from '../components/habits/HabitModal';
import { HabitHistoryModal } from '../components/habits/HabitHistoryModal';
import type { Habit, HabitCompletion, HabitStats } from '../types';
import {
  apiGetHabits,
  apiCreateHabit,
  apiUpdateHabit,
  apiUpdateHabitStatus,
  apiDeleteHabit,
  apiCompleteHabit,
  apiUndoHabitCompletion,
  apiGetHabitStats,
  apiGetHabitCompletions,
} from '../services/api';

type ViewTab = 'today' | 'all' | 'paused' | 'archived';

const CATEGORY_STYLES: Record<string, { bg: string; text: string; border: string }> = {
  Fitness: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200' },
  Learning: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200' },
  Health: { bg: 'bg-cyan-50', text: 'text-cyan-700', border: 'border-cyan-200' },
  'Personal Development': { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200' },
  Productivity: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200' },
  Sleep: { bg: 'bg-indigo-50', text: 'text-indigo-700', border: 'border-indigo-200' },
  Other: { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200' },
};

function getLocalDateString(d = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export const HabitsPage: React.FC = () => {
  const [habits, setHabits] = useState<Habit[]>([]);
  const [stats, setStats] = useState<HabitStats>({
    activeHabitsCount: 0,
    scheduledTodayCount: 0,
    completedTodayCount: 0,
    todayCompletionRate: 0,
    weeklyCompletions: 0,
    overallConsistency: 0,
  });
  const [completions, setCompletions] = useState<HabitCompletion[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Tab & Category Filtering
  const [activeTab, setActiveTab] = useState<ViewTab>('today');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  // Modals state
  const [isHabitModalOpen, setIsHabitModalOpen] = useState<boolean>(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [inspectingHabit, setInspectingHabit] = useState<Habit | null>(null);
  const [deletingHabitId, setDeletingHabitId] = useState<string | null>(null);

  const todayStr = useMemo(() => getLocalDateString(), []);

  // Fetch habits and stats from MongoDB
  const loadHabitsData = useCallback(async () => {
    try {
      setIsLoading(true);
      const [habitsData, statsData, completionsData] = await Promise.all([
        apiGetHabits(todayStr),
        apiGetHabitStats(todayStr),
        apiGetHabitCompletions(),
      ]);

      setHabits(habitsData);
      setStats(statsData);
      setCompletions(completionsData);
    } catch (err) {
      console.error('Failed to load habits from MongoDB:', err);
    } finally {
      setIsLoading(false);
    }
  }, [todayStr]);

  useEffect(() => {
    loadHabitsData();
  }, [loadHabitsData]);

  // Completion Toggle
  const handleToggleCompletion = async (habit: Habit) => {
    const isCompleted = habit.completedToday;
    try {
      if (isCompleted) {
        await apiUndoHabitCompletion(habit.id, todayStr);
      } else {
        await apiCompleteHabit(habit.id, todayStr);
      }
      await loadHabitsData();
    } catch (err) {
      console.error('Failed to toggle habit completion:', err);
    }
  };

  // Create or Update Habit
  const handleSaveHabit = async (habitData: Partial<Habit>) => {
    if (editingHabit) {
      await apiUpdateHabit(editingHabit.id, habitData);
    } else {
      await apiCreateHabit(habitData);
    }
    await loadHabitsData();
  };

  // Status Change (Pause / Resume / Archive)
  const handleChangeStatus = async (
    habitId: string,
    newStatus: 'active' | 'paused' | 'archived'
  ) => {
    try {
      await apiUpdateHabitStatus(habitId, newStatus);
      await loadHabitsData();
    } catch (err) {
      console.error('Failed to update habit status:', err);
    }
  };

  // Delete Habit
  const handleDeleteHabit = async () => {
    if (!deletingHabitId) return;
    try {
      await apiDeleteHabit(deletingHabitId);
      setDeletingHabitId(null);
      await loadHabitsData();
    } catch (err) {
      console.error('Failed to delete habit:', err);
    }
  };

  // Filter habits according to tab and category
  const filteredHabits = useMemo(() => {
    return habits.filter((h) => {
      // 1. Status / Tab filter
      if (activeTab === 'today') {
        if (h.status !== 'active') return false;
        // Include habits scheduled for today, or habits completed today
        if (!h.isScheduledToday && !h.completedToday) return false;
      } else if (activeTab === 'all') {
        if (h.status !== 'active') return false;
      } else if (activeTab === 'paused') {
        if (h.status !== 'paused') return false;
      } else if (activeTab === 'archived') {
        if (h.status !== 'archived') return false;
      }

      // 2. Category filter
      if (selectedCategory !== 'All' && h.category !== selectedCategory) {
        return false;
      }

      return true;
    });
  }, [habits, activeTab, selectedCategory]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    habits.forEach((h) => {
      if (h.category) set.add(h.category);
    });
    return ['All', ...Array.from(set)];
  }, [habits]);

  // Last 7 days overview helper
  const past7Days = useMemo(() => {
    const list = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const str = getLocalDateString(d);
      const dayName = d.toLocaleDateString(undefined, { weekday: 'narrow' });
      list.push({ dateStr: str, dayName, isToday: str === todayStr });
    }
    return list;
  }, [todayStr]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fitness & Habits"
        description="Daily routines, physical wellbeing, and habit consistency."
        badge={
          <Badge variant="success">
            <Activity className="w-3 h-3 mr-1 text-emerald-600" />
            Active Consistency
          </Badge>
        }
        action={
          <button
            type="button"
            onClick={() => {
              setEditingHabit(null);
              setIsHabitModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold shadow-xs hover:bg-blue-700 active:scale-95 transition-all cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Habit</span>
          </button>
        }
      />

      {/* Dynamic Statistics Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Card className="p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium mb-1">
            <CheckCircle2 className="w-3.5 h-3.5 text-blue-600" />
            <span>Today's Progress</span>
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {isLoading ? '—' : `${stats.completedTodayCount} / ${stats.scheduledTodayCount}`}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">
            {stats.todayCompletionRate}% of scheduled completed
          </p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium mb-1">
            <Activity className="w-3.5 h-3.5 text-emerald-600" />
            <span>Active Habits</span>
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {isLoading ? '—' : stats.activeHabitsCount}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">Currently tracking</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium mb-1">
            <Flame className="w-3.5 h-3.5 text-amber-500" />
            <span>Weekly Check-ins</span>
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {isLoading ? '—' : stats.weeklyCompletions}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">Completions in past 7 days</p>
        </Card>

        <Card className="p-4">
          <div className="flex items-center gap-2 text-slate-500 text-xs font-medium mb-1">
            <Sparkles className="w-3.5 h-3.5 text-purple-600" />
            <span>Consistency Rate</span>
          </div>
          <div className="text-2xl font-bold text-slate-900">
            {isLoading ? '—' : `${stats.overallConsistency}%`}
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">Over the last 14 days</p>
        </Card>
      </div>

      {/* Tabs and Filters */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
        {/* Status / View Tabs */}
        <div className="inline-flex p-1 rounded-xl bg-slate-100 text-xs font-medium border border-slate-200/80">
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'today'
                ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Today's Schedule ({stats.scheduledTodayCount})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('all')}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'all'
                ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            All Active ({habits.filter((h) => h.status === 'active').length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('paused')}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'paused'
                ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Paused ({habits.filter((h) => h.status === 'paused').length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('archived')}
            className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
              activeTab === 'archived'
                ? 'bg-white text-slate-900 font-semibold shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Archived ({habits.filter((h) => h.status === 'archived').length})
          </button>
        </div>

        {/* Category Filter */}
        {categories.length > 2 && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
            <Filter className="w-3.5 h-3.5 text-slate-400 shrink-0 ml-1" />
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-2.5 py-1 text-xs rounded-full transition-all shrink-0 cursor-pointer ${
                  selectedCategory === cat
                    ? 'bg-blue-600 text-white font-medium shadow-2xs'
                    : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-50'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Habits List Grid */}
      {filteredHabits.length === 0 ? (
        <Card className="text-center py-12">
          <div className="inline-flex p-3 rounded-full bg-blue-50 text-blue-600 mb-3">
            <Sparkles className="w-6 h-6" />
          </div>
          <h3 className="text-sm font-semibold text-slate-800">
            {activeTab === 'today'
              ? 'No habits scheduled for today'
              : activeTab === 'paused'
              ? 'No paused habits'
              : activeTab === 'archived'
              ? 'No archived habits'
              : 'No habits found'}
          </h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mt-1 mb-5">
            {activeTab === 'today'
              ? 'All set! You can view all habits or add a new one to establish your routine.'
              : 'Add your personal habits to start tracking consistency across fitness and learning.'}
          </p>
          <button
            type="button"
            onClick={() => {
              setEditingHabit(null);
              setIsHabitModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Create New Habit</span>
          </button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredHabits.map((habit) => {
            const catStyle = CATEGORY_STYLES[habit.category] || CATEGORY_STYLES.Other;
            const habitCompletionsList = completions.filter((c) => c.habitId === habit.id);

            return (
              <Card
                key={habit.id}
                className="transition-all hover:border-slate-300 flex flex-col justify-between"
              >
                <div>
                  {/* Top Header: Category, Status, Streak & Actions */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-full uppercase tracking-wider border ${catStyle.bg} ${catStyle.text} ${catStyle.border}`}
                      >
                        {habit.category}
                      </span>

                      {/* Frequency Badge */}
                      <span className="text-[11px] text-slate-500 font-medium">
                        {habit.frequency === 'daily'
                          ? 'Daily'
                          : habit.frequency === 'weekdays'
                          ? (habit.selectedWeekdays || []).join(', ')
                          : `${habit.weeklyTarget || 3}x / week`}
                      </span>

                      {habit.status === 'paused' && (
                        <Badge variant="warning" size="sm">
                          Paused
                        </Badge>
                      )}
                      {habit.status === 'archived' && (
                        <Badge variant="neutral" size="sm">
                          Archived
                        </Badge>
                      )}
                    </div>

                    {/* Streak / Target indicator */}
                    <div className="flex items-center gap-1 text-xs font-semibold text-amber-700 bg-amber-50 px-2.5 py-1 rounded-md border border-amber-200 shrink-0">
                      {habit.frequency === 'weekly_target' ? (
                        <>
                          <Clock className="w-3.5 h-3.5 text-blue-600" />
                          <span>
                            {habit.completionsThisWeek || 0}/{habit.weeklyTarget || 3} this wk
                          </span>
                        </>
                      ) : (
                        <>
                          <Flame className="w-3.5 h-3.5 text-amber-500" />
                          <span>{habit.streak || 0}d streak</span>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Habit Title & Description */}
                  <div className="mt-3">
                    <h3 className="text-sm font-bold text-slate-900 tracking-tight">
                      {habit.name}
                    </h3>
                    {habit.description && (
                      <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                        {habit.description}
                      </p>
                    )}
                  </div>

                  {/* 7-Day Completion Mini-Row */}
                  <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs">
                    <span className="text-[11px] font-medium text-slate-400">Past 7 days:</span>
                    <div className="flex items-center gap-1.5">
                      {past7Days.map((day) => {
                        const isDone = habitCompletionsList.some(
                          (c) => c.completionDate === day.dateStr
                        );
                        return (
                          <div
                            key={day.dateStr}
                            title={`${day.dateStr}: ${isDone ? 'Completed' : 'Not completed'}`}
                            className={`w-5 h-5 rounded-md flex items-center justify-center text-[10px] font-medium transition-all ${
                              isDone
                                ? 'bg-emerald-500 text-white font-bold'
                                : day.isToday
                                ? 'border border-blue-400 bg-blue-50 text-blue-600'
                                : 'bg-slate-100 text-slate-400'
                            }`}
                          >
                            {day.dayName}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Bottom Actions Bar */}
                <div className="mt-5 pt-3 border-t border-slate-100 flex items-center justify-between gap-2">
                  {/* Complete / Undo Button */}
                  {habit.status === 'active' ? (
                    <button
                      type="button"
                      onClick={() => handleToggleCompletion(habit)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                        habit.completedToday
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-300 hover:bg-emerald-100'
                          : 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 active:scale-95'
                      }`}
                    >
                      <CheckCircle2
                        className={`w-4 h-4 ${
                          habit.completedToday ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      />
                      <span>{habit.completedToday ? 'Completed Today' : 'Mark Done'}</span>
                    </button>
                  ) : (
                    <span className="text-[11px] text-slate-400 italic">
                      {habit.status === 'paused' ? 'Habit is currently paused' : 'Archived habit'}
                    </span>
                  )}

                  {/* Secondary Actions */}
                  <div className="flex items-center gap-1">
                    {/* View Calendar / History */}
                    <button
                      type="button"
                      onClick={() => setInspectingHabit(habit)}
                      title="Inspect History & Calendar"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                    >
                      <History className="w-3.5 h-3.5" />
                    </button>

                    {/* Edit */}
                    <button
                      type="button"
                      onClick={() => {
                        setEditingHabit(habit);
                        setIsHabitModalOpen(true);
                      }}
                      title="Edit Habit"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>

                    {/* Pause / Resume */}
                    {habit.status === 'active' && (
                      <button
                        type="button"
                        onClick={() => handleChangeStatus(habit.id, 'paused')}
                        title="Pause Habit"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-amber-600 hover:bg-amber-50 transition-colors cursor-pointer"
                      >
                        <PauseCircle className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {habit.status === 'paused' && (
                      <button
                        type="button"
                        onClick={() => handleChangeStatus(habit.id, 'active')}
                        title="Resume Habit"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 transition-colors cursor-pointer"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* Archive / Unarchive */}
                    {habit.status !== 'archived' ? (
                      <button
                        type="button"
                        onClick={() => handleChangeStatus(habit.id, 'archived')}
                        title="Archive Habit"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleChangeStatus(habit.id, 'active')}
                        title="Restore Habit"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                      >
                        <PlayCircle className="w-3.5 h-3.5" />
                      </button>
                    )}

                    {/* Delete */}
                    <button
                      type="button"
                      onClick={() => setDeletingHabitId(habit.id)}
                      title="Delete Habit"
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Habit Create / Edit Modal */}
      <HabitModal
        isOpen={isHabitModalOpen}
        onClose={() => {
          setIsHabitModalOpen(false);
          setEditingHabit(null);
        }}
        onSave={handleSaveHabit}
        initialHabit={editingHabit}
      />

      {/* Habit History Inspector Modal */}
      <HabitHistoryModal
        isOpen={Boolean(inspectingHabit)}
        onClose={() => setInspectingHabit(null)}
        habit={inspectingHabit}
        completions={completions}
      />

      {/* Delete Confirmation Dialog */}
      <ConfirmDialog
        isOpen={Boolean(deletingHabitId)}
        title="Delete Habit"
        message="Are you sure you want to delete this habit and its historical records? This action cannot be undone."
        confirmLabel="Delete Habit"
        variant="danger"
        onConfirm={handleDeleteHabit}
        onCancel={() => setDeletingHabitId(null)}
      />
    </div>
  );
};
