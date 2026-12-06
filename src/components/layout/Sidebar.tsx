import React from 'react';
import {
  LayoutDashboard,
  CheckSquare,
  FolderKanban,
  Target,
  Activity,
  CalendarCheck,
  Settings,
  Sparkles,
  Brain,
} from 'lucide-react';
import type { PageId, UserProfile as UserProfileType } from '../../types';
import { UserProfile } from './UserProfile';

interface SidebarProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  user: UserProfileType;
  taskCount?: number;
  projectCount?: number;
}

interface NavItemConfig {
  id: PageId;
  label: string;
  icon: React.ElementType;
  badge?: string | number;
  badgeClass?: string;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activePage,
  onNavigate,
  user,
  taskCount,
  projectCount,
}) => {
  const navItems: NavItemConfig[] = [
    {
      id: 'dashboard',
      label: 'Dashboard',
      icon: LayoutDashboard,
    },
    {
      id: 'tasks',
      label: 'Tasks',
      icon: CheckSquare,
      badge: taskCount ?? 4,
    },
    {
      id: 'projects',
      label: 'Projects',
      icon: FolderKanban,
      badge: projectCount ?? 0,
    },
    {
      id: 'focus',
      label: 'Focus Mode',
      icon: Target,
    },
    {
      id: 'habits',
      label: 'Fitness & Habits',
      icon: Activity,
    },
    {
      id: 'review',
      label: 'Weekly Review',
      icon: CalendarCheck,
    },
    {
      id: 'intelligence',
      label: 'LifeOS Intelligence',
      icon: Brain,
      badge: 'Local AI',
      badgeClass: 'bg-blue-100/80 text-blue-700 font-semibold',
    },
    {
      id: 'settings',
      label: 'Settings',
      icon: Settings,
    },
  ];

  return (
    <aside className="hidden md:flex flex-col w-64 h-screen bg-white border-r border-slate-200/90 select-none shrink-0 sticky top-0">
      {/* Brand Header */}
      <div className="h-16 flex items-center px-5 border-b border-slate-100 gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center shadow-xs">
          <Sparkles className="w-4 h-4" />
        </div>
        <div className="flex flex-col">
          <span className="font-semibold text-slate-900 tracking-tight text-sm leading-tight">
            My Life OS
          </span>
          <span className="text-[10px] text-slate-400 font-medium tracking-wide uppercase">
            Personal Space
          </span>
        </div>
      </div>

      {/* Main Navigation List */}
      <div className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        <div className="px-3 pb-2">
          <span className="text-[11px] font-medium tracking-wider uppercase text-slate-400">
            Workspace
          </span>
        </div>

        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activePage === item.id;

          return (
            <button
              key={item.id}
              onClick={() => onNavigate(item.id)}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors duration-150 text-left ${
                isActive
                  ? 'bg-blue-50/80 text-blue-700 font-semibold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center gap-3">
                <Icon
                  className={`w-4 h-4 transition-colors ${
                    isActive ? 'text-blue-600' : 'text-slate-400'
                  }`}
                />
                <span>{item.label}</span>
              </div>
              {item.badge !== undefined && (
                <span
                  className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium ${
                    item.badgeClass ||
                    (isActive
                      ? 'bg-blue-100 text-blue-700'
                      : 'bg-slate-100 text-slate-500')
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* User & Settings Footer */}
      <div className="p-3">
        <UserProfile
          user={user}
          onNavigate={onNavigate}
          activePage={activePage}
        />
      </div>
    </aside>
  );
};
