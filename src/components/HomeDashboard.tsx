import {
  CalendarDays,
  CalendarHeart,
  Check,
  CheckSquare,
  ChevronRight,
  Clock,
  HardDrive,
  Images,
  Megaphone,
  MoonStar,
  Plus,
  ShoppingBasket,
} from 'lucide-react';
import {getNextPrayer} from '../data/seed';
import {computeEventTiming} from '../hooks/useFamilyState';
import type {FamilyMember, FamilyState, NavTab, QuickModule} from '../types';
import {Avatar} from './Avatar';

const WELCOME_IMAGE = `${import.meta.env.BASE_URL}assets/aistudio/file_000000007c1c92a7b58cbf0cde19901f_81ec8947.png`;

interface HomeDashboardProps {
  state: FamilyState;
  now: Date;
  onSelectTab: (tab: NavTab) => void;
  onOpenModule: (module: QuickModule) => void;
  onOpenDrive: () => void;
  onOpenZayaanGallery: () => void;
  onSelectMember: (member: FamilyMember) => void;
  onToggleTask: (taskId: string) => void;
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
  onSelectMember,
  onToggleTask,
}: HomeDashboardProps) {
  const memberMap = new Map(state.members.map((m) => [m.id, m]));
  const activeMember = memberMap.get(state.activeMemberId) ?? state.members[0];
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
  const yearLabel = now.getFullYear();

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
    <div className="relative">
      {/* Subtle centered emblem watermark background */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 top-[52px] bottom-[60px] z-0 flex items-center justify-center overflow-hidden lg:left-56 lg:top-14 lg:bottom-0"
      >
        <div className="watermark-mask relative h-[min(86vw,440px)] w-[min(86vw,440px)] overflow-hidden rounded-[22%] opacity-[0.17] select-none sm:h-[480px] sm:w-[480px] lg:h-[540px] lg:w-[540px]">
          <img
            src={WELCOME_IMAGE}
            alt=""
            className="h-full w-full scale-[1.04] object-cover"
            referrerPolicy="no-referrer"
          />
        </div>
      </div>

      <div className="relative z-10 space-y-3">
        {/* Compact Welcome banner */}
        <section
          aria-label="Welcome"
          className="flex items-center gap-3 rounded-2xl border border-line/90 bg-surface/85 px-3.5 py-2.5 backdrop-blur-[2px]"
        >
          <div className="h-11 w-11 shrink-0 overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
            <img
              src={WELCOME_IMAGE}
              alt={`${state.familyName} emblem`}
              className="h-full w-full scale-[1.05] object-cover"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-[16px] font-semibold tracking-tight text-ink">
              Welcome home, {activeMember.name}
            </h1>
            <p className="truncate text-xs text-ink-muted">
              {greeting}
              <span className="mx-1.5" aria-hidden="true">·</span>
              {state.familyName}
            </p>
          </div>
        </section>

        {/* Compact family members horizontal row */}
        <section aria-label="Family members">
          <div
            className={
              state.members.length <= 3
                ? 'grid grid-cols-3 gap-2'
                : 'no-scrollbar flex items-center gap-3 overflow-x-auto px-0.5 py-0.5'
            }
          >
            {state.members.map((member) => {
              const isActive = member.id === state.activeMemberId;
              return (
                <button
                  key={member.id}
                  type="button"
                  onClick={() => onSelectMember(member)}
                  className="flex min-w-0 shrink-0 flex-col items-center gap-1 rounded-2xl border border-line/80 bg-surface/80 px-2 py-2 text-center backdrop-blur-[2px] transition-colors hover:border-accent/35 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <Avatar member={member} size="md" active={isActive} />
                  <div className="w-full min-w-0">
                    <span
                      className={`block truncate text-[11px] leading-tight ${
                        isActive ? 'font-semibold text-ink' : 'font-medium text-ink'
                      }`}
                    >
                      {member.name}
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] leading-tight text-ink-soft">
                      {member.role}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        <div className="grid grid-cols-1 gap-3 lg:grid-cols-12 lg:items-start lg:gap-4">
          {/* Main primary column */}
          <div className="space-y-3 lg:col-span-7">
            {/* Today overview card */}
            <section
              aria-label="Today overview"
              className="rounded-2xl border border-line/90 bg-surface/88 px-3.5 py-3 backdrop-blur-[2px]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h2 className="text-[16px] font-semibold tracking-tight text-ink tabular-nums">
                    {dateLine}
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-muted tabular-nums">
                    {yearLabel}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    Next prayer:{' '}
                    <span className="font-medium text-ink">{nextPrayer.prayer.name}</span>{' '}
                    {nextPrayer.prayer.time}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenModule('prayer')}
                  className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-lg bg-accent-soft px-2.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent/15 whitespace-nowrap cursor-pointer"
                >
                  <Clock className="h-3.5 w-3.5" strokeWidth={2} />
                  <span className="tabular-nums">{nextPrayer.remaining}</span>
                </button>
              </div>

              <div className="mt-3 grid grid-cols-3 divide-x divide-line-subtle border-t border-line-subtle pt-2.5">
                <button
                  type="button"
                  onClick={() => onSelectTab('tasks')}
                  className="flex flex-col items-start pr-2 text-left transition-colors hover:opacity-80 cursor-pointer"
                >
                  <span className="text-lg font-semibold leading-none text-ink tabular-nums">
                    {pendingTasks.length}
                  </span>
                  <span className="mt-1 text-[11px] text-ink-muted">Pending tasks</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSelectTab('calendar')}
                  className="flex flex-col items-start px-3 text-left transition-colors hover:opacity-80 cursor-pointer"
                >
                  <span className="text-lg font-semibold leading-none text-ink tabular-nums">
                    {upcomingEvents.length}
                  </span>
                  <span className="mt-1 text-[11px] text-ink-muted">Upcoming</span>
                </button>
                <button
                  type="button"
                  onClick={() => onOpenModule('shopping')}
                  className="flex flex-col items-start pl-3 text-left transition-colors hover:opacity-80 cursor-pointer"
                >
                  <span className="text-lg font-semibold leading-none text-ink tabular-nums">
                    {shoppingLeft}
                  </span>
                  <span className="mt-1 text-[11px] text-ink-muted">To buy</span>
                </button>
              </div>

              {nextEvent && (
                <button
                  type="button"
                  onClick={() => onSelectTab('calendar')}
                  className="mt-2.5 flex w-full items-center justify-between gap-2 border-t border-line-subtle pt-2.5 text-left transition-colors hover:opacity-80 cursor-pointer"
                >
                  <span className="min-w-0 truncate text-xs text-ink-muted">
                    <span className="font-medium text-ink">{nextEvent.title}</span>
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span className="tabular-nums">
                      {nextEvent.dayLabel}, {nextEvent.timeLabel}
                    </span>
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
                </button>
              )}
            </section>

            {/* Quick-access 6-item grid + Family Drive */}
            <section aria-label="Quick access">
              <div className="mb-1.5 flex items-center justify-between px-0.5">
                <h2 className="text-xs font-semibold tracking-tight text-ink-muted">
                  Quick Access
                </h2>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {quickItems.map(({id, label, meta, icon: Icon, iconClass}) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => handleQuickClick(id)}
                    className="flex min-h-[76px] flex-col items-start justify-between rounded-2xl border border-line/90 bg-surface/88 p-2.5 text-left backdrop-blur-[2px] transition-colors duration-150 hover:border-accent/35 hover:bg-surface active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  >
                    <span
                      className={`inline-flex h-7 w-7 items-center justify-center rounded-lg ${iconClass}`}
                      aria-hidden="true"
                    >
                      <Icon className="h-[15px] w-[15px]" strokeWidth={2} />
                    </span>
                    <div className="mt-1.5 w-full min-w-0">
                      <div className="truncate text-xs font-semibold text-ink">{label}</div>
                      <div className="truncate text-[11px] text-ink-soft tabular-nums">{meta}</div>
                    </div>
                  </button>
                ))}
              </div>
              <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={onOpenDrive}
                  className="flex w-full min-h-[52px] items-center gap-3 rounded-2xl border border-line/90 bg-surface/88 px-3 py-2 text-left backdrop-blur-[2px] transition-colors hover:border-accent/35 hover:bg-surface active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent"
                    aria-hidden="true"
                  >
                    <HardDrive className="h-4 w-4" strokeWidth={2} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-ink">
                      Family Drive
                    </span>
                    <span className="block truncate text-[11px] text-ink-soft">
                      Original PDFs, docs &amp; files
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-soft" />
                </button>

                <button
                  type="button"
                  onClick={onOpenZayaanGallery}
                  className="flex w-full min-h-[52px] items-center gap-3 rounded-2xl border border-line/90 bg-surface/88 px-3 py-2 text-left backdrop-blur-[2px] transition-colors hover:border-accent/35 hover:bg-surface active:scale-[0.99] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <span
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#f1e8dc] text-[#6f4e22]"
                    aria-hidden="true"
                  >
                    <Images className="h-4 w-4" strokeWidth={2} />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-semibold text-ink">
                      Zayaan Gallery
                    </span>
                    <span className="block truncate text-[11px] text-ink-soft">
                      All photos in date timeline
                    </span>
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-soft" />
                </button>
              </div>
            </section>

            {/* Compact checkable tasks preview */}
            <section
              aria-label="Tasks"
              className="overflow-hidden rounded-2xl border border-line/90 bg-surface/88 backdrop-blur-[2px]"
            >
              <div className="flex items-center justify-between border-b border-line-subtle px-3.5 py-2.5">
                <h2 className="text-xs font-semibold text-ink">Tasks</h2>
                <button
                  type="button"
                  onClick={() => onSelectTab('tasks')}
                  className="text-xs font-medium text-accent hover:underline whitespace-nowrap cursor-pointer"
                >
                  {pendingTasks.length > 0 ? 'All tasks' : 'Add task'}
                </button>
              </div>
              {pendingTasks.length === 0 ? (
                <div className="flex items-center justify-between gap-3 px-3.5 py-3.5">
                  <p className="text-xs text-ink-muted">No open tasks right now.</p>
                  <button
                    type="button"
                    onClick={() => onSelectTab('tasks')}
                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl bg-accent-soft px-3 text-xs font-medium text-accent hover:bg-accent/15 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>New task</span>
                  </button>
                </div>
              ) : (
                <ul className="divide-y divide-line-subtle">
                  {pendingTasks.slice(0, 3).map((task) => {
                    const owner = memberMap.get(task.assigneeId);
                    return (
                      <li key={task.id}>
                        <button
                          type="button"
                          onClick={() => onToggleTask(task.id)}
                          className="flex w-full min-h-[48px] items-center gap-2.5 px-3.5 py-2 text-left transition-colors hover:bg-canvas/60 active:bg-surface-muted cursor-pointer"
                        >
                          <span
                            className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-transparent transition-colors"
                            aria-hidden="true"
                          >
                            <Check className="h-3.5 w-3.5" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[13px] font-medium text-ink">
                              {task.title}
                            </span>
                            <span className="block truncate text-[11px] text-ink-soft tabular-nums">
                              {owner ? owner.name : 'Family'}
                              <span className="mx-1" aria-hidden="true">·</span>
                              {task.dueLabel}
                            </span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* Secondary column: Notes + Recent activity */}
          <div className="space-y-3 lg:col-span-5">
            <section
              aria-label="Family notes"
              className="rounded-2xl border border-line/90 bg-surface/88 px-3.5 py-3 backdrop-blur-[2px]"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-ink">Family Notes</h2>
                <button
                  type="button"
                  onClick={() => onOpenModule('announcements')}
                  className="text-xs font-medium text-accent hover:underline whitespace-nowrap cursor-pointer"
                >
                  {state.announcements.length > 0 ? 'Manage' : 'Add note'}
                </button>
              </div>
              {state.announcements[0] ? (
                <>
                  <p className="mt-1.5 text-[13px] font-semibold text-ink">
                    {state.announcements[0].title}
                  </p>
                  <p className="mt-0.5 text-xs leading-relaxed text-ink-muted">
                    {state.announcements[0].body}
                  </p>
                  <p className="mt-1.5 text-[11px] text-ink-soft tabular-nums">
                    {memberMap.get(state.announcements[0].authorId)?.name ?? 'Family'}
                    <span className="mx-1" aria-hidden="true">·</span>
                    {state.announcements[0].timeLabel}
                  </p>
                </>
              ) : (
                <div className="mt-2 flex items-center justify-between gap-3">
                  <p className="text-xs text-ink-muted">No family notes saved yet.</p>
                  <button
                    type="button"
                    onClick={() => onOpenModule('announcements')}
                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1 rounded-xl bg-accent-soft px-3 text-xs font-medium text-accent hover:bg-accent/15 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add note</span>
                  </button>
                </div>
              )}
            </section>

            <section
              aria-label="Recent family activity"
              className="overflow-hidden rounded-2xl border border-line/90 bg-surface/88 backdrop-blur-[2px]"
            >
              <div className="flex items-center justify-between border-b border-line-subtle px-3.5 py-2.5">
                <h2 className="text-xs font-semibold text-ink">Recent Activity</h2>
                {state.activity.length > 0 && (
                  <span className="text-[11px] text-ink-soft tabular-nums">
                    {state.activity.length} updates
                  </span>
                )}
              </div>
              {state.activity.length === 0 ? (
                <p className="px-3.5 py-3.5 text-xs text-ink-muted">
                  Updates appear here as you add or check off tasks, shopping, and notes.
                </p>
              ) : (
                <ul className="divide-y divide-line-subtle">
                  {state.activity.slice(0, 5).map((item) => {
                    const actor = memberMap.get(item.memberId) ?? state.members[0];
                    return (
                      <li key={item.id} className="flex items-start gap-2.5 px-3.5 py-2.5">
                        <Avatar member={actor} size="xs" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs leading-snug text-ink-muted">
                            <span className="font-semibold text-ink">{actor.name}</span>{' '}
                            {item.action}{' '}
                            <span className="font-medium text-ink">{item.target}</span>
                          </p>
                          <p className="mt-0.5 text-[11px] text-ink-soft tabular-nums">
                            {item.timeLabel}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
