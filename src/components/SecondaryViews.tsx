import {
  Baby,
  CalendarDays,
  CalendarHeart,
  Check,
  CheckSquare,
  ChevronRight,
  Database,
  Files,
  Globe,
  Images,
  LayoutGrid,
  MapPin,
  Megaphone,
  MoonStar,
  Plus,
  ShoppingBasket,
  Smartphone,
  Trash2,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import type {AppUpdateState} from '../hooks/useAppUpdate';
import {computeEventTiming, type CloudSyncStatus} from '../hooks/useFamilyState';
import {useOnlineStatus} from '../hooks/useOnlineStatus';
import type {AllowedUser, EventItem, FamilyMember, FamilyState, NavTab, QuickModule} from '../types';
import {isNativeAndroidApk} from '../utils/platform';
import {AppDownloadCard, AppUpdateCard} from './ApkFeaturesSection';
import {AppsScriptCard} from './AppsScriptCard';
import {Avatar} from './Avatar';
import {CloudSyncCard} from './CloudSyncCard';
import {FamilyTree} from './FamilyTree';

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
          <span className="text-[11px] text-ink-soft tabular-nums">
            {state.members.length} members
          </span>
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
                      <span className="truncate text-sm font-semibold text-ink">
                        {member.name}
                      </span>
                      <span className="text-xs text-ink-soft">· {member.role}</span>
                    </div>
                    <p className="truncate text-xs text-ink-muted">
                      {member.note || (isActive ? 'Active profile' : 'Tap to view or add note')}
                    </p>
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
  onClearAllData: () => void;
  appUpdate: AppUpdateState;
  syncStatus: CloudSyncStatus;
  syncError: string | null;
  lastSyncedAt: string | null;
  sheetUrl: string | null;
  isOwner: boolean;
  allowedUsers: AllowedUser[];
  userEmail?: string | null;
  onSyncNow: () => Promise<void>;
  onAddAccess: (email: string, name?: string) => Promise<void>;
  onRemoveAccess: (email: string) => Promise<void>;
}

