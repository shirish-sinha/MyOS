import React, { useState } from 'react';
import {
  Plus,
  Clock,
  Calendar,
  Edit2,
  Trash2,
  FolderKanban,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { TaskModal } from '../components/tasks/TaskModal';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import { getPriorityBadgeClass } from '../utils/formatters';
import type { Task, Project } from '../types';

interface TasksPageProps {
  tasks: Task[];
  projects: Project[];
  hasDemo: boolean;
  onToggleTask: (id: string) => void;
  onAddTask: (taskData: Partial<Task>) => Promise<void>;
  onEditTask: (id: string, updates: Partial<Task>) => Promise<void>;
  onDeleteTask: (id: string) => Promise<void>;
  onRemoveDemo: () => Promise<void>;
}

export const TasksPage: React.FC<TasksPageProps> = ({
  tasks,
  projects,
  hasDemo,
  onToggleTask,
  onAddTask,
  onEditTask,
  onDeleteTask,
  onRemoveDemo,
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [taskToDelete, setTaskToDelete] = useState<Task | null>(null);
  const [showDemoConfirm, setShowDemoConfirm] = useState(false);

  // Filters
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [priorityFilter, setPriorityFilter] = useState<string>('all');
  const [projectFilter, setProjectFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const completedCount = tasks.filter((t) => t.completed).length;

  const filteredTasks = tasks.filter((task) => {
    if (statusFilter === 'pending' && task.completed) return false;
    if (statusFilter === 'completed' && !task.completed) return false;
    if (priorityFilter !== 'all' && task.priority !== priorityFilter) return false;
    if (projectFilter !== 'all' && task.projectId !== projectFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matchTitle = task.title.toLowerCase().includes(q);
      const matchNotes = task.notes?.toLowerCase().includes(q);
      const matchProj = task.projectName?.toLowerCase().includes(q);
      if (!matchTitle && !matchNotes && !matchProj) return false;
    }
    return true;
  });

  const handleOpenCreate = () => {
    setEditingTask(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (task: Task, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingTask(task);
    setIsModalOpen(true);
  };

  const handleOpenDelete = (task: Task, e: React.MouseEvent) => {
    e.stopPropagation();
    setTaskToDelete(task);
  };

  const handleConfirmDelete = async () => {
    if (taskToDelete) {
      await onDeleteTask(taskToDelete.id);
      setTaskToDelete(null);
    }
  };

  const handleSaveModal = async (data: Partial<Task>) => {
    if (editingTask) {
      await onEditTask(editingTask.id, data);
    } else {
      await onAddTask(data);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tasks"
        description="Comprehensive task management, prioritization, and scheduling."
        badge={
          <Badge variant="neutral">
            {completedCount} of {tasks.length} Done
          </Badge>
        }
        action={
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium px-3.5 py-2 rounded-lg transition-colors shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Create Task</span>
          </button>
        }
      />

      {/* Demo Data Alert Banner */}
      {hasDemo && (
        <div className="bg-amber-50/90 border border-amber-200/90 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-amber-900 shadow-2xs">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-amber-950">Placeholder Demo Records Loaded: </span>
              Your database contains sample tasks. You can safely clear them whenever you are ready to use your real personal data.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDemoConfirm(true)}
            className="whitespace-nowrap px-3 py-1.5 rounded-lg bg-white border border-amber-300 text-amber-800 hover:bg-amber-100 font-medium transition-colors shadow-2xs self-start sm:self-auto"
          >
            Remove Demo Records
          </button>
        </div>
      )}

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-xl border border-slate-200/90 p-3 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative min-w-[180px] max-w-xs flex-1">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks..."
              className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
            />
          </div>

          <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-lg border border-slate-200/80">
            <button
              onClick={() => setStatusFilter('all')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                statusFilter === 'all'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({tasks.length})
            </button>
            <button
              onClick={() => setStatusFilter('pending')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                statusFilter === 'pending'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pending ({tasks.filter((t) => !t.completed).length})
            </button>
            <button
              onClick={() => setStatusFilter('completed')}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-colors ${
                statusFilter === 'completed'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Completed ({completedCount})
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {/* Priority dropdown */}
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 focus:outline-hidden"
          >
            <option value="all">All Priorities</option>
            <option value="urgent">Urgent</option>
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>

          {/* Project dropdown */}
          {projects.length > 0 && (
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 focus:outline-hidden"
            >
              <option value="all">All Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      {/* Main Task Workspace Card */}
      <Card
        title="Task Workspace"
        subtitle={`Showing ${filteredTasks.length} of ${tasks.length} total tasks`}
      >
        {filteredTasks.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-xs">
            {tasks.length === 0 ? (
              <div>
                <p className="font-semibold text-slate-600">No tasks in your workspace yet.</p>
                <p className="mt-1">Click &ldquo;Create Task&rdquo; above to add your first personal task.</p>
              </div>
            ) : (
              <p>No tasks match the active filters.</p>
            )}
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredTasks.map((task) => (
              <div
                key={task.id}
                onClick={() => onToggleTask(task.id)}
                className="py-3 px-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/80 rounded-lg cursor-pointer transition-colors group"
              >
                <div className="flex items-start gap-3 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    checked={task.completed}
                    onChange={() => {}} // handled by parent div
                    className="mt-0.5 rounded text-blue-600 focus:ring-blue-500 border-slate-300 w-4 h-4 cursor-pointer shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`text-xs ${
                          task.completed
                            ? 'line-through text-slate-400'
                            : 'text-slate-800 font-semibold'
                        }`}
                      >
                        {task.title}
                      </span>
                      {task.isDemo && (
                        <span className="text-[9px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.2 rounded uppercase">
                          Demo
                        </span>
                      )}
                    </div>

                    {task.notes && (
                      <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                        {task.notes}
                      </p>
                    )}

                    <div className="flex items-center gap-2 text-[10px] text-slate-400 mt-1 flex-wrap">
                      {task.projectName && (
                        <span className="flex items-center gap-1 text-blue-600 font-medium">
                          <FolderKanban className="w-3 h-3" />
                          {task.projectName}
                        </span>
                      )}
                      {task.planFor && (
                        <span className="flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-slate-400" />
                          Plan: {task.planFor}
                        </span>
                      )}
                      {task.dueDate && (
                        <span className="flex items-center gap-1 font-medium text-slate-600">
                          <Clock className="w-3 h-3 text-rose-500" />
                          Due: {task.dueDate}
                        </span>
                      )}
                      {task.subtasks && task.subtasks.length > 0 && (
                        <span className="flex items-center gap-1 text-slate-500">
                          <CheckCircle2 className="w-3 h-3" />
                          {task.subtasks.filter((s) => s.completed).length}/{task.subtasks.length} subtasks
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                  <span
                    className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border uppercase tracking-wider ${getPriorityBadgeClass(
                      task.priority
                    )}`}
                  >
                    {task.priority}
                  </span>

                  <button
                    type="button"
                    onClick={(e) => handleOpenEdit(task, e)}
                    title="Edit task"
                    className="p-1.5 rounded-md text-slate-400 hover:text-blue-600 hover:bg-slate-100 transition-colors"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleOpenDelete(task, e)}
                    title="Delete task"
                    className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-slate-100 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Task Creation & Edit Modal */}
      <TaskModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveModal}
        initialTask={editingTask}
        projects={projects}
      />

      {/* Confirm Task Deletion Dialog */}
      <ConfirmDialog
        isOpen={!!taskToDelete}
        title="Delete Task"
        message={`Are you sure you want to permanently delete "${taskToDelete?.title}"? This cannot be undone.`}
        confirmLabel="Delete Task"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setTaskToDelete(null)}
      />

      {/* Confirm Demo Data Removal Dialog */}
      <ConfirmDialog
        isOpen={showDemoConfirm}
        title="Remove Sample Demo Data"
        message="This will permanently delete only the sample placeholder records. All real user-created tasks, projects, and personal data will be kept intact. Demo data will never be re-inserted."
        confirmLabel="Remove Demo Data"
        variant="warning"
        onConfirm={async () => {
          await onRemoveDemo();
          setShowDemoConfirm(false);
        }}
        onCancel={() => setShowDemoConfirm(false)}
      />
    </div>
  );
};
