import React from 'react';
import { Settings as SettingsIcon } from 'lucide-react';
import type { UserProfile as UserProfileType, PageId } from '../../types';

interface UserProfileProps {
  user: UserProfileType;
  onNavigate: (page: PageId) => void;
  activePage: PageId;
}

export const UserProfile: React.FC<UserProfileProps> = ({
  user,
  onNavigate,
  activePage,
}) => {
  const isSettingsActive = activePage === 'settings';

  return (
    <div className="pt-3 border-t border-slate-200/80">
      <button
        onClick={() => onNavigate('settings')}
        title="Account & Settings"
        className={`w-full flex items-center justify-between p-2 rounded-lg text-left transition-colors duration-150 group ${
          isSettingsActive
            ? 'bg-slate-100/90 text-slate-900 ring-1 ring-slate-200'
            : 'hover:bg-slate-100/70 text-slate-700'
        }`}
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-full bg-slate-900 text-white flex items-center justify-center text-xs font-semibold tracking-wide shrink-0">
            {user.initials}
          </div>
          <div className="truncate">
            <p className="text-xs font-medium text-slate-900 truncate leading-tight">
              {user.name}
            </p>
            <p className="text-[11px] text-slate-500 truncate mt-0.5">
              {user.role}
            </p>
          </div>
        </div>
        <SettingsIcon className={`w-4 h-4 shrink-0 transition-transform ${isSettingsActive ? 'text-blue-600' : 'text-slate-400 group-hover:text-slate-600'}`} />
      </button>
    </div>
  );
};
