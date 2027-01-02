import {
  AlertCircle,
  BatteryCharging,
  Bell,
  BellOff,
  Check,
  CheckCircle2,
  Clock,
  MapPin,
  MoonStar,
  Pencil,
  Play,
  RefreshCw,
  RotateCcw,
  Save,
  Square,
  Volume2,
} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {
  addMinutesToTime,
  applyAdhanTimingsPreservingNamazOffset,
  AUTO_UPDATE_INTERVALS,
  BANGLADESH_CITIES,
  BUNDLED_ADHAN_TRACK_ID,
  createDefaultAdhanSettings,
  fetchBangladeshPrayerTimes,
  formatTime12h,
  formatTime24h,
  getCachedLocalAudioPaths,
  getNamazOffsetMinutes,
  getNativeAdhanAlarmPlugin,
  getNextPrayerFromAlarms,
  loadAdhanSettings,
  parseTime24h,
  refreshDownloadedAdhanAudio,
  resolveAdhanAudioUrl,
  resolveNamazAudioUrl,
  runAutoUpdateIfDue,
  saveAdhanSettings,
  syncNativeAdhanAlarms,
  type AdhanAlarmItem,
  type AdhanAlarmSettings,
  type AutoUpdateIntervalHours,
  type DownloadedAdhanFile,
} from '../services/adhanAlarmService';
import {isNativeAndroidApk} from '../utils/platform';

interface AdhanAlarmViewProps {
  now?: Date;
  userEmail?: string | null;
  workspaceVersion?: number;
  onSettingsChange?: (settings: AdhanAlarmSettings) => void;
}

