import {HardDrive, Images, LayoutGrid, Users} from 'lucide-react';
import type {FamilyState, NavTab} from '../types';

const WELCOME_PHOTO = `${import.meta.env.BASE_URL}assets/aistudio/file_00000000980c92a797c672339ea8b54f_1d9aee2c.png`;
const BIRTH_DATE = new Date(2025, 10, 12); // 12 November 2025

interface HomeDashboardProps {
  state: FamilyState;
  now: Date;
  onSelectTab: (tab: NavTab) => void;
  onOpenDrive: () => void;
  onOpenZayaanGallery: () => void;
}

function calculateAge(
  birthDate: Date,
  currentDate: Date,
): {years: number; months: number; days: number} {
  const start = new Date(
    birthDate.getFullYear(),
    birthDate.getMonth(),
    birthDate.getDate(),
  );
  const end = new Date(
    currentDate.getFullYear(),
    currentDate.getMonth(),
    currentDate.getDate(),
  );

  if (end <= start) {
    return {years: 0, months: 0, days: 0};
  }

  let years = end.getFullYear() - start.getFullYear();
  let months = end.getMonth() - start.getMonth();
  let days = end.getDate() - start.getDate();

  if (days < 0) {
    const prevMonthDays = new Date(end.getFullYear(), end.getMonth(), 0).getDate();
    days += prevMonthDays;
    months -= 1;
  }

  if (months < 0) {
    months += 12;
    years -= 1;
  }

  return {years, months, days};
}

export function HomeDashboard({
  state,
  now,
  onSelectTab,
  onOpenDrive,
  onOpenZayaanGallery,
}: HomeDashboardProps) {
  const {years, months, days} = calculateAge(BIRTH_DATE, now);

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
    <div className="-mx-2.5 -mt-2 flex flex-col sm:mx-auto sm:mt-0 sm:max-w-lg">
      <div className="w-full overflow-hidden bg-[#f6f1e4] sm:rounded-t-2xl sm:border sm:border-b-0 sm:border-line">
        <img
          src={WELCOME_PHOTO}
          alt={`${state.familyName} — Habibullah Zayaan`}
          className="block h-auto w-full object-contain object-top"
          referrerPolicy="no-referrer"
        />
      </div>

      <footer className="border-t border-b border-line bg-surface px-4 py-2.5 text-center sm:rounded-b-2xl sm:border sm:py-3">
        <h1 className="font-display text-lg font-bold tracking-tight text-ink sm:text-xl">
          Habibullah Zayaan
        </h1>
        <div className="mt-1 inline-grid grid-cols-[auto_auto_auto] items-baseline gap-x-1.5 gap-y-0.5 text-left text-xs sm:text-sm">
          <span className="font-medium text-ink-muted">Birth</span>
          <span className="font-semibold text-ink-muted">:</span>
          <span className="font-medium text-ink">12 November 2025</span>

          <span className="font-semibold text-accent">Age</span>
          <span className="font-bold text-accent">:</span>
          <span className="font-semibold text-accent tabular-nums">
            {years} Y, {months} M &amp; {days} D
          </span>
        </div>
      </footer>

      <section
        aria-label="Quick menus"
        className="grid grid-cols-2 gap-2.5 px-3 pt-3 pb-1 sm:px-0 sm:pt-3.5"
      >
        {menuItems.map(({id, label, icon: Icon, onClick, cardClass, iconClass}) => (
          <button
            key={id}
            type="button"
            onClick={onClick}
            className={`group flex min-h-[62px] items-center gap-2.5 rounded-2xl border-2 border-b-[5px] px-3 py-2.5 text-left transition-all duration-100 hover:-translate-y-0.5 active:translate-y-[3px] active:border-b-2 active:shadow-none cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[68px] sm:gap-3 sm:px-3.5 ${cardClass}`}
          >
            <span
              className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-b-[3px] transition-transform duration-100 group-hover:scale-105 sm:h-11 sm:w-11 ${iconClass}`}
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
