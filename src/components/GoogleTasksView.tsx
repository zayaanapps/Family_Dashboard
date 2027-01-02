import {
  AlignLeft,
  ArrowUpDown,
  Calendar,
  Check,
  ChevronDown,
  ChevronRight,
  Clock,
  CornerDownRight,
  ListPlus,
  Plus,
  Star,
  Trash2,
  User,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useState, type FormEvent} from 'react';
import {computeEventTiming} from '../hooks/useFamilyState';
import {syncUserWorkspacePatch} from '../services/userWorkspaceSyncService';
import type {FamilyState, TaskItem} from '../types';
import {readUserScopedItem, writeUserScopedItem} from '../utils/userStorage';
import {BottomSheet} from './BottomSheet';

const DEFAULT_LIST = 'My Tasks';
const STARRED_TAB = '__starred__';
const CUSTOM_LISTS_KEY = 'family_google_tasks_lists_v1';

type SortMode = 'order' | 'date' | 'starred' | 'title';

function loadCustomLists(userEmail?: string | null): string[] {
  try {
    const raw = readUserScopedItem(CUSTOM_LISTS_KEY, CUSTOM_LISTS_KEY, userEmail);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((x): x is string => typeof x === 'string' && x.trim().length > 0 && x !== DEFAULT_LIST)
      : [];
  } catch {
    return [];
  }
}

function saveCustomLists(lists: string[], userEmail?: string | null): void {
  try {
    writeUserScopedItem(CUSTOM_LISTS_KEY, JSON.stringify(lists), userEmail);
  } catch {
    // Ignore storage quota errors.
  }
}

function getIsoWithOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDueTime12h(time24?: string): string {
  if (!time24) return '';
  const match = time24.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return time24;
  const h = Number(match[1]);
  const m = match[2];
  if (!Number.isFinite(h)) return time24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${h12}:${m} ${suffix}`;
}

function getDateMeta(task: TaskItem): {label: string; isOverdue: boolean; isToday: boolean; sortKey: number} | null {
  if (task.dueDateIso) {
    const timing = computeEventTiming(task.dueDateIso);
    const timeSuffix = task.dueTime ? `, ${formatDueTime12h(task.dueTime)}` : '';
    return {
      label: `${timing.dayLabel}${timeSuffix}`,
      isOverdue: !task.completed && timing.dayOffset < 0,
      isToday: timing.dayOffset === 0,
      sortKey: timing.dayOffset,
    };
  }
  if (task.dueLabel && task.dueLabel.trim()) {
    const lower = task.dueLabel.trim().toLowerCase();
    const isToday = lower === 'today';
    const isTomorrow = lower === 'tomorrow';
    return {
      label: task.dueTime ? `${task.dueLabel}, ${formatDueTime12h(task.dueTime)}` : task.dueLabel,
      isOverdue: false,
      isToday,
      sortKey: isToday ? 0 : isTomorrow ? 1 : 50,
    };
  }
  return null;
}

export interface GoogleTasksViewProps {
  state: FamilyState;
  userEmail?: string | null;
  workspaceVersion?: number;
  onToggleTask: (taskId: string) => void;
  onAddTask: (
    title: string,
    assigneeId?: string,
    dueLabel?: string,
    extra?: {
      notes?: string;
      dueDateIso?: string;
      dueTime?: string;
      starred?: boolean;
      listName?: string;
    },
  ) => void;
  onUpdateTask: (taskId: string, patch: Partial<Omit<TaskItem, 'id'>>) => void;
  onToggleStar: (taskId: string) => void;
  onAddSubtask: (taskId: string, title: string) => void;
  onToggleSubtask: (taskId: string, subtaskId: string) => void;
  onDeleteSubtask: (taskId: string, subtaskId: string) => void;
  onDeleteTask: (taskId: string) => void;
  onClearCompleted: () => void;
}

export function GoogleTasksView({
  state,
  userEmail,
  workspaceVersion = 0,
  onToggleTask,
  onAddTask,
  onUpdateTask,
  onToggleStar,
  onAddSubtask,
  onToggleSubtask,
  onDeleteSubtask,
  onDeleteTask,
  onClearCompleted,
}: GoogleTasksViewProps) {
  const [customLists, setCustomLists] = useState<string[]>(() => loadCustomLists(userEmail));
  useEffect(() => {
    setCustomLists(loadCustomLists(userEmail));
  }, [userEmail, workspaceVersion]);
  const [activeList, setActiveList] = useState<string>(DEFAULT_LIST);
  const [sortMode, setSortMode] = useState<SortMode>('order');
  const [showSortMenu, setShowSortMenu] = useState(false);
  const [showCompleted, setShowCompleted] = useState(false);

  // New task composer bottom sheet
  const [showComposer, setShowComposer] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [showNewNotes, setShowNewNotes] = useState(false);
  const [newDateIso, setNewDateIso] = useState('');
  const [newTime, setNewTime] = useState('');
  const [showNewDate, setShowNewDate] = useState(false);
  const [newStarred, setNewStarred] = useState(false);
  const [newAssigneeId, setNewAssigneeId] = useState(state.activeMemberId);

  // Create new list dialog
  const [showNewList, setShowNewList] = useState(false);
  const [newListName, setNewListName] = useState('');

  // Task detail editor bottom sheet
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null);
  const [subtaskDraft, setSubtaskDraft] = useState('');

  const memberMap = useMemo(
    () => new Map(state.members.map((m) => [m.id, m])),
    [state.members],
  );

  // Combine saved custom lists + any listName already present on synced tasks
  const allLists = useMemo(() => {
    const set = new Set<string>([DEFAULT_LIST, ...customLists]);
    for (const t of state.tasks) {
      if (t.listName && t.listName.trim()) {
        set.add(t.listName.trim());
      }
    }
    return Array.from(set);
  }, [customLists, state.tasks]);

  const editingTask = useMemo(
    () => (editingTaskId ? state.tasks.find((t) => t.id === editingTaskId) ?? null : null),
    [editingTaskId, state.tasks],
  );

  const filteredTasks = useMemo(() => {
    if (activeList === STARRED_TAB) {
      return state.tasks.filter((t) => Boolean(t.starred));
    }
    return state.tasks.filter((t) => (t.listName?.trim() || DEFAULT_LIST) === activeList);
  }, [activeList, state.tasks]);

  const sortTasks = (items: TaskItem[]) => {
    const list = [...items];
    if (sortMode === 'date') {
      list.sort((a, b) => {
        const ka = getDateMeta(a)?.sortKey ?? 9999;
        const kb = getDateMeta(b)?.sortKey ?? 9999;
        return ka - kb;
      });
    } else if (sortMode === 'starred') {
      list.sort((a, b) => Number(Boolean(b.starred)) - Number(Boolean(a.starred)));
    } else if (sortMode === 'title') {
      list.sort((a, b) => a.title.localeCompare(b.title));
    }
    return list;
  };

  const openTasks = useMemo(
    () => sortTasks(filteredTasks.filter((t) => !t.completed)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredTasks, sortMode],
  );
  const completedTasks = useMemo(
    () => filteredTasks.filter((t) => t.completed),
    [filteredTasks],
  );

  const starredOpenCount = useMemo(
    () => state.tasks.filter((t) => t.starred && !t.completed).length,
    [state.tasks],
  );

  const openComposer = () => {
    setNewTitle('');
    setNewNotes('');
    setShowNewNotes(false);
    setNewDateIso('');
    setNewTime('');
    setShowNewDate(false);
    setNewStarred(activeList === STARRED_TAB);
    setNewAssigneeId(state.activeMemberId);
    setShowComposer(true);
  };

  const handleCreateTask = (e: FormEvent) => {
    e.preventDefault();
    const title = newTitle.trim();
    if (!title) return;
    const targetList = activeList === STARRED_TAB ? DEFAULT_LIST : activeList;
    const dueLabel = newDateIso ? computeEventTiming(newDateIso).dayLabel : '';
    onAddTask(title, newAssigneeId, dueLabel, {
      notes: newNotes.trim() || undefined,
      dueDateIso: newDateIso || undefined,
      dueTime: newTime || undefined,
      starred: newStarred,
      listName: targetList === DEFAULT_LIST ? undefined : targetList,
    });
    setNewTitle('');
    setNewNotes('');
    setNewDateIso('');
    setNewTime('');
    setShowComposer(false);
  };

  const handleCreateList = (e: FormEvent) => {
    e.preventDefault();
    const name = newListName.trim();
    if (!name || allLists.includes(name)) {
      setShowNewList(false);
      setNewListName('');
      return;
    }
    const next = [...customLists, name];
    setCustomLists(next);
    saveCustomLists(next, userEmail);
    syncUserWorkspacePatch(userEmail, {includeLocalSettings: true});
    setActiveList(name);
    setNewListName('');
    setShowNewList(false);
  };

  const handleDeleteCurrentList = () => {
    if (activeList === DEFAULT_LIST || activeList === STARRED_TAB) return;
    const next = customLists.filter((l) => l !== activeList);
    setCustomLists(next);
    saveCustomLists(next, userEmail);
    syncUserWorkspacePatch(userEmail, {includeLocalSettings: true});
    setActiveList(DEFAULT_LIST);
  };

  const handleSubtaskSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!editingTask || !subtaskDraft.trim()) return;
    onAddSubtask(editingTask.id, subtaskDraft);
    setSubtaskDraft('');
  };

  const sortLabels: Record<SortMode, string> = {
    order: 'My order',
    date: 'Date',
    starred: 'Starred recently',
    title: 'Title',
  };

  const renderTaskRow = (task: TaskItem) => {
    const dateMeta = getDateMeta(task);
    const owner = memberMap.get(task.assigneeId);
    const subtasks = task.subtasks ?? [];
    const doneSubtasks = subtasks.filter((s) => s.completed).length;

    return (
      <div
        key={task.id}
        className="flex items-start gap-2.5 px-3.5 py-2.5 transition-colors hover:bg-[#f4fbf7]"
      >
        <button
          type="button"
          onClick={() => onToggleTask(task.id)}
          aria-label={task.completed ? `Mark "${task.title}" incomplete` : `Complete "${task.title}"`}
          className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.75px] transition-colors cursor-pointer ${
            task.completed
              ? 'border-accent bg-accent text-white'
              : 'border-ink-soft/70 bg-surface text-transparent hover:border-accent'
          }`}
        >
          <Check className="h-3 w-3" strokeWidth={3} />
        </button>

        <button
          type="button"
          onClick={() => setEditingTaskId(task.id)}
          className="min-w-0 flex-1 text-left cursor-pointer"
        >
          <div
            className={`text-[13.5px] leading-snug ${
              task.completed
                ? 'text-ink-soft line-through'
                : 'font-medium text-ink'
            }`}
          >
            {task.title}
          </div>

          {task.notes && !task.completed && (
            <p className="mt-0.5 line-clamp-1 text-[11.5px] text-ink-muted">
              {task.notes}
            </p>
          )}

          {(!task.completed && (dateMeta || subtasks.length > 0 || owner)) && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {dateMeta && (
                <span
                  className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10.5px] font-medium tabular-nums ${
                    dateMeta.isOverdue
                      ? 'border-[#e8b9b1] bg-[#fdf3f1] text-[#b33827]'
                      : dateMeta.isToday
                        ? 'border-accent/35 bg-accent-soft text-accent'
                        : 'border-line bg-canvas text-ink-muted'
                  }`}
                >
                  <Calendar className="h-2.5 w-2.5" />
                  <span>{dateMeta.label}</span>
                </span>
              )}
              {subtasks.length > 0 && (
                <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-ink-soft tabular-nums">
                  <CornerDownRight className="h-2.5 w-2.5" />
                  {doneSubtasks}/{subtasks.length}
                </span>
              )}
              {owner && (
                <span className="text-[10.5px] text-ink-soft">
                  {owner.name.split(' ').pop()}
                </span>
              )}
            </div>
          )}
        </button>

        <button
          type="button"
          onClick={() => onToggleStar(task.id)}
          aria-label={task.starred ? `Remove star from "${task.title}"` : `Star "${task.title}"`}
          className={`mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors cursor-pointer ${
            task.starred
              ? 'text-accent'
              : 'text-ink-soft/75 hover:bg-surface-muted hover:text-ink'
          }`}
        >
          <Star
            className={`h-4 w-4 ${task.starred ? 'fill-current' : ''}`}
            strokeWidth={1.9}
          />
        </button>
      </div>
    );
  };

  return (
    <div className="mx-auto max-w-[480px] space-y-3 pb-20">
      {/* Google Tasks horizontal list tabs */}
      <div className="flex items-center gap-1 overflow-x-auto border-b border-line px-1 pb-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        <button
          type="button"
          onClick={() => setActiveList(STARRED_TAB)}
          aria-label="Starred tasks"
          className={`relative inline-flex shrink-0 items-center gap-1 px-3 py-2.5 text-xs font-semibold transition-colors cursor-pointer ${
            activeList === STARRED_TAB ? 'text-accent' : 'text-ink-muted hover:text-ink'
          }`}
        >
          <Star
            className={`h-4 w-4 ${activeList === STARRED_TAB ? 'fill-current' : ''}`}
            strokeWidth={2}
          />
          {starredOpenCount > 0 && (
            <span className="text-[10.5px] tabular-nums">{starredOpenCount}</span>
          )}
          {activeList === STARRED_TAB && (
            <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-accent" />
          )}
        </button>

        {allLists.map((listName) => {
          const isSelected = activeList === listName;
          return (
            <button
              key={listName}
              type="button"
              onClick={() => setActiveList(listName)}
              className={`relative shrink-0 whitespace-nowrap px-3 py-2.5 text-[13px] font-semibold transition-colors cursor-pointer ${
                isSelected ? 'text-accent' : 'text-ink-muted hover:text-ink'
              }`}
            >
              {listName}
              {isSelected && (
                <span className="absolute inset-x-2 bottom-0 h-[3px] rounded-t-full bg-accent" />
              )}
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setShowNewList(true)}
          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap px-3 py-2.5 text-[12.5px] font-medium text-ink-muted hover:text-accent cursor-pointer"
        >
          <ListPlus className="h-3.5 w-3.5" />
          <span>New list</span>
        </button>
      </div>

      {/* Main Google Tasks card */}
      <section className="overflow-hidden rounded-[20px] border border-line border-t-[4px] border-t-accent bg-surface shadow-[0_8px_24px_-12px_rgba(0,122,85,0.18)]">
        <div className="relative flex items-center justify-between gap-2 border-b border-line-subtle px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="truncate font-display text-[15px] font-bold tracking-tight text-ink">
              {activeList === STARRED_TAB ? 'Starred' : activeList}
            </h2>
            {openTasks.length > 0 && (
              <span className="text-[11px] font-medium text-ink-soft tabular-nums">
                {openTasks.length}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {activeList !== DEFAULT_LIST &&
              activeList !== STARRED_TAB &&
              filteredTasks.length === 0 && (
                <button
                  type="button"
                  onClick={handleDeleteCurrentList}
                  aria-label={`Delete list ${activeList}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            <button
              type="button"
              onClick={() => setShowSortMenu((v) => !v)}
              aria-label="Sort tasks"
              className="inline-flex h-8 items-center gap-1 rounded-lg border border-line bg-canvas px-2 text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
            >
              <ArrowUpDown className="h-3 w-3" />
              <span>{sortLabels[sortMode]}</span>
            </button>
          </div>

          {showSortMenu && (
            <div className="absolute right-3 top-11 z-20 w-44 overflow-hidden rounded-xl border border-line bg-surface py-1 shadow-[0_12px_28px_-10px_rgba(15,35,29,0.25)]">
              <div className="px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-ink-soft">
                Sort by
              </div>
              {(['order', 'date', 'starred', 'title'] as SortMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setSortMode(mode);
                    setShowSortMenu(false);
                  }}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-ink hover:bg-[#f4fbf7] cursor-pointer"
                >
                  <span>{sortLabels[mode]}</span>
                  {sortMode === mode && <Check className="h-3.5 w-3.5 text-accent" />}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Open tasks list */}
        {openTasks.length === 0 ? (
          <div className="px-5 py-10 text-center">
            <p className="text-sm font-semibold text-ink">
              {activeList === STARRED_TAB ? 'No starred tasks' : 'No tasks yet'}
            </p>
            <p className="mt-1 text-xs text-ink-muted">
              {activeList === STARRED_TAB
                ? 'Star important tasks to find them quickly here.'
                : 'Tap + below to add your first task.'}
            </p>
          </div>
        ) : (
          <div className="divide-y divide-line-subtle">
            {openTasks.map(renderTaskRow)}
          </div>
        )}

        {/* Collapsible Completed section (signature Google Tasks pattern) */}
        {completedTasks.length > 0 && (
          <div className="border-t border-line">
            <div className="flex items-center justify-between px-3.5 py-2.5">
              <button
                type="button"
                onClick={() => setShowCompleted((v) => !v)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-ink cursor-pointer"
              >
                {showCompleted ? (
                  <ChevronDown className="h-4 w-4" />
                ) : (
                  <ChevronRight className="h-4 w-4" />
                )}
                <span>Completed ({completedTasks.length})</span>
              </button>
              {showCompleted && (
                <button
                  type="button"
                  onClick={onClearCompleted}
                  className="text-[11px] font-medium text-accent hover:underline cursor-pointer"
                >
                  Delete all completed
                </button>
              )}
            </div>
            {showCompleted && (
              <div className="divide-y divide-line-subtle border-t border-line-subtle bg-canvas/40">
                {completedTasks.map(renderTaskRow)}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Google Tasks Floating Action Button (+) */}
      <button
        type="button"
        onClick={openComposer}
        aria-label="Create new task"
        className="fixed bottom-24 right-5 z-30 inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-accent text-white shadow-[0_10px_24px_-6px_rgba(0,122,85,0.55)] transition-transform duration-150 hover:scale-105 hover:bg-accent-hover active:scale-95 cursor-pointer"
      >
        <Plus className="h-7 w-7" strokeWidth={2.3} />
      </button>

      {/* New Task Composer Sheet */}
      <BottomSheet
        open={showComposer}
        title="New task"
        subtitle={activeList === STARRED_TAB ? 'Added to My Tasks (Starred)' : activeList}
        onClose={() => setShowComposer(false)}
      >
        <form onSubmit={handleCreateTask} className="space-y-3">
          <input
            type="text"
            autoFocus
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="New task"
            aria-label="Task title"
            className="w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm font-medium text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />

          {showNewNotes && (
            <textarea
              rows={2}
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="Add details"
              aria-label="Task details"
              className="w-full resize-none rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />
          )}

          {showNewDate && (
            <div className="space-y-2 rounded-xl border border-line-subtle bg-[#f4fbf7] p-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  {label: 'Today', iso: getIsoWithOffset(0)},
                  {label: 'Tomorrow', iso: getIsoWithOffset(1)},
                  {label: 'Next week', iso: getIsoWithOffset(7)},
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setNewDateIso(opt.iso)}
                    className={`rounded-lg border px-2 py-1 text-[11px] font-medium cursor-pointer ${
                      newDateIso === opt.iso
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-surface text-ink-muted'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
                {newDateIso && (
                  <button
                    type="button"
                    onClick={() => {
                      setNewDateIso('');
                      setNewTime('');
                    }}
                    className="inline-flex items-center gap-0.5 text-[11px] text-ink-soft hover:text-ink cursor-pointer"
                  >
                    <X className="h-3 w-3" /> Clear
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={newDateIso}
                  onChange={(e) => setNewDateIso(e.target.value)}
                  aria-label="Due date"
                  className="h-9 rounded-lg border border-line bg-surface px-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
                <input
                  type="time"
                  value={newTime}
                  onChange={(e) => setNewTime(e.target.value)}
                  aria-label="Due time"
                  className="h-9 rounded-lg border border-line bg-surface px-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          )}

          {/* Member assignee strip */}
          <div className="flex flex-wrap items-center gap-1.5">
            <User className="h-3.5 w-3.5 text-ink-soft" />
            {state.members.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setNewAssigneeId(m.id)}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  newAssigneeId === m.id
                    ? 'bg-accent-soft text-accent font-semibold'
                    : 'bg-canvas text-ink-muted hover:text-ink'
                }`}
              >
                {m.name.split(' ').pop()}
              </button>
            ))}
          </div>

          <div className="flex items-center justify-between border-t border-line-subtle pt-2.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowNewNotes((v) => !v)}
                aria-label="Add details"
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  showNewNotes || newNotes ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:bg-canvas'
                }`}
              >
                <AlignLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setShowNewDate((v) => !v)}
                aria-label="Set date and time"
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  showNewDate || newDateIso ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:bg-canvas'
                }`}
              >
                <Clock className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setNewStarred((v) => !v)}
                aria-label="Star task"
                className={`inline-flex h-9 w-9 items-center justify-center rounded-xl transition-colors cursor-pointer ${
                  newStarred ? 'bg-accent-soft text-accent' : 'text-ink-muted hover:bg-canvas'
                }`}
              >
                <Star className={`h-4 w-4 ${newStarred ? 'fill-current' : ''}`} />
              </button>
            </div>

            <button
              type="submit"
              disabled={!newTitle.trim()}
              className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-45 cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* New List Sheet */}
      <BottomSheet
        open={showNewList}
        title="Create new list"
        onClose={() => setShowNewList(false)}
      >
        <form onSubmit={handleCreateList} className="space-y-3">
          <input
            type="text"
            autoFocus
            value={newListName}
            onChange={(e) => setNewListName(e.target.value)}
            placeholder="Enter list title"
            aria-label="New list title"
            className="w-full rounded-xl border border-line bg-canvas px-3 py-2.5 text-sm text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowNewList(false)}
              className="rounded-xl border border-line bg-canvas px-3.5 py-2 text-xs font-medium text-ink-muted cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!newListName.trim()}
              className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover disabled:opacity-45 cursor-pointer"
            >
              Done
            </button>
          </div>
        </form>
      </BottomSheet>

      {/* Task Detail Editor Sheet (Google Tasks-style full editor + subtasks) */}
      <BottomSheet
        open={editingTask !== null}
        title="Task details"
        subtitle={editingTask?.listName || DEFAULT_LIST}
        onClose={() => {
          setEditingTaskId(null);
          setSubtaskDraft('');
        }}
      >
        {editingTask && (
          <div className="space-y-3">
            <div className="flex items-start gap-2.5">
              <button
                type="button"
                onClick={() => onToggleTask(editingTask.id)}
                aria-label="Toggle completed"
                className={`mt-2 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-[1.75px] cursor-pointer ${
                  editingTask.completed
                    ? 'border-accent bg-accent text-white'
                    : 'border-ink-soft/70 bg-surface text-transparent'
                }`}
              >
                <Check className="h-3 w-3" strokeWidth={3} />
              </button>
              <input
                type="text"
                value={editingTask.title}
                onChange={(e) => onUpdateTask(editingTask.id, {title: e.target.value})}
                aria-label="Edit task title"
                className="min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 py-2 text-sm font-semibold text-ink focus:border-accent focus:outline-none"
              />
              <button
                type="button"
                onClick={() => onToggleStar(editingTask.id)}
                aria-label="Toggle star"
                className={`mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full cursor-pointer ${
                  editingTask.starred ? 'text-accent' : 'text-ink-soft hover:text-ink'
                }`}
              >
                <Star className={`h-4 w-4 ${editingTask.starred ? 'fill-current' : ''}`} />
              </button>
            </div>

            <textarea
              rows={2}
              value={editingTask.notes ?? ''}
              onChange={(e) =>
                onUpdateTask(editingTask.id, {notes: e.target.value || undefined})
              }
              placeholder="Add details"
              aria-label="Task notes"
              className="w-full resize-none rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />

            <div className="grid grid-cols-2 gap-2">
              <input
                type="date"
                value={editingTask.dueDateIso ?? ''}
                onChange={(e) =>
                  onUpdateTask(editingTask.id, {dueDateIso: e.target.value || undefined})
                }
                aria-label="Task due date"
                className="h-9 rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
              />
              <input
                type="time"
                value={editingTask.dueTime ?? ''}
                onChange={(e) =>
                  onUpdateTask(editingTask.id, {dueTime: e.target.value || undefined})
                }
                aria-label="Task due time"
                className="h-9 rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink focus:border-accent focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-2">
              <select
                value={editingTask.listName || DEFAULT_LIST}
                onChange={(e) =>
                  onUpdateTask(editingTask.id, {
                    listName: e.target.value === DEFAULT_LIST ? undefined : e.target.value,
                  })
                }
                aria-label="Move to list"
                className="h-9 rounded-xl border border-line bg-canvas px-2.5 text-xs font-medium text-ink focus:border-accent focus:outline-none cursor-pointer"
              >
                {allLists.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>

              <select
                value={editingTask.assigneeId}
                onChange={(e) => onUpdateTask(editingTask.id, {assigneeId: e.target.value})}
                aria-label="Assign member"
                className="h-9 rounded-xl border border-line bg-canvas px-2.5 text-xs font-medium text-ink focus:border-accent focus:outline-none cursor-pointer"
              >
                {state.members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Subtasks */}
            <div className="rounded-xl border border-line-subtle bg-[#f4fbf7] p-2.5 space-y-2">
              <div className="text-[11px] font-semibold text-ink-muted">Subtasks</div>
              {(editingTask.subtasks ?? []).length > 0 && (
                <div className="space-y-1.5">
                  {(editingTask.subtasks ?? []).map((st) => (
                    <div key={st.id} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onToggleSubtask(editingTask.id, st.id)}
                        aria-label={`Toggle subtask ${st.title}`}
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full border cursor-pointer ${
                          st.completed
                            ? 'border-accent bg-accent text-white'
                            : 'border-ink-soft/70 bg-surface text-transparent'
                        }`}
                      >
                        <Check className="h-2.5 w-2.5" strokeWidth={3} />
                      </button>
                      <span
                        className={`min-w-0 flex-1 text-xs ${
                          st.completed ? 'text-ink-soft line-through' : 'text-ink'
                        }`}
                      >
                        {st.title}
                      </span>
                      <button
                        type="button"
                        onClick={() => onDeleteSubtask(editingTask.id, st.id)}
                        aria-label={`Delete subtask ${st.title}`}
                        className="text-ink-soft hover:text-[#9b3d2b] cursor-pointer"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
              <form onSubmit={handleSubtaskSubmit} className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={subtaskDraft}
                  onChange={(e) => setSubtaskDraft(e.target.value)}
                  placeholder="Add subtask"
                  aria-label="Add subtask"
                  className="h-8 min-w-0 flex-1 rounded-lg border border-line bg-surface px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg border border-line bg-surface px-2.5 text-xs font-medium text-accent hover:bg-accent-soft cursor-pointer"
                >
                  Add
                </button>
              </form>
            </div>

            <div className="flex items-center justify-between border-t border-line-subtle pt-2.5">
              <button
                type="button"
                onClick={() => {
                  onDeleteTask(editingTask.id);
                  setEditingTaskId(null);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-medium text-[#9b3d2b] hover:bg-[#fdf5f3] cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete task</span>
              </button>
              <button
                type="button"
                onClick={() => setEditingTaskId(null)}
                className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
