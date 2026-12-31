import type {FamilyState, PrayerTime} from '../types';

export const PRAYER_TIMES: PrayerTime[] = [
  {id: 'fajr', name: 'Fajr', time: '5:34 AM', hour: 5, minute: 34},
  {id: 'dhuhr', name: 'Dhuhr', time: '12:18 PM', hour: 12, minute: 18},
  {id: 'asr', name: 'Asr', time: '3:02 PM', hour: 15, minute: 2},
  {id: 'maghrib', name: 'Maghrib', time: '5:19 PM', hour: 17, minute: 19},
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

export function createInitialFamilyState(): FamilyState {
  return {
    familyName: 'Family Dashboard',
    activeMemberId: 'kuafi',
    members: [
      {
        id: 'kuafi',
        name: 'Abdullahil Kuafi',
        role: 'Father',
        initials: 'AK',
        avatarBg: '#dcece9',
        avatarText: '#0f5c55',
        note: 'Home around 6:15 PM',
      },
      {
        id: 'zamila',
        name: 'Zamila Khatun',
        role: 'Mother',
        initials: 'ZK',
        avatarBg: '#efe4ea',
        avatarText: '#6c3650',
        note: 'Managing today’s home & care',
      },
      {
        id: 'zayaan',
        name: 'Habibullah Zayaan',
        role: 'Baby (Boy)',
        initials: 'HZ',
        avatarBg: '#f1e8dc',
        avatarText: '#6f4e22',
        note: 'Happy & growing every day',
      },
    ],
    tasks: [
      {
        id: 't1',
        title: 'Pick up baby wipes & milk',
        assigneeId: 'kuafi',
        dueLabel: 'Today · 5:30 PM',
        completed: false,
      },
      {
        id: 't2',
        title: 'Prepare Zayaan’s evening meal',
        assigneeId: 'zamila',
        dueLabel: 'Today · 6:00 PM',
        completed: false,
      },
      {
        id: 't3',
        title: 'Book pediatric checkup',
        assigneeId: 'kuafi',
        dueLabel: 'Tomorrow',
        completed: false,
      },
      {
        id: 't4',
        title: 'Sort baby clothes drawer',
        assigneeId: 'zamila',
        dueLabel: 'Today',
        completed: true,
      },
    ],
    events: [
      {
        id: 'e1',
        title: 'Family Dinner Together',
        dayLabel: 'Today',
        timeLabel: '7:15 PM',
        location: 'Home',
        category: 'Family',
        dayOffset: 0,
      },
      {
        id: 'e2',
        title: 'Morning Walk with Zayaan',
        dayLabel: 'Tomorrow',
        timeLabel: '8:00 AM',
        location: 'Nearby Park',
        category: 'Family',
        dayOffset: 1,
      },
      {
        id: 'e3',
        title: 'Pediatric Checkup — Zayaan',
        dayLabel: 'In 2 days',
        timeLabel: '10:30 AM',
        location: 'Family Clinic',
        category: 'Appointment',
        dayOffset: 2,
      },
      {
        id: 'e4',
        title: 'Weekend Family Gathering',
        dayLabel: 'In 4 days',
        timeLabel: '6:00 PM',
        location: 'Home',
        category: 'Gathering',
        dayOffset: 4,
      },
    ],
    shopping: [
      {id: 's1', label: 'Baby wipes', qty: '2 packs', checked: false, addedById: 'zamila'},
      {id: 's2', label: 'Whole milk', qty: '2 L', checked: false, addedById: 'kuafi'},
      {id: 's3', label: 'Bananas & apples', qty: '1 bag', checked: false, addedById: 'zamila'},
      {id: 's4', label: 'Diapers', qty: '1 pack', checked: false, addedById: 'kuafi'},
      {id: 's5', label: 'Whole wheat bread', qty: '1 loaf', checked: true, addedById: 'kuafi'},
    ],
    announcements: [
      {
        id: 'an1',
        title: 'Zayaan’s checkup scheduled this week',
        body: 'Remember to bring his immunization card and favorite toy for the clinic visit.',
        authorId: 'zamila',
        timeLabel: '2h ago',
      },
      {
        id: 'an2',
        title: 'Evening walk after Asr prayer',
        body: 'Planning a short stroll in the park once it cools down this afternoon.',
        authorId: 'kuafi',
        timeLabel: 'Yesterday',
      },
    ],
    activity: [
      {
        id: 'ac1',
        memberId: 'zamila',
        action: 'completed',
        target: 'Sort baby clothes drawer',
        timeLabel: '25m ago',
        module: 'tasks',
      },
      {
        id: 'ac2',
        memberId: 'zamila',
        action: 'posted',
        target: 'Zayaan’s checkup scheduled this week',
        timeLabel: '2h ago',
        module: 'announcements',
      },
      {
        id: 'ac3',
        memberId: 'kuafi',
        action: 'added to shopping',
        target: 'Diapers',
        timeLabel: '3h ago',
        module: 'shopping',
      },
      {
        id: 'ac4',
        memberId: 'kuafi',
        action: 'checked off',
        target: 'Whole wheat bread',
        timeLabel: '5h ago',
        module: 'shopping',
      },
    ],
  };
}
