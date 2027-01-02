import {readUserScopedItem, writeUserScopedItem} from '../utils/userStorage';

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
  namazHour: number;
  namazMinute: number;
  namazEnabled: boolean;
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

// Bundled offline Makkah Azan MP3 (required Adhan ringtone for the app & APK)
export const BUNDLED_ADHAN_TRACK_ID = 'makkah_bundled';

export const ADHAN_TRACKS: AdhanTrack[] = [
  {
    id: BUNDLED_ADHAN_TRACK_ID,
    label: 'Makkah Azan (Built-in Offline)',
    url: `${import.meta.env.BASE_URL}audio/makkah-azan.mp3`,
  },
];

export const NAMAZ_MILD_SOUND_URL = `${import.meta.env.BASE_URL}audio/namaz-mild.wav`;

const DEFAULT_NAMAZ_OFFSETS: Record<AdhanAlarmItem['id'], number> = {
  fajr: 20,
  dhuhr: 15,
  asr: 15,
  maghrib: 5,
  isha: 15,
};

export function addMinutesToTime(
  hour: number,
  minute: number,
  deltaMinutes: number,
): {hour: number; minute: number} {
  const total = ((hour * 60 + minute + deltaMinutes) % (24 * 60) + 24 * 60) % (24 * 60);
  return {
    hour: Math.floor(total / 60),
    minute: total % 60,
  };
}

export function getNamazOffsetMinutes(alarm: Pick<AdhanAlarmItem, 'hour' | 'minute' | 'namazHour' | 'namazMinute'>): number {
  const adhanTotal = alarm.hour * 60 + alarm.minute;
  const namazTotal = alarm.namazHour * 60 + alarm.namazMinute;
  let diff = namazTotal - adhanTotal;
  if (diff < 0) diff += 24 * 60;
  return diff;
}

const STORAGE_KEY = 'family_adhan_alarms_v1';

export function createDefaultAdhanSettings(): AdhanAlarmSettings {
  return {
    city: 'Dhaka',
    selectedTrackId: BUNDLED_ADHAN_TRACK_ID,
    customUrl: '',
    lastFetchedDate: null,
    autoUpdateEnabled: true,
    autoUpdateIntervalHours: 24,
    lastAutoSyncAt: null,
    alarms: [
      {id: 'fajr', name: 'Fajr', hour: 5, minute: 20, enabled: true, namazHour: 5, namazMinute: 40, namazEnabled: true},
      {id: 'dhuhr', name: 'Dhuhr', hour: 12, minute: 2, enabled: true, namazHour: 12, namazMinute: 17, namazEnabled: true},
      {id: 'asr', name: 'Asr', hour: 15, minute: 47, enabled: true, namazHour: 16, namazMinute: 2, namazEnabled: true},
      {id: 'maghrib', name: 'Maghrib', hour: 17, minute: 24, enabled: true, namazHour: 17, namazMinute: 29, namazEnabled: true},
      {id: 'isha', name: 'Isha', hour: 18, minute: 44, enabled: true, namazHour: 18, namazMinute: 59, namazEnabled: true},
    ],
  };
}

