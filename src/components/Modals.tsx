import { useEffect, useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Forward,
  ImageOff,
  ImagePlus,
  Loader2,
  MapPin,
  Mic,
  MicOff,
  PhoneOff,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type {
  ChatMessage,
  ChatSummary,
  ContactRecord,
  MeProfile,
  PrivacySettings,
  SearchMessageHit,
  StatusItem,
} from '../../shared/types.ts';
import {
  downloadMediaUrl,
  fileToBase64,
  formatChatListTime,
  formatDuration,
  formatTime,
  isSafeUrl,
} from '../lib/format.ts';
import {
  THEME_PRESETS,
  WALLPAPER_PRESETS,
  type AppAppearance,
  type ThemePresetId,
} from '../lib/theme.ts';
import { Avatar } from './Avatar.tsx';

function ModalShell({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-white dark:bg-[#111b21] shadow-2xl animate-msg-in">
        <header className="flex items-center justify-between border-b border-[#e9edef] dark:border-[#222e35] px-5 py-4">
          <h2 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] dark:text-[#aebac1] hover:bg-[#f0f2f5] dark:hover:bg-[#202c33]"
            aria-label="Close modal"
          >
            <X size={18} />
          </button>
        </header>
        <div className="max-h-[75vh] overflow-y-auto wa-scroll p-5">{children}</div>
      </div>
    </div>
  );
}

function contactDisplayName(c: ContactRecord): string {
  return c.name || c.verifiedName || c.notify || c.phone || 'WhatsApp Contact';
}

export function NewChatModal({
  contacts,
  onClose,
  onStartByPhone,
  onSelectJid,
}: {
  contacts: ContactRecord[];
  onClose: () => void;
  onStartByPhone: (
    phone: string
  ) => Promise<{ exists: boolean; chat: ChatSummary | null; phone: string }>;
  onSelectJid: (jid: string) => void;
}) {
  const [phone, setPhone] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await onStartByPhone(phone);
      if (!res.exists || !res.chat) {
        setError(`${res.phone} is not registered on WhatsApp.`);
        return;
      }
      onSelectJid(res.chat.jid);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lookup failed.');
    } finally {
      setLoading(false);
    }
  };

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts
      .filter((c) => !c.jid.endsWith('@g.us') && !c.jid.endsWith('@newsletter') && c.jid !== 'status@broadcast')
      .filter((c) => {
        if (!q) return true;
        return (
          contactDisplayName(c).toLowerCase().includes(q) ||
          (c.phone ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => contactDisplayName(a).localeCompare(contactDisplayName(b)))
      .slice(0, 60);
  }, [contacts, search]);

  return (
    <ModalShell title="New chat" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-2.5">
        <label className="block text-xs font-medium text-[#54656f] dark:text-[#8696a0]">
          Start chat by phone number (with country code)
        </label>
        <div className="flex gap-2">
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="e.g. 254712345678"
            className="flex-1 rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#202c33] px-3.5 py-2 text-sm font-mono tabular-nums text-[#111b21] dark:text-[#e9edef] focus:border-[#008069] dark:focus:border-[#00a884] focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading || !phone.trim()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#008069] hover:bg-[#006b58] dark:bg-[#00a884] dark:hover:bg-[#029676] px-4 py-2 text-sm font-medium text-white disabled:opacity-60 whitespace-nowrap"
          >
            {loading && <Loader2 size={14} className="animate-spin" />}
            <span>Open</span>
          </button>
        </div>
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
      </form>

      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-xs font-medium text-[#667781] dark:text-[#8696a0]">
            Contacts ({contacts.length})
          </p>
        </div>
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-[#f0f2f5] dark:bg-[#202c33] px-3 py-1.5">
          <Search size={14} className="text-[#667781]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter synced contacts"
            className="w-full bg-transparent text-xs focus:outline-none"
          />
        </div>
        <div className="divide-y divide-[#f0f2f5] dark:divide-[#202c33]">
          {filteredContacts.map((c) => {
            const display = contactDisplayName(c);
            return (
              <button
                key={c.jid}
                type="button"
                onClick={() => {
                  onSelectJid(c.jid);
                  onClose();
                }}
                className="flex w-full items-center gap-3 py-2.5 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#202c33] px-2 rounded-lg"
              >
                <Avatar jid={c.jid} name={display} url={c.avatarUrl} size="sm" />
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#111b21] dark:text-[#e9edef]">
                    {display}
                  </p>
                  {c.phone && (
                    <p className="truncate text-xs font-mono tabular-nums text-[#667781] dark:text-[#8696a0]">
                      {c.phone}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </ModalShell>
  );
}

export function NewGroupModal({
  contacts,
  onClose,
  onCreate,
}: {
  contacts: ContactRecord[];
  onClose: () => void;
  onCreate: (subject: string, participants: string[]) => Promise<void>;
}) {
  const [subject, setSubject] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (jid: string) => {
    setSelected((prev) =>
      prev.includes(jid) ? prev.filter((x) => x !== jid) : [...prev, jid]
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await onCreate(subject, selected);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create group.');
    } finally {
      setLoading(false);
    }
  };

  const validContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts
      .filter((c) => !c.jid.endsWith('@g.us') && !c.jid.endsWith('@newsletter') && c.jid !== 'status@broadcast')
      .filter((c) => {
        if (!q) return true;
        return (
          contactDisplayName(c).toLowerCase().includes(q) ||
          (c.phone ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => contactDisplayName(a).localeCompare(contactDisplayName(b)))
      .slice(0, 80);
  }, [contacts, search]);

  return (
    <ModalShell title="New group" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-[#54656f] dark:text-[#8696a0] mb-1.5">
            Group name
          </label>
          <input
            type="text"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            placeholder="Weekend plans"
            className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#202c33] px-3.5 py-2 text-sm text-[#111b21] dark:text-[#e9edef] focus:border-[#008069] dark:focus:border-[#00a884] focus:outline-none"
          />
        </div>

        <div>
          <p className="mb-2 text-xs font-medium text-[#54656f] dark:text-[#8696a0]">
            Select participants ({selected.length})
          </p>
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search contacts…"
            className="mb-2 w-full rounded-lg bg-[#f0f2f5] dark:bg-[#202c33] px-3 py-1.5 text-xs focus:outline-none"
          />
          <div className="max-h-56 overflow-y-auto wa-scroll divide-y divide-[#f0f2f5] dark:divide-[#202c33] rounded-lg border border-[#e9edef] dark:border-[#222e35]">
            {validContacts.length === 0 ? (
              <p className="p-4 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                No matching contacts.
              </p>
            ) : (
              validContacts.map((c) => {
                const name = contactDisplayName(c);
                const checked = selected.includes(c.jid);
                return (
                  <label
                    key={c.jid}
                    className="flex cursor-pointer items-center gap-3 px-3 py-2.5 hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(c.jid)}
                      className="h-4 w-4 accent-[#008069]"
                    />
                    <Avatar jid={c.jid} name={name} size="xs" />
                    <span className="truncate text-sm text-[#111b21] dark:text-[#e9edef]">
                      {name}
                    </span>
                  </label>
                );
              })
            )}
          </div>
        </div>

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={loading || !subject.trim() || selected.length === 0}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] hover:bg-[#006b58] dark:bg-[#00a884] dark:hover:bg-[#029676] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {loading && <Loader2 size={14} className="animate-spin" />}
          <span>Create group</span>
        </button>
      </form>
    </ModalShell>
  );
}

export function ForwardModal({
  chats,
  count,
  onClose,
  onConfirm,
}: {
  chats: ChatSummary[];
  count: number;
  onClose: () => void;
  onConfirm: (targetJids: string[]) => Promise<void>;
}) {
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [sending, setSending] = useState(false);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return chats
      .filter((c) => !c.isBroadcast)
      .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.phone ?? '').includes(q))
      .slice(0, 60);
  }, [chats, search]);

  const toggle = (jid: string) =>
    setSelected((prev) => (prev.includes(jid) ? prev.filter((x) => x !== jid) : [...prev, jid]));

  return (
    <ModalShell title={`Forward ${count} message${count === 1 ? '' : 's'} to…`} onClose={onClose}>
      <div className="space-y-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search chats…"
          className="w-full rounded-lg bg-[#f0f2f5] dark:bg-[#202c33] px-3.5 py-2 text-sm focus:outline-none"
        />
        <div className="max-h-64 overflow-y-auto wa-scroll divide-y divide-[#f0f2f5] dark:divide-[#202c33]">
          {list.map((ch) => (
            <label
              key={ch.jid}
              className="flex cursor-pointer items-center gap-3 py-2.5 px-2 rounded-lg hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
            >
              <input
                type="checkbox"
                checked={selected.includes(ch.jid)}
                onChange={() => toggle(ch.jid)}
                className="h-4 w-4 accent-[#008069]"
              />
              <Avatar jid={ch.jid} name={ch.name} url={ch.avatarUrl} isGroup={ch.isGroup} size="sm" />
              <span className="truncate text-sm text-[#111b21] dark:text-[#e9edef]">{ch.name}</span>
            </label>
          ))}
        </div>
        <button
          type="button"
          disabled={sending || selected.length === 0}
          onClick={() => {
            setSending(true);
            void onConfirm(selected).finally(() => {
              setSending(false);
              onClose();
            });
          }}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] dark:bg-[#00a884] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {sending && <Loader2 size={14} className="animate-spin" />}
          <span>Forward to {selected.length || ''}</span>
        </button>
      </div>
    </ModalShell>
  );
}

export function LocationModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (lat: number, lng: number, name: string) => Promise<void>;
}) {
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [name, setName] = useState('');
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const handleUseGps = () => {
    setError(null);
    if (!navigator.geolocation) {
      setError('Geolocation is not supported in this browser.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLat(pos.coords.latitude.toFixed(6));
        setLng(pos.coords.longitude.toFixed(6));
        if (!name) setName('Current location');
        setLocating(false);
      },
      () => {
        setError('Could not retrieve location. Enter coordinates manually.');
        setLocating(false);
      }
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const la = Number(lat);
    const lo = Number(lng);
    if (!Number.isFinite(la) || !Number.isFinite(lo)) {
      setError('Enter valid latitude and longitude values.');
      return;
    }
    setSending(true);
    try {
      await onSubmit(la, lo, name.trim() || 'Shared location');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send location.');
    } finally {
      setSending(false);
    }
  };

  return (
    <ModalShell title="Share location" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <button
          type="button"
          onClick={handleUseGps}
          disabled={locating}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#008069] dark:border-[#00a884] px-4 py-2.5 text-sm font-medium text-[#008069] dark:text-[#00a884] hover:bg-[#008069]/10"
        >
          {locating ? <Loader2 size={15} className="animate-spin" /> : <MapPin size={15} />}
          <span>Use my current location</span>
        </button>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-[#54656f] dark:text-[#8696a0] mb-1">
              Latitude
            </label>
            <input
              type="text"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              placeholder="-1.2921"
              className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-transparent px-3 py-2 text-sm font-mono tabular-nums focus:outline-none focus:border-[#008069]"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#54656f] dark:text-[#8696a0] mb-1">
              Longitude
            </label>
            <input
              type="text"
              value={lng}
              onChange={(e) => setLng(e.target.value)}
              placeholder="36.8219"
              className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-transparent px-3 py-2 text-sm font-mono tabular-nums focus:outline-none focus:border-[#008069]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-[#54656f] dark:text-[#8696a0] mb-1">
            Place name (optional)
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Meeting spot"
            className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-transparent px-3 py-2 text-sm focus:outline-none focus:border-[#008069]"
          />
        </div>

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={sending || !lat || !lng}
          className="w-full rounded-lg bg-[#008069] dark:bg-[#00a884] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          Send location
        </button>
      </form>
    </ModalShell>
  );
}

export function ContactPickerModal({
  contacts,
  onClose,
  onSubmit,
}: {
  contacts: ContactRecord[];
  onClose: () => void;
  onSubmit: (name: string, phone: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [search, setSearch] = useState('');
  const [sending, setSending] = useState(false);

  const list = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts
      .filter((c) => Boolean(c.phone))
      .filter((c) => !q || contactDisplayName(c).toLowerCase().includes(q) || (c.phone ?? '').includes(q))
      .slice(0, 30);
  }, [contacts, search]);

  return (
    <ModalShell title="Share contact card" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || !phone.trim()) return;
          setSending(true);
          void onSubmit(name.trim(), phone.trim()).finally(() => {
            setSending(false);
            onClose();
          });
        }}
        className="space-y-3"
      >
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Contact name"
          className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-transparent px-3.5 py-2 text-sm focus:outline-none focus:border-[#008069]"
        />
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="Phone number (e.g. +254712345678)"
          className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-transparent px-3.5 py-2 text-sm font-mono tabular-nums focus:outline-none focus:border-[#008069]"
        />
        <button
          type="submit"
          disabled={sending || !name.trim() || !phone.trim()}
          className="w-full rounded-lg bg-[#008069] dark:bg-[#00a884] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
        >
          Send contact
        </button>
      </form>

      {contacts.length > 0 && (
        <div className="mt-5">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pick from contacts…"
            className="mb-2 w-full rounded-lg bg-[#f0f2f5] dark:bg-[#202c33] px-3 py-1.5 text-xs focus:outline-none"
          />
          <div className="max-h-48 overflow-y-auto wa-scroll divide-y divide-[#f0f2f5] dark:divide-[#202c33]">
            {list.map((c) => {
              const label = contactDisplayName(c);
              return (
                <button
                  key={c.jid}
                  type="button"
                  onClick={() => {
                    setName(label);
                    setPhone(c.phone || '');
                  }}
                  className="flex w-full items-center gap-3 py-2 px-1 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#202c33] rounded"
                >
                  <Avatar jid={c.jid} name={label} size="xs" />
                  <div className="min-w-0">
                    <p className="truncate text-sm">{label}</p>
                    <p className="text-xs font-mono tabular-nums text-[#667781]">{c.phone}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </ModalShell>
  );
}

export function StarredMessagesModal({
  onClose,
  onLoad,
  onJump,
}: {
  onClose: () => void;
  onLoad: () => Promise<SearchMessageHit[]>;
  onJump: (chatJid: string, msgId: string) => void;
}) {
  const [hits, setHits] = useState<SearchMessageHit[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void onLoad()
      .then(setHits)
      .finally(() => setLoading(false));
  }, [onLoad]);

  return (
    <ModalShell title="Starred messages" onClose={onClose}>
      {loading ? (
        <div className="flex justify-center py-10">
          <Loader2 size={22} className="animate-spin text-[#008069]" />
        </div>
      ) : hits.length === 0 ? (
        <p className="py-10 text-center text-sm text-[#667781] dark:text-[#8696a0]">
          No starred messages yet. Star any message to save it here.
        </p>
      ) : (
        <div className="divide-y divide-[#f0f2f5] dark:divide-[#202c33]">
          {hits.map((h) => (
            <button
              key={`${h.message.chatJid}-${h.message.id}`}
              type="button"
              onClick={() => {
                onJump(h.message.chatJid, h.message.id);
                onClose();
              }}
              className="flex w-full flex-col gap-1 py-3 px-2 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#202c33] rounded-lg"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#008069] dark:text-[#00a884]">
                  {h.chatName}
                </span>
                <span className="text-[11px] tabular-nums text-[#667781]">
                  {formatChatListTime(h.message.timestamp)}
                </span>
              </div>
              <p className="text-sm text-[#111b21] dark:text-[#e9edef] line-clamp-2">
                {h.message.text || h.message.kind}
              </p>
            </button>
          ))}
        </div>
      )}
    </ModalShell>
  );
}

export function JoinGroupModal({
  onClose,
  onJoin,
}: {
  onClose: () => void;
  onJoin: (invite: string) => Promise<void>;
}) {
  const [invite, setInvite] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <ModalShell title="Join group by invite link" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          setLoading(true);
          void onJoin(invite)
            .then(onClose)
            .catch((err) => setError(err instanceof Error ? err.message : 'Failed to join group.'))
            .finally(() => setLoading(false));
        }}
        className="space-y-4"
      >
        <input
          type="text"
          value={invite}
          onChange={(e) => setInvite(e.target.value)}
          placeholder="https://chat.whatsapp.com/..."
          className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-transparent px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:border-[#008069]"
        />
        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}
        <button
          type="submit"
          disabled={loading || !invite.trim()}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] dark:bg-[#00a884] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {loading && <Loader2 size={14} className="animate-spin" />}
          <span>Join group</span>
        </button>
      </form>
    </ModalShell>
  );
}

const PRIVACY_LABELS: Array<{
  key: keyof PrivacySettings;
  label: string;
  options: Array<{ value: string; label: string }>;
}> = [
  {
    key: 'last',
    label: 'Last seen',
    options: [
      { value: 'all', label: 'Everyone' },
      { value: 'contacts', label: 'My contacts' },
      { value: 'none', label: 'Nobody' },
    ],
  },
  {
    key: 'online',
    label: 'Online status',
    options: [
      { value: 'all', label: 'Everyone' },
      { value: 'match_last_seen', label: 'Same as last seen' },
    ],
  },
  {
    key: 'profile',
    label: 'Profile photo',
    options: [
      { value: 'all', label: 'Everyone' },
      { value: 'contacts', label: 'My contacts' },
      { value: 'none', label: 'Nobody' },
    ],
  },
  {
    key: 'status',
    label: 'About / Status',
    options: [
      { value: 'all', label: 'Everyone' },
      { value: 'contacts', label: 'My contacts' },
      { value: 'none', label: 'Nobody' },
    ],
  },
  {
    key: 'readreceipts',
    label: 'Read receipts',
    options: [
      { value: 'all', label: 'On' },
      { value: 'none', label: 'Off' },
    ],
  },
  {
    key: 'groupadd',
    label: 'Who can add me to groups',
    options: [
      { value: 'all', label: 'Everyone' },
      { value: 'contacts', label: 'My contacts' },
      { value: 'contact_blacklist', label: 'My contacts except…' },
    ],
  },
];

export function PrivacyModal({
  onClose,
  onLoad,
  onUpdate,
}: {
  onClose: () => void;
  onLoad: () => Promise<PrivacySettings>;
  onUpdate: (key: keyof PrivacySettings, value: string) => Promise<PrivacySettings>;
}) {
  const [settings, setSettings] = useState<PrivacySettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void onLoad()
      .then(setSettings)
      .catch((err) => setError(err instanceof Error ? err.message : 'Could not load privacy settings.'));
  }, [onLoad]);

  return (
    <ModalShell title="Privacy settings" onClose={onClose}>
      {error && <p className="text-xs text-red-600 mb-3">{error}</p>}
      {!settings ? (
        <div className="flex justify-center py-8">
          <Loader2 size={22} className="animate-spin text-[#008069]" />
        </div>
      ) : (
        <div className="space-y-4">
          {PRIVACY_LABELS.map((item) => (
            <div key={item.key} className="flex items-center justify-between gap-4">
              <span className="text-sm text-[#111b21] dark:text-[#e9edef]">{item.label}</span>
              <select
                value={settings[item.key]}
                onChange={(e) => {
                  const val = e.target.value;
                  void onUpdate(item.key, val)
                    .then(setSettings)
                    .catch((err) => setError(err instanceof Error ? err.message : 'Update failed.'));
                }}
                className="rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#202c33] px-2.5 py-1.5 text-xs focus:outline-none"
              >
                {item.options.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      )}
    </ModalShell>
  );
}

export function BlockedContactsModal({
  blockedJids,
  contacts,
  onClose,
  onUnblock,
}: {
  blockedJids: string[];
  contacts: Record<string, ContactRecord>;
  onClose: () => void;
  onUnblock: (jid: string) => Promise<void>;
}) {
  return (
    <ModalShell title="Blocked contacts" onClose={onClose}>
      {blockedJids.length === 0 ? (
        <p className="py-10 text-center text-sm text-[#667781] dark:text-[#8696a0]">
          No blocked contacts.
        </p>
      ) : (
        <div className="divide-y divide-[#f0f2f5] dark:divide-[#202c33]">
          {blockedJids.map((jid) => {
            const c = contacts[jid];
            const name = c ? contactDisplayName(c) : jid.split('@')[0];
            return (
              <div key={jid} className="flex items-center justify-between gap-3 py-2.5">
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar jid={jid} name={name} size="sm" />
                  <span className="truncate text-sm text-[#111b21] dark:text-[#e9edef]">{name}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void onUnblock(jid)}
                  className="shrink-0 rounded-lg border border-[#d1d7db] dark:border-[#374248] px-3 py-1 text-xs font-medium text-[#008069] dark:text-[#00a884]"
                >
                  Unblock
                </button>
              </div>
            );
          })}
        </div>
      )}
    </ModalShell>
  );
}

export function MessageInfoModal({
  message,
  onClose,
}: {
  message: ChatMessage;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  return (
    <ModalShell title="Message info" onClose={onClose}>
      <div className="space-y-4 text-sm">
        <div className="rounded-lg bg-[#f5f6f6] dark:bg-[#202c33] p-3 text-[#111b21] dark:text-[#e9edef]">
          <p className="whitespace-pre-wrap break-words">{message.text || message.kind}</p>
        </div>

        <dl className="space-y-2 text-xs">
          <div className="flex justify-between gap-3">
            <dt className="text-[#667781]">Sender</dt>
            <dd className="font-medium text-[#111b21] dark:text-[#e9edef]">
              {message.fromMe ? 'You' : message.senderName}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-[#667781]">Status</dt>
            <dd className="capitalize font-medium text-[#008069] dark:text-[#00a884]">
              {message.ack}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-[#667781]">Sent</dt>
            <dd className="font-mono tabular-nums text-[#111b21] dark:text-[#e9edef]">
              {new Date(message.timestamp).toLocaleString()}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-[#667781]">Type</dt>
            <dd className="capitalize text-[#111b21] dark:text-[#e9edef]">{message.kind}</dd>
          </div>
        </dl>

        {message.text && (
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard.writeText(message.text).then(() => {
                setCopied(true);
                window.setTimeout(() => setCopied(false), 1500);
              });
            }}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-[#d1d7db] dark:border-[#374248] py-2 text-xs font-medium text-[#111b21] dark:text-[#e9edef]"
          >
            {copied ? <Check size={14} className="text-[#00a884]" /> : <Copy size={14} />}
            <span>{copied ? 'Copied text' : 'Copy text'}</span>
          </button>
        )}
      </div>
    </ModalShell>
  );
}

export function CreatePollModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (question: string, options: string[], allowMultiple: boolean) => Promise<void>;
}) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = options.map((o) => o.trim()).filter(Boolean);
    if (!question.trim() || cleaned.length < 2) {
      setError('Enter a question and at least two options.');
      return;
    }
    setLoading(true);
    try {
      await onSubmit(question.trim(), cleaned, allowMultiple);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send poll.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell title="Create poll" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-[#54656f] dark:text-[#8696a0] mb-1.5">
            Question
          </label>
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask a question"
            className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#202c33] px-3.5 py-2 text-sm text-[#111b21] dark:text-[#e9edef] focus:border-[#008069] dark:focus:border-[#00a884] focus:outline-none"
          />
        </div>

        <div className="space-y-2">
          <p className="text-xs font-medium text-[#54656f] dark:text-[#8696a0]">Options</p>
          {options.map((opt, idx) => (
            <div key={idx} className="flex items-center gap-2">
              <input
                type="text"
                value={opt}
                onChange={(e) => {
                  const next = [...options];
                  next[idx] = e.target.value;
                  setOptions(next);
                }}
                placeholder={`Option ${idx + 1}`}
                className="flex-1 rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#202c33] px-3.5 py-2 text-sm text-[#111b21] dark:text-[#e9edef] focus:border-[#008069] dark:focus:border-[#00a884] focus:outline-none"
              />
              {options.length > 2 && (
                <button
                  type="button"
                  onClick={() => setOptions(options.filter((_, i) => i !== idx))}
                  className="rounded-lg p-2 text-[#667781] hover:text-red-500"
                  aria-label="Remove option"
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
          {options.length < 8 && (
            <button
              type="button"
              onClick={() => setOptions([...options, ''])}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#008069] dark:text-[#00a884] hover:underline"
            >
              <Plus size={14} />
              <span>Add option</span>
            </button>
          )}
        </div>

        <label className="flex items-center gap-2.5 text-sm text-[#111b21] dark:text-[#e9edef]">
          <input
            type="checkbox"
            checked={allowMultiple}
            onChange={(e) => setAllowMultiple(e.target.checked)}
            className="h-4 w-4 accent-[#008069]"
          />
          <span>Allow multiple answers</span>
        </label>

        {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

        <button
          type="submit"
          disabled={loading}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] hover:bg-[#006b58] dark:bg-[#00a884] dark:hover:bg-[#029676] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {loading && <Loader2 size={14} className="animate-spin" />}
          <span>Send poll</span>
        </button>
      </form>
    </ModalShell>
  );
}

const STATUS_COLORS = ['#008069', '#0f766e', '#1d4ed8', '#7c2d12', '#4c1d95', '#1e293b'];

export function PostStatusModal({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (payload: {
    kind: 'text' | 'image';
    text: string;
    backgroundColor: string;
    mediaBase64?: string;
    mimetype?: string;
  }) => Promise<void>;
}) {
  const [text, setText] = useState('');
  const [bg, setBg] = useState(STATUS_COLORS[0]);
  const [image, setImage] = useState<{ base64: string; mime: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const handleImage = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const base64 = await fileToBase64(file);
    setImage({ base64, mime: file.type });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim() && !image) return;
    setLoading(true);
    try {
      await onSubmit({
        kind: image ? 'image' : 'text',
        text: text.trim(),
        backgroundColor: bg,
        mediaBase64: image?.base64,
        mimetype: image?.mime,
      });
      onClose();
    } finally {
      setLoading(false);
    }
  };

  return (
    <ModalShell title="Add status update" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div
          className="flex h-44 flex-col items-center justify-center rounded-xl p-4 text-center text-white overflow-hidden"
          style={{ backgroundColor: image ? '#111b21' : bg }}
        >
          {image ? (
            <img src={image.base64} alt="Status preview" className="h-full w-full object-contain" />
          ) : (
            <p className="text-lg font-medium leading-snug break-words max-w-xs">
              {text || 'Type a status…'}
            </p>
          )}
        </div>

        <textarea
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={image ? 'Add a caption…' : 'Type a status'}
          className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#202c33] px-3.5 py-2 text-sm text-[#111b21] dark:text-[#e9edef] focus:outline-none"
        />

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {STATUS_COLORS.map((color) => (
              <button
                key={color}
                type="button"
                onClick={() => {
                  setImage(null);
                  setBg(color);
                }}
                className={`h-6 w-6 rounded-full transition-transform ${
                  !image && bg === color ? 'ring-2 ring-offset-2 ring-[#008069] scale-110' : ''
                }`}
                style={{ backgroundColor: color }}
                aria-label={`Use color ${color}`}
              />
            ))}
          </div>

          <label className="cursor-pointer rounded-lg border border-[#d1d7db] dark:border-[#374248] px-3 py-1.5 text-xs font-medium text-[#111b21] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#202c33]">
            <span>Pick image</span>
            <input type="file" accept="image/*" className="hidden" onChange={(e) => void handleImage(e)} />
          </label>
        </div>

        <button
          type="submit"
          disabled={loading || (!text.trim() && !image)}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] hover:bg-[#006b58] dark:bg-[#00a884] dark:hover:bg-[#029676] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {loading && <Loader2 size={14} className="animate-spin" />}
          <span>Publish status</span>
        </button>
      </form>
    </ModalShell>
  );
}

export function ProfileModal({
  me,
  onClose,
  onSave,
  onUploadPhoto,
  onRemovePhoto,
}: {
  me: MeProfile | null;
  onClose: () => void;
  onSave: (payload: { name?: string; about?: string }) => Promise<unknown>;
  onUploadPhoto: (base64: string) => Promise<unknown>;
  onRemovePhoto: () => Promise<unknown>;
}) {
  const [name, setName] = useState(me?.name || '');
  const [about, setAbout] = useState(me?.about || '');
  const [saving, setSaving] = useState(false);

  const handlePhoto = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSaving(true);
    try {
      const base64 = await fileToBase64(file);
      await onUploadPhoto(base64);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onSave({ name, about });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalShell title="Profile" onClose={onClose}>
      <div className="flex flex-col items-center pb-5">
        <div className="relative">
          <Avatar jid={me?.jid || 'me'} name={me?.name || 'You'} url={me?.avatarUrl} size="xl" />
          <label className="absolute bottom-0 right-0 flex h-9 w-9 cursor-pointer items-center justify-center rounded-full bg-[#008069] dark:bg-[#00a884] text-white shadow-md hover:opacity-90">
            <Camera size={16} />
            <input type="file" accept="image/*" className="hidden" onChange={(e) => void handlePhoto(e)} />
          </label>
        </div>
        {me?.avatarUrl && (
          <button
            type="button"
            onClick={() => void onRemovePhoto()}
            className="mt-2 text-xs text-red-500 hover:underline"
          >
            Remove photo
          </button>
        )}
        {me?.phone && (
          <p className="mt-2 font-mono text-xs tabular-nums text-[#667781] dark:text-[#8696a0]">
            {me.phone}
          </p>
        )}
      </div>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-[#54656f] dark:text-[#8696a0] mb-1">
            Your name
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#202c33] px-3.5 py-2 text-sm text-[#111b21] dark:text-[#e9edef] focus:outline-none focus:border-[#008069]"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-[#54656f] dark:text-[#8696a0] mb-1">
            About
          </label>
          <input
            type="text"
            value={about}
            onChange={(e) => setAbout(e.target.value)}
            className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#202c33] px-3.5 py-2 text-sm text-[#111b21] dark:text-[#e9edef] focus:outline-none focus:border-[#008069]"
          />
        </div>
        <button
          type="submit"
          disabled={saving}
          className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] hover:bg-[#006b58] dark:bg-[#00a884] dark:hover:bg-[#029676] px-4 py-2.5 text-sm font-medium text-white disabled:opacity-60"
        >
          {saving && <Loader2 size={14} className="animate-spin" />}
          <span>Save profile</span>
        </button>
      </form>
    </ModalShell>
  );
}

export function StatusViewer({ item, onClose }: { item: StatusItem; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ backgroundColor: item.backgroundColor || '#0b141a' }}
    >
      <div className="absolute left-6 right-6 top-6 flex items-center justify-between text-white">
        <div className="flex items-center gap-3">
          <Avatar jid={item.authorJid} name={item.authorName} size="sm" />
          <div>
            <p className="text-sm font-semibold">{item.authorName}</p>
            <p className="text-xs text-white/75 tabular-nums">{formatTime(item.timestamp)}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 transition-colors"
          aria-label="Close status"
        >
          <X size={20} />
        </button>
      </div>

      {item.kind === 'image' && item.mediaUrl ? (
        <div className="flex max-h-[75vh] max-w-2xl flex-col items-center gap-4">
          <img
            src={item.mediaUrl}
            alt={item.text || 'Status'}
            className="max-h-[65vh] rounded-lg object-contain"
          />
          {item.text && <p className="text-center text-base text-white">{item.text}</p>}
        </div>
      ) : (
        <p className="max-w-xl text-center text-2xl sm:text-3xl font-medium leading-relaxed text-white">
          {item.text}
        </p>
      )}
    </div>
  );
}

export function MediaLightbox({
  message,
  mediaList = [],
  onSelectMessage,
  onClose,
  onForward,
}: {
  message: ChatMessage;
  mediaList?: ChatMessage[];
  onSelectMessage?: (msg: ChatMessage) => void;
  onClose: () => void;
  onForward?: (msg: ChatMessage) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  const currentIdx = useMemo(
    () => mediaList.findIndex((m) => m.id === message.id),
    [mediaList, message.id]
  );
  const hasPrev = currentIdx > 0 && Boolean(onSelectMessage);
  const hasNext = currentIdx >= 0 && currentIdx < mediaList.length - 1 && Boolean(onSelectMessage);

  const [autoRetryDone, setAutoRetryDone] = useState(0);
  const [thumbFailed, setThumbFailed] = useState(false);

  useEffect(() => {
    setLoading(true);
    setFailed(false);
    setRetryCount(0);
    setAutoRetryDone(0);
    setThumbFailed(false);
    setZoomed(false);
  }, [message.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft' && hasPrev && onSelectMessage) {
        onSelectMessage(mediaList[currentIdx - 1]);
      } else if (e.key === 'ArrowRight' && hasNext && onSelectMessage) {
        onSelectMessage(mediaList[currentIdx + 1]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentIdx, hasNext, hasPrev, mediaList, onClose, onSelectMessage]);

  const rawSrc = message.media?.url || `/api/media/${encodeURIComponent(message.id)}`;
  const baseSrc = isSafeUrl(rawSrc) ? rawSrc : `/api/media/${encodeURIComponent(message.id)}`;
  const src = retryCount > 0 ? `${baseSrc}${baseSrc.includes('?') ? '&' : '?'}r=${retryCount}` : baseSrc;
  const safeThumbSrc =
    message.media?.thumbUrl && isSafeUrl(message.media.thumbUrl) && !thumbFailed
      ? message.media.thumbUrl
      : null;
  const isSticker = message.kind === 'sticker';

  const handleLoadError = () => {
    if (autoRetryDone < 1) {
      setAutoRetryDone(1);
      window.setTimeout(() => {
        setFailed(false);
        setLoading(true);
        setRetryCount((n) => n + 1);
      }, 1500);
      return;
    }
    setLoading(false);
    setFailed(true);
  };
  const ext = isSticker ? 'webp' : message.kind === 'video' ? 'mp4' : 'jpg';
  const downloadName =
    message.media?.fileName || `${isSticker ? 'sticker' : message.kind}_${message.id.slice(0, 8)}.${ext}`;

  const handleDownload = async () => {
    if (downloading) return;
    setDownloading(true);
    try {
      const ok = await downloadMediaUrl(baseSrc, downloadName, message.media?.mimetype);
      if (ok) {
        setDownloaded(true);
        window.setTimeout(() => setDownloaded(false), 1800);
      }
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-black/94 p-4 select-none"
      onClick={onClose}
    >
      {/* Top Bar */}
      <div
        className="fixed top-0 left-0 right-0 z-10 flex items-center justify-between px-5 py-4 bg-gradient-to-b from-black/85 to-transparent"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="min-w-0 text-white">
          <p className="truncate text-sm font-semibold">
            {message.fromMe ? 'You' : message.senderName}
          </p>
          <p className="text-[11px] text-white/65 tabular-nums">
            {isSticker ? 'Sticker · ' : message.kind === 'video' ? 'Video · ' : 'Photo · '}
            {formatChatListTime(message.timestamp)} {formatTime(message.timestamp)}
            {mediaList.length > 1 && currentIdx >= 0
              ? ` · ${currentIdx + 1} / ${mediaList.length}`
              : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {!isSticker && message.kind === 'image' && !failed && (
            <button
              type="button"
              onClick={() => setZoomed((z) => !z)}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
              title={zoomed ? 'Reset zoom' : 'Zoom in'}
              aria-label={zoomed ? 'Reset zoom' : 'Zoom in'}
            >
              {zoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
            </button>
          )}
          {onForward && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onForward(message);
              }}
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
              title="Forward"
              aria-label="Forward"
            >
              <Forward size={18} />
            </button>
          )}
          <button
            type="button"
            disabled={downloading}
            onClick={() => void handleDownload()}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
            title={downloaded ? 'Saved!' : 'Download'}
            aria-label="Download"
          >
            {downloading ? (
              <Loader2 size={18} className="animate-spin" />
            ) : downloaded ? (
              <Check size={18} className="text-emerald-300" />
            ) : (
              <Download size={18} />
            )}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
            aria-label="Close preview"
          >
            <X size={21} />
          </button>
        </div>
      </div>

      {/* Previous / Next Controls */}
      {hasPrev && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectMessage?.(mediaList[currentIdx - 1]);
          }}
          className="fixed left-4 top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white hover:bg-white/20 transition-colors"
          aria-label="Previous media"
        >
          <ChevronLeft size={24} />
        </button>
      )}
      {hasNext && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSelectMessage?.(mediaList[currentIdx + 1]);
          }}
          className="fixed right-4 top-1/2 -translate-y-1/2 z-10 flex h-11 w-11 items-center justify-center rounded-full bg-black/55 text-white hover:bg-white/20 transition-colors"
          aria-label="Next media"
        >
          <ChevronRight size={24} />
        </button>
      )}

      {/* Main Content */}
      <div
        className="relative flex flex-col items-center justify-center max-h-[82vh] max-w-4xl"
        onClick={(e) => e.stopPropagation()}
      >
        {loading && !failed && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <Loader2 size={32} className="animate-spin text-white/75" />
          </div>
        )}

        {failed ? (
          safeThumbSrc ? (
            <div className="relative flex flex-col items-center gap-4">
              <img
                src={safeThumbSrc}
                alt={`${message.kind} preview`}
                onError={() => setThumbFailed(true)}
                className={`${
                  isSticker
                    ? 'h-[260px] w-[260px] sm:h-[320px] sm:w-[320px] object-contain rounded-3xl sticker-checker p-5'
                    : 'max-h-[70vh] max-w-[85vw] rounded-xl object-contain opacity-90'
                }`}
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setFailed(false);
                    setLoading(true);
                    setAutoRetryDone(0);
                    setRetryCount((n) => n + 1);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-4 py-2 text-xs font-semibold text-white transition-colors"
                >
                  <RotateCcw size={13} />
                  <span>Load full {message.kind}</span>
                </button>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownload()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/12 hover:bg-white/20 px-4 py-2 text-xs font-medium text-white transition-colors"
                >
                  {downloading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                  <span>{downloaded ? 'Saved' : 'Download'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/15 bg-white/5 px-8 py-7 text-center text-white">
              <ImageOff size={32} className="text-white/60" />
              <div className="space-y-1">
                <p className="text-sm font-semibold">Unable to load this {message.kind}</p>
                <p className="text-xs text-white/65 max-w-xs">
                  The media file may still be downloading from WhatsApp or has expired on the server.
                </p>
              </div>
              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setFailed(false);
                    setLoading(true);
                    setAutoRetryDone(0);
                    setRetryCount((n) => n + 1);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-4 py-2 text-xs font-semibold text-white transition-colors"
                >
                  <RotateCcw size={13} />
                  <span>Try again</span>
                </button>
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownload()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/12 hover:bg-white/20 px-4 py-2 text-xs font-medium text-white transition-colors"
                >
                  {downloading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
                  <span>{downloaded ? 'Saved' : 'Download'}</span>
                </button>
              </div>
            </div>
          )
        ) : isSticker ? (
          <div className="sticker-checker flex h-[280px] w-[280px] sm:h-[340px] sm:w-[340px] items-center justify-center rounded-3xl border border-white/15 p-6 shadow-2xl">
            <img
              key={src}
              src={src}
              alt="Sticker preview"
              onLoad={() => setLoading(false)}
              onError={handleLoadError}
              className="h-full w-full object-contain drop-shadow-[0_10px_24px_rgba(0,0,0,0.45)]"
            />
          </div>
        ) : message.kind === 'video' ? (
          <video
            key={src}
            src={src}
            poster={safeThumbSrc ?? undefined}
            controls
            autoPlay
            playsInline
            onLoadedData={() => setLoading(false)}
            onCanPlay={() => setLoading(false)}
            onError={handleLoadError}
            className="max-h-[80vh] max-w-[90vw] rounded-xl bg-black shadow-2xl"
          />
        ) : (
          <img
            key={src}
            src={src}
            alt={message.text || 'Media'}
            onClick={() => setZoomed((z) => !z)}
            onLoad={() => setLoading(false)}
            onError={handleLoadError}
            className={`max-h-[80vh] rounded-xl object-contain shadow-2xl transition-transform duration-200 ${
              zoomed ? 'scale-150 cursor-zoom-out' : 'cursor-zoom-in'
            }`}
          />
        )}
        {isSticker && !failed && (
          <div className="mt-4 flex items-center gap-2.5">
            {onForward && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onForward(message);
                }}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-5 py-2 text-xs font-bold text-white transition-colors"
              >
                <Forward size={14} />
                <span>Forward sticker</span>
              </button>
            )}
            <button
              type="button"
              disabled={downloading}
              onClick={() => void handleDownload()}
              className="inline-flex items-center gap-2 rounded-full bg-white/12 hover:bg-white/20 px-4 py-2 text-xs font-semibold text-white transition-colors"
            >
              {downloading ? (
                <Loader2 size={14} className="animate-spin" />
              ) : downloaded ? (
                <Check size={14} className="text-emerald-300" />
              ) : (
                <Download size={14} />
              )}
              <span>{downloaded ? 'Saved' : 'Save'}</span>
            </button>
          </div>
        )}
        {!isSticker && message.text && !failed && (
          <p className="mt-3 text-center text-sm text-white/90 max-w-xl">{message.text}</p>
        )}
      </div>
    </div>
  );
}

async function resizeWallpaperToDataUrl(file: File): Promise<string> {
  const raw = await fileToBase64(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Could not process image.'));
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL('image/jpeg', 0.72));
    };
    img.onerror = () => reject(new Error('Invalid image file.'));
    img.src = raw;
  });
}

export function WallpaperModal({
  appearance,
  onClose,
  onChange,
}: {
  appearance: AppAppearance;
  onClose: () => void;
  onChange: (patch: Partial<AppAppearance>) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setError(null);
    setBusy(true);
    try {
      const dataUrl = await resizeWallpaperToDataUrl(file);
      if (!dataUrl.startsWith('data:image/')) {
        setError('Unsupported image format.');
        return;
      }
      onChange({ wallpaperId: 'custom', customWallpaperUrl: dataUrl });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load wallpaper.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell title="Wallpaper & chat theme" onClose={onClose}>
      <div className="space-y-5">
        <div>
          <p className="mb-2.5 text-xs font-semibold text-[#54656f] dark:text-[#8696a0]">
            Bubble & accent color
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            {Object.values(THEME_PRESETS).map((preset) => {
              const active = appearance.preset === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => onChange({ preset: preset.id as ThemePresetId })}
                  className={`flex items-center gap-3 rounded-xl border p-2.5 text-left transition-colors ${
                    active
                      ? 'border-[var(--wa-accent)] bg-[#f4f7f9] dark:bg-[#192329]'
                      : 'border-[#e9edef] dark:border-[#243138] hover:bg-[#f5f6f6] dark:hover:bg-[#161e24]'
                  }`}
                >
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-white"
                    style={{ backgroundColor: preset.outBubbleDark }}
                  >
                    {active && <Check size={15} strokeWidth={3} />}
                  </span>
                  <span className="text-xs font-semibold text-[#111b21] dark:text-white truncate">
                    {preset.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <div className="mb-2.5 flex items-center justify-between">
            <p className="text-xs font-semibold text-[#54656f] dark:text-[#8696a0]">
              Chat wallpaper
            </p>
            <div className="flex items-center gap-2">
              {appearance.customWallpaperUrl && (
                <button
                  type="button"
                  onClick={() => onChange({ wallpaperId: 'default', customWallpaperUrl: '' })}
                  className="inline-flex items-center gap-1 text-xs font-medium text-[#667781] hover:text-[#111b21] dark:hover:text-white"
                >
                  <RotateCcw size={12} />
                  <span>Reset</span>
                </button>
              )}
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-3 py-1 text-xs font-semibold text-white">
                <ImagePlus size={13} />
                <span>{busy ? 'Loading…' : 'Upload photo'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => void handleUpload(e)}
                />
              </label>
            </div>
          </div>

          {error && <p className="mb-2 text-xs text-red-500">{error}</p>}

          <div className="grid grid-cols-3 gap-2.5">
            {WALLPAPER_PRESETS.map((w) => {
              const selected =
                !appearance.customWallpaperUrl && appearance.wallpaperId === w.id;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => onChange({ wallpaperId: w.id, customWallpaperUrl: '' })}
                  className={`relative flex h-20 flex-col justify-end overflow-hidden rounded-xl border p-2 text-left transition-transform hover:scale-[1.02] ${
                    selected
                      ? 'border-[var(--wa-accent)] ring-2 ring-[var(--wa-accent)]/40'
                      : 'border-[#e9edef] dark:border-[#243138]'
                  } ${
                    w.kind === 'default'
                      ? 'chat-wallpaper'
                      : w.kind === 'plain'
                        ? 'chat-wallpaper-plain'
                        : ''
                  }`}
                  style={w.css ? { backgroundImage: w.css } : undefined}
                >
                  <span className="rounded bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-[2px] w-fit">
                    {w.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </ModalShell>
  );
}

export function CallModal({
  targetJid,
  targetName,
  targetAvatar,
  isVideo,
  onClose,
}: {
  targetJid: string;
  targetName: string;
  targetAvatar?: string;
  isVideo: boolean;
  onClose: () => void;
}) {
  const [videoOn, setVideoOn] = useState(isVideo);
  const [muted, setMuted] = useState(false);
  const [speaker, setSpeaker] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [cameraError, setCameraError] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, []);

  useEffect(() => {
    if (!videoOn) {
      setCameraError(false);
      return;
    }
    let active = true;
    let stream: MediaStream | null = null;
    if (navigator.mediaDevices?.getUserMedia) {
      void navigator.mediaDevices
        .getUserMedia({ video: { facingMode: 'user' }, audio: false })
        .then((s) => {
          if (!active) {
            s.getTracks().forEach((tr) => tr.stop());
            return;
          }
          stream = s;
          if (videoRef.current) videoRef.current.srcObject = s;
          setCameraError(false);
        })
        .catch(() => {
          if (active) setCameraError(true);
        });
    } else {
      setCameraError(true);
    }
    return () => {
      active = false;
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [videoOn]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-between bg-[#0b141a] px-6 py-10 text-white">
      {videoOn && !cameraError && (
        <video
          ref={videoRef}
          autoPlay
          muted
          playsInline
          className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-35"
        />
      )}

      <div className="relative z-10 flex flex-col items-center text-center mt-8">
        <div className="relative">
          <div className="absolute -inset-3 rounded-full bg-[var(--wa-accent)]/20 animate-ping" />
          <Avatar jid={targetJid} name={targetName} url={targetAvatar} size="xl" />
        </div>
        <h2 className="mt-6 text-2xl font-semibold tracking-tight">{targetName}</h2>
        <p className="mt-1.5 text-sm text-white/75 tabular-nums">
          {videoOn ? 'Video call' : 'Voice call'} · {formatDuration(elapsed)}
        </p>
        <p className="mt-3 max-w-xs rounded-full bg-white/10 px-3.5 py-1.5 text-[11px] leading-snug text-white/80 backdrop-blur-sm">
          WhatsApp Web sockets support live call alerts &amp; decline; place live call audio from your linked phone.
        </p>
      </div>

      <div className="relative z-10 flex items-center gap-4 rounded-full bg-black/55 px-6 py-4 backdrop-blur-md">
        <button
          type="button"
          onClick={() => setSpeaker((s) => !s)}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
            speaker ? 'bg-white/20 text-white' : 'bg-white/10 text-white/60'
          }`}
          aria-label="Toggle speaker"
        >
          {speaker ? <Volume2 size={21} /> : <VolumeX size={21} />}
        </button>

        <button
          type="button"
          onClick={() => setVideoOn((v) => !v)}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
            videoOn ? 'bg-white text-[#111b21]' : 'bg-white/15 text-white'
          }`}
          aria-label="Toggle camera"
        >
          {videoOn ? <Video size={21} /> : <VideoOff size={21} />}
        </button>

        <button
          type="button"
          onClick={() => setMuted((m) => !m)}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
            muted ? 'bg-white text-[#111b21]' : 'bg-white/15 text-white'
          }`}
          aria-label="Toggle mute"
        >
          {muted ? <MicOff size={21} /> : <Mic size={21} />}
        </button>

        <button
          type="button"
          onClick={onClose}
          className="flex h-12 w-12 items-center justify-center rounded-full bg-red-600 hover:bg-red-700 text-white transition-colors"
          aria-label="End call"
        >
          <PhoneOff size={21} />
        </button>
      </div>
    </div>
  );
}

