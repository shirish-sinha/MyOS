import React, { useState, useEffect } from 'react';
import { X, Sparkles, AlertCircle } from 'lucide-react';
import type { Habit, HabitCategory, HabitFrequency } from '../../types';

interface HabitModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (habitData: Partial<Habit>) => Promise<void>;
  initialHabit?: Habit | null;
}

const CATEGORIES: HabitCategory[] = [
  'Fitness',
  'Learning',
  'Health',
  'Personal Development',
  'Productivity',
  'Sleep',
  'Other',
];

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export const HabitModal: React.FC<HabitModalProps> = ({
  isOpen,
  onClose,
  onSave,
  initialHabit,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<HabitCategory>('Fitness');
  const [frequency, setFrequency] = useState<HabitFrequency>('daily');
  const [selectedWeekdays, setSelectedWeekdays] = useState<string[]>(['Mon', 'Wed', 'Fri']);
  const [weeklyTarget, setWeeklyTarget] = useState<number>(3);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initialHabit) {
      setName(initialHabit.name || '');
      setDescription(initialHabit.description || '');
      setCategory((initialHabit.category as HabitCategory) || 'Fitness');
      setFrequency(initialHabit.frequency || 'daily');
      setSelectedWeekdays(
        initialHabit.selectedWeekdays && initialHabit.selectedWeekdays.length > 0
          ? initialHabit.selectedWeekdays
          : ['Mon', 'Wed', 'Fri']
      );
      setWeeklyTarget(initialHabit.weeklyTarget || 3);
    } else {
      setName('');
      setDescription('');
      setCategory('Fitness');
      setFrequency('daily');
      setSelectedWeekdays(['Mon', 'Wed', 'Fri']);
      setWeeklyTarget(3);
    }
    setError(null);
  }, [initialHabit, isOpen]);

  if (!isOpen) return null;

  const toggleWeekday = (day: string) => {
    if (selectedWeekdays.includes(day)) {
      if (selectedWeekdays.length === 1) {
        setError('At least one weekday must be selected');
        return;
      }
      setSelectedWeekdays(selectedWeekdays.filter((d) => d !== day));
    } else {
      setSelectedWeekdays([...selectedWeekdays, day]);
      setError(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Habit name is required');
      return;
    }

    if (frequency === 'weekdays' && selectedWeekdays.length === 0) {
      setError('Please select at least one weekday');
      return;
    }

    if (frequency === 'weekly_target' && (weeklyTarget < 1 || weeklyTarget > 7)) {
      setError('Weekly target must be between 1 and 7 times per week');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      await onSave({
        name: name.trim(),
        description: description.trim() || undefined,
        category,
        frequency,
        selectedWeekdays: frequency === 'weekdays' ? selectedWeekdays : undefined,
        weeklyTarget: frequency === 'weekly_target' ? weeklyTarget : undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save habit');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4 z-50 animate-in fade-in duration-150">
      <div
        className="bg-white rounded-2xl shadow-xl max-w-lg w-full max-h-[90vh] overflow-y-auto border border-slate-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-100 sticky top-0 bg-white z-10">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-blue-50 text-blue-600">
              <Sparkles className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-900">
              {initialHabit ? 'Edit Habit' : 'Create New Habit'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{error}</span>
            </div>
          )}

          {/* Name */}
          <div>
            <label htmlFor="habit-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Habit Name <span className="text-rose-500">*</span>
            </label>
            <input
              id="habit-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (error) setError(null);
              }}
              placeholder="e.g. Calisthenics Practice, Read 20 Pages, Daily Mobility"
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:border-transparent"
              autoFocus
            />
          </div>

          {/* Description */}
          <div>
            <label htmlFor="habit-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Description / Intention (Optional)
            </label>
            <textarea
              id="habit-desc"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. 15 minutes of bodyweight pull-ups, push-ups, and mobility stretches."
              rows={2}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-hidden focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
            />
          </div>

          {/* Category */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Category
            </label>
            <div className="flex flex-wrap gap-2">
              {CATEGORIES.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategory(cat)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                    category === cat
                      ? 'bg-blue-600 text-white shadow-2xs'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* Frequency Type */}
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1.5">
              Schedule & Frequency
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setFrequency('daily')}
                className={`py-2 px-3 rounded-lg text-xs font-medium border text-center transition-all ${
                  frequency === 'daily'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-700 font-semibold'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Daily
                <span className="block text-[10px] text-slate-400 font-normal mt-0.5">
                  Every day
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFrequency('weekdays')}
                className={`py-2 px-3 rounded-lg text-xs font-medium border text-center transition-all ${
                  frequency === 'weekdays'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-700 font-semibold'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Weekdays
                <span className="block text-[10px] text-slate-400 font-normal mt-0.5">
                  Selected days
                </span>
              </button>

              <button
                type="button"
                onClick={() => setFrequency('weekly_target')}
                className={`py-2 px-3 rounded-lg text-xs font-medium border text-center transition-all ${
                  frequency === 'weekly_target'
                    ? 'border-blue-600 bg-blue-50/70 text-blue-700 font-semibold'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                Weekly Target
                <span className="block text-[10px] text-slate-400 font-normal mt-0.5">
                  Target count
                </span>
              </button>
            </div>
          </div>

          {/* Conditional Frequency Details */}
          {frequency === 'weekdays' && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <span className="block text-xs font-semibold text-slate-800">
                Choose Scheduled Days:
              </span>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS.map((day) => {
                  const isChecked = selectedWeekdays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleWeekday(day)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        isChecked
                          ? 'bg-blue-600 text-white shadow-2xs'
                          : 'bg-white border border-slate-200 text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {day}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 mt-1">
                Unscheduled days will never count as missed and won't break your consistency.
              </p>
            </div>
          )}

          {frequency === 'weekly_target' && (
            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
              <label htmlFor="weekly-target-count" className="block text-xs font-semibold text-slate-800">
                Target Days Per Week:
              </label>
              <div className="flex items-center gap-3">
                <input
                  id="weekly-target-count"
                  type="number"
                  min={1}
                  max={7}
                  value={weeklyTarget}
                  onChange={(e) => setWeeklyTarget(Math.max(1, Math.min(7, parseInt(e.target.value, 10) || 1)))}
                  className="w-20 px-3 py-1.5 text-xs font-mono border border-slate-300 rounded-lg text-center font-bold"
                />
                <span className="text-xs text-slate-600 font-medium">
                  completions every week (Mon–Sun)
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Focus on hitting your total weekly volume rather than strict calendar days.
              </p>
            </div>
          )}

          {/* Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="px-5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 active:scale-95 rounded-lg shadow-xs transition-all disabled:opacity-50 cursor-pointer"
            >
              {isSubmitting ? 'Saving...' : initialHabit ? 'Save Changes' : 'Create Habit'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
