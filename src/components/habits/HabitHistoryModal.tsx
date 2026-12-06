import React from 'react';
import { X, Calendar, CheckCircle2, Flame, Target, Sparkles } from 'lucide-react';
import type { Habit, HabitCompletion } from '../../types';
import { Badge } from '../common/Badge';

interface HabitHistoryModalProps {
  isOpen: boolean;
  onClose: () => void;
  habit: Habit | null;
  completions: HabitCompletion[];
}

const WEEKDAY_HEADERS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function getLocalDateString(d: Date): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function getWeekdayIndex(d: Date): number {
  // Return 0 for Mon, 6 for Sun
  const day = d.getDay();
  return day === 0 ? 6 : day - 1;
}

export const HabitHistoryModal: React.FC<HabitHistoryModalProps> = ({
  isOpen,
  onClose,
  habit,
  completions,
}) => {
  if (!isOpen || !habit) return null;

  const habitCompletions = completions.filter((c) => c.habitId === habit.id);
  const completedDateSet = new Set(habitCompletions.map((c) => c.completionDate));

  const today = new Date();
  const todayStr = getLocalDateString(today);

  // Generate 28 days (4 weeks) ending today
  // Align start to the Monday of 3 weeks ago
  const currentWeekMonday = new Date(today);
  const currentDayIndex = getWeekdayIndex(today);
  currentWeekMonday.setDate(today.getDate() - currentDayIndex);

  const startMonday = new Date(currentWeekMonday);
  startMonday.setDate(startMonday.getDate() - 21); // 4 full weeks

  const calendarDays: Array<{
    dateStr: string;
    dayNum: number;
    monthName: string;
    isToday: boolean;
    isPast: boolean;
    isFuture: boolean;
    isCompleted: boolean;
    isScheduled: boolean;
  }> = [];

  for (let d = new Date(startMonday); d <= today; d.setDate(d.getDate() + 1)) {
    const dStr = getLocalDateString(d);
    const dayOfWeek = WEEKDAY_HEADERS[getWeekdayIndex(d)];

    let isScheduled = true;
    if (habit.status === 'paused' || habit.status === 'archived') {
      isScheduled = false;
    } else if (habit.frequency === 'weekdays') {
      const selected = habit.selectedWeekdays || [];
      isScheduled = selected.includes(dayOfWeek);
    } else if (habit.frequency === 'weekly_target') {
      isScheduled = true;
    }

    calendarDays.push({
      dateStr: dStr,
      dayNum: d.getDate(),
      monthName: d.toLocaleDateString(undefined, { month: 'short' }),
      isToday: dStr === todayStr,
      isPast: dStr < todayStr,
      isFuture: dStr > todayStr,
      isCompleted: completedDateSet.has(dStr),
      isScheduled,
    });
  }

  return (
    <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
      <div
        className="bg-white rounded-2xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base font-bold text-slate-900">{habit.name}</h2>
              <Badge variant="neutral" size="sm">
                {habit.category}
              </Badge>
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
            {habit.description && (
              <p className="text-xs text-slate-500 mt-0.5">{habit.description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-6 space-y-6">
          {/* Quick Metrics */}
          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-center">
              <span className="block text-[11px] font-medium text-slate-500 mb-0.5">
                Total Check-ins
              </span>
              <span className="text-lg font-bold text-slate-900">
                {habitCompletions.length}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-center">
              <span className="block text-[11px] font-medium text-slate-500 mb-0.5">
                {habit.frequency === 'weekly_target' ? 'Weekly Target' : 'Current Streak'}
              </span>
              <span className="text-lg font-bold text-emerald-600 flex items-center justify-center gap-1">
                {habit.frequency === 'weekly_target' ? (
                  <>
                    <Target className="w-4 h-4 text-blue-600" />
                    <span>{habit.completionsThisWeek || 0}/{habit.weeklyTarget || 3}</span>
                  </>
                ) : (
                  <>
                    <Flame className="w-4 h-4 text-amber-500" />
                    <span>{habit.streak || 0}d</span>
                  </>
                )}
              </span>
            </div>

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-100 text-center">
              <span className="block text-[11px] font-medium text-slate-500 mb-0.5">
                Schedule
              </span>
              <span className="text-xs font-semibold text-slate-800 block truncate">
                {habit.frequency === 'daily'
                  ? 'Daily'
                  : habit.frequency === 'weekdays'
                  ? (habit.selectedWeekdays || []).join(', ')
                  : `${habit.weeklyTarget || 3}x / week`}
              </span>
            </div>
          </div>

          {/* 4-Week Calendar Grid */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-blue-600" />
                Recent 4-Week Activity
              </span>
              <span className="text-[11px] text-slate-400">
                {startMonday.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} – Today
              </span>
            </div>

            {/* Weekday headers */}
            <div className="grid grid-cols-7 gap-1.5 mb-1.5 text-center">
              {WEEKDAY_HEADERS.map((day) => (
                <div key={day} className="text-[10px] font-semibold text-slate-400 uppercase">
                  {day}
                </div>
              ))}
            </div>

            {/* Day cells */}
            <div className="grid grid-cols-7 gap-1.5">
              {calendarDays.map((day) => {
                let cellClasses =
                  'h-10 rounded-lg flex flex-col items-center justify-center text-xs transition-all border ';

                if (day.isCompleted) {
                  cellClasses +=
                    'bg-emerald-500 text-white border-emerald-600 font-bold shadow-2xs';
                } else if (!day.isScheduled) {
                  cellClasses +=
                    'bg-slate-50 text-slate-300 border-dashed border-slate-200';
                } else if (day.isToday) {
                  cellClasses +=
                    'bg-white text-blue-600 border-2 border-blue-500 font-bold';
                } else {
                  // Scheduled but incomplete past day
                  cellClasses +=
                    'bg-slate-50/70 text-slate-400 border-slate-200';
                }

                return (
                  <div
                    key={day.dateStr}
                    title={`${day.dateStr}: ${
                      day.isCompleted
                        ? 'Completed'
                        : !day.isScheduled
                        ? 'Unscheduled'
                        : day.isToday
                        ? 'Scheduled for Today'
                        : 'Scheduled day'
                    }`}
                    className={cellClasses}
                  >
                    <span className="text-[11px] leading-none">{day.dayNum}</span>
                    {day.isCompleted && (
                      <CheckCircle2 className="w-3 h-3 mt-0.5 text-white" />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Legend */}
            <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-500 mt-4 pt-3 border-t border-slate-100 gap-2">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" />
                <span>Completed</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm border-2 border-blue-500 bg-white inline-block" />
                <span>Today</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm border border-slate-200 bg-slate-50 inline-block" />
                <span>Scheduled</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm border border-dashed border-slate-200 bg-slate-50 inline-block" />
                <span>Unscheduled</span>
              </div>
            </div>
          </div>

          {/* Supportive Reflection Card */}
          <div className="p-4 bg-blue-50/60 rounded-xl border border-blue-100 flex items-start gap-3 text-xs text-blue-900">
            <Sparkles className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-slate-900">Building Sustainable Consistency: </span>
              {habitCompletions.length === 0
                ? "Ready when you are! Complete your first session today to start your momentum."
                : habit.completedToday
                ? "Great job! You've successfully completed this habit today."
                : "Your next check-in is ready when you are. Remember that consistency is built one session at a time."}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-slate-100 bg-slate-50/50 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
