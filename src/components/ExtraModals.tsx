import { useState } from 'react';
import {
  Bell,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  FolderPlus,
  Image as ImageIcon,
  Loader2,
  Send,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  ChatLabel,
  ChatSummary,
  ReminderItem,
  ScheduledMessageItem,
} from '../../shared/types.ts';

function toLocalInputValue(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours()
  )}:${pad(d.getMinutes())}`;
}

export function ScheduleMessageModal({
  chat,
  initialText = '',
  scheduledItems,
  chatsMap,
  onSchedule,
  onCancelItem,
  onClose,
}: {
  chat: ChatSummary | null;
  initialText?: string;
  scheduledItems: ScheduledMessageItem[];
  chatsMap: Record<string, ChatSummary>;
  onSchedule: (chatJid: string, text: string, scheduledFor: number) => Promise<void>;
  onCancelItem: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const [text, setText] = useState(initialText);
  const [when, setWhen] = useState(() => toLocalInputValue(Date.now() + 60 * 60 * 1000));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const presets = [
    { label: 'In 15m', ms: 15 * 60 * 1000 },
    { label: 'In 1 hour', ms: 60 * 60 * 1000 },
    { label: 'In 3 hours', ms: 3 * 60 * 60 * 1000 },
    { label: 'Tomorrow 9 AM', target: (() => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      d.setHours(9, 0, 0, 0);
      return d.getTime();
    })() },
  ];

  const handleSubmit = async () => {
    if (!chat) return;
    setError(null);
    const targetMs = new Date(when).getTime();
    if (!text.trim()) {
      setError('Enter a message to schedule.');
      return;
    }
    if (!Number.isFinite(targetMs) || targetMs <= Date.now() + 5000) {
      setError('Choose a time in the future.');
      return;
    }
    setBusy(true);
    try {
      await onSchedule(chat.jid, text.trim(), targetMs);
      setText('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to schedule.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[88vh] w-full max-w-[460px] flex-col overflow-hidden rounded-2xl border border-[#d1d7db] bg-white shadow-2xl dark:border-[#2a3942] dark:bg-[#202c33]">
        <div className="flex items-center justify-between border-b border-[#e9edef] px-5 py-4 dark:border-[#2a3942]">
          <div className="flex items-center gap-2.5">
            <CalendarClock className="h-5 w-5 text-[var(--wa-accent)]" />
            <div>
              <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
                Scheduled Messages
              </h3>
              {chat && (
                <p className="text-[11px] text-[#667781] dark:text-[#8696a0]">
                  Sending to {chat.name}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#54656f] hover:bg-[#f0f2f5] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {chat && (
            <div className="space-y-3 rounded-xl border border-[#e9edef] bg-[#f7f8fa] p-3.5 dark:border-[#2a3942] dark:bg-[#111b21]">
              <textarea
                rows={3}
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Write the message to send later…"
                className="w-full resize-none rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-sm text-[#111b21] outline-none focus:border-[var(--wa-accent)] dark:border-[#3b4a54] dark:bg-[#202c33] dark:text-[#e9edef]"
              />
              <div className="flex flex-wrap gap-1.5">
                {presets.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() =>
                      setWhen(toLocalInputValue(p.target ?? Date.now() + (p.ms || 0)))
                    }
                    className="rounded-lg border border-[#d1d7db] bg-white px-2.5 py-1 text-[11px] font-medium text-[#54656f] hover:border-[var(--wa-accent)] hover:text-[var(--wa-accent)] dark:border-[#3b4a54] dark:bg-[#202c33] dark:text-[#aebac1]"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="datetime-local"
                  value={when}
                  onChange={(e) => setWhen(e.target.value)}
                  className="flex-1 rounded-xl border border-[#d1d7db] bg-white px-3 py-2 text-xs text-[#111b21] outline-none focus:border-[var(--wa-accent)] dark:border-[#3b4a54] dark:bg-[#202c33] dark:text-[#e9edef]"
                />
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSubmit()}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--wa-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--wa-accent-hover)] disabled:opacity-50"
                >
                  <Clock className="h-3.5 w-3.5" />
                  {busy ? 'Saving…' : 'Schedule'}
                </button>
              </div>
              {error && <p className="text-xs text-[#d63649] dark:text-[#ff8594]">{error}</p>}
            </div>
          )}

          <div>
            <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#667781] dark:text-[#8696a0]">
              Queue ({scheduledItems.length})
            </h4>
            {scheduledItems.length === 0 ? (
              <p className="py-6 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                No scheduled messages yet.
              </p>
            ) : (
              <div className="space-y-2">
                {scheduledItems.map((item) => {
                  const targetName = chatsMap[item.chatJid]?.name || item.chatJid;
                  return (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-[#e9edef] bg-white p-3 dark:border-[#2a3942] dark:bg-[#111b21]"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-semibold text-[#111b21] dark:text-[#e9edef]">
                            {targetName}
                          </span>
                          <span
                            className={`text-[10px] font-medium uppercase ${
                              item.status === 'sent'
                                ? 'text-[var(--wa-accent)]'
                                : item.status === 'failed'
                                  ? 'text-[#d63649]'
                                  : 'text-[#667781] dark:text-[#8696a0]'
                            }`}
                          >
                            {item.status}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs text-[#3b4a54] dark:text-[#d1d7db]">
                          {item.text}
                        </p>
                        <p className="mt-1 text-[10px] text-[#667781] dark:text-[#8696a0]">
                          {new Date(item.scheduledFor).toLocaleString()}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onCancelItem(item.id)}
                        className="rounded-lg p-1.5 text-[#8696a0] hover:bg-[#f15c6d]/10 hover:text-[#d63649]"
                        title="Remove"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export function RemindersModal({
  reminders,
  chatsMap,
  onToggleDone,
  onDelete,
  onJumpToMessage,
  onClose,
}: {
  reminders: ReminderItem[];
  chatsMap: Record<string, ChatSummary>;
  onToggleDone: (id: string, done: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onJumpToMessage: (chatJid: string, messageId: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[84vh] w-full max-w-[440px] flex-col overflow-hidden rounded-2xl border border-[#d1d7db] bg-white shadow-2xl dark:border-[#2a3942] dark:bg-[#202c33]">
        <div className="flex items-center justify-between border-b border-[#e9edef] px-5 py-4 dark:border-[#2a3942]">
          <div className="flex items-center gap-2.5">
            <Bell className="h-5 w-5 text-[var(--wa-accent)]" />
            <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
              Message Reminders
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#54656f] hover:bg-[#f0f2f5] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-4">
          {reminders.length === 0 ? (
            <div className="py-10 text-center">
              <Bell className="mx-auto h-8 w-8 text-[#8696a0]/50" />
              <p className="mt-2 text-sm text-[#54656f] dark:text-[#aebac1]">No reminders yet</p>
              <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">
                Open any message menu and choose Remind me.
              </p>
            </div>
          ) : (
            reminders.map((rem) => {
              const chatName = chatsMap[rem.chatJid]?.name || rem.chatJid;
              const overdue = !rem.done && rem.remindAt < Date.now();
              return (
                <div
                  key={rem.id}
                  className={`flex items-start gap-3 rounded-xl border p-3 transition ${
                    rem.done
                      ? 'border-[#e9edef] bg-[#f7f8fa] opacity-60 dark:border-[#2a3942] dark:bg-[#111b21]/60'
                      : 'border-[#e9edef] bg-white dark:border-[#2a3942] dark:bg-[#111b21]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void onToggleDone(rem.id, !rem.done)}
                    className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                      rem.done
                        ? 'border-[var(--wa-accent)] bg-[var(--wa-accent)] text-white'
                        : 'border-[#8696a0] text-transparent hover:border-[var(--wa-accent)]'
                    }`}
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onJumpToMessage(rem.chatJid, rem.messageId);
                      onClose();
                    }}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-xs font-semibold text-[#111b21] dark:text-[#e9edef]">
                      {chatName}
                    </div>
                    <p
                      className={`mt-0.5 line-clamp-2 text-xs text-[#3b4a54] dark:text-[#d1d7db] ${
                        rem.done ? 'line-through' : ''
                      }`}
                    >
                      {rem.text}
                    </p>
                    <div
                      className={`mt-1 text-[10px] font-medium ${
                        overdue ? 'text-[#d63649]' : 'text-[#667781] dark:text-[#8696a0]'
                      }`}
                    >
                      {overdue ? 'Due · ' : ''}
                      {new Date(rem.remindAt).toLocaleString()}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => void onDelete(rem.id)}
                    className="rounded-lg p-1.5 text-[#8696a0] hover:bg-[#f15c6d]/10 hover:text-[#d63649]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

const LABEL_COLORS = ['#1daa61', '#1c84ff', '#7c5cff', '#d9a441', '#e55370', '#00a884', '#f97316'];

export function LabelsModal({
  labels,
  onCreate,
  onDelete,
  onClose,
}: {
  labels: ChatLabel[];
  onCreate: (name: string, color: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(LABEL_COLORS[0]);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      await onCreate(name.trim(), color);
      setName('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-[400px] rounded-2xl border border-[#d1d7db] bg-white shadow-2xl dark:border-[#2a3942] dark:bg-[#202c33]">
        <div className="flex items-center justify-between border-b border-[#e9edef] px-5 py-4 dark:border-[#2a3942]">
          <div className="flex items-center gap-2">
            <FolderPlus className="h-5 w-5 text-[var(--wa-accent)]" />
            <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
              Custom Chat Lists
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#54656f] hover:bg-[#f0f2f5] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          <div className="space-y-2.5">
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={28}
                value={name}
                onChange={(e) => setName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void submit();
                }}
                placeholder="e.g. Work, Family, VIP"
                className="flex-1 rounded-xl border border-[#d1d7db] bg-[#f7f8fa] px-3 py-2 text-sm text-[#111b21] outline-none focus:border-[var(--wa-accent)] dark:border-[#3b4a54] dark:bg-[#111b21] dark:text-[#e9edef]"
              />
              <button
                type="button"
                disabled={busy || !name.trim()}
                onClick={() => void submit()}
                className="rounded-xl bg-[var(--wa-accent)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--wa-accent-hover)] disabled:opacity-40"
              >
                Add
              </button>
            </div>
            <div className="flex items-center gap-2">
              {LABEL_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  className={`h-6 w-6 rounded-full transition ${
                    color === c ? 'scale-110 ring-2 ring-[#111b21] ring-offset-2 dark:ring-white dark:ring-offset-[#202c33]' : ''
                  }`}
                  style={{ backgroundColor: c }}
                  aria-label={c}
                />
              ))}
            </div>
          </div>

          <div className="max-h-[240px] space-y-1.5 overflow-y-auto">
            {labels.length === 0 ? (
              <p className="py-5 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                Create folders to filter your chats quickly.
              </p>
            ) : (
              labels.map((lbl) => (
                <div
                  key={lbl.id}
                  className="flex items-center justify-between rounded-xl border border-[#e9edef] bg-[#f7f8fa] px-3 py-2 dark:border-[#2a3942] dark:bg-[#111b21]"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="h-3 w-3 rounded-full" style={{ backgroundColor: lbl.color }} />
                    <span className="text-sm font-medium text-[#111b21] dark:text-[#e9edef]">
                      {lbl.name}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void onDelete(lbl.id)}
                    className="rounded-lg p-1 text-[#8696a0] hover:bg-[#f15c6d]/10 hover:text-[#d63649]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export interface StagedMediaItem {
  id: string;
  name: string;
  mime: string;
  dataUrl: string;
  kind: 'image' | 'video' | 'document';
  caption: string;
}

export function MultiMediaComposerModal({
  items,
  onUpdateCaption,
  onRemove,
  onSendAll,
  onClose,
}: {
  items: StagedMediaItem[];
  onUpdateCaption: (id: string, caption: string) => void;
  onRemove: (id: string) => void;
  onSendAll: () => Promise<void>;
  onClose: () => void;
}) {
  const [selectedIdx, setSelectedIdx] = useState(0);
  const [sending, setSending] = useState(false);

  const safeIdx = Math.min(selectedIdx, Math.max(0, items.length - 1));
  const active = items[safeIdx];

  const handleSend = async () => {
    if (sending || items.length === 0) return;
    setSending(true);
    try {
      await onSendAll();
    } finally {
      setSending(false);
    }
  };

  if (!active) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md">
      <div className="flex max-h-[90vh] w-full max-w-[680px] flex-col overflow-hidden rounded-2xl bg-[#111b21] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
          <div className="flex items-center gap-2 text-[#e9edef]">
            <ImageIcon className="h-4 w-4 text-[var(--wa-accent)]" />
            <span className="text-sm font-medium">
              Send {items.length} file{items.length === 1 ? '' : 's'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#aebac1] hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex min-h-[260px] flex-1 items-center justify-center bg-[#0b141a] p-4">
          {active.kind === 'image' ? (
            <img
              src={active.dataUrl}
              alt={active.name}
              className="max-h-[46vh] rounded-xl object-contain"
            />
          ) : active.kind === 'video' ? (
            <video
              src={active.dataUrl}
              controls
              className="max-h-[46vh] rounded-xl"
            />
          ) : (
            <div className="rounded-2xl border border-white/10 bg-[#202c33] px-8 py-6 text-center text-[#e9edef]">
              <p className="text-sm font-semibold">{active.name}</p>
              <p className="mt-1 text-xs text-[#8696a0]">{active.mime || 'Document'}</p>
            </div>
          )}
        </div>

        <div className="space-y-3 border-t border-white/10 bg-[#182229] p-4">
          <input
            type="text"
            value={active.caption}
            onChange={(e) => onUpdateCaption(active.id, e.target.value)}
            placeholder="Add a caption for this item…"
            className="w-full rounded-xl bg-[#2a3942] px-4 py-2.5 text-sm text-[#e9edef] placeholder-[#8696a0] outline-none"
          />

          <div className="flex items-center justify-between gap-3">
            <div className="flex flex-1 items-center gap-2 overflow-x-auto py-1">
              {items.map((item, idx) => (
                <div key={item.id} className="relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setSelectedIdx(idx)}
                    className={`h-12 w-12 overflow-hidden rounded-lg border-2 ${
                      idx === safeIdx ? 'border-[var(--wa-accent)]' : 'border-transparent opacity-70'
                    }`}
                  >
                    {item.kind === 'image' ? (
                      <img src={item.dataUrl} alt={item.name} className="h-full w-full object-cover" />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center bg-[#2a3942] text-[10px] text-[#e9edef]">
                        {item.kind === 'video' ? 'VID' : 'DOC'}
                      </div>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemove(item.id)}
                    className="absolute -right-1.5 -top-1.5 rounded-full bg-black/80 p-0.5 text-white hover:bg-[#d63649]"
                    aria-label="Remove item"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSend()}
              className="inline-flex shrink-0 items-center gap-2 rounded-full bg-[var(--wa-accent)] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[var(--wa-accent-hover)] disabled:opacity-50"
            >
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send {items.length > 1 ? `(${items.length})` : ''}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function SummaryModal({
  chatName,
  loading,
  error,
  data,
  onClose,
}: {
  chatName: string;
  loading: boolean;
  error: string | null;
  data: { summary: string; keyPoints: string[]; actionItems: string[] } | null;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="flex max-h-[84vh] w-full max-w-[480px] flex-col overflow-hidden rounded-2xl border border-[#d1d7db] bg-white shadow-2xl dark:border-[#2a3942] dark:bg-[#202c33]">
        <div className="flex items-center justify-between border-b border-[#e9edef] px-5 py-4 dark:border-[#2a3942]">
          <div className="flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-[var(--wa-accent)]" />
            <div>
              <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
                Chat Summary
              </h3>
              <p className="text-[11px] text-[#667781] dark:text-[#8696a0]">{chatName}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#54656f] hover:bg-[#f0f2f5] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto p-5">
          {loading ? (
            <div className="flex flex-col items-center justify-center gap-3 py-10">
              <Loader2 className="h-7 w-7 animate-spin text-[var(--wa-accent)]" />
              <p className="text-sm text-[#54656f] dark:text-[#aebac1]">
                Summarizing recent messages…
              </p>
            </div>
          ) : error ? (
            <div className="rounded-xl bg-[#f15c6d]/10 p-4 text-sm text-[#d63649] dark:text-[#ff8594]">
              {error}
            </div>
          ) : data ? (
            <>
              <div className="rounded-xl border border-[#e9edef] bg-[#f7f8fa] p-4 text-sm leading-relaxed text-[#111b21] dark:border-[#2a3942] dark:bg-[#111b21] dark:text-[#e9edef]">
                {data.summary}
              </div>

              {data.keyPoints.length > 0 && (
                <div>
                  <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#667781] dark:text-[#8696a0]">
                    Key Points
                  </h4>
                  <ul className="space-y-1.5">
                    {data.keyPoints.map((pt, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-sm text-[#3b4a54] dark:text-[#d1d7db]"
                      >
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--wa-accent)]" />
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {data.actionItems.length > 0 && (
                <div>
                  <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[#667781] dark:text-[#8696a0]">
                    Action Items
                  </h4>
                  <ul className="space-y-1.5">
                    {data.actionItems.map((item, i) => (
                      <li
                        key={i}
                        className="flex items-start gap-2 text-sm text-[#3b4a54] dark:text-[#d1d7db]"
                      >
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--wa-accent)]" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
