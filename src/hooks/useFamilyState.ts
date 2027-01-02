import {useCallback, useEffect, useRef, useState} from 'react';
import {createEmptyFamilyState} from '../data/seed';
import {
  addAllowedFamilyUser,
  fetchSyncedSheetData,
  removeAllowedFamilyUser,
  saveSyncedSheetData,
  SheetSyncError,
} from '../services/sheetSyncService';
import {syncUserWorkspacePatch} from '../services/userWorkspaceSyncService';
import type {
  AllowedUser,
  Announcement,
  EventItem,
  FamilyState,
  KeepChecklistItem,
  KeepNoteColor,
  MilestoneCategory,
  MilestoneItem,
  QuickModule,
  TaskItem,
} from '../types';
import {checkAndSendFamilyReminders} from '../utils/apkReminders';
import {setActiveAppsScriptEmail} from '../utils/appsScriptConfig';
import {readUserScopedItem, writeUserScopedItem} from '../utils/userStorage';

const STORAGE_KEY = 'family_life_dashboard_v3';

export type CloudSyncStatus =
  | 'idle'
  | 'signed_out'
  | 'syncing'
  | 'synced'
  | 'not_allowed'
  | 'needs_auth'
  | 'error';

function loadInitialState(userEmail?: string | null): FamilyState {
  if (typeof window === 'undefined') {
    return createEmptyFamilyState();
  }
  try {
    const raw = readUserScopedItem(STORAGE_KEY, STORAGE_KEY, userEmail);
    if (!raw) return createEmptyFamilyState();
    const parsed = JSON.parse(raw) as Partial<FamilyState>;
    if (
      !parsed ||
      !Array.isArray(parsed.members) ||
      parsed.members.length === 0 ||
      !Array.isArray(parsed.tasks) ||
      !Array.isArray(parsed.events) ||
      !Array.isArray(parsed.shopping) ||
      !Array.isArray(parsed.announcements) ||
      !Array.isArray(parsed.activity)
    ) {
      return createEmptyFamilyState();
    }
    const base = parsed as FamilyState;
    const state: FamilyState = {
      ...base,
      milestones: Array.isArray(base.milestones) ? base.milestones : [],
    };
    if (
      !state.familyName ||
      state.familyName === 'KuafiZamilaZayaan' ||
      state.familyName === 'Family Dashboard'
    ) {
      return {...state, familyName: "Zayaan's Dashboard"};
    }
    return state;
  } catch {
    return createEmptyFamilyState();
  }
}

export function computeEventTiming(
  dateIso?: string,
  fallbackOffset = 0,
  fallbackLabel = 'Today',
): {
  dayOffset: number;
  dayLabel: string;
} {
  if (!dateIso) {
    return {dayOffset: fallbackOffset, dayLabel: fallbackLabel};
  }
  const [y, m, d] = dateIso.split('-').map((n) => Number.parseInt(n, 10));
  if (!y || !m || !d) {
    return {dayOffset: fallbackOffset, dayLabel: fallbackLabel};
  }
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(y, m - 1, d).getTime();
  const diffDays = Math.round((targetStart - todayStart) / 86_400_000);

  if (diffDays === 0) return {dayOffset: 0, dayLabel: 'Today'};
  if (diffDays === 1) return {dayOffset: 1, dayLabel: 'Tomorrow'};
  if (diffDays === -1) return {dayOffset: -1, dayLabel: 'Yesterday'};
  const formatted = new Date(y, m - 1, d).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
  });
  return {dayOffset: diffDays, dayLabel: formatted};
}

function formatTimeInput(rawTime: string): string {
  const trimmed = rawTime.trim();
  if (!trimmed) return 'All day';
  const match = trimmed.match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return trimmed;
  const hour24 = Number.parseInt(match[1], 10);
  const minute = match[2];
  if (Number.isNaN(hour24)) return trimmed;
  const suffix = hour24 >= 12 ? 'PM' : 'AM';
  const hour12 = hour24 % 12 || 12;
  return `${hour12}:${minute} ${suffix}`;
}

function hasAnyUserData(s: FamilyState): boolean {
  return (
    s.tasks.length > 0 ||
    s.events.length > 0 ||
    s.shopping.length > 0 ||
    s.announcements.length > 0 ||
    s.milestones.length > 0 ||
    s.members.some((m) => Boolean(m.note))
  );
}

