import {
  Baby,
  Calendar,
  Check,
  Cloud,
  Images,
  LogOut,
  MapPin,
  MoonStar,
  Plus,
  ShieldAlert,
  ShieldCheck,
  ShoppingBasket,
  StickyNote,
  Trash2,
  User,
} from 'lucide-react';
import {useCallback, useEffect, useRef, useState, type FormEvent} from 'react';
import {AdhanAlarmView} from './components/AdhanAlarmView';
import {AdhanNoticeBar} from './components/AdhanNoticeBar';
import {AndroidApkBanner} from './components/AndroidApkBanner';
import {AppPermissionsView} from './components/AppPermissionsView';
import {AppUpdatePrompt} from './components/AppUpdatePrompt';
import {AuthenticatorView} from './components/AuthenticatorView';
import {Avatar} from './components/Avatar';
import {BottomNav} from './components/BottomNav';
import {BottomSheet} from './components/BottomSheet';
import {ApprovalsCard, CloudSyncCard} from './components/CloudSyncCard';
import {DriveBrowser} from './components/DriveBrowser';
import {ExitConfirmSheet} from './components/ExitConfirmSheet';
import {GoogleAccountsView} from './components/GoogleAccountsView';
import {GoogleKeepNotesView} from './components/GoogleKeepNotesView';
import {GoogleSignInButton} from './components/GoogleSignInButton';
import {GoogleTasksView} from './components/GoogleTasksView';
import {HomeDashboard} from './components/HomeDashboard';
import {MilestonesSheetView} from './components/MilestonesSheetView';
import {OfflineIndicator} from './components/OfflineIndicator';
import {PhotosVaultView} from './components/PhotosVaultView';
import {ProfileDetailsForm} from './components/ProfileDetailsForm';
import {CalendarView, FamilyView, MoreView} from './components/SecondaryViews';
import {SideNav} from './components/SideNav';
import {StartupPermissionsSheet} from './components/StartupPermissionsSheet';
import {VideosView} from './components/VideosView';
import {clearSessionGalleryCache, ZayaanGallery} from './components/ZayaanGallery';
import {useAppPermissions} from './hooks/useAppPermissions';
import {useAppUpdate} from './hooks/useAppUpdate';
import {computeEventTiming, useFamilyState} from './hooks/useFamilyState';
import {useGoogleAuth} from './hooks/useGoogleAuth';
import {
  getNextPrayerFromAlarms,
  loadAdhanSettings,
  runAutoUpdateIfDue,
  type AdhanAlarmSettings,
} from './services/adhanAlarmService';
import {
  runStartupAutoDevicePhotoCheck,
  syncBackgroundJobConfig,
} from './services/devicePhotoSyncService';
import {
  formatGoogleSignInError,
  googleSignIn,
  googleSignOut,
} from './services/googleAuth';
import {
  applyInactivityWarningsToAccounts,
  loadManagedAccounts,
  saveManagedAccounts,
} from './services/googleAccountManagerService';
import {
  fetchOwnerInactivityMailAlerts,
  OWNER_EMAIL,
} from './services/sheetSyncService';
import {
  hydrateUserWorkspace,
  syncUserWorkspacePatch,
} from './services/userWorkspaceSyncService';
import type {FamilyMember, ManagedGoogleAccount, NavTab, QuickModule} from './types';
import {
  dispatchBackNavigation,
  exitNativeApp,
  minimizeNativeApp,
} from './utils/backNavigation';
import {isNativeAndroidApk} from './utils/platform';

declare global {
  interface Window {
    __handleAndroidBack?: () => boolean;
  }
}

