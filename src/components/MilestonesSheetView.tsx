import {
  Baby,
  Bell,
  BellOff,
  CheckCircle2,
  Circle,
  HeartPulse,
  Plus,
  Ruler,
  Sparkles,
  Syringe,
  Trash2,
} from 'lucide-react';
import {useMemo, useState, type FormEvent} from 'react';
import type {MilestoneCategory, MilestoneItem} from '../types';
import {calculateCalendarAge} from '../utils/photoTimeline';

const ZAYAAN_BIRTH_DATE = new Date(2025, 10, 12); // 12 November 2025

const CATEGORY_META: Record<
  MilestoneCategory,
  {label: string; icon: typeof Syringe; badge: string}
> = {
  vaccine: {
    label: 'Vaccine',
    icon: Syringe,
    badge: 'border-[#c5d4e6] bg-[#edf3fa] text-[#2f5282]',
  },
  growth: {
    label: 'Growth',
    icon: Ruler,
    badge: 'border-accent/25 bg-accent-soft text-accent',
  },
  medical: {
    label: 'Doctor',
    icon: HeartPulse,
    badge: 'border-[#f2c8d1] bg-[#fcecef] text-[#be2c4a]',
  },
  first: {
    label: 'First',
    icon: Sparkles,
    badge: 'border-[#e8d1a8] bg-[#fdf4e3] text-[#8a5724]',
  },
  milestone: {
    label: 'Milestone',
    icon: Baby,
    badge: 'border-[#d6c8e8] bg-[#f4effa] text-[#5e3b8a]',
  },
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatAgeAtDate(dateIso: string): string | null {
  const match = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  const target = new Date(
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10) - 1,
    Number.parseInt(match[3], 10),
  );
  const {years, months, days, totalDays} = calculateCalendarAge(ZAYAAN_BIRTH_DATE, target);
  if (totalDays < 0) return null;
  if (totalDays === 0) return 'Birth day';
  const parts: string[] = [];
  if (years > 0) parts.push(`${years}Y`);
  if (months > 0) parts.push(`${months}M`);
  if (days > 0 || parts.length === 0) parts.push(`${days}D`);
  return `${parts.join(' ')} old`;
}

function formatDisplayDate(dateIso: string): string {
  const match = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return dateIso;
  const d = new Date(
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10) - 1,
    Number.parseInt(match[3], 10),
  );
  return d.toLocaleDateString(undefined, {day: 'numeric', month: 'short', year: 'numeric'});
}

interface MilestonesSheetViewProps {
  milestones: MilestoneItem[];
  onAdd: (input: {
    category: MilestoneCategory;
    title: string;
    dateIso: string;
    value: string;
    notes: string;
    reminderEnabled: boolean;
  }) => void;
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}

