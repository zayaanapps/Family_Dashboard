import {X} from 'lucide-react';
import {useEffect, type ReactNode} from 'react';
import {useBackHandler} from '../utils/backNavigation';

interface BottomSheetProps {
  open: boolean;
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  iconTone?: 'default' | 'danger' | 'warm';
  onClose: () => void;
  children: ReactNode;
}

export function BottomSheet({
  open,
  title,
  subtitle,
  icon,
  iconTone = 'default',
  onClose,
  children,
}: BottomSheetProps) {
  useBackHandler(open, () => {
    onClose();
    return true;
  });

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const iconBoxClasses =
    iconTone === 'danger'
      ? 'border-[#e69f98] bg-[#fde4e1] text-[#b42318]'
      : iconTone === 'warm'
        ? 'border-[#e4d2b4] bg-[#fdf4e6] text-[#8a5724]'
        : 'border-line bg-accent-soft text-accent';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[1px] sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-t-3xl border border-line bg-surface shadow-xl sm:rounded-2xl max-h-[84dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-line sm:hidden"
          aria-hidden="true"
        />
        <div className="flex items-center justify-between gap-2.5 border-b border-line-subtle px-3.5 py-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {icon && (
              <span
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${iconBoxClasses}`}
                aria-hidden="true"
              >
                {icon}
              </span>
            )}
            <div className="min-w-0">
              <h2 className="truncate text-sm font-bold text-ink">{title}</h2>
              {subtitle && (
                <p className="truncate text-[11px] text-ink-muted">{subtitle}</p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas/70 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-3.5 py-2.5 pb-safe">{children}</div>
      </div>
    </div>
  );
}
