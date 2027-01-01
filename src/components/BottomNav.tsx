import {ArrowLeft, Home, Menu} from 'lucide-react';
import type {NavTab} from '../types';

interface BottomNavProps {
  activeTab: NavTab | null;
  canGoBack: boolean;
  onHome: () => void;
  onBack: () => void;
  onMenu: () => void;
}

export function BottomNav({
  activeTab,
  canGoBack,
  onHome,
  onBack,
  onMenu,
}: BottomNavProps) {
  const isHomeActive = activeTab === 'home';
  const isMenuActive = activeTab === 'more';

  return (
    <nav
      aria-label="Primary navigation"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 backdrop-blur-md shadow-[0_-2px_10px_-4px_rgba(18,24,24,0.12)] pb-safe lg:hidden"
    >
      <div className="mx-auto grid h-[54px] max-w-2xl grid-cols-3 items-center px-2">
        <button
          type="button"
          onClick={onHome}
          aria-current={isHomeActive ? 'page' : undefined}
          className="group relative flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
        >
          <span
            className={`relative flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150 ${
              isHomeActive ? 'bg-accent-soft text-accent' : 'text-ink-muted group-hover:text-ink'
            }`}
          >
            <Home className="h-[18px] w-[18px]" strokeWidth={isHomeActive ? 2.25 : 1.8} />
          </span>
          <span
            className={`text-[11px] leading-tight whitespace-nowrap transition-colors duration-150 ${
              isHomeActive ? 'font-semibold text-ink' : 'font-medium text-ink-muted'
            }`}
          >
            Home
          </span>
        </button>

        <button
          type="button"
          onClick={onBack}
          disabled={!canGoBack}
          aria-label="Go back"
          className="group relative flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
        >
          <span className="relative flex h-7 w-12 items-center justify-center rounded-full text-ink-muted transition-colors duration-150 group-hover:text-ink group-active:bg-surface-muted">
            <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={1.9} />
          </span>
          <span className="text-[11px] font-medium leading-tight text-ink-muted whitespace-nowrap">
            Back
          </span>
        </button>

        <button
          type="button"
          onClick={onMenu}
          aria-current={isMenuActive ? 'page' : undefined}
          className="group relative flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-inset"
        >
          <span
            className={`relative flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-150 ${
              isMenuActive ? 'bg-accent-soft text-accent' : 'text-ink-muted group-hover:text-ink'
            }`}
          >
            <Menu className="h-[18px] w-[18px]" strokeWidth={isMenuActive ? 2.25 : 1.8} />
          </span>
          <span
            className={`text-[11px] leading-tight whitespace-nowrap transition-colors duration-150 ${
              isMenuActive ? 'font-semibold text-ink' : 'font-medium text-ink-muted'
            }`}
          >
            Menu
          </span>
        </button>
      </div>
    </nav>
  );
}
