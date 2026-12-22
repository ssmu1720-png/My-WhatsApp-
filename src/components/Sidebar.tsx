import { useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArrowLeft,
  Ban,
  Bell,
  BellOff,
  BellRing,
  CalendarClock,
  Camera,
  Check,
  CheckCheck,
  ChevronDown,
  Eye,
  FolderPlus,
  HardDrive,
  Link2,
  Lock,
  LogOut,
  Megaphone,
  MessageSquarePlus,
  Mic,
  Moon,
  MoreVertical,
  Music2,
  Palette,
  Pencil,
  Phone,
  PhoneIncoming,
  PhoneMissed,
  Pin,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Trash2,
  Type,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import type {
  CallLogItem,
  ChatLabel,
  ChatSummary,
  ConnectionSnapshot,
  PresenceInfo,
  SearchMessageHit,
  StatusItem,
} from '../../shared/types.ts';
import {
  formatChatListTime,
  formatFileSize,
  formatLastSeen,
  formatTime,
  isSafeUrl,
} from '../lib/format.ts';
import {
  MESSAGE_TONE_OPTIONS,
  playMessageTone,
  previewRingtone,
  RINGTONE_OPTIONS,
  type MessageToneId,
  type RingtoneId,
} from '../lib/sounds.ts';
import {
  FONT_OPTIONS,
  THEME_PRESETS,
  type AppAppearance,
  type BubbleStyleId,
  type DensityId,
  type FontFamilyId,
  type FontSizeId,
  type ThemePresetId,
} from '../lib/theme.ts';
import { Avatar } from './Avatar.tsx';
import type { NavTab } from './NavRail.tsx';

type ChatFilter = string;

interface SidebarProps {
  activeTab: NavTab;
  chats: ChatSummary[];
  presence: Record<string, PresenceInfo>;
  statuses: StatusItem[];
  calls: CallLogItem[];
  blockedCount: number;
  connection: ConnectionSnapshot;
  activeChatJid: string | null;
  darkMode: boolean;
  appearance: AppAppearance;
  soundEnabled: boolean;
  onToggleTheme: () => void;
  onUpdateAppearance: (patch: Partial<AppAppearance>) => void;
  onOpenWallpaperPicker: () => void;
  onToggleSound: () => void;
  onSelectChat: (jid: string, focusMsgId?: string) => void;
  onSearchMessages: (q: string) => Promise<SearchMessageHit[]>;
  onUpdateChat: (
    jid: string,
    patch: { pinned?: boolean; archived?: boolean; muted?: boolean; favorite?: boolean }
  ) => Promise<void>;
  onMarkUnread: (jid: string) => Promise<void>;
  onMarkRead: (jid: string) => Promise<void>;
  onDeleteChat: (jid: string) => Promise<void>;
  onOpenNewChat: () => void;
  onOpenNewGroup: () => void;
  onOpenJoinGroup: () => void;
  onOpenStarred: () => void;
  onOpenPrivacy: () => void;
  onOpenBlocked: () => void;
  onOpenPostStatus: (tab?: 'text' | 'media' | 'voice' | 'music') => void;
  onViewStatus: (item: StatusItem) => void;
  onOpenProfile: () => void;
  onOpenLinking: () => void;
  onLogout: () => Promise<void>;
  onRejectCall: (callId: string, callFrom: string) => Promise<void>;
  onStartCall: (jid: string, name: string, isVideo: boolean) => void;
  onCreateCallLink: () => void;
  onOpenBroadcast?: () => void;
  onOpenQuickReplies?: () => void;
  onSyncSavedNames?: () => Promise<void>;
  drafts?: Record<string, string>;
  labels?: ChatLabel[];
  labelAssignments?: Record<string, string[]>;
  lockedChatJids?: string[];
  appLockEnabled?: boolean;
  scheduledCount?: number;
  reminderCount?: number;
  onOpenLabels?: () => void;
  onOpenAppLock?: () => void;
  onLockNow?: () => void;
  onOpenScheduled?: () => void;
  onOpenReminders?: () => void;
  onUnlockLockedFilter?: () => Promise<boolean>;
}

const PRESET_LIST = Object.values(THEME_PRESETS);

export function Sidebar({
  activeTab,
  chats,
  presence,
  statuses,
  calls,
  blockedCount,
  connection,
  activeChatJid,
  darkMode,
  appearance,
  soundEnabled,
  onToggleTheme,
  onUpdateAppearance,
  onOpenWallpaperPicker,
  onToggleSound,
  onSelectChat,
  onSearchMessages,
  onUpdateChat,
  onMarkUnread,
  onMarkRead,
  onDeleteChat,
  onOpenNewChat,
  onOpenNewGroup,
  onOpenJoinGroup,
  onOpenStarred,
  onOpenPrivacy,
  onOpenBlocked,
  onOpenPostStatus,
  onViewStatus,
  onOpenProfile,
  onOpenLinking,
  onLogout,
  onRejectCall,
  onStartCall,
  onCreateCallLink,
  onOpenBroadcast,
  onOpenQuickReplies,
  onSyncSavedNames,
  drafts = {},
  labels = [],
  labelAssignments = {},
  lockedChatJids = [],
  appLockEnabled = false,
  scheduledCount = 0,
  reminderCount = 0,
  onOpenLabels,
  onOpenAppLock,
  onLockNow,
  onOpenScheduled,
  onOpenReminders,
  onUnlockLockedFilter,
}: SidebarProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ChatFilter>('all');
  const [showArchived, setShowArchived] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [rowMenuJid, setRowMenuJid] = useState<string | null>(null);
  const [msgHits, setMsgHits] = useState<SearchMessageHit[]>([]);
  const [visibleCount, setVisibleCount] = useState(50);
  const [syncingNames, setSyncingNames] = useState(false);
  const [storageStats, setStorageStats] = useState<{ fileCount: number; totalBytes: number } | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [cacheNotice, setCacheNotice] = useState<string | null>(null);

  useEffect(() => {
    setVisibleCount(50);
  }, [search, filter, showArchived, activeTab]);

  useEffect(() => {
    if (activeTab !== 'settings') return;
    let cancelled = false;
    setCacheNotice(null);
    fetch('/api/storage/stats')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { fileCount?: number; totalBytes?: number } | null) => {
        if (!cancelled && d && typeof d.fileCount === 'number' && typeof d.totalBytes === 'number') {
          setStorageStats({ fileCount: d.fileCount, totalBytes: d.totalBytes });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeTab]);

  useEffect(() => {
    const q = search.trim();
    if (q.length < 2) {
      setMsgHits([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      void onSearchMessages(q)
        .then((hits) => {
          if (!cancelled) setMsgHits(hits);
        })
        .catch(() => {});
    }, 220);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [search, onSearchMessages]);

  const regularChats = useMemo(
    () => chats.filter((c) => !c.isNewsletter && !c.isBroadcast),
    [chats]
  );

  const archivedCount = useMemo(
    () => regularChats.filter((c) => c.archived).length,
    [regularChats]
  );

  const channels = useMemo(() => chats.filter((c) => c.isNewsletter), [chats]);

  const lockedSet = useMemo(() => new Set(lockedChatJids), [lockedChatJids]);

  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    return regularChats.filter((c) => {
      if (filter === 'locked') {
        if (!lockedSet.has(c.jid)) return false;
      } else {
        if (lockedSet.has(c.jid)) return false;
        if (showArchived ? !c.archived : c.archived) return false;
        if (filter === 'unread' && c.unreadCount <= 0) return false;
        if (filter === 'groups' && !c.isGroup) return false;
        if (filter === 'favorites' && !c.favorite) return false;
        if (filter.startsWith('label:')) {
          const targetId = filter.slice(6);
          if (!(labelAssignments[c.jid] ?? []).includes(targetId)) return false;
        }
      }
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q) ||
        c.lastMessagePreview.toLowerCase().includes(q)
      );
    });
  }, [regularChats, search, filter, showArchived, lockedSet, labelAssignments]);

  const visibleChats = useMemo(
    () => filteredChats.slice(0, visibleCount),
    [filteredChats, visibleCount]
  );

  const myStatuses = useMemo(
    () => statuses.filter((s) => s.fromMe).sort((a, b) => a.timestamp - b.timestamp),
    [statuses]
  );
  const groupedOtherStatuses = useMemo(() => {
    const map = new Map<string, StatusItem[]>();
    for (const s of statuses) {
      if (s.fromMe) continue;
      const list = map.get(s.authorJid) ?? [];
      list.push(s);
      map.set(s.authorJid, list);
    }
    return Array.from(map.values())
      .map((items) => {
        const sorted = [...items].sort((a, b) => a.timestamp - b.timestamp);
        const latest = sorted[sorted.length - 1];
        const hasUnviewed = sorted.some((x) => !x.viewed);
        return { authorJid: latest.authorJid, authorName: latest.authorName, items: sorted, latest, hasUnviewed };
      })
      .sort((a, b) => {
        if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
        return b.latest.timestamp - a.latest.timestamp;
      });
  }, [statuses]);

  const renderAck = (chat: ChatSummary) => {
    if (!chat.lastMessageFromMe || !chat.lastMessageAck) return null;
    if (chat.lastMessageAck === 'read' || chat.lastMessageAck === 'played') {
      return <CheckCheck size={14} className="shrink-0 text-[#53bdeb]" />;
    }
    if (chat.lastMessageAck === 'delivered') {
      return <CheckCheck size={14} className="shrink-0 text-[#8696a0]" />;
    }
    return <Check size={14} className="shrink-0 text-[#8696a0]" />;
  };

  if (activeTab === 'status') {
    return (
      <section className="relative flex h-full w-full flex-col bg-white dark:bg-[#0b1014] border-r border-[#e9edef] dark:border-[#1f2a30]">
        <header className="flex h-[60px] shrink-0 items-center justify-between px-4 border-b border-[#e9edef] dark:border-[#1f2a30]">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#111b21] dark:text-white">
            Updates
          </h1>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onOpenPostStatus('music')}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930] transition-colors"
              title="Add music status"
              aria-label="Add music status"
            >
              <Music2 size={18} />
            </button>
            <button
              type="button"
              onClick={() => onOpenPostStatus('voice')}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930] transition-colors"
              title="Record voice status"
              aria-label="Record voice status"
            >
              <Mic size={18} />
            </button>
            <button
              type="button"
              onClick={() => onOpenPostStatus('media')}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930] transition-colors"
              title="Upload photo or video status"
              aria-label="New status update"
            >
              <Camera size={19} />
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto wa-scroll pb-24 md:pb-16">
          <div className="px-4 pt-3.5 pb-2 flex items-center justify-between">
            <span className="text-[15px] font-semibold text-[#111b21] dark:text-white">
              Status
            </span>
            <button
              type="button"
              onClick={() => onOpenPostStatus('media')}
              className="text-xs font-semibold text-[var(--wa-accent)] hover:underline"
            >
              + Add update
            </button>
          </div>

          {/* Quick create strip matching latest WhatsApp */}
          <div className="grid grid-cols-4 gap-1.5 px-4 pb-3">
            {(
              [
                { tab: 'text', label: 'Text', icon: Pencil },
                { tab: 'media', label: 'Photo/Video', icon: Video },
                { tab: 'voice', label: 'Voice', icon: Mic },
                { tab: 'music', label: 'Music', icon: Music2 },
              ] as const
            ).map((q) => {
              const Icon = q.icon;
              return (
                <button
                  key={q.tab}
                  type="button"
                  onClick={() => onOpenPostStatus(q.tab)}
                  className="flex flex-col items-center justify-center gap-1 rounded-xl border border-[#e9edef] dark:border-[#243038] bg-[#f7f8f9] dark:bg-[#141c21] py-2 text-[#111b21] dark:text-[#e9edef] hover:border-[var(--wa-accent)] transition-colors"
                >
                  <Icon size={15} className="text-[var(--wa-accent)]" />
                  <span className="text-[10.5px] font-medium truncate w-full text-center px-1">
                    {q.label}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Horizontal grouped status card strip */}
          <div className="flex gap-2.5 overflow-x-auto no-scrollbar px-4 pb-3">
            {(() => {
              const latestMine = myStatuses[0];
              const mineIsImage =
                latestMine?.kind === 'image' &&
                Boolean(latestMine.mediaUrl && isSafeUrl(latestMine.mediaUrl));
              return (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => (latestMine ? onViewStatus(latestMine) : onOpenPostStatus('media'))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      if (latestMine) onViewStatus(latestMine);
                      else onOpenPostStatus('media');
                    }
                  }}
                  className={`relative flex h-[160px] w-[100px] shrink-0 cursor-pointer flex-col justify-between overflow-hidden rounded-2xl p-2.5 text-left transition-transform hover:scale-[1.02] ${
                    latestMine
                      ? 'text-white'
                      : 'border border-[#e9edef] dark:border-[#243038] bg-[#f4f6f8] dark:bg-[#161e24] text-[#111b21] dark:text-white'
                  }`}
                  style={
                    latestMine
                      ? {
                          backgroundColor: latestMine.backgroundColor || '#005c4b',
                          backgroundImage: mineIsImage
                            ? `linear-gradient(to bottom, rgba(0,0,0,0.35), rgba(0,0,0,0.72)), url("${latestMine.mediaUrl}")`
                            : 'linear-gradient(to bottom, rgba(0,0,0,0.12), rgba(0,0,0,0.62))',
                          backgroundSize: 'cover',
                          backgroundPosition: 'center',
                        }
                      : undefined
                  }
                >
                  <div className="relative w-fit">
                    <Avatar
                      jid={connection.me?.jid || 'me'}
                      name={connection.me?.name || 'My status'}
                      url={connection.me?.avatarUrl}
                      size="sm"
                    />
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenPostStatus('media');
                      }}
                      title="Add new status"
                      aria-label="Add new status"
                      className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] text-white ring-2 ring-[#f4f6f8] dark:ring-[#161e24] transition-transform hover:scale-110"
                    >
                      <Plus size={12} strokeWidth={2.7} />
                    </button>
                  </div>
                  {myStatuses.length > 0 && (
                    <span className="absolute top-2 right-2 rounded-full bg-black/55 px-1.5 py-0.5 text-[10px] font-bold text-white tabular-nums">
                      {myStatuses.length}
                    </span>
                  )}
                  <p className="text-[12px] font-semibold leading-tight drop-shadow-xs">
                    {myStatuses.length > 0 ? 'My status' : 'Add status'}
                  </p>
                </div>
              );
            })()}

            {groupedOtherStatuses.map((group) => {
              const st = group.latest;
              const isImage = st.kind === 'image' && Boolean(st.mediaUrl && isSafeUrl(st.mediaUrl));
              const hasMusic = Boolean(st.musicTitle || st.kind === 'audio');
              return (
                <button
                  key={group.authorJid}
                  type="button"
                  onClick={() => onViewStatus(st)}
                  className="relative flex h-[160px] w-[100px] shrink-0 flex-col justify-between overflow-hidden rounded-2xl p-2.5 text-left text-white transition-transform hover:scale-[1.02]"
                  style={{
                    backgroundColor: st.backgroundColor || '#1e293b',
                    backgroundImage: isImage
                      ? `linear-gradient(to bottom, rgba(0,0,0,0.35), rgba(0,0,0,0.72)), url("${st.mediaUrl}")`
                      : 'linear-gradient(to bottom, rgba(0,0,0,0.12), rgba(0,0,0,0.62))',
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                  }}
                >
                  <div className="flex w-full items-start justify-between">
                    <div
                      className={`w-fit rounded-full p-[2px] ${
                        !group.hasUnviewed ? 'ring-2 ring-white/40' : 'ring-2 ring-[var(--wa-accent)]'
                      }`}
                    >
                      <Avatar jid={group.authorJid} name={group.authorName} size="xs" lazyFetch />
                    </div>
                    {group.items.length > 1 && (
                      <span className="rounded-full bg-black/60 px-1.5 py-0.5 text-[10px] font-bold tabular-nums">
                        {group.items.length}
                      </span>
                    )}
                  </div>

                  {/* Center icon hint for video/audio/music */}
                  {st.kind === 'video' && (
                    <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-black/45">
                      <Video size={14} />
                    </div>
                  )}
                  {st.kind === 'audio' && (
                    <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-full bg-black/45">
                      {st.isVoiceNote ? <Mic size={14} /> : <Music2 size={14} />}
                    </div>
                  )}

                  <div>
                    {hasMusic && st.kind !== 'audio' && (
                      <div className="mb-1 inline-flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[9px] font-medium max-w-full">
                        <Music2 size={9} className="shrink-0" />
                        <span className="truncate">{st.musicTitle || 'Audio'}</span>
                      </div>
                    )}
                    <p className="line-clamp-2 text-[11.5px] font-semibold leading-tight drop-shadow">
                      {group.authorName}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Followed channels preview right inside Updates just like latest WhatsApp */}
          <div className="mt-2 border-t border-[#f0f2f5] dark:border-[#1f2a30] pt-3">
            <div className="flex items-center justify-between px-4 pb-2">
              <span className="text-[15px] font-semibold text-[#111b21] dark:text-white">
                Channels
              </span>
              <span className="text-xs tabular-nums text-[#667781] dark:text-[#8696a0]">
                {channels.length}
              </span>
            </div>

            {channels.length === 0 ? (
              <p className="px-4 py-6 text-xs text-[#667781] dark:text-[#8696a0]">
                Channels you follow will appear here automatically.
              </p>
            ) : (
              channels.slice(0, 12).map((ch) => (
                <button
                  key={ch.jid}
                  type="button"
                  onClick={() => onSelectChat(ch.jid)}
                  className={`flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors ${
                    activeChatJid === ch.jid
                      ? 'bg-[#f0f2f5] dark:bg-[#1a252c]'
                      : 'hover:bg-[#f5f6f6] dark:hover:bg-[#141c21]'
                  }`}
                >
                  <Avatar jid={ch.jid} name={ch.name} url={ch.avatarUrl} isNewsletter size="md" lazyFetch />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[15px] font-medium text-[#111b21] dark:text-white">
                        {ch.name}
                      </span>
                      <span className="shrink-0 text-[11px] tabular-nums text-[#667781] dark:text-[#8696a0]">
                        {formatChatListTime(ch.lastMessageTimestamp)}
                      </span>
                    </div>
                    <p className="mt-0.5 truncate text-[13px] text-[#667781] dark:text-[#8696a0]">
                      {ch.lastMessagePreview || 'Channel updates'}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Dual Floating Status FABs matching latest WhatsApp */}
        <div className="absolute bottom-20 md:bottom-5 right-5 flex flex-col items-center gap-3">
          <button
            type="button"
            onClick={() => onOpenPostStatus('text')}
            className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#f0f2f5] dark:bg-[#202c33] text-[#111b21] dark:text-white shadow-md hover:scale-105 transition-transform border border-[#e9edef] dark:border-[#2a3942]"
            title="New text status"
            aria-label="New text status"
          >
            <Pencil size={17} />
          </button>
          <button
            type="button"
            onClick={() => onOpenPostStatus('media')}
            className="flex h-13 w-13 items-center justify-center rounded-2xl bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] text-white shadow-lg transition-transform hover:scale-105"
            title="Upload photo, video, voice or music status"
            aria-label="Post status"
          >
            <Camera size={22} />
          </button>
        </div>
      </section>
    );
  }

  if (activeTab === 'channels') {
    return (
      <section className="flex h-full w-full flex-col bg-white dark:bg-[#0b1014] border-r border-[#e9edef] dark:border-[#1f2a30]">
        <header className="flex h-[60px] shrink-0 items-center justify-between px-4 border-b border-[#e9edef] dark:border-[#1f2a30]">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#111b21] dark:text-white">
            Channels
          </h1>
          <span className="text-xs tabular-nums text-[#667781] dark:text-[#8696a0]">
            {channels.length}
          </span>
        </header>

        <div className="flex-1 overflow-y-auto wa-scroll pb-16 md:pb-4">
          {channels.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#1a252c] text-[#54656f] dark:text-[#8696a0]">
                <Radio size={26} />
              </div>
              <p className="mt-4 text-sm font-medium text-[#111b21] dark:text-white">
                No channels synced yet
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-[#667781] dark:text-[#8696a0]">
                WhatsApp channels you follow will appear here automatically once synced.
              </p>
            </div>
          ) : (
            channels.map((ch) => (
              <button
                key={ch.jid}
                type="button"
                onClick={() => onSelectChat(ch.jid)}
                className={`flex w-full items-center gap-3 px-4 py-3 text-left transition-colors ${
                  activeChatJid === ch.jid
                    ? 'bg-[#f0f2f5] dark:bg-[#1a252c]'
                    : 'hover:bg-[#f5f6f6] dark:hover:bg-[#141c21]'
                }`}
              >
                <Avatar jid={ch.jid} name={ch.name} url={ch.avatarUrl} isNewsletter size="md" lazyFetch />
                <div className="min-w-0 flex-1 border-b border-[#f0f2f5] dark:border-[#1f2a30] pb-3 -mb-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[15px] font-medium text-[#111b21] dark:text-white">
                      {ch.name}
                    </span>
                    <span className="shrink-0 text-[11px] tabular-nums text-[#667781] dark:text-[#8696a0]">
                      {formatChatListTime(ch.lastMessageTimestamp)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between gap-2">
                    <p className="truncate text-[13px] text-[#667781] dark:text-[#8696a0]">
                      {ch.lastMessagePreview || 'Channel updates'}
                    </p>
                    {ch.unreadCount > 0 && (
                      <span className="shrink-0 flex min-w-[20px] h-[20px] items-center justify-center rounded-full bg-[var(--wa-accent)] px-1.5 text-[11px] font-semibold tabular-nums text-white">
                        {ch.unreadCount > 99 ? '99+' : ch.unreadCount}
                      </span>
                    )}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </section>
    );
  }

  if (activeTab === 'calls') {
    const recentContacts = regularChats.filter((c) => !c.isGroup).slice(0, 8);
    return (
      <section className="relative flex h-full w-full flex-col bg-white dark:bg-[#0b1014] border-r border-[#e9edef] dark:border-[#1f2a30]">
        <header className="flex h-[60px] shrink-0 items-center justify-between px-4 border-b border-[#e9edef] dark:border-[#1f2a30]">
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[#111b21] dark:text-white">
            Calls
          </h1>
          <button
            type="button"
            onClick={onOpenNewChat}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930]"
            title="Start a call"
            aria-label="New call"
          >
            <Phone size={19} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto wa-scroll pb-20 md:pb-6">
          {/* Create Call Link Card (matches WhatsApp 2025/2026 Guest Calling) */}
          <button
            type="button"
            onClick={onCreateCallLink}
            className="flex w-full items-center gap-3.5 px-4 py-3.5 text-left border-b border-[#f0f2f5] dark:border-[#1f2a30] hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
          >
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)] text-white shadow-sm">
              <Link2 size={20} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-[#111b21] dark:text-white">
                Create call link
              </p>
              <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                Start a live browser voice or video call & share the link
              </p>
            </div>
          </button>

          <div className="px-4 pt-3.5 pb-1.5 text-[13px] font-semibold text-[#667781] dark:text-[#8696a0]">
            Recent
          </div>

          {calls.length === 0 ? (
            <div className="px-6 py-8 text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#1a252c] text-[#54656f] dark:text-[#8696a0]">
                <PhoneIncoming size={22} />
              </div>
              <p className="mt-3 text-sm font-medium text-[#111b21] dark:text-white">
                No call history yet
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#667781] dark:text-[#8696a0]">
                Incoming calls appear live here. Tap a contact below to open a voice or video call screen.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[#f0f2f5] dark:divide-[#1f2a30]">
              {calls.map((c) => {
                const missed = c.status === 'timeout' || c.status === 'reject';
                return (
                  <div
                    key={c.id}
                    className="flex items-center gap-3 px-4 py-3 hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
                  >
                    <Avatar jid={c.chatJid} name={c.callerName} size="md" lazyFetch />
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-[15px] font-medium ${
                          missed
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-[#111b21] dark:text-white'
                        }`}
                      >
                        {c.callerName}
                      </p>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs text-[#667781] dark:text-[#8696a0] tabular-nums">
                        {missed ? (
                          <PhoneMissed size={13} className="text-red-500" />
                        ) : (
                          <PhoneIncoming size={13} className="text-[var(--wa-accent)]" />
                        )}
                        <span>{c.isVideo ? 'Video' : 'Voice'}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {formatChatListTime(c.timestamp)} {formatTime(c.timestamp)}
                        </span>
                      </div>
                    </div>
                    {c.status === 'offer' || c.status === 'ringing' ? (
                      <button
                        type="button"
                        onClick={() => void onRejectCall(c.id, c.chatJid)}
                        className="rounded-full bg-red-600 hover:bg-red-700 px-3 py-1.5 text-xs font-medium text-white transition-colors whitespace-nowrap"
                      >
                        Decline
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onStartCall(c.chatJid, c.callerName, c.isVideo)}
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--wa-accent)] hover:bg-[var(--wa-accent)]/12"
                        aria-label={`Call ${c.callerName}`}
                      >
                        {c.isVideo ? <Video size={18} /> : <Phone size={17} />}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {recentContacts.length > 0 && (
            <div className="mt-3 border-t border-[#f0f2f5] dark:border-[#1f2a30] pt-3">
              <div className="px-4 pb-1.5 text-[13px] font-semibold text-[#667781] dark:text-[#8696a0]">
                Quick call
              </div>
              {recentContacts.map((ch) => (
                <div
                  key={ch.jid}
                  className="flex items-center gap-3 px-4 py-2.5 hover:bg-[#f5f6f6] dark:hover:bg-[#141c21]"
                >
                  <Avatar jid={ch.jid} name={ch.name} url={ch.avatarUrl} size="sm" lazyFetch />
                  <span className="min-w-0 flex-1 truncate text-[14.5px] font-medium text-[#111b21] dark:text-white">
                    {ch.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => onStartCall(ch.jid, ch.name, false)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--wa-accent)] hover:bg-[var(--wa-accent)]/12"
                    title="Voice call"
                    aria-label={`Voice call ${ch.name}`}
                  >
                    <Phone size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => onStartCall(ch.jid, ch.name, true)}
                    className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--wa-accent)] hover:bg-[var(--wa-accent)]/12"
                    title="Video call"
                    aria-label={`Video call ${ch.name}`}
                  >
                    <Video size={17} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  if (activeTab === 'settings') {
    const renderSwitch = (checked: boolean) => (
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-[var(--wa-accent)]' : 'bg-[#cbd5db] dark:bg-[#2a3942]'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition-transform ${
            checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
          }`}
        />
      </span>
    );

    const handleToggleDesktopNotifications = () => {
      if (appearance.desktopNotifications) {
        onUpdateAppearance({ desktopNotifications: false });
        return;
      }
      if (typeof window !== 'undefined' && 'Notification' in window) {
        if (Notification.permission === 'granted') {
          onUpdateAppearance({ desktopNotifications: true });
        } else if (Notification.permission !== 'denied') {
          void Notification.requestPermission().then((perm) => {
            if (perm === 'granted') {
              onUpdateAppearance({ desktopNotifications: true });
            }
          });
        } else {
          onUpdateAppearance({ desktopNotifications: false });
        }
      }
    };

    const handleClearCache = async () => {
      setClearingCache(true);
      setCacheNotice(null);
      try {
        const res = await fetch('/api/media/clear-cache', { method: 'POST' });
        if (res.ok) {
          const data = (await res.json()) as { deletedFiles?: number; freedBytes?: number };
          setStorageStats({ fileCount: 0, totalBytes: 0 });
          const freed = data.freedBytes ? formatFileSize(data.freedBytes) : '0 B';
          setCacheNotice(`Cleared ${data.deletedFiles ?? 0} files (${freed})`);
        }
      } catch {
        setCacheNotice('Could not clear cache');
      } finally {
        setClearingCache(false);
      }
    };

    return (
      <section className="flex h-full w-full flex-col bg-white dark:bg-[#0b1014] border-r border-[#e9edef] dark:border-[#1f2a30]">
        <header className="flex h-[60px] shrink-0 items-center justify-between px-4 border-b border-[#e9edef] dark:border-[#1f2a30]">
          <h1 className="font-luxury text-[22px] font-bold tracking-[-0.02em] text-[#111b21] dark:text-white">
            Settings
          </h1>
          <span className="text-[11px] font-mono tabular-nums text-[#667781] dark:text-[#8696a0]">
            {connection.status === 'open' ? 'Connected' : 'Offline'}
          </span>
        </header>

        <div className="flex-1 overflow-y-auto wa-scroll pb-20 md:pb-6">
          {/* Profile card */}
          <button
            type="button"
            onClick={onOpenProfile}
            className="flex w-full items-center gap-3.5 px-4 py-4 text-left border-b border-[#e9edef] dark:border-[#1f2a30] hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
          >
            <Avatar
              jid={connection.me?.jid || 'me'}
              name={connection.me?.name || 'You'}
              url={connection.me?.avatarUrl}
              size="lg"
              isOnline={connection.status === 'open'}
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-base font-semibold text-[#111b21] dark:text-white">
                {connection.me?.name || 'Not linked'}
              </p>
              <p className="truncate text-xs font-mono tabular-nums text-[#667781] dark:text-[#8696a0]">
                {connection.me?.phone || 'Tap to edit profile'}
              </p>
              <p className="mt-0.5 truncate text-xs text-[#667781] dark:text-[#8696a0]">
                {connection.me?.about || 'Hey there! I am using WhatsApp.'}
              </p>
            </div>
            <Pencil size={15} className="shrink-0 text-[#8696a0]" />
          </button>

          {/* Typography & Appearance */}
          <div className="px-4 pt-4 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#667781] dark:text-[#8696a0]">
            Appearance & Luxury Typography
          </div>
          <div className="border-b border-[#e9edef] dark:border-[#1f2a30] px-4 pb-4 space-y-4">
            {/* Font selector */}
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#3b4a54] dark:text-[#d1d7db]">
                <Type size={14} className="text-[var(--wa-accent)]" />
                <span>App font</span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {FONT_OPTIONS.map((font) => {
                  const active = appearance.fontFamily === font.id;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() => onUpdateAppearance({ fontFamily: font.id as FontFamilyId })}
                      className={`flex flex-col items-center gap-0.5 rounded-xl border px-2 py-2.5 transition-colors ${
                        active
                          ? 'border-[var(--wa-accent)] bg-[var(--wa-soft-bg-light)] dark:bg-[var(--wa-soft-bg-dark)]'
                          : 'border-[#e9edef] dark:border-[#1f2a30] hover:bg-[#f5f6f6] dark:hover:bg-[#141c21]'
                      }`}
                    >
                      <span
                        className="text-lg font-semibold leading-none text-[#111b21] dark:text-white"
                        style={{ fontFamily: font.stack }}
                      >
                        {font.sample}
                      </span>
                      <span className="mt-1 text-[10.5px] font-medium text-[#54656f] dark:text-[#aebac1] truncate w-full text-center">
                        {font.label.split(' ')[0]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Text size & Density */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <span className="text-[11.5px] font-medium text-[#54656f] dark:text-[#aebac1]">
                  Text size
                </span>
                <div className="grid grid-cols-3 rounded-xl bg-[#f0f2f5] dark:bg-[#161f25] p-0.5">
                  {(['compact', 'normal', 'large'] as FontSizeId[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      onClick={() => onUpdateAppearance({ fontSize: sz })}
                      className={`rounded-lg py-1 text-[10.5px] font-semibold capitalize transition-colors ${
                        appearance.fontSize === sz
                          ? 'bg-white dark:bg-[#233138] text-[#111b21] dark:text-white shadow-xs'
                          : 'text-[#667781] dark:text-[#8696a0]'
                      }`}
                    >
                      {sz === 'compact' ? 'S' : sz === 'normal' ? 'M' : 'L'}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="text-[11.5px] font-medium text-[#54656f] dark:text-[#aebac1]">
                  Bubble style
                </span>
                <div className="grid grid-cols-3 rounded-xl bg-[#f0f2f5] dark:bg-[#161f25] p-0.5">
                  {(['rounded', 'classic', 'sharp'] as BubbleStyleId[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => onUpdateAppearance({ bubbleStyle: st })}
                      className={`rounded-lg py-1 text-[10.5px] font-semibold capitalize transition-colors ${
                        appearance.bubbleStyle === st
                          ? 'bg-white dark:bg-[#233138] text-[#111b21] dark:text-white shadow-xs'
                          : 'text-[#667781] dark:text-[#8696a0]'
                      }`}
                    >
                      {st === 'rounded' ? 'Soft' : st === 'classic' ? 'Std' : 'Crisp'}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* List Density */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-[#111b21] dark:text-white">Chat list density</p>
                <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                  {appearance.density === 'compact' ? 'More chats visible' : 'Spacious layout'}
                </p>
              </div>
              <div className="flex rounded-xl bg-[#f0f2f5] dark:bg-[#161f25] p-0.5">
                {(['comfortable', 'compact'] as DensityId[]).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onUpdateAppearance({ density: d })}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold capitalize transition-colors ${
                      appearance.density === d
                        ? 'bg-white dark:bg-[#233138] text-[#111b21] dark:text-white shadow-xs'
                        : 'text-[#667781] dark:text-[#8696a0]'
                    }`}
                  >
                    {d === 'comfortable' ? 'Relaxed' : 'Compact'}
                  </button>
                ))}
              </div>
            </div>

            {/* Accent Color */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#3b4a54] dark:text-[#d1d7db]">
                  <Palette size={14} className="text-[var(--wa-accent)]" />
                  <span>Accent color</span>
                </div>
                <button
                  type="button"
                  onClick={onOpenWallpaperPicker}
                  className="text-xs font-semibold text-[var(--wa-accent)] hover:underline"
                >
                  Wallpaper
                </button>
              </div>
              <div className="grid grid-cols-4 gap-2">
                {PRESET_LIST.map((preset) => {
                  const active = appearance.preset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onUpdateAppearance({ preset: preset.id as ThemePresetId })}
                      className={`flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors ${
                        active
                          ? 'border-[var(--wa-accent)] bg-[#f5f7f9] dark:bg-[#161f25]'
                          : 'border-[#e9edef] dark:border-[#1f2a30] hover:bg-[#f5f6f6] dark:hover:bg-[#141c21]'
                      }`}
                    >
                      <span
                        className="flex h-6 w-6 items-center justify-center rounded-full text-white shadow-xs"
                        style={{ backgroundColor: preset.outBubbleDark }}
                      >
                        {active && <Check size={13} strokeWidth={3} />}
                      </span>
                      <span className="text-[10px] font-medium text-[#54656f] dark:text-[#aebac1] truncate w-full text-center">
                        {preset.label.split(' ')[1] || preset.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Wallpaper dimming slider */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#54656f] dark:text-[#aebac1]">
                  Wallpaper dimming
                </span>
                <span className="font-mono tabular-nums text-[#667781] dark:text-[#8696a0]">
                  {appearance.wallpaperDim}%
                </span>
              </div>
              <input
                type="range"
                min={10}
                max={90}
                step={2}
                value={appearance.wallpaperDim}
                onChange={(e) => onUpdateAppearance({ wallpaperDim: Number(e.target.value) })}
                className="w-full accent-[var(--wa-accent)] cursor-pointer"
                aria-label="Wallpaper dimming"
              />
            </div>

            {/* Light / Dark switch */}
            <button
              type="button"
              onClick={onToggleTheme}
              className="flex w-full items-center justify-between rounded-xl border border-[#e9edef] dark:border-[#1f2a30] px-3 py-2.5 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-2.5">
                {darkMode ? (
                  <Sun size={16} className="text-amber-400" />
                ) : (
                  <Moon size={16} className="text-[#54656f]" />
                )}
                <span className="text-sm font-medium text-[#111b21] dark:text-white">
                  {darkMode ? 'Dark mode' : 'Light mode'}
                </span>
              </div>
              {renderSwitch(darkMode)}
            </button>
          </div>

          {/* Chats & Presence Preferences */}
          <div className="px-4 pt-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#667781] dark:text-[#8696a0]">
            Chats & Presence
          </div>
          <div className="divide-y divide-[#f0f2f5] dark:divide-[#1f2a30] border-b border-[#e9edef] dark:border-[#1f2a30]">
            <button
              type="button"
              onClick={() => onUpdateAppearance({ showOnlineBadges: !appearance.showOnlineBadges })}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3 pr-2">
                <Eye size={17} className="text-[var(--wa-accent)] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    Online & last seen badges
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    Show green presence dots in chats & list
                  </p>
                </div>
              </div>
              {renderSwitch(appearance.showOnlineBadges)}
            </button>

            <button
              type="button"
              onClick={() => onUpdateAppearance({ enterToSend: !appearance.enterToSend })}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3 pr-2">
                <Send size={16} className="text-[#54656f] dark:text-[#aebac1] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    Enter key sends message
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    {appearance.enterToSend ? 'Shift+Enter for new line' : 'Ctrl/Cmd+Enter to send'}
                  </p>
                </div>
              </div>
              {renderSwitch(appearance.enterToSend)}
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateAppearance({ sendTypingIndicators: !appearance.sendTypingIndicators })
              }
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3 pr-2">
                <MessageSquarePlus size={17} className="text-[#54656f] dark:text-[#aebac1] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    Typing indicators
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    Share when you are typing in a chat
                  </p>
                </div>
              </div>
              {renderSwitch(appearance.sendTypingIndicators)}
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateAppearance({ autoDownloadMedia: !appearance.autoDownloadMedia })
              }
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3 pr-2">
                <HardDrive size={17} className="text-[#54656f] dark:text-[#aebac1] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    Auto-cache recent media
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    Faster photo, video & sticker previews
                  </p>
                </div>
              </div>
              {renderSwitch(appearance.autoDownloadMedia)}
            </button>
          </div>

          {/* Notifications & Storage */}
          <div className="px-4 pt-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#667781] dark:text-[#8696a0]">
            Notifications & Storage
          </div>
          <div className="divide-y divide-[#f0f2f5] dark:divide-[#1f2a30] border-b border-[#e9edef] dark:border-[#1f2a30]">
            <button
              type="button"
              onClick={onToggleSound}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3 pr-2">
                {soundEnabled ? (
                  <Volume2 size={17} className="text-[var(--wa-accent)] shrink-0" />
                ) : (
                  <VolumeX size={17} className="text-[#54656f] dark:text-[#aebac1] shrink-0" />
                )}
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    Message sounds
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    {soundEnabled ? 'Chime on incoming messages' : 'Muted'}
                  </p>
                </div>
              </div>
              {renderSwitch(soundEnabled)}
            </button>

            <button
              type="button"
              onClick={handleToggleDesktopNotifications}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3 pr-2">
                <Bell size={17} className="text-[#54656f] dark:text-[#aebac1] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    Desktop alerts
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    Browser notifications when tab is hidden
                  </p>
                </div>
              </div>
              {renderSwitch(appearance.desktopNotifications)}
            </button>

            <button
              type="button"
              onClick={() => onUpdateAppearance({ inAppBanners: !appearance.inAppBanners })}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3 pr-2">
                <BellRing size={17} className="text-[var(--wa-accent)] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    In-app message banners
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    Mute-aware floating previews
                  </p>
                </div>
              </div>
              {renderSwitch(appearance.inAppBanners)}
            </button>

            <button
              type="button"
              onClick={() => onUpdateAppearance({ sendSound: !appearance.sendSound })}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3 pr-2">
                <Send size={16} className="text-[#54656f] dark:text-[#aebac1] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    Sent message click
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    Subtle sound when messages send
                  </p>
                </div>
              </div>
              {renderSwitch(appearance.sendSound)}
            </button>

            {/* Tone, Group Tone, Ringtone & Volume */}
            <div className="space-y-3 px-4 py-3.5">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#54656f] dark:text-[#aebac1]">
                    Sound volume
                  </span>
                  <span className="font-mono tabular-nums text-[#667781] dark:text-[#8696a0]">
                    {appearance.soundVolume}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={appearance.soundVolume}
                  onChange={(e) => onUpdateAppearance({ soundVolume: Number(e.target.value) })}
                  className="w-full accent-[var(--wa-accent)] cursor-pointer"
                  aria-label="Sound volume"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11.5px] font-medium text-[#54656f] dark:text-[#aebac1]">
                  Message tone
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={appearance.messageTone}
                    onChange={(e) => {
                      const val = e.target.value as MessageToneId;
                      onUpdateAppearance({ messageTone: val });
                      playMessageTone(val, appearance.soundVolume, true);
                    }}
                    className="flex-1 rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-[#f7f8fa] dark:bg-[#161f25] px-2.5 py-1.5 text-xs text-[#111b21] dark:text-white outline-none"
                  >
                    {MESSAGE_TONE_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => playMessageTone(appearance.messageTone, appearance.soundVolume, true)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#e9edef] dark:border-[#2a3942] text-[var(--wa-accent)] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930]"
                    title="Preview message tone"
                  >
                    <Play size={13} />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11.5px] font-medium text-[#54656f] dark:text-[#aebac1]">
                  Group tone
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={appearance.groupTone}
                    onChange={(e) => {
                      const val = e.target.value as MessageToneId;
                      onUpdateAppearance({ groupTone: val });
                      playMessageTone(val, appearance.soundVolume, true);
                    }}
                    className="flex-1 rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-[#f7f8fa] dark:bg-[#161f25] px-2.5 py-1.5 text-xs text-[#111b21] dark:text-white outline-none"
                  >
                    {MESSAGE_TONE_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => playMessageTone(appearance.groupTone, appearance.soundVolume, true)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#e9edef] dark:border-[#2a3942] text-[var(--wa-accent)] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930]"
                    title="Preview group tone"
                  >
                    <Play size={13} />
                  </button>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-[11.5px] font-medium text-[#54656f] dark:text-[#aebac1]">
                  Call ringtone
                </label>
                <div className="flex items-center gap-2">
                  <select
                    value={appearance.ringtone}
                    onChange={(e) => {
                      const val = e.target.value as RingtoneId;
                      onUpdateAppearance({ ringtone: val });
                      previewRingtone(val, appearance.soundVolume);
                    }}
                    className="flex-1 rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-[#f7f8fa] dark:bg-[#161f25] px-2.5 py-1.5 text-xs text-[#111b21] dark:text-white outline-none"
                  >
                    {RINGTONE_OPTIONS.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() => previewRingtone(appearance.ringtone, appearance.soundVolume)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-[#e9edef] dark:border-[#2a3942] text-[var(--wa-accent)] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930]"
                    title="Preview ringtone"
                  >
                    <Play size={13} />
                  </button>
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() =>
                onUpdateAppearance({ smartRepliesEnabled: !appearance.smartRepliesEnabled })
              }
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3 pr-2">
                <Sparkles size={17} className="text-[var(--wa-accent)] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    AI smart replies
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    One-tap reply suggestions above composer
                  </p>
                </div>
              </div>
              {renderSwitch(appearance.smartRepliesEnabled)}
            </button>

            <button
              type="button"
              onClick={() =>
                onUpdateAppearance({ linkPreviewsEnabled: !appearance.linkPreviewsEnabled })
              }
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3 pr-2">
                <Link2 size={17} className="text-[#54656f] dark:text-[#aebac1] shrink-0" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    Rich link previews
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    Show title cards for shared links
                  </p>
                </div>
              </div>
              {renderSwitch(appearance.linkPreviewsEnabled)}
            </button>

            <div className="flex items-center justify-between px-4 py-3 gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#111b21] dark:text-white">
                  Media cache
                </p>
                <p className="text-xs text-[#667781] dark:text-[#8696a0] tabular-nums">
                  {cacheNotice
                    ? cacheNotice
                    : storageStats
                      ? `${storageStats.fileCount} files · ${formatFileSize(storageStats.totalBytes) || '0 B'}`
                      : 'Calculating…'}
                </p>
              </div>
              <button
                type="button"
                disabled={clearingCache}
                onClick={() => void handleClearCache()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-[#e9edef] dark:border-[#2a3942] px-2.5 py-1.5 text-xs font-medium text-[#54656f] dark:text-[#aebac1] hover:border-red-400 hover:text-red-500 transition-colors disabled:opacity-50"
              >
                <Trash2 size={13} />
                <span>{clearingCache ? 'Clearing…' : 'Clear'}</span>
              </button>
            </div>
          </div>

          {/* App Lock & Productivity */}
          <div className="px-4 pt-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#667781] dark:text-[#8696a0]">
            App Lock & Productivity
          </div>
          <div className="divide-y divide-[#f0f2f5] dark:divide-[#1f2a30] border-b border-[#e9edef] dark:border-[#1f2a30]">
            {onOpenAppLock && (
              <div className="flex items-center justify-between px-4 py-3 gap-2">
                <button
                  type="button"
                  onClick={onOpenAppLock}
                  className="flex flex-1 items-center gap-3 text-left"
                >
                  <ShieldCheck size={17} className="text-[var(--wa-accent)] shrink-0" />
                  <div>
                    <p className="text-sm font-medium text-[#111b21] dark:text-white">
                      App & Chat Lock
                    </p>
                    <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                      {appLockEnabled
                        ? `Passcode active · ${lockedChatJids.length} locked chat${lockedChatJids.length === 1 ? '' : 's'}`
                        : 'Protect the app & private chats with a PIN'}
                    </p>
                  </div>
                </button>
                {appLockEnabled && onLockNow ? (
                  <button
                    type="button"
                    onClick={onLockNow}
                    className="rounded-lg bg-[var(--wa-accent)]/12 px-2.5 py-1.5 text-xs font-semibold text-[var(--wa-accent)] hover:bg-[var(--wa-accent)]/20"
                  >
                    Lock now
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenAppLock}
                    className="text-xs font-medium text-[var(--wa-accent)]"
                  >
                    {appLockEnabled ? 'Manage' : 'Set PIN'}
                  </button>
                )}
              </div>
            )}

            {onOpenScheduled && (
              <button
                type="button"
                onClick={onOpenScheduled}
                className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <CalendarClock size={17} className="text-[#54656f] dark:text-[#aebac1]" />
                  <div>
                    <p className="text-sm font-medium text-[#111b21] dark:text-white">
                      Scheduled messages
                    </p>
                    <p className="text-xs text-[#667781] dark:text-[#8696a0] tabular-nums">
                      {scheduledCount} queued
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--wa-accent)]">Open</span>
              </button>
            )}

            {onOpenReminders && (
              <button
                type="button"
                onClick={onOpenReminders}
                className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <Bell size={17} className="text-[#54656f] dark:text-[#aebac1]" />
                  <div>
                    <p className="text-sm font-medium text-[#111b21] dark:text-white">
                      Message reminders
                    </p>
                    <p className="text-xs text-[#667781] dark:text-[#8696a0] tabular-nums">
                      {reminderCount} active
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--wa-accent)]">View</span>
              </button>
            )}

            {onOpenLabels && (
              <button
                type="button"
                onClick={onOpenLabels}
                className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <FolderPlus size={17} className="text-[#54656f] dark:text-[#aebac1]" />
                  <div>
                    <p className="text-sm font-medium text-[#111b21] dark:text-white">
                      Custom chat lists
                    </p>
                    <p className="text-xs text-[#667781] dark:text-[#8696a0] tabular-nums">
                      {labels.length} folder{labels.length === 1 ? '' : 's'}
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--wa-accent)]">Manage</span>
              </button>
            )}
          </div>

          {/* Tools & Contacts */}
          <div className="px-4 pt-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#667781] dark:text-[#8696a0]">
            Tools & Contacts
          </div>
          <div className="divide-y divide-[#f0f2f5] dark:divide-[#1f2a30] border-b border-[#e9edef] dark:border-[#1f2a30]">
            {onSyncSavedNames && (
              <button
                type="button"
                disabled={syncingNames}
                onClick={() => {
                  setSyncingNames(true);
                  void onSyncSavedNames().finally(() => setSyncingNames(false));
                }}
                className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors disabled:opacity-60"
              >
                <div className="flex items-center gap-3">
                  <RefreshCw
                    size={17}
                    className={`text-[var(--wa-accent)] ${syncingNames ? 'animate-spin' : ''}`}
                  />
                  <div>
                    <p className="text-sm font-medium text-[#111b21] dark:text-white">
                      Sync saved names
                    </p>
                    <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                      Refresh phone-book labels across chats & groups
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--wa-accent)]">
                  {syncingNames ? 'Syncing…' : 'Sync'}
                </span>
              </button>
            )}

            {onOpenBroadcast && (
              <button
                type="button"
                onClick={onOpenBroadcast}
                className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <Megaphone size={17} className="text-[#54656f] dark:text-[#aebac1]" />
                  <div>
                    <p className="text-sm font-medium text-[#111b21] dark:text-white">
                      New broadcast
                    </p>
                    <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                      Send one message to up to 50 chats
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--wa-accent)]">Open</span>
              </button>
            )}

            {onOpenQuickReplies && (
              <button
                type="button"
                onClick={onOpenQuickReplies}
                className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
              >
                <div className="flex items-center gap-3">
                  <Zap size={17} className="text-[#54656f] dark:text-[#aebac1]" />
                  <div>
                    <p className="text-sm font-medium text-[#111b21] dark:text-white">
                      Quick replies
                    </p>
                    <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                      Manage one-tap message templates
                    </p>
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--wa-accent)]">Manage</span>
              </button>
            )}
          </div>

          {/* Account & Privacy */}
          <div className="px-4 pt-3.5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-[#667781] dark:text-[#8696a0]">
            Account & Privacy
          </div>
          <div className="divide-y divide-[#f0f2f5] dark:divide-[#1f2a30]">
            <button
              type="button"
              onClick={onOpenPrivacy}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3">
                <Lock size={17} className="text-[#54656f] dark:text-[#aebac1]" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">Privacy</p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    Last seen, profile photo, read receipts
                  </p>
                </div>
              </div>
              <span className="text-xs font-medium text-[var(--wa-accent)]">Edit</span>
            </button>

            <button
              type="button"
              onClick={onOpenBlocked}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3">
                <Ban size={17} className="text-[#54656f] dark:text-[#aebac1]" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    Blocked contacts
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0] tabular-nums">
                    {blockedCount} blocked
                  </p>
                </div>
              </div>
              <span className="text-xs font-medium text-[var(--wa-accent)]">Manage</span>
            </button>

            <button
              type="button"
              onClick={onOpenLinking}
              className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
            >
              <div className="flex items-center gap-3">
                <Link2 size={17} className="text-[#54656f] dark:text-[#aebac1]" />
                <div>
                  <p className="text-sm font-medium text-[#111b21] dark:text-white">
                    Linked device
                  </p>
                  <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                    {connection.status === 'open' ? 'Connected directly to WhatsApp' : 'Not connected'}
                  </p>
                </div>
              </div>
              <span className="text-xs font-medium text-[var(--wa-accent)]">Manage</span>
            </button>

            <button
              type="button"
              onClick={() => void onLogout()}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-left text-red-600 dark:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/25 transition-colors"
            >
              <LogOut size={17} />
              <span className="text-sm font-medium">Log out & unlink device</span>
            </button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="relative flex h-full w-full flex-col bg-white dark:bg-[#0b1014] border-r border-[#e9edef] dark:border-[#1f2a30]">
      <header className="relative flex h-[60px] shrink-0 items-center justify-between px-4">
        <div className="flex items-center gap-2">
          {showArchived && (
            <button
              type="button"
              onClick={() => setShowArchived(false)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930]"
              aria-label="Back to chats"
            >
              <ArrowLeft size={20} />
            </button>
          )}
          <h1 className="text-[22px] font-bold tracking-[-0.02em] text-[var(--wa-accent)] dark:text-white">
            {showArchived ? 'Archived' : 'WhatsApp'}
          </h1>
        </div>

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={() => onOpenPostStatus('media')}
            className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930] transition-colors"
            title="Camera / Status"
            aria-label="New status"
          >
            <Camera size={19} />
          </button>

          <button
            type="button"
            onClick={onOpenNewChat}
            className="hidden md:flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930] transition-colors"
            title="New chat"
            aria-label="New chat"
          >
            <MessageSquarePlus size={19} />
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((o) => !o)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-[#f0f2f5] dark:hover:bg-[#1f2930] transition-colors"
              title="Menu"
              aria-label="Open menu"
            >
              <MoreVertical size={19} />
            </button>
            {menuOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
                <div className="wa-menu-shadow absolute right-0 top-10 z-30 w-52 rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-white dark:bg-[#233138] py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenNewGroup();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Users size={15} />
                    <span>New group</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenJoinGroup();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Link2 size={15} />
                    <span>Join group by link</span>
                  </button>
                  {onOpenBroadcast && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenBroadcast();
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                    >
                      <Megaphone size={15} />
                      <span>New broadcast</span>
                    </button>
                  )}
                  {onOpenQuickReplies && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenQuickReplies();
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                    >
                      <Zap size={15} />
                      <span>Quick replies</span>
                    </button>
                  )}
                  {onSyncSavedNames && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        void onSyncSavedNames();
                      }}
                      className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                    >
                      <RefreshCw size={15} />
                      <span>Sync saved names</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenStarred();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Star size={15} />
                    <span>Starred messages</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenWallpaperPicker();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Palette size={15} />
                    <span>Theme & wallpaper</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setShowArchived((s) => !s);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Archive size={15} />
                    <span>{showArchived ? 'All chats' : 'Archived chats'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenLinking();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <MessageSquarePlus size={15} />
                    <span>Linked device</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      void onLogout();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-red-600 dark:text-red-400 hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <LogOut size={15} />
                    <span>Log out</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Pill Search bar */}
      <div className="px-3 pb-2">
        <div className="flex h-10 items-center gap-3 rounded-full bg-[#f0f2f5] dark:bg-[#1b242b] px-4 focus-within:ring-1 focus-within:ring-[var(--wa-accent)]/50">
          <Search size={16} className="shrink-0 text-[#54656f] dark:text-[#8696a0]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search or start a new chat"
            className="w-full bg-transparent text-[14.5px] text-[#111b21] dark:text-white placeholder:text-[#667781] dark:placeholder:text-[#8696a0] focus:outline-none"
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

      {/* Filter buttons + Custom Lists + Locked */}
      {!showArchived && (
        <div className="flex items-center gap-1.5 px-3 pb-2.5 overflow-x-auto no-scrollbar">
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'unread', label: 'Unread' },
              { id: 'favorites', label: 'Favorites' },
              { id: 'groups', label: 'Groups' },
            ] as Array<{ id: ChatFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`rounded-full px-3.5 py-1.5 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === f.id
                  ? 'bg-[var(--wa-soft-bg-light)] dark:bg-[var(--wa-soft-bg-dark)] text-[var(--wa-badge-fg)] dark:text-[var(--wa-accent)]'
                  : 'bg-[#f0f2f5] dark:bg-[#1b242b] text-[#54656f] dark:text-[#8696a0] hover:bg-[#e9edef] dark:hover:bg-[#232f38]'
              }`}
            >
              {f.label}
            </button>
          ))}
          {labels.map((lbl) => {
            const key = `label:${lbl.id}`;
            const active = filter === key;
            return (
              <button
                key={lbl.id}
                type="button"
                onClick={() => setFilter(active ? 'all' : key)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'text-white'
                    : 'bg-[#f0f2f5] dark:bg-[#1b242b] text-[#54656f] dark:text-[#8696a0] hover:bg-[#e9edef] dark:hover:bg-[#232f38]'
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
          {lockedChatJids.length > 0 && (
            <button
              type="button"
              onClick={() => {
                if (filter === 'locked') {
                  setFilter('all');
                  return;
                }
                if (onUnlockLockedFilter && appLockEnabled) {
                  void onUnlockLockedFilter().then((ok) => {
                    if (ok) setFilter('locked');
                  });
                } else {
                  setFilter('locked');
                }
              }}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                filter === 'locked'
                  ? 'bg-[var(--wa-accent)] text-white'
                  : 'bg-[#f0f2f5] dark:bg-[#1b242b] text-[#54656f] dark:text-[#8696a0] hover:bg-[#e9edef] dark:hover:bg-[#232f38]'
              }`}
            >
              <Lock size={12} />
              <span>Locked</span>
            </button>
          )}
          {onOpenLabels && (
            <button
              type="button"
              onClick={onOpenLabels}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#1b242b] text-[#54656f] dark:text-[#8696a0] hover:bg-[#e9edef] dark:hover:bg-[#232f38]"
              title="Manage custom lists"
              aria-label="Manage custom lists"
            >
              <Plus size={14} />
            </button>
          )}
        </div>
      )}

      {/* Scrollable chat list & global message hits */}
      <div
        className="flex-1 overflow-y-auto wa-scroll pb-24 md:pb-16"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (
            visibleCount < filteredChats.length &&
            el.scrollHeight - el.scrollTop - el.clientHeight < 360
          ) {
            setVisibleCount((c) => c + 50);
          }
        }}
      >
        {!showArchived && !search && archivedCount > 0 && (
          <button
            type="button"
            onClick={() => setShowArchived(true)}
            className="flex w-full items-center gap-4 px-5 py-3 text-left border-b border-[#f0f2f5] dark:border-[#1f2a30] hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
          >
            <Archive size={17} className="text-[var(--wa-accent)]" />
            <span className="flex-1 text-sm font-medium text-[#111b21] dark:text-white">
              Archived
            </span>
            <span className="text-xs font-medium tabular-nums text-[var(--wa-accent)]">
              {archivedCount}
            </span>
          </button>
        )}

        {search.trim().length >= 2 && filteredChats.length > 0 && (
          <div className="px-4 pt-2 pb-1 text-[11px] font-medium text-[var(--wa-accent)]">
            Chats
          </div>
        )}

        {filteredChats.length === 0 && msgHits.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
            <p className="text-sm font-medium text-[#111b21] dark:text-white">
              {search ? 'No matching chats or messages' : showArchived ? 'No archived chats' : 'No chats yet'}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-[#667781] dark:text-[#8696a0]">
              {search
                ? 'Try a different name, phone number, or keyword.'
                : 'Start a conversation by entering any WhatsApp number.'}
            </p>
            {!search && !showArchived && (
              <button
                type="button"
                onClick={onOpenNewChat}
                className="mt-4 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-5 py-2 text-xs font-semibold text-white transition-colors"
              >
                Start a new chat
              </button>
            )}
          </div>
        ) : (
          visibleChats.map((chat) => {
            const active = activeChatJid === chat.jid;
            const pres = presence[chat.jid];
            const isTyping = pres?.state === 'composing';
            const isRecording = pres?.state === 'recording';
            const isOnline = pres?.state === 'available' || isTyping || isRecording;
            const isMuted = chat.mutedUntil === -1 || chat.mutedUntil > Date.now();
            const isRowMenuOpen = rowMenuJid === chat.jid;
            const compactRow = appearance.density === 'compact';

            return (
              <div
                key={chat.jid}
                className={`group relative flex w-full items-center px-3 py-0 transition-colors ${
                  active
                    ? 'bg-[#f0f2f5] dark:bg-[#1a252c]'
                    : 'hover:bg-[#f5f6f6] dark:hover:bg-[#141c21]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelectChat(chat.jid)}
                  className={`flex min-w-0 flex-1 items-center gap-3.5 text-left ${
                    compactRow ? 'py-[7px]' : 'py-[11px]'
                  }`}
                >
                  <Avatar
                    jid={chat.jid}
                    name={chat.name}
                    url={chat.avatarUrl}
                    isGroup={chat.isGroup}
                    isNewsletter={chat.isNewsletter}
                    size={compactRow ? 'sm' : 'md'}
                    isOnline={appearance.showOnlineBadges && isOnline}
                    lazyFetch
                  />

                  <div
                    className={`min-w-0 flex-1 border-b border-[#e9edef]/70 dark:border-[#1c262d] ${
                      compactRow ? 'pb-[7px] -mb-[7px]' : 'pb-[11px] -mb-[11px]'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[16px] font-medium tracking-[-0.005em] text-[#111b21] dark:text-white">
                        {chat.name}
                      </span>
                      <span
                        className={`shrink-0 text-[12px] tabular-nums ${
                          chat.unreadCount > 0
                            ? 'font-medium text-[var(--wa-accent)]'
                            : 'text-[#667781] dark:text-[#8696a0]'
                        }`}
                      >
                        {appearance.showOnlineBadges && !chat.isGroup && pres?.state === 'available'
                          ? 'online'
                          : formatChatListTime(chat.lastMessageTimestamp)}
                      </span>
                    </div>

                    <div className="mt-0.5 flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1">
                        {!isTyping && !isRecording && !drafts[chat.jid] && renderAck(chat)}
                        {isTyping ? (
                          <span className="truncate text-[13.5px] font-medium text-[var(--wa-accent)]">
                            typing…
                          </span>
                        ) : isRecording ? (
                          <span className="truncate text-[13.5px] font-medium text-[var(--wa-accent)]">
                            recording audio…
                          </span>
                        ) : drafts[chat.jid] ? (
                          <span className="truncate text-[13.5px] text-[#667781] dark:text-[#8696a0]">
                            <span className="font-semibold text-[var(--wa-accent)]">Draft: </span>
                            {drafts[chat.jid]}
                          </span>
                        ) : (
                          <span
                            className={`truncate text-[13.5px] ${
                              chat.unreadCount > 0
                                ? 'font-medium text-[#3b4a54] dark:text-[#d1d7db]'
                                : 'text-[#667781] dark:text-[#8696a0]'
                            }`}
                          >
                            {chat.lastMessagePreview ||
                              (appearance.showOnlineBadges && pres?.lastSeen && !chat.isGroup
                                ? formatLastSeen(pres.lastSeen)
                                : chat.phone || 'Tap to open chat')}
                          </span>
                        )}
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 transition-all group-hover:pr-5">
                        {lockedSet.has(chat.jid) && <Lock size={13} className="text-[var(--wa-accent)]" />}
                        {isMuted && <BellOff size={14} className="text-[#8696a0]" />}
                        {chat.pinned && <Pin size={14} className="text-[#8696a0] rotate-45" />}
                        {chat.unreadCount > 0 && (
                          <span className="flex min-w-[20px] h-[20px] items-center justify-center rounded-full bg-[var(--wa-accent)] px-1.5 text-[11px] font-semibold tabular-nums text-white">
                            {chat.unreadCount > 99 ? '99+' : chat.unreadCount}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setRowMenuJid(isRowMenuOpen ? null : chat.jid);
                  }}
                  className={`absolute right-3 bottom-3 flex h-6 w-6 items-center justify-center rounded-full text-[#8696a0] hover:bg-black/8 dark:hover:bg-white/10 transition-opacity ${
                    isRowMenuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                  }`}
                  aria-label="Chat options"
                >
                  <ChevronDown size={16} />
                </button>

                {isRowMenuOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setRowMenuJid(null)} />
                    <div className="wa-menu-shadow absolute right-3 top-12 z-30 w-44 rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-white dark:bg-[#233138] py-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRowMenuJid(null);
                          void onUpdateChat(chat.jid, { archived: !chat.archived });
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                      >
                        {chat.archived ? 'Unarchive chat' : 'Archive chat'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRowMenuJid(null);
                          void onUpdateChat(chat.jid, { pinned: !chat.pinned });
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                      >
                        {chat.pinned ? 'Unpin chat' : 'Pin chat'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRowMenuJid(null);
                          void onUpdateChat(chat.jid, { muted: !isMuted });
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                      >
                        {isMuted ? 'Unmute notifications' : 'Mute notifications'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRowMenuJid(null);
                          void onUpdateChat(chat.jid, { favorite: !chat.favorite });
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                      >
                        {chat.favorite ? 'Remove favorite' : 'Add to favorites'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRowMenuJid(null);
                          if (chat.unreadCount > 0) void onMarkRead(chat.jid);
                          else void onMarkUnread(chat.jid);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                      >
                        {chat.unreadCount > 0 ? 'Mark as read' : 'Mark as unread'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setRowMenuJid(null);
                          void onDeleteChat(chat.jid);
                        }}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-red-600 dark:text-red-400 hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                      >
                        Delete chat
                      </button>
                    </div>
                  </>
                )}
              </div>
            );
          })
        )}

        {msgHits.length > 0 && (
          <div className="mt-2 border-t border-[#e9edef] dark:border-[#1f2a30]">
            <div className="px-4 pt-3 pb-1.5 text-[11px] font-medium text-[var(--wa-accent)]">
              Messages ({msgHits.length})
            </div>
            {msgHits.map((hit) => (
              <button
                key={`${hit.message.chatJid}-${hit.message.id}`}
                type="button"
                onClick={() => onSelectChat(hit.message.chatJid, hit.message.id)}
                className="flex w-full flex-col gap-0.5 border-b border-[#f0f2f5] dark:border-[#1f2a30] px-4 py-2.5 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141c21] transition-colors"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[13.5px] font-medium text-[#111b21] dark:text-white">
                    {hit.chatName}
                  </span>
                  <span className="shrink-0 text-[11px] tabular-nums text-[#667781] dark:text-[#8696a0]">
                    {formatChatListTime(hit.message.timestamp)}
                  </span>
                </div>
                <p className="line-clamp-1 text-xs text-[#667781] dark:text-[#8696a0]">
                  {hit.message.fromMe ? 'You: ' : ''}
                  {hit.message.text || hit.message.media?.fileName || hit.message.kind}
                </p>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Modern floating New Chat FAB */}
      <button
        type="button"
        onClick={onOpenNewChat}
        className="absolute bottom-20 md:bottom-5 right-5 flex h-13 w-13 items-center justify-center rounded-2xl bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] text-white shadow-lg transition-transform hover:scale-105"
        title="New chat"
        aria-label="New chat"
      >
        <MessageSquarePlus size={22} />
      </button>
    </section>
  );
}
