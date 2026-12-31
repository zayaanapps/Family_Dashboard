export type NavTab = 'home' | 'family' | 'tasks' | 'calendar' | 'more';

export type QuickModule =
  | 'prayer'
  | 'tasks'
  | 'calendar'
  | 'events'
  | 'shopping'
  | 'announcements';

export interface FamilyMember {
  id: string;
  name: string;
  role: string;
  initials: string;
  avatarBg: string;
  avatarText: string;
  note: string;
}

export interface TaskItem {
  id: string;
  title: string;
  assigneeId: string;
  dueLabel: string;
  completed: boolean;
}

export interface EventItem {
  id: string;
  title: string;
  dateIso?: string;
  dayLabel: string;
  timeLabel: string;
  location: string;
  category: 'Family' | 'School' | 'Appointment' | 'Gathering';
  dayOffset: number;
}

export interface PrayerTime {
  id: string;
  name: string;
  time: string;
  hour: number;
  minute: number;
}

export interface ShoppingItem {
  id: string;
  label: string;
  qty: string;
  checked: boolean;
  addedById: string;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  authorId: string;
  timeLabel: string;
}

export interface ActivityItem {
  id: string;
  memberId: string;
  action: string;
  target: string;
  timeLabel: string;
  module: QuickModule;
}

export interface FamilyState {
  familyName: string;
  activeMemberId: string;
  members: FamilyMember[];
  tasks: TaskItem[];
  events: EventItem[];
  shopping: ShoppingItem[];
  announcements: Announcement[];
  activity: ActivityItem[];
}
