import {BookOpen, ChevronRight, MoonStar, RefreshCw} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {ISLAMIC_REMINDERS, pickRandomReminderIndex} from '../data/islamicReminders';
import {
  formatTime12h,
  getNextPrayerFromAlarms,
  type AdhanAlarmItem,
} from '../services/adhanAlarmService';

interface AdhanNoticeBarProps {
  alarms: AdhanAlarmItem[];
  now: Date;
  onOpenPrayer: () => void;
}

export function AdhanNoticeBar({alarms, now, onOpenPrayer}: AdhanNoticeBarProps) {
  const [reminderIndex, setReminderIndex] = useState<number>(() => pickRandomReminderIndex());
  const [expanded, setExpanded] = useState(false);
  const [isOverflowing, setIsOverflowing] = useState(false);
  const textRef = useRef<HTMLParagraphElement | null>(null);

  const nextPrayer = getNextPrayerFromAlarms(alarms, now);
  const reminder = ISLAMIC_REMINDERS[reminderIndex];
  const typeLabel = reminder.type === 'Ayah' ? 'আয়াত' : 'হাদিস';

  useEffect(() => {
    const el = textRef.current;
    if (!el || expanded) return;
    const measure = () => {
      setIsOverflowing(el.scrollHeight > el.clientHeight + 1);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [reminderIndex, expanded]);

  const handleShuffle = () => {
    setExpanded(false);
    setReminderIndex((prev) => pickRandomReminderIndex(prev));
  };

  return (
    <section
      aria-label="পরবর্তী নামাজের সময় ও কুরআন-হাদিস বাণী"
      className="shrink-0 px-2 pt-1.5 sm:px-4 lg:mx-auto lg:w-full lg:max-w-5xl lg:px-5"
    >
      <div className="mx-auto max-w-5xl divide-y divide-line-subtle overflow-hidden rounded-xl border border-line/85 bg-surface/95 shadow-[0_2px_8px_-5px_rgba(0,122,85,0.14)]">
        {/* Compact upcoming prayer row */}
        <button
          type="button"
          onClick={onOpenPrayer}
          className="flex w-full items-center justify-between gap-2 bg-[#f5fbf8] px-2.5 py-1 text-left transition-colors hover:bg-accent-soft/55 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
          <div className="flex min-w-0 items-center gap-1.5">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-[9.5px] font-bold tracking-tight text-white">
              <MoonStar className="h-2.5 w-2.5 shrink-0" strokeWidth={2.2} />
              <span>পরবর্তী নামাজ</span>
            </span>
            <span className="truncate text-[11px] font-bold text-[#046c4e] tabular-nums">
              {nextPrayer.prayer.name} · {formatTime12h(nextPrayer.prayer.hour, nextPrayer.prayer.minute)}
            </span>
          </div>

          <span className="inline-flex shrink-0 items-center gap-0.5 text-[10px] font-semibold text-accent tabular-nums">
            <span>{nextPrayer.remaining}</span>
            <ChevronRight className="h-3 w-3 text-ink-soft" strokeWidth={2.2} />
          </span>
        </button>

        {/* Compact Bangla Ayah / Hadith row (up to 2 lines, tap to expand full) */}
        <div className="flex items-start gap-2 px-2.5 py-1.5">
          <span
            className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md border ${
              reminder.type === 'Ayah'
                ? 'border-line bg-accent-soft text-accent'
                : 'border-[#e8d7b9] bg-[#fdf4e6] text-[#8a5724]'
            }`}
            aria-hidden="true"
          >
            <BookOpen className="h-2.5 w-2.5" strokeWidth={2.2} />
          </span>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="min-w-0 flex-1 rounded text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            aria-expanded={expanded}
            title={expanded ? 'সংক্ষিপ্ত করতে ট্যাপ করুন' : 'সম্পূর্ণ পড়তে ট্যাপ করুন'}
          >
            <p
              ref={textRef}
              className={`text-[11px] leading-[1.42] text-ink ${
                expanded ? '' : 'line-clamp-2'
              }`}
            >
              <span
                className={`mr-1 font-bold ${
                  reminder.type === 'Ayah' ? 'text-[#046c4e]' : 'text-[#8a5724]'
                }`}
              >
                {typeLabel}:
              </span>
              <span>“{reminder.text}”</span>
            </p>
            <p className="mt-0.5 flex items-center gap-1.5 text-[9.5px] font-medium leading-none text-ink-soft">
              <span>{reminder.ref}</span>
              {!expanded && isOverflowing && (
                <span className="font-semibold text-accent">· সম্পূর্ণ পড়ুন</span>
              )}
              {expanded && (
                <span className="font-semibold text-accent">· সংক্ষিপ্ত করুন</span>
              )}
            </p>
          </button>

          <button
            type="button"
            onClick={handleShuffle}
            aria-label="অন্য একটি আয়াত বা হাদিস দেখুন"
            title="নতুন আয়াত বা হাদিস"
            className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-line/90 bg-canvas/70 text-accent transition-colors hover:bg-accent-soft active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <RefreshCw className="h-3 w-3" strokeWidth={2.2} />
          </button>
        </div>
      </div>
    </section>
  );
}
