import {CalendarDays, CheckSquare, Home, Menu, Users} from 'lucide-react';
import type {NavTab} from '../types';

interface BottomNavProps {
  activeTab: NavTab | null;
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

export function BottomNav({activeTab, pendingCount, onSelect}: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="mx-auto mt-2 mb-3 w-[calc(100%-1.5rem)] max-w-2xl rounded-2xl border border-line bg-surface px-1 pb-safe lg:hidden"
    >
      <div className="mx-auto grid h-[52px] max-w-2xl grid-cols-5 items-center px-1">
        {NAV_ITEMS.map(({id, label, icon: Icon}) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelect(id)}
              aria-current={isActive ? 'page' : undefined}
              className="group relative flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
            >
              <span
                className={`relative flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150 ${
                  isActive ? 'bg-accent-soft text-accent' : 'text-ink-muted group-hover:text-ink'
                }`}
              >
                <Icon className="h-[18px] w-[18px]" strokeWidth={isActive ? 2.25 : 1.8} />
                {id === 'tasks' && pendingCount > 0 && !isActive && (
                  <span
                    className="absolute right-2.5 top-1 flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-accent px-1 text-[9px] font-semibold leading-none text-white tabular-nums"
                    aria-label={`${pendingCount} pending`}
                  >
                    {pendingCount}
                  </span>
                )}
              </span>
              <span
                className={`text-[11px] leading-tight whitespace-nowrap transition-colors duration-150 ${
                  isActive ? 'font-semibold text-ink' : 'font-medium text-ink-muted'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
