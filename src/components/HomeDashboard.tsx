import {
  Baby,
  Cake,
  CalendarDays,
  CheckSquare,
  Files,
  FolderSync,
  GitFork,
  Hourglass,
  Images,
  LayoutGrid,
  Users,
} from 'lucide-react';
import {useEffect, useState} from 'react';
import type {FamilyState, NavTab} from '../types';
import {useBackHandler} from '../utils/backNavigation';
import {warmHomePhotoCache} from '../utils/imageCache';
import {calculateCalendarAge} from '../utils/photoTimeline';
import {isNativeAndroidApk} from '../utils/platform';
import {FamilyTree} from './FamilyTree';

const WELCOME_PHOTO = `${import.meta.env.BASE_URL}assets/aistudio/file_00000000980c92a797c672339ea8b54f_1d9aee2c.png`;
const BIRTH_DATE = new Date(2025, 10, 12); // 12 November 2025

interface HomeDashboardProps {
  state: FamilyState;
  now: Date;
  onSelectTab: (tab: NavTab) => void;
  onOpenDrive: () => void;
  onOpenZayaanGallery: () => void;
  onOpenRearrangePhotos: () => void;
}

export function HomeDashboard({
  state,
  now,
  onSelectTab,
  onOpenDrive,
  onOpenZayaanGallery,
  onOpenRearrangePhotos,
}: HomeDashboardProps) {
  const {years, months, days} = calculateCalendarAge(BIRTH_DATE, now);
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
    },
    {
      id: 'drive',
      label: 'Documents',
      icon: Files,
      onClick: onOpenDrive,
    },
    {
      id: 'family',
      label: 'Family',
      icon: Users,
      onClick: () => onSelectTab('family'),
    },
    {
      id: 'tasks',
      label: 'Tasks',
      icon: CheckSquare,
      onClick: () => onSelectTab('tasks'),
    },
    {
      id: 'calendar',
      label: 'Calendar',
      icon: CalendarDays,
      onClick: () => onSelectTab('calendar'),
    },
    {
      id: 'more',
      label: 'More Menu',
      icon: LayoutGrid,
      onClick: () => onSelectTab('more'),
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[420px] flex-col">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_3px_14px_-6px_rgba(18,24,24,0.2)]">
        <div className="aspect-square w-full overflow-hidden bg-[#f6f1e4]">
          <img
            src={WELCOME_PHOTO}
            alt={`${state.familyName} — Habibullah Zayaan`}
            loading="eager"
            decoding="sync"
            fetchPriority="high"
            className="block h-full w-full object-cover object-top"
            referrerPolicy="no-referrer"
          />
        </div>

        <footer className="relative border-t border-line bg-surface px-10 py-1.5 text-center sm:py-2">
          <h1 className="inline-flex items-center justify-center gap-1 font-display text-[15px] font-bold leading-tight tracking-tight text-ink sm:text-base">
            <Baby className="h-3.5 w-3.5 shrink-0 text-[#c98b2c]" strokeWidth={2.2} />
            <span>Habibullah Zayaan</span>
          </h1>
          <div className="mt-0.5 flex justify-center">
            <div className="inline-grid grid-cols-[auto_auto_auto_auto] items-center gap-x-1 gap-y-0 text-left text-[11px] leading-[1.3] sm:text-xs">
              <Cake className="h-3 w-3 shrink-0 text-ink-soft" strokeWidth={2} />
              <span className="font-medium text-ink-muted">Birth</span>
              <span className="font-semibold text-ink-muted">:</span>
              <span className="font-medium text-ink">12 November 2025</span>

              <Hourglass className="h-3 w-3 shrink-0 text-accent" strokeWidth={2.2} />
              <span className="font-semibold text-accent">Age</span>
              <span className="font-bold text-accent">:</span>
              <span className="font-semibold text-accent tabular-nums">
                {years} Y, {months} M &amp; {days} D
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowTree((prev) => !prev)}
            aria-expanded={showTree}
            aria-label={showTree ? 'Hide family tree' : 'Show family tree'}
            title="Family tree"
            className={`absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-8 w-8 items-center justify-center rounded-xl border transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
              showTree
                ? 'border-accent/45 bg-accent-soft text-accent'
                : 'border-line bg-canvas text-ink-muted hover:border-accent/40 hover:bg-accent-soft/60 hover:text-accent'
            }`}
          >
            <GitFork className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        </footer>
      </div>

      {showTree && (
        <div className="pt-2.5">
          <FamilyTree />
        </div>
      )}

      <section
        aria-label="Quick menus"
        className="mt-3 grid grid-cols-2 gap-2.5 rounded-2xl border border-line bg-surface/70 p-2.5 shadow-2xs"
      >
        {menuItems.map(({id, label, icon: Icon, onClick}) => (
          <button
            key={id}
            type="button"
            onClick={onClick}
            className="group flex min-h-[54px] items-center gap-2.5 rounded-2xl border border-line border-b-[3px] border-b-[#cfd8d6] bg-gradient-to-b from-surface to-[#f4f7f6] px-3 py-2 text-left text-ink shadow-[0_2px_6px_-2px_rgba(18,24,24,0.08)] transition-all duration-100 hover:-translate-y-0.5 hover:border-accent/35 hover:to-[#ecf4f2] active:translate-y-[2px] active:border-b active:shadow-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[58px] sm:gap-3 sm:px-3.5"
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

        <button
          type="button"
          onClick={onOpenRearrangePhotos}
          className="col-span-2 group flex min-h-[50px] items-center gap-2.5 rounded-2xl border border-[#cfa96e] border-b-[3px] border-b-[#b88f50] bg-gradient-to-b from-[#fffdf8] to-[#f8efe0] px-3.5 py-2 text-left text-[#6f4e22] shadow-[0_2px_6px_-2px_rgba(18,24,24,0.08)] transition-all duration-100 hover:-translate-y-0.5 active:translate-y-[2px] active:border-b active:shadow-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
        >
          <span
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#d4a24c]/40 bg-[#fdf3e3] text-[#8a5724]"
            aria-hidden="true"
          >
            <FolderSync className="h-[18px] w-[18px]" strokeWidth={2} />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[13px] font-semibold leading-tight tracking-tight">
              Rearrange Old Zayaan Photos
            </span>
            <span className="block truncate text-[11px] font-normal text-[#8a5724]/85">
              Sort existing photos into Picture › YYYY › MMM-YY › DD-MMM-YY
            </span>
          </span>
        </button>
      </section>
    </div>
  );
}
