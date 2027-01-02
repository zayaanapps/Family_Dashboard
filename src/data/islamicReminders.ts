import {ISLAMIC_AYATS, type IslamicReminder} from './islamicAyats';
import {ISLAMIC_HADITHS} from './islamicHadiths';

export type {IslamicReminder};

export const ISLAMIC_REMINDERS: IslamicReminder[] = [
  ...ISLAMIC_AYATS,
  ...ISLAMIC_HADITHS,
];

export function pickRandomReminderIndex(excludeIndex?: number): number {
  const total = ISLAMIC_REMINDERS.length;
  if (total <= 1) return 0;
  let next = Math.floor(Math.random() * total);
  if (typeof excludeIndex === 'number' && next === excludeIndex) {
    next = (next + 1 + Math.floor(Math.random() * (total - 1))) % total;
  }
  return next;
}
