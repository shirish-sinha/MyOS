import React from 'react';
import { Sidebar } from './Sidebar';
import { MobileNav } from './MobileNav';
import type { PageId, UserProfile } from '../../types';

interface AppLayoutProps {
  children: React.ReactNode;
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  user: UserProfile;
  taskCount?: number;
  projectCount?: number;
}

export const AppLayout: React.FC<AppLayoutProps> = ({
  children,
  activePage,
  onNavigate,
  user,
  taskCount,
  projectCount,
}) => {
  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col md:flex-row text-slate-800">
      {/* Desktop Sidebar */}
      <Sidebar
        activePage={activePage}
        onNavigate={onNavigate}
        user={user}
        taskCount={taskCount}
        projectCount={projectCount}
      />

      {/* Mobile Top Navigation */}
      <MobileNav
        activePage={activePage}
        onNavigate={onNavigate}
        user={user}
        taskCount={taskCount}
        projectCount={projectCount}
      />

      {/* Main Content Viewport */}
      <main className="flex-1 min-w-0 overflow-y-auto">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 md:py-8">
          {children}
        </div>
      </main>
    </div>
  );
};
