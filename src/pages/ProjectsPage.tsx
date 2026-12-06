import React, { useState } from 'react';
import {
  Plus,
  Calendar,
  CheckCircle2,
  Edit2,
  Trash2,
  FolderKanban,
  ChevronDown,
  ChevronUp,
  Check,
} from 'lucide-react';
import { PageHeader } from '../components/common/PageHeader';
import { Card } from '../components/common/Card';
import { Badge } from '../components/common/Badge';
import { ProjectModal } from '../components/projects/ProjectModal';
import { ConfirmDialog } from '../components/common/ConfirmDialog';
import type { Project, Task, ProjectMilestone } from '../types';

interface ProjectsPageProps {
  projects: Project[];
  tasks: Task[];
  hasDemo: boolean;
  onCreateProject: (projectData: Partial<Project>) => Promise<void>;
  onEditProject: (id: string, updates: Partial<Project>) => Promise<void>;
  onDeleteProject: (id: string) => Promise<void>;
  onToggleMilestone: (projectId: string, milestoneId: string) => Promise<void>;
  onAddMilestone: (projectId: string, title: string, dueDate?: string) => Promise<void>;
  onDeleteMilestone: (projectId: string, milestoneId: string) => Promise<void>;
  onToggleTask: (id: string) => Promise<void>;
}

