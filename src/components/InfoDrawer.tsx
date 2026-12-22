import { useEffect, useState } from 'react';
import {
  Archive,
  Ban,
  Bell,
  BellOff,
  Check,
  Copy,
  Download,
  Eraser,
  ExternalLink,
  FileText,
  Heart,
  Link2,
  Lock,
  LogOut,
  Pencil,
  Pin,
  RefreshCw,
  Shield,
  ShieldOff,
  Star,
  Tag,
  Timer,
  Trash2,
  Unlock,
  UserMinus,
  UserPlus,
  X,
} from 'lucide-react';
import type {
  ChatLabel,
  ChatMessage,
  ChatSummary,
  ContactRecord,
  GroupDetails,
  PresenceInfo,
} from '../../shared/types.ts';
import { Avatar } from './Avatar.tsx';
import { exportChatToTxt, formatFileSize, formatLastSeen, formatTime, isSafeUrl } from '../lib/format.ts';

interface InfoDrawerProps {
  chat: ChatSummary;
  messages: ChatMessage[];
  contacts: ContactRecord[];
  presence?: PresenceInfo;
  onClose: () => void;
  onFetchGroupDetails: (jid: string) => Promise<GroupDetails>;
  onUpdateGroupSubject: (jid: string, subject: string) => Promise<void>;
  onUpdateGroupDescription: (jid: string, description: string) => Promise<void>;
  onUpdateGroupParticipants: (
    jid: string,
    participants: string[],
    action: 'add' | 'remove' | 'promote' | 'demote'
  ) => Promise<GroupDetails>;
  onUpdateGroupSetting: (
    jid: string,
    setting: 'announcement' | 'not_announcement' | 'locked' | 'unlocked'
  ) => Promise<GroupDetails>;
  onGetGroupInvite: (jid: string) => Promise<string>;
  onRevokeGroupInvite: (jid: string) => Promise<string>;
  onLeaveGroup: (jid: string) => Promise<void>;
  onSetDisappearing: (seconds: number) => Promise<void>;
  onBlockContact: (block: boolean) => Promise<void>;
  onUpdateChat: (patch: {
    pinned?: boolean;
    archived?: boolean;
    muted?: boolean;
    favorite?: boolean;
  }) => Promise<void>;
  onClearChat: () => Promise<void>;
  onDeleteChat: () => Promise<void>;
  onRenameContact?: (jid: string, name: string) => Promise<void>;
  onOpenMedia: (msg: ChatMessage) => void;
  chatLabels?: ChatLabel[];
  assignedLabelIds?: string[];
  onSetChatLabels?: (labelIds: string[]) => Promise<void>;
  isChatLocked?: boolean;
  onToggleLockChat?: () => void;
}

const DISAPPEARING_OPTIONS = [
  { label: 'Off', value: 0 },
  { label: '24 hours', value: 86400 },
  { label: '7 days', value: 604800 },
  { label: '90 days', value: 7776000 },
];

