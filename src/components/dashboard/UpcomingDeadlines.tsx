import React from 'react';
import { Calendar, AlertTriangle } from 'lucide-react';
import type { Task, Project } from '../../types';

interface UpcomingDeadlinesProps {
  tasks?: Task[];
  projects?: Project[];
}

interface DeadlineItem {
  id: string;
  title: string;
  dueLabel: string;
  tag: string;
  urgent: boolean;
}

export const UpcomingDeadlines: React.FC<UpcomingDeadlinesProps> = ({
  tasks = [],
  projects = [],
}) => {
  // Derive real deadlines from live tasks and project milestones
  const deadlines: DeadlineItem[] = [];

  // 1. Incomplete tasks with due dates
  tasks
    .filter((t) => !t.completed && t.dueDate)
    .forEach((t) => {
      const isUrgent =
        t.priority === 'urgent' ||
        t.priority === 'high' ||
        Boolean(t.dueDate?.toLowerCase().includes('today'));

      deadlines.push({
        id: `task-${t.id}`,
        title: t.title,
        dueLabel: t.dueDate!,
        tag: t.projectName || 'Task',
        urgent: isUrgent,
      });
    });

  // 2. Active project milestones with due dates
  projects
    .filter((p) => p.status === 'active')
    .forEach((p) => {
      if (Array.isArray(p.milestones)) {
        p.milestones
          .filter((m) => !m.completed && m.dueDate)
          .forEach((m) => {
            deadlines.push({
              id: `milestone-${m.id}`,
              title: `${m.title} (${p.title})`,
              dueLabel: m.dueDate!,
              tag: p.category || 'Milestone',
              urgent: false,
            });
          });
      }

      if (p.dueDate && p.dueDate !== 'Ongoing' && p.dueDate !== 'ongoing') {
        deadlines.push({
          id: `proj-${p.id}`,
          title: `${p.title} (Target)`,
          dueLabel: p.dueDate,
          tag: p.category || 'Project',
          urgent: false,
        });
      }
    });

  return (
    <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)] flex flex-col h-full">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 tracking-tight">
            Upcoming Deadlines
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Key milestones and time-sensitive commitments
          </p>
        </div>
        <span className="text-xs font-medium text-slate-400">
          {deadlines.length > 0 ? `${deadlines.length} scheduled` : 'Next 7 days'}
        </span>
      </div>

      <div className="mt-4 space-y-3 flex-1 flex flex-col">
        {deadlines.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center py-8 text-center my-auto">
            <div className="w-9 h-9 rounded-full bg-slate-50 border border-slate-200/80 flex items-center justify-center text-slate-400 mb-2">
              <Calendar className="w-4 h-4" />
            </div>
            <p className="text-xs font-semibold text-slate-700">No Upcoming Deadlines</p>
            <p className="text-[11px] text-slate-400 mt-0.5 max-w-[210px] leading-relaxed">
              Tasks and project milestones with due dates will appear here automatically.
            </p>
          </div>
        ) : (
          deadlines.slice(0, 5).map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between p-3 rounded-lg border border-slate-100 hover:border-slate-200 bg-slate-50/50 hover:bg-white transition-all"
            >
              <div className="space-y-1 min-w-0 pr-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-900 truncate">
                    {item.title}
                  </span>
                  {item.urgent && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-rose-600 bg-rose-50 px-1.5 py-0.5 rounded-sm border border-rose-200 shrink-0">
                      <AlertTriangle className="w-2.5 h-2.5" />
                      Due soon
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 text-[11px] text-slate-500">
                  <span className="bg-slate-200/60 px-1.5 py-0.2 rounded text-[10px] text-slate-600">
                    {item.tag}
                  </span>
                  <span>•</span>
                  <span className="flex items-center gap-1">
                    <Calendar className="w-3 h-3 text-slate-400" />
                    {item.dueLabel}
                  </span>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
