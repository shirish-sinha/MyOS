import React, { useState } from 'react';
import { Target, Clock, CheckCircle, Edit3, Trash2, Plus, X } from 'lucide-react';
import type { FocusGoal } from '../../types';

interface FocusSectionProps {
  goal: FocusGoal | null;
  onToggleComplete?: () => void;
  onSaveGoal?: (goal: { title: string; subtitle?: string; targetMinutes: number }) => void;
  onClearGoal?: () => void;
}

export const FocusSection: React.FC<FocusSectionProps> = ({
  goal,
  onToggleComplete,
  onSaveGoal,
  onClearGoal,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [title, setTitle] = useState(goal?.title || '');
  const [subtitle, setSubtitle] = useState(goal?.subtitle || '');
  const [targetMinutes, setTargetMinutes] = useState(goal?.targetMinutes || 60);

  const handleStartEdit = () => {
    setTitle(goal?.title || '');
    setSubtitle(goal?.subtitle || '');
    setTargetMinutes(goal?.targetMinutes || 60);
    setIsEditing(true);
  };

  const handleCancelEdit = () => {
    setIsEditing(false);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !onSaveGoal) return;
    onSaveGoal({
      title: title.trim(),
      subtitle: subtitle.trim(),
      targetMinutes: Number(targetMinutes) || 60,
    });
    setIsEditing(false);
  };

  // 1. Edit / Create Mode
  if (isEditing) {
    return (
      <div className="bg-white rounded-xl border border-blue-200/90 p-5 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)] relative">
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 mb-4">
          <div className="flex items-center gap-2">
            <span className="p-1 rounded-md bg-blue-50 text-blue-600">
              <Target className="w-3.5 h-3.5" />
            </span>
            <h3 className="text-sm font-semibold text-slate-900 tracking-tight">
              {goal ? "Edit Today's Focus" : "Set Today's Main Focus"}
            </h3>
          </div>
          <button
            type="button"
            onClick={handleCancelEdit}
            className="p-1 text-slate-400 hover:text-slate-600 rounded-md transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Focus Objective *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Draft Q1 Engineering Architecture Roadmap"
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Why this matters / Key Outcome (optional)
            </label>
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="e.g. Unblocks sprint planning and technical milestones"
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1.5">
              Target Time Allocation
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {[30, 45, 60, 90, 120].map((mins) => (
                <button
                  key={mins}
                  type="button"
                  onClick={() => setTargetMinutes(mins)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium border transition-colors ${
                    targetMinutes === mins
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {mins} min
                </button>
              ))}
            </div>
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={handleCancelEdit}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:bg-slate-100 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!title.trim()}
              className="px-3.5 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 text-white rounded-lg text-xs font-medium transition-colors shadow-xs"
            >
              Save Focus
            </button>
          </div>
        </form>
      </div>
    );
  }

  // 2. Empty State (No goal set yet)
  if (!goal || !goal.title) {
    return (
      <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-9 h-9 rounded-lg bg-blue-50 border border-blue-100 text-blue-600 flex items-center justify-center shrink-0">
            <Target className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-xs font-bold text-slate-900 tracking-tight">
              No Main Focus Set for Today
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5 max-w-xl">
              Choose your single highest-leverage priority to maintain momentum and track dedicated session time.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleStartEdit}
          className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium px-3.5 py-1.5 rounded-lg transition-colors shadow-xs shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Set Today's Focus</span>
        </button>
      </div>
    );
  }

  // 3. Active Goal Display State
  const percentage = Math.min(
    100,
    Math.round(((goal.completedMinutes || 0) / (goal.targetMinutes || 1)) * 100)
  );

  return (
    <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)] relative overflow-hidden">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1.5 flex-1">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/60">
              <Target className="w-3 h-3 text-blue-600" />
              Today's Main Focus
            </span>
            {goal.isComplete && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200">
                <CheckCircle className="w-3 h-3" />
                Achieved
              </span>
            )}
          </div>

          <h2 className="text-base font-semibold text-slate-900 tracking-tight">
            {goal.title}
          </h2>
          {goal.subtitle && (
            <p className="text-xs text-slate-500 leading-relaxed max-w-2xl">
              {goal.subtitle}
            </p>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleStartEdit}
            title="Edit Focus Objective"
            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
          >
            <Edit3 className="w-3.5 h-3.5" />
          </button>
          {onClearGoal && (
            <button
              type="button"
              onClick={onClearGoal}
              title="Clear Today's Focus"
              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}
          {onToggleComplete && (
            <button
              onClick={onToggleComplete}
              title={goal.isComplete ? 'Mark focus as in-progress' : 'Mark focus as complete'}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors border ml-1 ${
                goal.isComplete
                  ? 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                  : 'bg-blue-600 text-white border-blue-600 hover:bg-blue-700 shadow-xs'
              }`}
            >
              {goal.isComplete ? 'Mark Incomplete' : 'Complete Focus'}
            </button>
          )}
        </div>
      </div>

      <div className="mt-4 pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
        <div className="flex items-center gap-4 text-slate-500">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>
              {goal.completedMinutes}m of {goal.targetMinutes}m completed
            </span>
          </div>
          <span className="text-slate-300">•</span>
          <span className="font-medium text-slate-700">{percentage}% done</span>
        </div>

        {/* Progress bar */}
        <div className="w-full sm:w-48 bg-slate-100 rounded-full h-2 overflow-hidden">
          <div
            className={`h-full transition-all duration-300 rounded-full ${
              goal.isComplete ? 'bg-emerald-500' : 'bg-blue-600'
            }`}
            style={{ width: `${percentage}%` }}
          />
        </div>
      </div>
    </div>
  );
};
