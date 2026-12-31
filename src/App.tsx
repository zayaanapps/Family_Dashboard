import {
  ArrowLeft,
  Check,
  Images,
  MapPin,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {useEffect, useState, type FormEvent} from 'react';
import {ApkControlsContent} from './components/ApkFeaturesSection';
import {AppUpdatePrompt} from './components/AppUpdatePrompt';
import {Avatar} from './components/Avatar';
import {BottomNav} from './components/BottomNav';
import {BottomSheet} from './components/BottomSheet';
import {DriveBrowser} from './components/DriveBrowser';
import {HomeDashboard} from './components/HomeDashboard';
import {OfflineIndicator} from './components/OfflineIndicator';
import {CalendarView, FamilyView, MoreView, TasksView} from './components/SecondaryViews';
import {SideNav} from './components/SideNav';
import {ZayaanGallery} from './components/ZayaanGallery';
import {getNextPrayer, PRAYER_TIMES} from './data/seed';
import {useAppPreferences} from './hooks/useAppPreferences';
import {useAppUpdate} from './hooks/useAppUpdate';
import {computeEventTiming, useFamilyState} from './hooks/useFamilyState';
import type {FamilyMember, NavTab, QuickModule} from './types';
import {isNativeAndroidApk} from './utils/platform';

const TAB_TITLES: Record<NavTab, string> = {
  home: 'Family Dashboard',
  family: 'Family',
  tasks: 'Tasks',
  calendar: 'Calendar',
  more: 'More',
};

function todayIso(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function App() {
  const {
    state,
    toggleTask,
    addTask,
    deleteTask,
    clearCompletedTasks,
    toggleShopping,
    addShoppingItem,
    deleteShoppingItem,
    clearCheckedShopping,
    addEvent,
    deleteEvent,
    addAnnouncement,
    deleteAnnouncement,
    setActiveMember,
    updateMemberNote,
    clearAllData,
  } = useFamilyState();

  const {
    prefs,
    setHapticsEnabled,
    setTextScale,
    triggerHaptic,
    wakeLockActive,
    wakeLockSupported,
    toggleWakeLock,
    isFullscreen,
    toggleFullscreen,
  } = useAppPreferences();
  const isApk = isNativeAndroidApk();
  const appUpdate = useAppUpdate();

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [driveSection, setDriveSection] = useState<'none' | 'drive' | 'gallery'>('none');
  const [showApkMenu, setShowApkMenu] = useState(false);
  const [openModule, setOpenModule] = useState<QuickModule | null>(null);
  const [selectedMember, setSelectedMember] = useState<FamilyMember | null>(null);

  const [shoppingDraft, setShoppingDraft] = useState('');
  const [shoppingQty, setShoppingQty] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(() => todayIso(new Date()));
  const [eventTime, setEventTime] = useState('18:00');
  const [eventLocation, setEventLocation] = useState('');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');
  const [memberNoteDraft, setMemberNoteDraft] = useState('');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    setMemberNoteDraft(selectedMember?.note ?? '');
  }, [selectedMember]);

  const activeMember =
    state.members.find((m) => m.id === state.activeMemberId) ?? state.members[0];
  const pendingCount = state.tasks.filter((t) => !t.completed).length;
  const memberMap = new Map(state.members.map((m) => [m.id, m]));
  const nextPrayer = getNextPrayer(now);

  const handleShoppingSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!shoppingDraft.trim()) return;
    triggerHaptic(10);
    addShoppingItem(shoppingDraft, shoppingQty || '1');
    setShoppingDraft('');
    setShoppingQty('');
  };

  const handleQuickEventSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim()) return;
    triggerHaptic(10);
    addEvent({
      title: eventTitle,
      dateIso: eventDate,
      time: eventTime,
      location: eventLocation,
      category: 'Family',
    });
    setEventTitle('');
    setEventLocation('');
  };

  const handleNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!noteTitle.trim() && !noteBody.trim()) return;
    triggerHaptic(10);
    addAnnouncement(noteTitle, noteBody);
    setNoteTitle('');
    setNoteBody('');
  };

  const handleMemberNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedMember) return;
    triggerHaptic(10);
    updateMemberNote(selectedMember.id, memberNoteDraft);
    setSelectedMember({...selectedMember, note: memberNoteDraft.trim()});
  };

  const handleSelectTab = (tab: NavTab) => {
    triggerHaptic();
    setDriveSection('none');
    setActiveTab(tab);
  };

  const handleToggleTask = (taskId: string) => {
    triggerHaptic(12);
    toggleTask(taskId);
  };

  const handleToggleShopping = (itemId: string) => {
    triggerHaptic(12);
    toggleShopping(itemId);
  };

  const openDrive = () => {
    triggerHaptic();
    setDriveSection('drive');
  };

  const openZayaanGallery = () => {
    triggerHaptic();
    setDriveSection('gallery');
  };

  const apkControls = {
    hapticsEnabled: prefs.hapticsEnabled,
    onToggleHaptics: setHapticsEnabled,
    textScale: prefs.textScale,
    onChangeTextScale: setTextScale,
    wakeLockActive,
    wakeLockSupported,
    onToggleWakeLock: toggleWakeLock,
    isFullscreen,
    onToggleFullscreen: toggleFullscreen,
    onTriggerHaptic: triggerHaptic,
    appUpdate,
  };

  const pageTitle =
    driveSection === 'drive'
      ? 'Family Drive'
      : driveSection === 'gallery'
        ? 'Zayaan Gallery'
        : activeTab === 'home'
          ? state.familyName
          : TAB_TITLES[activeTab];

  const sortedEvents = state.events
    .map((ev) => ({
      ...ev,
      ...computeEventTiming(ev.dateIso, ev.dayOffset, ev.dayLabel),
    }))
    .sort((a, b) => a.dayOffset - b.dayOffset);

  const boughtCount = state.shopping.filter((s) => s.checked).length;

  return (
    <div className="flex min-h-dvh bg-canvas text-ink">
      <SideNav
        activeTab={activeTab}
        familyName={state.familyName}
        pendingCount={pendingCount}
        onSelect={handleSelectTab}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact sticky top header */}
        <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur-md pt-safe">
          <div className="mx-auto flex h-[52px] lg:h-14 max-w-5xl items-center justify-between gap-3 px-3.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              {driveSection !== 'none' ? (
                <button
                  type="button"
                  onClick={() => setDriveSection('none')}
                  aria-label="Back to dashboard"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              ) : (
                <img
                  src={`${import.meta.env.BASE_URL}pwa-192x192.png`}
                  alt=""
                  className="h-7 w-7 shrink-0 rounded-lg lg:hidden"
                  referrerPolicy="no-referrer"
                />
              )}
              <span className="truncate font-display text-[15px] font-semibold tracking-tight text-ink">
                {pageTitle}
              </span>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {isApk && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic();
                    setShowApkMenu(true);
                  }}
                  aria-label={
                    appUpdate.status === 'available'
                      ? 'Open Android app menu (update available)'
                      : 'Open Android app menu'
                  }
                  title={
                    appUpdate.status === 'available' ? 'Update available' : 'App menu'
                  }
                  className="relative inline-flex h-10 w-10 items-center justify-center rounded-xl bg-accent-soft text-accent transition-colors hover:bg-accent/15 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                >
                  <SlidersHorizontal className="h-4 w-4" strokeWidth={2} />
                  {appUpdate.status === 'available' && (
                    <span
                      className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-[#be2c4a] ring-2 ring-surface"
                      aria-hidden="true"
                    />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedMember(activeMember)}
                aria-label={`Open profile for ${activeMember.name}`}
                className="inline-flex h-10 min-w-[40px] items-center justify-center rounded-full transition-transform active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <Avatar member={activeMember} size="sm" />
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-5xl flex-1 px-3.5 pt-3 pb-[76px] sm:px-5 lg:py-5 lg:pb-8">
          {driveSection === 'drive' ? (
            <DriveBrowser onOpenZayaanGallery={openZayaanGallery} />
          ) : driveSection === 'gallery' ? (
            <ZayaanGallery onOpenDrive={openDrive} />
          ) : (
            <>
              {activeTab === 'home' && (
                <HomeDashboard
                  state={state}
                  now={now}
                  onSelectTab={handleSelectTab}
                  onOpenModule={setOpenModule}
                  onOpenDrive={openDrive}
                  onOpenZayaanGallery={openZayaanGallery}
                  onSelectMember={setSelectedMember}
                  onToggleTask={handleToggleTask}
                />
              )}
              {activeTab === 'family' && (
                <FamilyView state={state} onSelectMember={setSelectedMember} />
              )}
              {activeTab === 'tasks' && (
                <TasksView
                  state={state}
                  onToggleTask={handleToggleTask}
                  onAddTask={addTask}
                  onDeleteTask={deleteTask}
                  onClearCompleted={clearCompletedTasks}
                />
              )}
              {activeTab === 'calendar' && (
                <CalendarView
                  state={state}
                  now={now}
                  onAddEvent={addEvent}
                  onDeleteEvent={deleteEvent}
                />
              )}
              {activeTab === 'more' && (
                <MoreView
                  state={state}
                  onOpenModule={setOpenModule}
                  onOpenDrive={openDrive}
                  onOpenZayaanGallery={openZayaanGallery}
                  onClearAllData={clearAllData}
                  apkControls={apkControls}
                />
              )}
            </>
          )}
        </main>
      </div>

      <BottomNav
        activeTab={activeTab}
        pendingCount={pendingCount}
        onSelect={handleSelectTab}
      />

      <OfflineIndicator />

      {/* Prayer sheet */}
      <BottomSheet
        open={openModule === 'prayer'}
        title="Prayer Times"
        subtitle={`Next: ${nextPrayer.prayer.name} ${nextPrayer.remaining}`}
        onClose={() => setOpenModule(null)}
      >
        <ul className="divide-y divide-line-subtle">
          {PRAYER_TIMES.map((p) => {
            const isNext = p.id === nextPrayer.prayer.id;
            return (
              <li
                key={p.id}
                className="flex min-h-[46px] items-center justify-between gap-3 py-2"
              >
                <span className={`text-sm ${isNext ? 'font-semibold text-accent' : 'text-ink'}`}>
                  {p.name}
                  {isNext && (
                    <span className="ml-2 text-[11px] font-medium text-accent/80">Next</span>
                  )}
                </span>
                <span
                  className={`text-sm tabular-nums ${
                    isNext ? 'font-semibold text-accent' : 'text-ink-muted'
                  }`}
                >
                  {p.time}
                </span>
              </li>
            );
          })}
        </ul>
      </BottomSheet>

      {/* Events quick sheet with add & delete */}
      <BottomSheet
        open={openModule === 'events'}
        title="Events"
        subtitle={`${sortedEvents.length} scheduled`}
        onClose={() => setOpenModule(null)}
      >
        <form onSubmit={handleQuickEventSubmit} className="mb-3 space-y-2">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="New event title…"
              aria-label="New event title"
              className="min-h-[42px] flex-1 rounded-xl border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex h-[42px] shrink-0 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <input
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              aria-label="Event date"
              className="min-h-[38px] rounded-xl border border-line bg-canvas px-2 text-xs text-ink focus:border-accent focus:outline-none"
            />
            <input
              type="time"
              value={eventTime}
              onChange={(e) => setEventTime(e.target.value)}
              aria-label="Event time"
              className="min-h-[38px] rounded-xl border border-line bg-canvas px-2 text-xs text-ink focus:border-accent focus:outline-none"
            />
            <input
              type="text"
              value={eventLocation}
              onChange={(e) => setEventLocation(e.target.value)}
              placeholder="Location"
              aria-label="Event location"
              className="min-h-[38px] rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />
          </div>
        </form>

        {sortedEvents.length === 0 ? (
          <p className="py-4 text-center text-xs text-ink-muted">
            No events scheduled yet. Add one above.
          </p>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {sortedEvents.map((ev) => (
              <li key={ev.id} className="flex items-center justify-between gap-2 py-2.5">
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-sm font-semibold text-ink">{ev.title}</span>
                    <span className="shrink-0 text-xs font-medium text-accent tabular-nums">
                      {ev.dayLabel}
                    </span>
                  </div>
                  <p className="mt-0.5 flex items-center gap-1.5 text-xs text-ink-muted tabular-nums">
                    <span>{ev.timeLabel}</span>
                    <span aria-hidden="true">·</span>
                    <MapPin className="h-3 w-3 shrink-0" />
                    <span className="truncate">{ev.location}</span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteEvent(ev.id)}
                  aria-label={`Delete event ${ev.title}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </BottomSheet>

      {/* Shopping sheet with qty, add, delete, and clear bought */}
      <BottomSheet
        open={openModule === 'shopping'}
        title="Shopping List"
        subtitle={`${state.shopping.filter((s) => !s.checked).length} items left`}
        onClose={() => setOpenModule(null)}
      >
        <form onSubmit={handleShoppingSubmit} className="mb-3 flex items-center gap-1.5">
          <input
            type="text"
            value={shoppingDraft}
            onChange={(e) => setShoppingDraft(e.target.value)}
            placeholder="Item to buy…"
            aria-label="New shopping item"
            className="min-h-[42px] min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />
          <input
            type="text"
            value={shoppingQty}
            onChange={(e) => setShoppingQty(e.target.value)}
            placeholder="Qty"
            aria-label="Quantity"
            className="min-h-[42px] w-16 shrink-0 rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex h-[42px] shrink-0 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </form>

        {state.shopping.length === 0 ? (
          <p className="py-4 text-center text-xs text-ink-muted">
            Your shopping list is empty. Add an item above.
          </p>
        ) : (
          <>
            <ul className="divide-y divide-line-subtle">
              {state.shopping.map((item) => (
                <li key={item.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleToggleShopping(item.id)}
                    className="flex min-w-0 flex-1 min-h-[46px] items-center gap-3 py-2 text-left cursor-pointer"
                  >
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        item.checked
                          ? 'border-accent bg-accent text-white'
                          : 'border-line bg-surface text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
                    </span>
                    <span
                      className={`flex-1 truncate text-sm ${
                        item.checked ? 'text-ink-soft line-through' : 'font-medium text-ink'
                      }`}
                    >
                      {item.label}
                    </span>
                    <span className="text-xs text-ink-soft tabular-nums">{item.qty}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteShoppingItem(item.id)}
                    aria-label={`Remove ${item.label}`}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </li>
              ))}
            </ul>
            {boughtCount > 0 && (
              <div className="mt-2 border-t border-line-subtle pt-2 text-right">
                <button
                  type="button"
                  onClick={clearCheckedShopping}
                  className="text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
                >
                  Clear bought ({boughtCount})
                </button>
              </div>
            )}
          </>
        )}
      </BottomSheet>

      {/* Family Notes / Announcements sheet with create & delete */}
      <BottomSheet
        open={openModule === 'announcements'}
        title="Family Notes"
        subtitle={`${state.announcements.length} saved notes`}
        onClose={() => setOpenModule(null)}
      >
        <form onSubmit={handleNoteSubmit} className="mb-3 space-y-2">
          <input
            type="text"
            value={noteTitle}
            onChange={(e) => setNoteTitle(e.target.value)}
            placeholder="Note title…"
            aria-label="Note title"
            className="min-h-[40px] w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />
          <div className="flex items-end gap-2">
            <textarea
              rows={2}
              value={noteBody}
              onChange={(e) => setNoteBody(e.target.value)}
              placeholder="Write a family reminder or note…"
              aria-label="Note details"
              className="flex-1 resize-none rounded-xl border border-line bg-canvas px-3 py-2 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex h-[40px] shrink-0 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              Save
            </button>
          </div>
        </form>

        {state.announcements.length === 0 ? (
          <p className="py-4 text-center text-xs text-ink-muted">
            No family notes saved yet. Add one above.
          </p>
        ) : (
          <ul className="divide-y divide-line-subtle">
            {state.announcements.map((note) => (
              <li key={note.id} className="flex items-start justify-between gap-2 py-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-ink">{note.title}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-ink-muted">{note.body}</p>
                  <p className="mt-1.5 text-[11px] text-ink-soft tabular-nums">
                    {memberMap.get(note.authorId)?.name ?? 'Family'} · {note.timeLabel}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => deleteAnnouncement(note.id)}
                  aria-label={`Delete note ${note.title}`}
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </BottomSheet>

      {/* Member quick sheet with editable status note */}
      <BottomSheet
        open={selectedMember !== null}
        title={selectedMember?.name ?? ''}
        subtitle={selectedMember?.role}
        onClose={() => setSelectedMember(null)}
      >
        {selectedMember && (
          <div className="space-y-3">
            <div className="flex items-center gap-3">
              <Avatar member={selectedMember} size="lg" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">
                  {selectedMember.note || 'No status note set'}
                </p>
                <p className="text-xs text-ink-muted tabular-nums">
                  {
                    state.tasks.filter(
                      (t) => t.assigneeId === selectedMember.id && !t.completed,
                    ).length
                  }{' '}
                  open tasks assigned
                </p>
              </div>
            </div>

            <form onSubmit={handleMemberNoteSubmit} className="flex items-center gap-2">
              <input
                type="text"
                value={memberNoteDraft}
                onChange={(e) => setMemberNoteDraft(e.target.value)}
                placeholder="Update status note…"
                aria-label="Member status note"
                className="min-h-[40px] flex-1 rounded-xl border border-line bg-canvas px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                className="inline-flex h-[40px] shrink-0 items-center rounded-xl border border-line bg-canvas px-3 text-xs font-medium text-ink hover:bg-surface-muted cursor-pointer"
              >
                Save note
              </button>
            </form>

            {selectedMember.id === 'zayaan' && (
              <button
                type="button"
                onClick={() => {
                  setSelectedMember(null);
                  openZayaanGallery();
                }}
                className="flex w-full min-h-[44px] items-center justify-center gap-2 rounded-xl border border-line bg-[#f6efe5] px-4 py-2 text-sm font-medium text-[#6f4e22] transition-colors hover:bg-[#efe3d1] cursor-pointer"
              >
                <Images className="h-4 w-4" />
                <span>Open Zayaan Photo Gallery</span>
              </button>
            )}

            {selectedMember.id !== state.activeMemberId && (
              <button
                type="button"
                onClick={() => {
                  setActiveMember(selectedMember.id);
                  setSelectedMember(null);
                }}
                className="w-full min-h-[44px] rounded-xl bg-accent px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-accent-hover cursor-pointer"
              >
                Switch active profile to {selectedMember.name}
              </button>
            )}

            <div className="border-t border-line-subtle pt-2.5">
              <h3 className="mb-1.5 text-xs font-semibold text-ink-muted">Assigned Tasks</h3>
              {state.tasks.filter((t) => t.assigneeId === selectedMember.id).length === 0 ? (
                <p className="text-xs text-ink-soft">No tasks assigned right now.</p>
              ) : (
                <ul className="divide-y divide-line-subtle">
                  {state.tasks
                    .filter((t) => t.assigneeId === selectedMember.id)
                    .map((task) => (
                      <li key={task.id}>
                        <button
                          type="button"
                          onClick={() => toggleTask(task.id)}
                          className="flex w-full min-h-[44px] items-center gap-2.5 py-2 text-left cursor-pointer"
                        >
                          <span
                            className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                              task.completed
                                ? 'border-accent bg-accent text-white'
                                : 'border-line bg-surface text-transparent'
                            }`}
                            aria-hidden="true"
                          >
                            <Check className="h-3 w-3" strokeWidth={2.5} />
                          </span>
                          <span
                            className={`flex-1 truncate text-xs ${
                              task.completed ? 'text-ink-soft line-through' : 'text-ink'
                            }`}
                          >
                            {task.title}
                          </span>
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </BottomSheet>

      {/* APK-only Android Quick Menu Sheet */}
      {isApk && (
        <BottomSheet
          open={showApkMenu}
          title="App Menu & Updates"
          subtitle={`Family Dashboard v${appUpdate.installedVersion}`}
          onClose={() => setShowApkMenu(false)}
        >
          <ApkControlsContent
            {...apkControls}
            onOpenDrive={openDrive}
            onCloseMenu={() => setShowApkMenu(false)}
          />
        </BottomSheet>
      )}

      {/* Self-update prompt shown at APK opening or when triggered from menu */}
      <AppUpdatePrompt update={appUpdate} onTriggerHaptic={triggerHaptic} />
    </div>
  );
}