export function useFamilyState(userEmail?: string | null, workspaceVersion = 0) {
  const normalizedEmail = (userEmail || '').trim().toLowerCase();
  const [state, setState] = useState<FamilyState>(() => loadInitialState(normalizedEmail));

  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>(
    normalizedEmail ? 'idle' : 'signed_out',
  );
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [sheetUrl, setSheetUrl] = useState<string | null>(null);
  const [isOwner, setIsOwner] = useState(false);
  const [allowedUsers, setAllowedUsers] = useState<AllowedUser[]>([]);

  const stateRef = useRef(state);
  const activeScopeRef = useRef<string>(normalizedEmail);
  const hydratedEmailRef = useRef<string | null>(null);
  const dirtyVersionRef = useRef(0);
  const syncedVersionRef = useRef(0);
  const saveTimerRef = useRef<number | null>(null);

  // When the signed-in user changes (or workspace finishes hydrating), reload that user's scoped state cleanly.
  useEffect(() => {
    if (activeScopeRef.current !== normalizedEmail || workspaceVersion > 0) {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      if (activeScopeRef.current !== normalizedEmail) {
        dirtyVersionRef.current = 0;
        syncedVersionRef.current = 0;
        hydratedEmailRef.current = null;
      }
      activeScopeRef.current = normalizedEmail;
      const scoped = loadInitialState(normalizedEmail);
      stateRef.current = scoped;
      setState(scoped);
    }
  }, [normalizedEmail, workspaceVersion]);

  useEffect(() => {
    stateRef.current = state;
    try {
      writeUserScopedItem(STORAGE_KEY, JSON.stringify(state), activeScopeRef.current);
    } catch {
      // Ignore storage quota errors in restricted browsing contexts.
    }
  }, [state]);

  // Keep Apps Script Drive calls tagged with the signed-in email for access-list enforcement.
  useEffect(() => {
    setActiveAppsScriptEmail(normalizedEmail);
  }, [normalizedEmail]);

  const handleSyncFailure = useCallback((err: unknown) => {
    if (err instanceof SheetSyncError && err.code === 'NOT_ALLOWED') {
      setSyncStatus('not_allowed');
      setSyncError(err.message);
      return;
    }
    const msg = err instanceof Error ? err.message : 'Unable to sync with Google Sheet.';
    if (/permission|auth|spreadsheetapp|driveapp/i.test(msg)) {
      setSyncStatus('needs_auth');
      setSyncError(
        'Open Apps Script once and run setupSheet to approve Google Sheet access.',
      );
      return;
    }
    setSyncStatus('error');
    setSyncError(msg);
  }, []);

  const pushStateToCloud = useCallback(
    async (email: string, nextState: FamilyState, version: number) => {
      if (!email) return;
      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const res = await saveSyncedSheetData(email, nextState);
        syncedVersionRef.current = Math.max(syncedVersionRef.current, version);
        setSheetUrl(res.sheetUrl || null);
        setLastSyncedAt(res.lastUpdatedAt || new Date().toISOString());
        setSyncStatus('synced');
      } catch (err) {
        handleSyncFailure(err);
      }
    },
    [handleSyncFailure],
  );

  const scheduleCloudSave = useCallback(() => {
    if (!normalizedEmail) return;
    syncUserWorkspacePatch(normalizedEmail, {state: stateRef.current});
    if (hydratedEmailRef.current !== normalizedEmail) return;
    dirtyVersionRef.current += 1;
    const version = dirtyVersionRef.current;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void pushStateToCloud(normalizedEmail, stateRef.current, version);
    }, 550);
  }, [normalizedEmail, pushStateToCloud]);

  const pullFromCloud = useCallback(
    async (email: string) => {
      if (!email) {
        hydratedEmailRef.current = null;
        setSyncStatus('signed_out');
        setSyncError(null);
        setIsOwner(false);
        setAllowedUsers([]);
        return;
      }

      setSyncStatus('syncing');
      setSyncError(null);
      try {
        const remote = await fetchSyncedSheetData(email);
        hydratedEmailRef.current = email;
        setSheetUrl(remote.sheetUrl || null);
        setIsOwner(Boolean(remote.isOwner));
        setAllowedUsers(Array.isArray(remote.allowedUsers) ? remote.allowedUsers : []);

        const remoteHasData =
          remote.tasks.length > 0 ||
          remote.events.length > 0 ||
          remote.shopping.length > 0 ||
          remote.announcements.length > 0 ||
          remote.milestones.length > 0 ||
          remote.members.some((m) => Boolean(m.note));

        const local = stateRef.current;
        if (remoteHasData) {
          const merged: FamilyState = {
            ...local,
            familyName: remote.familyName || local.familyName,
            members: remote.members.length > 0 ? remote.members : local.members,
            tasks: remote.tasks,
            events: remote.events,
            shopping: remote.shopping,
            announcements: remote.announcements,
            activity: remote.activity,
            milestones: remote.milestones,
          };
          setState(merged);
          setLastSyncedAt(remote.lastUpdatedAt || new Date().toISOString());
          setSyncStatus('synced');
          void checkAndSendFamilyReminders(merged.milestones, merged.events);
        } else if (hasAnyUserData(local)) {
          // First time connecting this device's existing local data -> seed the new Google Sheet!
          dirtyVersionRef.current += 1;
          await pushStateToCloud(email, local, dirtyVersionRef.current);
          void checkAndSendFamilyReminders(local.milestones, local.events);
        } else {
          setLastSyncedAt(remote.lastUpdatedAt || new Date().toISOString());
          setSyncStatus('synced');
        }
      } catch (err) {
        hydratedEmailRef.current = null;
        handleSyncFailure(err);
      }
    },
    [handleSyncFailure, pushStateToCloud],
  );

  useEffect(() => {
    void pullFromCloud(normalizedEmail);

    if (!normalizedEmail) return;
    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        dirtyVersionRef.current === syncedVersionRef.current
      ) {
        void pullFromCloud(normalizedEmail);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
    };
  }, [normalizedEmail, pullFromCloud]);

  // Run APK reminder check whenever milestones or events change locally.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void checkAndSendFamilyReminders(state.milestones, state.events);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [state.milestones, state.events]);

  const mutateAndSync = useCallback(
    (updater: (prev: FamilyState) => FamilyState) => {
      setState((prev) => {
        const next = updater(prev);
        stateRef.current = next;
        return next;
      });
      scheduleCloudSave();
    },
    [scheduleCloudSave],
  );

  const appendActivity = (
    prev: FamilyState,
    action: string,
    target: string,
    module: QuickModule,
    memberId = prev.activeMemberId,
  ) => [
    {
      id: `ac-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      memberId,
      action,
      target,
      timeLabel: new Date().toLocaleTimeString(undefined, {
        hour: 'numeric',
        minute: '2-digit',
      }),
      module,
    },
    ...prev.activity.slice(0, 14),
  ];

  const toggleTask = (taskId: string) => {
    mutateAndSync((prev) => {
      const target = prev.tasks.find((t) => t.id === taskId);
      if (!target) return prev;
      const nextDone = !target.completed;
      return {
        ...prev,
        tasks: prev.tasks.map((t) => (t.id === taskId ? {...t, completed: nextDone} : t)),
        activity: appendActivity(
          prev,
          nextDone ? 'completed' : 'reopened',
          target.title,
          'tasks',
        ),
      };
    });
  };

  const addTask = (
    title: string,
    assigneeId?: string,
    dueLabel = '',
    extra?: {
      notes?: string;
      dueDateIso?: string;
      dueTime?: string;
      starred?: boolean;
      listName?: string;
    },
  ) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    const resolvedDueLabel =
      dueLabel.trim() ||
      (extra?.dueDateIso ? computeEventTiming(extra.dueDateIso).dayLabel : '');
    mutateAndSync((prev) => {
      const owner = assigneeId ?? prev.activeMemberId;
      return {
        ...prev,
        tasks: [
          {
            id: `t-${Date.now()}`,
            title: trimmed,
            assigneeId: owner,
            dueLabel: resolvedDueLabel,
            completed: false,
            notes: extra?.notes?.trim() || undefined,
            dueDateIso: extra?.dueDateIso || undefined,
            dueTime: extra?.dueTime || undefined,
            starred: extra?.starred || undefined,
            listName: extra?.listName?.trim() || undefined,
            subtasks: [],
          },
          ...prev.tasks,
        ],
        activity: appendActivity(prev, 'added task', trimmed, 'tasks'),
      };
    });
  };

  const updateTask = (taskId: string, patch: Partial<Omit<TaskItem, 'id'>>) => {
    mutateAndSync((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) => {
        if (t.id !== taskId) return t;
        const nextDueDateIso = patch.dueDateIso !== undefined ? patch.dueDateIso : t.dueDateIso;
        const nextDueLabel =
          patch.dueLabel !== undefined
            ? patch.dueLabel
            : patch.dueDateIso !== undefined
              ? nextDueDateIso
                ? computeEventTiming(nextDueDateIso).dayLabel
                : ''
              : t.dueLabel;
        return {
          ...t,
          ...patch,
          dueDateIso: nextDueDateIso || undefined,
          dueLabel: nextDueLabel,
        };
      }),
    }));
  };

  const toggleTaskStar = (taskId: string) => {
    mutateAndSync((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId ? {...t, starred: !t.starred} : t,
      ),
    }));
  };

  const addTaskSubtask = (taskId: string, title: string) => {
    const trimmed = title.trim();
    if (!trimmed) return;
    mutateAndSync((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              subtasks: [
                ...(t.subtasks ?? []),
                {
                  id: `st-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                  title: trimmed,
                  completed: false,
                },
              ],
            }
          : t,
      ),
    }));
  };

  const toggleTaskSubtask = (taskId: string, subtaskId: string) => {
    mutateAndSync((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              subtasks: (t.subtasks ?? []).map((st) =>
                st.id === subtaskId ? {...st, completed: !st.completed} : st,
              ),
            }
          : t,
      ),
    }));
  };

  const deleteTaskSubtask = (taskId: string, subtaskId: string) => {
    mutateAndSync((prev) => ({
      ...prev,
      tasks: prev.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              subtasks: (t.subtasks ?? []).filter((st) => st.id !== subtaskId),
            }
          : t,
      ),
    }));
  };

  const deleteTask = (taskId: string) => {
    mutateAndSync((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
    }));
  };

  const clearCompletedTasks = () => {
    mutateAndSync((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => !t.completed),
    }));
  };

  const toggleShopping = (itemId: string) => {
    mutateAndSync((prev) => {
      const target = prev.shopping.find((s) => s.id === itemId);
      if (!target) return prev;
      const nextChecked = !target.checked;
      return {
        ...prev,
        shopping: prev.shopping.map((s) => (s.id === itemId ? {...s, checked: nextChecked} : s)),
        activity: appendActivity(
          prev,
          nextChecked ? 'bought' : 're-added',
          target.label,
          'shopping',
        ),
      };
    });
  };

  const addShoppingItem = (label: string, qty = '1') => {
    const trimmed = label.trim();
    if (!trimmed) return;
    mutateAndSync((prev) => ({
      ...prev,
      shopping: [
        {
          id: `s-${Date.now()}`,
          label: trimmed,
          qty: qty.trim() || '1',
          checked: false,
          addedById: prev.activeMemberId,
        },
        ...prev.shopping,
      ],
      activity: appendActivity(prev, 'added to shopping', trimmed, 'shopping'),
    }));
  };

  const deleteShoppingItem = (itemId: string) => {
    mutateAndSync((prev) => ({
      ...prev,
      shopping: prev.shopping.filter((s) => s.id !== itemId),
    }));
  };

  const clearCheckedShopping = () => {
    mutateAndSync((prev) => ({
      ...prev,
      shopping: prev.shopping.filter((s) => !s.checked),
    }));
  };

  const addEvent = (input: {
    title: string;
    dateIso: string;
    time: string;
    location: string;
    category: EventItem['category'];
  }) => {
    const title = input.title.trim();
    if (!title) return;
    const timing = computeEventTiming(input.dateIso);
    const newEvent: EventItem = {
      id: `e-${Date.now()}`,
      title,
      dateIso: input.dateIso || undefined,
      dayLabel: timing.dayLabel,
      timeLabel: formatTimeInput(input.time),
      location: input.location.trim() || 'Home',
      category: input.category,
      dayOffset: timing.dayOffset,
    };
    mutateAndSync((prev) => ({
      ...prev,
      events: [...prev.events, newEvent].sort((a, b) => a.dayOffset - b.dayOffset),
      activity: appendActivity(prev, 'scheduled', title, 'events'),
    }));
  };

  const deleteEvent = (eventId: string) => {
    mutateAndSync((prev) => ({
      ...prev,
      events: prev.events.filter((e) => e.id !== eventId),
    }));
  };

  const addAnnouncement = (
    title: string,
    body: string,
    extra?: {
      pinned?: boolean;
      color?: KeepNoteColor;
      labels?: string[];
      checklist?: KeepChecklistItem[];
    },
  ) => {
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    const cleanChecklist = (extra?.checklist ?? []).filter((item) => item.text.trim().length > 0);
    if (!cleanTitle && !cleanBody && cleanChecklist.length === 0) return;

    const newNote: Announcement = {
      id: `an-${Date.now()}`,
      title: cleanTitle,
      body: cleanBody,
      authorId: prevActiveMemberIdFallback(stateRef.current.activeMemberId),
      timeLabel: new Date().toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
      }),
      pinned: Boolean(extra?.pinned),
      archived: false,
      color: extra?.color ?? 'default',
      labels: extra?.labels && extra.labels.length > 0 ? extra.labels : undefined,
      checklist: cleanChecklist.length > 0 ? cleanChecklist : undefined,
    };

    mutateAndSync((prev) => ({
      ...prev,
      announcements: [
        {
          ...newNote,
          authorId: prev.activeMemberId,
        },
        ...prev.announcements,
      ],
      activity: appendActivity(
        prev,
        'saved note',
        cleanTitle || cleanBody || cleanChecklist[0]?.text || 'Note',
        'announcements',
      ),
    }));
  };

  const updateAnnouncement = (
    announcementId: string,
    patch: Partial<Omit<Announcement, 'id'>>,
  ) => {
    mutateAndSync((prev) => ({
      ...prev,
      announcements: prev.announcements.map((a) =>
        a.id === announcementId ? {...a, ...patch} : a,
      ),
    }));
  };

  const deleteAnnouncement = (announcementId: string) => {
    mutateAndSync((prev) => ({
      ...prev,
      announcements: prev.announcements.filter((a) => a.id !== announcementId),
    }));
  };

  const addMilestone = (input: {
    category: MilestoneCategory;
    title: string;
    dateIso: string;
    value: string;
    notes: string;
    reminderEnabled: boolean;
    completed?: boolean;
  }) => {
    const title = input.title.trim();
    if (!title) return;
    const item: MilestoneItem = {
      id: `ms-${Date.now()}`,
      category: input.category,
      title,
      dateIso: input.dateIso,
      value: input.value.trim(),
      notes: input.notes.trim(),
      reminderEnabled: input.reminderEnabled,
      completed: Boolean(input.completed),
    };
    mutateAndSync((prev) => ({
      ...prev,
      milestones: [item, ...prev.milestones].sort((a, b) =>
        (b.dateIso || '').localeCompare(a.dateIso || ''),
      ),
      activity: appendActivity(prev, `logged ${input.category}`, title, 'milestones'),
    }));
  };

  const toggleMilestone = (id: string) => {
    mutateAndSync((prev) => ({
      ...prev,
      milestones: prev.milestones.map((m) =>
        m.id === id ? {...m, completed: !m.completed} : m,
      ),
    }));
  };

  const deleteMilestone = (id: string) => {
    mutateAndSync((prev) => ({
      ...prev,
      milestones: prev.milestones.filter((m) => m.id !== id),
    }));
  };

  const setActiveMember = (memberId: string) => {
    mutateAndSync((prev) => ({...prev, activeMemberId: memberId}));
  };

  const updateMemberNote = (memberId: string, note: string) => {
    mutateAndSync((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === memberId ? {...m, note: note.trim()} : m,
      ),
    }));
  };

  const clearAllData = () => {
    mutateAndSync((prev) => ({
      ...createEmptyFamilyState(),
      activeMemberId: prev.activeMemberId,
    }));
  };

  const syncNow = useCallback(async () => {
    if (!normalizedEmail) return;
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
      await pushStateToCloud(normalizedEmail, stateRef.current, dirtyVersionRef.current);
      return;
    }
    await pullFromCloud(normalizedEmail);
  }, [normalizedEmail, pullFromCloud, pushStateToCloud]);

  const addFamilyAccess = useCallback(
    async (targetEmail: string, name?: string) => {
      if (!normalizedEmail) throw new Error('Sign in first.');
      const nextList = await addAllowedFamilyUser(normalizedEmail, targetEmail, name);
      setAllowedUsers(nextList);
    },
    [normalizedEmail],
  );

  const removeFamilyAccess = useCallback(
    async (targetEmail: string) => {
      if (!normalizedEmail) throw new Error('Sign in first.');
      const nextList = await removeAllowedFamilyUser(normalizedEmail, targetEmail);
      setAllowedUsers(nextList);
    },
    [normalizedEmail],
  );

  return {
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
  };
}

function prevActiveMemberIdFallback(activeId: string): string {
  return activeId || 'abbu';
}
