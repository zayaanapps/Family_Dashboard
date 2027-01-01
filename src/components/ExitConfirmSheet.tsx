import {LogOut, Minimize2, X} from 'lucide-react';
import {useBackHandler} from '../utils/backNavigation';

interface ExitConfirmSheetProps {
  open: boolean;
  canMinimize: boolean;
  onStay: () => void;
  onMinimize: () => void;
  onExit: () => void;
}

export function ExitConfirmSheet({
  open,
  canMinimize,
  onStay,
  onMinimize,
  onExit,
}: ExitConfirmSheetProps) {
  useBackHandler(open, () => {
    onStay();
    return true;
  });

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/45 p-3 pb-safe backdrop-blur-[1px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="exit-confirm-title"
      onClick={onStay}
    >
      <div
        className="w-full max-w-sm overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
          <div className="min-w-0">
            <h2
              id="exit-confirm-title"
              className="font-display text-base font-bold tracking-tight text-ink"
            >
              Close Zayaan&apos;s Dashboard?
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-muted">
              {canMinimize
                ? 'Minimize to keep your place ready, or exit completely.'
                : 'Are you sure you want to leave the app?'}
            </p>
          </div>
          <button
            type="button"
            onClick={onStay}
            aria-label="Stay in app"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl text-ink-soft transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-2 border-t border-line-subtle bg-canvas/50 px-5 py-4">
          <button
            type="button"
            onClick={onStay}
            className="flex min-h-[44px] w-full items-center justify-center rounded-2xl bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover cursor-pointer"
          >
            Stay in App
          </button>

          <div className={canMinimize ? 'grid grid-cols-2 gap-2' : 'block'}>
            {canMinimize && (
              <button
                type="button"
                onClick={onMinimize}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-line bg-surface px-3 text-xs font-semibold text-ink transition-colors hover:bg-surface-muted cursor-pointer"
              >
                <Minimize2 className="h-3.5 w-3.5 text-accent" />
                <span>Minimize</span>
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-xl border border-[#e7c4bc] bg-[#fdf2f0] px-3 text-xs font-semibold text-[#9b3d2b] transition-colors hover:bg-[#fae4e0] cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Close App</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
