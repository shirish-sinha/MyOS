import React, { useState } from 'react';
import { Plus, Check, Clock, AlertCircle } from 'lucide-react';
import type { Task, Priority } from '../../types';
import { getPriorityBadgeClass } from '../../utils/formatters';

interface QuickAddTaskProps {
  tasks: Task[];
  onAddTask: (title: string, priority: Priority) => void;
  onToggleTask: (id: string) => void;
}

export const QuickAddTask: React.FC<QuickAddTaskProps> = ({
  tasks,
  onAddTask,
  onToggleTask,
}) => {
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Please enter a task title');
      return;
    }
    setError(null);
    onAddTask(trimmed, priority);
    setTitle('');
  };

  return (
    <div className="bg-white rounded-xl border border-slate-200/90 p-5 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)] flex flex-col h-full">
      <div className="flex items-center justify-between pb-3 border-b border-slate-100">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 tracking-tight">
            Today's Tasks & Quick Add
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Capture actionable tasks for the current work session
          </p>
        </div>
        <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-0.5 rounded-full">
          {tasks.filter((t) => t.completed).length} / {tasks.length} Done
        </span>
      </div>

      {/* Input Form */}
      <form onSubmit={handleSubmit} className="mt-4 space-y-2.5">
        <div className="flex gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => {
              setTitle(e.target.value);
              if (error) setError(null);
            }}
            placeholder="Add a new task (e.g., Draft project summary)..."
            className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all"
          />

          <select
            value={priority}
            onChange={(e) => setPriority(e.target.value as Priority)}
            title="Set task priority"
            className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 text-xs text-slate-700 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
          >
            <option value="low">Low</option>
            <option value="medium">Medium</option>
            <option value="high">High</option>
            <option value="urgent">Urgent</option>
          </select>

          <button
            type="submit"
            disabled={!title.trim()}
            className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-medium px-3.5 py-2 rounded-lg transition-colors shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add</span>
          </button>
        </div>

        {error && (
          <p className="text-[11px] text-rose-600 flex items-center gap-1">
            <AlertCircle className="w-3 h-3" />
            {error}
          </p>
        )}
      </form>

      {/* Task List */}
      <div className="mt-4 space-y-2 flex-1 overflow-y-auto max-h-[320px] pr-1">
        {tasks.length === 0 ? (
          <div className="py-8 text-center text-slate-400 text-xs">
            No tasks for today. Add one above to get started.
          </div>
        ) : (
          tasks.map((task) => (
            <div
              key={task.id}
              onClick={() => onToggleTask(task.id)}
              className={`group flex items-center justify-between p-2.5 rounded-lg border transition-all cursor-pointer ${
                task.completed
                  ? 'bg-slate-50/60 border-slate-100 text-slate-400'
                  : 'bg-white border-slate-200/80 hover:border-slate-300 text-slate-800 hover:shadow-xs'
              }`}
            >
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  aria-label={task.completed ? 'Mark task as incomplete' : 'Mark task as completed'}
                  className={`w-4 h-4 rounded border flex items-center justify-center transition-colors shrink-0 ${
                    task.completed
                      ? 'bg-emerald-500 border-emerald-500 text-white'
                      : 'border-slate-300 bg-white group-hover:border-blue-500'
                  }`}
                >
                  {task.completed && <Check className="w-3 h-3 stroke-[3]" />}
                </button>
                <div className="truncate">
                  <span
                    className={`text-xs ${
                      task.completed
                        ? 'line-through text-slate-400'
                        : 'text-slate-800 font-medium'
                    }`}
                  >
                    {task.title}
                  </span>
                  {task.projectName && (
                    <span className="block text-[10px] text-slate-400">
                      {task.projectName}
                    </span>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 ml-3">
                {task.dueDate && (
                  <span className="text-[11px] text-slate-400 hidden sm:inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {task.dueDate}
                  </span>
                )}
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase tracking-wider ${getPriorityBadgeClass(
                    task.priority
                  )}`}
                >
                  {task.priority}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
};
