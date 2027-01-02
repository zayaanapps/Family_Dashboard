import {ISLAMIC_AYATS, type IslamicReminder} from './islamicAyats';
import {ISLAMIC_HADITHS} from './islamicHadiths';

export {ISLAMIC_AYATS, ISLAMIC_HADITHS};
export type {IslamicReminder};

export const ISLAMIC_REMINDERS: IslamicReminder[] = [
  ...ISLAMIC_AYATS,
  ...ISLAMIC_HADITHS,
];

function pickRandomIndex(length: number, excludeIndex?: number): number {
  if (length <= 1) return 0;
  let next = Math.floor(Math.random() * length);
  if (typeof excludeIndex === 'number' && next === excludeIndex) {
    next = (next + 1 + Math.floor(Math.random() * (length - 1))) % length;
  }
  return next;
}

export function pickRandomReminderIndex(excludeIndex?: number): number {
  return pickRandomIndex(ISLAMIC_REMINDERS.length, excludeIndex);
}

export function pickRandomAyahIndex(excludeIndex?: number): number {
  return pickRandomIndex(ISLAMIC_AYATS.length, excludeIndex);
}

export function pickRandomHadithIndex(excludeIndex?: number): number {
  return pickRandomIndex(ISLAMIC_HADITHS.length, excludeIndex);
}