export function MoreView({
  state,
  onSelectTab,
  onOpenModule,
  onOpenDrive,
  onOpenZayaanGallery,
  onClearAllData,
  appUpdate,
  syncStatus,
  syncError,
  lastSyncedAt,
  sheetUrl,
  isOwner,
  allowedUsers,
  userEmail,
  onSyncNow,
  onAddAccess,
  onRemoveAccess,
}: MoreViewProps) {
  const isOnline = useOnlineStatus();
  const isApk = isNativeAndroidApk();
  const [confirmClear, setConfirmClear] = useState(false);

  const pendingTasksCount = state.tasks.filter((t) => !t.completed).length;
  const shoppingLeft = state.shopping.filter((s) => !s.checked).length;
  const milestoneCount = state.milestones?.length ?? 0;
  const hasSavedItems =
    state.tasks.length > 0 ||
    state.events.length > 0 ||
    state.shopping.length > 0 ||
    state.announcements.length > 0 ||
    state.activity.length > 0 ||
    milestoneCount > 0 ||
    state.members.some((m) => Boolean(m.note));

  const links: Array<{
    id: QuickModule;
    label: string;
    desc: string;
    icon: typeof MoonStar;
  }> = [
    {
      id: 'milestones',
      label: 'Milestones & Health',
      desc:
        milestoneCount > 0
          ? `${milestoneCount} record${milestoneCount === 1 ? '' : 's'} tracked`
          : 'Vaccines, growth, doctor visits & firsts',
      icon: Baby,
    },
    {id: 'prayer', label: 'Prayer Times', desc: 'Daily schedule & next prayer', icon: MoonStar},
    {
      id: 'events',
      label: 'Events',
      desc:
        state.events.length > 0
          ? `${state.events.length} scheduled`
          : 'Schedule & manage events',
      icon: CalendarHeart,
    },
    {
      id: 'shopping',
      label: 'Shopping List',
      desc: shoppingLeft > 0 ? `${shoppingLeft} items left to buy` : 'Add groceries & items',
      icon: ShoppingBasket,
    },
    {
      id: 'announcements',
      label: 'Family Notes',
      desc:
        state.announcements.length > 0
          ? `${state.announcements.length} saved notes`
          : 'Post reminders & notes',
      icon: Megaphone,
    },
  ];

  return (
    <div className="space-y-3">
      <section className="rounded-2xl border border-line bg-surface overflow-hidden shadow-2xs">
        <div className="flex items-center gap-2 border-b border-line-subtle bg-canvas/45 px-3.5 py-2.5">
          <LayoutGrid className="h-3.5 w-3.5 text-accent" />
          <h2 className="text-xs font-semibold text-ink">Quick Menu</h2>
        </div>
        <ul className="divide-y divide-line-subtle">
          <li>
            <button
              type="button"
              onClick={onOpenDrive}
              className="flex w-full min-h-[54px] items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-canvas/70 cursor-pointer"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent-soft text-accent">
                <Files className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-ink">Documents</div>
                <div className="text-xs text-ink-muted">
                  PDFs, records &amp; shared files
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-soft" />
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={onOpenZayaanGallery}
              className="flex w-full min-h-[54px] items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-canvas/70 cursor-pointer"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#dfd0bb] bg-[#f1e8dc] text-[#6f4e22]">
                <Images className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-ink">Zayaan Gallery</div>
                <div className="text-xs text-ink-muted">
                  Habibullah Zayaan’s timeline across all folders
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-soft" />
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => onSelectTab('family')}
              className="flex w-full min-h-[54px] items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-canvas/70 cursor-pointer"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent-soft text-accent">
                <Users className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-ink">Family</div>
                <div className="text-xs text-ink-muted">
                  {state.members.length} members &amp; family tree
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-soft" />
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => onSelectTab('tasks')}
              className="flex w-full min-h-[54px] items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-canvas/70 cursor-pointer"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent-soft text-accent">
                <CheckSquare className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-ink">Tasks</div>
                <div className="text-xs text-ink-muted">
                  {pendingTasksCount > 0 ? `${pendingTasksCount} pending tasks` : 'All tasks completed'}
                </div>
              </div>
              <ChevronRight className="h-4 w-4 shrink-0 text-ink-soft" />
            </button>
          </li>
          <li>
            <button
              type="button"
              onClick={() => onSelectTab('calendar')}
              className="flex w-full min-h-[54px] items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-canvas/70 cursor-pointer"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent-soft text-accent">
                <CalendarDays className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-ink">Calendar</div>
                <div className="text-xs text-ink-muted">
                  {state.events.length > 0 ? `${state.events.length} scheduled events` : 'Family calendar & dates'}
                </div>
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
                <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-accent/20 bg-accent-soft text-accent">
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

      <section className="rounded-2xl border border-line bg-surface p-3.5 space-y-2.5 shadow-2xs">
        <div className="flex items-center gap-2">
          <Smartphone className="h-3.5 w-3.5 text-accent" />
          <h2 className="text-xs font-semibold text-ink">Android App</h2>
        </div>
        {isApk ? <AppUpdateCard appUpdate={appUpdate} /> : <AppDownloadCard />}
      </section>

      <section className="rounded-2xl border border-line bg-surface p-3.5 space-y-2.5 shadow-2xs">
        <div className="flex items-center gap-2">
          <Globe className="h-3.5 w-3.5 text-accent" />
          <h2 className="text-xs font-semibold text-ink">Free Access (Apps Script)</h2>
        </div>
        <AppsScriptCard />
      </section>

      <section className="rounded-2xl border border-line bg-surface p-3.5 space-y-2.5 shadow-2xs">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2">
            <Database className="h-3.5 w-3.5 text-accent" />
            <h2 className="text-xs font-semibold text-ink">Storage &amp; Connection</h2>
          </span>
          <span className="inline-flex items-center gap-1 rounded-lg border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-muted">
            {isOnline ? (
              <Wifi className="h-3.5 w-3.5 text-accent" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-ink-muted" />
            )}
            {isOnline ? 'Online' : 'Offline'}
          </span>
        </div>
        <CloudSyncCard
          syncStatus={syncStatus}
          syncError={syncError}
          lastSyncedAt={lastSyncedAt}
          sheetUrl={sheetUrl}
          isOwner={isOwner}
          allowedUsers={allowedUsers}
          userEmail={userEmail}
          onSyncNow={onSyncNow}
          onAddAccess={onAddAccess}
          onRemoveAccess={onRemoveAccess}
        />
        <p className="text-xs text-ink-muted">
          Tasks, events, shopping items, family notes, and milestones save on this device and sync
          to your <span className="font-medium text-ink">Family_Dashboard</span> Google Sheet.
        </p>
        {hasSavedItems && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (!confirmClear) {
                  setConfirmClear(true);
                  return;
                }
                onClearAllData();
                setConfirmClear(false);
              }}
              className={`flex flex-1 min-h-[42px] items-center justify-center gap-2 rounded-xl border px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                confirmClear
                  ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
                  : 'border-line bg-canvas text-ink-muted hover:bg-surface-muted hover:text-ink'
              }`}
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>{confirmClear ? 'Tap again to clear all saved items' : 'Clear saved data'}</span>
            </button>
            {confirmClear && (
              <button
                type="button"
                onClick={() => setConfirmClear(false)}
                className="min-h-[42px] rounded-xl border border-line bg-canvas px-3 text-xs font-medium text-ink cursor-pointer"
              >
                Cancel
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
