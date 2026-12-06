import React from 'react';
import { FolderKanban, CheckCircle2, Calendar } from 'lucide-react';
import type { Project } from '../../types';

interface ActiveProjectsProps {
  projects: Project[];
  onSelectProject?: (projectId: string) => void;
}

export const ActiveProjects: React.FC<ActiveProjectsProps> = ({
  projects,
  onSelectProject,
}) => {
  return (
    <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)]">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div className="flex items-center gap-2">
          <FolderKanban className="w-4 h-4 text-blue-600" />
          <h3 className="text-sm font-semibold text-slate-900 tracking-tight">
            Active Projects
          </h3>
        </div>
        <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
          {projects.length} in progress
        </span>
      </div>

      {projects.length === 0 ? (
        <div className="py-8 text-center text-slate-400 text-xs">
          <p className="font-semibold text-slate-700 mb-1">No Active Projects</p>
          <p className="text-[11px] text-slate-400">
            Create a project from the Projects page to track milestone progress and organize tasks.
          </p>
        </div>
      ) : (
        <div className="mt-4 grid grid-cols-1 md:grid-cols-3 gap-4">
          {projects.map((project) => (
            <div
              key={project.id}
              onClick={() => onSelectProject?.(project.id)}
              className="p-4 rounded-lg border border-slate-200/80 bg-white hover:border-blue-200 hover:shadow-xs transition-all flex flex-col justify-between cursor-pointer"
            >
              <div>
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200/60 uppercase tracking-wider">
                    {project.category}
                  </span>
                  <span className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Calendar className="w-3 h-3" />
                    {project.dueDate}
                  </span>
                </div>

                <h4 className="text-xs font-semibold text-slate-900 line-clamp-1 mt-1">
                  {project.title}
                </h4>
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-slate-500 flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-slate-400" />
                    {project.completedTasks}/{project.totalTasks} tasks
                  </span>
                  <span className="font-semibold text-slate-700">
                    {project.progress}%
                  </span>
                </div>

                {/* Progress bar */}
                <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden">
                  <div
                    className="bg-blue-600 h-full rounded-full transition-all duration-300"
                    style={{ width: `${project.progress}%` }}
                  />
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
