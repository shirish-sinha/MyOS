import React from 'react';
import { Calendar, CheckCircle2 } from 'lucide-react';
import { getGreeting, formatCurrentDate } from '../../utils/date';
import type { UserProfile } from '../../types';

interface GreetingSectionProps {
  user: UserProfile;
  completedTasksCount: number;
  totalTasksCount: number;
}

export const GreetingSection: React.FC<GreetingSectionProps> = ({
  user,
  completedTasksCount,
  totalTasksCount,
}) => {
  const greeting = getGreeting();
  const { weekday, formatted } = formatCurrentDate();

  return (
    <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 pb-6 border-b border-slate-200/80">
      <div>
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500 mb-1">
          <Calendar className="w-3.5 h-3.5 text-slate-400" />
          <span>{weekday}, {formatted}</span>
        </div>
        <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
          {greeting}, {user.name.split(' ')[0]}
        </h1>
        <p className="text-xs text-slate-500 mt-1">
          Here is your daily overview. Stay intentional and maintain momentum.
        </p>
      </div>

      <div className="flex items-center gap-3">
        <div className="bg-white border border-slate-200/90 rounded-xl px-4 py-2.5 shadow-[0_1px_2px_rgba(0,0,0,0.02)] flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-emerald-50 text-emerald-600 flex items-center justify-center">
            <CheckCircle2 className="w-4 h-4" />
          </div>
          <div>
            <div className="text-[11px] font-medium text-slate-400 uppercase tracking-wider">
              Daily Completion
            </div>
            <div className="text-sm font-semibold text-slate-800">
              {completedTasksCount} / {totalTasksCount} tasks done
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
