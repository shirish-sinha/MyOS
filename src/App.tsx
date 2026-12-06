import React from 'react';
import { AppLayout } from './components/layout/AppLayout';
import { DashboardPage } from './pages/DashboardPage';
import { TasksPage } from './pages/TasksPage';
import { ProjectsPage } from './pages/ProjectsPage';
import { FocusModePage } from './pages/FocusModePage';
import { HabitsPage } from './pages/HabitsPage';
import { WeeklyReviewPage } from './pages/WeeklyReviewPage';
import { SettingsPage } from './pages/SettingsPage';
import { IntelligencePage } from './pages/IntelligencePage';
import { useNavigation } from './hooks/useNavigation';
import { useDashboardData } from './hooks/useDashboardData';

export const App: React.FC = () => {
  const { activePage, navigateTo } = useNavigation('dashboard');
  const {
    tasks,
    projects,
    focusGoal,
    weeklyProgress,
    user,
    stats,
    hasDemo,
    isUsingFallback,
    migrationStatus,
    runMigration,
    previewLegacyMigration,
    addTask,
    editTask,
    deleteTask,
    toggleTask,
    createProject,
    editProject,
    deleteProject,
    addMilestone,
    toggleMilestone,
    deleteMilestone,
    removeDemo,
    toggleFocus,
    updateFocusGoal,
    updateUserProfile,
    applyAiAction,
    reloadData,
  } = useDashboardData();

  const renderActivePage = () => {
    switch (activePage) {
      case 'dashboard':
        return (
          <DashboardPage
            user={user}
            tasks={tasks}
            projects={projects}
            focusGoal={focusGoal}
            weeklyProgress={weeklyProgress}
            onAddTask={(title, priority) => addTask(title, priority)}
            onToggleTask={toggleTask}
            onToggleFocus={toggleFocus}
            onSaveFocusGoal={updateFocusGoal}
            onClearFocusGoal={() => updateFocusGoal(null)}
            onNavigate={navigateTo}
          />
        );
      case 'tasks':
        return (
          <TasksPage
            tasks={tasks}
            projects={projects}
            hasDemo={hasDemo}
            onToggleTask={toggleTask}
            onAddTask={async (taskData) => {
              await addTask(
                taskData.title!,
                taskData.priority,
                taskData.planFor,
                taskData.dueDate,
                taskData.projectId,
                taskData.projectName,
                taskData.notes,
                taskData.estimatedMinutes
              );
            }}
            onEditTask={editTask}
            onDeleteTask={deleteTask}
            onRemoveDemo={async () => {
              await removeDemo();
            }}
          />
        );
      case 'projects':
        return (
          <ProjectsPage
            projects={projects}
            tasks={tasks}
            hasDemo={hasDemo}
            onCreateProject={async (data) => {
              await createProject(
                data.title!,
                data.category || 'Engineering',
                data.dueDate || 'Ongoing',
                data.description,
                data.status || 'active',
                data.milestones || []
              );
            }}
            onEditProject={editProject}
            onDeleteProject={deleteProject}
            onToggleMilestone={toggleMilestone}
            onAddMilestone={addMilestone}
            onDeleteMilestone={deleteMilestone}
            onToggleTask={toggleTask}
          />
        );
      case 'focus':
        return <FocusModePage goal={focusGoal} />;
      case 'habits':
        return <HabitsPage />;
      case 'review':
        return <WeeklyReviewPage />;
      case 'intelligence':
        return (
          <IntelligencePage
            stats={stats}
            onApplyAction={applyAiAction}
          />
        );
      case 'settings':
        return (
          <SettingsPage
            user={user}
            hasDemo={hasDemo}
            migrationStatus={migrationStatus}
            onRunMigration={runMigration}
            onPreviewLegacyMigration={previewLegacyMigration}
            onRemoveDemo={removeDemo}
            onUpdateUserProfile={updateUserProfile}
            onDataReloaded={reloadData}
          />
        );
      default:
        return (
          <DashboardPage
            user={user}
            tasks={tasks}
            projects={projects}
            focusGoal={focusGoal}
            weeklyProgress={weeklyProgress}
            onAddTask={(title, priority) => addTask(title, priority)}
            onToggleTask={toggleTask}
            onToggleFocus={toggleFocus}
            onSaveFocusGoal={updateFocusGoal}
            onClearFocusGoal={() => updateFocusGoal(null)}
            onNavigate={navigateTo}
          />
        );
    }
  };

  return (
    <AppLayout
      activePage={activePage}
      onNavigate={navigateTo}
      user={user}
      taskCount={tasks.filter((t) => !t.completed).length}
      projectCount={projects.length}
    >
      {migrationStatus.needsMigration && activePage !== 'settings' && (
        <div className="mb-6 p-4 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/40 rounded-xl flex items-center justify-between text-sm text-amber-900 dark:text-amber-200">
          <div className="flex items-center gap-3">
            <span className="p-1.5 bg-amber-100 dark:bg-amber-900/60 rounded-lg text-amber-700 dark:text-amber-300">📦</span>
            <div>
              <p className="font-medium">IndexedDB records ready for MongoDB Migration</p>
              <p className="text-xs text-amber-700/80 dark:text-amber-400/80">
                Migrate your local browser records to make local MongoDB (127.0.0.1:27017) the single source of truth.
              </p>
            </div>
          </div>
          <button
            onClick={() => navigateTo('settings')}
            className="px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-medium transition-colors"
          >
            Review & Migrate
          </button>
        </div>
      )}
      {isUsingFallback && (
        <div className="mb-6 p-3 bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800/40 rounded-xl flex items-center gap-3 text-sm text-red-800 dark:text-red-200">
          <span className="text-red-500">⚠️</span>
          <p className="text-xs">
            <strong>Backend unavailable.</strong> The app is operating in fallback mode. Verify that changes are saved before relying on them.
          </p>
        </div>
      )}
      {renderActivePage()}
    </AppLayout>
  );
};

export default App;