export function InfoDrawer({
  chat,
  messages,
  contacts,
  presence,
  onClose,
  onFetchGroupDetails,
  onUpdateGroupSubject,
  onUpdateGroupDescription,
  onUpdateGroupParticipants,
  onUpdateGroupSetting,
  onGetGroupInvite,
  onRevokeGroupInvite,
  onLeaveGroup,
  onSetDisappearing,
  onBlockContact,
  onUpdateChat,
  onClearChat,
  onDeleteChat,
  onRenameContact,
  onOpenMedia,
  chatLabels = [],
  assignedLabelIds = [],
  onSetChatLabels,
  isChatLocked = false,
  onToggleLockChat,
}: InfoDrawerProps) {
  const [groupDetails, setGroupDetails] = useState<GroupDetails | null>(null);
  const [editingSubject, setEditingSubject] = useState(false);
  const [subjectDraft, setSubjectDraft] = useState(chat.name);
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState('');
  const [inviteLink, setInviteLink] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [sharedTab, setSharedTab] = useState<'media' | 'links' | 'docs'>('media');

  useEffect(() => {
    setConfirmClear(false);
    setConfirmDelete(false);
    setConfirmLeave(false);
    setEditingSubject(false);
    setEditingDesc(false);
    setInviteLink(null);
    setShowAddMember(false);
    setSubjectDraft(chat.name);
    if (!chat.isGroup) {
      setGroupDetails(null);
      return;
    }
    let cancelled = false;
    void onFetchGroupDetails(chat.jid)
      .then((d) => {
        if (!cancelled) {
          setGroupDetails(d);
          setSubjectDraft(d.subject);
          setDescDraft(d.description);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [chat.jid, chat.isGroup, chat.name, onFetchGroupDetails]);

  const sharedMedia = messages.filter((m) => m.kind === 'image' || m.kind === 'video');
  const sharedDocs = messages.filter((m) => m.kind === 'document');
  const sharedLinks = messages.flatMap((m) => {
    if (!m.text) return [];
    const matches = m.text.match(/https?:\/\/[^\s<>'"]+/gi) ?? [];
    return matches
      .map((u) => u.replace(/[.,;:!?)\]]+$/, ''))
      .filter((u) => isSafeUrl(u))
      .map((url) => ({ id: `${m.id}_${url}`, url, senderName: m.senderName, timestamp: m.timestamp }));
  });
  const starredMessages = messages.filter((m) => m.starred);
  const isMuted = chat.mutedUntil === -1 || chat.mutedUntil > Date.now();

  const existingMemberJids = new Set(groupDetails?.participants.map((p) => p.jid) ?? []);
  const addableContacts = contacts
    .filter((c) => !c.jid.endsWith('@g.us') && !c.jid.endsWith('@newsletter') && !existingMemberJids.has(c.jid))
    .filter((c) => {
      const q = memberSearch.trim().toLowerCase();
      if (!q) return true;
      const n = (c.name || c.verifiedName || c.notify || c.phone || '').toLowerCase();
      return n.includes(q);
    })
    .slice(0, 25);

  const handleCopyInvite = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedInvite(true);
      window.setTimeout(() => setCopiedInvite(false), 1800);
    } catch {
      // ignore
    }
  };

  return (
    <aside className="flex h-full w-full sm:w-80 lg:w-96 shrink-0 flex-col border-l border-[#e9edef] dark:border-[#222e35] bg-[#f0f2f5] dark:bg-[#0c1317] animate-panel-in">
      <header className="flex h-16 shrink-0 items-center gap-4 border-b border-[#e9edef] dark:border-[#222e35] bg-[#f0f2f5] dark:bg-[#202c33] px-4">
        <button
          type="button"
          onClick={onClose}
          className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#aebac1] hover:bg-black/5 dark:hover:bg-white/10"
          aria-label="Close info panel"
        >
          <X size={20} />
        </button>
        <h2 className="text-[15px] font-semibold text-[#111b21] dark:text-[#e9edef]">
          {chat.isGroup ? 'Group info' : chat.isNewsletter ? 'Channel info' : 'Contact info'}
        </h2>
      </header>

      <div className="flex-1 overflow-y-auto wa-scroll space-y-2.5 pb-8">
        {/* Identity */}
        <div className="flex flex-col items-center bg-white dark:bg-[#111b21] px-6 py-6 text-center">
          <Avatar
            jid={chat.jid}
            name={chat.name}
            url={chat.avatarUrl}
            isGroup={chat.isGroup}
            isNewsletter={chat.isNewsletter}
            size="xl"
            isOnline={
              !chat.isGroup &&
              !chat.isNewsletter &&
              (presence?.state === 'available' ||
                presence?.state === 'composing' ||
                presence?.state === 'recording')
            }
            lazyFetch
          />
          {editingSubject ? (
            <div className="mt-4 flex w-full items-center gap-2">
              <input
                type="text"
                value={subjectDraft}
                onChange={(e) => setSubjectDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (chat.isGroup) {
                      void onUpdateGroupSubject(chat.jid, subjectDraft).then(() => {
                        setEditingSubject(false);
                        setGroupDetails((d) => (d ? { ...d, subject: subjectDraft } : d));
                      });
                    } else if (onRenameContact) {
                      void onRenameContact(chat.jid, subjectDraft).then(() => {
                        setEditingSubject(false);
                      });
                    }
                  }
                }}
                placeholder={chat.isGroup ? 'Group name' : 'Saved contact name'}
                className="flex-1 rounded-lg border border-[#008069] bg-transparent px-3 py-1.5 text-sm text-[#111b21] dark:text-[#e9edef] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => {
                  if (chat.isGroup) {
                    void onUpdateGroupSubject(chat.jid, subjectDraft).then(() => {
                      setEditingSubject(false);
                      setGroupDetails((d) => (d ? { ...d, subject: subjectDraft } : d));
                    });
                  } else if (onRenameContact) {
                    void onRenameContact(chat.jid, subjectDraft).then(() => {
                      setEditingSubject(false);
                    });
                  }
                }}
                className="rounded-lg bg-[#008069] p-2 text-white"
                aria-label="Save name"
              >
                <Check size={14} />
              </button>
            </div>
          ) : (
            <div className="mt-4 flex items-center justify-center gap-2">
              <h3 className="text-lg font-semibold text-[#111b21] dark:text-[#e9edef] break-words">
                {chat.name}
              </h3>
              {(chat.isGroup || (!chat.isNewsletter && Boolean(onRenameContact))) && (
                <button
                  type="button"
                  onClick={() => {
                    setSubjectDraft(chat.name);
                    setEditingSubject(true);
                  }}
                  className="text-[#667781] hover:text-[#008069]"
                  title={chat.isGroup ? 'Edit group name' : 'Edit saved name'}
                  aria-label={chat.isGroup ? 'Edit group name' : 'Edit saved name'}
                >
                  <Pencil size={14} />
                </button>
              )}
            </div>
          )}

          {chat.phone && (
            <p className="mt-1 font-mono text-xs tabular-nums text-[#667781] dark:text-[#8696a0]">
              {chat.phone}
            </p>
          )}
          {!chat.isGroup && !chat.isNewsletter && presence && (
            <p
              className={`mt-1 inline-flex items-center gap-1.5 text-xs ${
                presence.state === 'available' ||
                presence.state === 'composing' ||
                presence.state === 'recording'
                  ? 'font-medium text-[var(--wa-accent)]'
                  : 'text-[#667781] dark:text-[#8696a0]'
              }`}
            >
              {(presence.state === 'available' ||
                presence.state === 'composing' ||
                presence.state === 'recording') && (
                <span className="h-2 w-2 rounded-full bg-[#22c55e]" />
              )}
              <span>
                {presence.state === 'composing'
                  ? 'typing…'
                  : presence.state === 'recording'
                    ? 'recording audio…'
                    : presence.state === 'available'
                      ? 'online'
                      : presence.lastSeen
                        ? formatLastSeen(presence.lastSeen)
                        : 'offline'}
              </span>
            </p>
          )}
          {groupDetails && (
            <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0] tabular-nums">
              Group · {groupDetails.participants.length} participants
            </p>
          )}

          <button
            type="button"
            onClick={() => exportChatToTxt(chat.name, messages)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#e9edef] dark:border-[#2a3942] bg-[#f8f9fa] dark:bg-[#1a252c] px-3.5 py-1.5 text-xs font-semibold text-[#111b21] dark:text-[#e9edef] hover:border-[var(--wa-accent)] transition-colors"
          >
            <Download size={13} className="text-[var(--wa-accent)]" />
            <span>Export chat (.txt)</span>
          </button>
        </div>

        {/* Description / About */}
        <div className="bg-white dark:bg-[#111b21] px-5 py-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium text-[#667781] dark:text-[#8696a0]">
              {chat.isGroup ? 'Group description' : 'About'}
            </p>
            {chat.isGroup && !editingDesc && (
              <button
                type="button"
                onClick={() => setEditingDesc(true)}
                className="text-xs font-medium text-[#008069] dark:text-[#00a884]"
              >
                Edit
              </button>
            )}
          </div>
          {editingDesc && chat.isGroup ? (
            <div className="mt-2 space-y-2">
              <textarea
                rows={3}
                value={descDraft}
                onChange={(e) => setDescDraft(e.target.value)}
                className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-transparent px-3 py-2 text-sm focus:outline-none focus:border-[#008069]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingDesc(false)}
                  className="rounded-md px-3 py-1 text-xs text-[#667781]"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    void onUpdateGroupDescription(chat.jid, descDraft).then(() => {
                      setEditingDesc(false);
                      setGroupDetails((d) => (d ? { ...d, description: descDraft } : d));
                    });
                  }}
                  className="rounded-md bg-[#008069] px-3 py-1 text-xs font-medium text-white"
                >
                  Save
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-1.5 text-sm leading-relaxed text-[#111b21] dark:text-[#e9edef] whitespace-pre-wrap">
              {groupDetails?.description || chat.about || (chat.isGroup ? 'No description' : '—')}
            </p>
          )}
        </div>

        {/* Disappearing messages */}
        {!chat.isNewsletter && (
          <div className="bg-white dark:bg-[#111b21] px-5 py-4">
            <div className="flex items-center gap-2 text-xs font-medium text-[#667781] dark:text-[#8696a0]">
              <Timer size={14} />
              <span>Disappearing messages</span>
            </div>
            <div className="mt-2.5 grid grid-cols-4 gap-1.5">
              {DISAPPEARING_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => void onSetDisappearing(opt.value)}
                  className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                    (chat.ephemeralExpiration ?? 0) === opt.value
                      ? 'bg-[#008069] text-white dark:bg-[#00a884]'
                      : 'bg-[#f0f2f5] dark:bg-[#202c33] text-[#54656f] dark:text-[#aebac1] hover:bg-[#e9edef] dark:hover:bg-[#2a3942]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Quick toggles */}
        <div className="bg-white dark:bg-[#111b21] divide-y divide-[#f0f2f5] dark:divide-[#202c33]">
          <button
            type="button"
            onClick={() => void onUpdateChat({ pinned: !chat.pinned })}
            className="flex w-full items-center gap-3 px-5 py-3.5 text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
          >
            <Pin size={17} className="text-[#54656f] dark:text-[#8696a0]" />
            <span>{chat.pinned ? 'Unpin chat' : 'Pin chat'}</span>
          </button>
          <button
            type="button"
            onClick={() => void onUpdateChat({ muted: !isMuted })}
            className="flex w-full items-center gap-3 px-5 py-3.5 text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
          >
            {isMuted ? (
              <Bell size={17} className="text-[#54656f] dark:text-[#8696a0]" />
            ) : (
              <BellOff size={17} className="text-[#54656f] dark:text-[#8696a0]" />
            )}
            <span>{isMuted ? 'Unmute notifications' : 'Mute notifications'}</span>
          </button>
          <button
            type="button"
            onClick={() => void onUpdateChat({ favorite: !chat.favorite })}
            className="flex w-full items-center gap-3 px-5 py-3.5 text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
          >
            <Heart
              size={17}
              className={chat.favorite ? 'text-rose-500' : 'text-[#54656f] dark:text-[#8696a0]'}
              fill={chat.favorite ? 'currentColor' : 'none'}
            />
            <span>{chat.favorite ? 'Remove from favorites' : 'Add to favorites'}</span>
          </button>
          <button
            type="button"
            onClick={() => void onUpdateChat({ archived: !chat.archived })}
            className="flex w-full items-center gap-3 px-5 py-3.5 text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
          >
            <Archive size={17} className="text-[#54656f] dark:text-[#8696a0]" />
            <span>{chat.archived ? 'Unarchive chat' : 'Archive chat'}</span>
          </button>
          {onToggleLockChat && (
            <button
              type="button"
              onClick={onToggleLockChat}
              className="flex w-full items-center gap-3 px-5 py-3.5 text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
            >
              {isChatLocked ? (
                <Unlock size={17} className="text-[var(--wa-accent)]" />
              ) : (
                <Lock size={17} className="text-[#54656f] dark:text-[#8696a0]" />
              )}
              <span>{isChatLocked ? 'Unlock chat' : 'Lock chat'}</span>
            </button>
          )}
        </div>

        {/* Custom Labels / Folders */}
        {chatLabels.length > 0 && onSetChatLabels && (
          <div className="bg-white dark:bg-[#111b21] px-5 py-4">
            <div className="mb-2.5 flex items-center gap-2 text-xs font-medium text-[#667781] dark:text-[#8696a0]">
              <Tag size={14} />
              <span>Lists & Folders</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {chatLabels.map((lbl) => {
                const active = assignedLabelIds.includes(lbl.id);
                return (
                  <button
                    key={lbl.id}
                    type="button"
                    onClick={() => {
                      const next = active
                        ? assignedLabelIds.filter((id) => id !== lbl.id)
                        : [...assignedLabelIds, lbl.id];
                      void onSetChatLabels(next);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition ${
                      active
                        ? 'border-transparent text-white'
                        : 'border-[#d1d7db] bg-transparent text-[#3b4a54] dark:border-[#3b4a54] dark:text-[#d1d7db]'
                    }`}
                    style={active ? { backgroundColor: lbl.color } : undefined}
                  >
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: active ? '#fff' : lbl.color }}
                    />
                    <span>{lbl.name}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Group permissions & invite link */}
        {chat.isGroup && groupDetails && (
          <div className="bg-white dark:bg-[#111b21] px-5 py-4 space-y-3">
            <p className="text-xs font-medium text-[#667781] dark:text-[#8696a0]">
              Group permissions & invite
            </p>
            <label className="flex items-center justify-between text-sm text-[#111b21] dark:text-[#e9edef]">
              <span>Only admins can send</span>
              <input
                type="checkbox"
                checked={groupDetails.announce}
                onChange={() =>
                  void onUpdateGroupSetting(
                    chat.jid,
                    groupDetails.announce ? 'not_announcement' : 'announcement'
                  ).then(setGroupDetails)
                }
                className="h-4 w-4 accent-[#008069]"
              />
            </label>
            <label className="flex items-center justify-between text-sm text-[#111b21] dark:text-[#e9edef]">
              <span>Only admins edit info</span>
              <input
                type="checkbox"
                checked={groupDetails.restrict}
                onChange={() =>
                  void onUpdateGroupSetting(
                    chat.jid,
                    groupDetails.restrict ? 'unlocked' : 'locked'
                  ).then(setGroupDetails)
                }
                className="h-4 w-4 accent-[#008069]"
              />
            </label>
            <div className="pt-1 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void onGetGroupInvite(chat.jid).then(setInviteLink)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#f0f2f5] dark:bg-[#202c33] px-3 py-1.5 text-xs font-medium text-[#111b21] dark:text-[#e9edef] hover:bg-[#e9edef] dark:hover:bg-[#2a3942]"
              >
                <Link2 size={13} />
                <span>Get invite link</span>
              </button>
              {inviteLink && (
                <button
                  type="button"
                  onClick={() => void onRevokeGroupInvite(chat.jid).then(setInviteLink)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#f0f2f5] dark:bg-[#202c33] px-3 py-1.5 text-xs font-medium text-[#54656f] dark:text-[#aebac1]"
                >
                  <RefreshCw size={13} />
                  <span>Reset</span>
                </button>
              )}
            </div>
            {inviteLink && (
              <div className="flex items-center gap-2 rounded-lg bg-[#f5f6f6] dark:bg-[#202c33] px-3 py-2">
                <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-[#008069] dark:text-[#00a884]">
                  {inviteLink}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyInvite(inviteLink)}
                  className="shrink-0 text-[#54656f] dark:text-[#aebac1]"
                  aria-label="Copy invite link"
                >
                  {copiedInvite ? <Check size={14} className="text-[#00a884]" /> : <Copy size={14} />}
                </button>
              </div>
            )}
          </div>
        )}

        {/* Shared Media, Links & Docs Explorer */}
        <div className="bg-white dark:bg-[#111b21] px-5 py-4">
          <div className="mb-3 flex items-center gap-1 rounded-xl bg-[#f0f2f5] p-1 dark:bg-[#202c33]">
            {(
              [
                { id: 'media', label: `Media (${sharedMedia.length})` },
                { id: 'links', label: `Links (${sharedLinks.length})` },
                { id: 'docs', label: `Docs (${sharedDocs.length})` },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setSharedTab(t.id)}
                className={`flex-1 rounded-lg py-1.5 text-[11px] font-semibold transition-colors ${
                  sharedTab === t.id
                    ? 'bg-white text-[#111b21] shadow-xs dark:bg-[#111b21] dark:text-[#e9edef]'
                    : 'text-[#667781] hover:text-[#111b21] dark:text-[#8696a0] dark:hover:text-[#e9edef]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {sharedTab === 'media' &&
            (sharedMedia.length === 0 ? (
              <p className="py-5 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                No shared photos or videos yet.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {sharedMedia
                  .slice(-18)
                  .reverse()
                  .map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => onOpenMedia(m)}
                      className="aspect-square overflow-hidden rounded-lg bg-black/5"
                    >
                      {m.kind === 'video' ? (
                        <video
                          src={m.media?.url || `/api/media/${encodeURIComponent(m.id)}`}
                          className="h-full w-full object-cover"
                          muted
                          preload="metadata"
                        />
                      ) : (
                        <img
                          src={m.media?.url || `/api/media/${encodeURIComponent(m.id)}`}
                          alt="Shared media"
                          className="h-full w-full object-cover"
                          loading="lazy"
                        />
                      )}
                    </button>
                  ))}
              </div>
            ))}

          {sharedTab === 'links' &&
            (sharedLinks.length === 0 ? (
              <p className="py-5 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                No shared links yet.
              </p>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto wa-scroll">
                {sharedLinks
                  .slice(-25)
                  .reverse()
                  .map((lk) => (
                    <a
                      key={lk.id}
                      href={lk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-start gap-2.5 rounded-xl bg-[#f5f6f6] p-2.5 text-xs hover:bg-[#e9edef] dark:bg-[#202c33] dark:hover:bg-[#2a3942]"
                    >
                      <ExternalLink size={14} className="mt-0.5 shrink-0 text-[var(--wa-accent)]" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-[#111b21] dark:text-[#e9edef]">
                          {lk.url}
                        </p>
                        <p className="mt-0.5 text-[10.5px] text-[#667781] dark:text-[#8696a0]">
                          {lk.senderName} · {formatTime(lk.timestamp)}
                        </p>
                      </div>
                    </a>
                  ))}
              </div>
            ))}

          {sharedTab === 'docs' &&
            (sharedDocs.length === 0 ? (
              <p className="py-5 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                No shared documents yet.
              </p>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto wa-scroll">
                {sharedDocs
                  .slice(-25)
                  .reverse()
                  .map((doc) => (
                    <a
                      key={doc.id}
                      href={doc.media?.url || `/api/media/${encodeURIComponent(doc.id)}`}
                      download={doc.media?.fileName || 'document'}
                      className="flex items-center gap-2.5 rounded-xl bg-[#f5f6f6] p-2.5 text-xs hover:bg-[#e9edef] dark:bg-[#202c33] dark:hover:bg-[#2a3942]"
                    >
                      <FileText size={16} className="shrink-0 text-[var(--wa-accent)]" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-[#111b21] dark:text-[#e9edef]">
                          {doc.media?.fileName || 'Document'}
                        </p>
                        <p className="text-[10.5px] text-[#667781] dark:text-[#8696a0]">
                          {formatFileSize(doc.media?.fileSize) || 'File'} · {formatTime(doc.timestamp)}
                        </p>
                      </div>
                      <Download size={14} className="shrink-0 opacity-70" />
                    </a>
                  ))}
              </div>
            ))}
        </div>

        {/* Starred messages */}
        {starredMessages.length > 0 && (
          <div className="bg-white dark:bg-[#111b21] px-5 py-4">
            <div className="flex items-center gap-2 text-xs font-medium text-[#667781] dark:text-[#8696a0]">
              <Star size={13} className="text-amber-500" fill="currentColor" />
              <span>Starred messages</span>
              <span className="ml-auto tabular-nums">{starredMessages.length}</span>
            </div>
            <div className="mt-2.5 space-y-2">
              {starredMessages.slice(-5).map((m) => (
                <div
                  key={m.id}
                  className="rounded-md bg-[#f5f6f6] dark:bg-[#202c33] px-3 py-2 text-xs"
                >
                  <p className="text-[#111b21] dark:text-[#e9edef] line-clamp-2">
                    {m.text || m.kind}
                  </p>
                  <p className="mt-1 text-[10.5px] tabular-nums text-[#667781] dark:text-[#8696a0]">
                    {m.senderName} · {formatTime(m.timestamp)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Group participants + Add/Promote/Demote/Remove */}
        {groupDetails && groupDetails.participants.length > 0 && (
          <div className="bg-white dark:bg-[#111b21] py-3">
            <div className="flex items-center justify-between px-5 pb-2">
              <p className="text-xs font-medium text-[#667781] dark:text-[#8696a0] tabular-nums">
                {groupDetails.participants.length} participants
              </p>
              <button
                type="button"
                onClick={() => setShowAddMember((s) => !s)}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#008069] dark:text-[#00a884]"
              >
                <UserPlus size={13} />
                <span>Add</span>
              </button>
            </div>

            {showAddMember && (
              <div className="mx-4 mb-3 rounded-lg border border-[#e9edef] dark:border-[#2a3942] bg-[#f7f8fa] dark:bg-[#182229] p-2.5">
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search contact to add…"
                  className="w-full rounded-md bg-white dark:bg-[#202c33] px-2.5 py-1.5 text-xs focus:outline-none"
                />
                <div className="mt-2 max-h-36 overflow-y-auto wa-scroll divide-y divide-[#e9edef] dark:divide-[#222e35]">
                  {addableContacts.map((c) => {
                    const name = c.name || c.verifiedName || c.notify || c.phone || 'Contact';
                    return (
                      <button
                        key={c.jid}
                        type="button"
                        onClick={() => {
                          void onUpdateGroupParticipants(chat.jid, [c.jid], 'add').then((d) => {
                            setGroupDetails(d);
                            setShowAddMember(false);
                          });
                        }}
                        className="flex w-full items-center gap-2 py-1.5 px-1 text-left text-xs hover:bg-black/5 rounded"
                      >
                        <Avatar jid={c.jid} name={name} size="xs" />
                        <span className="truncate">{name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="divide-y divide-[#f0f2f5] dark:divide-[#202c33]">
              {groupDetails.participants.map((p) => (
                <div key={p.jid} className="group flex items-center gap-2.5 px-5 py-2.5">
                  <Avatar jid={p.jid} name={p.name} url={p.avatarUrl} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-[#111b21] dark:text-[#e9edef]">
                      {p.name}
                    </p>
                    <p className="truncate text-xs font-mono tabular-nums text-[#667781] dark:text-[#8696a0]">
                      {p.phone || (p.isAdmin ? 'Admin' : 'Member')}
                    </p>
                  </div>
                  {p.isAdmin && (
                    <span className="shrink-0 text-[10.5px] font-medium text-[#008069] dark:text-[#00a884]">
                      Admin
                    </span>
                  )}
                  {p.name !== 'You' && (
                    <div className="hidden group-hover:flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        title={p.isAdmin ? 'Dismiss as admin' : 'Make admin'}
                        onClick={() =>
                          void onUpdateGroupParticipants(
                            chat.jid,
                            [p.jid],
                            p.isAdmin ? 'demote' : 'promote'
                          ).then(setGroupDetails)
                        }
                        className="rounded p-1 text-[#54656f] hover:bg-black/10 dark:hover:bg-white/10"
                      >
                        {p.isAdmin ? <ShieldOff size={13} /> : <Shield size={13} />}
                      </button>
                      <button
                        type="button"
                        title="Remove from group"
                        onClick={() =>
                          void onUpdateGroupParticipants(chat.jid, [p.jid], 'remove').then(
                            setGroupDetails
                          )
                        }
                        className="rounded p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <UserMinus size={13} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Danger actions */}
        <div className="bg-white dark:bg-[#111b21] divide-y divide-[#f0f2f5] dark:divide-[#202c33]">
          {!chat.isGroup && !chat.isNewsletter && (
            <button
              type="button"
              onClick={() => void onBlockContact(!chat.blocked)}
              className="flex w-full items-center gap-3 px-5 py-3.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/20"
            >
              <Ban size={17} />
              <span>{chat.blocked ? `Unblock ${chat.name}` : `Block ${chat.name}`}</span>
            </button>
          )}
          {chat.isGroup && (
            <button
              type="button"
              onClick={() => {
                if (!confirmLeave) {
                  setConfirmLeave(true);
                  return;
                }
                void onLeaveGroup(chat.jid);
              }}
              className="flex w-full items-center gap-3 px-5 py-3.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/20"
            >
              <LogOut size={17} />
              <span>{confirmLeave ? 'Click again to exit group' : 'Exit group'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (!confirmClear) {
                setConfirmClear(true);
                return;
              }
              void onClearChat().then(() => setConfirmClear(false));
            }}
            className="flex w-full items-center gap-3 px-5 py-3.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/20"
          >
            <Eraser size={17} />
            <span>{confirmClear ? 'Click again to clear messages' : 'Clear chat'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (!confirmDelete) {
                setConfirmDelete(true);
                return;
              }
              void onDeleteChat();
            }}
            className="flex w-full items-center gap-3 px-5 py-3.5 text-sm font-medium text-red-600 dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/20"
          >
            <Trash2 size={17} />
            <span>{confirmDelete ? 'Click again to delete chat' : 'Delete chat'}</span>
          </button>
        </div>
      </div>
    </aside>
  );
}