function todayIso(now: Date): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function App() {
  const isApk = isNativeAndroidApk();
  const appUpdate = useAppUpdate();
  const appPermissions = useAppPermissions({
    onAllNativeGranted: () => {
      void appUpdate.refreshNotificationStatus();
    },
  });
  const googleAuth = useGoogleAuth();
  const [userScopeVersion, setUserScopeVersion] = useState(0);

  const {
    state,
    toggleTask,
    addTask,
    updateTask,
    toggleTaskStar,
    addTaskSubtask,
    toggleTaskSubtask,
    deleteTaskSubtask,
    deleteTask,
    clearCompletedTasks,
    toggleShopping,
    addShoppingItem,
    deleteShoppingItem,
    clearCheckedShopping,
    addEvent,
    deleteEvent,
    addAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
    addMilestone,
    toggleMilestone,
    deleteMilestone,
    setActiveMember,
    updateMemberNote,
    clearAllData,
    syncStatus,
    syncError,
    lastSyncedAt,
    sheetUrl,
    isOwner,
    allowedUsers,
    syncNow,
    addFamilyAccess,
    removeFamilyAccess,
  } = useFamilyState(googleAuth.user?.email, userScopeVersion);

  const [activeTab, setActiveTab] = useState<NavTab>('home');
  const [driveSection, setDriveSection] = useState<'none' | 'drive' | 'gallery'>('none');
  const [openModule, setOpenModule] = useState<QuickModule | null>(null);
  const [selectedMember, setSelectedMember] = useState<FamilyMember | null>(null);
  const [showProfileSheet, setShowProfileSheet] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [isGoogleLoggingIn, setIsGoogleLoggingIn] = useState(false);
  const [isGoogleLoggingOut, setIsGoogleLoggingOut] = useState(false);
  const [googleAuthNotice, setGoogleAuthNotice] = useState<string | null>(null);
  const [profilePhotoError, setProfilePhotoError] = useState(false);
  const tabHistoryRef = useRef<NavTab[]>([]);
  const webGuardActiveRef = useRef(false);

  const [shoppingDraft, setShoppingDraft] = useState('');
  const [shoppingQty, setShoppingQty] = useState('');
  const [eventTitle, setEventTitle] = useState('');
  const [eventDate, setEventDate] = useState(() => todayIso(new Date()));
  const [eventTime, setEventTime] = useState('18:00');
  const [eventLocation, setEventLocation] = useState('');
  const [memberNoteDraft, setMemberNoteDraft] = useState('');
  const [authSessionVersion, setAuthSessionVersion] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const [adhanSettings, setAdhanSettings] = useState<AdhanAlarmSettings>(() =>
    loadAdhanSettings(googleAuth.user?.email),
  );
  const [inactivityAlertAccounts, setInactivityAlertAccounts] = useState<ManagedGoogleAccount[]>(() =>
    loadManagedAccounts(googleAuth.user?.email).filter((a) => Boolean(a.inactivationAlertDetected)),
  );
  const lastBgMailCheckRef = useRef<number>(0);

  // Hydrate all per-user data (profile, Google vault, settings, session, personal state) on login/switch.
  useEffect(() => {
    const email = googleAuth.user?.email;
    if (!email) {
      setAdhanSettings(loadAdhanSettings(null));
      return;
    }
    setAdhanSettings(loadAdhanSettings(email));
    let active = true;
    void hydrateUserWorkspace({
      email,
      displayName: googleAuth.user?.displayName,
      photoURL: googleAuth.user?.photoURL,
    }).then(({restoredAnything}) => {
      if (!active) return;
      setAdhanSettings(loadAdhanSettings(email));
      if (restoredAnything) {
        setUserScopeVersion((v) => v + 1);
      }
    });
    return () => {
      active = false;
    };
  }, [googleAuth.user?.email, googleAuth.user?.displayName, googleAuth.user?.photoURL]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const syncIfDue = () => {
      void runAutoUpdateIfDue()
        .then((updated) => {
          if (updated) {
            setAdhanSettings(updated);
            if (googleAuth.user?.email) {
              syncUserWorkspacePatch(googleAuth.user.email, {includeLocalSettings: true});
            }
          }
        })
        .catch(() => {});
    };
    syncIfDue();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        syncIfDue();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [googleAuth.user?.email]);

  useEffect(() => {
    const email = googleAuth.user?.email;
    const syncAlertsFromLocal = () => {
      setInactivityAlertAccounts(
        loadManagedAccounts(email).filter((a) => Boolean(a.inactivationAlertDetected)),
      );
    };
    syncAlertsFromLocal();

    const normalized = (email || '').trim().toLowerCase();
    const isOwnerUser = isOwner || normalized === OWNER_EMAIL;
    if (!normalized || !isOwnerUser) return;

    const runMailCheck = () => {
      const nowTs = Date.now();
      if (nowTs - lastBgMailCheckRef.current < 180_000) return;
      lastBgMailCheckRef.current = nowTs;
      void fetchOwnerInactivityMailAlerts(normalized)
        .then((res) => {
          if (!res.mailAuthorized || !res.checkedIso) return;
          const current = loadManagedAccounts(email);
          const next = applyInactivityWarningsToAccounts(
            current,
            res.warnings,
            [OWNER_EMAIL],
            res.checkedIso,
          );
          const changed =
            JSON.stringify(
              current.map((a) => [
                a.email,
                Boolean(a.inactivationAlertDetected),
                a.inactivationAlertSubject || '',
                a.inactivationAlertDateIso || '',
                a.inactivationAlertCheckedIso || '',
              ]),
            ) !==
            JSON.stringify(
              next.map((a) => [
                a.email,
                Boolean(a.inactivationAlertDetected),
                a.inactivationAlertSubject || '',
                a.inactivationAlertDateIso || '',
                a.inactivationAlertCheckedIso || '',
              ]),
            );
          saveManagedAccounts(next, email);
          setInactivityAlertAccounts(next.filter((a) => Boolean(a.inactivationAlertDetected)));
          if (changed) {
            syncUserWorkspacePatch(email, {googleAccounts: next});
          }
        })
        .catch(() => {});
    };

    const timer = window.setTimeout(runMailCheck, 2200);
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        runMailCheck();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [googleAuth.user?.email, isOwner, userScopeVersion]);

  useEffect(() => {
    if (!isApk || googleAuth.isChecking) return;
    void syncBackgroundJobConfig(googleAuth.user?.email);
    const timer = window.setTimeout(() => {
      void runStartupAutoDevicePhotoCheck(googleAuth.user?.email);
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [isApk, googleAuth.isChecking, googleAuth.user?.email]);

  useEffect(() => {
    setMemberNoteDraft(selectedMember?.note ?? '');
  }, [selectedMember]);

  useEffect(() => {
    setProfilePhotoError(false);
  }, [googleAuth.user?.photoURL]);

  const handleHeaderGoogleLogin = async () => {
    setIsGoogleLoggingIn(true);
    setGoogleAuthNotice(null);
    try {
      await googleSignIn();
    } catch (err) {
      setGoogleAuthNotice(formatGoogleSignInError(err));
    } finally {
      setIsGoogleLoggingIn(false);
    }
  };

  const handleConfirmLogout = async () => {
    setIsGoogleLoggingOut(true);
    try {
      clearSessionGalleryCache();
      await googleSignOut();
      setGoogleAuthNotice(null);
      setAuthSessionVersion((v) => v + 1);
      setShowLogoutConfirm(false);
      setShowProfileSheet(false);
      setSelectedMember(null);
    } finally {
      setIsGoogleLoggingOut(false);
    }
  };

  const googleInitials = (() => {
    const source = googleAuth.user?.displayName || googleAuth.user?.email || 'G';
    const parts = source.trim().split(/[\s.@_-]+/).filter(Boolean);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
    }
    return source.slice(0, 2).toUpperCase();
  })();

  // Unified back step: LIFO overlays/folders first, then Drive/Gallery, then tab history, then Home.
  const handleBackStep = useCallback(
    (promptOnHome: boolean): boolean => {
      if (dispatchBackNavigation()) {
        return true;
      }
      if (driveSection !== 'none') {
        setDriveSection('none');
        return true;
      }
      while (tabHistoryRef.current.length > 0) {
        const previousTab = tabHistoryRef.current.pop();
        if (previousTab && previousTab !== activeTab) {
          setActiveTab(previousTab);
          window.scrollTo({top: 0, behavior: 'auto'});
          return true;
        }
      }
      if (activeTab !== 'home') {
        setActiveTab('home');
        window.scrollTo({top: 0, behavior: 'auto'});
        return true;
      }
      if (promptOnHome) {
        setShowExitConfirm(true);
        return true;
      }
      return false;
    },
    [driveSection, activeTab],
  );

  // Native Android hardware / gesture back button handler.
  useEffect(() => {
    window.__handleAndroidBack = () => handleBackStep(true);
    return () => {
      delete window.__handleAndroidBack;
    };
  }, [handleBackStep]);

  // Smooth browser / mobile Chrome swipe-back handling on web (non-APK).
  const hasOverlayOrSubpage =
    driveSection !== 'none' ||
    activeTab !== 'home' ||
    openModule !== null ||
    selectedMember !== null ||
    showProfileSheet ||
    showLogoutConfirm ||
    showExitConfirm;

  const [backPopTick, setBackPopTick] = useState(0);

  useEffect(() => {
    if (isApk) return;
    if (hasOverlayOrSubpage && !webGuardActiveRef.current) {
      window.history.pushState({zayaanGuard: true}, '');
      webGuardActiveRef.current = true;
    }
  }, [
    isApk,
    hasOverlayOrSubpage,
    activeTab,
    driveSection,
    openModule,
    selectedMember,
    showProfileSheet,
    showLogoutConfirm,
    showExitConfirm,
    backPopTick,
  ]);

  useEffect(() => {
    if (isApk) return;
    const onPopState = () => {
      webGuardActiveRef.current = false;
      handleBackStep(false);
      setBackPopTick((c) => c + 1);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [isApk, handleBackStep]);

  const activeMember =
    state.members.find((m) => m.id === state.activeMemberId) ?? state.members[0];
  const pendingCount = state.tasks.filter((t) => !t.completed).length;
  const nextPrayer = getNextPrayerFromAlarms(adhanSettings.alarms, now);

  const handleShoppingSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!shoppingDraft.trim()) return;
    addShoppingItem(shoppingDraft, shoppingQty || '1');
    setShoppingDraft('');
    setShoppingQty('');
  };

  const handleQuickEventSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!eventTitle.trim()) return;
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

  const handleMemberNoteSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!selectedMember) return;
    updateMemberNote(selectedMember.id, memberNoteDraft);
    setSelectedMember({...selectedMember, note: memberNoteDraft.trim()});
  };

  const handleSelectTab = (tab: NavTab) => {
    if (driveSection === 'none' && tab !== activeTab) {
      const history = tabHistoryRef.current;
      if (history[history.length - 1] !== activeTab) {
        history.push(activeTab);
        if (history.length > 8) {
          history.shift();
        }
      }
    }
    setOpenModule(null);
    setDriveSection('none');
    setActiveTab(tab);
  };

  const handleOpenModule = (module: QuickModule) => {
    if (module === 'accounts') {
      handleSelectTab('google');
      return;
    }
    setOpenModule(module);
  };

  const handleToggleTask = (taskId: string) => {
    toggleTask(taskId);
  };

  const handleToggleShopping = (itemId: string) => {
    toggleShopping(itemId);
  };

  const openDrive = () => {
    setDriveSection('drive');
  };

  const openZayaanGallery = () => {
    setDriveSection('gallery');
  };

  const goHome = () => {
    tabHistoryRef.current = [];
    setDriveSection('none');
    setActiveTab('home');
    window.scrollTo({top: 0, behavior: 'smooth'});
  };

  const sortedEvents = state.events
    .map((ev) => ({
      ...ev,
      ...computeEventTiming(ev.dateIso, ev.dayOffset, ev.dayLabel),
    }))
    .sort((a, b) => a.dayOffset - b.dayOffset);

  const boughtCount = state.shopping.filter((s) => s.checked).length;
  const isHomeView = driveSection === 'none' && activeTab === 'home';

  return (
    <div
      className={
        isHomeView
          ? 'flex h-dvh overflow-hidden bg-canvas text-ink lg:h-auto lg:min-h-dvh lg:overflow-visible'
          : 'flex min-h-dvh bg-canvas text-ink'
      }
    >
      <SideNav
        activeTab={activeTab}
        familyName={state.familyName}
        pendingCount={pendingCount}
        missingPermissionsCount={appPermissions.missingCount}
        onSelect={handleSelectTab}
      />

      <div className={isHomeView ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'flex min-w-0 flex-1 flex-col'}>
        {/* Only sticky element: compact top header (always keeps homepage look & returns home) */}
        <header className="sticky top-0 z-30 border-b border-line bg-[#ebf8f2]/95 backdrop-blur-md shadow-[0_2px_10px_-6px_rgba(0,122,85,0.16)] pt-safe">
          <div className="mx-auto flex h-13 max-w-5xl items-center justify-between gap-3 px-3 sm:px-5">
            <button
              type="button"
              onClick={goHome}
              aria-label={`${state.familyName} — Return to homepage`}
              className="flex min-w-0 items-center gap-2.5 rounded-xl py-1 pr-2 text-left transition-opacity hover:opacity-85 active:opacity-75 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-line bg-surface shadow-[0_1px_4px_-2px_rgba(0,122,85,0.18)] lg:hidden">
                <img
                  src={`${import.meta.env.BASE_URL}pwa-192x192.png`}
                  alt=""
                  className="h-7 w-7 rounded-lg object-cover"
                  referrerPolicy="no-referrer"
                />
              </span>
              <span className="truncate font-display text-[15px] font-bold tracking-tight text-[#046c4e]">
                {state.familyName}
              </span>
            </button>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setGoogleAuthNotice(null);
                  setShowProfileSheet(true);
                }}
                aria-label="Profile & Google Account"
                title="Profile"
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-accent shadow-[0_1px_4px_-2px_rgba(0,122,85,0.16)] transition-all hover:border-accent/45 hover:bg-accent-soft/70 active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              >
                <User className="h-[18px] w-[18px]" strokeWidth={2} />
              </button>
            </div>
          </div>
        </header>

        {isHomeView && (
          <AdhanNoticeBar
            alarms={adhanSettings.alarms}
            now={now}
            onOpenPrayer={() => setOpenModule('prayer')}
          />
        )}

        {inactivityAlertAccounts.length > 0 && activeTab !== 'google' && (
          <div className="shrink-0 px-2 pt-1.5 sm:px-4 lg:mx-auto lg:w-full lg:max-w-5xl lg:px-5">
            <button
              type="button"
              onClick={() => handleSelectTab('google')}
              className="flex w-full items-center justify-between gap-2 rounded-xl border border-[#e69f98] bg-[#fef2f1] px-2.5 py-1.5 text-left text-[#9b2219] shadow-sm transition-colors hover:bg-[#fde8e6] cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-2">
                <ShieldAlert className="h-4 w-4 shrink-0 text-[#b42318]" />
                <div className="min-w-0">
                  <p className="truncate text-[11px] font-bold leading-tight">
                    Inactivation Email Alert ({inactivityAlertAccounts.length}{' '}
                    {inactivityAlertAccounts.length === 1 ? 'account' : 'accounts'})
                  </p>
                  <p className="truncate text-[10px] text-[#a63a31]">
                    {inactivityAlertAccounts.map((a) => a.email).join(', ')} · Tap to inspect &amp; verify
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-md bg-[#b42318] px-2 py-0.5 text-[10px] font-semibold text-white">
                Check
              </span>
            </button>
          </div>
        )}

        <main
          className={
            isHomeView
              ? 'flex min-h-0 w-full flex-1 flex-col px-2 pt-2 pb-[calc(4.6rem+env(safe-area-inset-bottom,0px))] sm:px-4 lg:mx-auto lg:max-w-5xl lg:px-5 lg:pt-4 lg:pb-6'
              : 'mx-auto w-full max-w-5xl flex-1 px-2.5 pt-3 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] sm:px-5 lg:pt-4 lg:pb-6'
          }
        >
          {driveSection === 'drive' ? (
            <DriveBrowser
              key={authSessionVersion}
              onOpenZayaanGallery={openZayaanGallery}
              userEmail={googleAuth.user?.email}
            />
          ) : driveSection === 'gallery' ? (
            <ZayaanGallery
              key={authSessionVersion}
              userEmail={googleAuth.user?.email}
            />
          ) : (
            <>
              {activeTab === 'home' && (
                <HomeDashboard
                  state={state}
                  onOpenZayaanGallery={openZayaanGallery}
                />
              )}
              {activeTab === 'family' && (
                <FamilyView state={state} onSelectMember={setSelectedMember} />
              )}
              {activeTab === 'tasks' && (
                <GoogleTasksView
                  state={state}
                  userEmail={googleAuth.user?.email}
                  workspaceVersion={userScopeVersion}
                  onToggleTask={handleToggleTask}
                  onAddTask={addTask}
                  onUpdateTask={updateTask}
                  onToggleStar={toggleTaskStar}
                  onAddSubtask={addTaskSubtask}
                  onToggleSubtask={toggleTaskSubtask}
                  onDeleteSubtask={deleteTaskSubtask}
                  onDeleteTask={deleteTask}
                  onClearCompleted={clearCompletedTasks}
                />
              )}
              {activeTab === 'notes' && (
                <GoogleKeepNotesView
                  state={state}
                  onAddNote={addAnnouncement}
                  onUpdateNote={updateAnnouncement}
                  onDeleteNote={deleteAnnouncement}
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
              {activeTab === 'google' && (
                <GoogleAccountsView
                  userEmail={googleAuth.user?.email}
                  isOwner={isOwner}
                  workspaceVersion={userScopeVersion}
                  onBack={() => handleBackStep(false)}
                  onAccountsChanged={(nextAccounts, meta) => {
                    setInactivityAlertAccounts(
                      nextAccounts.filter((a) => Boolean(a.inactivationAlertDetected)),
                    );
                    syncUserWorkspacePatch(googleAuth.user?.email, {
                      googleAccounts: nextAccounts,
                      immediate: meta?.immediate,
                    });
                  }}
                />
              )}
              {activeTab === 'photos_vault' && (
                <PhotosVaultView
                  userEmail={googleAuth.user?.email}
                  onBack={() => handleBackStep(false)}
                />
              )}
              {activeTab === 'videos' && (
                <VideosView
                  userEmail={googleAuth.user?.email}
                  workspaceVersion={userScopeVersion}
                  onBack={() => handleBackStep(false)}
                  onArchiveChanged={(_next, meta) => {
                    syncUserWorkspacePatch(googleAuth.user?.email, {
                      includeLocalSettings: true,
                      immediate: meta?.immediate,
                    });
                  }}
                />
              )}
              {activeTab === 'authenticator' && (
                <AuthenticatorView
                  userEmail={googleAuth.user?.email}
                  workspaceVersion={userScopeVersion}
                  onBack={() => handleBackStep(false)}
                />
              )}
              {activeTab === 'more' && (
                <MoreView
                  state={state}
                  onSelectTab={handleSelectTab}
                  onOpenModule={handleOpenModule}
                  onOpenDrive={openDrive}
                  onOpenZayaanGallery={openZayaanGallery}
                  appUpdate={appUpdate}
                  syncStatus={syncStatus}
                  lastSyncedAt={lastSyncedAt}
                  allowedUsers={allowedUsers}
                  isOwner={isOwner}
                  missingPermissionsCount={appPermissions.missingCount}
                  totalPermissionsCount={appPermissions.totalCount}
                />
              )}
            </>
          )}
        </main>

        <BottomNav
          activeTab={driveSection === 'none' ? activeTab : null}
          canGoBack={hasOverlayOrSubpage || isApk}
          missingPermissionsCount={appPermissions.missingCount}
          onHome={goHome}
          onBack={() => {
            handleBackStep(isApk);
          }}
          onMenu={() => handleSelectTab('more')}
        />
      </div>

      <OfflineIndicator />

      {/* Zayaan Milestones & Health sheet */}
      <BottomSheet
        open={openModule === 'milestones'}
        title="Milestones & Health"
        subtitle={`${state.milestones.length} record${state.milestones.length === 1 ? '' : 's'} tracked`}
        icon={<Baby className="h-4 w-4" />}
        iconTone="warm"
        onClose={() => setOpenModule(null)}
      >
        <MilestonesSheetView
          milestones={state.milestones}
          onAdd={addMilestone}
          onToggle={toggleMilestone}
          onDelete={deleteMilestone}
        />
      </BottomSheet>

      {/* Unified Prayer & Adhan sheet */}
      <BottomSheet
        open={openModule === 'prayer'}
        title="Prayer & Adhan"
        subtitle={`Next: ${nextPrayer.prayer.name} ${nextPrayer.remaining}`}
        icon={<MoonStar className="h-4 w-4" />}
        onClose={() => setOpenModule(null)}
      >
        <AdhanAlarmView
          now={now}
          userEmail={googleAuth.user?.email}
          workspaceVersion={userScopeVersion}
          onSettingsChange={(nextSettings) => {
            setAdhanSettings(nextSettings);
            syncUserWorkspacePatch(googleAuth.user?.email, {includeLocalSettings: true});
          }}
        />
      </BottomSheet>

      {/* Cloud & Sync sheet */}
      <BottomSheet
        open={openModule === 'sync'}
        title="Cloud & Sync"
        subtitle="Google Sheet backup & device data"
        icon={<Cloud className="h-4 w-4" />}
        onClose={() => setOpenModule(null)}
      >
        <CloudSyncCard
          syncStatus={syncStatus}
          syncError={syncError}
          lastSyncedAt={lastSyncedAt}
          sheetUrl={sheetUrl}
          userEmail={googleAuth.user?.email}
          hasSavedItems={
            state.tasks.length > 0 ||
            state.events.length > 0 ||
            state.shopping.length > 0 ||
            state.announcements.length > 0 ||
            state.activity.length > 0 ||
            (state.milestones?.length ?? 0) > 0 ||
            state.members.some((m) => Boolean(m.note))
          }
          onSyncNow={syncNow}
          onClearAllData={clearAllData}
        />
      </BottomSheet>

      {/* App Permissions sheet */}
      <BottomSheet
        open={openModule === 'permissions'}
        title="App Permissions"
        subtitle={
          appPermissions.missingCount > 0
            ? `${appPermissions.missingCount} permission${appPermissions.missingCount === 1 ? '' : 's'} left to set`
            : appPermissions.totalCount === 0
              ? 'Not needed on web (APK only)'
              : `All ${appPermissions.totalCount} permissions allowed`
        }
        icon={
          appPermissions.missingCount > 0 ? (
            <ShieldAlert className="h-4 w-4" />
          ) : (
            <ShieldCheck className="h-4 w-4" />
          )
        }
        iconTone={appPermissions.missingCount > 0 ? 'danger' : 'default'}
        onClose={() => setOpenModule(null)}
      >
        <AppPermissionsView permissions={appPermissions} />
      </BottomSheet>

      {/* Approvals sheet */}
      <BottomSheet
        open={openModule === 'approvals'}
        title="Approvals"
        subtitle="Approved family email access"
        icon={<ShieldCheck className="h-4 w-4" />}
        onClose={() => setOpenModule(null)}
      >
        <ApprovalsCard
          isOwner={isOwner}
          allowedUsers={allowedUsers}
          userEmail={googleAuth.user?.email}
          onAddAccess={addFamilyAccess}
          onRemoveAccess={removeFamilyAccess}
        />
      </BottomSheet>

      {/* Events quick sheet with add & delete */}
      <BottomSheet
        open={openModule === 'events'}
        title="Events"
        subtitle={`${sortedEvents.length} scheduled`}
        icon={<Calendar className="h-4 w-4" />}
        onClose={() => setOpenModule(null)}
      >
        <form onSubmit={handleQuickEventSubmit} className="mb-2.5 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={eventTitle}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="New event title…"
              aria-label="New event title"
              className="h-9 flex-1 rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />
            <button
              type="submit"
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Add
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            <input
              type="date"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              aria-label="Event date"
              className="h-8 rounded-lg border border-line bg-canvas px-2 text-[11px] text-ink focus:border-accent focus:outline-none"
            />
            <input
              type="time"
              value={eventTime}
              onChange={(e) => setEventTime(e.target.value)}
              aria-label="Event time"
              className="h-8 rounded-lg border border-line bg-canvas px-2 text-[11px] text-ink focus:border-accent focus:outline-none"
            />
            <input
              type="text"
              value={eventLocation}
              onChange={(e) => setEventLocation(e.target.value)}
              placeholder="Location"
              aria-label="Event location"
              className="h-8 rounded-lg border border-line bg-canvas px-2 text-[11px] text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />
          </div>
        </form>

        {sortedEvents.length === 0 ? (
          <p className="rounded-xl border border-line bg-canvas/55 py-4 text-center text-xs text-ink-muted">
            No events scheduled yet. Add one above.
          </p>
        ) : (
          <ul className="space-y-1.5">
            {sortedEvents.map((ev) => (
              <li
                key={ev.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-line bg-canvas/65 px-2.5 py-2"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-accent-soft text-accent">
                    <Calendar className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-semibold text-ink">{ev.title}</span>
                      <span className="shrink-0 text-[10.5px] font-semibold text-accent tabular-nums">
                        {ev.dayLabel}
                      </span>
                    </div>
                    <p className="mt-0.5 flex items-center gap-1 text-[10.5px] text-ink-muted tabular-nums">
                      <span>{ev.timeLabel}</span>
                      <span aria-hidden="true">·</span>
                      <MapPin className="h-3 w-3 shrink-0" />
                      <span className="truncate">{ev.location}</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => deleteEvent(ev.id)}
                  aria-label={`Delete event ${ev.title}`}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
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
        icon={<ShoppingBasket className="h-4 w-4" />}
        onClose={() => setOpenModule(null)}
      >
        <form onSubmit={handleShoppingSubmit} className="mb-2.5 flex items-center gap-1.5">
          <input
            type="text"
            value={shoppingDraft}
            onChange={(e) => setShoppingDraft(e.target.value)}
            placeholder="Item to buy…"
            aria-label="New shopping item"
            className="h-9 min-w-0 flex-1 rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />
          <input
            type="text"
            value={shoppingQty}
            onChange={(e) => setShoppingQty(e.target.value)}
            placeholder="Qty"
            aria-label="Quantity"
            className="h-9 w-14 shrink-0 rounded-xl border border-line bg-canvas px-2 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-xl bg-accent px-3 text-xs font-medium text-white hover:bg-accent-hover cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            Add
          </button>
        </form>

        {state.shopping.length === 0 ? (
          <p className="rounded-xl border border-line bg-canvas/55 py-4 text-center text-xs text-ink-muted">
            Your shopping list is empty. Add an item above.
          </p>
        ) : (
          <>
            <ul className="space-y-1.5">
              {state.shopping.map((item) => (
                <li
                  key={item.id}
                  className="flex items-center gap-2 rounded-xl border border-line bg-canvas/65 px-2.5 py-1.5"
                >
                  <button
                    type="button"
                    onClick={() => handleToggleShopping(item.id)}
                    className="flex min-w-0 flex-1 min-h-[36px] items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span
                      className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-md border ${
                        item.checked
                          ? 'border-accent bg-accent text-white'
                          : 'border-line bg-surface text-transparent'
                      }`}
                      aria-hidden="true"
                    >
                      <Check className="h-3 w-3" strokeWidth={2.5} />
                    </span>
                    <span
                      className={`flex-1 truncate text-xs ${
                        item.checked ? 'text-ink-soft line-through' : 'font-semibold text-ink'
                      }`}
                    >
                      {item.label}
                    </span>
                    <span className="rounded-md border border-line bg-surface px-1.5 py-0.5 text-[10.5px] font-medium text-ink-soft tabular-nums">
                      {item.qty}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteShoppingItem(item.id)}
                    aria-label={`Remove ${item.label}`}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </li>
              ))}
            </ul>
            {boughtCount > 0 && (
              <div className="mt-2 text-right">
                <button
                  type="button"
                  onClick={clearCheckedShopping}
                  className="rounded-lg border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
                >
                  Clear bought ({boughtCount})
                </button>
              </div>
            )}
          </>
        )}
      </BottomSheet>

      {/* Notes sheet fallback (Google Keep view) */}
      <BottomSheet
        open={openModule === 'announcements'}
        title="Notes"
        subtitle="Keep-style notes & checklists"
        icon={<StickyNote className="h-4 w-4" />}
        iconTone="warm"
        onClose={() => setOpenModule(null)}
      >
        <GoogleKeepNotesView
          state={state}
          onAddNote={addAnnouncement}
          onUpdateNote={updateAnnouncement}
          onDeleteNote={deleteAnnouncement}
        />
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

            {selectedMember.id === state.activeMemberId && googleAuth.isSignedIn && (
              <div className="border-t border-line-subtle pt-3 space-y-2">
                {googleAuth.user?.email && (
                  <p className="truncate text-center text-[11px] text-ink-soft">
                    Signed in as {googleAuth.user.email}
                  </p>
                )}
                <button
                  type="button"
                  onClick={() => setShowLogoutConfirm(true)}
                  className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#e7c4bc] bg-[#fdf2f0] px-4 py-2 text-sm font-semibold text-[#9b3d2b] transition-colors hover:bg-[#fae4e0] cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Log out</span>
                </button>
              </div>
            )}
          </div>
        )}
      </BottomSheet>

      {/* Top-right Profile & Google Account Sheet */}
      <BottomSheet
        open={showProfileSheet}
        title="Profile"
        subtitle={
          googleAuth.isSignedIn
            ? googleAuth.user?.email || 'Google account connected'
            : 'Google Account'
        }
        onClose={() => setShowProfileSheet(false)}
      >
        <div className="space-y-4">
          <div className="rounded-2xl border border-line bg-canvas/70 p-3.5">
            {googleAuth.isSignedIn ? (
              <div className="space-y-3">
                <div className="flex items-center gap-3">
                  {googleAuth.user?.photoURL && !profilePhotoError ? (
                    <img
                      src={googleAuth.user.photoURL}
                      alt={googleAuth.user.displayName || 'Google Profile'}
                      onError={() => setProfilePhotoError(true)}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 shrink-0 rounded-full border border-line object-cover"
                    />
                  ) : (
                    <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-accent/35 bg-accent-soft text-sm font-semibold text-accent">
                      {googleInitials}
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold text-ink">
                      {googleAuth.user?.displayName || 'Google Account'}
                    </p>
                    {googleAuth.user?.email && (
                      <p className="truncate text-xs text-ink-muted">
                        {googleAuth.user.email}
                      </p>
                    )}
                    <p className="mt-0.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-[#287a46]">
                      <span
                        className="h-1.5 w-1.5 rounded-full bg-[#287a46]"
                        aria-hidden="true"
                      />
                      Signed in with Google
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowLogoutConfirm(true)}
                  className="flex w-full min-h-[42px] items-center justify-center gap-2 rounded-xl border border-[#e7c4bc] bg-[#fdf2f0] px-4 py-2 text-xs font-semibold text-[#9b3d2b] transition-colors hover:bg-[#fae4e0] cursor-pointer"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Logout</span>
                </button>
              </div>
            ) : (
              <div className="space-y-3 text-center">
                <div className="flex items-center gap-3 text-left">
                  <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-line bg-surface text-ink-muted">
                    <User className="h-5 w-5" strokeWidth={1.9} />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">Not signed in</p>
                    <p className="text-xs text-ink-muted">
                      Sign in with any Google account for your profile. Documents &amp; Gallery stay free to open.
                    </p>
                  </div>
                </div>

                <div className="flex justify-center">
                  <GoogleSignInButton
                    onClick={() => void handleHeaderGoogleLogin()}
                    disabled={isGoogleLoggingIn || googleAuth.isChecking}
                    label={
                      googleAuth.isChecking
                        ? 'Checking account…'
                        : isGoogleLoggingIn
                          ? 'Connecting…'
                          : 'Login with Google'
                    }
                  />
                </div>

                {googleAuthNotice && (
                  <p className="text-xs text-[#9b3d2b]" role="alert">
                    {googleAuthNotice}
                  </p>
                )}
              </div>
            )}
          </div>

          <ProfileDetailsForm
            signedInName={googleAuth.user?.displayName}
            signedInEmail={googleAuth.user?.email}
            workspaceVersion={userScopeVersion}
          />

          <div className="border-t border-line-subtle pt-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-semibold text-ink-muted">
                Active Family Profile
              </span>
              <button
                type="button"
                onClick={() => {
                  setShowProfileSheet(false);
                  setSelectedMember(activeMember);
                }}
                className="text-xs font-medium text-accent hover:underline cursor-pointer"
              >
                Details &amp; notes
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {state.members.map((member) => {
                const isActive = member.id === activeMember.id;
                return (
                  <button
                    key={member.id}
                    type="button"
                    onClick={() => setActiveMember(member.id)}
                    className={`flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-center transition-colors cursor-pointer ${
                      isActive
                        ? 'border-accent bg-accent-soft/60 text-accent'
                        : 'border-line bg-canvas/50 text-ink-muted hover:bg-surface-muted'
                    }`}
                  >
                    <Avatar member={member} size="sm" active={isActive} />
                    <span className="w-full truncate text-[11px] font-medium">
                      {member.name}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </BottomSheet>

      {/* Logout Confirmation Sheet */}
      <BottomSheet
        open={showLogoutConfirm}
        title="Confirm Logout"
        subtitle={googleAuth.user?.email || 'Google Account'}
        onClose={() => {
          if (!isGoogleLoggingOut) setShowLogoutConfirm(false);
        }}
      >
        <div className="space-y-4">
          <p className="text-xs leading-relaxed text-ink-muted">
            Are you sure you want to log out of Google? You will need to sign in again
            to access Documents and Zayaan Photo Gallery.
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={isGoogleLoggingOut}
              onClick={() => setShowLogoutConfirm(false)}
              className="min-h-[44px] rounded-xl border border-line bg-canvas px-4 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted disabled:opacity-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isGoogleLoggingOut}
              onClick={() => void handleConfirmLogout()}
              className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl bg-[#9b3d2b] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#843122] disabled:opacity-60 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>{isGoogleLoggingOut ? 'Logging out…' : 'Yes, logout'}</span>
            </button>
          </div>
        </div>
      </BottomSheet>

      {/* Always check & request necessary permissions (alarms, notifications, battery, photos, updates) at app startup */}
      <StartupPermissionsSheet
        permissions={appPermissions}
        onPermissionsGranted={() => {
          void appUpdate.refreshNotificationStatus();
        }}
      />

      {/* Self-update prompt shown only inside Android APK */}
      {isApk && <AppUpdatePrompt update={appUpdate} />}

      {/* First-visit APK download prompt shown only on Android web browsers */}
      {!isApk && <AndroidApkBanner />}

      {/* Smooth in-app exit confirmation sheet (Stay / Minimize / Close App) */}
      <ExitConfirmSheet
        open={showExitConfirm}
        canMinimize={isApk}
        onStay={() => setShowExitConfirm(false)}
        onMinimize={() => {
          setShowExitConfirm(false);
          minimizeNativeApp();
        }}
        onExit={() => {
          setShowExitConfirm(false);
          if (!exitNativeApp()) {
            window.close();
          }
        }}
      />
    </div>
  );
}
