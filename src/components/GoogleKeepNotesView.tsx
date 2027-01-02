import {
  Archive,
  ArchiveRestore,
  Check,
  CheckSquare,
  Copy,
  LayoutGrid,
  List,
  Palette,
  Pin,
  Plus,
  Search,
  StickyNote,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import {useMemo, useState, type FormEvent} from 'react';
import type {
  Announcement,
  FamilyState,
  KeepChecklistItem,
  KeepNoteColor,
} from '../types';
import {BottomSheet} from './BottomSheet';

const KEEP_COLORS: Array<{
  id: KeepNoteColor;
  label: string;
  cardBg: string;
  cardBorder: string;
  swatchBg: string;
}> = [
  {
    id: 'default',
    label: 'Default',
    cardBg: 'bg-surface',
    cardBorder: 'border-line',
    swatchBg: 'bg-white',
  },
  {
    id: 'sand',
    label: 'Yellow',
    cardBg: 'bg-[#fef7d6]',
    cardBorder: 'border-[#e6cb73]',
    swatchBg: 'bg-[#fef08a]',
  },
  {
    id: 'peach',
    label: 'Peach',
    cardBg: 'bg-[#fff1e0]',
    cardBorder: 'border-[#efc18f]',
    swatchBg: 'bg-[#fed7aa]',
  },
  {
    id: 'coral',
    label: 'Coral',
    cardBg: 'bg-[#fef0ee]',
    cardBorder: 'border-[#eeb3ab]',
    swatchBg: 'bg-[#fecaca]',
  },
  {
    id: 'mint',
    label: 'Mint',
    cardBg: 'bg-[#ebf8ee]',
    cardBorder: 'border-[#a7d9ba]',
    swatchBg: 'bg-[#bbf7d0]',
  },
  {
    id: 'sage',
    label: 'Sage',
    cardBg: 'bg-[#e7f6f4]',
    cardBorder: 'border-[#a3d4ce]',
    swatchBg: 'bg-[#99f6e4]',
  },
  {
    id: 'fog',
    label: 'Sky',
    cardBg: 'bg-[#ebf3fc]',
    cardBorder: 'border-[#b0cae8]',
    swatchBg: 'bg-[#bfdbfe]',
  },
  {
    id: 'storm',
    label: 'Blue',
    cardBg: 'bg-[#eceefa]',
    cardBorder: 'border-[#b8c1ea]',
    swatchBg: 'bg-[#c7d2fe]',
  },
  {
    id: 'dusk',
    label: 'Purple',
    cardBg: 'bg-[#f4ecfb]',
    cardBorder: 'border-[#cfb4e8]',
    swatchBg: 'bg-[#e9d5ff]',
  },
  {
    id: 'blossom',
    label: 'Pink',
    cardBg: 'bg-[#fceef4]',
    cardBorder: 'border-[#e8b4ca]',
    swatchBg: 'bg-[#fbcfe8]',
  },
];

const PRESET_LABELS = ['Zayaan', 'Family', 'Medical', 'Shopping', 'Ideas'];

function getColorMeta(color?: KeepNoteColor) {
  return KEEP_COLORS.find((c) => c.id === color) ?? KEEP_COLORS[0];
}

function createChecklistItem(text = '', checked = false): KeepChecklistItem {
  return {
    id: `kc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    text,
    checked,
  };
}

export interface GoogleKeepNotesViewProps {
  state: FamilyState;
  onAddNote: (
    title: string,
    body: string,
    extra?: {
      pinned?: boolean;
      color?: KeepNoteColor;
      labels?: string[];
      checklist?: KeepChecklistItem[];
    },
  ) => void;
  onUpdateNote: (id: string, patch: Partial<Omit<Announcement, 'id'>>) => void;
  onDeleteNote: (id: string) => void;
}

export function GoogleKeepNotesView({
  state,
  onAddNote,
  onUpdateNote,
  onDeleteNote,
}: GoogleKeepNotesViewProps) {
  const [search, setSearch] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [showArchive, setShowArchive] = useState(false);
  const [activeLabel, setActiveLabel] = useState<string>('all');

  // Composer state ("Take a note...")
  const [composerOpen, setComposerOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newBody, setNewBody] = useState('');
  const [newPinned, setNewPinned] = useState(false);
  const [newColor, setNewColor] = useState<KeepNoteColor>('default');
  const [newLabels, setNewLabels] = useState<string[]>([]);
  const [newChecklistMode, setNewChecklistMode] = useState(false);
  const [newChecklist, setNewChecklist] = useState<KeepChecklistItem[]>([]);
  const [newItemDraft, setNewItemDraft] = useState('');
  const [composerTools, setComposerTools] = useState<'none' | 'color' | 'label'>('none');
  const [customLabelDraft, setCustomLabelDraft] = useState('');

  // Editor modal state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [editPinned, setEditPinned] = useState(false);
  const [editArchived, setEditArchived] = useState(false);
  const [editColor, setEditColor] = useState<KeepNoteColor>('default');
  const [editLabels, setEditLabels] = useState<string[]>([]);
  const [editChecklistMode, setEditChecklistMode] = useState(false);
  const [editChecklist, setEditChecklist] = useState<KeepChecklistItem[]>([]);
  const [editItemDraft, setEditItemDraft] = useState('');
  const [editorTools, setEditorTools] = useState<'none' | 'color' | 'label'>('none');
  const [editCustomLabel, setEditCustomLabel] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const memberMap = useMemo(
    () => new Map(state.members.map((m) => [m.id, m])),
    [state.members],
  );

  const allLabels = useMemo(() => {
    const set = new Set<string>();
    for (const note of state.announcements) {
      for (const lbl of note.labels ?? []) {
        if (lbl.trim()) set.add(lbl.trim());
      }
    }
    return Array.from(set);
  }, [state.announcements]);

  const archivedCount = useMemo(
    () => state.announcements.filter((n) => Boolean(n.archived)).length,
    [state.announcements],
  );

  const filteredNotes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.announcements.filter((note) => {
      if (Boolean(note.archived) !== showArchive) return false;
      if (activeLabel !== 'all') {
        if (!(note.labels ?? []).includes(activeLabel)) return false;
      }
      if (!q) return true;
      const inTitle = note.title.toLowerCase().includes(q);
      const inBody = note.body.toLowerCase().includes(q);
      const inLabels = (note.labels ?? []).some((l) => l.toLowerCase().includes(q));
      const inList = (note.checklist ?? []).some((c) => c.text.toLowerCase().includes(q));
      return inTitle || inBody || inLabels || inList;
    });
  }, [state.announcements, showArchive, activeLabel, search]);

  const pinnedNotes = useMemo(
    () => filteredNotes.filter((n) => Boolean(n.pinned)),
    [filteredNotes],
  );
  const otherNotes = useMemo(
    () => filteredNotes.filter((n) => !n.pinned),
    [filteredNotes],
  );

  const resetComposer = () => {
    setComposerOpen(false);
    setNewTitle('');
    setNewBody('');
    setNewPinned(false);
    setNewColor('default');
    setNewLabels([]);
    setNewChecklistMode(false);
    setNewChecklist([]);
    setNewItemDraft('');
    setComposerTools('none');
    setCustomLabelDraft('');
  };

  const openChecklistComposer = () => {
    setComposerOpen(true);
    setNewChecklistMode(true);
    if (newChecklist.length === 0) {
      setNewChecklist([createChecklistItem('')]);
    }
  };

  const toggleComposerChecklistMode = () => {
    if (!newChecklistMode) {
      const lines = newBody
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      setNewChecklist(
        lines.length > 0
          ? lines.map((l) => createChecklistItem(l))
          : [createChecklistItem('')],
      );
      setNewChecklistMode(true);
    } else {
      const text = newChecklist
        .map((item) => item.text.trim())
        .filter(Boolean)
        .join('\n');
      setNewBody(text);
      setNewChecklistMode(false);
    }
  };

  const handleSaveNewNote = (e?: FormEvent) => {
    e?.preventDefault();
    const pendingList = newChecklistMode
      ? [
          ...newChecklist,
          ...(newItemDraft.trim() ? [createChecklistItem(newItemDraft.trim())] : []),
        ].filter((item) => item.text.trim().length > 0)
      : [];

    if (!newTitle.trim() && !newBody.trim() && pendingList.length === 0) {
      resetComposer();
      return;
    }

    onAddNote(newTitle, newChecklistMode ? '' : newBody, {
      pinned: newPinned,
      color: newColor,
      labels: newLabels,
      checklist: pendingList,
    });
    resetComposer();
  };

  const openNoteEditor = (note: Announcement) => {
    setEditingId(note.id);
    setEditTitle(note.title);
    setEditBody(note.body);
    setEditPinned(Boolean(note.pinned));
    setEditArchived(Boolean(note.archived));
    setEditColor(note.color ?? 'default');
    setEditLabels(note.labels ?? []);
    const hasChecklist = Array.isArray(note.checklist) && note.checklist.length > 0;
    setEditChecklistMode(hasChecklist);
    setEditChecklist(hasChecklist ? note.checklist! : []);
    setEditItemDraft('');
    setEditorTools('none');
    setEditCustomLabel('');
    setConfirmDeleteId(null);
  };

  const handleSaveEditedNote = () => {
    if (!editingId) return;
    const cleanedList = editChecklistMode
      ? [
          ...editChecklist,
          ...(editItemDraft.trim() ? [createChecklistItem(editItemDraft.trim())] : []),
        ].filter((item) => item.text.trim().length > 0)
      : undefined;

    if (!editTitle.trim() && !editBody.trim() && (!cleanedList || cleanedList.length === 0)) {
      onDeleteNote(editingId);
      setEditingId(null);
      return;
    }

    onUpdateNote(editingId, {
      title: editTitle.trim(),
      body: editChecklistMode ? '' : editBody.trim(),
      pinned: editPinned,
      archived: editArchived,
      color: editColor,
      labels: editLabels.length > 0 ? editLabels : undefined,
      checklist: cleanedList && cleanedList.length > 0 ? cleanedList : undefined,
    });
    setEditingId(null);
  };

  const toggleEditorChecklistMode = () => {
    if (!editChecklistMode) {
      const lines = editBody
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      setEditChecklist(
        lines.length > 0
          ? lines.map((l) => createChecklistItem(l))
          : [createChecklistItem('')],
      );
      setEditChecklistMode(true);
    } else {
      setEditBody(
        editChecklist
          .map((item) => item.text.trim())
          .filter(Boolean)
          .join('\n'),
      );
      setEditChecklistMode(false);
    }
  };

  const handleToggleCardChecklistItem = (note: Announcement, itemId: string) => {
    const nextList = (note.checklist ?? []).map((item) =>
      item.id === itemId ? {...item, checked: !item.checked} : item,
    );
    onUpdateNote(note.id, {checklist: nextList});
  };

  const handleCopyNoteText = async (note: Announcement) => {
    const lines: string[] = [];
    if (note.title) lines.push(note.title);
    if (note.checklist && note.checklist.length > 0) {
      for (const item of note.checklist) {
        lines.push(`${item.checked ? '[x]' : '[ ]'} ${item.text}`);
      }
    } else if (note.body) {
      lines.push(note.body);
    }
    const text = lines.join('\n');
    try {
      if (navigator.clipboard && text) {
        await navigator.clipboard.writeText(text);
        setCopiedId(note.id);
        window.setTimeout(() => setCopiedId((prev) => (prev === note.id ? null : prev)), 1500);
      }
    } catch {
      // Ignore clipboard permission failure.
    }
  };

  const composerColorMeta = getColorMeta(newColor);
  const editorColorMeta = getColorMeta(editColor);

  const renderNoteCard = (note: Announcement) => {
    const colorMeta = getColorMeta(note.color);
    const hasChecklist = Array.isArray(note.checklist) && note.checklist.length > 0;
    const uncheckedItems = hasChecklist ? note.checklist!.filter((c) => !c.checked) : [];
    const checkedItems = hasChecklist ? note.checklist!.filter((c) => c.checked) : [];
    const authorName = memberMap.get(note.authorId)?.name;

    return (
      <article
        key={note.id}
        className={`group flex flex-col justify-between rounded-xl border ${colorMeta.cardBorder} ${colorMeta.cardBg} p-2.5 shadow-[0_1px_4px_-2px_rgba(0,0,0,0.08)] transition-all hover:shadow-[0_4px_12px_-6px_rgba(0,0,0,0.16)]`}
      >
        <div>
          <div className="flex items-start justify-between gap-1.5">
            <button
              type="button"
              onClick={() => openNoteEditor(note)}
              className="min-w-0 flex-1 text-left cursor-pointer"
            >
              {note.title ? (
                <h3 className="line-clamp-2 text-xs font-bold leading-snug text-ink">
                  {note.title}
                </h3>
              ) : (
                <span className="sr-only">Open note</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onUpdateNote(note.id, {pinned: !note.pinned})}
              aria-label={note.pinned ? 'Unpin note' : 'Pin note'}
              title={note.pinned ? 'Unpin' : 'Pin'}
              className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                note.pinned
                  ? 'border-[#d4a72c]/50 bg-[#fef3c7] text-[#92400e]'
                  : 'border-transparent text-ink-soft hover:border-line hover:bg-white/70 hover:text-ink'
              }`}
            >
              <Pin className="h-3 w-3" fill={note.pinned ? 'currentColor' : 'none'} />
            </button>
          </div>

          {hasChecklist ? (
            <div className="mt-1.5 space-y-1">
              {uncheckedItems.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleToggleCardChecklistItem(note, item.id)}
                  className="flex w-full items-start gap-1.5 text-left cursor-pointer"
                >
                  <span className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border border-ink-soft/60 bg-white/80" />
                  <span className="min-w-0 flex-1 break-words text-[11.5px] leading-snug text-ink">
                    {item.text}
                  </span>
                </button>
              ))}
              {uncheckedItems.length > 6 && (
                <button
                  type="button"
                  onClick={() => openNoteEditor(note)}
                  className="text-[10.5px] font-medium text-ink-muted hover:underline cursor-pointer"
                >
                  +{uncheckedItems.length - 6} more items
                </button>
              )}
              {checkedItems.length > 0 && (
                <div className="border-t border-black/10 pt-1 space-y-0.5">
                  {checkedItems.slice(0, 2).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleToggleCardChecklistItem(note, item.id)}
                      className="flex w-full items-start gap-1.5 text-left cursor-pointer"
                    >
                      <span className="mt-0.5 inline-flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border border-accent/60 bg-accent text-white">
                        <Check className="h-2.5 w-2.5" strokeWidth={3} />
                      </span>
                      <span className="min-w-0 flex-1 truncate text-[11px] leading-snug text-ink-soft line-through">
                        {item.text}
                      </span>
                    </button>
                  ))}
                  {checkedItems.length > 2 && (
                    <span className="block text-[10px] text-ink-soft">
                      +{checkedItems.length - 2} checked
                    </span>
                  )}
                </div>
              )}
            </div>
          ) : (
            note.body && (
              <button
                type="button"
                onClick={() => openNoteEditor(note)}
                className="mt-1 block w-full text-left cursor-pointer"
              >
                <p className="line-clamp-6 whitespace-pre-wrap break-words text-[11.5px] leading-relaxed text-ink-muted">
                  {note.body}
                </p>
              </button>
            )
          )}

          {note.labels && note.labels.length > 0 && (
            <button
              type="button"
              onClick={() => openNoteEditor(note)}
              className="mt-2 flex flex-wrap items-center gap-1 text-left text-[10px] font-medium text-ink-muted cursor-pointer"
            >
              <Tag className="h-2.5 w-2.5 shrink-0 text-ink-soft" />
              <span className="truncate">{note.labels.join(' · ')}</span>
            </button>
          )}
        </div>

        <div className="mt-2 flex items-center justify-between gap-1 border-t border-black/10 pt-1.5">
          <button
            type="button"
            onClick={() => openNoteEditor(note)}
            className="min-w-0 truncate text-left text-[10px] text-ink-soft tabular-nums cursor-pointer"
          >
            {authorName ? `${authorName} · ` : ''}
            {note.timeLabel}
          </button>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={() =>
                onUpdateNote(note.id, {archived: !note.archived, pinned: false})
              }
              aria-label={note.archived ? 'Unarchive note' : 'Archive note'}
              title={note.archived ? 'Unarchive' : 'Archive'}
              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-black/10 bg-white/70 text-ink-muted hover:bg-white hover:text-ink cursor-pointer"
            >
              {note.archived ? (
                <ArchiveRestore className="h-3 w-3" />
              ) : (
                <Archive className="h-3 w-3" />
              )}
            </button>
            <button
              type="button"
              onClick={() => openNoteEditor(note)}
              aria-label="Edit note"
              title="Edit & colors"
              className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-black/10 bg-white/70 text-ink-muted hover:bg-white hover:text-ink cursor-pointer"
            >
              <Palette className="h-3 w-3" />
            </button>
          </div>
        </div>
      </article>
    );
  };

  return (
    <div className="space-y-2.5">
      {/* Compact Google Keep Search & View Bar */}
      <div className="flex items-center gap-1.5 rounded-xl border border-line bg-surface px-2.5 py-1.5 shadow-[0_2px_8px_-4px_rgba(0,122,85,0.12)]">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#e4d2b4] bg-[#fef7d6] text-[#92580a]">
          <StickyNote className="h-3.5 w-3.5" />
        </span>
        <div className="relative flex min-w-0 flex-1 items-center">
          <Search className="pointer-events-none absolute left-2 h-3.5 w-3.5 text-ink-soft" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={showArchive ? 'Search archived notes…' : 'Search Keep notes…'}
            aria-label="Search notes"
            className="h-8 w-full rounded-lg border border-line bg-canvas/70 pl-7 pr-7 text-xs text-ink placeholder:text-ink-soft focus:border-accent focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-1.5 inline-flex h-5 w-5 items-center justify-center rounded text-ink-soft hover:text-ink cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
        <button
          type="button"
          onClick={() => setViewMode((v) => (v === 'grid' ? 'list' : 'grid'))}
          aria-label={viewMode === 'grid' ? 'Switch to list view' : 'Switch to grid view'}
          title={viewMode === 'grid' ? 'List view' : 'Grid view'}
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
        >
          {viewMode === 'grid' ? (
            <List className="h-3.5 w-3.5" />
          ) : (
            <LayoutGrid className="h-3.5 w-3.5" />
          )}
        </button>
        <button
          type="button"
          onClick={() => setShowArchive((a) => !a)}
          aria-pressed={showArchive}
          title={showArchive ? 'Back to active notes' : 'View archive'}
          className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold transition-colors cursor-pointer ${
            showArchive
              ? 'border-[#d4a72c] bg-[#fef7d6] text-[#92580a]'
              : 'border-line bg-canvas text-ink-muted hover:bg-surface-muted hover:text-ink'
          }`}
        >
          <Archive className="h-3.5 w-3.5" />
          {archivedCount > 0 && <span className="tabular-nums">{archivedCount}</span>}
        </button>
      </div>

      {/* Interactive label filter strip */}
      {allLabels.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 no-scrollbar">
          <button
            type="button"
            onClick={() => setActiveLabel('all')}
            className={`inline-flex h-7 shrink-0 items-center rounded-lg border px-2.5 text-[11px] font-semibold cursor-pointer ${
              activeLabel === 'all'
                ? 'border-accent bg-accent-soft text-accent'
                : 'border-line bg-surface text-ink-muted hover:text-ink'
            }`}
          >
            All Notes
          </button>
          {allLabels.map((lbl) => (
            <button
              key={lbl}
              type="button"
              onClick={() => setActiveLabel(lbl === activeLabel ? 'all' : lbl)}
              className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-medium cursor-pointer ${
                activeLabel === lbl
                  ? 'border-[#d4a72c] bg-[#fef7d6] font-semibold text-[#92580a]'
                  : 'border-line bg-surface text-ink-muted hover:text-ink'
              }`}
            >
              <Tag className="h-2.5 w-2.5" />
              {lbl}
            </button>
          ))}
        </div>
      )}

      {/* Signature Google Keep "Take a note..." box */}
      {!showArchive && (
        <div
          className={`rounded-xl border ${composerColorMeta.cardBorder} ${composerColorMeta.cardBg} shadow-[0_2px_10px_-5px_rgba(0,0,0,0.12)] transition-colors`}
        >
          {!composerOpen ? (
            <div className="flex items-center justify-between gap-2 px-3 py-2">
              <button
                type="button"
                onClick={() => setComposerOpen(true)}
                className="flex min-h-[32px] flex-1 items-center gap-2 text-left text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                <Plus className="h-4 w-4 text-accent" />
                <span>Take a note…</span>
              </button>
              <button
                type="button"
                onClick={openChecklistComposer}
                aria-label="New checklist note"
                title="New list"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:bg-surface-muted hover:text-ink cursor-pointer"
              >
                <CheckSquare className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <form onSubmit={handleSaveNewNote} className="space-y-2 p-2.5">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Title"
                  aria-label="Note title"
                  className="h-8 flex-1 bg-transparent px-1 text-xs font-bold text-ink placeholder:text-ink-soft focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setNewPinned((p) => !p)}
                  aria-label={newPinned ? 'Unpin note' : 'Pin note'}
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border cursor-pointer ${
                    newPinned
                      ? 'border-[#d4a72c] bg-[#fef3c7] text-[#92400e]'
                      : 'border-line bg-white/70 text-ink-muted hover:text-ink'
                  }`}
                >
                  <Pin className="h-3.5 w-3.5" fill={newPinned ? 'currentColor' : 'none'} />
                </button>
              </div>

              {newChecklistMode ? (
                <div className="space-y-1.5 px-1">
                  {newChecklist.map((item) => (
                    <div key={item.id} className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setNewChecklist((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? {...x, checked: !x.checked} : x,
                            ),
                          )
                        }
                        aria-label="Toggle item"
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border cursor-pointer ${
                          item.checked
                            ? 'border-accent bg-accent text-white'
                            : 'border-line bg-white'
                        }`}
                      >
                        {item.checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                      </button>
                      <input
                        type="text"
                        value={item.text}
                        onChange={(e) =>
                          setNewChecklist((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? {...x, text: e.target.value} : x,
                            ),
                          )
                        }
                        placeholder="List item…"
                        className={`h-7 flex-1 bg-transparent text-xs focus:outline-none ${
                          item.checked ? 'text-ink-soft line-through' : 'text-ink'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setNewChecklist((prev) => prev.filter((x) => x.id !== item.id))
                        }
                        aria-label="Remove item"
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-soft hover:text-[#9b3d2b] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  <div className="flex items-center gap-1.5 border-t border-black/10 pt-1">
                    <Plus className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
                    <input
                      type="text"
                      value={newItemDraft}
                      onChange={(e) => setNewItemDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (newItemDraft.trim()) {
                            setNewChecklist((prev) => [
                              ...prev,
                              createChecklistItem(newItemDraft.trim()),
                            ]);
                            setNewItemDraft('');
                          }
                        }
                      }}
                      placeholder="Add list item (Enter)"
                      className="h-7 flex-1 bg-transparent text-xs text-ink placeholder:text-ink-soft focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <textarea
                  rows={3}
                  value={newBody}
                  onChange={(e) => setNewBody(e.target.value)}
                  placeholder="Take a note…"
                  aria-label="Note body"
                  className="w-full resize-none bg-transparent px-1 text-xs leading-relaxed text-ink placeholder:text-ink-soft focus:outline-none"
                />
              )}

              {newLabels.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 px-1 text-[10.5px] font-medium text-ink-muted">
                  <Tag className="h-3 w-3" />
                  <span>{newLabels.join(' · ')}</span>
                </div>
              )}

              {composerTools === 'color' && (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-black/10 bg-white/75 p-2">
                  {KEEP_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setNewColor(c.id)}
                      aria-label={`Color ${c.label}`}
                      title={c.label}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full border ${
                        c.swatchBg
                      } ${
                        newColor === c.id
                          ? 'border-ink ring-2 ring-ink/20'
                          : 'border-black/15'
                      } cursor-pointer`}
                    >
                      {newColor === c.id && <Check className="h-3 w-3 text-ink" />}
                    </button>
                  ))}
                </div>
              )}

              {composerTools === 'label' && (
                <div className="space-y-1.5 rounded-lg border border-black/10 bg-white/75 p-2">
                  <div className="flex flex-wrap gap-1">
                    {Array.from(new Set([...PRESET_LABELS, ...allLabels])).map((lbl) => {
                      const active = newLabels.includes(lbl);
                      return (
                        <button
                          key={lbl}
                          type="button"
                          onClick={() =>
                            setNewLabels((prev) =>
                              active ? prev.filter((l) => l !== lbl) : [...prev, lbl],
                            )
                          }
                          className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10.5px] font-medium cursor-pointer ${
                            active
                              ? 'border-accent bg-accent-soft text-accent'
                              : 'border-line bg-surface text-ink-muted'
                          }`}
                        >
                          {active && <Check className="h-2.5 w-2.5" />}
                          {lbl}
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      value={customLabelDraft}
                      onChange={(e) => setCustomLabelDraft(e.target.value)}
                      placeholder="Custom label…"
                      className="h-7 flex-1 rounded-md border border-line bg-surface px-2 text-[11px] text-ink focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        const clean = customLabelDraft.trim();
                        if (clean && !newLabels.includes(clean)) {
                          setNewLabels((prev) => [...prev, clean]);
                        }
                        setCustomLabelDraft('');
                      }}
                      className="h-7 rounded-md border border-line bg-surface px-2 text-[11px] font-semibold text-ink cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 border-t border-black/10 pt-2">
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setComposerTools((t) => (t === 'color' ? 'none' : 'color'))
                    }
                    aria-label="Note color"
                    title="Background color"
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border cursor-pointer ${
                      composerTools === 'color'
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-white/80 text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Palette className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={toggleComposerChecklistMode}
                    aria-label="Toggle checklist"
                    title="Toggle checkboxes"
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border cursor-pointer ${
                      newChecklistMode
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-white/80 text-ink-muted hover:text-ink'
                    }`}
                  >
                    <CheckSquare className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setComposerTools((t) => (t === 'label' ? 'none' : 'label'))
                    }
                    aria-label="Labels"
                    title="Labels"
                    className={`inline-flex h-7 w-7 items-center justify-center rounded-lg border cursor-pointer ${
                      composerTools === 'label'
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-line bg-white/80 text-ink-muted hover:text-ink'
                    }`}
                  >
                    <Tag className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={resetComposer}
                    className="h-7 rounded-lg border border-line bg-white/80 px-2.5 text-[11px] font-medium text-ink-muted hover:text-ink cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    className="h-7 rounded-lg bg-accent px-3 text-[11px] font-semibold text-white hover:bg-accent-hover cursor-pointer"
                  >
                    Save
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Notes Grid / List */}
      {filteredNotes.length === 0 ? (
        <div className="rounded-xl border border-line bg-surface px-4 py-8 text-center">
          <StickyNote className="mx-auto h-7 w-7 text-ink-soft" />
          <p className="mt-2 text-xs font-semibold text-ink">
            {showArchive
              ? 'No archived notes'
              : search
                ? 'No matching notes found'
                : 'Notes you add appear here'}
          </p>
          <p className="mt-0.5 text-[11px] text-ink-muted">
            {showArchive
              ? 'Notes you archive stay safely stored here.'
              : 'Tap "Take a note…" above to create a note or checklist.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {pinnedNotes.length > 0 && (
            <section className="space-y-1.5">
              <div className="flex items-center gap-1.5 px-0.5 text-[11px] font-bold tracking-wide text-ink-muted">
                <Pin className="h-3 w-3 text-[#92580a]" />
                <span>Pinned</span>
              </div>
              <div
                className={
                  viewMode === 'grid'
                    ? 'grid grid-cols-2 gap-2 sm:grid-cols-3'
                    : 'space-y-2'
                }
              >
                {pinnedNotes.map(renderNoteCard)}
              </div>
            </section>
          )}

          {otherNotes.length > 0 && (
            <section className="space-y-1.5">
              {pinnedNotes.length > 0 && (
                <div className="px-0.5 text-[11px] font-bold tracking-wide text-ink-muted">
                  Others
                </div>
              )}
              <div
                className={
                  viewMode === 'grid'
                    ? 'grid grid-cols-2 gap-2 sm:grid-cols-3'
                    : 'space-y-2'
                }
              >
                {otherNotes.map(renderNoteCard)}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Full Keep Note Editor Sheet */}
      <BottomSheet
        open={editingId !== null}
        title={editTitle || 'Edit Note'}
        subtitle={editArchived ? 'Archived note' : 'Keep Note'}
        icon={<StickyNote className="h-4 w-4" />}
        iconTone="warm"
        onClose={() => setEditingId(null)}
      >
        {editingId && (
          <div className="space-y-2.5">
            <div
              className={`rounded-xl border ${editorColorMeta.cardBorder} ${editorColorMeta.cardBg} p-2.5 space-y-2`}
            >
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder="Title"
                  aria-label="Edit note title"
                  className="h-8 flex-1 bg-transparent px-1 text-xs font-bold text-ink placeholder:text-ink-soft focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setEditPinned((p) => !p)}
                  aria-label={editPinned ? 'Unpin note' : 'Pin note'}
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border cursor-pointer ${
                    editPinned
                      ? 'border-[#d4a72c] bg-[#fef3c7] text-[#92400e]'
                      : 'border-line bg-white/80 text-ink-muted hover:text-ink'
                  }`}
                >
                  <Pin className="h-3.5 w-3.5" fill={editPinned ? 'currentColor' : 'none'} />
                </button>
              </div>

              {editChecklistMode ? (
                <div className="space-y-1.5 px-1">
                  {editChecklist.map((item) => (
                    <div key={item.id} className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          setEditChecklist((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? {...x, checked: !x.checked} : x,
                            ),
                          )
                        }
                        aria-label="Toggle checklist item"
                        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded border cursor-pointer ${
                          item.checked
                            ? 'border-accent bg-accent text-white'
                            : 'border-line bg-white'
                        }`}
                      >
                        {item.checked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
                      </button>
                      <input
                        type="text"
                        value={item.text}
                        onChange={(e) =>
                          setEditChecklist((prev) =>
                            prev.map((x) =>
                              x.id === item.id ? {...x, text: e.target.value} : x,
                            ),
                          )
                        }
                        placeholder="List item…"
                        className={`h-7 flex-1 bg-transparent text-xs focus:outline-none ${
                          item.checked ? 'text-ink-soft line-through' : 'text-ink'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setEditChecklist((prev) => prev.filter((x) => x.id !== item.id))
                        }
                        aria-label="Remove list item"
                        className="inline-flex h-6 w-6 items-center justify-center rounded text-ink-soft hover:text-[#9b3d2b] cursor-pointer"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                  <div className="flex items-center gap-1.5 border-t border-black/10 pt-1">
                    <Plus className="h-3.5 w-3.5 shrink-0 text-ink-soft" />
                    <input
                      type="text"
                      value={editItemDraft}
                      onChange={(e) => setEditItemDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (editItemDraft.trim()) {
                            setEditChecklist((prev) => [
                              ...prev,
                              createChecklistItem(editItemDraft.trim()),
                            ]);
                            setEditItemDraft('');
                          }
                        }
                      }}
                      placeholder="Add list item (Enter)"
                      className="h-7 flex-1 bg-transparent text-xs text-ink placeholder:text-ink-soft focus:outline-none"
                    />
                  </div>
                </div>
              ) : (
                <textarea
                  rows={5}
                  value={editBody}
                  onChange={(e) => setEditBody(e.target.value)}
                  placeholder="Write note…"
                  aria-label="Edit note body"
                  className="w-full resize-none bg-transparent px-1 text-xs leading-relaxed text-ink placeholder:text-ink-soft focus:outline-none"
                />
              )}

              {editLabels.length > 0 && (
                <div className="flex flex-wrap items-center gap-1 px-1 text-[10.5px] font-medium text-ink-muted">
                  <Tag className="h-3 w-3" />
                  <span>{editLabels.join(' · ')}</span>
                </div>
              )}
            </div>

            {editorTools === 'color' && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-line bg-canvas/70 p-2">
                {KEEP_COLORS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setEditColor(c.id)}
                    aria-label={`Color ${c.label}`}
                    title={c.label}
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full border ${
                      c.swatchBg
                    } ${
                      editColor === c.id
                        ? 'border-ink ring-2 ring-ink/20'
                        : 'border-black/15'
                    } cursor-pointer`}
                  >
                    {editColor === c.id && <Check className="h-3 w-3 text-ink" />}
                  </button>
                ))}
              </div>
            )}

            {editorTools === 'label' && (
              <div className="space-y-1.5 rounded-xl border border-line bg-canvas/70 p-2">
                <div className="flex flex-wrap gap-1">
                  {Array.from(new Set([...PRESET_LABELS, ...allLabels])).map((lbl) => {
                    const active = editLabels.includes(lbl);
                    return (
                      <button
                        key={lbl}
                        type="button"
                        onClick={() =>
                          setEditLabels((prev) =>
                            active ? prev.filter((l) => l !== lbl) : [...prev, lbl],
                          )
                        }
                        className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10.5px] font-medium cursor-pointer ${
                          active
                            ? 'border-accent bg-accent-soft text-accent'
                            : 'border-line bg-surface text-ink-muted'
                        }`}
                      >
                        {active && <Check className="h-2.5 w-2.5" />}
                        {lbl}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1">
                  <input
                    type="text"
                    value={editCustomLabel}
                    onChange={(e) => setEditCustomLabel(e.target.value)}
                    placeholder="Custom label…"
                    className="h-7 flex-1 rounded-md border border-line bg-surface px-2 text-[11px] text-ink focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = editCustomLabel.trim();
                      if (clean && !editLabels.includes(clean)) {
                        setEditLabels((prev) => [...prev, clean]);
                      }
                      setEditCustomLabel('');
                    }}
                    className="h-7 rounded-md border border-line bg-surface px-2 text-[11px] font-semibold text-ink cursor-pointer"
                  >
                    Add
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-1.5 border-t border-line-subtle pt-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setEditorTools((t) => (t === 'color' ? 'none' : 'color'))
                  }
                  aria-label="Note color"
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer ${
                    editorTools === 'color'
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-canvas text-ink-muted hover:text-ink'
                  }`}
                >
                  <Palette className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={toggleEditorChecklistMode}
                  aria-label="Toggle checklist"
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer ${
                    editChecklistMode
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-canvas text-ink-muted hover:text-ink'
                  }`}
                >
                  <CheckSquare className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setEditorTools((t) => (t === 'label' ? 'none' : 'label'))
                  }
                  aria-label="Labels"
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer ${
                    editorTools === 'label'
                      ? 'border-accent bg-accent-soft text-accent'
                      : 'border-line bg-canvas text-ink-muted hover:text-ink'
                  }`}
                >
                  <Tag className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const current = state.announcements.find((a) => a.id === editingId);
                    if (current) void handleCopyNoteText(current);
                  }}
                  aria-label="Copy note"
                  title="Copy text"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-canvas text-ink-muted hover:text-ink cursor-pointer"
                >
                  {copiedId === editingId ? (
                    <Check className="h-3.5 w-3.5 text-accent" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setEditArchived((a) => !a)}
                  aria-label={editArchived ? 'Unarchive' : 'Archive'}
                  title={editArchived ? 'Unarchive' : 'Archive'}
                  className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border cursor-pointer ${
                    editArchived
                      ? 'border-[#d4a72c] bg-[#fef7d6] text-[#92580a]'
                      : 'border-line bg-canvas text-ink-muted hover:text-ink'
                  }`}
                >
                  {editArchived ? (
                    <ArchiveRestore className="h-3.5 w-3.5" />
                  ) : (
                    <Archive className="h-3.5 w-3.5" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (confirmDeleteId === editingId) {
                      onDeleteNote(editingId);
                      setEditingId(null);
                      setConfirmDeleteId(null);
                    } else {
                      setConfirmDeleteId(editingId);
                    }
                  }}
                  aria-label="Delete note"
                  className={`inline-flex h-8 items-center gap-1 rounded-lg border px-2 text-[11px] font-semibold cursor-pointer ${
                    confirmDeleteId === editingId
                      ? 'border-[#c62828] bg-[#c62828] text-white'
                      : 'border-line bg-canvas text-[#9b3d2b] hover:bg-[#fdf2f0]'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {confirmDeleteId === editingId && <span>Confirm</span>}
                </button>
              </div>

              <button
                type="button"
                onClick={handleSaveEditedNote}
                className="h-8 rounded-lg bg-accent px-3.5 text-xs font-semibold text-white hover:bg-accent-hover cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