export function loadAdhanSettings(userEmail?: string | null): AdhanAlarmSettings {
  const defaults = createDefaultAdhanSettings();
  try {
    const raw = readUserScopedItem(STORAGE_KEY, STORAGE_KEY, userEmail);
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
      const fallbackNamaz = addMinutesToTime(hour, minute, DEFAULT_NAMAZ_OFFSETS[def.id]);
      const namazHour = Number.isFinite(hit.namazHour)
        ? Math.max(0, Math.min(23, Math.trunc(hit.namazHour as number)))
        : fallbackNamaz.hour;
      const namazMinute = Number.isFinite(hit.namazMinute)
        ? Math.max(0, Math.min(59, Math.trunc(hit.namazMinute as number)))
        : fallbackNamaz.minute;
      return {
        ...def,
        hour,
        minute,
        enabled: Boolean(hit.enabled),
        namazHour,
        namazMinute,
        namazEnabled: typeof hit.namazEnabled === 'boolean' ? hit.namazEnabled : def.namazEnabled,
      };
    });
    const validInterval = AUTO_UPDATE_INTERVALS.some((opt) => opt.value === parsed.autoUpdateIntervalHours)
      ? (parsed.autoUpdateIntervalHours as AutoUpdateIntervalHours)
      : defaults.autoUpdateIntervalHours;
    return {
      city: typeof parsed.city === 'string' && parsed.city.trim() ? parsed.city.trim() : defaults.city,
      selectedTrackId: BUNDLED_ADHAN_TRACK_ID,
      customUrl: '',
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

export function saveAdhanSettings(settings: AdhanAlarmSettings, userEmail?: string | null): void {
  try {
    writeUserScopedItem(STORAGE_KEY, JSON.stringify(settings), userEmail);
  } catch {
    // Ignore storage quota errors.
  }
}

export function resolveAdhanAudioUrl(_settings?: AdhanAlarmSettings): string {
  const url = ADHAN_TRACKS[0].url;
  if (url.startsWith('/') && typeof window !== 'undefined') {
    return new URL(url, window.location.origin).toString();
  }
  return url;
}

export function resolveNamazAudioUrl(): string {
  if (NAMAZ_MILD_SOUND_URL.startsWith('/') && typeof window !== 'undefined') {
    return new URL(NAMAZ_MILD_SOUND_URL, window.location.origin).toString();
  }
  return NAMAZ_MILD_SOUND_URL;
}

export function formatTime12h(hour: number, minute: number): string {
  const period = hour >= 12 ? 'PM' : 'AM';
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, '0')} ${period}`;
}

export function formatTime24h(hour: number, minute: number): string {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export function getNextPrayerFromAlarms(
  alarms: AdhanAlarmItem[],
  now: Date = new Date(),
): {prayer: AdhanAlarmItem; remaining: string} {
  const ordered = [...alarms].sort((a, b) => a.hour * 60 + a.minute - (b.hour * 60 + b.minute));
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  for (const prayer of ordered) {
    const pMinutes = prayer.hour * 60 + prayer.minute;
    if (pMinutes > nowMinutes) {
      const diff = pMinutes - nowMinutes;
      const h = Math.floor(diff / 60);
      const m = diff % 60;
      return {prayer, remaining: h > 0 ? `in ${h}h ${m}m` : `in ${m}m`};
    }
  }
  const first = ordered[0];
  const diff = 24 * 60 - nowMinutes + (first.hour * 60 + first.minute);
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return {prayer: first, remaining: `in ${h}h ${m}m`};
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

export interface DownloadedAdhanFile {
  localPath: string;
  sizeBytes: number;
}

interface NativeAdhanAlarmPlugin {
  syncAlarms(options: {
    alarmsJson: string;
    audioUrl: string;
    localAudioPath?: string;
    namazAudioUrl?: string;
  }): Promise<{scheduled?: number; adhanScheduled?: number; namazScheduled?: number}>;
  cancelAllAlarms(): Promise<void>;
  playPreview(options: {url: string; localAudioPath?: string; kind?: 'adhan' | 'namaz'}): Promise<void>;
  stopPreview(): Promise<void>;
  canScheduleExactAlarms?(): Promise<{allowed?: boolean}>;
  openExactAlarmSettings?(): Promise<void>;
  isIgnoringBatteryOptimizations?(): Promise<{allowed?: boolean}>;
  requestIgnoreBatteryOptimizations?(): Promise<void>;
  getDownloadedAdhanAudio?(): Promise<{files?: Record<string, DownloadedAdhanFile>}>;
  downloadAdhanAudio?(options: {
    trackId: string;
    url: string;
  }): Promise<{trackId: string; localPath: string; sizeBytes: number}>;
  deleteDownloadedAdhanAudio?(options: {trackId: string}): Promise<void>;
}

const LOCAL_PATHS_KEY = 'family_adhan_local_paths_v1';

export function getCachedLocalAudioPaths(): Record<string, DownloadedAdhanFile> {
  try {
    const raw = window.localStorage.getItem(LOCAL_PATHS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, DownloadedAdhanFile>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCachedLocalAudioPaths(files: Record<string, DownloadedAdhanFile>): void {
  try {
    window.localStorage.setItem(LOCAL_PATHS_KEY, JSON.stringify(files));
  } catch {
    // Ignore storage quota errors.
  }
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

export function formatBytesCompact(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function refreshDownloadedAdhanAudio(): Promise<Record<string, DownloadedAdhanFile>> {
  const plugin = getNativeAdhanAlarmPlugin();
  if (!plugin || typeof plugin.getDownloadedAdhanAudio !== 'function') {
    return {};
  }
  try {
    const res = await plugin.getDownloadedAdhanAudio();
    const files = res?.files && typeof res.files === 'object' ? res.files : {};
    saveCachedLocalAudioPaths(files);
    return files;
  } catch {
    return getCachedLocalAudioPaths();
  }
}

export async function syncNativeAdhanAlarms(
  settings: AdhanAlarmSettings,
  downloadedOverride?: Record<string, DownloadedAdhanFile>,
): Promise<{
  nativeSynced: boolean;
  scheduledCount: number;
  adhanScheduledCount: number;
  namazScheduledCount: number;
}> {
  const plugin = getNativeAdhanAlarmPlugin();
  const audioUrl = resolveAdhanAudioUrl(settings);
  const namazAudioUrl = resolveNamazAudioUrl();
  const adhanEnabledCount = settings.alarms.filter((a) => a.enabled).length;
  const namazEnabledCount = settings.alarms.filter((a) => a.namazEnabled).length;
  const enabledCount = adhanEnabledCount + namazEnabledCount;
  if (!plugin) {
    return {
      nativeSynced: false,
      scheduledCount: enabledCount,
      adhanScheduledCount: adhanEnabledCount,
      namazScheduledCount: namazEnabledCount,
    };
  }
  const files = downloadedOverride ?? getCachedLocalAudioPaths();
  const localAudioPath = files[settings.selectedTrackId]?.localPath || '';
  const res = await plugin.syncAlarms({
    alarmsJson: JSON.stringify(settings.alarms),
    audioUrl,
    localAudioPath,
    namazAudioUrl,
  });
  return {
    nativeSynced: true,
    scheduledCount: typeof res?.scheduled === 'number' ? res.scheduled : enabledCount,
    adhanScheduledCount:
      typeof res?.adhanScheduled === 'number' ? res.adhanScheduled : adhanEnabledCount,
    namazScheduledCount:
      typeof res?.namazScheduled === 'number' ? res.namazScheduled : namazEnabledCount,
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

export function applyAdhanTimingsPreservingNamazOffset(
  alarms: AdhanAlarmItem[],
  timings: Record<AdhanAlarmItem['id'], {hour: number; minute: number}>,
): AdhanAlarmItem[] {
  return alarms.map((a) => {
    const offset = getNamazOffsetMinutes(a);
    const nextAdhan = timings[a.id];
    const nextNamaz = addMinutesToTime(nextAdhan.hour, nextAdhan.minute, offset);
    return {
      ...a,
      hour: nextAdhan.hour,
      minute: nextAdhan.minute,
      namazHour: nextNamaz.hour,
      namazMinute: nextNamaz.minute,
    };
  });
}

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
        alarms: applyAdhanTimingsPreservingNamazOffset(current.alarms, timings),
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
