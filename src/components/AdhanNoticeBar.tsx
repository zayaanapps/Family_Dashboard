import {BookOpen, ChevronRight, MoonStar, RefreshCw, Sparkles} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {
  ISLAMIC_AYATS,
  ISLAMIC_HADITHS,
  pickRandomAyahIndex,
  pickRandomHadithIndex,
} from '../data/islamicReminders';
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
  const [ayahIndex, setAyahIndex] = useState<number>(() => pickRandomAyahIndex());
  const [hadithIndex, setHadithIndex] = useState<number>(() => pickRandomHadithIndex());
  const [expandedAyah, setExpandedAyah] = useState(false);
  const [expandedHadith, setExpandedHadith] = useState(false);
  const [ayahOverflow, setAyahOverflow] = useState(false);
  const [hadithOverflow, setHadithOverflow] = useState(false);

  const ayahRef = useRef<HTMLParagraphElement | null>(null);
  const hadithRef = useRef<HTMLParagraphElement | null>(null);

  const nextPrayer = getNextPrayerFromAlarms(alarms, now);
  const ayah = ISLAMIC_AYATS[ayahIndex];
  const hadith = ISLAMIC_HADITHS[hadithIndex];

  useEffect(() => {
    const measure = () => {
      if (ayahRef.current && !expandedAyah) {
        setAyahOverflow(ayahRef.current.scrollHeight > ayahRef.current.clientHeight + 1);
      }
      if (hadithRef.current && !expandedHadith) {
        setHadithOverflow(hadithRef.current.scrollHeight > hadithRef.current.clientHeight + 1);
      }
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [ayahIndex, hadithIndex, expandedAyah, expandedHadith]);

  const handleShuffle = () => {
    setExpandedAyah(false);
    setExpandedHadith(false);
    setAyahIndex((prev) => pickRandomAyahIndex(prev));
    setHadithIndex((prev) => pickRandomHadithIndex(prev));
  };

  return (
    <section
      aria-label="Adhan and Namaz reminder with daily Quran and Hadith"
      className="shrink-0 px-2 pt-1.5 sm:px-4 lg:mx-auto lg:w-full lg:max-w-5xl lg:px-5"
    >
      <div className="mx-auto max-w-5xl divide-y divide-line-subtle overflow-hidden rounded-xl border border-line/85 bg-surface/95 shadow-[0_2px_8px_-5px_rgba(0,122,85,0.14)]">
        {/* Compact upcoming Adhan + Namaz reminder */}
        <button
          type="button"
          onClick={onOpenPrayer}
          className="flex w-full items-center justify-between gap-2 bg-[#f5fbf8] px-2.5 py-1.5 text-left transition-colors hover:bg-accent-soft/55 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-accent px-1.5 py-0.5 text-[9.5px] font-bold tracking-tight text-white">
              <MoonStar className="h-2.5 w-2.5 shrink-0" strokeWidth={2.2} />
              <span>{nextPrayer.prayer.name}</span>
            </span>
            <span className="text-[11px] font-bold text-[#046c4e] tabular-nums">
              Adhan {formatTime12h(nextPrayer.prayer.hour, nextPrayer.prayer.minute)}
            </span>
            <span className="text-[10px] font-semibold text-accent tabular-nums">
              ({nextPrayer.remaining})
            </span>
            <span className="text-ink-soft" aria-hidden="true">·</span>
            <span className="text-[10.5px] font-semibold text-[#8a5724] tabular-nums">
              Namaz {formatTime12h(nextPrayer.prayer.namazHour, nextPrayer.prayer.namazMinute)}
            </span>
          </div>

          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-soft" strokeWidth={2.2} />
        </button>

        {/* Quran Ayah + Hadith body with single shuffle control */}
        <div className="flex items-start gap-2 px-2.5 py-1.5">
          <div className="min-w-0 flex-1 space-y-1.5">
            {/* Quran Ayah */}
            <button
              type="button"
              onClick={() => setExpandedAyah((prev) => !prev)}
              className="flex w-full items-start gap-1.5 rounded text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              aria-expanded={expandedAyah}
            >
              <span
                className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md border border-line bg-accent-soft text-accent"
                aria-hidden="true"
              >
                <BookOpen className="h-2.5 w-2.5" strokeWidth={2.2} />
              </span>
              <div className="min-w-0 flex-1">
                <p
                  ref={ayahRef}
                  className={`text-[11px] leading-[1.42] text-ink ${
                    expandedAyah ? '' : 'line-clamp-2'
                  }`}
                >
                  <span className="mr-1 font-bold text-[#046c4e]">কুরআন:</span>
                  <span>“{ayah.text}”</span>
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 text-[9.5px] font-medium leading-none text-ink-soft">
                  <span>{ayah.ref}</span>
                  {!expandedAyah && ayahOverflow && (
                    <span className="font-semibold text-accent">· সম্পূর্ণ পড়ুন</span>
                  )}
                  {expandedAyah && (
                    <span className="font-semibold text-accent">· সংক্ষিপ্ত করুন</span>
                  )}
                </p>
              </div>
            </button>

            {/* Hadith */}
            <button
              type="button"
              onClick={() => setExpandedHadith((prev) => !prev)}
              className="flex w-full items-start gap-1.5 rounded border-t border-line-subtle/70 pt-1.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              aria-expanded={expandedHadith}
            >
              <span
                className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-md border border-[#e8d7b9] bg-[#fdf4e6] text-[#8a5724]"
                aria-hidden="true"
              >
                <Sparkles className="h-2.5 w-2.5" strokeWidth={2.2} />
              </span>
              <div className="min-w-0 flex-1">
                <p
                  ref={hadithRef}
                  className={`text-[11px] leading-[1.42] text-ink ${
                    expandedHadith ? '' : 'line-clamp-2'
                  }`}
                >
                  <span className="mr-1 font-bold text-[#8a5724]">হাদিস:</span>
                  <span>“{hadith.text}”</span>
                </p>
                <p className="mt-0.5 flex items-center gap-1.5 text-[9.5px] font-medium leading-none text-ink-soft">
                  <span>{hadith.ref}</span>
                  {!expandedHadith && hadithOverflow && (
                    <span className="font-semibold text-accent">· সম্পূর্ণ পড়ুন</span>
                  )}
                  {expandedHadith && (
                    <span className="font-semibold text-accent">· সংক্ষিপ্ত করুন</span>
                  )}
                </p>
              </div>
            </button>
          </div>

          <button
            type="button"
            onClick={handleShuffle}
            aria-label="নতুন কুরআনের আয়াত ও হাদিস দেখুন"
            title="নতুন আয়াত ও হাদিস"
            className="mt-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-line/90 bg-canvas/70 text-accent transition-colors hover:bg-accent-soft active:scale-95 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <RefreshCw className="h-3.5 w-3.5" strokeWidth={2.2} />
          </button>
        </div>
      </div>
    </section>
  );
}
