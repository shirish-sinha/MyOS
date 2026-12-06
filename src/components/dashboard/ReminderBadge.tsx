import React from 'react';
import { Compass, Sparkles } from 'lucide-react';

export const ReminderBadge: React.FC = () => {
  return (
    <div className="bg-slate-900 text-white rounded-xl p-4 sm:p-5 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <div className="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 text-blue-400 flex items-center justify-center shrink-0">
          <Compass className="w-4 h-4" />
        </div>
        <div>
          <div className="text-[11px] font-semibold text-blue-400 uppercase tracking-widest">
            Guiding Principle
          </div>
          <p className="text-sm font-medium text-slate-100 tracking-tight mt-0.5">
            &ldquo;Never restart. Resume.&rdquo;
          </p>
        </div>
      </div>
      <div className="flex items-center gap-1.5 text-xs text-slate-400 bg-slate-800/80 px-3 py-1.5 rounded-lg border border-slate-700/60 self-start sm:self-auto">
        <Sparkles className="w-3.5 h-3.5 text-blue-400" />
        <span>Consistency over perfection</span>
      </div>
    </div>
  );
};
