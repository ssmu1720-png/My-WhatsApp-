import { useMemo, useState } from 'react';
import {
  Check,
  Loader2,
  Megaphone,
  Plus,
  Search,
  Send,
  Trash2,
  X,
  Zap,
} from 'lucide-react';
import type { ChatSummary } from '../../shared/types.ts';
import { Avatar } from './Avatar.tsx';

export interface QuickReplyItem {
  id: string;
  label: string;
  text: string;
}

const DEFAULT_QUICK_REPLIES: QuickReplyItem[] = [
  { id: 'qr_1', label: 'On my way', text: 'On my way! Be there soon.' },
  { id: 'qr_2', label: 'Call me later', text: 'Hey, I am busy right now — can I call you back shortly?' },
  { id: 'qr_3', label: 'Thanks', text: 'Thank you so much! I really appreciate it.' },
  { id: 'qr_4', label: 'Sounds good', text: 'Sounds good to me 👍' },
];

const QUICK_REPLIES_STORAGE_KEY = 'chatdesk_quick_replies';

export function loadQuickReplies(): QuickReplyItem[] {
  try {
    const raw = window.localStorage.getItem(QUICK_REPLIES_STORAGE_KEY);
    if (!raw) return DEFAULT_QUICK_REPLIES;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return DEFAULT_QUICK_REPLIES;
    const cleaned = parsed.filter(
      (item): item is QuickReplyItem =>
        Boolean(item && typeof item.id === 'string' && typeof item.label === 'string' && typeof item.text === 'string')
    );
    return cleaned.length > 0 ? cleaned : DEFAULT_QUICK_REPLIES;
  } catch {
    return DEFAULT_QUICK_REPLIES;
  }
}

