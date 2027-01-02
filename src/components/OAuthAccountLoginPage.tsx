import {
  AlertCircle,
  CheckCircle2,
  HardDrive,
  Loader2,
  LogIn,
  ShieldCheck,
  X,
} from 'lucide-react';
import {useEffect, useMemo, useState} from 'react';
import {
  buildInAppAccountCallbackUrl,
  completeDriveQuotaRedirectIfPending,
  fetchDriveStorageQuotaViaPopup,
  formatStorageGb,
  startDriveQuotaRedirect,
  type DriveAccountLoginResult,
} from '../services/googleAccountManagerService';

export function OAuthAccountLoginPage() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const nonce = params.get('nonce') || '';
  const loginHint = (params.get('loginHint') || '').trim().toLowerCase();

  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<DriveAccountLoginResult | null>(null);
  const [returnUrl, setReturnUrl] = useState<string | null>(null);

  const finishSuccess = (data: DriveAccountLoginResult) => {
    setResult(data);
    setBusy(false);
    const callbackUrl = buildInAppAccountCallbackUrl(nonce, {
      status: 'ok',
      ...data,
    });
    setReturnUrl(callbackUrl);
    window.setTimeout(() => {
      window.location.href = callbackUrl;
    }, 350);
  };

  useEffect(() => {
    let active = true;
    void completeDriveQuotaRedirectIfPending()
      .then((res) => {
        if (!active) return;
        if (res) {
          finishSuccess(res);
        } else {
          setBusy(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        setBusy(false);
        setError(err instanceof Error ? err.message : 'Sign-in could not be completed.');
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleContinueWithGoogle = async () => {
    if (!nonce) {
      setError('Missing verification session. Return to Zayaan and try again.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetchDriveStorageQuotaViaPopup(loginHint || undefined);
      finishSuccess(res);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err
          ? String((err as {code: unknown}).code)
          : '';
      if (
        code === 'auth/popup-blocked' ||
        code === 'auth/operation-not-supported-in-this-environment'
      ) {
        try {
          await startDriveQuotaRedirect(loginHint || undefined);
          return;
        } catch (redirectErr) {
          setError(
            redirectErr instanceof Error
              ? redirectErr.message
              : 'Could not start Google login.',
          );
          setBusy(false);
          return;
        }
      }
      setError(
        err instanceof Error ? err.message : 'Google sign-in was cancelled or blocked.',
      );
      setBusy(false);
    }
  };

  const handleCancel = () => {
    const cancelUrl = buildInAppAccountCallbackUrl(nonce, {
      status: 'cancelled',
      message: 'Google login cancelled.',
    });
    window.location.href = cancelUrl;
  };

  return (
    <div className="flex min-h-dvh items-center justify-center bg-canvas px-4 py-6 text-ink">
      <div className="w-full max-w-sm overflow-hidden rounded-2xl border border-line bg-surface shadow-lg">
        <div className="flex items-center justify-between gap-2 border-b border-line-subtle px-4 py-3">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-accent-soft text-accent">
              <HardDrive className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-bold text-ink">
                In-App Google Login
              </h1>
              <p className="truncate text-[11px] text-ink-soft">
                {loginHint ? `Refresh ${loginHint}` : 'Add account & check storage'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleCancel}
            aria-label="Cancel and return to Zayaan"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-3 p-4">
          <div className="flex items-start gap-2 rounded-xl border border-line bg-canvas/70 px-3 py-2 text-[11px] leading-snug text-ink-muted">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
            <span>
              Runs inside this browser tab only. Your extra Google account will{' '}
              <strong className="font-semibold text-ink">not</strong> be added to Android
              phone Settings.
            </span>
          </div>

          {result && returnUrl ? (
            <div className="space-y-3 rounded-xl border border-[#b9dfc6] bg-[#eef8f1] p-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1f6a3c]">
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span className="truncate">Verified {result.email}</span>
              </div>
              <p className="text-[11px] text-[#1f6a3c] tabular-nums">
                Used {formatStorageGb(result.usedGb)} of {formatStorageGb(result.limitGb)}.
                Returning to Zayaan…
              </p>
              <a
                href={returnUrl}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-4 text-xs font-semibold text-white hover:bg-accent-hover"
              >
                <span>Return to Zayaan</span>
              </a>
            </div>
          ) : (
            <>
              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#e69f98] bg-[#fef4f3] px-3 py-2 text-[11px] text-[#b42318]"
                >
                  <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={() => void handleContinueWithGoogle()}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 text-xs font-semibold text-white transition-colors hover:bg-accent-hover active:scale-[0.99] cursor-pointer disabled:opacity-60"
              >
                {busy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Checking Google account…</span>
                  </>
                ) : (
                  <>
                    <LogIn className="h-4 w-4" />
                    <span>
                      {loginHint ? `Sign in as ${loginHint}` : 'Continue with Google'}
                    </span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleCancel}
                className="flex min-h-[40px] w-full items-center justify-center rounded-xl border border-line bg-canvas px-4 text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                Cancel
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