export const ProjectsPage: React.FC<ProjectsPageProps> = ({
  projects,
  tasks,
  onCreateProject,
  onEditProject,
  onDeleteProject,
  onToggleMilestone,
  onAddMilestone,
  onDeleteMilestone,
  onToggleTask,
}) => {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [projectToDelete, setProjectToDelete] = useState<Project | null>(null);
  const [expandedProjects, setExpandedProjects] = useState<Record<string, boolean>>({});
  const [newMilestoneInput, setNewMilestoneInput] = useState<Record<string, string>>({});

  const toggleExpand = (id: string) => {
    setExpandedProjects((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleOpenCreate = () => {
    setEditingProject(null);
    setIsModalOpen(true);
  };

  const handleOpenEdit = (project: Project, e: React.MouseEvent) => {
    e.stopPropagation();
    setEditingProject(project);
    setIsModalOpen(true);
  };

  const handleOpenDelete = (project: Project, e: React.MouseEvent) => {
    e.stopPropagation();
    setProjectToDelete(project);
  };

  const handleConfirmDelete = async () => {
    if (projectToDelete) {
      await onDeleteProject(projectToDelete.id);
      setProjectToDelete(null);
    }
  };

  const handleSaveModal = async (data: Partial<Project>) => {
    if (editingProject) {
      await onEditProject(editingProject.id, data);
    } else {
      await onCreateProject(data);
    }
  };

  const handleAddMilestoneInline = async (projectId: string) => {
    const title = newMilestoneInput[projectId]?.trim();
    if (!title) return;
    await onAddMilestone(projectId, title);
    setNewMilestoneInput((prev) => ({ ...prev, [projectId]: '' }));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="High-level milestones, strategic initiatives, and project-linked execution."
        badge={
          <Badge variant="accent">
            {projects.filter((p) => p.status === 'active').length} Active
          </Badge>
        }
        action={
          <button
            type="button"
            onClick={handleOpenCreate}
            className="inline-flex items-center gap-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium px-3.5 py-2 rounded-lg transition-colors shadow-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Create Project</span>
          </button>
        }
      />

      {projects.length === 0 ? (
        <Card className="text-center py-12 text-slate-400 text-xs">
          <FolderKanban className="w-10 h-10 mx-auto text-slate-300 mb-2" />
          <p className="font-semibold text-slate-700">No projects yet.</p>
          <p className="mt-1">Click &ldquo;Create Project&rdquo; above to organize your initiatives.</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {projects.map((proj) => {
            const linkedTasks = tasks.filter((t) => t.projectId === proj.id);
            const isExpanded = !!expandedProjects[proj.id];

            return (
              <div
                key={proj.id}
                className="bg-white rounded-xl border border-slate-200/90 shadow-[0_1px_3px_0_rgba(0,0,0,0.03)] hover:shadow-[0_2px_6px_0_rgba(0,0,0,0.04)] transition-all overflow-hidden flex flex-col justify-between"
              >
                <div className="p-5 space-y-3.5">
                  {/* Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-semibold text-blue-700 bg-blue-50 px-2 py-0.5 rounded-full border border-blue-200/60 uppercase tracking-wider">
                          {proj.category}
                        </span>
                        <span
                          className={`text-[10px] font-medium px-2 py-0.5 rounded-full capitalize ${
                            proj.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : proj.status === 'completed'
                              ? 'bg-slate-100 text-slate-600'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {proj.status}
                        </span>
                        {proj.isDemo && (
                          <span className="text-[9px] font-bold bg-amber-100 text-amber-800 px-1.5 py-0.2 rounded uppercase">
                            Demo
                          </span>
                        )}
                      </div>

                      <h3 className="text-sm font-bold text-slate-900 mt-2 tracking-tight">
                        {proj.title}
                      </h3>
                      {proj.description && (
                        <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                          {proj.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => handleOpenEdit(proj, e)}
                        title="Edit project"
                        className="p-1.5 rounded-md text-slate-400 hover:text-blue-600 hover:bg-slate-100 transition-colors"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={(e) => handleOpenDelete(proj, e)}
                        title="Delete project"
                        className="p-1.5 rounded-md text-slate-400 hover:text-rose-600 hover:bg-slate-100 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Metadata Row */}
                  <div className="flex items-center justify-between text-xs text-slate-500 pt-1">
                    <span className="flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-slate-400" />
                      Target: {proj.dueDate}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                      {linkedTasks.filter((t) => t.completed).length}/{linkedTasks.length} tasks done
                    </span>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-xs font-semibold text-slate-700">
                      <span>Progress</span>
                      <span>{proj.progress}%</span>
                    </div>
                    <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          proj.progress === 100 ? 'bg-emerald-500' : 'bg-blue-600'
                        }`}
                        style={{ width: `${proj.progress}%` }}
                      />
                    </div>
                  </div>

                  {/* Milestones Preview / Accordion */}
                  <div className="pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => toggleExpand(proj.id)}
                      className="w-full flex items-center justify-between text-xs font-semibold text-slate-700 hover:text-slate-900 transition-colors py-1"
                    >
                      <span>
                        Milestones & Tasks ({proj.milestones?.length || 0} milestones, {linkedTasks.length} tasks)
                      </span>
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      )}
                    </button>

                    {isExpanded && (
                      <div className="mt-3 space-y-3 pt-2 text-xs">
                        {/* Milestones list */}
                        <div>
                          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                            Milestones
                          </div>
                          {proj.milestones && proj.milestones.length > 0 ? (
                            <div className="space-y-1.5">
                              {proj.milestones.map((m: ProjectMilestone) => (
                                <div
                                  key={m.id}
                                  className="flex items-center justify-between p-2 rounded-lg bg-slate-50 border border-slate-100"
                                >
                                  <label className="flex items-center gap-2 cursor-pointer min-w-0 pr-2">
                                    <input
                                      type="checkbox"
                                      checked={m.completed}
                                      onChange={() => onToggleMilestone(proj.id, m.id)}
                                      className="rounded text-blue-600 focus:ring-blue-500 border-slate-300 w-3.5 h-3.5 cursor-pointer"
                                    />
                                    <span className={`truncate text-xs ${m.completed ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                                      {m.title}
                                    </span>
                                    {m.dueDate && (
                                      <span className="text-[10px] text-slate-400">({m.dueDate})</span>
                                    )}
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => onDeleteMilestone(proj.id, m.id)}
                                    className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-400 italic">No milestones defined yet.</p>
                          )}

                          {/* Add milestone inline */}
                          <div className="flex gap-2 mt-2">
                            <input
                              type="text"
                              value={newMilestoneInput[proj.id] || ''}
                              onChange={(e) =>
                                setNewMilestoneInput({ ...newMilestoneInput, [proj.id]: e.target.value })
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleAddMilestoneInline(proj.id);
                                }
                              }}
                              placeholder="Add milestone title..."
                              className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1 text-xs text-slate-900 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
                            />
                            <button
                              type="button"
                              onClick={() => handleAddMilestoneInline(proj.id)}
                              className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-medium transition-colors"
                            >
                              Add
                            </button>
                          </div>
                        </div>

                        {/* Linked tasks */}
                        <div className="pt-2 border-t border-slate-100">
                          <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                            Linked Tasks
                          </div>
                          {linkedTasks.length > 0 ? (
                            <div className="space-y-1">
                              {linkedTasks.map((task) => (
                                <div
                                  key={task.id}
                                  onClick={() => onToggleTask(task.id)}
                                  className="flex items-center justify-between p-1.5 rounded hover:bg-slate-50 cursor-pointer"
                                >
                                  <div className="flex items-center gap-2 min-w-0 pr-2">
                                    <div
                                      className={`w-3.5 h-3.5 rounded border flex items-center justify-center shrink-0 ${
                                        task.completed
                                          ? 'bg-emerald-500 border-emerald-500 text-white'
                                          : 'border-slate-300'
                                      }`}
                                    >
                                      {task.completed && <Check className="w-2.5 h-2.5 stroke-[3]" />}
                                    </div>
                                    <span className={`text-xs truncate ${task.completed ? 'line-through text-slate-400' : 'text-slate-800'}`}>
                                      {task.title}
                                    </span>
                                  </div>
                                  <span className="text-[10px] text-slate-400 shrink-0">
                                    {task.dueDate || task.planFor || 'No date'}
                                  </span>
                                </div>
                              ))}
                            </div>
                          ) : (
                            <p className="text-[11px] text-slate-400 italic">No tasks linked to this project.</p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Project Modal */}
      <ProjectModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        onSave={handleSaveModal}
        initialProject={editingProject}
      />

      {/* Confirm Delete Project Dialog */}
      <ConfirmDialog
        isOpen={!!projectToDelete}
        title="Delete Project"
        message={`Are you sure you want to permanently delete "${projectToDelete?.title}"? Linked tasks will be unlinked but will NOT be deleted.`}
        confirmLabel="Delete Project"
        variant="danger"
        onConfirm={handleConfirmDelete}
        onCancel={() => setProjectToDelete(null)}
      />
    </div>
  );
};
