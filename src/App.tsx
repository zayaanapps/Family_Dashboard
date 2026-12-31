import {ArrowLeft, Check, MapPin, Plus, SlidersHorizontal} from 'lucide-react';
import {useEffect, useState, type FormEvent} from 'react';
import {ApkControlsContent} from './components/ApkFeaturesSection';
import {AppUpdatePrompt} from './components/AppUpdatePrompt';
import {Avatar} from './components/Avatar';
import {BottomNav} from './components/BottomNav';
import {BottomSheet} from './components/BottomSheet';
import {DriveBrowser} from './components/DriveBrowser';
import {HomeDashboard} from './components/HomeDashboard';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PWAInstallButton} from './components/PWAInstallButton';
import {CalendarView, FamilyView, MoreView, TasksView} from './components/SecondaryViews';
import {SideNav} from './components/SideNav';
import {getNextPrayer, PRAYER_TIMES} from './data/seed';
import {useAppPreferences} from './hooks/useAppPreferences';
import {useAppUpdate} from './hooks/useAppUpdate';
import {useFamilyState} from './hooks/useFamilyState';
import type {FamilyMember, NavTab, QuickModule} from './types';
import {isNativeAndroidApk} from './utils/platform';

const TAB_TITLES: Record<NavTab, string> = {
  home: 'Family Dashboard',
  family: 'Family',
  tasks: 'Tasks',
  calendar: 'Calendar',
  more: 'More',
};

export default function App() {
  const {
    state,
    toggleTask,
    addTask,
    toggleShopping,
    addShoppingItem,
    setActiveMember,
    resetDemoData,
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
  const [showDrive, setShowDrive] = useState(false);
  const [showApkMenu, setShowApkMenu] = useState(false);
  const [openModule, setOpenModule] = useState<QuickModule | null>(null);
  const [selectedMember, setSelectedMember] = useState<FamilyMember | null>(null);
  const [shoppingDraft, setShoppingDraft] = useState('');
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const activeMember =
    state.members.find((m) => m.id === state.activeMemberId) ?? state.members[0];
  const pendingCount = state.tasks.filter((t) => !t.completed).length;
  const memberMap = new Map(state.members.map((m) => [m.id, m]));
  const nextPrayer = getNextPrayer(now);

  const handleShoppingSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!shoppingDraft.trim()) return;
    addShoppingItem(shoppingDraft);
    setShoppingDraft('');
  };

  const handleSelectTab = (tab: NavTab) => {
    triggerHaptic();
    setShowDrive(false);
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

  const pageTitle = showDrive
    ? 'Family Drive'
    : activeTab === 'home'
      ? state.familyName
      : TAB_TITLES[activeTab];

  return (
    <div className="flex min-h-dvh bg-canvas text-ink">
      <SideNav
        activeTab={activeTab}
        familyName={state.familyName}
        pendingCount={pendingCount}
        onSelect={handleSelectTab}
      />

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Compact sticky top header (52px mobile, 56px desktop) */}
        <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur-md pt-safe">
          <div className="mx-auto flex h-[52px] lg:h-14 max-w-5xl items-center justify-between gap-3 px-3.5 sm:px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              {showDrive ? (
                <button
                  type="button"
                  onClick={() => setShowDrive(false)}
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
              <PWAInstallButton variant="icon" />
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
          {showDrive ? (
            <DriveBrowser />
          ) : (
            <>
              {activeTab === 'home' && (
                <HomeDashboard
                  state={state}
                  now={now}
                  onSelectTab={handleSelectTab}
                  onOpenModule={setOpenModule}
                  onOpenDrive={() => {
                    triggerHaptic();
                    setShowDrive(true);
                  }}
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
                />
              )}
              {activeTab === 'calendar' && <CalendarView state={state} now={now} />}
              {activeTab === 'more' && (
                <MoreView
                  state={state}
                  onOpenModule={setOpenModule}
                  onOpenDrive={() => {
                    triggerHaptic();
                    setShowDrive(true);
                  }}
                  onResetDemo={resetDemoData}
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

      {/* Quick-access bottom sheets */}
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

      <BottomSheet
        open={openModule === 'events'}
        title="Upcoming Events"
        subtitle={`${state.events.length} scheduled`}
        onClose={() => setOpenModule(null)}
      >
        <ul className="divide-y divide-line-subtle">
          {state.events.map((ev) => (
            <li key={ev.id} className="py-2.5">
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
                <span>{ev.location}</span>
              </p>
            </li>
          ))}
        </ul>
      </BottomSheet>

      <BottomSheet
        open={openModule === 'shopping'}
        title="Shopping List"
        subtitle={`${state.shopping.filter((s) => !s.checked).length} items left`}
        onClose={() => setOpenModule(null)}
      >
        <form onSubmit={handleShoppingSubmit} className="mb-3 flex items-center gap-2">
          <input
            type="text"
            value={shoppingDraft}
            onChange={(e) => setShoppingDraft(e.target.value)}
            placeholder="Add item to buy…"
            aria-label="New shopping item"
            className="min-h-[42px] flex-1 rounded-xl border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex h-[42px] shrink-0 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </form>
        <ul className="divide-y divide-line-subtle">
          {state.shopping.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => handleToggleShopping(item.id)}
                className="flex w-full min-h-[46px] items-center gap-3 py-2 text-left cursor-pointer"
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
                  className={`flex-1 text-sm ${
                    item.checked ? 'text-ink-soft line-through' : 'font-medium text-ink'
                  }`}
                >
                  {item.label}
                </span>
                <span className="text-xs text-ink-soft tabular-nums">{item.qty}</span>
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>

      <BottomSheet
        open={openModule === 'announcements'}
        title="Announcements"
        subtitle={`${state.announcements.length} family notes`}
        onClose={() => setOpenModule(null)}
      >
        <ul className="divide-y divide-line-subtle">
          {state.announcements.map((note) => (
            <li key={note.id} className="py-3">
              <h3 className="text-sm font-semibold text-ink">{note.title}</h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-muted">{note.body}</p>
              <p className="mt-1.5 text-[11px] text-ink-soft tabular-nums">
                {memberMap.get(note.authorId)?.name ?? 'Family'} · {note.timeLabel}
              </p>
            </li>
          ))}
        </ul>
      </BottomSheet>

      {/* Member quick sheet */}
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
                <p className="text-sm font-medium text-ink">{selectedMember.note}</p>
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
          title="Android App Menu"
          subtitle="Available in the installed APK"
          onClose={() => setShowApkMenu(false)}
        >
          <ApkControlsContent {...apkControls} />
        </BottomSheet>
      )}

      {/* Self-update prompt shown at APK opening or when triggered from menu */}
      <AppUpdatePrompt update={appUpdate} onTriggerHaptic={triggerHaptic} />
    </div>
  );
}
