import {
  CalendarDays,
  CalendarHeart,
  CheckSquare,
  ChevronRight,
  Clock,
  HardDrive,
  Images,
  Megaphone,
  MoonStar,
  ShoppingBasket,
} from 'lucide-react';
import {getNextPrayer} from '../data/seed';
import {computeEventTiming} from '../hooks/useFamilyState';
import type {FamilyState, NavTab, QuickModule} from '../types';

const EMBLEM_IMAGE = `${import.meta.env.BASE_URL}assets/aistudio/file_000000007c1c92a7b58cbf0cde19901f_81ec8947.png`;
const WELCOME_PHOTO = `${import.meta.env.BASE_URL}assets/aistudio/file_00000000980c92a797c672339ea8b54f_1d9aee2c.png`;

interface HomeDashboardProps {
  state: FamilyState;
  now: Date;
  onSelectTab: (tab: NavTab) => void;
  onOpenModule: (module: QuickModule) => void;
  onOpenDrive: () => void;
  onOpenZayaanGallery: () => void;
}

function getGreeting(now: Date): string {
  const hour = now.getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function HomeDashboard({
  state,
  now,
  onSelectTab,
  onOpenModule,
  onOpenDrive,
  onOpenZayaanGallery,
}: HomeDashboardProps) {
  const activeMember =
    state.members.find((m) => m.id === state.activeMemberId) ?? state.members[0];
  const pendingTasks = state.tasks.filter((t) => !t.completed);
  const upcomingEvents = state.events
    .map((e) => ({
      ...e,
      ...computeEventTiming(e.dateIso, e.dayOffset, e.dayLabel),
    }))
    .filter((e) => e.dayOffset >= 0)
    .sort((a, b) => a.dayOffset - b.dayOffset);
  const shoppingLeft = state.shopping.filter((s) => !s.checked).length;
  const nextEvent = upcomingEvents[0];
  const nextPrayer = getNextPrayer(now);
  const greeting = getGreeting(now);

  const dateLine = now.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });

  const quickItems: Array<{
    id: QuickModule;
    label: string;
    meta: string;
    icon: typeof MoonStar;
    iconClass: string;
  }> = [
    {
      id: 'prayer',
      label: 'Prayer',
      meta: nextPrayer.prayer.time,
      icon: MoonStar,
      iconClass: 'bg-[#e6f2f0] text-[#0f766e]',
    },
    {
      id: 'tasks',
      label: 'Tasks',
      meta: pendingTasks.length > 0 ? `${pendingTasks.length} open` : 'None',
      icon: CheckSquare,
      iconClass: 'bg-[#e9eef6] text-[#2f5282]',
    },
    {
      id: 'calendar',
      label: 'Calendar',
      meta: nextEvent ? nextEvent.dayLabel : 'Empty',
      icon: CalendarDays,
      iconClass: 'bg-[#f4ece3] text-[#8a5724]',
    },
    {
      id: 'events',
      label: 'Events',
      meta: upcomingEvents.length > 0 ? `${upcomingEvents.length} soon` : 'Add event',
      icon: CalendarHeart,
      iconClass: 'bg-[#f3e8ee] text-[#7c3d5b]',
    },
    {
      id: 'shopping',
      label: 'Shopping',
      meta: shoppingLeft > 0 ? `${shoppingLeft} left` : 'Add item',
      icon: ShoppingBasket,
      iconClass: 'bg-[#e8f1e6] text-[#3f6a36]',
    },
    {
      id: 'announcements',
      label: 'Notes',
      meta: state.announcements.length > 0 ? `${state.announcements.length} saved` : 'Add note',
      icon: Megaphone,
      iconClass: 'bg-[#eef0f2] text-[#45545c]',
    },
  ];

  const handleQuickClick = (module: QuickModule) => {
    if (module === 'tasks') {
      onSelectTab('tasks');
      return;
    }
    if (module === 'calendar') {
      onSelectTab('calendar');
      return;
    }
    onOpenModule(module);
  };

  return (
    <div className="relative mx-auto max-w-2xl">
      {/* Subtle centered emblem watermark background */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden"
      >
        <div className="watermark-mask relative h-[min(82vw,400px)] w-[min(82vw,400px)] overflow-hidden rounded-[22%] opacity-[0.14] select-none sm:h-[460px] sm:w-[460px]">
          <img
            src={EMBLEM_IMAGE}
            alt=""
            className="h-full w-full scale-[1.04] object-cover"
            referrerPolicy="no-referrer"
          />
        </div>
      </div>

      <div className="relative z-10 space-y-2.5 sm:space-y-3">
        {/* Hero Welcome card with large, uncropped focal photo */}
        <section
          aria-label="Welcome"
          className="flex flex-col items-center rounded-2xl border border-line/90 bg-surface/92 px-3.5 pt-3 pb-3 text-center backdrop-blur-[2px] sm:px-5 sm:py-4"
        >
          <div className="w-[min(60vw,240px)] shrink-0 overflow-hidden rounded-2xl border border-line bg-[#f6f1e4] shadow-sm sm:w-64">
            <img
              src={WELCOME_PHOTO}
              alt={`${state.familyName} welcome`}
              className="block h-auto w-full object-contain object-top"
              referrerPolicy="no-referrer"
            />
          </div>

          <h1 className="mt-2.5 text-[18px] leading-snug font-semibold tracking-tight text-ink sm:text-[21px]">
            Welcome home, {activeMember.name}
          </h1>

          <div className="mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs text-ink-muted">
            <span>{greeting}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{dateLine}</span>
            <button
              type="button"
              onClick={() => onOpenModule('prayer')}
              className="inline-flex items-center gap-1 rounded-lg bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent/15 cursor-pointer"
            >
              <Clock className="h-3 w-3" strokeWidth={2} />
              <span className="tabular-nums">
                {nextPrayer.prayer.name} {nextPrayer.prayer.time} ({nextPrayer.remaining})
              </span>
            </button>
          </div>
        </section>

        {/* Quick-access 6-item grid */}
        <section aria-label="Quick access" className="space-y-2">
          <div className="grid grid-cols-3 gap-2">
            {quickItems.map(({id, label, meta, icon: Icon, iconClass}) => (
              <button
                key={id}
                type="button"
                onClick={() => handleQuickClick(id)}
                className="flex min-h-[54px] items-center gap-2 rounded-xl border border-line/90 bg-surface/90 px-2.5 py-2 text-left backdrop-blur-[2px] transition-colors duration-150 hover:border-accent/35 hover:bg-surface active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:min-h-[64px] sm:flex-col sm:items-start sm:justify-between sm:p-2.5"
              >
                <span
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${iconClass}`}
                  aria-hidden="true"
                >
                  <Icon className="h-3.5 w-3.5" strokeWidth={2} />
                </span>
                <div className="min-w-0 flex-1 sm:w-full">
                  <div className="truncate text-[11px] font-semibold leading-tight text-ink sm:text-xs">
                    {label}
                  </div>
                  <div className="truncate text-[10px] leading-tight text-ink-soft tabular-nums sm:text-[11px]">
                    {meta}
                  </div>
                </div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenDrive}
              className="flex w-full min-h-[46px] items-center gap-2.5 rounded-xl border border-line/90 bg-surface/90 px-2.5 py-2 text-left backdrop-blur-[2px] transition-colors hover:border-accent/35 hover:bg-surface active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent"
                aria-hidden="true"
              >
                <HardDrive className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold leading-tight text-ink">
                  Family Drive
                </span>
                <span className="block truncate text-[10px] leading-tight text-ink-soft">
                  PDFs &amp; docs
                </span>
              </span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
            </button>

            <button
              type="button"
              onClick={onOpenZayaanGallery}
              className="flex w-full min-h-[46px] items-center gap-2.5 rounded-xl border border-line/90 bg-surface/90 px-2.5 py-2 text-left backdrop-blur-[2px] transition-colors hover:border-accent/35 hover:bg-surface active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#f1e8dc] text-[#6f4e22]"
                aria-hidden="true"
              >
                <Images className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-semibold leading-tight text-ink">
                  Zayaan Gallery
                </span>
                <span className="block truncate text-[10px] leading-tight text-ink-soft">
                  Photo timeline
                </span>
              </span>
              <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
