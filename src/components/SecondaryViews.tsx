import {
  Check,
  CheckSquare,
  ChevronRight,
  Cloud,
  Files,
  Film,
  HardDrive,
  Images,
  KeyRound,
  LayoutGrid,
  MapPin,
  MoonStar,
  Plus,
  ShieldAlert,
  ShieldCheck,
  ShoppingBasket,
  Smartphone,
  StickyNote,
  Trash2,
  Users,
} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import type {AppUpdateState} from '../hooks/useAppUpdate';
import {computeEventTiming, type CloudSyncStatus} from '../hooks/useFamilyState';
import type {AllowedUser, EventItem, FamilyMember, FamilyState, NavTab, QuickModule} from '../types';
import {isNativeAndroidApk} from '../utils/platform';
import {AppDownloadCard, AppUpdateCard} from './ApkFeaturesSection';
import {Avatar} from './Avatar';
import {FamilyTree} from './FamilyTree';

interface FamilyViewProps {
  state: FamilyState;
  onSelectMember: (member: FamilyMember) => void;
}

export function FamilyView({state, onSelectMember}: FamilyViewProps) {
  return (
    <div className="space-y-2.5">
      <section className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="flex items-center justify-between border-b border-line-subtle px-3 py-2">
          <span className="inline-flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-line bg-accent-soft text-accent">
              <Users className="h-3.5 w-3.5" />
            </span>
            <h2 className="text-xs font-semibold text-ink">Household Members</h2>
          </span>
          <span className="text-[11px] text-ink-soft tabular-nums">
            {state.members.length} members
          </span>
        </div>
        <ul className="space-y-1.5 p-2">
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
                  className="flex w-full min-h-[46px] items-center gap-2.5 rounded-xl border border-line bg-canvas/55 px-2.5 py-1.5 text-left transition-colors hover:border-accent/40 hover:bg-[#f4fbf7] cursor-pointer"
                >
                  <Avatar member={member} size="md" active={isActive} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-ink">
                        {member.name}
                      </span>
                      <span className="text-[11px] text-ink-soft">· {member.role}</span>
                    </div>
                    <p className="truncate text-[11px] text-ink-muted">
                      {member.note || (isActive ? 'Active profile' : 'Tap to view or add note')}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md border border-line bg-surface px-1.5 py-0.5 text-[10px] font-medium text-ink-soft tabular-nums">
                    {openCount} open
                  </span>
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
                </button>
              </li>
            );
          })}
        </ul>
      </section>
      <FamilyTree />
    </div>
  );
}

interface TasksViewProps {
  state: FamilyState;
  onToggleTask: (taskId: string) => void;
  onAddTask: (title: string, assigneeId?: string, dueLabel?: string) => void;
  onDeleteTask: (taskId: string) => void;
  onClearCompleted: () => void;
}

