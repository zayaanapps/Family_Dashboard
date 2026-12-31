import {CalendarDays, CheckSquare, Home, Menu, Users} from 'lucide-react';
import type {NavTab} from '../types';
import {PWAInstallButton} from './PWAInstallButton';

interface SideNavProps {
  activeTab: NavTab;
  familyName: string;
  pendingCount: number;
  onSelect: (tab: NavTab) => void;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  icon: typeof Home;
}> = [
  {id: 'home', label: 'Home', icon: Home},
  {id: 'family', label: 'Family', icon: Users},
  {id: 'tasks', label: 'Tasks', icon: CheckSquare},
  {id: 'calendar', label: 'Calendar', icon: CalendarDays},
  {id: 'more', label: 'More', icon: Menu},
];

export function SideNav({activeTab, familyName, pendingCount, onSelect}: SideNavProps) {
  return (
    <aside className="hidden lg:flex lg:w-56 lg:shrink-0 lg:flex-col lg:border-r lg:border-line lg:bg-surface lg:sticky lg:top-0 lg:h-dvh">
      <div className="flex h-14 items-center gap-2.5 border-b border-line-subtle px-4">
        <img
          src={`${import.meta.env.BASE_URL}pwa-192x192.png`}
          alt="Family Dashboard"
          className="h-7 w-7 shrink-0 rounded-lg"
          referrerPolicy="no-referrer"
        />
        <span className="truncate font-display text-sm font-semibold tracking-tight text-ink">
          {familyName}
        </span>
      </div>

      <nav aria-label="Primary navigation" className="flex-1 space-y-0.5 p-2.5">
        {NAV_ITEMS.map(({id, label, icon: Icon}) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(id)}
              aria-current={isActive ? 'page' : undefined}
              className={`flex w-full min-h-[42px] items-center justify-between rounded-xl px-3 text-sm transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                isActive
                  ? 'bg-accent-soft font-semibold text-accent'
                  : 'font-medium text-ink-muted hover:bg-surface-muted hover:text-ink'
              }`}
            >
              <span className="flex items-center gap-2.5 whitespace-nowrap">
                <Icon className="h-[18px] w-[18px] shrink-0" strokeWidth={isActive ? 2.2 : 1.8} />
                <span>{label}</span>
              </span>
              {id === 'tasks' && pendingCount > 0 && (
                <span className="text-xs font-medium text-ink-muted tabular-nums">
                  {pendingCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-line-subtle p-3">
        <PWAInstallButton variant="row" />
        <p className="mt-2 px-1 text-[11px] text-ink-soft">Family &amp; Life</p>
      </div>
    </aside>
  );
}
