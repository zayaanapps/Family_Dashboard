import {
  CalendarHeart,
  Check,
  ChevronRight,
  Download,
  HardDrive,
  Loader2,
  MapPin,
  Megaphone,
  MoonStar,
  Plus,
  RotateCcw,
  ShoppingBasket,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import type {FamilyMember, FamilyState, QuickModule} from '../types';
import {isNativeAndroidApk} from '../utils/platform';
import {ApkFeaturesSection, type ApkControlsProps} from './ApkFeaturesSection';
import {Avatar} from './Avatar';
import {PWAInstallButton} from './PWAInstallButton';

interface FamilyViewProps {
  state: FamilyState;
  onSelectMember: (member: FamilyMember) => void;
}

export function FamilyView({state, onSelectMember}: FamilyViewProps) {
  return (
    <div className="space-y-3">
      <section className="rounded-2xl border border-line bg-surface overflow-hidden">
        <div className="flex items-center justify-between border-b border-line-subtle px-3.5 py-2.5">
          <h2 className="text-xs font-semibold text-ink">Household Members</h2>
          <span className="text-[11px] text-ink-soft tabular-nums">{state.members.length} total</span>
        </div>
        <ul className="divide-y divide-line-subtle">
          {state.members.map((member) => {
            const openCount = state.tasks.filter(
              (t) => t.assigneeId === member.id && !t.completed,
            ).length;
            const isActive = member.id === state.activeMemberId;
            return (
              <li key={member.id}>
                <button
                  type="button"
                  onClick={() => onSelectMember(member)}
                  className="flex w-full min-h-[56px] items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-canvas/70 cursor-pointer"
                >
                  <Avatar member={member} size="md" active={isActive} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-ink">{member.name}</span>
                      <span className="text-xs text-ink-soft">· {member.role}</span>
                    </div>
                    <p className="truncate text-xs text-ink-muted">{member.note}</p>
                  </div>
                  <span className="shrink-0 text-xs text-ink-soft tabular-nums">
                    {openCount} open
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-ink-soft" />
                </button>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}

interface TasksViewProps {
  state: FamilyState;
  onToggleTask: (taskId: string) => void;
  onAddTask: (title: string) => void;
}

export function TasksView({state, onToggleTask, onAddTask}: TasksViewProps) {
  const [draft, setDraft] = useState('');
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const memberMap = new Map(state.members.map((m) => [m.id, m]));

  const visibleTasks =
    filter === 'open' ? state.tasks.filter((t) => !t.completed) : state.tasks;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onAddTask(draft);
    setDraft('');
  };

  return (
    <div className="space-y-3">
      <form
        onSubmit={handleSubmit}
        className="flex items-center gap-2 rounded-2xl border border-line bg-surface p-2"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Add a quick family task…"
          aria-label="New task"
          className="min-h-[40px] flex-1 bg-transparent px-2 text-sm text-ink placeholder:text-ink-soft focus:outline-none"
        />
        <button
          type="submit"
          className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-medium text-white transition-colors hover:bg-accent-hover cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          <span>Add</span>
        </button>
      </form>

      <div className="flex items-center gap-1 rounded-xl bg-surface-muted p-1 w-fit">
        <button
          type="button"
          onClick={() => setFilter('open')}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
            filter === 'open' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
          }`}
        >
          Open ({state.tasks.filter((t) => !t.completed).length})
        </button>
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
            filter === 'all' ? 'bg-surface text-ink shadow-xs' : 'text-ink-muted hover:text-ink'
          }`}
        >
          All ({state.tasks.length})
        </button>
      </div>

      <section className="rounded-2xl border border-line bg-surface overflow-hidden">
        {visibleTasks.length === 0 ? (
          <p className="px-3.5 py-5 text-center text-xs text-ink-muted">No open tasks remaining.</p>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {visibleTasks.map((task) => {
              const owner = memberMap.get(task.assigneeId);
              return (
                <li key={task.id}>
                  <button
                    type="button"
                    onClick={() => onToggleTask(task.id)}
                    className="flex w-full min-h-[52px] items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-canvas/70 cursor-pointer"
                  >
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border transition-colors ${
                        task.completed
                          ? 'border-accent bg-accent text-white'
                          : 'border-line bg-surface text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <span
                        className={`block truncate text-sm ${
                          task.completed
                            ? 'text-ink-soft line-through'
                            : 'font-medium text-ink'
                        }`}
                      >
                        {task.title}
                      </span>
                      <span className="block truncate text-[11px] text-ink-soft tabular-nums">
                        {owner ? owner.name : 'Family'} · {task.dueLabel}
                      </span>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

interface CalendarViewProps {
  state: FamilyState;
  now: Date;
}

export function CalendarView({state, now}: CalendarViewProps) {
  const weekDays = Array.from({length: 7}, (_, idx) => {
    const d = new Date(now);
    d.setDate(now.getDate() + idx);
    return {
      offset: idx,
      shortDay: d.toLocaleDateString(undefined, {weekday: 'short'}),
      dayNum: d.getDate(),
      hasEvent: state.events.some((e) => e.dayOffset === idx),
    };
  });

  return (
    <div className="space-y-3">
      <section className="rounded-2xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center justify-between px-0.5">
          <h2 className="text-xs font-semibold text-ink">
            {now.toLocaleDateString(undefined, {month: 'long', year: 'numeric'})}
          </h2>
          <span className="text-[11px] text-ink-soft">Next 7 days</span>
        </div>
        <div className="grid grid-cols-7 gap-1">
          {weekDays.map((day) => {
            const isToday = day.offset === 0;
            return (
              <div
                key={day.offset}
                className={`flex flex-col items-center rounded-xl py-2 ${
                  isToday ? 'bg-accent text-white' : 'bg-canvas/70 text-ink'
                }`}
              >
                <span
                  className={`text-[10px] font-medium ${
                    isToday ? 'text-white/80' : 'text-ink-soft'
                  }`}
                >
                  {day.shortDay}
                </span>
                <span className="mt-0.5 text-sm font-semibold tabular-nums">{day.dayNum}</span>
                <span
                  className={`mt-1 h-1 w-1 rounded-full ${
                    day.hasEvent
                      ? isToday
                        ? 'bg-white'
                        : 'bg-accent'
                      : 'bg-transparent'
                  }`}
                  aria-hidden="true"
                />
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface overflow-hidden">
        <div className="border-b border-line-subtle px-3.5 py-2.5">
          <h2 className="text-xs font-semibold text-ink">Upcoming Events</h2>
        </div>
        <ul className="divide-y divide-line-subtle">
          {state.events.map((event) => (
            <li key={event.id} className="px-3.5 py-3">
              <div className="flex items-start justify-between gap-2">
                <span className="text-sm font-semibold text-ink">{event.title}</span>
                <span className="shrink-0 text-xs font-medium text-accent tabular-nums">
                  {event.dayLabel}
                </span>
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-muted tabular-nums">
                <span>{event.timeLabel}</span>
                <span aria-hidden="true">·</span>
                <MapPin className="h-3 w-3 shrink-0" />
                <span className="truncate">{event.location}</span>
                <span aria-hidden="true">·</span>
                <span>{event.category}</span>
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

interface MoreViewProps {
  state: FamilyState;
  onOpenModule: (module: QuickModule) => void;
  onOpenDrive: () => void;
  onResetDemo: () => void;
  apkControls: ApkControlsProps;
}

export function MoreView({
  state,
  onOpenModule,
  onOpenDrive,
  onResetDemo,
  apkControls,
}: MoreViewProps) {
  const isOnline = useOnlineStatus();
  const isApk = isNativeAndroidApk();
  const shoppingLeft = state.shopping.filter((s) => !s.checked).length;

  const links: Array<{
    id: QuickModule;
    label: string;
    desc: string;
    icon: typeof MoonStar;
  }> = [
    {id: 'prayer', label: 'Prayer Times', desc: 'Daily schedule & next prayer', icon: MoonStar},
    {id: 'events', label: 'Events', desc: `${state.events.length} upcoming gatherings`, icon: CalendarHeart},
    {id: 'shopping', label: 'Shopping List', desc: `${shoppingLeft} items left to buy`, icon: ShoppingBasket},
    {id: 'announcements', label: 'Announcements', desc: `${state.announcements.length} family notes`, icon: Megaphone},
  ];

  return (
    <div className="space-y-3">
      <section className="rounded-2xl border border-line bg-surface overflow-hidden">
        <div className="border-b border-line-subtle px-3.5 py-2.5">
          <h2 className="text-xs font-semibold text-ink">Sections</h2>
        </div>
        <ul className="divide-y divide-line-subtle">
          <li>
            <button
              type="button"
              onClick={onOpenDrive}
              className="flex w-full min-h-[54px] items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-canvas/70 cursor-pointer"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                <HardDrive className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-ink">Family Drive</div>
                <div className="text-xs text-ink-muted">View &amp; download PDFs, images &amp; files</div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-soft" />
            </button>
          </li>
          {links.map(({id, label, desc, icon: Icon}) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => onOpenModule(id)}
                className="flex w-full min-h-[54px] items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-canvas/70 cursor-pointer"
              >
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent">
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-ink">{label}</div>
                  <div className="text-xs text-ink-muted">{desc}</div>
                </div>
                <ChevronRight className="h-4 w-4 shrink-0 text-ink-soft" />
              </button>
            </li>
          ))}
        </ul>
      </section>

      {isApk && <ApkFeaturesSection {...apkControls} />}

      <section className="rounded-2xl border border-line bg-surface p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-ink">App &amp; Offline Access</h2>
          <span className="inline-flex items-center gap-1 text-xs text-ink-muted">
            {isOnline ? <Wifi className="h-3.5 w-3.5 text-accent" /> : <WifiOff className="h-3.5 w-3.5 text-ink-muted" />}
            {isOnline ? 'Online' : 'Offline'}
          </span>
        </div>
        <p className="text-xs text-ink-muted">
          Saved locally on this device so your dashboard loads quickly even without a connection.
        </p>
        <PWAInstallButton variant="row" />
        {!isApk && (
          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => {
                if (
                  apkControls.appUpdate.status === 'available' &&
                  apkControls.appUpdate.release
                ) {
                  apkControls.appUpdate.openPrompt();
                } else {
                  void apkControls.appUpdate.checkForUpdate({manual: true});
                }
              }}
              disabled={apkControls.appUpdate.status === 'checking'}
              className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-surface-muted cursor-pointer disabled:opacity-70"
            >
              {apkControls.appUpdate.status === 'checking' ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
              ) : (
                <Download className="h-3.5 w-3.5 text-accent" />
              )}
              <span>
                {apkControls.appUpdate.status === 'checking'
                  ? 'Checking for updates…'
                  : apkControls.appUpdate.status === 'available' &&
                      apkControls.appUpdate.release
                    ? `Update available (v${apkControls.appUpdate.release.version})`
                    : 'Check for app updates'}
              </span>
            </button>
            {apkControls.appUpdate.status === 'up_to_date' && (
              <p className="px-1 text-[11px] font-medium text-accent">
                Up to date (v{apkControls.appUpdate.installedVersion})
              </p>
            )}
            {apkControls.appUpdate.status === 'error' &&
              apkControls.appUpdate.error && (
                <p className="px-1 text-[11px] text-[#9b3d2b]" role="alert">
                  {apkControls.appUpdate.error}
                </p>
              )}
          </div>
        )}
        <button
          type="button"
          onClick={onResetDemo}
          className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-line bg-canvas px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset sample data</span>
        </button>
      </section>
    </div>
  );
}
