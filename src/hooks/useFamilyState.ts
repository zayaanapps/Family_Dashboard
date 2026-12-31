import {useEffect, useState} from 'react';
import {createInitialFamilyState} from '../data/seed';
import type {FamilyState, QuickModule} from '../types';

const STORAGE_KEY = 'family_life_dashboard_v2';

function loadInitialState(): FamilyState {
  if (typeof window === 'undefined') {
    return createInitialFamilyState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialFamilyState();
    const parsed = JSON.parse(raw) as Partial<FamilyState>;
    if (
      !parsed ||
      !Array.isArray(parsed.members) ||
      !Array.isArray(parsed.tasks) ||
      !Array.isArray(parsed.events) ||
      !Array.isArray(parsed.shopping) ||
      !Array.isArray(parsed.announcements) ||
      !Array.isArray(parsed.activity)
    ) {
      return createInitialFamilyState();
    }
    const state = parsed as FamilyState;
    if (!state.familyName || state.familyName === 'KuafiZamilaZayaan') {
      return {...state, familyName: 'Family Dashboard'};
    }
    return state;
  } catch {
    return createInitialFamilyState();
  }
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
      timeLabel: 'Just now',
      module,
    },
    ...prev.activity.slice(0, 11),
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
            dueLabel,
            completed: false,
          },
          ...prev.tasks,
        ],
        activity: appendActivity(prev, 'added task', trimmed, 'tasks'),
      };
    });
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
          nextChecked ? 'checked off' : 're-added',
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

  const setActiveMember = (memberId: string) => {
    setState((prev) => ({...prev, activeMemberId: memberId}));
  };

  const resetDemoData = () => {
    const fresh = createInitialFamilyState();
    setState(fresh);
  };

  return {
    state,
    toggleTask,
    addTask,
    toggleShopping,
    addShoppingItem,
    setActiveMember,
    resetDemoData,
  };
}
