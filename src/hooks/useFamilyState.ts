import {useEffect, useState} from 'react';
import {createEmptyFamilyState} from '../data/seed';
import type {EventItem, FamilyState, QuickModule} from '../types';

const STORAGE_KEY = 'family_life_dashboard_v3';

function loadInitialState(): FamilyState {
  if (typeof window === 'undefined') {
    return createEmptyFamilyState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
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
    const state = parsed as FamilyState;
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

export function computeEventTiming(dateIso?: string, fallbackOffset = 0, fallbackLabel = 'Today'): {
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

export function useFamilyState() {
  const [state, setState] = useState<FamilyState>(loadInitialState);

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors in restricted browsing contexts.
    }
  }, [state]);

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
    setState((prev) => {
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

  const addTask = (title: string, assigneeId?: string, dueLabel = 'Today') => {
    const trimmed = title.trim();
    if (!trimmed) return;
    setState((prev) => {
      const owner = assigneeId ?? prev.activeMemberId;
      return {
        ...prev,
        tasks: [
          {
            id: `t-${Date.now()}`,
            title: trimmed,
            assigneeId: owner,
            dueLabel: dueLabel.trim() || 'Today',
            completed: false,
          },
          ...prev.tasks,
        ],
        activity: appendActivity(prev, 'added task', trimmed, 'tasks'),
      };
    });
  };

  const deleteTask = (taskId: string) => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => t.id !== taskId),
    }));
  };

  const clearCompletedTasks = () => {
    setState((prev) => ({
      ...prev,
      tasks: prev.tasks.filter((t) => !t.completed),
    }));
  };

  const toggleShopping = (itemId: string) => {
    setState((prev) => {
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
    setState((prev) => ({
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
    setState((prev) => ({
      ...prev,
      shopping: prev.shopping.filter((s) => s.id !== itemId),
    }));
  };

  const clearCheckedShopping = () => {
    setState((prev) => ({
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
    setState((prev) => ({
      ...prev,
      events: [...prev.events, newEvent].sort((a, b) => a.dayOffset - b.dayOffset),
      activity: appendActivity(prev, 'scheduled', title, 'events'),
    }));
  };

  const deleteEvent = (eventId: string) => {
    setState((prev) => ({
      ...prev,
      events: prev.events.filter((e) => e.id !== eventId),
    }));
  };

  const addAnnouncement = (title: string, body: string) => {
    const cleanTitle = title.trim();
    const cleanBody = body.trim();
    if (!cleanTitle && !cleanBody) return;
    setState((prev) => ({
      ...prev,
      announcements: [
        {
          id: `an-${Date.now()}`,
          title: cleanTitle || 'Family Note',
          body: cleanBody || cleanTitle,
          authorId: prev.activeMemberId,
          timeLabel: new Date().toLocaleDateString(undefined, {
            day: 'numeric',
            month: 'short',
          }),
        },
        ...prev.announcements,
      ],
      activity: appendActivity(prev, 'posted note', cleanTitle || cleanBody, 'announcements'),
    }));
  };

  const deleteAnnouncement = (announcementId: string) => {
    setState((prev) => ({
      ...prev,
      announcements: prev.announcements.filter((a) => a.id !== announcementId),
    }));
  };

  const setActiveMember = (memberId: string) => {
    setState((prev) => ({...prev, activeMemberId: memberId}));
  };

  const updateMemberNote = (memberId: string, note: string) => {
    setState((prev) => ({
      ...prev,
      members: prev.members.map((m) =>
        m.id === memberId ? {...m, note: note.trim()} : m,
      ),
    }));
  };

  const clearAllData = () => {
    setState((prev) => ({
      ...createEmptyFamilyState(),
      activeMemberId: prev.activeMemberId,
    }));
  };

  return {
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
  };
}
