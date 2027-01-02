import {ChevronRight, Images} from 'lucide-react';
import {useEffect} from 'react';
import type {FamilyState} from '../types';
import welcomePortrait from '../assets/images/zayaan_home_portrait_1798844450311.jpg';
import {warmHomePhotoCache} from '../utils/imageCache';
import {isNativeAndroidApk} from '../utils/platform';

const WELCOME_PHOTO = welcomePortrait;

interface HomeDashboardProps {
  state: FamilyState;
  onOpenZayaanGallery: () => void;
}

export function HomeDashboard({
  state,
  onOpenZayaanGallery,
}: HomeDashboardProps) {
  useEffect(() => {
    if (!isNativeAndroidApk()) {
      void warmHomePhotoCache(WELCOME_PHOTO);
    }
  }, []);

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col lg:mx-auto lg:max-w-[430px] lg:flex-none">
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden rounded-[18px] border border-line border-t-[4px] border-t-accent bg-surface p-2.5 shadow-[0_8px_24px_-12px_rgba(0,122,85,0.22)] sm:gap-3 sm:p-3 lg:rounded-[20px]">
        <div className="relative min-h-[200px] w-full flex-1 overflow-hidden rounded-2xl border border-line bg-[#f6f1e4] shadow-[0_3px_12px_-6px_rgba(0,122,85,0.18)] lg:aspect-[3/4] lg:flex-none">
          <img
            src={WELCOME_PHOTO}
            alt={`${state.familyName} — Habibullah Zayaan`}
            loading="eager"
            decoding="sync"
            fetchPriority="high"
            className="block h-full w-full object-cover object-center"
            referrerPolicy="no-referrer"
          />
          <div className="pointer-events-none absolute bottom-2.5 right-3 z-20 text-right select-none">
            <h1 className="font-display text-[12px] font-semibold leading-tight tracking-wide text-white/75 [text-shadow:0_1px_3px_rgba(0,0,0,0.35)] sm:text-[13px]">
              Habibullah Zayaan
            </h1>
            <p className="text-[9.5px] font-medium leading-tight tracking-wider text-white/65 [text-shadow:0_1px_3px_rgba(0,0,0,0.35)] sm:text-[10px]">
              12 November 2025
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={onOpenZayaanGallery}
          className="group flex min-h-[56px] w-full shrink-0 items-center gap-3 rounded-2xl border border-line bg-surface px-3.5 py-2.5 text-left text-ink shadow-[0_2px_10px_-5px_rgba(0,122,85,0.14)] transition-colors duration-150 hover:bg-[#f4fbf7] active:bg-accent-soft/60 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
          <span
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#e4d2b4] bg-[#fdf4e6] text-[#8a5724] transition-transform duration-150 group-hover:scale-105"
            aria-hidden="true"
          >
            <Images className="h-[18px] w-[18px]" strokeWidth={2.2} />
          </span>
          <div className="min-w-0 flex-1">
            <div className="truncate font-display text-[14px] font-bold leading-tight tracking-tight text-ink">
              Zayaan Gallery
            </div>
            <div className="mt-0.5 truncate text-[11.5px] leading-tight text-ink-muted">
              Photo timeline across folders
            </div>
          </div>
          <ChevronRight
            className="h-4 w-4 shrink-0 text-ink-soft transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-accent"
            strokeWidth={2.2}
            aria-hidden="true"
          />
        </button>
      </div>
    </div>
  );
}
