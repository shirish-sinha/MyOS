import React, { useState } from 'react';
import {
  Menu,
  X,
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

interface MobileNavProps {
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
}

export const MobileNav: React.FC<MobileNavProps> = ({
  activePage,
  onNavigate,
  user,
  taskCount = 0,
  projectCount = 0,
}) => {
  const [isOpen, setIsOpen] = useState(false);

  const navItems: NavItemConfig[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'tasks', label: 'Tasks', icon: CheckSquare, badge: taskCount ?? 4 },
    { id: 'projects', label: 'Projects', icon: FolderKanban, badge: projectCount ?? 0 },
    { id: 'focus', label: 'Focus Mode', icon: Target },
    { id: 'habits', label: 'Fitness & Habits', icon: Activity },
    { id: 'review', label: 'Weekly Review', icon: CalendarCheck },
    { id: 'intelligence', label: 'LifeOS Intelligence', icon: Brain, badge: 'AI' },
    { id: 'settings', label: 'Settings', icon: Settings },
  ];

  const handleSelect = (id: PageId) => {
    onNavigate(id);
    setIsOpen(false);
  };

  const getPageTitle = (page: PageId) => {
    const item = navItems.find((n) => n.id === page);
    return item ? item.label : 'My Life OS';
  };

  return (
    <div className="md:hidden sticky top-0 z-40 bg-white border-b border-slate-200">
      {/* Mobile Top Header */}
      <div className="flex items-center justify-between px-4 h-14">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div>
            <span className="font-semibold text-slate-900 text-xs block leading-tight">
              My Life OS
            </span>
            <span className="text-[10px] text-slate-500 font-medium">
              {getPageTitle(activePage)}
            </span>
          </div>
        </div>

        <button
          onClick={() => setIsOpen(!isOpen)}
          aria-label={isOpen ? 'Close navigation' : 'Open navigation'}
          className="p-1.5 rounded-md text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
        >
          {isOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* Drawer Overlay */}
      {isOpen && (
        <div
          className="fixed inset-0 bg-slate-900/30 backdrop-blur-xs z-50 md:hidden"
          onClick={() => setIsOpen(false)}
        >
          <div
            className="fixed inset-y-0 left-0 w-3/4 max-w-xs bg-white shadow-xl flex flex-col z-50"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between p-4 border-b border-slate-100">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center">
                  <Sparkles className="w-3.5 h-3.5" />
                </div>
                <span className="font-bold text-slate-900 text-sm">
                  My Life OS
                </span>
              </div>
              <button
                onClick={() => setIsOpen(false)}
                className="p-1 rounded-md text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Navigation links */}
            <div className="flex-1 p-3 space-y-1 overflow-y-auto">
              <div className="px-2 py-1 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
                Menu
              </div>
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activePage === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => handleSelect(item.id)}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-blue-50 text-blue-700 font-semibold'
                        : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon
                        className={`w-4 h-4 ${
                          isActive ? 'text-blue-600' : 'text-slate-400'
                        }`}
                      />
                      <span>{item.label}</span>
                    </div>
                    {item.badge !== undefined && (
                      <span
                        className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                          isActive
                            ? 'bg-blue-100 text-blue-700'
                            : 'bg-slate-100 text-slate-500'
                        }`}
                      >
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            {/* User profile bottom */}
            <div className="p-4 border-t border-slate-100 bg-slate-50/50">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-semibold">
                  {user.initials}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-slate-900 truncate">
                    {user.name}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {user.email}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