export function TasksView({
  state,
  onToggleTask,
  onAddTask,
  onDeleteTask,
  onClearCompleted,
}: TasksViewProps) {
  const [draft, setDraft] = useState('');
  const [assigneeId, setAssigneeId] = useState(state.activeMemberId);
  const [dueLabel, setDueLabel] = useState<'Today' | 'Tomorrow' | 'This week'>('Today');
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const memberMap = new Map(state.members.map((m) => [m.id, m]));

  const completedCount = state.tasks.filter((t) => t.completed).length;
  const visibleTasks =
    filter === 'open' ? state.tasks.filter((t) => !t.completed) : state.tasks;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onAddTask(draft, assigneeId, dueLabel);
    setDraft('');
  };

  return (
    <div className="space-y-3">
      <form
        onSubmit={handleSubmit}
        className="space-y-2 rounded-2xl border border-line bg-surface p-2.5"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="Add a family task…"
            aria-label="New task"
            className="min-h-[40px] flex-1 bg-transparent px-2 text-sm text-ink placeholder:text-ink-soft focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-accent px-3.5 text-xs font-medium text-white transition-colors hover:bg-accent-hover cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Add</span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line-subtle pt-2">
          <div className="flex flex-wrap items-center gap-1">
            {state.members.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setAssigneeId(m.id)}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  assigneeId === m.id
                    ? 'bg-accent-soft text-accent font-semibold'
                    : 'text-ink-muted hover:bg-surface-muted'
                }`}
              >
                {m.name.split(' ').pop()}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1">
            {(['Today', 'Tomorrow', 'This week'] as const).map((due) => (
              <button
                key={due}
                type="button"
                onClick={() => setDueLabel(due)}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  dueLabel === due
                    ? 'bg-surface-muted text-ink font-semibold'
                    : 'text-ink-soft hover:text-ink'
                }`}
              >
                {due}
              </button>
            ))}
          </div>
        </div>
      </form>

      <div className="flex items-center justify-between gap-2">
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

        {completedCount > 0 && (
          <button
            type="button"
            onClick={onClearCompleted}
            className="text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
          >
            Clear done ({completedCount})
          </button>
        )}
      </div>

      <section className="rounded-2xl border border-line bg-surface overflow-hidden">
        {visibleTasks.length === 0 ? (
          <p className="px-3.5 py-6 text-center text-xs text-ink-muted">
            {state.tasks.length === 0
              ? 'No tasks yet. Type a task above to add it.'
              : 'No open tasks remaining.'}
          </p>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {visibleTasks.map((task) => {
              const owner = memberMap.get(task.assigneeId);
              return (
                <li
                  key={task.id}
                  className="flex min-h-[52px] items-center gap-2 pr-2 transition-colors hover:bg-canvas/70"
                >
                  <button
                    type="button"
                    onClick={() => onToggleTask(task.id)}
                    className="flex min-w-0 flex-1 items-center gap-3 px-3.5 py-2.5 text-left cursor-pointer"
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
                  <button
                    type="button"
                    onClick={() => onDeleteTask(task.id)}
                    aria-label={`Delete task ${task.title}`}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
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
  onAddEvent: (input: {
    title: string;
    dateIso: string;
    time: string;
    location: string;
    category: EventItem['category'];
  }) => void;
  onDeleteEvent: (eventId: string) => void;
}

function getTodayIso(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function CalendarView({
  state,
  now,
  onAddEvent,
  onDeleteEvent,
}: CalendarViewProps) {
  const [title, setTitle] = useState('');
  const [dateIso, setDateIso] = useState(() => getTodayIso(now));
  const [time, setTime] = useState('18:00');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState<EventItem['category']>('Family');

  const computedEvents = state.events
    .map((ev) => ({
      ...ev,
      ...computeEventTiming(ev.dateIso, ev.dayOffset, ev.dayLabel),
    }))
    .sort((a, b) => a.dayOffset - b.dayOffset);

  const weekDays = Array.from({length: 7}, (_, idx) => {
    const d = new Date(now);
    d.setDate(now.getDate() + idx);
    return {
      offset: idx,
      shortDay: d.toLocaleDateString(undefined, {weekday: 'short'}),
      dayNum: d.getDate(),
      hasEvent: computedEvents.some((e) => e.dayOffset === idx),
    };
  });

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddEvent({title, dateIso, time, location, category});
    setTitle('');
    setLocation('');
  };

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

      <form
        onSubmit={handleSubmit}
        className="space-y-2 rounded-2xl border border-line bg-surface p-3"
      >
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Add event or appointment…"
            aria-label="Event title"
            className="min-h-[40px] flex-1 rounded-xl border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex h-[40px] shrink-0 items-center gap-1 rounded-xl bg-accent px-3.5 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Add</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <input
            type="date"
            value={dateIso}
            onChange={(e) => setDateIso(e.target.value)}
            aria-label="Event date"
            className="min-h-[38px] rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
          />
          <input
            type="time"
            value={time}
            onChange={(e) => setTime(e.target.value)}
            aria-label="Event time"
            className="min-h-[38px] rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
          />
          <input
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Location (Home)"
            aria-label="Event location"
            className="min-h-[38px] rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as EventItem['category'])}
            aria-label="Event category"
            className="min-h-[38px] rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
          >
            <option value="Family">Family</option>
            <option value="Appointment">Appointment</option>
            <option value="Gathering">Gathering</option>
            <option value="School">School</option>
          </select>
        </div>
      </form>

      <section className="rounded-2xl border border-line bg-surface overflow-hidden">
        <div className="flex items-center justify-between border-b border-line-subtle px-3.5 py-2.5">
          <h2 className="text-xs font-semibold text-ink">Events</h2>
          <span className="text-[11px] text-ink-soft tabular-nums">
            {computedEvents.length} total
          </span>
        </div>
        {computedEvents.length === 0 ? (
          <p className="px-3.5 py-6 text-center text-xs text-ink-muted">
            No events scheduled yet. Use the form above to add one.
          </p>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {computedEvents.map((event) => (
              <li
                key={event.id}
                className="flex items-center justify-between gap-2 px-3.5 py-3"
              >
                <div className="min-w-0 flex-1">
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
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteEvent(event.id)}
                  aria-label={`Delete event ${event.title}`}
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

interface MoreViewProps {
  state: FamilyState;
  onSelectTab: (tab: NavTab) => void;
  onOpenModule: (module: QuickModule) => void;
  onOpenDrive: () => void;
  onOpenZayaanGallery: () => void;
  appUpdate: AppUpdateState;
  syncStatus: CloudSyncStatus;
  lastSyncedAt: string | null;
  allowedUsers: AllowedUser[];
  isOwner: boolean;
  missingPermissionsCount: number;
  totalPermissionsCount: number;
}

export function MoreView({
  state,
  onSelectTab,
  onOpenModule,
  onOpenDrive,
  onOpenZayaanGallery,
  appUpdate,
  syncStatus,
  lastSyncedAt,
  allowedUsers,
  isOwner,
  missingPermissionsCount,
  totalPermissionsCount,
}: MoreViewProps) {
  const isApk = isNativeAndroidApk();

  const pendingTasksCount = state.tasks.filter((t) => !t.completed).length;
  const shoppingLeft = state.shopping.filter((s) => !s.checked).length;
  const syncedTimeLabel = lastSyncedAt
    ? new Date(lastSyncedAt).toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      })
    : null;
  const syncDesc =
    syncStatus === 'syncing'
      ? 'Syncing with Family_Dashboard…'
      : syncStatus === 'synced'
        ? syncedTimeLabel
          ? `Synced at ${syncedTimeLabel}`
          : 'Connected to Family_Dashboard'
        : syncStatus === 'error'
          ? 'Paused — using device data'
          : syncStatus === 'not_allowed'
            ? 'Account not approved yet'
            : 'Sheet backup & device data';

  const primaryItems: Array<{
    id: string;
    label: string;
    desc: string;
    badge?: number | string;
    icon: typeof MoonStar;
    onClick: () => void;
    tone?: 'warm' | 'danger' | 'ok';
  }> = [
    {
      id: 'gallery',
      label: 'Zayaan Gallery',
      desc: 'Photo timeline across folders',
      icon: Images,
      onClick: onOpenZayaanGallery,
      tone: 'warm',
    },
    {
      id: 'photos_vault',
      label: 'My Photos Vault',
      desc: 'All photos from this Google Drive',
      icon: Images,
      onClick: () => onSelectTab('photos_vault'),
    },
    {
      id: 'videos',
      label: 'Videos',
      desc: 'YouTube archive & direct uploader',
      icon: Film,
      onClick: () => onSelectTab('videos'),
    },
    {
      id: 'drive',
      label: 'Documents',
      desc: 'PDFs, records & shared files',
      icon: Files,
      onClick: onOpenDrive,
    },
    {
      id: 'family',
      label: 'Family',
      desc: 'Members, notes & family tree',
      badge: state.members.length > 0 ? state.members.length : undefined,
      icon: Users,
      onClick: () => onSelectTab('family'),
    },
    {
      id: 'tasks',
      label: 'Tasks',
      desc: pendingTasksCount > 0 ? 'Track pending family tasks' : 'All tasks completed',
      badge: pendingTasksCount > 0 ? pendingTasksCount : undefined,
      icon: CheckSquare,
      onClick: () => onSelectTab('tasks'),
    },
    {
      id: 'prayer',
      label: 'Prayer & Adhan',
      desc: isApk
        ? 'Bangladesh times, alarms & auto-update'
        : 'Bangladesh times, sync & auto-update',
      icon: MoonStar,
      onClick: () => onOpenModule('prayer'),
    },
    {
      id: 'shopping',
      label: 'Shopping',
      desc: shoppingLeft > 0 ? 'Items left to buy' : 'Groceries & household list',
      badge: shoppingLeft > 0 ? shoppingLeft : undefined,
      icon: ShoppingBasket,
      onClick: () => onOpenModule('shopping'),
    },
    {
      id: 'google',
      label: 'Google',
      desc: 'Gmail, Photos, Drive, Docs, Slides & quota',
      icon: HardDrive,
      onClick: () => onSelectTab('google'),
    },
    {
      id: 'authenticator',
      label: 'Authenticator',
      desc: '2FA codes · Local (Firebase sync later)',
      icon: KeyRound,
      onClick: () => onSelectTab('authenticator'),
    },
    {
      id: 'announcements',
      label: 'Notes',
      desc: 'Keep-style notes, lists & pins',
      badge:
        state.announcements.filter((n) => !n.archived).length > 0
          ? state.announcements.filter((n) => !n.archived).length
          : undefined,
      icon: StickyNote,
      tone: 'warm',
      onClick: () => onSelectTab('notes'),
    },
    {
      id: 'sync',
      label: 'Cloud & Sync',
      desc: syncDesc,
      icon: Cloud,
      onClick: () => onOpenModule('sync'),
    },
    {
      id: 'permissions',
      label: 'App Permissions',
      desc:
        missingPermissionsCount > 0
          ? `${missingPermissionsCount} permission${missingPermissionsCount === 1 ? '' : 's'} left — tap to set`
          : totalPermissionsCount === 0
            ? 'Web ready (permissions are APK only)'
            : `All ${totalPermissionsCount} permissions allowed`,
      badge:
        missingPermissionsCount > 0
          ? `${missingPermissionsCount} left`
          : totalPermissionsCount === 0
            ? 'Web ready'
            : 'All set',
      icon: missingPermissionsCount > 0 ? ShieldAlert : ShieldCheck,
      onClick: () => onOpenModule('permissions'),
      tone: missingPermissionsCount > 0 ? 'danger' : 'ok',
    },
    {
      id: 'approvals',
      label: 'Approvals',
      desc:
        allowedUsers.length > 0
          ? isOwner
            ? 'Manage approved family emails'
            : 'Approved family email list'
          : 'Approved family email access',
      badge: allowedUsers.length > 0 ? allowedUsers.length : undefined,
      icon: ShieldCheck,
      onClick: () => onOpenModule('approvals'),
    },
  ];

  return (
    <div className="mx-auto max-w-[460px] space-y-2.5">
      <section className="overflow-hidden rounded-2xl border border-line border-t-[3px] border-t-accent bg-surface shadow-[0_6px_18px_-10px_rgba(0,122,85,0.18)]">
        <div className="flex items-center justify-between gap-2 border-b border-line-subtle px-3 py-2">
          <span className="inline-flex items-center gap-2">
            <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-line bg-accent-soft text-accent">
              <LayoutGrid className="h-3.5 w-3.5" strokeWidth={2.2} />
            </span>
            <h2 className="font-display text-[13px] font-bold tracking-tight text-ink">
              Menu
            </h2>
          </span>
          <span className="text-[11px] font-medium text-ink-soft tabular-nums">
            {primaryItems.length} items
          </span>
        </div>

        <div className="space-y-1.5 p-2">
          {primaryItems.map(({id, label, desc, badge, icon: Icon, onClick, tone}) => (
            <button
              key={id}
              type="button"
              onClick={onClick}
              className={`group flex min-h-[44px] w-full items-center gap-2.5 rounded-xl border px-2.5 py-1.5 text-left text-ink transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                tone === 'danger'
                  ? 'border-[#e69f98] bg-[#fef4f3] hover:bg-[#fdebe9] active:bg-[#fde4e1]'
                  : 'border-line bg-canvas/55 hover:border-accent/40 hover:bg-[#f4fbf7] active:bg-accent-soft/60'
              }`}
            >
              <span
                className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition-transform duration-150 group-hover:scale-105 ${
                  tone === 'danger'
                    ? 'border-[#e69f98] bg-[#fde4e1] text-[#b42318]'
                    : tone === 'warm'
                      ? 'border-[#e4d2b4] bg-[#fdf4e6] text-[#8a5724]'
                      : 'border-line bg-accent-soft text-accent'
                }`}
                aria-hidden="true"
              >
                <Icon className="h-3.5 w-3.5" strokeWidth={2} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="truncate text-[12.5px] font-semibold leading-tight tracking-tight text-ink">
                    {label}
                  </span>
                  {tone === 'danger' && (
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#dc2626]"
                      aria-hidden="true"
                    />
                  )}
                </div>
                <div
                  className={`mt-0.5 truncate text-[10.5px] leading-tight ${
                    tone === 'danger'
                      ? 'font-medium text-[#b42318]'
                      : 'text-ink-muted'
                  }`}
                >
                  {desc}
                </div>
              </div>
              {badge !== undefined && (
                <span
                  className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                    tone === 'danger'
                      ? 'border-[#c62828] bg-[#c62828] text-white'
                      : tone === 'ok'
                        ? 'border-[#b9dfc6] bg-[#eef8f1] text-[#1f6a3c]'
                        : 'border-line bg-accent-soft text-accent'
                  }`}
                >
                  {badge}
                </span>
              )}
              <ChevronRight
                className={`h-3.5 w-3.5 shrink-0 transition-transform duration-150 group-hover:translate-x-0.5 ${
                  tone === 'danger'
                    ? 'text-[#b42318]'
                    : 'text-ink-soft group-hover:text-accent'
                }`}
                strokeWidth={2}
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-2.5 space-y-2 shadow-[0_3px_12px_-6px_rgba(0,122,85,0.14)]">
        <div className="flex items-center gap-2 px-0.5">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg border border-line bg-accent-soft text-accent">
            <Smartphone className="h-3.5 w-3.5" />
          </span>
          <h2 className="text-xs font-semibold text-ink">Android App</h2>
        </div>
        {isApk ? <AppUpdateCard appUpdate={appUpdate} /> : <AppDownloadCard />}
      </section>
    </div>
  );
}
