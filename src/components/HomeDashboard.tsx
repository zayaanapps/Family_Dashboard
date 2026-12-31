import {
  Baby,
  Cake,
  CalendarDays,
  CheckSquare,
  GitFork,
  HardDrive,
  Hourglass,
  Images,
  LayoutGrid,
  Users,
} from 'lucide-react';
import {useState} from 'react';
import type {FamilyState, NavTab} from '../types';
import {calculateCalendarAge} from '../utils/photoTimeline';
import {FamilyTree} from './FamilyTree';

const WELCOME_PHOTO = `${import.meta.env.BASE_URL}assets/aistudio/file_00000000980c92a797c672339ea8b54f_1d9aee2c.png`;
const BIRTH_DATE = new Date(2025, 10, 12); // 12 November 2025

interface HomeDashboardProps {
  state: FamilyState;
  now: Date;
  onSelectTab: (tab: NavTab) => void;
  onOpenDrive: () => void;
  onOpenZayaanGallery: () => void;
}

export function HomeDashboard({
  state,
  now,
  onSelectTab,
  onOpenDrive,
  onOpenZayaanGallery,
}: HomeDashboardProps) {
  const {years, months, days} = calculateCalendarAge(BIRTH_DATE, now);
  const [showTree, setShowTree] = useState(false);

  const menuItems = [
    {
      id: 'gallery',
      label: 'Zayaan Gallery',
      icon: Images,
      onClick: onOpenZayaanGallery,
      cardClass:
        'border-[#c98b2c] border-b-[#9a6516] bg-gradient-to-b from-[#fffaf0] to-[#fdeccb] text-[#5e3d0a] shadow-[0_5px_12px_-3px_rgba(154,101,22,0.28)]',
      iconClass:
        'border-[#b87b1e] border-b-[#87560d] bg-gradient-to-b from-[#f4b952] to-[#d98e20] text-white shadow-[0_2px_4px_rgba(135,86,13,0.3)]',
    },
    {
      id: 'drive',
      label: 'Family Drive',
      icon: HardDrive,
      onClick: onOpenDrive,
      cardClass:
        'border-[#0f766e] border-b-[#0a4f4a] bg-gradient-to-b from-[#f0fbf9] to-[#d4f0ec] text-[#09423e] shadow-[0_5px_12px_-3px_rgba(15,118,110,0.28)]',
      iconClass:
        'border-[#0d625b] border-b-[#073d39] bg-gradient-to-b from-[#1ca397] to-[#0f766e] text-white shadow-[0_2px_4px_rgba(7,61,57,0.3)]',
    },
    {
      id: 'family',
      label: 'Family',
      icon: Users,
      onClick: () => onSelectTab('family'),
      cardClass:
        'border-[#3b5d8c] border-b-[#253d5f] bg-gradient-to-b from-[#f3f7fc] to-[#dbe7f6] text-[#1d3352] shadow-[0_5px_12px_-3px_rgba(37,61,95,0.26)]',
      iconClass:
        'border-[#2f4d78] border-b-[#1e3350] bg-gradient-to-b from-[#557cb0] to-[#345685] text-white shadow-[0_2px_4px_rgba(30,51,80,0.3)]',
    },
    {
      id: 'tasks',
      label: 'Tasks',
      icon: CheckSquare,
      onClick: () => onSelectTab('tasks'),
      cardClass:
        'border-[#2e7d5b] border-b-[#1e543d] bg-gradient-to-b from-[#f2fbf6] to-[#d6f0e3] text-[#174230] shadow-[0_5px_12px_-3px_rgba(30,84,61,0.26)]',
      iconClass:
        'border-[#266b4d] border-b-[#194733] bg-gradient-to-b from-[#45a67b] to-[#2e7d5b] text-white shadow-[0_2px_4px_rgba(25,71,51,0.3)]',
    },
    {
      id: 'calendar',
      label: 'Calendar',
      icon: CalendarDays,
      onClick: () => onSelectTab('calendar'),
      cardClass:
        'border-[#b85d43] border-b-[#873f2b] bg-gradient-to-b from-[#fff5f2] to-[#f8ddd5] text-[#5e291b] shadow-[0_5px_12px_-3px_rgba(135,63,43,0.26)]',
      iconClass:
        'border-[#a34e36] border-b-[#753523] bg-gradient-to-b from-[#de7c61] to-[#b85d43] text-white shadow-[0_2px_4px_rgba(117,53,35,0.3)]',
    },
    {
      id: 'more',
      label: 'More Menu',
      icon: LayoutGrid,
      onClick: () => onSelectTab('more'),
      cardClass:
        'border-[#6b4d78] border-b-[#4a3254] bg-gradient-to-b from-[#f9f4fb] to-[#e9dcf0] text-[#3d2547] shadow-[0_5px_12px_-3px_rgba(74,50,84,0.26)]',
      iconClass:
        'border-[#5b3f68] border-b-[#3b2644] bg-gradient-to-b from-[#8b689b] to-[#654573] text-white shadow-[0_2px_4px_rgba(59,38,68,0.3)]',
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-[420px] flex-col">
      <div className="overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_3px_14px_-6px_rgba(18,24,24,0.2)]">
        <div className="aspect-square w-full overflow-hidden bg-[#f6f1e4]">
          <img
            src={WELCOME_PHOTO}
            alt={`${state.familyName} — Habibullah Zayaan`}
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
        className="grid grid-cols-2 gap-2.5 pt-3 pb-1"
      >
        {menuItems.map(({id, label, icon: Icon, onClick, cardClass, iconClass}) => (
          <button
            key={id}
            type="button"
            onClick={onClick}
            className={`group flex min-h-[54px] items-center gap-2.5 rounded-2xl border-2 border-b-[5px] px-3 py-2 text-left transition-all duration-100 hover:-translate-y-0.5 active:translate-y-[3px] active:border-b-2 active:shadow-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[60px] sm:gap-3 sm:px-3.5 ${cardClass}`}
          >
            <span
              className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-b-[3px] transition-transform duration-100 group-hover:scale-105 sm:h-10 sm:w-10 ${iconClass}`}
              aria-hidden="true"
            >
              <Icon className="h-5 w-5" strokeWidth={2.3} />
            </span>
            <span className="min-w-0 flex-1 text-[13px] font-bold leading-tight tracking-tight sm:text-sm">
              {label}
            </span>
          </button>
        ))}
      </section>
    </div>
  );
}