export function AdhanAlarmView({
  now,
  userEmail,
  workspaceVersion = 0,
  onSettingsChange,
}: AdhanAlarmViewProps) {
  const isApk = isNativeAndroidApk();
  const [settings, setSettings] = useState<AdhanAlarmSettings>(() => loadAdhanSettings(userEmail));
  useEffect(() => {
    setSettings(loadAdhanSettings(userEmail));
  }, [userEmail, workspaceVersion]);
  const [editingId, setEditingId] = useState<AdhanAlarmItem['id'] | null>(null);
  const [isFetching, setIsFetching] = useState(false);
  const [playingKind, setPlayingKind] = useState<'adhan' | 'namaz' | null>(null);
  const [exactAlarmAllowed, setExactAlarmAllowed] = useState<boolean>(true);
  const [exactAlarmJustGranted, setExactAlarmJustGranted] = useState<boolean>(false);
  const [batteryUnrestricted, setBatteryUnrestricted] = useState<boolean>(true);
  const [batteryJustGranted, setBatteryJustGranted] = useState<boolean>(false);
  const [downloadedFiles, setDownloadedFiles] = useState<Record<string, DownloadedAdhanFile>>(() =>
    getCachedLocalAudioPaths(),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [notice, setNotice] = useState<{type: 'ok' | 'error'; text: string} | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const settingsRef = useRef(settings);
  const wasBlockedRef = useRef(false);
  const wasBatteryBlockedRef = useRef(false);
  const onSettingsChangeRef = useRef(onSettingsChange);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    onSettingsChangeRef.current = onSettingsChange;
  }, [onSettingsChange]);

  const stopPreviewAudio = () => {
    const plugin = getNativeAdhanAlarmPlugin();
    if (plugin) {
      void plugin.stopPreview().catch(() => {});
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      audioRef.current = null;
    }
    setPlayingKind(null);
  };

  useEffect(() => {
    let active = true;
    const plugin = getNativeAdhanAlarmPlugin();

    const checkPermissions = () => {
      if (!isApk || !plugin) {
        return;
      }
      if (typeof plugin.canScheduleExactAlarms === 'function') {
        void plugin
          .canScheduleExactAlarms()
          .then((res) => {
            if (!active) return;
            const allowed = res?.allowed !== false;
            if (allowed && wasBlockedRef.current) {
              wasBlockedRef.current = false;
              setExactAlarmAllowed(true);
              setExactAlarmJustGranted(true);
              void syncNativeAdhanAlarms(settingsRef.current).catch(() => {});
            } else {
              wasBlockedRef.current = !allowed;
              setExactAlarmAllowed(allowed);
            }
          })
          .catch(() => {});
      }
      if (typeof plugin.isIgnoringBatteryOptimizations === 'function') {
        void plugin
          .isIgnoringBatteryOptimizations()
          .then((res) => {
            if (!active) return;
            const allowed = res?.allowed !== false;
            if (allowed && wasBatteryBlockedRef.current) {
              wasBatteryBlockedRef.current = false;
              setBatteryUnrestricted(true);
              setBatteryJustGranted(true);
            } else {
              wasBatteryBlockedRef.current = !allowed;
              setBatteryUnrestricted(allowed);
            }
          })
          .catch(() => {});
      }
    };

    checkPermissions();
    if (isApk) {
      void refreshDownloadedAdhanAudio().then((files) => {
        if (active) setDownloadedFiles(files);
      });
    }

    const onReturn = () => {
      if (document.visibilityState === 'visible') {
        checkPermissions();
      }
    };
    const onFocus = () => checkPermissions();

    document.addEventListener('visibilitychange', onReturn);
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onFocus);

    const pollTimer = window.setInterval(() => {
      if (
        (wasBlockedRef.current || wasBatteryBlockedRef.current) &&
        document.visibilityState === 'visible'
      ) {
        checkPermissions();
      }
    }, 1000);

    void runAutoUpdateIfDue().then((updated) => {
      if (active && updated) {
        setSettings(updated);
        onSettingsChangeRef.current?.(updated);
        setNotice({
          type: 'ok',
          text: `Auto-updated ${updated.city} times (${updated.lastFetchedDate ?? 'today'}).`,
        });
      }
    });

    return () => {
      active = false;
      window.clearInterval(pollTimer);
      document.removeEventListener('visibilitychange', onReturn);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
      stopPreviewAudio();
    };
  }, [isApk]);

  const persistAndSync = async (
    next: AdhanAlarmSettings,
    statusMessage?: string,
  ) => {
    setSettings(next);
    saveAdhanSettings(next, userEmail);
    onSettingsChange?.(next);
    try {
      const result = await syncNativeAdhanAlarms(next);
      if (statusMessage) {
        setNotice({type: 'ok', text: statusMessage});
      } else if (result.nativeSynced) {
        setNotice({
          type: 'ok',
          text: `${result.adhanScheduledCount} Adhan & ${result.namazScheduledCount} Namaz alarm${result.namazScheduledCount === 1 ? '' : 's'} synced on device.`,
        });
      }
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to sync alarms.',
      });
    }
  };

  const handleToggleAlarm = (id: AdhanAlarmItem['id']) => {
    const next: AdhanAlarmSettings = {
      ...settings,
      alarms: settings.alarms.map((a) =>
        a.id === id ? {...a, enabled: !a.enabled} : a,
      ),
    };
    void persistAndSync(next);
  };

  const handleToggleNamazAlarm = (id: AdhanAlarmItem['id']) => {
    const next: AdhanAlarmSettings = {
      ...settings,
      alarms: settings.alarms.map((a) =>
        a.id === id ? {...a, namazEnabled: !a.namazEnabled} : a,
      ),
    };
    void persistAndSync(next);
  };

  const handleEditTime = (id: AdhanAlarmItem['id'], value: string) => {
    const parsed = parseTime24h(value);
    if (!parsed) return;
    const next: AdhanAlarmSettings = {
      ...settings,
      alarms: settings.alarms.map((a) => {
        if (a.id !== id) return a;
        const offset = getNamazOffsetMinutes(a);
        const shifted = addMinutesToTime(parsed.hour, parsed.minute, offset);
        return {
          ...a,
          hour: parsed.hour,
          minute: parsed.minute,
          namazHour: shifted.hour,
          namazMinute: shifted.minute,
        };
      }),
    };
    void persistAndSync(
      next,
      `Updated ${settings.alarms.find((a) => a.id === id)?.name} Adhan to ${formatTime12h(parsed.hour, parsed.minute)}.`,
    );
  };

  const handleEditNamazTime = (id: AdhanAlarmItem['id'], value: string) => {
    const parsed = parseTime24h(value);
    if (!parsed) return;
    const next: AdhanAlarmSettings = {
      ...settings,
      alarms: settings.alarms.map((a) =>
        a.id === id ? {...a, namazHour: parsed.hour, namazMinute: parsed.minute} : a,
      ),
    };
    void persistAndSync(
      next,
      `Updated ${settings.alarms.find((a) => a.id === id)?.name} Namaz time to ${formatTime12h(parsed.hour, parsed.minute)}.`,
    );
  };

  const handleSetNamazOffset = (id: AdhanAlarmItem['id'], offsetMinutes: number) => {
    const target = settings.alarms.find((a) => a.id === id);
    if (!target) return;
    const shifted = addMinutesToTime(target.hour, target.minute, offsetMinutes);
    const next: AdhanAlarmSettings = {
      ...settings,
      alarms: settings.alarms.map((a) =>
        a.id === id ? {...a, namazHour: shifted.hour, namazMinute: shifted.minute} : a,
      ),
    };
    void persistAndSync(
      next,
      `Set ${target.name} Namaz to ${formatTime12h(shifted.hour, shifted.minute)} (+${offsetMinutes}m).`,
    );
  };

  const handleFetchLiveTimes = async () => {
    setIsFetching(true);
    setNotice(null);
    try {
      const {timings, readableDate} = await fetchBangladeshPrayerTimes(settings.city);
      const next: AdhanAlarmSettings = {
        ...settings,
        lastFetchedDate: readableDate,
        lastAutoSyncAt: Date.now(),
        alarms: applyAdhanTimingsPreservingNamazOffset(settings.alarms, timings),
      };
      await persistAndSync(next, `Synced ${settings.city} times (${readableDate}).`);
    } catch (err) {
      setNotice({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to fetch Bangladesh prayer times.',
      });
    } finally {
      setIsFetching(false);
    }
  };

  const handleResetDefaults = () => {
    const defaults = createDefaultAdhanSettings();
    const next: AdhanAlarmSettings = {
      ...defaults,
      selectedTrackId: BUNDLED_ADHAN_TRACK_ID,
      customUrl: '',
      autoUpdateEnabled: settings.autoUpdateEnabled,
      autoUpdateIntervalHours: settings.autoUpdateIntervalHours,
      alarms: defaults.alarms.map((def) => {
        const current = settings.alarms.find((a) => a.id === def.id);
        return {
          ...def,
          enabled: current ? current.enabled : def.enabled,
          namazEnabled: current ? current.namazEnabled : def.namazEnabled,
        };
      }),
    };
    setEditingId(null);
    void persistAndSync(next, 'Reset to usual Dhaka, Bangladesh times.');
  };

  const handleTogglePreview = async (kind: 'adhan' | 'namaz') => {
    if (playingKind === kind) {
      stopPreviewAudio();
      return;
    }
    stopPreviewAudio();
    const url = kind === 'namaz' ? resolveNamazAudioUrl() : resolveAdhanAudioUrl(settings);
    setNotice(null);
    const plugin = getNativeAdhanAlarmPlugin();
    if (plugin) {
      try {
        setPlayingKind(kind);
        const localAudioPath =
          kind === 'adhan' ? downloadedFiles[settings.selectedTrackId]?.localPath || '' : '';
        await plugin.playPreview({url, localAudioPath, kind});
        return;
      } catch {
        setPlayingKind(null);
      }
    }
    try {
      const audio = new Audio(url);
      if (kind === 'namaz') {
        audio.volume = 0.7;
      }
      audioRef.current = audio;
      audio.onended = () => {
        setPlayingKind(null);
        audioRef.current = null;
      };
      audio.onerror = () => {
        setPlayingKind(null);
        audioRef.current = null;
        setNotice({
          type: 'error',
          text: kind === 'namaz' ? 'Could not play mild Namaz sound.' : 'Could not play Makkah Adhan audio.',
        });
      };
      setPlayingKind(kind);
      await audio.play();
    } catch {
      setPlayingKind(null);
      setNotice({
        type: 'error',
        text: kind === 'namaz' ? 'Could not start mild Namaz sound.' : 'Could not start Adhan preview.',
      });
    }
  };

  const handleOpenExactAlarmSettings = () => {
    wasBlockedRef.current = true;
    const plugin = getNativeAdhanAlarmPlugin();
    if (plugin && typeof plugin.openExactAlarmSettings === 'function') {
      void plugin.openExactAlarmSettings().catch(() => {});
    }
  };

  const handleRequestBatteryUnrestricted = () => {
    wasBatteryBlockedRef.current = true;
    const plugin = getNativeAdhanAlarmPlugin();
    if (plugin && typeof plugin.requestIgnoreBatteryOptimizations === 'function') {
      void plugin.requestIgnoreBatteryOptimizations().catch(() => {});
    }
  };

  const activeCount = settings.alarms.filter((a) => a.enabled).length;
  const activeNamazCount = settings.alarms.filter((a) => a.namazEnabled).length;
  const nextPrayer = getNextPrayerFromAlarms(settings.alarms, now);

  return (
    <div className="space-y-3">
      {/* Next prayer summary */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-accent-soft px-3 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent text-white">
            <MoonStar className="h-4 w-4" strokeWidth={2.2} />
          </span>
          <div className="min-w-0">
            <div className="text-[11px] font-medium text-accent">Next prayer</div>
            <div className="truncate text-[13.5px] font-bold leading-tight text-ink">
              {nextPrayer.prayer.name} ·{' '}
              <span className="tabular-nums">
                {formatTime12h(nextPrayer.prayer.hour, nextPrayer.prayer.minute)}
              </span>
            </div>
          </div>
        </div>
        <span className="shrink-0 text-xs font-semibold text-accent tabular-nums">
          {nextPrayer.remaining}
        </span>
      </div>

      {/* Bangladesh city & live sync */}
      <div className="rounded-2xl border border-line bg-[#f4fbf7] p-2.5 space-y-2">
        <div className="flex items-center gap-2">
          <label className="relative flex min-w-0 flex-1 items-center">
            <MapPin
              className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-accent"
              strokeWidth={2.2}
            />
            <select
              aria-label="Select city in Bangladesh"
              value={settings.city}
              onChange={(e) => {
                const next = {...settings, city: e.target.value};
                setSettings(next);
                saveAdhanSettings(next, userEmail);
                onSettingsChange?.(next);
              }}
              className="h-9 w-full rounded-xl border border-line bg-surface pl-8 pr-6 text-xs font-semibold text-ink focus:border-accent focus:outline-none cursor-pointer"
            >
              {BANGLADESH_CITIES.map((city) => (
                <option key={city} value={city}>
                  {city}, Bangladesh
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={isFetching}
            onClick={() => void handleFetchLiveTimes()}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3 text-xs font-semibold text-white shadow-[0_2px_8px_-3px_rgba(0,122,85,0.4)] hover:bg-accent-hover disabled:opacity-55 cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isFetching ? 'animate-spin' : ''}`} />
            <span>Sync</span>
          </button>
        </div>

        <div className="flex items-center justify-between px-0.5 text-[11px] text-ink-muted">
          <span>
            {settings.lastFetchedDate
              ? `Hanafi · Synced ${settings.lastFetchedDate}`
              : 'Hanafi · Usual Bangladesh times'}
          </span>
          <button
            type="button"
            onClick={handleResetDefaults}
            className="inline-flex items-center gap-1 font-medium text-accent hover:underline cursor-pointer"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Default</span>
          </button>
        </div>
      </div>

      {isApk && !exactAlarmAllowed && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#e8d1a8] bg-[#fdf6e7] px-3 py-2 text-[11px] text-[#7a4b1c]">
          <span>Allow exact alarms so Adhan rings on time.</span>
          <button
            type="button"
            onClick={handleOpenExactAlarmSettings}
            className="shrink-0 rounded-lg border border-[#d6b375] bg-white px-2 py-1 font-semibold text-[#7a4b1c] cursor-pointer"
          >
            Enable
          </button>
        </div>
      )}

      {isApk && exactAlarmAllowed && exactAlarmJustGranted && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[11px] font-medium text-accent"
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Exact alarms enabled — Adhan will ring on time.</span>
        </div>
      )}

      {isApk && !batteryUnrestricted && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#e8d1a8] bg-[#fdf6e7] px-3 py-2 text-[11px] text-[#7a4b1c]">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <BatteryCharging className="h-3.5 w-3.5 shrink-0" />
            <span>Set battery to Unrestricted so alarm works after long screen-off.</span>
          </span>
          <button
            type="button"
            onClick={handleRequestBatteryUnrestricted}
            className="shrink-0 rounded-lg border border-[#d6b375] bg-white px-2 py-1 font-semibold text-[#7a4b1c] cursor-pointer"
          >
            Allow
          </button>
        </div>
      )}

      {isApk && batteryUnrestricted && batteryJustGranted && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-accent/30 bg-accent-soft px-3 py-2 text-[11px] font-medium text-accent"
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>Unrestricted battery allowed — alarm stays active when screen is off.</span>
        </div>
      )}

      {/* Daily prayer rows with Adhan + Namaz timing, inline edit & APK-only alarm toggles */}
      <div className="divide-y divide-line-subtle overflow-hidden rounded-2xl border border-line bg-surface">
        {settings.alarms.map((alarm) => {
          const isEditing = editingId === alarm.id;
          const isNext = alarm.id === nextPrayer.prayer.id;
          const namazOffset = getNamazOffsetMinutes(alarm);
          return (
            <div
              key={alarm.id}
              className={`px-3 py-2.5 ${isNext ? 'bg-[#f4fbf7]' : ''}`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  {isApk ? (
                    <span
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                        alarm.enabled
                          ? 'border-line bg-accent-soft text-accent'
                          : 'border-line-subtle bg-canvas text-ink-soft'
                      }`}
                    >
                      {alarm.enabled ? (
                        <Bell className="h-4 w-4" strokeWidth={2.2} />
                      ) : (
                        <BellOff className="h-4 w-4" strokeWidth={2} />
                      )}
                    </span>
                  ) : (
                    <span
                      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${
                        isNext
                          ? 'border-accent/40 bg-accent-soft text-accent'
                          : 'border-line-subtle bg-canvas text-ink-soft'
                      }`}
                    >
                      <MoonStar className="h-4 w-4" strokeWidth={2} />
                    </span>
                  )}
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-[13.5px] font-bold leading-tight text-ink">
                      <span>{alarm.name}</span>
                      {isNext && (
                        <span className="text-[10.5px] font-semibold text-accent">
                          · Next
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] tabular-nums">
                      <span className="font-semibold text-accent">
                        Adhan {formatTime12h(alarm.hour, alarm.minute)}
                      </span>
                      <span className="text-ink-soft">·</span>
                      <span className="font-medium text-[#8a5724]">
                        Namaz {formatTime12h(alarm.namazHour, alarm.namazMinute)}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setEditingId(isEditing ? null : alarm.id)}
                    aria-label={isEditing ? `Done editing ${alarm.name}` : `Edit ${alarm.name} times`}
                    className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                      isEditing
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-canvas text-ink-muted hover:text-ink'
                    }`}
                  >
                    {isEditing ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                  </button>
                  {isApk && (
                    <button
                      type="button"
                      role="switch"
                      aria-checked={alarm.enabled}
                      aria-label={`Toggle ${alarm.name} Adhan alarm`}
                      onClick={() => handleToggleAlarm(alarm.id)}
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                        alarm.enabled
                          ? 'border-accent bg-accent'
                          : 'border-line bg-surface-muted'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                          alarm.enabled ? 'translate-x-5.5' : 'translate-x-1'
                        }`}
                      />
                    </button>
                  )}
                </div>
              </div>

              {isApk && (
                <div className="mt-2 flex items-center justify-between gap-2 rounded-xl border border-line-subtle bg-canvas/70 px-2.5 py-1.5">
                  <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] font-medium text-ink-muted">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-[#8a5724]" />
                    <span className="truncate">
                      Namaz alarm ({formatTime12h(alarm.namazHour, alarm.namazMinute)} · mild tone)
                    </span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={alarm.namazEnabled}
                    aria-label={`Toggle ${alarm.name} Namaz alarm`}
                    onClick={() => handleToggleNamazAlarm(alarm.id)}
                    className={`relative inline-flex h-5.5 w-10 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
                      alarm.namazEnabled
                        ? 'border-[#b97729] bg-[#b97729]'
                        : 'border-line bg-surface-muted'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
                        alarm.namazEnabled ? 'translate-x-5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              )}

              {isEditing && (
                <div className="mt-2 space-y-2 rounded-xl border border-line-subtle bg-surface px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-ink-muted">
                      Adhan time
                    </span>
                    <input
                      type="time"
                      value={formatTime24h(alarm.hour, alarm.minute)}
                      onChange={(e) => handleEditTime(alarm.id, e.target.value)}
                      aria-label={`${alarm.name} Adhan time`}
                      className="h-8 rounded-lg border border-line bg-canvas px-2 text-xs font-semibold text-ink focus:border-accent focus:outline-none tabular-nums"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-line-subtle pt-2">
                    <span className="text-[11px] font-medium text-ink-muted">
                      Namaz time
                    </span>
                    <input
                      type="time"
                      value={formatTime24h(alarm.namazHour, alarm.namazMinute)}
                      onChange={(e) => handleEditNamazTime(alarm.id, e.target.value)}
                      aria-label={`${alarm.name} Namaz time`}
                      className="h-8 rounded-lg border border-line bg-canvas px-2 text-xs font-semibold text-ink focus:border-accent focus:outline-none tabular-nums"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="text-[10px] font-medium text-ink-soft mr-0.5">
                      After Adhan:
                    </span>
                    {[5, 10, 15, 20, 30].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => handleSetNamazOffset(alarm.id, mins)}
                        className={`rounded-md border px-2 py-0.5 text-[10.5px] font-semibold transition-colors cursor-pointer ${
                          namazOffset === mins
                            ? 'border-[#b97729] bg-[#fdf4e6] text-[#8a5724]'
                            : 'border-line bg-canvas text-ink-muted hover:text-ink'
                        }`}
                      >
                        +{mins}m
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Fixed built-in offline Makkah Azan ringtone + test playback */}
      {isApk ? (
        <div className="rounded-2xl border border-line bg-surface p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
              <Volume2 className="h-3.5 w-3.5 text-accent" />
              Adhan Ringtone
            </span>
            <button
              type="button"
              onClick={() => void handleTogglePreview('adhan')}
              className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                playingKind === 'adhan'
                  ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
                  : 'border-line bg-accent-soft text-accent hover:border-accent/45'
              }`}
            >
              {playingKind === 'adhan' ? (
                <>
                  <Square className="h-3 w-3 fill-current" />
                  <span>Stop</span>
                </>
              ) : (
                <>
                  <Play className="h-3 w-3 fill-current" />
                  <span>Test Adhan</span>
                </>
              )}
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-line-subtle bg-[#f4fbf7] px-2.5 py-2">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-semibold text-accent">
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Makkah Azan (Built-in Offline)</span>
            </span>
            <span className="shrink-0 text-[10.5px] font-medium text-ink-muted tabular-nums">
              555 KB
            </span>
          </div>

          <p className="text-[11px] text-ink-soft">
            {activeCount} of {settings.alarms.length} Adhan alarms active. Bundled offline with Clock-style wake-up.
          </p>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-line bg-surface px-3 py-2.5 text-[11px] text-ink-muted">
          <span className="inline-flex min-w-0 items-center gap-2">
            <Bell className="h-3.5 w-3.5 shrink-0 text-accent" />
            <span className="truncate">Makkah Azan rings offline inside the Android APK.</span>
          </span>
          <button
            type="button"
            onClick={() => void handleTogglePreview('adhan')}
            className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold cursor-pointer ${
              playingKind === 'adhan'
                ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
                : 'border-line bg-accent-soft text-accent'
            }`}
          >
            {playingKind === 'adhan' ? (
              <>
                <Square className="h-2.5 w-2.5 fill-current" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Play className="h-2.5 w-2.5 fill-current" />
                <span>Test</span>
              </>
            )}
          </button>
        </div>
      )}

      {/* Built-in simple mild sound for Namaz timing alarm */}
      <div className="rounded-2xl border border-line bg-surface p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
            <Bell className="h-3.5 w-3.5 text-[#8a5724]" />
            Namaz Timing Sound
          </span>
          <button
            type="button"
            onClick={() => void handleTogglePreview('namaz')}
            className={`inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer ${
              playingKind === 'namaz'
                ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
                : 'border-[#e8d7b9] bg-[#fdf4e6] text-[#8a5724] hover:border-[#b97729]/50'
            }`}
          >
            {playingKind === 'namaz' ? (
              <>
                <Square className="h-3 w-3 fill-current" />
                <span>Stop</span>
              </>
            ) : (
              <>
                <Play className="h-3 w-3 fill-current" />
                <span>Test Mild Sound</span>
              </>
            )}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-xl border border-[#eee3cf] bg-[#fdf9f2] px-2.5 py-2">
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[11.5px] font-semibold text-[#8a5724]">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">Simple Mild Chime (Built-in Offline)</span>
          </span>
          <span className="shrink-0 text-[10.5px] font-medium text-ink-muted tabular-nums">
            3.2s gentle tone
          </span>
        </div>

        <p className="text-[11px] text-ink-soft">
          {isApk
            ? `${activeNamazCount} of ${settings.alarms.length} Namaz timing alarms active. Rings gently offline in the Android APK.`
            : 'Namaz timing alarm rings gently with this built-in mild chime inside the Android APK.'}
        </p>
      </div>

      {/* Regular auto-update menu */}
      <div className="rounded-2xl border border-line bg-surface p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-ink">
              <Clock className="h-3.5 w-3.5 text-accent" />
              <span>Auto-Update Times</span>
            </div>
            <p className="mt-0.5 text-[11px] text-ink-muted">
              Keep {settings.city} prayer times fresh automatically
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autoUpdateEnabled}
            aria-label="Toggle auto-update prayer times"
            onClick={() => {
              const next: AdhanAlarmSettings = {
                ...settings,
                autoUpdateEnabled: !settings.autoUpdateEnabled,
              };
              void persistAndSync(
                next,
                next.autoUpdateEnabled
                  ? 'Auto-update enabled.'
                  : 'Auto-update paused.',
              );
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors cursor-pointer ${
              settings.autoUpdateEnabled
                ? 'border-accent bg-accent'
                : 'border-line bg-surface-muted'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                settings.autoUpdateEnabled ? 'translate-x-5.5' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {settings.autoUpdateEnabled && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-line-subtle bg-[#f4fbf7] px-2.5 py-2">
            <span className="text-[11px] font-medium text-ink-muted">
              Update frequency
            </span>
            <select
              aria-label="Auto-update frequency"
              value={settings.autoUpdateIntervalHours}
              onChange={(e) => {
                const value = Number(e.target.value) as AutoUpdateIntervalHours;
                const next: AdhanAlarmSettings = {
                  ...settings,
                  autoUpdateIntervalHours: value,
                };
                void persistAndSync(next, 'Auto-update schedule saved.');
              }}
              className="h-8 rounded-lg border border-line bg-surface px-2 text-[11px] font-semibold text-ink focus:border-accent focus:outline-none cursor-pointer"
            >
              {AUTO_UPDATE_INTERVALS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      <button
        type="button"
        disabled={isSaving}
        onClick={() => {
          setIsSaving(true);
          setEditingId(null);
          setNotice(null);
          saveAdhanSettings(settings, userEmail);
          onSettingsChange?.(settings);
          void syncNativeAdhanAlarms(settings)
            .then((result) => {
              setJustSaved(true);
              window.setTimeout(() => setJustSaved(false), 2500);
              setNotice({
                type: 'ok',
                text: result.nativeSynced
                  ? `Saved & synced ${result.adhanScheduledCount} Adhan + ${result.namazScheduledCount} Namaz alarm${result.namazScheduledCount === 1 ? '' : 's'} on device.`
                  : 'Prayer, Adhan & Namaz settings saved.',
              });
            })
            .catch((err) => {
              setNotice({
                type: 'error',
                text: err instanceof Error ? err.message : 'Unable to save & sync settings.',
              });
            })
            .finally(() => {
              setIsSaving(false);
            });
        }}
        className={`flex h-11 w-full items-center justify-center gap-2 rounded-2xl px-4 text-[13.5px] font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
          justSaved
            ? 'border border-accent/40 bg-accent-soft text-accent'
            : 'bg-accent text-white shadow-[0_6px_16px_-6px_rgba(0,122,85,0.45)] hover:bg-accent-hover'
        }`}
      >
        {justSaved ? (
          <>
            <CheckCircle2 className="h-4 w-4" />
            <span>Saved</span>
          </>
        ) : (
          <>
            <Save className="h-4 w-4" />
            <span>{isSaving ? 'Saving…' : 'Save Settings'}</span>
          </>
        )}
      </button>

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] ${
            notice.type === 'error'
              ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
              : 'border-accent/30 bg-accent-soft text-accent'
          }`}
        >
          {notice.type === 'error' ? (
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}
    </div>
  );
}
