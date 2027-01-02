import {ArrowLeft, Home, Menu} from 'lucide-react';
import type {NavTab} from '../types';

interface BottomNavProps {
  activeTab: NavTab | null;
  canGoBack: boolean;
  missingPermissionsCount?: number;
  onHome: () => void;
  onBack: () => void;
  onMenu: () => void;
}

export function BottomNav({
  activeTab,
  canGoBack,
  missingPermissionsCount = 0,
  onHome,
  onBack,
  onMenu,
}: BottomNavProps) {
  const isHomeActive = activeTab === 'home';
  const isMenuActive = activeTab === 'more';

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-[#edf8f3]/95 backdrop-blur-md shadow-[0_-4px_14px_-6px_rgba(0,122,85,0.16)] pb-safe lg:hidden"
    >
      <div className="mx-auto grid max-w-2xl grid-cols-3 gap-2 px-2.5 py-2">
        <button
          type="button"
          onClick={onBack}
          disabled={!canGoBack}
          aria-label="Go back"
          className="group flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl border border-line bg-surface px-2 py-1.5 text-ink-muted shadow-[0_1px_4px_-2px_rgba(0,122,85,0.1)] transition-all hover:border-accent/45 hover:text-ink active:scale-[0.98] cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.9} />
          <span className="text-[11px] font-medium leading-tight whitespace-nowrap">
            Back
          </span>
        </button>

        <button
          type="button"
          onClick={onHome}
          aria-current={isHomeActive ? 'page' : undefined}
          className={`group flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-1.5 transition-all active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            isHomeActive
              ? 'border-accent/60 bg-accent-soft text-accent shadow-[0_2px_8px_-3px_rgba(0,122,85,0.2)]'
              : 'border-line bg-surface text-ink-muted shadow-[0_1px_4px_-2px_rgba(0,122,85,0.1)] hover:border-accent/45 hover:text-ink'
          }`}
        >
          <Home className="h-[18px] w-[18px]" strokeWidth={isHomeActive ? 2.2 : 1.85} />
          <span
            className={`text-[11px] leading-tight whitespace-nowrap ${
              isHomeActive ? 'font-semibold text-accent' : 'font-medium text-ink-muted'
            }`}
          >
            Home
          </span>
        </button>

        <button
          type="button"
          onClick={onMenu}
          aria-current={isMenuActive ? 'page' : undefined}
          aria-label={
            missingPermissionsCount > 0
              ? `Menu (${missingPermissionsCount} permission${missingPermissionsCount === 1 ? '' : 's'} left)`
              : 'Menu'
          }
          className={`relative group flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-xl border px-2 py-1.5 transition-all active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
            isMenuActive
              ? 'border-accent/60 bg-accent-soft text-accent shadow-[0_2px_8px_-3px_rgba(0,122,85,0.2)]'
              : 'border-line bg-surface text-ink-muted shadow-[0_1px_4px_-2px_rgba(0,122,85,0.1)] hover:border-accent/45 hover:text-ink'
          }`}
        >
          <span className="relative inline-flex">
            <Menu className="h-[18px] w-[18px]" strokeWidth={isMenuActive ? 2.2 : 1.85} />
            {missingPermissionsCount > 0 && (
              <span
                className="absolute -right-1.5 -top-1 h-2.5 w-2.5 rounded-full bg-[#dc2626] ring-2 ring-surface"
                aria-hidden="true"
              />
            )}
          </span>
          <span
            className={`text-[11px] leading-tight whitespace-nowrap ${
              isMenuActive ? 'font-semibold text-accent' : 'font-medium text-ink-muted'
            }`}
          >
            Menu
          </span>
        </button>
      </div>
    </nav>
  );
}
