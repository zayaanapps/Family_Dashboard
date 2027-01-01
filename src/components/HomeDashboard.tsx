import {
  ChevronRight,
  Files,
  Images,
  LayoutGrid,
} from 'lucide-react';
import {useEffect} from 'react';
import type {FamilyState, NavTab} from '../types';
import {warmHomePhotoCache} from '../utils/imageCache';
import {isNativeAndroidApk} from '../utils/platform';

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
  useEffect(() => {
    if (!isNativeAndroidApk()) {
      void warmHomePhotoCache(WELCOME_PHOTO);
    }
  }, []);

  const menuItems = [
    {
      id: 'gallery',
      label: 'Zayaan Gallery',
      desc: 'Photo timeline across folders',
      icon: Images,
      onClick: onOpenZayaanGallery,
    },
    {
      id: 'drive',
      label: 'Documents',
      desc: 'PDFs, records & shared files',
      icon: Files,
      onClick: onOpenDrive,
    },
    {
      id: 'more',
      label: 'More',
      desc: 'Family, tasks, prayer & tools',
      icon: LayoutGrid,
      onClick: () => onSelectTab('more'),
    },
  ];

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col lg:mx-auto lg:max-w-[430px] lg:flex-none">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[18px] border border-line border-t-[4px] border-t-accent bg-surface shadow-[0_8px_24px_-12px_rgba(0,122,85,0.22)] lg:rounded-[20px]">
        <div className="shrink-0 border-b border-line-subtle px-3.5 py-2.5 text-center">
          <h2 className="truncate font-display text-[15px] font-bold tracking-tight text-ink sm:text-base">
            Welcome to {state.familyName}!
          </h2>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-2.5 p-2.5 sm:gap-3 sm:p-3">
          <div className="relative min-h-[180px] w-full flex-1 overflow-hidden rounded-2xl border border-line bg-[#f6f1e4] shadow-[0_3px_12px_-6px_rgba(0,122,85,0.18)] lg:aspect-square lg:flex-none">
            <img
              src={WELCOME_PHOTO}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover object-center blur-2xl opacity-85 select-none"
              referrerPolicy="no-referrer"
            />
            <img
              src={WELCOME_PHOTO}
              alt={`${state.familyName} — Habibullah Zayaan`}
              loading="eager"
              decoding="sync"
              fetchPriority="high"
              className="relative z-10 block h-full w-full object-contain object-center"
              referrerPolicy="no-referrer"
            />
            <div className="pointer-events-none absolute bottom-2 right-2.5 z-20 text-right select-none">
              <h1 className="font-display text-[12px] font-semibold leading-tight tracking-wide text-white/75 [text-shadow:0_1px_3px_rgba(0,0,0,0.4)] sm:text-[13px]">
                Habibullah Zayaan
              </h1>
              <p className="text-[9.5px] font-medium leading-tight tracking-wider text-white/65 [text-shadow:0_1px_3px_rgba(0,0,0,0.4)] sm:text-[10px]">
                12 November 2025
              </p>
            </div>
          </div>

          <section
            aria-label="Quick menus"
            className="shrink-0 divide-y divide-line-subtle overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_2px_10px_-5px_rgba(0,122,85,0.14)]"
          >
            {menuItems.map(({id, label, desc, icon: Icon, onClick}) => (
              <button
                key={id}
                type="button"
                onClick={onClick}
                className="group flex min-h-[54px] w-full items-center gap-3 px-3.5 py-2 text-left text-ink transition-colors duration-150 hover:bg-[#f4fbf7] active:bg-accent-soft/60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent sm:min-h-[56px] sm:py-2.5"
              >
                <span
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-accent-soft text-accent transition-transform duration-150 group-hover:scale-105"
                  aria-hidden="true"
                >
                  <Icon className="h-[18px] w-[18px]" strokeWidth={2.2} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-display text-[14px] font-bold leading-tight tracking-tight text-ink">
                    {label}
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] leading-tight text-ink-muted">
                    {desc}
                  </div>
                </div>
                <ChevronRight
                  className="h-4 w-4 shrink-0 text-ink-soft transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-accent"
                  strokeWidth={2.2}
                  aria-hidden="true"
                />
              </button>
            ))}
          </section>
        </div>
      </div>
    </div>
  );
}
