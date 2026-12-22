import { useMemo, useState } from 'react';
import {
  Check,
  Loader2,
  MessageSquare,
  Pencil,
  Phone,
  RefreshCw,
  Search,
  UserPlus,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { ContactRecord } from '../../shared/types.ts';
import { isPlaceholderName } from '../lib/format.ts';
import { Avatar } from './Avatar.tsx';

type ContactFilter = 'all' | 'saved' | 'push';

interface ContactsPanelProps {
  contacts: ContactRecord[];
  onSelectChat: (jid: string) => void;
  onStartCall: (jid: string, name: string, isVideo: boolean) => void;
  onRenameContact: (jid: string, name: string) => Promise<void>;
  onSyncNames: () => Promise<void>;
  onOpenNewChat: () => void;
}

export function ContactsPanel({
  contacts,
  onSelectChat,
  onStartCall,
  onRenameContact,
  onSyncNames,
  onOpenNewChat,
}: ContactsPanelProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ContactFilter>('all');
  const [editingJid, setEditingJid] = useState<string | null>(null);
  const [draftName, setDraftName] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [visibleCount, setVisibleCount] = useState(60);

  const normalizedContacts = useMemo(() => {
    const dedup = new Map<string, ContactRecord>();
    for (const c of contacts) {
      if (!c.jid || c.jid.endsWith('@g.us') || c.jid.endsWith('@newsletter') || c.jid.endsWith('@broadcast')) {
        continue;
      }
      const key = c.phone ? `ph:${c.phone}` : c.jid;
      const existing = dedup.get(key);
      if (!existing) {
        dedup.set(key, c);
      } else {
        // Merge preferring saved phone-book name
        const hasSavedExisting = Boolean(existing.name && !isPlaceholderName(existing.name, existing.jid));
        const hasSavedNew = Boolean(c.name && !isPlaceholderName(c.name, c.jid));
        dedup.set(key, {
          ...existing,
          ...c,
          jid: existing.jid.endsWith('@s.whatsapp.net') ? existing.jid : c.jid,
          name: hasSavedNew ? c.name : hasSavedExisting ? existing.name : c.name || existing.name,
          notify: c.notify || existing.notify,
          verifiedName: c.verifiedName || existing.verifiedName,
          phone: c.phone || existing.phone,
          avatarUrl: c.avatarUrl || existing.avatarUrl,
        });
      }
    }
    return Array.from(dedup.values()).sort((a, b) => {
      const aSaved = Boolean(a.name && !isPlaceholderName(a.name, a.jid));
      const bSaved = Boolean(b.name && !isPlaceholderName(b.name, b.jid));
      if (aSaved !== bSaved) return aSaved ? -1 : 1;
      const aLabel = a.name || a.verifiedName || a.notify || a.phone || a.jid;
      const bLabel = b.name || b.verifiedName || b.notify || b.phone || b.jid;
      return aLabel.localeCompare(bLabel);
    });
  }, [contacts]);

  const savedCount = useMemo(
    () => normalizedContacts.filter((c) => c.name && !isPlaceholderName(c.name, c.jid)).length,
    [normalizedContacts]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return normalizedContacts.filter((c) => {
      const hasSaved = Boolean(c.name && !isPlaceholderName(c.name, c.jid));
      if (filter === 'saved' && !hasSaved) return false;
      if (filter === 'push' && hasSaved) return false;
      if (!q) return true;
      return (
        (c.name ?? '').toLowerCase().includes(q) ||
        (c.verifiedName ?? '').toLowerCase().includes(q) ||
        (c.notify ?? '').toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q)
      );
    });
  }, [normalizedContacts, search, filter]);

  const visible = filtered.slice(0, visibleCount);

  const handleSaveRename = async (jid: string) => {
    setSaving(true);
    try {
      await onRenameContact(jid, draftName);
      setEditingJid(null);
    } finally {
      setSaving(false);
    }
  };

  const handleSync = async () => {
    if (syncing) return;
    setSyncing(true);
    try {
      await onSyncNames();
    } finally {
      setSyncing(false);
    }
  };

  return (
    <section className="relative flex h-full w-full flex-col bg-white dark:bg-[#0b1014] border-r border-[#e9edef] dark:border-[#1f2a30]">
      <header className="flex h-[60px] shrink-0 items-center justify-between px-4 border-b border-[#e9edef] dark:border-[#1f2a30]">
        <div>
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#111b21] dark:text-white leading-tight">
            Contacts
          </h1>
          <p className="text-[11px] text-[#667781] dark:text-[#8696a0] tabular-nums -mt-0.5">
            {savedCount} saved · {normalizedContacts.length} total
          </p>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={syncing}
            onClick={() => void handleSync()}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930] transition-colors"
            title="Sync saved contact names"
            aria-label="Sync saved contact names"
          >
            <RefreshCw size={17} className={syncing ? 'animate-spin text-[var(--wa-accent)]' : ''} />
          </button>
          <button
            type="button"
            onClick={onOpenNewChat}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930] transition-colors"
            title="Start chat by phone number"
            aria-label="New contact chat"
          >
            <UserPlus size={18} />
          </button>
        </div>
      </header>

      <div className="px-3 pt-2.5 pb-2">
        <div className="flex h-10 items-center gap-3 rounded-full bg-[#f0f2f5] dark:bg-[#1b242b] px-4 focus-within:ring-1 focus-within:ring-[var(--wa-accent)]/50">
          <Search size={16} className="shrink-0 text-[#54656f] dark:text-[#8696a0]" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setVisibleCount(60);
            }}
            placeholder="Search saved name or number"
            className="w-full bg-transparent text-[14px] text-[#111b21] dark:text-white placeholder:text-[#667781] dark:placeholder:text-[#8696a0] focus:outline-none"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              className="text-[#667781] hover:text-[#111b21] dark:hover:text-white"
              aria-label="Clear search"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 px-3 pb-2.5">
        {(
          [
            { id: 'all', label: `All (${normalizedContacts.length})` },
            { id: 'saved', label: `Saved (${savedCount})` },
            { id: 'push', label: 'Unsaved' },
          ] as Array<{ id: ContactFilter; label: string }>
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => {
              setFilter(f.id);
              setVisibleCount(60);
            }}
            className={`rounded-full px-3 py-1 text-[12px] font-medium transition-colors whitespace-nowrap ${
              filter === f.id
                ? 'bg-[var(--wa-soft-bg-light)] dark:bg-[var(--wa-soft-bg-dark)] text-[var(--wa-badge-fg)] dark:text-[var(--wa-accent)]'
                : 'bg-[#f0f2f5] dark:bg-[#1b242b] text-[#54656f] dark:text-[#8696a0]'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      <div
        className="flex-1 overflow-y-auto wa-scroll pb-24 md:pb-8"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (
            visibleCount < filtered.length &&
            el.scrollHeight - el.scrollTop - el.clientHeight < 360
          ) {
            setVisibleCount((c) => c + 60);
          }
        }}
      >
        {visible.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#1a252c] text-[#54656f] dark:text-[#8696a0]">
              <Users size={25} />
            </div>
            <p className="mt-3 text-sm font-semibold text-[#111b21] dark:text-white">
              {search ? 'No matching contacts' : 'No saved contacts synced yet'}
            </p>
            <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0] max-w-xs">
              Once your WhatsApp account finishes syncing, all your saved phone-book names will appear here.
            </p>
          </div>
        ) : (
          visible.map((c) => {
            const hasSaved = Boolean(c.name && !isPlaceholderName(c.name, c.jid));
            const primary =
              (hasSaved ? c.name : undefined) ||
              c.verifiedName ||
              c.notify ||
              c.phone ||
              'WhatsApp Contact';
            const altPush =
              c.notify && c.notify !== primary ? `~${c.notify}` : undefined;
            const isEditing = editingJid === c.jid;

            return (
              <div
                key={c.jid}
                className="flex items-center gap-3 px-4 py-2.5 border-b border-[#f0f2f5] dark:border-[#1a242b] hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
              >
                <Avatar jid={c.jid} name={primary} url={c.avatarUrl} size="md" lazyFetch />
                <div className="min-w-0 flex-1">
                  {isEditing ? (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') void handleSaveRename(c.jid);
                          if (e.key === 'Escape') setEditingJid(null);
                        }}
                        placeholder="Saved name…"
                        autoFocus
                        maxLength={80}
                        className="min-w-0 flex-1 rounded-lg border border-[var(--wa-accent)] bg-white dark:bg-[#111b21] px-2.5 py-1 text-xs text-[#111b21] dark:text-white focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => void handleSaveRename(c.jid)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--wa-accent)] text-white"
                        aria-label="Save name"
                      >
                        {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={13} />}
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingJid(null)}
                        className="flex h-7 w-7 items-center justify-center rounded-lg text-[#667781] hover:bg-black/10 dark:hover:bg-white/10"
                        aria-label="Cancel rename"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center gap-1.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => onSelectChat(c.jid)}
                          className="truncate text-[14.5px] font-semibold text-[#111b21] dark:text-white hover:underline text-left"
                        >
                          {primary}
                        </button>
                        {hasSaved && (
                          <span className="shrink-0 rounded-full bg-[var(--wa-accent)]/12 px-1.5 py-0.5 text-[9.5px] font-semibold text-[var(--wa-accent)]">
                            Saved
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11.5px] text-[#667781] dark:text-[#8696a0] truncate">
                        {c.phone && <span className="font-mono tabular-nums">{c.phone}</span>}
                        {c.phone && altPush && <span aria-hidden="true">·</span>}
                        {altPush && <span className="truncate italic">{altPush}</span>}
                      </div>
                    </>
                  )}
                </div>

                {!isEditing && (
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingJid(c.jid);
                        setDraftName(hasSaved ? c.name ?? '' : primary);
                      }}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[#667781] dark:text-[#aebac1] hover:bg-black/5 dark:hover:bg-white/10"
                      title="Edit saved name"
                      aria-label={`Edit name for ${primary}`}
                    >
                      <Pencil size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectChat(c.jid)}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--wa-accent)] hover:bg-[var(--wa-accent)]/12"
                      title="Message"
                      aria-label={`Message ${primary}`}
                    >
                      <MessageSquare size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall(c.jid, primary, false)}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--wa-accent)] hover:bg-[var(--wa-accent)]/12"
                      title="Voice call"
                      aria-label={`Voice call ${primary}`}
                    >
                      <Phone size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall(c.jid, primary, true)}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--wa-accent)] hover:bg-[var(--wa-accent)]/12"
                      title="Video call"
                      aria-label={`Video call ${primary}`}
                    >
                      <Video size={16} />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
