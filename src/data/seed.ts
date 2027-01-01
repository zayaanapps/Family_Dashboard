import type {FamilyState, PrayerTime} from '../types';

export const PRAYER_TIMES: PrayerTime[] = [
  {id: 'fajr', name: 'Fajr', time: '5:20 AM', hour: 5, minute: 20},
  {id: 'dhuhr', name: 'Dhuhr', time: '12:02 PM', hour: 12, minute: 2},
  {id: 'asr', name: 'Asr', time: '3:47 PM', hour: 15, minute: 47},
  {id: 'maghrib', name: 'Maghrib', time: '5:24 PM', hour: 17, minute: 24},
  {id: 'isha', name: 'Isha', time: '6:44 PM', hour: 18, minute: 44},
];

export function getNextPrayer(now: Date): {prayer: PrayerTime; remaining: string} {
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  for (const prayer of PRAYER_TIMES) {
    const pMinutes = prayer.hour * 60 + prayer.minute;
    if (pMinutes > currentMinutes) {
      const diff = pMinutes - currentMinutes;
      const h = Math.floor(diff / 60);
      const m = diff % 60;
      const remaining = h > 0 ? `in ${h}h ${m}m` : `in ${m}m`;
      return {prayer, remaining};
    }
  }
  const fajr = PRAYER_TIMES[0];
  const diff = 24 * 60 - currentMinutes + fajr.hour * 60 + fajr.minute;
  const h = Math.floor(diff / 60);
  const m = diff % 60;
  return {prayer: fajr, remaining: `in ${h}h ${m}m`};
}

export function createEmptyFamilyState(): FamilyState {
  return {
    familyName: "Zayaan's Dashboard",
    activeMemberId: 'kuafi',
    members: [
      {
        id: 'kuafi',
        name: 'Abdullahil Kuafi',
        role: 'Father',
        initials: 'AK',
        avatarBg: '#dcece9',
        avatarText: '#0f5c55',
        note: '',
      },
      {
        id: 'zamila',
        name: 'Zamila Khatun',
        role: 'Mother',
        initials: 'ZK',
        avatarBg: '#efe4ea',
        avatarText: '#6c3650',
        note: '',
      },
      {
        id: 'zayaan',
        name: 'Habibullah Zayaan',
        role: 'Baby (Boy)',
        initials: 'HZ',
        avatarBg: '#f1e8dc',
        avatarText: '#6f4e22',
        note: '',
      },
    ],
    tasks: [],
    events: [],
    shopping: [],
    announcements: [],
    activity: [],
    milestones: [],
  };
}
