import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Globe,
  Loader2,
  Trash2,
} from 'lucide-react';
import {useState, type FormEvent} from 'react';
import {
  clearSavedAppsScriptDriveUrl,
  getAppsScriptDriveUrl,
  getEnvAppsScriptDriveUrl,
  getSavedAppsScriptDriveUrl,
  saveAppsScriptDriveUrl,
  testAppsScriptDriveUrl,
} from '../utils/appsScriptConfig';
import {clearSessionGalleryCache} from './ZayaanGallery';

export function AppsScriptCard() {
  const envUrl = getEnvAppsScriptDriveUrl();
  const [savedUrl, setSavedUrl] = useState<string | null>(() => getSavedAppsScriptDriveUrl());
  const [draft, setDraft] = useState<string>(() => savedUrl || envUrl || '');
  const [isTesting, setIsTesting] = useState(false);
  const [showSteps, setShowSteps] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const activeUrl = savedUrl || envUrl || getAppsScriptDriveUrl();

  const handleSaveAndTest = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setIsTesting(true);
    try {
      const {rootFolderName} = await testAppsScriptDriveUrl(draft);
      const saved = saveAppsScriptDriveUrl(draft);
      setSavedUrl(saved);
      clearSessionGalleryCache();
      setFeedback({
        type: 'success',
        text: `Connected to "${rootFolderName}". Documents and Zayaan Gallery now work without Google Sign-In.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to connect to Apps Script URL.',
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleClear = () => {
    clearSavedAppsScriptDriveUrl();
    clearSessionGalleryCache();
    setSavedUrl(null);
    setDraft(envUrl || '');
    setFeedback({
      type: 'success',
      text: envUrl
        ? 'Device override cleared. Using site-wide Apps Script link.'
        : 'Saved Apps Script link removed. Google Sign-In will be used.',
    });
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold ${
                activeUrl
                  ? 'border-[#bde2dd] bg-accent-soft text-accent'
                  : 'border-line bg-canvas text-ink-soft'
              }`}
            >
              {activeUrl ? (
                <>
                  <CheckCircle2 className="h-3 w-3" />
                  <span>{savedUrl ? 'Active on this device' : 'Active site-wide'}</span>
                </>
              ) : (
                <span>Not configured</span>
              )}
            </span>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
            Use a free Google Apps Script Web App so anyone can view Documents and Zayaan Gallery
            without Google Sign-In or OAuth verification.
          </p>
        </div>
      </div>

      <form onSubmit={(e) => void handleSaveAndTest(e)} className="space-y-2">
        <input
          type="url"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="https://script.google.com/macros/s/.../exec"
          aria-label="Google Apps Script Web App URL"
          className="min-h-[40px] w-full rounded-xl border border-line bg-canvas px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
        />
        <div className="flex items-center gap-2">
          <button
            type="submit"
            disabled={isTesting || !draft.trim()}
            className="inline-flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-accent bg-accent px-3 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:opacity-55 cursor-pointer"
          >
            {isTesting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Globe className="h-3.5 w-3.5" />
            )}
            <span>{isTesting ? 'Testing…' : 'Test & Save URL'}</span>
          </button>
          {savedUrl && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Remove saved Apps Script URL"
              className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl border border-[#e3c3bc] bg-[#fdf5f3] px-3 text-xs font-medium text-[#9b3d2b] hover:bg-[#fae7e3] cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          )}
        </div>
      </form>

      {feedback && (
        <p
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-xl border px-3 py-2 text-xs ${
            feedback.type === 'error'
              ? 'border-[#e3c3bc] bg-[#fdf5f3] text-[#9b3d2b]'
              : 'border-accent/25 bg-accent-soft text-accent'
          }`}
        >
          {feedback.text}
        </p>
      )}

      <button
        type="button"
        onClick={() => setShowSteps((v) => !v)}
        className="flex w-full items-center justify-between rounded-xl border border-line bg-canvas/70 px-3 py-2 text-left text-[11px] font-semibold text-ink-muted hover:text-ink cursor-pointer"
      >
        <span>How to set up free access (100% free)</span>
        {showSteps ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
      </button>

      {showSteps && (
        <ol className="space-y-1.5 rounded-xl border border-line bg-canvas/60 px-3 py-2.5 text-[11px] leading-relaxed text-ink-muted list-decimal list-inside">
          <li>
            Open <span className="font-semibold text-ink">script.google.com</span> on your phone or
            browser and paste <span className="font-semibold text-ink">apps-script/Code.gs</span>.
          </li>
          <li>
            Tap <span className="font-semibold text-ink">Deploy → New deployment → Web app</span>.
            Set <span className="font-semibold text-ink">Execute as: Me</span> and{' '}
            <span className="font-semibold text-ink">Who has access: Anyone</span>.
          </li>
          <li>
            Approve the one-time Google permission prompt and copy the{' '}
            <span className="font-semibold text-ink">/exec</span> URL.
          </li>
          <li>
            Paste it above for this phone, or save it in GitHub Repo{' '}
            <span className="font-semibold text-ink">Settings → Variables</span> as{' '}
            <span className="font-semibold text-ink">VITE_APPS_SCRIPT_DRIVE_URL</span> so all users
            get access automatically.
          </li>
          <li className="list-none pt-1 text-[10px] text-ink-soft">
            Free Google Apps Script quota: 20,000 fetches/day, 90 min runtime/day, no credit card.
            Only files inside your chosen folder are shared read-only.
          </li>
        </ol>
      )}
    </div>
  );
}
