import {BookOpen, MoonStar, RefreshCw} from 'lucide-react';
import {useState} from 'react';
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

function formatCompactTime(hour: number, minute: number): string {
  const h12 = hour % 12 || 12;
  const mm = String(minute).padStart(2, '0');
  return `${h12}:${mm}`;
}

export function AdhanNoticeBar({alarms, now, onOpenPrayer}: AdhanNoticeBarProps) {
  const [reminderIndex, setReminderIndex] = useState<number>(() => pickRandomReminderIndex());
  const [expanded, setExpanded] = useState(false);

  const nextPrayer = getNextPrayerFromAlarms(alarms, now);
  const reminder = ISLAMIC_REMINDERS[reminderIndex];

  const handleShuffle = () => {
    setReminderIndex((prev) => pickRandomReminderIndex(prev));
  };

  return (
    <section
      aria-label="Adhan times and daily Islamic reminder"
      className="shrink-0 border-b border-line bg-[#f4fbf7]/95 backdrop-blur-sm"
    >
      <div className="mx-auto max-w-5xl divide-y divide-line-subtle/80 px-2.5 sm:px-5">
        {/* Row 1: Compact Adhan times strip */}
        <button
          type="button"
          onClick={onOpenPrayer}
          className="flex w-full items-center gap-2 overflow-x-auto py-1.5 text-left [-ms-overflow-style:none] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
          <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-[10px] font-bold tracking-tight text-white tabular-nums">
            <MoonStar className="h-3 w-3 shrink-0" strokeWidth={2.2} />
            <span>
              {nextPrayer.prayer.name} {formatTime12h(nextPrayer.prayer.hour, nextPrayer.prayer.minute)}
            </span>
          </span>
          <span className="shrink-0 text-[10px] font-semibold text-accent tabular-nums">
            {nextPrayer.remaining}
          </span>
          <span className="h-3 w-px shrink-0 bg-line" aria-hidden="true" />
          <div className="flex shrink-0 items-center gap-1.5">
            {alarms.map((prayer) => {
              const isNext = prayer.id === nextPrayer.prayer.id;
              return (
                <span
                  key={prayer.id}
                  className={`inline-flex items-baseline gap-1 rounded-md px-1.5 py-0.5 text-[10px] leading-none tabular-nums whitespace-nowrap ${
                    isNext
                      ? 'bg-accent-soft font-bold text-[#046c4e] ring-1 ring-accent/25'
                      : 'font-medium text-ink-muted'
                  }`}
                >
                  <span>{prayer.name}</span>
                  <span className={isNext ? 'text-[#046c4e]' : 'text-ink-soft'}>
                    {formatCompactTime(prayer.hour, prayer.minute)}
                  </span>
                </span>
              );
            })}
          </div>
        </button>

        {/* Row 2: Random Ayah / Hadith notice (1 of 500) */}
        <div className="flex items-start gap-2 py-1.5">
          <span
            className={`mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md ${
              reminder.type === 'Ayah'
                ? 'bg-accent-soft text-accent'
                : 'bg-[#fdf4e6] text-[#8a5724]'
            }`}
            aria-hidden="true"
          >
            <BookOpen className="h-2.5 w-2.5" strokeWidth={2.3} />
          </span>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            className="min-w-0 flex-1 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent rounded"
            aria-expanded={expanded}
            title={expanded ? 'Tap to collapse' : 'Tap to read full reminder'}
          >
            <p
              className={`text-[11px] leading-[1.35] text-ink ${
                expanded ? '' : 'line-clamp-1'
              }`}
            >
              <span
                className={`mr-1.5 font-bold ${
                  reminder.type === 'Ayah' ? 'text-[#046c4e]' : 'text-[#8a5724]'
                }`}
              >
                {reminder.type}:
              </span>
              <span>“{reminder.text}”</span>
            </p>
            <p className="mt-0.5 text-[9.5px] font-medium leading-none text-ink-soft">
              {reminder.ref}
              {!expanded ? ' · Tap to read more' : ''}
            </p>
          </button>

          <button
            type="button"
            onClick={handleShuffle}
            aria-label="Show another random Ayah or Hadith"
            title="Next random reminder"
            className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-accent transition-colors hover:bg-accent-soft active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <RefreshCw className="h-3 w-3" strokeWidth={2.2} />
          </button>
        </div>
      </div>
    </section>
  );
}
