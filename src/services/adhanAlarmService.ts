export interface AdhanTrack {
  id: string;
  label: string;
  url: string;
}

export interface AdhanAlarmItem {
  id: 'fajr' | 'dhuhr' | 'asr' | 'maghrib' | 'isha';
  name: string;
  hour: number;
  minute: number;
  enabled: boolean;
}

export type AutoUpdateIntervalHours = 12 | 24 | 72 | 168;

export const AUTO_UPDATE_INTERVALS: Array<{value: AutoUpdateIntervalHours; label: string}> = [
  {value: 12, label: 'Every 12 hours'},
  {value: 24, label: 'Daily (every 24h)'},
  {value: 72, label: 'Every 3 days'},
  {value: 168, label: 'Weekly'},
];

export interface AdhanAlarmSettings {
  city: string;
  selectedTrackId: string;
  customUrl: string;
  alarms: AdhanAlarmItem[];
  lastFetchedDate: string | null;
  autoUpdateEnabled: boolean;
  autoUpdateIntervalHours: AutoUpdateIntervalHours;
  lastAutoSyncAt: number | null;
}

export const BANGLADESH_CITIES = [
  'Dhaka',
  'Cumilla',
  'Chattogram',
  'Sylhet',
  'Rajshahi',
  'Khulna',
  'Barishal',
  'Rangpur',
  'Mymensingh',
] as const;

// Verified direct HTTPS MP3 audio streams (HTTP 200, audio/mpeg)
export const ADHAN_TRACKS: AdhanTrack[] = [
  {
    id: 'azan1',
    label: 'Traditional Adhan 1 (Makkah style)',
    url: 'https://www.islamcan.com/audio/adhan/azan1.mp3',
  },
  {
    id: 'azan2',
    label: 'Traditional Adhan 2 (Melodic)',
    url: 'https://www.islamcan.com/audio/adhan/azan2.mp3',
  },
  {
    id: 'custom',
    label: 'Custom MP3 link',
    url: '',
  },
];

const STORAGE_KEY = 'family_adhan_alarms_v1';

export function createDefaultAdhanSettings(): AdhanAlarmSettings {
  return {
    city: 'Dhaka',
    selectedTrackId: 'azan1',
    customUrl: '',
    lastFetchedDate: null,
    autoUpdateEnabled: true,
    autoUpdateIntervalHours: 24,
    lastAutoSyncAt: null,
    alarms: [
      {id: 'fajr', name: 'Fajr', hour: 5, minute: 20, enabled: true},
      {id: 'dhuhr', name: 'Dhuhr', hour: 12, minute: 2, enabled: true},
      {id: 'asr', name: 'Asr', hour: 15, minute: 47, enabled: true},
      {id: 'maghrib', name: 'Maghrib', hour: 17, minute: 24, enabled: true},
      {id: 'isha', name: 'Isha', hour: 18, minute: 44, enabled: true},
    ],
  };
}

export function loadAdhanSettings(): AdhanAlarmSettings {
  const defaults = createDefaultAdhanSettings();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AdhanAlarmSettings>;
    const savedMap = new Map(
      Array.isArray(parsed.alarms) ? parsed.alarms.map((a) => [a.id, a]) : [],
    );
    const alarms: AdhanAlarmItem[] = defaults.alarms.map((def) => {
      const hit = savedMap.get(def.id);
      if (!hit) return def;
      const hour = Number.isFinite(hit.hour) ? Math.max(0, Math.min(23, Math.trunc(hit.hour))) : def.hour;
      const minute = Number.isFinite(hit.minute) ? Math.max(0, Math.min(59, Math.trunc(hit.minute))) : def.minute;
      return {
        ...def,
        hour,
        minute,
        enabled: Boolean(hit.enabled),
      };
    });
    const validInterval = AUTO_UPDATE_INTERVALS.some((opt) => opt.value === parsed.autoUpdateIntervalHours)
      ? (parsed.autoUpdateIntervalHours as AutoUpdateIntervalHours)
      : defaults.autoUpdateIntervalHours;
    return {
      city: typeof parsed.city === 'string' && parsed.city.trim() ? parsed.city.trim() : defaults.city,
      selectedTrackId:
        typeof parsed.selectedTrackId === 'string' && ADHAN_TRACKS.some((t) => t.id === parsed.selectedTrackId)
          ? parsed.selectedTrackId
          : defaults.selectedTrackId,
      customUrl: typeof parsed.customUrl === 'string' ? parsed.customUrl.trim() : '',
      lastFetchedDate: typeof parsed.lastFetchedDate === 'string' ? parsed.lastFetchedDate : null,
      autoUpdateEnabled:
        typeof parsed.autoUpdateEnabled === 'boolean'
          ? parsed.autoUpdateEnabled
          : defaults.autoUpdateEnabled,
      autoUpdateIntervalHours: validInterval,
      lastAutoSyncAt:
        typeof parsed.lastAutoSyncAt === 'number' && Number.isFinite(parsed.lastAutoSyncAt)
          ? parsed.lastAutoSyncAt
          : null,
      alarms,
    };
  } catch {
    return defaults;
  }
}

export function saveAdhanSettings(settings: AdhanAlarmSettings): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors.
  }
}

export function resolveAdhanAudioUrl(settings: AdhanAlarmSettings): string {
  if (settings.selectedTrackId === 'custom') {
    const trimmed = settings.customUrl.trim();
    if (trimmed.startsWith('https://') || trimmed.startsWith('http://')) {
      return trimmed;
    }
    return ADHAN_TRACKS[0].url;
  }
  const found = ADHAN_TRACKS.find((t) => t.id === settings.selectedTrackId);
  return found?.url || ADHAN_TRACKS[0].url;
}