export function MilestonesSheetView({
  milestones,
  onAdd,
  onToggle,
  onDelete,
}: MilestonesSheetViewProps) {
  const [filter, setFilter] = useState<'all' | MilestoneCategory>('all');
  const [category, setCategory] = useState<MilestoneCategory>('vaccine');
  const [title, setTitle] = useState('');
  const [dateIso, setDateIso] = useState(todayIso);
  const [value, setValue] = useState('');
  const [notes, setNotes] = useState('');
  const [reminderEnabled, setReminderEnabled] = useState(true);

  const visibleItems = useMemo(() => {
    const base =
      filter === 'all' ? milestones : milestones.filter((m) => m.category === filter);
    return [...base].sort((a, b) => (b.dateIso || '').localeCompare(a.dateIso || ''));
  }, [milestones, filter]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAdd({
      category,
      title,
      dateIso: dateIso || todayIso(),
      value,
      notes,
      reminderEnabled,
    });
    setTitle('');
    setValue('');
    setNotes('');
  };

  return (
    <div className="space-y-3">
      <form
        onSubmit={handleSubmit}
        className="rounded-2xl border border-line bg-surface p-3.5 space-y-2.5 shadow-2xs"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-ink">Add Health or Milestone Record</h3>
          <button
            type="button"
            onClick={() => setReminderEnabled((prev) => !prev)}
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
              reminderEnabled
                ? 'border-accent/30 bg-accent-soft text-accent'
                : 'border-line bg-canvas text-ink-soft'
            }`}
          >
            {reminderEnabled ? (
              <Bell className="h-3 w-3" />
            ) : (
              <BellOff className="h-3 w-3" />
            )}
            <span>{reminderEnabled ? 'Reminder on' : 'Reminder off'}</span>
          </button>
        </div>

        <div className="grid grid-cols-5 gap-1">
          {(Object.keys(CATEGORY_META) as MilestoneCategory[]).map((cat) => {
            const {label, icon: Icon} = CATEGORY_META[cat];
            const active = category === cat;
            return (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`flex flex-col items-center justify-center gap-0.5 rounded-xl border py-1.5 text-[10px] font-semibold transition-colors cursor-pointer ${
                  active
                    ? 'border-accent/40 bg-accent-soft text-accent'
                    : 'border-line bg-canvas text-ink-muted hover:bg-surface-muted'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            category === 'vaccine'
              ? 'e.g., Polio / MMR dose'
              : category === 'growth'
                ? 'e.g., Monthly checkup'
                : category === 'medical'
                  ? 'e.g., Pediatrician visit'
                  : category === 'first'
                    ? 'e.g., First word or first step'
                    : 'e.g., Sat without support'
          }
          className="h-10 w-full rounded-xl border border-line bg-canvas px-3 text-sm text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
        />

        <div className="grid grid-cols-2 gap-2">
          <input
            type="date"
            value={dateIso}
            onChange={(e) => setDateIso(e.target.value)}
            className="h-10 w-full rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={
              category === 'growth' ? 'Weight / Height (e.g. 9.2 kg)' : 'Value (optional)'
            }
            className="h-10 w-full rounded-xl border border-line bg-canvas px-2.5 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
        </div>

        <div className="flex gap-2">
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Notes (doctor, clinic, details)"
            className="h-10 min-w-0 flex-1 rounded-xl border border-line bg-canvas px-3 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none focus:ring-2 focus:ring-accent/20"
          />
          <button
            type="submit"
            className="inline-flex h-10 shrink-0 items-center gap-1 rounded-xl bg-accent px-3.5 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            <span>Save</span>
          </button>
        </div>
      </form>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => setFilter('all')}
          className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
            filter === 'all'
              ? 'border-accent/35 bg-accent-soft text-accent'
              : 'border-line bg-surface text-ink-muted hover:bg-surface-muted'
          }`}
        >
          All ({milestones.length})
        </button>
        {(Object.keys(CATEGORY_META) as MilestoneCategory[]).map((cat) => {
          const count = milestones.filter((m) => m.category === cat).length;
          return (
            <button
              key={cat}
              type="button"
              onClick={() => setFilter(cat)}
              className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${
                filter === cat
                  ? 'border-accent/35 bg-accent-soft text-accent'
                  : 'border-line bg-surface text-ink-muted hover:bg-surface-muted'
              }`}
            >
              {CATEGORY_META[cat].label} ({count})
            </button>
          );
        })}
      </div>

      {visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-line bg-surface p-6 text-center text-xs text-ink-muted">
          No records yet. Add vaccines, growth logs, doctor visits, or Zayaan’s firsts — all synced
          to your <span className="font-semibold text-ink">Family_Dashboard</span> Google Sheet.
        </div>
      ) : (
        <ul className="divide-y divide-line-subtle overflow-hidden rounded-2xl border border-line bg-surface shadow-2xs">
          {visibleItems.map((item) => {
            const meta = CATEGORY_META[item.category] ?? CATEGORY_META.milestone;
            const Icon = meta.icon;
            const age = item.dateIso ? formatAgeAtDate(item.dateIso) : null;
            return (
              <li key={item.id} className="flex items-start gap-2.5 px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => onToggle(item.id)}
                  aria-label={item.completed ? 'Mark pending' : 'Mark completed'}
                  className="mt-0.5 shrink-0 text-accent cursor-pointer"
                >
                  {item.completed ? (
                    <CheckCircle2 className="h-5 w-5" />
                  ) : (
                    <Circle className="h-5 w-5 text-ink-soft" />
                  )}
                </button>
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span
                      className={`text-sm font-semibold ${
                        item.completed ? 'line-through text-ink-soft' : 'text-ink'
                      }`}
                    >
                      {item.title}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-px text-[10px] font-semibold ${meta.badge}`}
                    >
                      <Icon className="h-2.5 w-2.5" />
                      {meta.label}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-muted tabular-nums">
                    {formatDisplayDate(item.dateIso)}
                    {age ? ` · ${age}` : ''}
                    {item.value ? ` · ${item.value}` : ''}
                  </p>
                  {item.notes && (
                    <p className="text-xs text-ink-soft leading-snug">{item.notes}</p>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  aria-label="Delete record"
                  className="shrink-0 rounded-lg p-1.5 text-ink-soft hover:bg-surface-muted hover:text-[#9b3d2b] cursor-pointer"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
