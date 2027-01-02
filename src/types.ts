export type NavTab =
  | 'home'
  | 'family'
  | 'tasks'
  | 'notes'
  | 'calendar'
  | 'videos'
  | 'photos_vault'
  | 'google'
  | 'authenticator'
  | 'more';

export type QuickModule =
  | 'prayer'
  | 'permissions'
  | 'accounts'
  | 'sync'
  | 'approvals'
  | 'tasks'
  | 'calendar'
  | 'events'
  | 'shopping'
  | 'announcements'
  | 'milestones';

export type MilestoneCategory =
  | 'vaccine'
  | 'growth'
  | 'milestone'
  | 'medical'
  | 'first';

export interface MilestoneItem {
  id: string;
  category: MilestoneCategory;
  title: string;
  dateIso: string;
  value: string;
  notes: string;
  reminderEnabled: boolean;
  completed: boolean;
}

export interface AllowedUser {
  email: string;
  name: string;
  role: string;
  addedAt: string;
}

export interface FamilyMember {
  id: string;
  name: string;
  role: string;
  initials: string;
  avatarBg: string;
  avatarText: string;
  note: string;
}

export interface TaskSubtask {
  id: string;
  title: string;
  completed: boolean;
}

export interface TaskItem {
  id: string;
  title: string;
  assigneeId: string;
  dueLabel: string;
  completed: boolean;
  notes?: string;
  dueDateIso?: string;
  dueTime?: string;
  starred?: boolean;
  listName?: string;
  subtasks?: TaskSubtask[];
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

export type KeepNoteColor =
  | 'default'
  | 'coral'
  | 'peach'
  | 'sand'
  | 'mint'
  | 'sage'
  | 'fog'
  | 'storm'
  | 'dusk'
  | 'blossom';

export interface KeepChecklistItem {
  id: string;
  text: string;
  checked: boolean;
}

export interface Announcement {
  id: string;
  title: string;
  body: string;
  authorId: string;
  timeLabel: string;
  pinned?: boolean;
  archived?: boolean;
  color?: KeepNoteColor;
  labels?: string[];
  checklist?: KeepChecklistItem[];
}

export interface ActivityItem {
  id: string;
  memberId: string;
  action: string;
  target: string;
  timeLabel: string;
  module: QuickModule;
}

export interface NamedStorageItem {
  name: string;
  gb: number;
  count?: number;
}

export interface AccountCustomField {
  key: string;
  value: string;
}

export interface InactivationMailWarning {
  id: string;
  accountEmail: string;
  subject: string;
  from: string;
  dateIso: string;
  snippet: string;
  sourceInbox: string;
}

export interface AccountActivityEntry {
  id: string;
  source: 'drive' | 'gmail_sent' | 'gmail_received' | 'security_mail';
  title: string;
  detail?: string;
  timestampIso: string;
}

export interface ManagedGoogleAccount {
  id: string;
  email: string;
  displayName?: string;
  photoUrl?: string;
  label: string;
  purpose?: string;
  backupMethod?: string;
  customFields?: AccountCustomField[];
  tags: string[];
  lastActiveDateIso: string; // YYYY-MM-DD
  inactivationEmailTracked?: boolean;
  inactivationAlertDetected?: boolean;
  inactivationAlertSubject?: string;
  inactivationAlertDateIso?: string;
  inactivationAlertSnippet?: string;
  inactivationAlertCheckedIso?: string | null;
  inactivationAlertDismissedAt?: string | null;
  recentActivity?: AccountActivityEntry[];
  recentActivityCheckedIso?: string | null;
  storageUsedGb: number | null;
  storageLimitGb: number;
  storageDriveGb?: number | null;
  storageTrashGb?: number | null;
  storagePhotosMailGb?: number | null;
  storageGmailGb?: number | null;
  storagePhotosGb?: number | null;
  storageSheetsGb?: number | null;
  storageDocsGb?: number | null;
  storageSlidesGb?: number | null;
  storageMediaGb?: number | null;
  storageOtherGb?: number | null;
  storageOtherItems?: NamedStorageItem[];
  storageCheckedAt: string | null;
  storageCheckedIso?: string | null;
  liveFeedUrl?: string;
  notes: string;
  updatedAt?: string;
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
  milestones: MilestoneItem[];
}