export function formatTime12h(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, '0')} ${period}`;
}

export function formatTime24h(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function parseTime24h(value: string): {hour: number; minute: number} | null {
  const match = value.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isInteger(hour) || !Number.isInteger(minute)) return null;
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return {hour, minute};
}

function parseApiTiming(raw: unknown): {hour: number; minute: number} | null {
  if (typeof raw !== 'string') return null;
  const clean = raw.trim().split(' ')[0];
  return parseTime24h(clean);
}

/**
 * Fetches live daily prayer times for a Bangladesh city from AlAdhan API
 * using method=1 (University of Islamic Sciences, Karachi) & school=1 (Hanafi),
 * matching standard Bangladesh / Islamic Foundation timings.
 */
export async function fetchBangladeshPrayerTimes(
  city: string,
): Promise<{
  timings: Record<AdhanAlarmItem['id'], {hour: number; minute: number}>;
  readableDate: string;
}> {
  const url = `https://api.aladhan.com/v1/timingsByCity?city=${encodeURIComponent(
    city,
  )}&country=Bangladesh&method=1&school=1`;
  const res = await fetch(url, {method: 'GET', cache: 'no-store'});
  if (!res.ok) {
    throw new Error(`Could not load prayer times (HTTP ${res.status}).`);
  }
  const payload = (await res.json()) as {
    code?: number;
    data?: {
      timings?: Record<string, string>;
      date?: {readable?: string};
    };
  };
  const t = payload?.data?.timings;
  if (!t) {
    throw new Error('Prayer times response was empty.');
  }

  const fajr = parseApiTiming(t.Fajr);
  const dhuhr = parseApiTiming(t.Dhuhr);
  const asr = parseApiTiming(t.Asr);
  const maghrib = parseApiTiming(t.Maghrib);
  const isha = parseApiTiming(t.Isha);

  if (!fajr || !dhuhr || !asr || !maghrib || !isha) {
    throw new Error('Incomplete prayer time data received.');
  }

  return {
    timings: {fajr, dhuhr, asr, maghrib, isha},
    readableDate: payload.data?.date?.readable || new Date().toLocaleDateString(),
  };
}

interface NativeAdhanAlarmPlugin {
  syncAlarms(options: {alarmsJson: string; audioUrl: string}): Promise<{scheduled?: number}>;
  cancelAllAlarms(): Promise<void>;
  playPreview(options: {url: string}): Promise<void>;
  stopPreview(): Promise<void>;
  canScheduleExactAlarms?(): Promise<{allowed?: boolean}>;
  openExactAlarmSettings?(): Promise<void>;
}

export function getNativeAdhanAlarmPlugin(): NativeAdhanAlarmPlugin | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: {
        NativeAdhanAlarm?: NativeAdhanAlarmPlugin;
      };
    };
  };
  const plugin = win.Capacitor?.Plugins?.NativeAdhanAlarm;
  if (
    win.Capacitor?.isNativePlatform?.() &&
    plugin &&
    typeof plugin.syncAlarms === 'function'
  ) {
    return plugin;
  }
  return null;
}

export async function syncNativeAdhanAlarms(
  settings: AdhanAlarmSettings,
): Promise<{nativeSynced: boolean; scheduledCount: number}> {
  const plugin = getNativeAdhanAlarmPlugin();
  const audioUrl = resolveAdhanAudioUrl(settings);
  const enabledCount = settings.alarms.filter((a) => a.enabled).length;
  if (!plugin) {
    return {nativeSynced: false, scheduledCount: enabledCount};
  }
  const res = await plugin.syncAlarms({
    alarmsJson: JSON.stringify(settings.alarms),
    audioUrl,
  });
  return {
    nativeSynced: true,
    scheduledCount: typeof res?.scheduled === 'number' ? res.scheduled : enabledCount,
  };
}

export function shouldAutoUpdatePrayerTimes(
  settings: AdhanAlarmSettings,
  nowMs = Date.now(),
): boolean {
  if (!settings.autoUpdateEnabled) return false;
  if (!settings.lastAutoSyncAt) return true;
  const intervalMs = settings.autoUpdateIntervalHours * 60 * 60 * 1000;
  return nowMs - settings.lastAutoSyncAt >= intervalMs;
}

let autoUpdateInFlight: Promise<AdhanAlarmSettings | null> | null = null;

export async function runAutoUpdateIfDue(
  force = false,
): Promise<AdhanAlarmSettings | null> {
  const current = loadAdhanSettings();
  if (!force && !shouldAutoUpdatePrayerTimes(current)) {
    return null;
  }
  if (autoUpdateInFlight) return autoUpdateInFlight;

  autoUpdateInFlight = (async () => {
    try {
      const {timings, readableDate} = await fetchBangladeshPrayerTimes(current.city);
      const updated: AdhanAlarmSettings = {
        ...current,
        lastFetchedDate: readableDate,
        lastAutoSyncAt: Date.now(),
        alarms: current.alarms.map((a) => ({
          ...a,
          hour: timings[a.id].hour,
          minute: timings[a.id].minute,
        })),
      };
      saveAdhanSettings(updated);
      await syncNativeAdhanAlarms(updated);
      return updated;
    } catch {
      return null;
    } finally {
      autoUpdateInFlight = null;
    }
  })();

  return autoUpdateInFlight;
}
