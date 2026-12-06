import React from 'react';
import { BarChart3, TrendingUp, Calendar } from 'lucide-react';
import type { DayProgress } from '../../types';

interface WeeklyProgressProps {
  progressData: DayProgress[];
}

export const WeeklyProgress: React.FC<WeeklyProgressProps> = ({
  progressData = [],
}) => {
  const activeDays = progressData.filter((d) => d.targetCount > 0 || d.completedCount > 0);
  const totalCompleted = progressData.reduce((acc, curr) => acc + (curr.completedCount || 0), 0);
  const totalTarget = progressData.reduce((acc, curr) => acc + (curr.targetCount || 0), 0);

  const averageRate =
    totalTarget > 0
      ? Math.round((totalCompleted / totalTarget) * 100)
      : activeDays.length > 0
      ? Math.round(activeDays.reduce((acc, curr) => acc + curr.rate, 0) / activeDays.length)
      : 0;

  const todayIso = new Date().toISOString().split('T')[0];
  const hasData = totalCompleted > 0 || totalTarget > 0;

  return (
    <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)] flex flex-col justify-between">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <BarChart3 className="w-4 h-4 text-blue-600" />
          <div>
            <h3 className="text-sm font-semibold text-slate-900 tracking-tight">
              Weekly Progress
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Task completion consistency over past 7 days
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-full border border-emerald-200">
          <TrendingUp className="w-3.5 h-3.5" />
          <span>{hasData ? `${averageRate}% avg` : 'No Activity'}</span>
        </div>
      </div>

      {!hasData ? (
        <div className="py-8 flex flex-col items-center justify-center text-center">
          <div className="w-9 h-9 rounded-full bg-slate-50 border border-slate-200/80 flex items-center justify-center text-slate-400 mb-2">
            <Calendar className="w-4 h-4" />
          </div>
          <p className="text-xs font-semibold text-slate-700">No Activity Recorded This Week</p>
          <p className="text-[11px] text-slate-400 mt-0.5 max-w-sm leading-relaxed">
            As you plan and complete tasks each day, your daily momentum and completion rates will calculate here automatically.
          </p>
        </div>
      ) : (
        /* Days chart */
        <div className="mt-5 grid grid-cols-7 gap-2 sm:gap-3 items-end">
          {progressData.map((item) => {
            const isToday = item.isoDate === todayIso;

            return (
              <div key={item.day + item.fullDate} className="flex flex-col items-center gap-2 group">
                <span className="text-[10px] font-medium text-slate-400 group-hover:text-slate-700 transition-colors">
                  {item.rate}%
                </span>

                {/* Bar container */}
                <div className="w-full bg-slate-100 h-28 rounded-md p-1 flex items-end justify-center relative">
                  <div
                    className={`w-full rounded transition-all duration-300 ${
                      item.rate >= 90
                        ? 'bg-blue-600'
                        : item.rate >= 70
                        ? 'bg-blue-500/80'
                        : item.rate > 0
                        ? 'bg-blue-300'
                        : 'bg-transparent'
                    }`}
                    style={{ height: item.rate > 0 ? `${Math.max(12, item.rate)}%` : '0%' }}
                  />
                </div>

                <div className="text-center">
                  <span
                    className={`text-xs font-medium block ${
                      isToday ? 'text-blue-600 font-bold' : 'text-slate-600'
                    }`}
                  >
                    {item.day}
                  </span>
                  <span className="text-[10px] text-slate-400 block">
                    {item.completedCount}/{item.targetCount}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