export function saveQuickReplies(list: QuickReplyItem[]): void {
  try {
    window.localStorage.setItem(QUICK_REPLIES_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage errors
  }
}

export function BroadcastModal({
  chats,
  onClose,
  onSend,
}: {
  chats: ChatSummary[];
  onClose: () => void;
  onSend: (targets: string[], text: string) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const candidates = useMemo(() => {
    const q = search.trim().toLowerCase();
    return chats
      .filter((c) => !c.isNewsletter && !c.isBroadcast)
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          (c.phone ?? '').toLowerCase().includes(q)
        );
      })
      .slice(0, 80);
  }, [chats, search]);

  const toggle = (jid: string) => {
    setSelected((prev) =>
      prev.includes(jid) ? prev.filter((x) => x !== jid) : prev.length < 50 ? [...prev, jid] : prev
    );
  };

  const handleSubmit = async () => {
    setError(null);
    if (selected.length === 0) {
      setError('Select at least one chat to broadcast to.');
      return;
    }
    if (!text.trim()) {
      setError('Type your broadcast message.');
      return;
    }
    setBusy(true);
    try {
      await onSend(selected, text.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send broadcast.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="flex max-h-[88dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#e9edef] dark:border-[#222e35] bg-white dark:bg-[#111b21] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#e9edef] dark:border-[#222e35] px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--wa-accent)]/15 text-[var(--wa-accent)]">
              <Megaphone size={16} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#111b21] dark:text-white">New broadcast</h2>
              <p className="text-[11px] text-[#667781] dark:text-[#8696a0] tabular-nums">
                {selected.length} / 50 recipients selected
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] hover:bg-[#f0f2f5] dark:hover:bg-[#202c33]"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <div className="p-4 space-y-3 border-b border-[#e9edef] dark:border-[#222e35]">
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={3}
            placeholder="Write the message to send individually to each selected chat…"
            className="w-full resize-none rounded-xl border border-[#d1d7db] dark:border-[#2a3942] bg-[#f8f9fa] dark:bg-[#1b2730] px-3.5 py-2.5 text-sm text-[#111b21] dark:text-white placeholder:text-[#8696a0] focus:outline-none focus:border-[var(--wa-accent)]"
          />
          <div className="flex h-9 items-center gap-2 rounded-full bg-[#f0f2f5] dark:bg-[#1b242b] px-3.5">
            <Search size={14} className="text-[#667781]" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search contacts or groups…"
              className="w-full bg-transparent text-xs text-[#111b21] dark:text-white focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto wa-scroll divide-y divide-[#f0f2f5] dark:divide-[#1a242b]">
          {candidates.map((ch) => {
            const active = selected.includes(ch.jid);
            return (
              <button
                key={ch.jid}
                type="button"
                onClick={() => toggle(ch.jid)}
                className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                  active ? 'bg-[var(--wa-accent)]/10' : 'hover:bg-[#f5f6f6] dark:hover:bg-[#141c21]'
                }`}
              >
                <Avatar jid={ch.jid} name={ch.name} url={ch.avatarUrl} isGroup={ch.isGroup} size="sm" lazyFetch />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-[#111b21] dark:text-white">
                    {ch.name}
                  </p>
                  <p className="truncate text-[11px] text-[#667781] dark:text-[#8696a0]">
                    {ch.isGroup ? 'Group chat' : ch.phone || 'Contact'}
                  </p>
                </div>
                <span
                  className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                    active
                      ? 'border-[var(--wa-accent)] bg-[var(--wa-accent)] text-white'
                      : 'border-[#c4ccd1] dark:border-[#3b4a54]'
                  }`}
                >
                  {active && <Check size={12} strokeWidth={3} />}
                </span>
              </button>
            );
          })}
        </div>

        {error && (
          <p className="mx-4 mt-2 rounded-lg bg-red-500/12 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[#e9edef] dark:border-[#222e35] px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-[#d1d7db] dark:border-[#374248] px-4 py-2 text-xs font-semibold text-[#3b4a54] dark:text-[#e9edef]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={busy || selected.length === 0}
            onClick={() => void handleSubmit()}
            className="inline-flex items-center gap-1.5 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] disabled:opacity-50 px-5 py-2 text-xs font-bold text-white"
          >
            {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={13} />}
            <span>Send to {selected.length}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export function QuickRepliesModal({
  replies,
  onChange,
  onClose,
}: {
  replies: QuickReplyItem[];
  onChange: (next: QuickReplyItem[]) => void;
  onClose: () => void;
}) {
  const [label, setLabel] = useState('');
  const [text, setText] = useState('');

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label.trim() || !text.trim()) return;
    const next = [
      ...replies,
      { id: `qr_${Date.now().toString(36)}`, label: label.trim().slice(0, 32), text: text.trim().slice(0, 500) },
    ];
    onChange(next);
    setLabel('');
    setText('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="flex max-h-[85dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-[#e9edef] dark:border-[#222e35] bg-white dark:bg-[#111b21] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#e9edef] dark:border-[#222e35] px-5 py-3.5">
          <div className="flex items-center gap-2">
            <Zap size={17} className="text-[var(--wa-accent)]" />
            <h2 className="text-sm font-bold text-[#111b21] dark:text-white">Quick replies</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] hover:bg-[#f0f2f5] dark:hover:bg-[#202c33]"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleAdd} className="space-y-2 border-b border-[#e9edef] dark:border-[#222e35] p-4">
          <input
            type="text"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Shortcut label (e.g. Location)"
            maxLength={32}
            className="w-full rounded-xl border border-[#d1d7db] dark:border-[#2a3942] bg-[#f8f9fa] dark:bg-[#1b2730] px-3 py-2 text-xs text-[#111b21] dark:text-white focus:outline-none focus:border-[var(--wa-accent)]"
          />
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={2}
            placeholder="Message template…"
            maxLength={500}
            className="w-full resize-none rounded-xl border border-[#d1d7db] dark:border-[#2a3942] bg-[#f8f9fa] dark:bg-[#1b2730] px-3 py-2 text-xs text-[#111b21] dark:text-white focus:outline-none focus:border-[var(--wa-accent)]"
          />
          <button
            type="submit"
            disabled={!label.trim() || !text.trim()}
            className="flex w-full items-center justify-center gap-1.5 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] disabled:opacity-50 py-2 text-xs font-bold text-white"
          >
            <Plus size={14} />
            <span>Add quick reply</span>
          </button>
        </form>

        <div className="flex-1 overflow-y-auto wa-scroll divide-y divide-[#f0f2f5] dark:divide-[#1a242b]">
          {replies.map((r) => (
            <div key={r.id} className="flex items-start gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-xs font-bold text-[var(--wa-accent)]">{r.label}</p>
                <p className="mt-0.5 text-xs text-[#3b4a54] dark:text-[#d1d7db] break-words">
                  {r.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onChange(replies.filter((x) => x.id !== r.id))}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#8696a0] hover:bg-red-500/12 hover:text-red-500"
                title="Delete template"
                aria-label="Delete template"
              >
                <Trash2 size={14} />
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
