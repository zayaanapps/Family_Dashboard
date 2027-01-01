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
      fullWidth: false,
    },
    {
      id: 'drive',
      label: 'Documents',
      icon: Files,
      onClick: onOpenDrive,
      active: false,
      fullWidth: false,
    },
    {
      id: 'family',
      label: 'Family',
      icon: Users,
      onClick: () => onSelectTab('family'),
      active: false,
      fullWidth: false,
    },
    {
      id: 'tree',
      label: 'Family Tree',
      icon: GitFork,
      onClick: () => setShowTree((prev) => !prev),
      active: showTree,
      fullWidth: false,
    },
    {
      id: 'tasks',
      label: 'Tasks',
      icon: CheckSquare,
      onClick: () => onSelectTab('tasks'),
      active: false,
      fullWidth: false,
    },
    {
      id: 'calendar',
      label: 'Calendar',
      icon: CalendarDays,
      onClick: () => onSelectTab('calendar'),
      active: false,
      fullWidth: false,
    },
    {
      id: 'more',
      label: 'More Menu',
      icon: LayoutGrid,
      onClick: () => onSelectTab('more'),
      active: false,
      fullWidth: true,
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[420px] flex-col">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_3px_14px_-6px_rgba(18,24,24,0.2)]">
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
        className="mt-3 grid grid-cols-2 gap-2.5 rounded-2xl border border-line bg-surface/70 p-2.5 shadow-2xs"
      >
        {menuItems.map(({id, label, icon: Icon, onClick, active, fullWidth}) => (
          <button
            key={id}
            type="button"
            onClick={onClick}
            aria-pressed={id === 'tree' ? active : undefined}
            className={`group flex min-h-[54px] items-center gap-2.5 rounded-2xl border border-b-[3px] px-3 py-2 text-left text-ink shadow-[0_2px_6px_-2px_rgba(18,24,24,0.08)] transition-all duration-100 hover:-translate-y-0.5 active:translate-y-[2px] active:border-b active:shadow-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[58px] sm:gap-3 sm:px-3.5 ${
              fullWidth ? 'col-span-2' : ''
            } ${
              active
                ? 'border-accent/45 border-b-accent/60 bg-gradient-to-b from-accent-soft to-[#d8ece8]'
                : 'border-line border-b-[#cfd8d6] bg-gradient-to-b from-surface to-[#f4f7f6] hover:border-accent/35 hover:to-[#ecf4f2]'
            }`}
          >
            <span
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-accent/20 border-b-2 border-b-accent/30 bg-gradient-to-b from-[#f1faf8] to-[#e1f1ee] text-accent transition-transform duration-100 group-hover:scale-105 sm:h-10 sm:w-10"
              aria-hidden="true"
            >
              <Icon className="h-[18px] w-[18px]" strokeWidth={2} />
            </span>
            <span className="min-w-0 flex-1 text-[13px] font-semibold leading-tight tracking-tight sm:text-sm">
              {label}
            </span>
          </button>
        ))}
      </section>

      {showTree && (
        <div className="pt-2.5">
          <FamilyTree />
        </div>
      )}
    </div>
  );
}
