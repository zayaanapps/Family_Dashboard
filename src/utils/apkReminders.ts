import type {EventItem, MilestoneItem} from '../types';
import {isNativeAndroidApk} from './platform';

const REMINDER_LOG_KEY = 'zayaan_apk_reminders_sent_v1';

interface NativeNotifierPlugin {
  sendNotification?(options: {
    title: string;
    message: string;
    id?: number;
  }): Promise<{shown?: boolean}>;
}

function getNativeNotifier(): NativeNotifierPlugin | null {
  if (typeof window === 'undefined' || !isNativeAndroidApk()) return null;
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        NativeAppUpdater?: NativeNotifierPlugin;
      };
    };
  };
  const plugin = win.Capacitor?.Plugins?.NativeAppUpdater;
  if (
    win.Capacitor?.isNativePlatform?.() &&
    plugin &&
    typeof plugin.sendNotification === 'function'
  ) {
    return plugin;
  }
  return null;
}

function todayKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function daysUntil(dateIso: string): number | null {
  const match = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const y = Number.parseInt(match[1], 10);
  const m = Number.parseInt(match[2], 10);
  const d = Number.parseInt(match[3], 10);
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const targetStart = new Date(y, m - 1, d).getTime();
  return Math.round((targetStart - todayStart) / 86_400_000);
}

function loadSentSet(day: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(REMINDER_LOG_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as {day?: string; ids?: string[]};
    if (parsed.day !== day || !Array.isArray(parsed.ids)) return new Set();
    return new Set(parsed.ids);
  } catch {
    return new Set();
  }
}

function saveSentSet(day: string, ids: Set<string>): void {
  try {
    window.localStorage.setItem(
      REMINDER_LOG_KEY,
      JSON.stringify({day, ids: Array.from(ids)}),
    );
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Checks upcoming milestones (vaccines, checkups, etc.) and events due today or tomorrow,
 * and posts native Android APK notifications once per item per day.
 */
export async function checkAndSendFamilyReminders(
  milestones: MilestoneItem[],
  events: EventItem[],
): Promise<void> {
  const notifier = getNativeNotifier();
  if (!notifier || typeof notifier.sendNotification !== 'function') return;

  const day = todayKey();
  const sent = loadSentSet(day);
  let changed = false;

  for (const ms of milestones) {
    if (ms.completed || !ms.reminderEnabled || !ms.dateIso) continue;
    const diff = daysUntil(ms.dateIso);
    if (diff !== 0 && diff !== 1) continue;
    const key = `ms:${ms.id}`;
    if (sent.has(key)) continue;

    const when = diff === 0 ? 'today' : 'tomorrow';
    const label = ms.category === 'vaccine' ? 'Vaccine reminder' : 'Zayaan reminder';
    const notifId = 5100 + Math.abs(ms.id.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 7) % 800);
    try {
      const res = await notifier.sendNotification({
        title: `${label}: ${ms.title}`,
        message: ms.notes
          ? `Due ${when} · ${ms.notes}`
          : `Scheduled for ${when}. Tap to view in Zayaan.`,
        id: notifId,
      });
      if (res?.shown !== false) {
        sent.add(key);
        changed = true;
      }
    } catch {
      // Ignore notification errors.
    }
  }

  for (const ev of events) {
    if (!ev.dateIso) continue;
    const diff = daysUntil(ev.dateIso);
    if (diff !== 0 && diff !== 1) continue;
    const key = `ev:${ev.id}`;
    if (sent.has(key)) continue;

    const when = diff === 0 ? 'Today' : 'Tomorrow';
    const notifId = 6100 + Math.abs(ev.id.split('').reduce((a, c) => (a * 31 + c.charCodeAt(0)) | 0, 11) % 800);
    try {
      const res = await notifier.sendNotification({
        title: `${when}: ${ev.title}`,
        message: `${ev.timeLabel}${ev.location ? ` · ${ev.location}` : ''}`,
        id: notifId,
      });
      if (res?.shown !== false) {
        sent.add(key);
        changed = true;
      }
    } catch {
      // Ignore notification errors.
    }
  }

  if (changed) {
    saveSentSet(day, sent);
  }
}
