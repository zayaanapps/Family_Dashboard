import jsQR from 'jsqr';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  ArrowUpDown,
  Camera,
  Check,
  CheckCircle2,
  CloudOff,
  Copy,
  Eye,
  EyeOff,
  ImagePlus,
  KeyRound,
  Pencil,
  Plus,
  QrCode,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import {useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent} from 'react';
import {
  AUTHENTICATOR_COLORS,
  buildOtpAuthUri,
  formatSetupKey,
  formatTotpCode,
  generateTotpCode,
  getTotpRemainingMs,
  getTotpTimeStep,
  isValidBase32Secret,
  loadAuthenticatorEntries,
  normalizeBase32Secret,
  parseOtpAuthUri,
  pickAuthenticatorColor,
  saveAuthenticatorEntries,
  type AuthenticatorEntry,
  type TotpAlgorithm,
  type TotpDigits,
} from '../services/authenticatorService';
import {BottomSheet} from './BottomSheet';

interface AuthenticatorViewProps {
  userEmail?: string | null;
  workspaceVersion?: number;
  onBack?: () => void;
}

const RING_SIZE = 34;
const RING_STROKE = 3;
const RING_RADIUS = (RING_SIZE - RING_STROKE) / 2;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function AuthenticatorView({
  userEmail,
  workspaceVersion = 0,
  onBack,
}: AuthenticatorViewProps) {
  const [entries, setEntries] = useState<AuthenticatorEntry[]>(() =>
    loadAuthenticatorEntries(userEmail),
  );
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [searchQuery, setSearchQuery] = useState('');
  const [hideCodes, setHideCodes] = useState(false);
  const [showAllKeys, setShowAllKeys] = useState(false);
  const [reorderMode, setReorderMode] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedKeyId, setCopiedKeyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{type: 'ok' | 'error'; text: string} | null>(null);

  // Add / Edit modal state (2 simple modes: QR scan or Setup key)
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [addMode, setAddMode] = useState<'qr' | 'manual'>('qr');
  const [issuerDraft, setIssuerDraft] = useState('');
  const [accountDraft, setAccountDraft] = useState('');
  const [secretDraft, setSecretDraft] = useState('');
  const [algorithmDraft, setAlgorithmDraft] = useState<TotpAlgorithm>('SHA-1');
  const [digitsDraft, setDigitsDraft] = useState<TotpDigits>(6);
  const [periodDraft, setPeriodDraft] = useState<number>(30);
  const [colorDraft, setColorDraft] = useState<string>(AUTHENTICATOR_COLORS[0]);
  const [showSetupKeyDraft, setShowSetupKeyDraft] = useState(false);
  const [hideSecretInEdit, setHideSecretInEdit] = useState(false);
  const [copiedEditKey, setCopiedEditKey] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  // QR Scanner state
  const [cameraState, setCameraState] = useState<'idle' | 'starting' | 'active' | 'error'>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanRafRef = useRef<number | null>(null);
  const qrFileInputRef = useRef<HTMLInputElement | null>(null);

  const lastComputedStepsRef = useRef<Map<string, string>>(new Map());
  const noticeTimerRef = useRef<number | null>(null);

  const showNotice = useCallback((type: 'ok' | 'error', text: string) => {
    setNotice({type, text});
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current);
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null);
      noticeTimerRef.current = null;
    }, 2600);
  }, []);

  const stopCamera = useCallback(() => {
    if (scanRafRef.current !== null) {
      window.cancelAnimationFrame(scanRafRef.current);
      scanRafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraState('idle');
  }, []);

  useEffect(() => {
    return () => {
      stopCamera();
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current);
      }
    };
  }, [stopCamera]);

  // Reload entries if signed-in user scope changes
  useEffect(() => {
    const scoped = loadAuthenticatorEntries(userEmail);
    lastComputedStepsRef.current.clear();
    setEntries(scoped);
    setCodes({});
  }, [userEmail, workspaceVersion]);

  // Smooth countdown timer tick
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  // Generate/refresh TOTP codes only when an entry is new, changed, or its time step rolls over
  useEffect(() => {
    let active = true;
    const toCompute: Array<{entry: AuthenticatorEntry; cacheKey: string}> = [];

    for (const entry of entries) {
      const step = getTotpTimeStep(entry.period, nowMs);
      const cacheKey = `${entry.secret}:${entry.algorithm}:${entry.digits}:${entry.period}:${step}`;
      if (lastComputedStepsRef.current.get(entry.id) !== cacheKey || !codes[entry.id]) {
        toCompute.push({entry, cacheKey});
      }
    }

    if (toCompute.length === 0) return;

    void Promise.all(
      toCompute.map(async ({entry, cacheKey}) => {
        try {
          const code = await generateTotpCode(entry, nowMs);
          return {id: entry.id, code, cacheKey};
        } catch {
          return {id: entry.id, code: 'ERROR', cacheKey};
        }
      }),
    ).then((results) => {
      if (!active) return;
      setCodes((prev) => {
        const next = {...prev};
        let changed = false;
        for (const r of results) {
          lastComputedStepsRef.current.set(r.id, r.cacheKey);
          if (next[r.id] !== r.code) {
            next[r.id] = r.code;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    });

    return () => {
      active = false;
    };
  }, [entries, nowMs, codes]);

  const persist = useCallback(
    (next: AuthenticatorEntry[]) => {
      setEntries(next);
      saveAuthenticatorEntries(next, userEmail);
    },
    [userEmail],
  );

  const handleDecodedQrText = useCallback(
    (rawText: string) => {
      setFormError(null);
      try {
        const parsed = parseOtpAuthUri(rawText);
        const nowIso = new Date().toISOString();
        const nextEntry: AuthenticatorEntry = {
          id: `totp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          issuer: parsed.issuer,
          accountName: parsed.accountName,
          secret: parsed.secret,
          algorithm: parsed.algorithm,
          digits: parsed.digits,
          period: parsed.period,
          color: pickAuthenticatorColor(parsed.issuer),
          showSetupKey: false,
          createdAtIso: nowIso,
          updatedAtIso: nowIso,
        };
        stopCamera();
        setEntries((prev) => {
          const next = [...prev, nextEntry];
          saveAuthenticatorEntries(next, userEmail);
          return next;
        });
        setEditorOpen(false);
        setSearchQuery('');
        showNotice('ok', `Added ${nextEntry.issuer}.`);
      } catch (err) {
        setFormError(
          err instanceof Error
            ? err.message
            : 'That QR code is not a valid authenticator setup code.',
        );
      }
    },
    [stopCamera, userEmail, showNotice],
  );

  // Start / stop live camera when QR tab is open inside the add modal
  useEffect(() => {
    if (!editorOpen || editingId || addMode !== 'qr') {
      stopCamera();
      return;
    }

    let cancelled = false;

    const startScanner = async () => {
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
        setCameraState('error');
        setCameraError('Camera is not available here. You can upload a QR screenshot instead.');
        return;
      }

      setCameraState('starting');
      setCameraError(null);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: {ideal: 'environment'}},
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) {
          stream.getTracks().forEach((t) => t.stop());
          streamRef.current = null;
          return;
        }
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setCameraState('active');

        const scanFrame = () => {
          if (cancelled || !videoRef.current || !canvasRef.current) return;
          const v = videoRef.current;
          if (v.readyState >= v.HAVE_ENOUGH_DATA && v.videoWidth > 0 && v.videoHeight > 0) {
            const canvas = canvasRef.current;
            canvas.width = v.videoWidth;
            canvas.height = v.videoHeight;
            const ctx = canvas.getContext('2d', {willReadFrequently: true});
            if (ctx) {
              ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
              const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
              const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
                inversionAttempts: 'dontInvert',
              });
              if (decoded?.data) {
                if (decoded.data.toLowerCase().startsWith('otpauth://totp/')) {
                  handleDecodedQrText(decoded.data);
                  return;
                }
                setFormError('QR code scanned, but it is not an authenticator (otpauth://) code.');
              }
            }
          }
          scanRafRef.current = window.requestAnimationFrame(scanFrame);
        };

        scanRafRef.current = window.requestAnimationFrame(scanFrame);
      } catch {
        if (cancelled) return;
        setCameraState('error');
        setCameraError('Allow camera permission to scan a QR code, or upload a screenshot below.');
      }
    };

    void startScanner();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [editorOpen, editingId, addMode, stopCamera, handleDecodedQrText]);

  const handleQrImageUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setFormError(null);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          setFormError('Could not read the selected image.');
          return;
        }
        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
          inversionAttempts: 'attemptBoth',
        });
        if (!decoded?.data) {
          setFormError('No QR code found in that image. Try a clearer screenshot.');
          return;
        }
        handleDecodedQrText(decoded.data);
      };
      img.onerror = () => {
        setFormError('Could not open that image file.');
      };
      img.src = String(reader.result || '');
    };
    reader.onerror = () => {
      setFormError('Could not read the selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const visibleEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        e.issuer.toLowerCase().includes(q) ||
        e.accountName.toLowerCase().includes(q),
    );
  }, [entries, searchQuery]);

  const editingEntry = useMemo(
    () => (editingId ? entries.find((e) => e.id === editingId) || null : null),
    [editingId, entries],
  );

  const openAdd = (initialMode: 'qr' | 'manual' = 'qr') => {
    setEditingId(null);
    setAddMode(initialMode);
    setIssuerDraft('');
    setAccountDraft('');
    setSecretDraft('');
    setAlgorithmDraft('SHA-1');
    setDigitsDraft(6);
    setPeriodDraft(30);
    setColorDraft(AUTHENTICATOR_COLORS[entries.length % AUTHENTICATOR_COLORS.length]);
    setShowSetupKeyDraft(false);
    setHideSecretInEdit(false);
    setCopiedEditKey(false);
    setCopiedUri(false);
    setConfirmDeleteId(null);
    setFormError(null);
    setCameraError(null);
    setEditorOpen(true);
  };

  const openEdit = (entry: AuthenticatorEntry) => {
    setEditingId(entry.id);
    setAddMode('manual');
    setIssuerDraft(entry.issuer);
    setAccountDraft(entry.accountName);
    setSecretDraft(entry.secret);
    setAlgorithmDraft(entry.algorithm);
    setDigitsDraft(entry.digits);
    setPeriodDraft(entry.period);
    setColorDraft(entry.color);
    setShowSetupKeyDraft(Boolean(entry.showSetupKey));
    setHideSecretInEdit(false);
    setCopiedEditKey(false);
    setCopiedUri(false);
    setConfirmDeleteId(null);
    setFormError(null);
    setEditorOpen(true);
  };

  const handleSaveEntry = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const issuer = issuerDraft.trim();
    const accountName = accountDraft.trim();
    const cleanSecret = normalizeBase32Secret(secretDraft);

    if (!issuer && !accountName) {
      setFormError('Enter a service or account name.');
      return;
    }
    if (!isValidBase32Secret(cleanSecret)) {
      setFormError('Enter a valid setup key (letters A–Z and digits 2–7).');
      return;
    }

    const nowIso = new Date().toISOString();
    const existing = editingId ? entries.find((item) => item.id === editingId) : undefined;

    const nextEntry: AuthenticatorEntry = {
      id: existing?.id || `totp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      issuer: issuer || accountName,
      accountName: accountName || issuer,
      secret: cleanSecret,
      algorithm: existing ? algorithmDraft : 'SHA-1',
      digits: existing ? digitsDraft : 6,
      period: existing ? periodDraft : 30,
      color: colorDraft || pickAuthenticatorColor(issuer || accountName),
      showSetupKey: showSetupKeyDraft,
      createdAtIso: existing?.createdAtIso || nowIso,
      updatedAtIso: nowIso,
    };

    lastComputedStepsRef.current.delete(nextEntry.id);
    const next = existing
      ? entries.map((item) => (item.id === existing.id ? nextEntry : item))
      : [...entries, nextEntry];

    persist(next);
    stopCamera();
    setEditorOpen(false);
    setConfirmDeleteId(null);
    setSearchQuery('');
    showNotice('ok', existing ? `Updated ${nextEntry.issuer}.` : `Added ${nextEntry.issuer}.`);
  };

  const handleDeleteEntry = (id: string) => {
    const target = entries.find((item) => item.id === id);
    lastComputedStepsRef.current.delete(id);
    persist(entries.filter((item) => item.id !== id));
    setCodes((prev) => {
      const next = {...prev};
      delete next[id];
      return next;
    });
    setEditorOpen(false);
    setConfirmDeleteId(null);
    showNotice('ok', target ? `Removed ${target.issuer}.` : 'Code removed.');
  };

  const handleMoveEntry = (id: string, direction: -1 | 1) => {
    const idx = entries.findIndex((item) => item.id === id);
    const targetIdx = idx + direction;
    if (idx === -1 || targetIdx < 0 || targetIdx >= entries.length) return;
    const next = [...entries];
    const [moved] = next.splice(idx, 1);
    next.splice(targetIdx, 0, moved);
    persist(next);
  };

  const handleCopyCode = async (entry: AuthenticatorEntry) => {
    const code = codes[entry.id];
    if (!code || code === 'ERROR') return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedId(entry.id);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === entry.id ? null : curr));
      }, 1500);
    } catch {
      showNotice('error', `Copy manually: ${code}`);
    }
  };

  const handleCopySetupKey = async (entryId: string, secret: string) => {
    const clean = normalizeBase32Secret(secret);
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedKeyId(entryId);
      window.setTimeout(() => {
        setCopiedKeyId((curr) => (curr === entryId ? null : curr));
      }, 1500);
    } catch {
      showNotice('error', `Copy key manually: ${formatSetupKey(clean)}`);
    }
  };

  const handleCopyEditSecret = async () => {
    const clean = normalizeBase32Secret(secretDraft);
    if (!clean) return;
    try {
      await navigator.clipboard.writeText(clean);
      setCopiedEditKey(true);
      window.setTimeout(() => setCopiedEditKey(false), 1600);
    } catch {
      setFormError('Unable to copy setup key on this device.');
    }
  };

  const handleCopyOtpAuthUri = async (entry: AuthenticatorEntry) => {
    try {
      await navigator.clipboard.writeText(buildOtpAuthUri(entry));
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 1800);
    } catch {
      setFormError('Unable to copy backup link on this device.');
    }
  };

  const closeEditor = () => {
    stopCamera();
    setEditorOpen(false);
    setConfirmDeleteId(null);
    setFormError(null);
    setCameraError(null);
  };

  return (
    <div className="mx-auto max-w-[540px] space-y-2.5">
      {/* Compact Header matching app design */}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-line border-t-[3px] border-t-accent bg-surface px-2.5 py-2 shadow-[0_4px_14px_-8px_rgba(0,122,85,0.2)]">
        <div className="flex min-w-0 items-center gap-2">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="Back"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:text-ink cursor-pointer"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
            </button>
          )}
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line bg-accent-soft text-accent">
            <KeyRound className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <h1 className="truncate font-display text-[13.5px] font-bold leading-tight text-ink">
              Authenticator
            </h1>
            <p className="truncate text-[10px] text-ink-muted">
              {entries.length === 0
                ? '2FA codes · Local only'
                : `${entries.length} code${entries.length === 1 ? '' : 's'} · Tap any code to copy`}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {entries.length > 0 && (
            <>
              <button
                type="button"
                onClick={() => setShowAllKeys((v) => !v)}
                aria-label={showAllKeys ? 'Hide setup keys' : 'Show setup keys'}
                title={showAllKeys ? 'Hide setup keys' : 'Show setup keys'}
                className={`inline-flex h-7 items-center gap-1 rounded-lg border px-1.5 text-[10px] font-semibold cursor-pointer ${
                  showAllKeys
                    ? 'border-accent bg-accent-soft text-accent'
                    : 'border-line bg-canvas text-ink-muted hover:border-accent/45 hover:text-accent'
                }`}
              >
                <KeyRound className="h-3 w-3" />
                <span className="hidden sm:inline">{showAllKeys ? 'Keys On' : 'Keys'}</span>
              </button>
              <button
                type="button"
                onClick={() => setHideCodes((v) => !v)}
                aria-label={hideCodes ? 'Show codes' : 'Hide codes'}
                title={hideCodes ? 'Show codes' : 'Hide codes'}
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:border-accent/45 hover:text-accent cursor-pointer"
              >
                {hideCodes ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              </button>
            </>
          )}
          <span
            title="Sync with your Firebase account will be added later"
            className="inline-flex h-7 items-center gap-1 rounded-lg border border-[#e4d2b4] bg-[#fdf4e6] px-1.5 text-[10px] font-medium text-[#8a5724]"
          >
            <CloudOff className="h-3 w-3" />
            <span className="hidden sm:inline">Local</span>
          </span>
        </div>
      </div>

      {/* Action Bar: Search / Reorder / Add */}
      <div className="flex items-center gap-1.5">
        {entries.length > 0 && (
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-soft" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                if (e.target.value.trim()) setReorderMode(false);
              }}
              placeholder="Search accounts…"
              aria-label="Search authenticator accounts"
              className="h-9 w-full rounded-xl border border-line bg-surface pl-8 pr-7 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-soft hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}
        {entries.length > 1 && !searchQuery.trim() && (
          <button
            type="button"
            onClick={() => setReorderMode((v) => !v)}
            className={`inline-flex h-9 shrink-0 items-center gap-1 rounded-xl border px-2.5 text-[11.5px] font-semibold transition-colors cursor-pointer ${
              reorderMode
                ? 'border-accent bg-accent text-white'
                : 'border-line bg-surface text-ink-muted hover:border-accent/45 hover:text-accent'
            }`}
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">{reorderMode ? 'Done' : 'Order'}</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => openAdd('qr')}
          className={`inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 text-[11.5px] font-semibold text-white hover:bg-accent-hover active:scale-[0.99] cursor-pointer ${
            entries.length === 0 ? 'flex-1' : ''
          }`}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>{entries.length === 0 ? 'Add a code' : 'Add'}</span>
        </button>
      </div>

      {notice && (
        <div
          role={notice.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2 rounded-xl border px-2.5 py-2 text-[11px] ${
            notice.type === 'error'
              ? 'border-[#e69f98] bg-[#fef4f3] text-[#b42318]'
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

      {reorderMode && entries.length > 1 && (
        <div className="rounded-lg border border-accent/45 bg-accent-soft px-2.5 py-1 text-center text-[10px] font-medium text-accent">
          Tap ↑ / ↓ to rearrange your codes — saved automatically.
        </div>
      )}

      {/* Codes List (Google Authenticator style) */}
      {visibleEntries.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface px-4 py-8 text-center">
          <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-line bg-accent-soft text-accent">
            <ShieldCheck className="h-5.5 w-5.5" strokeWidth={1.8} />
          </span>
          <p className="mt-2.5 text-sm font-semibold text-ink">
            {entries.length === 0 ? 'No 2FA codes yet' : 'No matching accounts'}
          </p>
          <p className="mx-auto mt-1 max-w-xs text-[11px] leading-snug text-ink-muted">
            {entries.length === 0
              ? 'Scan a QR code or enter a setup key from any website to get your 6-digit verification codes.'
              : 'Try a different search term.'}
          </p>
          {entries.length === 0 && (
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <button
                type="button"
                onClick={() => openAdd('qr')}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
              >
                <QrCode className="h-4 w-4" />
                <span>Scan a QR code</span>
              </button>
              <button
                type="button"
                onClick={() => openAdd('manual')}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-4 text-xs font-semibold text-ink hover:border-accent/45 hover:bg-accent-soft cursor-pointer"
              >
                <KeyRound className="h-4 w-4 text-accent" />
                <span>Enter a setup key</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {visibleEntries.map((entry, idx) => {
            const rawCode = codes[entry.id] || '';
            const formatted =
              rawCode === 'ERROR'
                ? 'Invalid key'
                : hideCodes
                  ? entry.digits === 8
                    ? '•••• ••••'
                    : '••• •••'
                  : formatTotpCode(rawCode);
            const remainingMs = getTotpRemainingMs(entry.period, nowMs);
            const remainingSec = Math.max(1, Math.ceil(remainingMs / 1000));
            const fraction = Math.max(0, Math.min(1, remainingMs / (entry.period * 1000)));
            const dashOffset = RING_CIRCUMFERENCE * (1 - fraction);
            const isExpiring = remainingSec <= 5;
            const isWarning = !isExpiring && remainingSec <= 10;
            const ringColor = isExpiring
              ? '#b42318'
              : isWarning
                ? '#c9872b'
                : '#007a55';
            const isCopied = copiedId === entry.id;
            const initial = (entry.issuer || entry.accountName || '?').trim().charAt(0).toUpperCase();

            return (
              <div
                key={entry.id}
                className={`group rounded-2xl border-[1.5px] bg-surface transition-colors shadow-[0_2px_10px_-6px_rgba(0,122,85,0.16)] ${
                  isCopied
                    ? 'border-accent bg-accent-soft/45'
                    : isExpiring
                      ? 'border-[#e69f98]'
                      : 'border-line hover:border-accent/45'
                }`}
              >
                <div className="flex items-center gap-2.5 p-2.5">
                  <button
                    type="button"
                    disabled={reorderMode}
                    onClick={() => void handleCopyCode(entry)}
                    className={`flex min-w-0 flex-1 items-center gap-2.5 text-left ${
                      reorderMode ? 'cursor-default' : 'cursor-pointer'
                    }`}
                  >
                    <span
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-sm font-bold text-white shadow-xs"
                      style={{backgroundColor: entry.color}}
                      aria-hidden="true"
                    >
                      {initial}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="truncate text-[13px] font-bold leading-tight text-ink">
                          {entry.issuer}
                        </span>
                        {entry.accountName && entry.accountName !== entry.issuer && (
                          <span className="truncate text-[10.5px] text-ink-muted">
                            ({entry.accountName})
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex items-center gap-2">
                        <span
                          className={`font-mono text-[24px] font-bold leading-none tracking-[0.06em] tabular-nums ${
                            rawCode === 'ERROR'
                              ? 'text-[14px] text-[#b42318]'
                              : isExpiring
                                ? 'text-[#b42318]'
                                : 'text-[#046c4e]'
                          }`}
                        >
                          {formatted}
                        </span>
                        {isCopied ? (
                          <span className="inline-flex items-center gap-0.5 rounded-md border border-accent/35 bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent">
                            <Check className="h-2.5 w-2.5" />
                            <span>Copied</span>
                          </span>
                        ) : (
                          !reorderMode && (
                            <Copy className="h-3.5 w-3.5 text-ink-soft opacity-60 transition-opacity group-hover:opacity-100" />
                          )
                        )}
                      </div>
                    </div>
                  </button>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {reorderMode ? (
                      <>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveEntry(entry.id, -1)}
                          aria-label={`Move ${entry.issuer} up`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-accent-soft text-accent disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === entries.length - 1}
                          onClick={() => handleMoveEntry(entry.id, 1)}
                          aria-label={`Move ${entry.issuer} down`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-accent-soft text-accent disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <>
                        <div
                          className="relative inline-flex items-center justify-center"
                          title={`Refreshes in ${remainingSec}s`}
                          aria-label={`${remainingSec} seconds remaining`}
                        >
                          <svg
                            width={RING_SIZE}
                            height={RING_SIZE}
                            viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`}
                            className="-rotate-90"
                          >
                            <circle
                              cx={RING_SIZE / 2}
                              cy={RING_SIZE / 2}
                              r={RING_RADIUS}
                              fill="none"
                              stroke="var(--color-line-subtle)"
                              strokeWidth={RING_STROKE}
                            />
                            <circle
                              cx={RING_SIZE / 2}
                              cy={RING_SIZE / 2}
                              r={RING_RADIUS}
                              fill="none"
                              stroke={ringColor}
                              strokeWidth={RING_STROKE}
                              strokeLinecap="round"
                              strokeDasharray={RING_CIRCUMFERENCE}
                              strokeDashoffset={dashOffset}
                              style={{transition: 'stroke-dashoffset 0.2s linear, stroke 0.2s ease'}}
                            />
                          </svg>
                          <span
                            className="absolute text-[10px] font-bold tabular-nums"
                            style={{color: ringColor}}
                          >
                            {remainingSec}
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={() => openEdit(entry)}
                          aria-label={`Edit ${entry.issuer}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:border-accent/45 hover:text-ink cursor-pointer"
                        >
                          <Pencil className="h-3 w-3" />
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {(showAllKeys || entry.showSetupKey) && (
                  <div className="flex items-center justify-between gap-2 border-t border-line-subtle bg-canvas/55 px-2.5 py-1.5 rounded-b-2xl">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <KeyRound className="h-3 w-3 shrink-0 text-accent" />
                      <span className="text-[9.5px] font-semibold uppercase tracking-wide text-ink-soft">
                        Key
                      </span>
                      <code className="truncate font-mono text-[11px] font-semibold tracking-wider text-ink select-all">
                        {formatSetupKey(entry.secret)}
                      </code>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCopySetupKey(entry.id, entry.secret)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-md border border-line bg-surface px-1.5 py-0.5 text-[10px] font-semibold text-accent hover:border-accent/45 hover:bg-accent-soft cursor-pointer"
                    >
                      {copiedKeyId === entry.id ? (
                        <>
                          <Check className="h-2.5 w-2.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-2.5 w-2.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Subtle footer note about future Firebase sync */}
      <div className="flex items-start gap-2 rounded-xl border border-line bg-surface px-2.5 py-2 text-[10px] leading-snug text-ink-muted">
        <CloudOff className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#8a5724]" />
        <span>
          Codes are generated offline on this device and stored locally. Cloud sync with your connected{' '}
          <strong className="font-semibold text-ink">Firebase account</strong> will be added later.
        </span>
      </div>

      {/* Add / Edit Bottom Sheet (2 simple options only: Scan QR code + Setup key) */}
      <BottomSheet
        open={editorOpen}
        title={editingId ? 'Edit authenticator code' : 'Add authenticator code'}
        subtitle={
          editingId
            ? 'Update account label, color, or copy backup link'
            : 'Scan a QR code or enter a setup key'
        }
        icon={<KeyRound className="h-4 w-4" />}
        onClose={closeEditor}
      >
        <form onSubmit={handleSaveEntry} className="space-y-3">
          {!editingId && (
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-canvas p-1">
              <button
                type="button"
                onClick={() => {
                  setAddMode('qr');
                  setFormError(null);
                  setCameraError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  addMode === 'qr'
                    ? 'bg-surface text-accent shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <QrCode className="h-3.5 w-3.5" />
                <span>Scan QR code</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setAddMode('manual');
                  setFormError(null);
                }}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold transition-colors cursor-pointer ${
                  addMode === 'manual'
                    ? 'bg-surface text-accent shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Setup key</span>
              </button>
            </div>
          )}

          {!editingId && addMode === 'qr' ? (
            <div className="space-y-2.5">
              <div className="relative overflow-hidden rounded-2xl border border-line bg-[#0f231d] aspect-square max-h-[260px] w-full flex items-center justify-center">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`h-full w-full object-cover ${cameraState === 'active' ? 'opacity-100' : 'opacity-0'}`}
                />
                <canvas ref={canvasRef} className="hidden" />

                {cameraState === 'active' && (
                  <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                    <div className="h-44 w-44 rounded-2xl border-2 border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,0.4)]" />
                  </div>
                )}

                {cameraState !== 'active' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-5 text-center text-white/90">
                    <Camera className="h-8 w-8 text-white/75" />
                    <p className="text-xs font-medium leading-snug">
                      {cameraState === 'starting'
                        ? 'Opening camera…'
                        : cameraError || 'Point your camera at the QR code'}
                    </p>
                  </div>
                )}
              </div>

              <input
                ref={qrFileInputRef}
                type="file"
                accept="image/*"
                onChange={handleQrImageUpload}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => qrFileInputRef.current?.click()}
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-canvas px-3 text-xs font-semibold text-accent hover:bg-accent-soft cursor-pointer"
              >
                <ImagePlus className="h-4 w-4" />
                <span>Upload QR image / screenshot</span>
              </button>

              {formError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-[#e69f98] bg-[#fef4f3] px-2.5 py-2 text-[11px] text-[#b42318]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="space-y-2.5 rounded-xl border border-line bg-canvas/45 p-2.5">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-ink-muted">
                      Account / Service name
                    </label>
                    <input
                      type="text"
                      value={issuerDraft}
                      onChange={(e) => {
                        setIssuerDraft(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="e.g. Google, Facebook"
                      className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold text-ink-muted">
                      Email / Username (optional)
                    </label>
                    <input
                      type="text"
                      value={accountDraft}
                      onChange={(e) => {
                        setAccountDraft(e.target.value);
                        if (formError) setFormError(null);
                      }}
                      placeholder="e.g. name@gmail.com"
                      className="h-9 w-full rounded-xl border border-line bg-surface px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-[11px] font-semibold text-ink-muted">
                      Your key (setup code)
                    </label>
                    <div className="flex items-center gap-2">
                      {secretDraft.trim() && (
                        <button
                          type="button"
                          onClick={() => void handleCopyEditSecret()}
                          className="inline-flex items-center gap-1 text-[10.5px] font-medium text-accent hover:underline cursor-pointer"
                        >
                          {copiedEditKey ? (
                            <>
                              <Check className="h-3 w-3" />
                              <span>Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      )}
                      {editingId && (
                        <button
                          type="button"
                          onClick={() => setHideSecretInEdit((v) => !v)}
                          className="inline-flex items-center gap-1 text-[10.5px] font-medium text-ink-muted hover:text-ink cursor-pointer"
                        >
                          {hideSecretInEdit ? (
                            <>
                              <Eye className="h-3 w-3" />
                              <span>Show</span>
                            </>
                          ) : (
                            <>
                              <EyeOff className="h-3 w-3" />
                              <span>Hide</span>
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                  <input
                    type={editingId && hideSecretInEdit ? 'password' : 'text'}
                    required
                    value={secretDraft}
                    onChange={(e) => {
                      setSecretDraft(e.target.value);
                      if (formError) setFormError(null);
                    }}
                    placeholder="JBSW Y3DP EHPK 3PXP"
                    autoCapitalize="characters"
                    autoCorrect="off"
                    spellCheck={false}
                    className="h-9 w-full rounded-xl border border-line bg-surface px-3 font-mono text-xs uppercase tracking-wider text-ink placeholder:normal-case placeholder:tracking-normal placeholder:text-ink-soft focus:border-accent focus:outline-none"
                  />
                  <label className="mt-1 inline-flex items-center gap-2 pt-0.5 text-[11px] font-medium text-ink cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={showSetupKeyDraft}
                      onChange={(e) => setShowSetupKeyDraft(e.target.checked)}
                      className="h-3.5 w-3.5 accent-[#007a55]"
                    />
                    <span>Keep setup key visible on card (easy to share)</span>
                  </label>
                </div>

                {/* Color Picker */}
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-ink-muted">Color</label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {AUTHENTICATOR_COLORS.map((hex) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => setColorDraft(hex)}
                        aria-label={`Color ${hex}`}
                        className={`h-6 w-6 rounded-full border-2 transition-transform cursor-pointer ${
                          colorDraft === hex ? 'scale-110 border-ink' : 'border-transparent hover:scale-105'
                        }`}
                        style={{backgroundColor: hex}}
                      />
                    ))}
                  </div>
                </div>

                {editingEntry && (
                  <div className="border-t border-line-subtle pt-2">
                    <button
                      type="button"
                      onClick={() => void handleCopyOtpAuthUri(editingEntry)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 text-[11px] font-medium text-ink-muted hover:border-accent/45 hover:text-accent cursor-pointer"
                    >
                      {copiedUri ? <Check className="h-3 w-3 text-accent" /> : <Copy className="h-3 w-3" />}
                      <span>{copiedUri ? 'Copied backup link' : 'Copy backup link'}</span>
                    </button>
                  </div>
                )}
              </div>

              {formError && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-[#e69f98] bg-[#fef4f3] px-2.5 py-2 text-[11px] text-[#b42318]"
                >
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div className="flex items-center justify-between border-t border-line-subtle pt-2.5">
                {editingId ? (
                  confirmDeleteId === editingId ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleDeleteEntry(editingId)}
                        className="inline-flex items-center gap-1 rounded-xl border border-[#e69f98] bg-[#c62828] px-2.5 py-2 text-xs font-semibold text-white cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>Confirm</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs font-medium text-ink-muted cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(editingId)}
                      className="inline-flex items-center gap-1 rounded-xl border border-line bg-canvas px-2.5 py-2 text-xs font-medium text-[#b42318] hover:bg-[#fef4f3] cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Delete</span>
                    </button>
                  )
                ) : (
                  <span />
                )}

                <button
                  type="submit"
                  className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
                >
                  {editingId ? 'Save changes' : 'Add'}
                </button>
              </div>
            </>
          )}
        </form>
      </BottomSheet>
    </div>
  );
}
