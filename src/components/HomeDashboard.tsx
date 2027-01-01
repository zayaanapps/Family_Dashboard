import {
  CalendarDays,
  CheckSquare,
  Files,
  GitFork,
  Images,
  LayoutGrid,
  Users,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import type {FamilyState, NavTab} from '../types';
import {useBackHandler} from '../utils/backNavigation';
import {warmHomePhotoCache} from '../utils/imageCache';
import {isNativeAndroidApk} from '../utils/platform';
import {FamilyTree} from './FamilyTree';

const WELCOME_PHOTO = `${import.meta.env.BASE_URL}assets/aistudio/file_00000000980c92a797c672339ea8b54f_1d9aee2c.png`;

interface HomeDashboardProps {
  state: FamilyState;
  now: Date;
  onSelectTab: (tab: NavTab) => void;
  onOpenDrive: () => void;
  onOpenZayaanGallery: () => void;
}

export function HomeDashboard({
  state,
  onSelectTab,
  onOpenDrive,
  onOpenZayaanGallery,
}: HomeDashboardProps) {
  const [showTree, setShowTree] = useState(false);

  useEffect(() => {
    if (!isNativeAndroidApk()) {
      void warmHomePhotoCache(WELCOME_PHOTO);
    }
  }, []);

  useBackHandler(showTree, () => {
    setShowTree(false);
    return true;
  });

  const menuItems = [
    {
      id: 'gallery',
      label: 'Zayaan Gallery',
      icon: Images,
      onClick: onOpenZayaanGallery,
      active: false,
    },
    {
      id: 'drive',
      label: 'Documents',
      icon: Files,
      onClick: onOpenDrive,
      active: false,
    },
    {
      id: 'family',
      label: 'Family',
      icon: Users,
      onClick: () => onSelectTab('family'),
      active: false,
    },
    {
      id: 'tree',
      label: 'Family Tree',
      icon: GitFork,
      onClick: () => setShowTree((prev) => !prev),
      active: showTree,
    },
    {
      id: 'tasks',
      label: 'Tasks',
      icon: CheckSquare,
      onClick: () => onSelectTab('tasks'),
      active: false,
    },
    {
      id: 'calendar',
      label: 'Calendar',
      icon: CalendarDays,
      onClick: () => onSelectTab('calendar'),
      active: false,
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[430px] flex-col">
      <div className="overflow-hidden rounded-[20px] border border-line border-t-[4px] border-t-accent bg-surface shadow-[0_8px_24px_-12px_rgba(0,122,85,0.22)]">
        <div className="flex items-center justify-between gap-2.5 border-b border-line-subtle px-3.5 py-2.5">
          <h2 className="truncate font-display text-[15px] font-bold tracking-tight text-ink sm:text-base">
            Welcome to {state.familyName}!
          </h2>
          <button
            type="button"
            onClick={() => onSelectTab('more')}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-line bg-accent-soft/80 px-2.5 py-1.5 text-xs font-semibold text-accent shadow-[0_1px_4px_-2px_rgba(0,122,85,0.16)] transition-colors hover:border-accent/45 hover:bg-accent-soft cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <LayoutGrid className="h-3.5 w-3.5" strokeWidth={2.2} />
            <span>Tools</span>
          </button>
        </div>

        <div className="space-y-3 p-3">
          <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_3px_12px_-6px_rgba(0,122,85,0.18)]">
            <div className="relative aspect-square w-full overflow-hidden bg-[#f6f1e4]">
              <img
                src={WELCOME_PHOTO}
                alt={`${state.familyName} — Habibullah Zayaan`}
                loading="eager"
                decoding="sync"
                fetchPriority="high"
                className="block h-full w-full object-cover object-top"
                referrerPolicy="no-referrer"
              />
              <div className="pointer-events-none absolute bottom-2 right-2.5 text-right select-none">
                <h1 className="font-display text-[12px] font-semibold leading-tight tracking-wide text-white/65 [text-shadow:0_1px_2px_rgba(0,0,0,0.3)] sm:text-[13px]">
                  Habibullah Zayaan
                </h1>
                <p className="text-[9.5px] font-medium leading-tight tracking-wider text-white/55 [text-shadow:0_1px_2px_rgba(0,0,0,0.3)] sm:text-[10px]">
                  12 November 2025
                </p>
              </div>
            </div>
          </div>

          <section
            aria-label="Quick menus"
            className="rounded-2xl border border-line bg-[#f4fbf7] p-2.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)]"
          >
            <div className="grid grid-cols-2 gap-2">
              {menuItems.map(({id, label, icon: Icon, onClick, active}) => (
                <button
                  key={id}
                  type="button"
                  onClick={onClick}
                  aria-pressed={id === 'tree' ? active : undefined}
                  className={`group flex min-h-[54px] items-center gap-2.5 rounded-xl border px-2.5 py-2 text-left transition-all duration-150 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[56px] sm:px-3 ${
                    active
                      ? 'border-accent bg-accent text-white shadow-[0_6px_14px_-6px_rgba(0,122,85,0.45)]'
                      : 'border-line bg-surface text-ink shadow-[0_2px_6px_-3px_rgba(0,122,85,0.14)] hover:border-accent/45 hover:bg-[#fbfffd]'
                  }`}
                >
                  <span
                    className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-transform duration-150 group-hover:scale-105 ${
                      active
                        ? 'border-white/25 bg-white/15 text-white'
                        : 'border-line bg-accent-soft text-accent'
                    }`}
                    aria-hidden="true"
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
                  </span>
                  <span className="min-w-0 flex-1 text-[13px] font-semibold leading-tight tracking-tight sm:text-[13.5px]">
                    {label}
                  </span>
                </button>
              ))}
            </div>
          </section>

          {showTree && (
            <div className="pt-0.5">
              <FamilyTree />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
