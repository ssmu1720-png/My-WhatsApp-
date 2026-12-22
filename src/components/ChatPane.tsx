import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type CSSProperties,
  type DragEvent,
  type KeyboardEvent,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  BarChart3,
  CalendarClock,
  Camera,
  Check,
  Download,
  Eye,
  FileAudio,
  FileText,
  Forward,
  History,
  Image as ImageIcon,
  Info,
  Loader2,
  Lock,
  MapPin,
  Mic,
  MoreVertical,
  Palette,
  Paperclip,
  Pencil,
  Phone,
  Pin,
  Search,
  Send,
  Smile,
  Sparkles,
  Star,
  Sticker,
  Timer,
  Trash2,
  UserRound,
  Video,
  X,
  Zap,
} from 'lucide-react';
import type {
  ChatMessage,
  ChatSummary,
  ContactRecord,
  LinkPreviewData,
  PinnedMessageEntry,
  PresenceInfo,
} from '../../shared/types.ts';
import {
  exportChatToTxt,
  fileToBase64,
  formatDateDivider,
  formatDuration,
  formatFileSize,
  formatLastSeen,
  isSameDay,
  isSafeUrl,
  resolveContactName,
} from '../lib/format.ts';
import { WALLPAPER_PRESETS, type AppAppearance } from '../lib/theme.ts';
import { Avatar } from './Avatar.tsx';
import { CameraCaptureModal } from './CameraCaptureModal.tsx';
import { MultiMediaComposerModal, type StagedMediaItem } from './ExtraModals.tsx';
import type { QuickReplyItem } from './FeatureModals.tsx';
import { MessageBubble } from './MessageBubble.tsx';

const EMOJI_CATEGORIES: Array<{ label: string; emojis: string[] }> = [
  {
    label: 'Smileys',
    emojis: [
      '😀', '😁', '😂', '🤣', '😊', '😍', '🥰', '😘', '😎', '🤩',
      '🥳', '🤗', '🤔', '😅', '😌', '😴', '😭', '😤', '🤯', '😱',
      '😇', '🙃', '😉', '😋', '😜', '🤪', '🤓', '🧐', '🥺', '😬',
    ],
  },
  {
    label: 'Gestures',
    emojis: [
      '👍', '👎', '👏', '🙌', '🤝', '🙏', '💪', '✌️', '🤞', '👌',
      '🤙', '👋', '✋', '👊', '✊', '🫶', '🫡', '🫵', '☝️', '💯',
    ],
  },
  {
    label: 'Hearts',
    emojis: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🖤', '🤍', '💖', '💗',
      '💕', '💞', '💓', '❤️‍🔥', '💔', '✨', '🌟', '🔥', '💫', '🎉',
    ],
  },
  {
    label: 'Objects',
    emojis: [
      '☕', '🍕', '🍔', '🍟', '🎂', '🎵', '🎧', '📷', '📱', '💻',
      '📚', '✏️', '📌', '📍', '🚀', '✈️', '🚗', '⚽', '🏆', '🎁',
    ],
  },
];

async function imageFileToStickerDataUrl(file: File): Promise<string> {
  const raw = await fileToBase64(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const size = 512;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas not supported.'));
        return;
      }
      ctx.clearRect(0, 0, size, size);
      const scale = Math.min(size / img.width, size / img.height);
      const w = img.width * scale;
      const h = img.height * scale;
      ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
      const webp = canvas.toDataURL('image/webp', 0.86);
      resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Could not process sticker image.'));
    img.src = raw;
  });
}

async function urlToStickerBase64(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Could not load sticker data.');
  const blob = await res.blob();
  return fileToBase64(blob);
}

interface PendingAttachment {
  kind: 'image' | 'video' | 'audio' | 'document';
  base64: string;
  mimetype: string;
  fileName: string;
  size: number;
  caption: string;
  isViewOnce: boolean;
}

export interface StickerItem {
  id: string;
  url: string;
  thumbUrl?: string;
}

function StickerPickerTile({
  sticker,
  disabled,
  onSelect,
}: {
  sticker: StickerItem;
  disabled: boolean;
  onSelect: (st: StickerItem) => void;
}) {
  const [src, setSrc] = useState(sticker.url);
  const [hidden, setHidden] = useState(false);

  useEffect(() => {
    setSrc(sticker.url);
    setHidden(false);
  }, [sticker.url, sticker.thumbUrl]);

  if (hidden) return null;
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onSelect(sticker)}
      className="flex aspect-square items-center justify-center rounded-xl bg-[#f0f2f5] dark:bg-[#111b21] p-1.5 hover:scale-105 transition-transform disabled:opacity-50"
      title="Send sticker"
    >
      <img
        src={src}
        alt="Sticker"
        className="h-full w-full object-contain"
        loading="lazy"
        onError={() => {
          if (sticker.thumbUrl && src !== sticker.thumbUrl) {
            setSrc(sticker.thumbUrl);
          } else {
            setHidden(true);
          }
        }}
      />
    </button>
  );
}

interface ChatPaneProps {
  chat: ChatSummary;
  messages: ChatMessage[];
  presence?: PresenceInfo;
  contacts?: Record<string, ContactRecord>;
  quickReplies?: QuickReplyItem[];
  onOpenQuickReplies?: () => void;
  meJid: string;
  appearance: AppAppearance;
  recentStickers: StickerItem[];
  initialUnreadCount?: number;
  focusMessageId?: string | null;
  onClearFocusMessage?: () => void;
  onBackMobile: () => void;
  onOpenInfo: () => void;
  onStartCall: (isVideo: boolean) => void;
  onOpenWallpaperPicker: () => void;
  onOpenPollModal: () => void;
  onOpenLocationModal: () => void;
  onOpenContactModal: () => void;
  onOpenForwardModal: (ids: string[]) => void;
  onOpenMessageInfo: (msg: ChatMessage) => void;
  onOpenMedia: (msg: ChatMessage) => void;
  onLoadOlderMessages: () => Promise<void>;
  onClearChat: () => Promise<void>;
  onSendMessage: (payload: {
    chatJid: string;
    kind: 'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'poll' | 'location' | 'contact';
    text?: string;
    quotedId?: string;
    mediaBase64?: string;
    mimetype?: string;
    fileName?: string;
    isVoiceNote?: boolean;
    isViewOnce?: boolean;
  }) => Promise<unknown>;
  onEditMessage: (chatJid: string, id: string, text: string) => Promise<unknown>;
  onDeleteMessage: (chatJid: string, id: string, forEveryone: boolean) => Promise<unknown>;
  onReactMessage: (chatJid: string, id: string, emoji: string) => Promise<unknown>;
  onStarMessage: (chatJid: string, id: string) => Promise<unknown>;
  onVotePoll: (chatJid: string, id: string, optionName: string) => Promise<unknown>;
  onSendPresence: (
    chatJid: string,
    state: 'composing' | 'recording' | 'paused' | 'subscribe'
  ) => Promise<void>;
  onError: (msg: string) => void;
  pinnedEntries?: PinnedMessageEntry[];
  onPinMessage?: (msgId: string, unpin: boolean) => Promise<void>;
  onRemindMessage?: (msg: ChatMessage) => void;
  onOpenSchedule?: (draftText: string) => void;
  onSummarizeChat?: () => void;
  onGetSmartReplies?: (chatJid: string) => Promise<string[]>;
  onFetchLinkPreview?: (url: string) => Promise<LinkPreviewData>;
  onTranslateMessage?: (text: string, lang: string) => Promise<string>;
  onTranscribeVoiceNote?: (msgId: string, chatJid: string) => Promise<string>;
  draftText?: string;
  onDraftChange?: (chatJid: string, text: string) => void;
}

export function ChatPane({
  chat,
  messages,
  presence,
  contacts,
  quickReplies,
  onOpenQuickReplies,
  meJid,
  appearance,
  recentStickers,
  initialUnreadCount = 0,
  focusMessageId,
  onClearFocusMessage,
  onBackMobile,
  onOpenInfo,
  onStartCall,
  onOpenWallpaperPicker,
  onOpenPollModal,
  onOpenLocationModal,
  onOpenContactModal,
  onOpenForwardModal,
  onOpenMessageInfo,
  onOpenMedia,
  onLoadOlderMessages,
  onClearChat,
  onSendMessage,
  onEditMessage,
  onDeleteMessage,
  onReactMessage,
  onStarMessage,
  onVotePoll,
  onSendPresence,
  onError,
  pinnedEntries = [],
  onPinMessage,
  onRemindMessage,
  onOpenSchedule,
  onSummarizeChat,
  onGetSmartReplies,
  onFetchLinkPreview,
  onTranslateMessage,
  onTranscribeVoiceNote,
  draftText = '',
  onDraftChange,
}: ChatPaneProps) {
  const [text, setText] = useState(draftText);
  const [sending, setSending] = useState(false);
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<'emoji' | 'stickers'>('emoji');
  const [emojiTab, setEmojiTab] = useState(0);
  const [attachOpen, setAttachOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showScrollDown, setShowScrollDown] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachment | null>(null);
  const [multiItems, setMultiItems] = useState<StagedMediaItem[]>([]);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sendingSticker, setSendingSticker] = useState(false);
  const [activePinIdx, setActivePinIdx] = useState(0);
  const [visibleLimit, setVisibleLimit] = useState(60);
  const [smartReplies, setSmartReplies] = useState<string[]>([]);
  const [smartRepliesDismissedFor, setSmartRepliesDismissedFor] = useState<string | null>(null);
  const prevChatJidRef = useRef(chat.jid);
  const draftTextRef = useRef(draftText);
  draftTextRef.current = draftText;
  const editingMsgIdRef = useRef<string | null>(null);
  editingMsgIdRef.current = editingMsg?.id ?? null;
  const freshCutoffRef = useRef<number>(Date.now() - 2000);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);
  const stickerInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordChunksRef = useRef<Blob[]>([]);
  const recordTimerRef = useRef<number | null>(null);
  const typingTimerRef = useRef<number | null>(null);
  const discardRecordingRef = useRef(false);

  useEffect(() => {
    void onSendPresence(chat.jid, 'subscribe');
    const presenceInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void onSendPresence(chat.jid, 'subscribe');
      }
    }, 45_000);
    setReplyTo(null);
    setEditingMsg(null);
    setSearchOpen(false);
    setSearchQuery('');
    setPickerOpen(false);
    setAttachOpen(false);
    setQuickOpen(false);
    setHeaderMenuOpen(false);
    setPendingAttachment(null);
    setMultiItems([]);
    setSelectMode(false);
    setSelectedIds([]);
    setActivePinIdx(0);
    setVisibleLimit(60);
    setSmartReplies([]);
    freshCutoffRef.current = Date.now() - 2000;
    if (prevChatJidRef.current !== chat.jid) {
      prevChatJidRef.current = chat.jid;
      setText(draftTextRef.current);
      setSmartRepliesDismissedFor(null);
    }
    window.requestAnimationFrame(() => {
      if (scrollRef.current) {
        scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
      }
    });
    return () => {
      window.clearInterval(presenceInterval);
    };
  }, [chat.jid, onSendPresence]);

  const lastIncomingTextMsg = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.kind !== 'revoked') {
        if (!m.fromMe && m.kind === 'text' && m.text.trim()) return m;
        return null;
      }
    }
    return null;
  }, [messages]);

  useEffect(() => {
    if (
      !appearance.smartRepliesEnabled ||
      !onGetSmartReplies ||
      !lastIncomingTextMsg ||
      smartRepliesDismissedFor === lastIncomingTextMsg.id ||
      chat.isNewsletter
    ) {
      setSmartReplies([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      void onGetSmartReplies(chat.jid)
        .then((replies) => {
          if (!cancelled) setSmartReplies(replies.slice(0, 3));
        })
        .catch(() => {
          if (!cancelled) setSmartReplies([]);
        });
    }, 750);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [
    appearance.smartRepliesEnabled,
    onGetSmartReplies,
    lastIncomingTextMsg,
    smartRepliesDismissedFor,
    chat.jid,
    chat.isNewsletter,
  ]);

  useEffect(() => {
    if (!focusMessageId) return;
    const t = window.setTimeout(() => {
      const el = document.getElementById(`msg-${focusMessageId}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('ring-2', 'ring-[var(--wa-accent)]', 'rounded-2xl');
        window.setTimeout(() => {
          el.classList.remove('ring-2', 'ring-[var(--wa-accent)]', 'rounded-2xl');
        }, 1800);
      }
      onClearFocusMessage?.();
    }, 120);
    return () => window.clearTimeout(t);
  }, [focusMessageId, messages.length, onClearFocusMessage]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || focusMessageId) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom < 200) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, focusMessageId]);

  useEffect(() => {
    return () => {
      if (recordTimerRef.current) window.clearInterval(recordTimerRef.current);
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!focusMessageId) return;
    const idx = messages.findIndex((m) => m.id === focusMessageId);
    if (idx >= 0) {
      const needed = messages.length - idx + 15;
      setVisibleLimit((prev) => (needed > prev ? needed : prev));
    }
  }, [focusMessageId, messages]);

  const resolvedMessages = useMemo(() => {
    if (!contacts || !chat.isGroup) return messages;
    let changed = false;
    const out = messages.map((m) => {
      if (m.fromMe) return m;
      const resolvedName = resolveContactName(m.senderJid, contacts, m.senderName);
      if (resolvedName === m.senderName) return m;
      changed = true;
      return { ...m, senderName: resolvedName };
    });
    return changed ? out : messages;
  }, [messages, contacts, chat.isGroup]);

  const messageMap = useMemo(() => {
    const map = new Map<string, ChatMessage>();
    for (const m of resolvedMessages) map.set(m.id, m);
    return map;
  }, [resolvedMessages]);

  const visibleMessages = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return resolvedMessages.length > visibleLimit
        ? resolvedMessages.slice(-visibleLimit)
        : resolvedMessages;
    }
    return resolvedMessages.filter(
      (m) =>
        m.text.toLowerCase().includes(q) ||
        m.senderName.toLowerCase().includes(q) ||
        (m.media?.fileName ?? '').toLowerCase().includes(q)
    );
  }, [resolvedMessages, searchQuery, visibleLimit]);

  const hiddenEarlierCount = searchQuery.trim()
    ? 0
    : Math.max(0, resolvedMessages.length - visibleMessages.length);

  const unreadDividerMsgId = useMemo(() => {
    if (initialUnreadCount <= 0 || searchQuery.trim()) return null;
    const incoming = visibleMessages.filter((m) => !m.fromMe && m.kind !== 'revoked');
    if (incoming.length === 0) return null;
    const targetIdx = Math.max(0, incoming.length - initialUnreadCount);
    return incoming[targetIdx]?.id ?? null;
  }, [initialUnreadCount, visibleMessages, searchQuery]);

  const wallpaperStyle = useMemo<{ className: string; style?: CSSProperties }>(() => {
    if (appearance.customWallpaperUrl && appearance.customWallpaperUrl.startsWith('data:image/')) {
      return {
        className: 'bg-[#0b141a]',
        style: {
          backgroundImage: `linear-gradient(rgba(0,0,0,0.28), rgba(0,0,0,0.28)), url("${appearance.customWallpaperUrl}")`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
        },
      };
    }
    const preset = WALLPAPER_PRESETS.find((w) => w.id === appearance.wallpaperId);
    if (preset?.kind === 'plain') {
      return { className: 'chat-wallpaper-plain' };
    }
    if (preset?.kind === 'gradient' && preset.css) {
      return {
        className: 'bg-[#0b141a]',
        style: { backgroundImage: preset.css },
      };
    }
    return { className: 'chat-wallpaper' };
  }, [appearance]);

  const scrollToBottom = () => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: 'smooth' });
  };

  const handleScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
    setShowScrollDown(dist > 260);
  };

  const lastTypingSentRef = useRef(0);

  const handleTyping = (val: string) => {
    setText(val);
    if (!editingMsg) onDraftChange?.(chat.jid, val);
    if (!editingMsg && appearance.sendTypingIndicators) {
      const now = Date.now();
      if (now - lastTypingSentRef.current > 2400) {
        lastTypingSentRef.current = now;
        void onSendPresence(chat.jid, 'composing');
      }
      if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
      typingTimerRef.current = window.setTimeout(() => {
        lastTypingSentRef.current = 0;
        void onSendPresence(chat.jid, 'paused');
      }, 2500);
    }
  };

  const stageFile = async (file: File, forceDocument = false) => {
    if (file.size > 20 * 1024 * 1024) {
      onError('Please choose a file smaller than 20 MB.');
      return;
    }
    try {
      const base64 = await fileToBase64(file);
      const kind: PendingAttachment['kind'] = forceDocument
        ? 'document'
        : file.type.startsWith('video/')
          ? 'video'
          : file.type.startsWith('audio/')
            ? 'audio'
            : file.type.startsWith('image/')
              ? 'image'
              : 'document';
      setPendingAttachment({
        kind,
        base64,
        mimetype: file.type || 'application/octet-stream',
        fileName: file.name || `attachment-${Date.now()}`,
        size: file.size,
        caption: text.trim(),
        isViewOnce: false,
      });
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not read attachment.');
    }
  };

  const stageMultipleFiles = async (files: File[]) => {
    const valid = files.filter((f) => {
      if (f.size > 20 * 1024 * 1024) {
        onError(`"${f.name}" exceeds 20 MB limit.`);
        return false;
      }
      return true;
    }).slice(0, 10);
    if (valid.length === 0) return;
    if (valid.length === 1) {
      await stageFile(valid[0], false);
      return;
    }
    try {
      const staged: StagedMediaItem[] = await Promise.all(
        valid.map(async (f, i) => ({
          id: `${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
          name: f.name || `file-${i + 1}`,
          mime: f.type || 'application/octet-stream',
          dataUrl: await fileToBase64(f),
          kind: f.type.startsWith('video/')
            ? 'video'
            : f.type.startsWith('image/')
              ? 'image'
              : 'document',
          caption: i === 0 ? text.trim() : '',
        }))
      );
      setMultiItems(staged);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not read selected files.');
    }
  };

  const handleSendMultiItems = async () => {
    if (multiItems.length === 0 || sending) return;
    setSending(true);
    try {
      for (const item of multiItems) {
        await onSendMessage({
          chatJid: chat.jid,
          kind: item.kind,
          mediaBase64: item.dataUrl,
          mimetype: item.mime,
          fileName: item.name,
          text: item.caption.trim() || undefined,
        });
      }
      setMultiItems([]);
      setText('');
      onDraftChange?.(chat.jid, '');
      window.requestAnimationFrame(scrollToBottom);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to send files.');
    } finally {
      setSending(false);
    }
  };

  const handleSendPendingAttachment = async () => {
    if (!pendingAttachment || sending) return;
    setSending(true);
    try {
      await onSendMessage({
        chatJid: chat.jid,
        kind: pendingAttachment.kind,
        mediaBase64: pendingAttachment.base64,
        mimetype: pendingAttachment.mimetype,
        fileName: pendingAttachment.fileName,
        text: pendingAttachment.caption.trim() || undefined,
        isViewOnce: pendingAttachment.isViewOnce,
        quotedId: replyTo?.id,
      });
      setPendingAttachment(null);
      setText('');
      onDraftChange?.(chat.jid, '');
      setReplyTo(null);
      window.requestAnimationFrame(scrollToBottom);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to send file.');
    } finally {
      setSending(false);
    }
  };

  const handleSendStickerFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setSendingSticker(true);
    try {
      const dataUrl = await imageFileToStickerDataUrl(file);
      await onSendMessage({
        chatJid: chat.jid,
        kind: 'sticker',
        mediaBase64: dataUrl,
        mimetype: 'image/webp',
        quotedId: replyTo?.id,
      });
      setReplyTo(null);
      setPickerOpen(false);
      window.requestAnimationFrame(scrollToBottom);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to send sticker.');
    } finally {
      setSendingSticker(false);
    }
  };

  const handleSendExistingSticker = async (st: StickerItem) => {
    if (sendingSticker || !isSafeUrl(st.url)) return;
    setSendingSticker(true);
    try {
      const base64 = await urlToStickerBase64(st.url);
      await onSendMessage({
        chatJid: chat.jid,
        kind: 'sticker',
        mediaBase64: base64,
        mimetype: 'image/webp',
        quotedId: replyTo?.id,
      });
      setReplyTo(null);
      setPickerOpen(false);
      window.requestAnimationFrame(scrollToBottom);
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not send sticker.');
    } finally {
      setSendingSticker(false);
    }
  };

  const handleSend = async () => {
    if (pendingAttachment) {
      await handleSendPendingAttachment();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    if (editingMsg && trimmed === editingMsg.text.trim()) {
      setEditingMsg(null);
      setText(draftTextRef.current);
      inputRef.current?.focus();
      return;
    }
    setSending(true);
    try {
      if (editingMsg) {
        await onEditMessage(chat.jid, editingMsg.id, trimmed);
        setEditingMsg(null);
        setText(draftTextRef.current);
      } else {
        await onSendMessage({
          chatJid: chat.jid,
          kind: 'text',
          text: trimmed,
          quotedId: replyTo?.id,
        });
        setReplyTo(null);
        setText('');
        onDraftChange?.(chat.jid, '');
      }
      setSmartReplies([]);
      void onSendPresence(chat.jid, 'paused');
      window.requestAnimationFrame(scrollToBottom);
      inputRef.current?.focus();
    } catch (err) {
      onError(err instanceof Error ? err.message : editingMsg ? 'Failed to edit message.' : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleCancelBanner = useCallback(() => {
    if (editingMsg) {
      setEditingMsg(null);
      setText(draftTextRef.current);
    }
    setReplyTo(null);
    inputRef.current?.focus();
  }, [editingMsg]);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Escape' && (editingMsg || replyTo)) {
      e.preventDefault();
      handleCancelBanner();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && appearance.enterToSend) {
      e.preventDefault();
      void handleSend();
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !appearance.enterToSend) {
      e.preventDefault();
      void handleSend();
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) {
          e.preventDefault();
          void stageFile(f, false);
          break;
        }
      }
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length > 0) void stageMultipleFiles(files);
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>, forceDoc: boolean) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    setAttachOpen(false);
    if (files.length === 0) return;
    if (forceDoc || files.length === 1) {
      void stageFile(files[0], forceDoc);
    } else {
      void stageMultipleFiles(files);
    }
  };

  const startRecording = async () => {
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        onError('Microphone not available here. Use Attach → Audio file instead.');
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeType = MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')
        ? 'audio/ogg;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/mp4')
            ? 'audio/mp4'
            : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      discardRecordingRef.current = false;
      recordChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recordChunksRef.current.push(ev.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        if (discardRecordingRef.current) {
          discardRecordingRef.current = false;
          return;
        }
        const blob = new Blob(recordChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        if (blob.size < 400) {
          onError('Voice note was too short to send.');
          return;
        }
        try {
          const base64 = await fileToBase64(blob);
          await onSendMessage({
            chatJid: chat.jid,
            kind: 'audio',
            mediaBase64: base64,
            mimetype: blob.type || 'audio/ogg; codecs=opus',
            isVoiceNote: true,
            quotedId: replyTo?.id,
          });
          setReplyTo(null);
          window.requestAnimationFrame(scrollToBottom);
        } catch (err) {
          onError(err instanceof Error ? err.message : 'Failed to send voice message.');
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecording(true);
      setRecordSeconds(0);
      void onSendPresence(chat.jid, 'recording');
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      onError('Allow microphone access to record, or use Attach → Audio file.');
    }
  };

  const stopRecording = (discard = false) => {
    discardRecordingRef.current = discard;
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
    setRecordSeconds(0);
    void onSendPresence(chat.jid, 'paused');
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleBulkStar = async () => {
    for (const id of selectedIds) await onStarMessage(chat.jid, id);
    setSelectMode(false);
    setSelectedIds([]);
  };

  const handleBulkDelete = async () => {
    for (const id of selectedIds) await onDeleteMessage(chat.jid, id, false);
    setSelectMode(false);
    setSelectedIds([]);
  };

  const subtitle = (() => {
    if (chat.blocked) return 'Blocked contact';
    if (presence?.state === 'composing') return 'typing…';
    if (presence?.state === 'recording') return 'recording audio…';
    if (presence?.state === 'available') return 'online';
    if (chat.isGroup) return 'tap here for group info';
    if (chat.isNewsletter) return 'WhatsApp Channel';
    if (presence?.lastSeen) return formatLastSeen(presence.lastSeen);
    return chat.phone || 'tap here for contact info';
  })();

  const disappearingLabel =
    chat.ephemeralExpiration === 86400
      ? '24h'
      : chat.ephemeralExpiration === 604800
        ? '7d'
        : chat.ephemeralExpiration === 7776000
          ? '90d'
          : null;

  const jumpToMessage = useCallback((id: string) => {
    const el = document.getElementById(`msg-${id}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, []);

  const handleToggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  }, []);

  const handleEnterSelect = useCallback((id: string) => {
    setSelectMode(true);
    setSelectedIds([id]);
  }, []);

  const handleReplyMsg = useCallback((m: ChatMessage) => {
    setEditingMsg(null);
    setReplyTo(m);
    inputRef.current?.focus();
  }, []);

  const handleForwardMsg = useCallback(
    (m: ChatMessage) => onOpenForwardModal([m.id]),
    [onOpenForwardModal]
  );

  const handleEditMsg = useCallback((m: ChatMessage) => {
    setReplyTo(null);
    setPendingAttachment(null);
    setEditingMsg(m);
    setText(m.text);
    window.requestAnimationFrame(() => {
      const el = inputRef.current;
      if (el) {
        el.focus();
        const len = m.text.length;
        el.setSelectionRange(len, len);
      }
    });
  }, []);

  const handleDeleteMsg = useCallback(
    (m: ChatMessage, forEveryone: boolean) => {
      if (editingMsgIdRef.current === m.id) {
        setEditingMsg(null);
        setText(draftTextRef.current);
      }
      void onDeleteMessage(chat.jid, m.id, forEveryone).catch((err) =>
        onError(err instanceof Error ? err.message : 'Failed to delete message.')
      );
    },
    [chat.jid, onDeleteMessage, onError]
  );

  const handleReactMsg = useCallback(
    (m: ChatMessage, emoji: string) => {
      void onReactMessage(chat.jid, m.id, emoji).catch((err) =>
        onError(err instanceof Error ? err.message : 'Failed to react.')
      );
    },
    [chat.jid, onReactMessage, onError]
  );

  const handleStarMsg = useCallback(
    (m: ChatMessage) => {
      void onStarMessage(chat.jid, m.id);
    },
    [chat.jid, onStarMessage]
  );

  const handleVotePollMsg = useCallback(
    (m: ChatMessage, optionName: string) => {
      void onVotePoll(chat.jid, m.id, optionName).catch((err) =>
        onError(err instanceof Error ? err.message : 'Failed to vote.')
      );
    },
    [chat.jid, onVotePoll, onError]
  );

  const handlePinMsg = useCallback(
    (m: ChatMessage, unpin: boolean) => {
      if (!onPinMessage) return;
      void onPinMessage(m.id, unpin).catch((err) =>
        onError(err instanceof Error ? err.message : 'Failed to update pin.')
      );
    },
    [onPinMessage, onError]
  );

  const handleTranscribeMsg = useCallback(
    async (m: ChatMessage) => {
      if (!onTranscribeVoiceNote) throw new Error('Transcription unavailable.');
      return onTranscribeVoiceNote(m.id, chat.jid);
    },
    [onTranscribeVoiceNote, chat.jid]
  );

  const pinnedIdSet = useMemo(() => new Set(pinnedEntries.map((p) => p.messageId)), [pinnedEntries]);
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const activePinned = pinnedEntries.length > 0 ? pinnedEntries[activePinIdx % pinnedEntries.length] : null;

  return (
    <div
      className="relative flex h-full w-full flex-col overflow-hidden"
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragging(false);
      }}
      onDrop={handleDrop}
    >
      {/* Drag overlay */}
      {dragging && (
        <div className="pointer-events-none absolute inset-0 z-40 flex flex-col items-center justify-center bg-[var(--wa-accent)]/18 border-2 border-dashed border-[var(--wa-accent)]">
          <p className="rounded-xl bg-white dark:bg-[#111b21] px-5 py-3 text-sm font-semibold text-[#111b21] dark:text-[#e9edef] shadow-lg">
            Drop photo, video, audio, or document to send
          </p>
        </div>
      )}

      {/* Modern WhatsApp Header with Video Call, Voice Call & 3-dot Menu */}
      <header className="relative z-20 flex h-[60px] shrink-0 items-center justify-between gap-2 border-b border-[#e9edef] dark:border-[#1f2a30] bg-white dark:bg-[#0b1014] px-2 sm:px-3.5">
        <div className="flex min-w-0 items-center gap-1.5 sm:gap-2.5">
          <button
            type="button"
            onClick={onBackMobile}
            className="flex md:hidden h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Back to chats"
          >
            <ArrowLeft size={21} />
          </button>

          <button
            type="button"
            onClick={onOpenInfo}
            className="flex min-w-0 items-center gap-2.5 rounded-xl px-1 py-1 text-left hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
          >
            <Avatar
              jid={chat.jid}
              name={chat.name}
              url={chat.avatarUrl}
              isGroup={chat.isGroup}
              isNewsletter={chat.isNewsletter}
              size="sm"
              isOnline={
                appearance.showOnlineBadges &&
                !chat.isGroup &&
                !chat.isNewsletter &&
                (presence?.state === 'available' ||
                  presence?.state === 'composing' ||
                  presence?.state === 'recording')
              }
              lazyFetch
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-[15.5px] font-semibold text-[#111b21] dark:text-white leading-tight">
                  {chat.name}
                </p>
                {disappearingLabel && (
                  <span
                    className="inline-flex items-center gap-0.5 text-[10.5px] font-mono text-[var(--wa-accent)]"
                    title="Disappearing messages active"
                  >
                    <Timer size={12} />
                    <span>{disappearingLabel}</span>
                  </span>
                )}
              </div>
              <p
                className={`truncate flex items-center gap-1.5 text-[11.5px] leading-tight mt-0.5 ${
                  chat.blocked
                    ? 'text-red-500 font-medium'
                    : presence?.state === 'composing' ||
                        presence?.state === 'recording' ||
                        presence?.state === 'available'
                      ? 'text-[var(--wa-accent)] font-medium'
                      : 'text-[#667781] dark:text-[#8696a0]'
                }`}
              >
                {!chat.blocked &&
                  (presence?.state === 'available' ||
                    presence?.state === 'composing' ||
                    presence?.state === 'recording') && (
                    <span className="inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[#22c55e] animate-pulse" />
                  )}
                <span className="truncate">{subtitle}</span>
              </p>
            </div>
          </button>
        </div>

        <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
          {onSummarizeChat && (
            <button
              type="button"
              onClick={onSummarizeChat}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              title="Summarize chat"
              aria-label="Summarize chat"
            >
              <Sparkles size={18} strokeWidth={1.9} />
            </button>
          )}
          {!chat.isNewsletter && (
            <>
              <button
                type="button"
                onClick={() => onStartCall(true)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                title="Video call"
                aria-label="Start video call"
              >
                <Video size={20} strokeWidth={1.9} />
              </button>
              <button
                type="button"
                onClick={() => onStartCall(false)}
                className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                title="Voice call"
                aria-label="Start voice call"
              >
                <Phone size={18} strokeWidth={1.9} />
              </button>
            </>
          )}

          <div className="relative">
            <button
              type="button"
              onClick={() => setHeaderMenuOpen((o) => !o)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#54656f] dark:text-[#e9edef] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
              title="More options"
              aria-label="Chat options"
            >
              <MoreVertical size={19} />
            </button>

            {headerMenuOpen && (
              <>
                <div className="fixed inset-0 z-20" onClick={() => setHeaderMenuOpen(false)} />
                <div className="wa-menu-shadow absolute right-0 top-11 z-30 w-52 rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-white dark:bg-[#233138] py-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      onOpenInfo();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Info size={15} />
                    <span>{chat.isGroup ? 'Group info' : 'Contact info'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      setSearchOpen((s) => !s);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Search size={15} />
                    <span>Search messages</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      onOpenWallpaperPicker();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Palette size={15} />
                    <span>Wallpaper & theme</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      setLoadingOlder(true);
                      void onLoadOlderMessages().finally(() => setLoadingOlder(false));
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <History size={15} />
                    <span>Load earlier messages</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      exportChatToTxt(chat.name, messages);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Download size={15} />
                    <span>Export chat (.txt)</span>
                  </button>
                  <div className="my-1 border-t border-[#e9edef] dark:border-[#2a3942]" />
                  <button
                    type="button"
                    onClick={() => {
                      setHeaderMenuOpen(false);
                      void onClearChat();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-sm text-red-600 dark:text-red-400 hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Trash2 size={15} />
                    <span>Clear chat</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Pinned Messages Banner */}
      {activePinned && (
        <div className="z-10 flex items-center gap-2.5 border-b border-[#e9edef] dark:border-[#1f2a30] bg-[#f7f8fa] dark:bg-[#141c21] px-4 py-2">
          <Pin size={14} className="shrink-0 text-[var(--wa-accent)] rotate-45" />
          <button
            type="button"
            onClick={() => {
              jumpToMessage(activePinned.messageId);
              if (pinnedEntries.length > 1) {
                setActivePinIdx((i) => (i + 1) % pinnedEntries.length);
              }
            }}
            className="min-w-0 flex-1 text-left"
          >
            <p className="text-[11px] font-semibold text-[var(--wa-accent)]">
              Pinned message
              {pinnedEntries.length > 1
                ? ` (${(activePinIdx % pinnedEntries.length) + 1}/${pinnedEntries.length})`
                : ''}
            </p>
            <p className="truncate text-xs text-[#3b4a54] dark:text-[#d1d7db]">
              {(() => {
                const pinnedMsg = messageMap.get(activePinned.messageId);
                if (!pinnedMsg) return 'Pinned message';
                return pinnedMsg.text || pinnedMsg.media?.fileName || `[${pinnedMsg.kind}]`;
              })()}
            </p>
          </button>
          {onPinMessage && (
            <button
              type="button"
              onClick={() => void onPinMessage(activePinned.messageId, true)}
              className="rounded-full p-1 text-[#667781] hover:bg-black/5 dark:hover:bg-white/10"
              title="Unpin message"
              aria-label="Unpin message"
            >
              <X size={14} />
            </button>
          )}
        </div>
      )}

      {/* In-chat search bar */}
      {searchOpen && (
        <div className="flex items-center gap-2 border-b border-[#e9edef] dark:border-[#222e35] bg-white dark:bg-[#111b21] px-4 py-2">
          <Search size={14} className="text-[#667781]" />
          <input
            type="text"
            autoFocus
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search in conversation"
            className="flex-1 bg-transparent text-sm text-[#111b21] dark:text-[#e9edef] focus:outline-none"
          />
          <span className="text-xs tabular-nums text-[#667781] dark:text-[#8696a0]">
            {searchQuery ? `${visibleMessages.length} found` : ''}
          </span>
          <button
            type="button"
            onClick={() => {
              setSearchOpen(false);
              setSearchQuery('');
            }}
            className="text-[#667781] hover:text-[#111b21] dark:hover:text-[#e9edef]"
            aria-label="Close message search"
          >
            <X size={16} />
          </button>
        </div>
      )}

      {/* Message timeline with custom wallpaper support */}
      <div
        ref={scrollRef}
        onScroll={handleScroll}
        className={`relative flex-1 min-h-0 overflow-y-auto wa-scroll py-3 ${wallpaperStyle.className}`}
        style={wallpaperStyle.style}
      >
        <div className="mx-auto mb-3 flex max-w-md items-center justify-center gap-1.5 rounded-xl bg-black/60 px-3.5 py-2 text-center text-[11.5px] leading-snug text-white/95">
          <Lock size={11} className="shrink-0" />
          <span>Messages are end-to-end encrypted via WhatsApp.</span>
        </div>

        {/* Fetch older history button */}
        <div className="mb-3 flex flex-wrap items-center justify-center gap-2">
          {hiddenEarlierCount > 0 && (
            <button
              type="button"
              onClick={() => {
                const el = scrollRef.current;
                const prevHeight = el?.scrollHeight ?? 0;
                const prevTop = el?.scrollTop ?? 0;
                setVisibleLimit((n) => n + 60);
                window.requestAnimationFrame(() => {
                  if (el) el.scrollTop = prevTop + (el.scrollHeight - prevHeight);
                });
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-black/65 px-3.5 py-1 text-[11px] font-medium text-white/95 hover:bg-black/80"
            >
              <span>Show {Math.min(60, hiddenEarlierCount)} earlier ({hiddenEarlierCount} hidden)</span>
            </button>
          )}
          <button
            type="button"
            disabled={loadingOlder}
            onClick={() => {
              setLoadingOlder(true);
              setVisibleLimit((n) => n + 80);
              void onLoadOlderMessages().finally(() => setLoadingOlder(false));
            }}
            className="inline-flex items-center gap-1.5 rounded-full bg-black/60 px-3.5 py-1 text-[11px] font-medium text-white/95 hover:bg-black/75 disabled:opacity-60"
          >
            <History size={12} />
            <span>{loadingOlder ? 'Loading…' : 'Load earlier messages'}</span>
          </button>
        </div>

        {visibleMessages.length === 0 ? (
          <div className="flex h-40 flex-col items-center justify-center px-6 text-center">
            <span className="rounded-xl bg-black/60 px-4 py-2 text-xs text-white/95">
              {searchQuery
                ? 'No messages match your search.'
                : 'No synced messages here yet. Send a message below or tap Load earlier messages.'}
            </span>
          </div>
        ) : (
          visibleMessages.map((msg, idx) => {
            const prev = idx > 0 ? visibleMessages[idx - 1] : null;
            const next = idx < visibleMessages.length - 1 ? visibleMessages[idx + 1] : null;
            const showDate = !prev || !isSameDay(prev.timestamp, msg.timestamp);
            const nextHasDate = !next || !isSameDay(msg.timestamp, next.timestamp);
            const sameAsPrev =
              Boolean(prev) &&
              !showDate &&
              prev!.fromMe === msg.fromMe &&
              (msg.fromMe || prev!.senderJid === msg.senderJid) &&
              prev!.kind !== 'revoked';
            const sameAsNext =
              Boolean(next) &&
              !nextHasDate &&
              next!.fromMe === msg.fromMe &&
              (msg.fromMe || next!.senderJid === msg.senderJid) &&
              msg.kind !== 'revoked';
            const isFirstInGroup = !sameAsPrev;
            const isLastInGroup = !sameAsNext;
            const showSenderName = chat.isGroup && !msg.fromMe && isFirstInGroup;
            const showUnreadDivider = unreadDividerMsgId === msg.id;

            return (
              <div key={msg.id}>
                {showDate && (
                  <div className="my-3.5 flex justify-center">
                    <span className="rounded-full bg-black/60 px-3.5 py-1 text-[11.5px] font-medium text-white/95">
                      {formatDateDivider(msg.timestamp)}
                    </span>
                  </div>
                )}

                {showUnreadDivider && (
                  <div className="my-3 flex justify-center">
                    <span className="rounded-full bg-black/80 px-4 py-1 text-[12px] font-medium text-white shadow-sm">
                      {initialUnreadCount} unread {initialUnreadCount === 1 ? 'message' : 'messages'}
                    </span>
                  </div>
                )}

                <MessageBubble
                  message={msg}
                  quotedMessage={msg.quoted ? messageMap.get(msg.quoted.id) : undefined}
                  isGroup={chat.isGroup}
                  meJid={meJid}
                  showSenderName={showSenderName}
                  isFirstInGroup={isFirstInGroup}
                  isLastInGroup={isLastInGroup}
                  isFresh={msg.timestamp >= freshCutoffRef.current}
                  selectMode={selectMode}
                  selected={selectedIdSet.has(msg.id)}
                  onToggleSelect={handleToggleSelect}
                  onEnterSelect={handleEnterSelect}
                  onReply={handleReplyMsg}
                  onForward={handleForwardMsg}
                  onInfo={onOpenMessageInfo}
                  onEdit={handleEditMsg}
                  onDelete={handleDeleteMsg}
                  onReact={handleReactMsg}
                  onStar={handleStarMsg}
                  onVotePoll={handleVotePollMsg}
                  onOpenMedia={onOpenMedia}
                  onJumpToMessage={jumpToMessage}
                  isPinned={pinnedIdSet.has(msg.id)}
                  onPin={onPinMessage ? handlePinMsg : undefined}
                  onRemind={onRemindMessage}
                  linkPreviewsEnabled={appearance.linkPreviewsEnabled}
                  onFetchLinkPreview={onFetchLinkPreview}
                  onTranslate={onTranslateMessage}
                  onTranscribe={onTranscribeVoiceNote ? handleTranscribeMsg : undefined}
                />
              </div>
            );
          })
        )}
      </div>

      {/* Scroll-to-bottom button */}
      {showScrollDown && (
        <button
          type="button"
          onClick={scrollToBottom}
          className="absolute bottom-20 right-4 z-20 flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-black/75 text-white shadow-md hover:bg-black/90 transition-colors"
          aria-label="Scroll to latest messages"
        >
          <ArrowDown size={18} />
        </button>
      )}

      {/* Pending attachment caption & view-once preview bar */}
      {pendingAttachment && (
        <div className="shrink-0 border-t border-[#e9edef] dark:border-[#1f2a30] bg-[#f7f8fa] dark:bg-[#141b20] px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl bg-black/10 flex items-center justify-center">
              {pendingAttachment.kind === 'image' ? (
                <img
                  src={pendingAttachment.base64}
                  alt="Preview"
                  className="h-full w-full object-cover"
                />
              ) : pendingAttachment.kind === 'video' ? (
                <video
                  src={pendingAttachment.base64}
                  className="h-full w-full object-cover"
                  muted
                />
              ) : pendingAttachment.kind === 'audio' ? (
                <FileAudio size={22} className="text-[var(--wa-accent)]" />
              ) : (
                <FileText size={22} className="text-[var(--wa-accent)]" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <p className="truncate text-xs font-medium text-[#111b21] dark:text-[#e9edef]">
                  {pendingAttachment.fileName}{' '}
                  <span className="font-normal text-[#667781] tabular-nums">
                    · {formatFileSize(pendingAttachment.size)}
                  </span>
                </p>
                <div className="flex items-center gap-1.5">
                  {(pendingAttachment.kind === 'image' || pendingAttachment.kind === 'video') && (
                    <button
                      type="button"
                      onClick={() =>
                        setPendingAttachment((p) =>
                          p ? { ...p, isViewOnce: !p.isViewOnce } : null
                        )
                      }
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        pendingAttachment.isViewOnce
                          ? 'bg-[var(--wa-accent)] text-white'
                          : 'bg-[#e9edef] dark:bg-[#2a3942] text-[#54656f] dark:text-[#aebac1]'
                      }`}
                    >
                      <Eye size={12} />
                      <span>View once</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setPendingAttachment(null)}
                    className="rounded-full p-1 text-[#667781] hover:bg-black/10"
                    aria-label="Remove attachment"
                  >
                    <X size={15} />
                  </button>
                </div>
              </div>
              <input
                type="text"
                value={pendingAttachment.caption}
                onChange={(e) =>
                  setPendingAttachment((p) => (p ? { ...p, caption: e.target.value } : null))
                }
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSendPendingAttachment();
                  }
                }}
                placeholder="Add a caption…"
                className="w-full rounded-xl bg-white dark:bg-[#222c33] px-3 py-1.5 text-sm text-[#111b21] dark:text-[#e9edef] focus:outline-none"
              />
            </div>
          </div>
        </div>
      )}

      {/* Reply / Edit preview banner */}
      {(replyTo || editingMsg) && !pendingAttachment && (
        <div
          key={editingMsg ? `edit-${editingMsg.id}` : `reply-${replyTo?.id}`}
          className="animate-banner-in flex items-center justify-between gap-3 border-t border-[#e9edef] dark:border-[#1f2a30] bg-[#f0f2f5] dark:bg-[#141b20] px-3.5 py-2"
        >
          <div className="min-w-0 flex-1 rounded-xl bg-white/90 dark:bg-[#1f2930] px-3 py-1.5 border-l-4 border-[var(--wa-accent)]">
            <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--wa-accent)]">
              {editingMsg ? (
                <>
                  <Pencil size={12} className="shrink-0" />
                  <span>Editing message</span>
                  <span className="ml-auto hidden sm:inline text-[10.5px] font-normal text-[#8696a0]">
                    Esc to cancel
                  </span>
                </>
              ) : (
                `Replying to ${
                  replyTo?.fromMe
                    ? 'yourself'
                    : contacts && replyTo?.senderJid
                      ? resolveContactName(replyTo.senderJid, contacts, replyTo.senderName)
                      : replyTo?.senderName
                }`
              )}
            </p>
            <p className="truncate text-xs text-[#54656f] dark:text-[#aebac1]">
              {(editingMsg || replyTo)?.text || (editingMsg || replyTo)?.kind}
            </p>
          </div>
          <button
            type="button"
            onClick={handleCancelBanner}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#54656f] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            aria-label={editingMsg ? 'Cancel edit' : 'Cancel reply'}
            title={editingMsg ? 'Cancel edit (Esc)' : 'Cancel reply (Esc)'}
          >
            <X size={17} />
          </button>
        </div>
      )}

      {/* One-Tap AI Smart Replies Bar */}
      {smartReplies.length > 0 && !editingMsg && !pendingAttachment && !recording && (
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar border-t border-[#e9edef] dark:border-[#1f2a30] bg-[#f7f8fa] dark:bg-[#0f161b] px-3 py-1.5">
          <Sparkles size={13} className="shrink-0 text-[var(--wa-accent)]" />
          {smartReplies.map((reply, i) => (
            <button
              key={`${i}_${reply}`}
              type="button"
              onClick={() => {
                setSmartReplies([]);
                handleTyping(reply);
                inputRef.current?.focus();
              }}
              className="shrink-0 rounded-full border border-[#d1d7db] dark:border-[#2a3942] bg-white dark:bg-[#1f2930] px-3 py-1 text-xs font-medium text-[#111b21] dark:text-[#e9edef] hover:border-[var(--wa-accent)] hover:text-[var(--wa-accent)] transition-colors"
            >
              {reply}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              if (lastIncomingTextMsg) setSmartRepliesDismissedFor(lastIncomingTextMsg.id);
              setSmartReplies([]);
            }}
            className="ml-auto shrink-0 rounded-full p-1 text-[#8696a0] hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Dismiss suggestions"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* Hidden file inputs */}
      <input
        ref={imageInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        className="hidden"
        onChange={(e) => handleFileChange(e, false)}
      />
      <input
        ref={audioInputRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => handleFileChange(e, false)}
      />
      <input
        ref={docInputRef}
        type="file"
        accept="*/*"
        className="hidden"
        onChange={(e) => handleFileChange(e, true)}
      />
      <input
        ref={stickerInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void handleSendStickerFile(e)}
      />

      {/* Multi-select action bar OR sleek WhatsApp pill composer */}
      {selectMode ? (
        <footer className="flex h-16 shrink-0 items-center justify-between gap-3 border-t border-[#e9edef] dark:border-[#1f2a30] bg-white dark:bg-[#0b1014] px-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setSelectMode(false);
                setSelectedIds([]);
              }}
              className="rounded-full p-2 text-[#54656f] dark:text-[#aebac1] hover:bg-black/5"
              aria-label="Exit selection"
            >
              <X size={18} />
            </button>
            <span className="text-sm font-medium tabular-nums text-[#111b21] dark:text-[#e9edef]">
              {selectedIds.length} selected
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={() => {
                onOpenForwardModal(selectedIds);
                setSelectMode(false);
                setSelectedIds([]);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--wa-accent)] px-4 py-2 text-xs font-medium text-white disabled:opacity-50"
            >
              <Forward size={14} />
              <span>Forward</span>
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={() => void handleBulkStar()}
              className="rounded-full border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#222c33] p-2 text-[#54656f] dark:text-[#e9edef] disabled:opacity-50"
              title="Star selected"
              aria-label="Star selected"
            >
              <Star size={15} />
            </button>
            <button
              type="button"
              disabled={selectedIds.length === 0}
              onClick={() => void handleBulkDelete()}
              className="rounded-full border border-red-200 dark:border-red-900/50 bg-white dark:bg-[#222c33] p-2 text-red-600 dark:text-red-400 disabled:opacity-50"
              title="Delete selected"
              aria-label="Delete selected"
            >
              <Trash2 size={15} />
            </button>
          </div>
        </footer>
      ) : (
        <footer className="relative flex shrink-0 items-end gap-2 px-2 sm:px-3 py-2 bg-[#f0f2f5] dark:bg-[#0b1014]">
          {/* Emoji + Stickers Drawer */}
          {pickerOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setPickerOpen(false)} />
              <div className="wa-menu-shadow absolute bottom-[66px] left-2 sm:left-3 z-30 w-[calc(100vw-16px)] max-w-[336px] rounded-2xl border border-[#e9edef] dark:border-[#25323b] bg-white dark:bg-[#1a2329] p-3">
                {/* Mode switcher: Emoji vs Stickers */}
                <div className="mb-2.5 flex items-center gap-1 rounded-full bg-[#f0f2f5] dark:bg-[#0f161b] p-1">
                  <button
                    type="button"
                    onClick={() => setPickerMode('emoji')}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition-colors ${
                      pickerMode === 'emoji'
                        ? 'bg-white dark:bg-[#233138] text-[#111b21] dark:text-white shadow-xs'
                        : 'text-[#667781] dark:text-[#8696a0]'
                    }`}
                  >
                    <Smile size={14} />
                    <span>Emoji</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPickerMode('stickers')}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-semibold transition-colors ${
                      pickerMode === 'stickers'
                        ? 'bg-white dark:bg-[#233138] text-[#111b21] dark:text-white shadow-xs'
                        : 'text-[#667781] dark:text-[#8696a0]'
                    }`}
                  >
                    <Sticker size={14} />
                    <span>Stickers</span>
                  </button>
                </div>

                {pickerMode === 'emoji' ? (
                  <>
                    <div className="mb-2 flex items-center gap-1 overflow-x-auto no-scrollbar pb-1">
                      {EMOJI_CATEGORIES.map((cat, idx) => (
                        <button
                          key={cat.label}
                          type="button"
                          onClick={() => setEmojiTab(idx)}
                          className={`rounded-full px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                            emojiTab === idx
                              ? 'bg-[var(--wa-soft-bg-light)] dark:bg-[var(--wa-soft-bg-dark)] text-[var(--wa-badge-fg)] dark:text-[var(--wa-accent)]'
                              : 'text-[#667781] hover:bg-[#f0f2f5] dark:hover:bg-[#111b21]'
                          }`}
                        >
                          {cat.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid max-h-48 grid-cols-8 gap-1 overflow-y-auto wa-scroll">
                      {EMOJI_CATEGORIES[emojiTab].emojis.map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() => {
                            const next = text + emoji;
                            setText(next);
                            if (!editingMsg) onDraftChange?.(chat.jid, next);
                            inputRef.current?.focus();
                          }}
                          className="flex h-8 w-8 items-center justify-center rounded-lg text-lg hover:bg-[#f0f2f5] dark:hover:bg-[#111b21]"
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </>
                ) : (
                  <div className="space-y-2.5">
                    <button
                      type="button"
                      disabled={sendingSticker}
                      onClick={() => stickerInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] py-2 text-xs font-semibold text-white transition-colors disabled:opacity-60"
                    >
                      <Sticker size={15} />
                      <span>{sendingSticker ? 'Sending sticker…' : 'Create sticker from image'}</span>
                    </button>

                    {recentStickers.length === 0 ? (
                      <p className="py-6 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                        Stickers you receive in chats will appear here for one-tap sending. You can also turn any photo into a sticker above.
                      </p>
                    ) : (
                      <div className="grid max-h-48 grid-cols-4 gap-2 overflow-y-auto wa-scroll pr-0.5">
                        {recentStickers.map((st) => (
                          <StickerPickerTile
                            key={st.id}
                            sticker={st}
                            disabled={sendingSticker}
                            onSelect={(s) => void handleSendExistingSticker(s)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Attach Menu */}
          {attachOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setAttachOpen(false)} />
              <div className="wa-menu-shadow absolute bottom-[66px] right-14 z-30 w-52 rounded-2xl border border-[#e9edef] dark:border-[#25323b] bg-white dark:bg-[#1f2930] py-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setAttachOpen(false);
                    setCameraOpen(true);
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#141b20]"
                >
                  <Camera size={17} className="text-rose-500" />
                  <span>Camera (photo / video)</span>
                </button>
                <button
                  type="button"
                  onClick={() => imageInputRef.current?.click()}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#141b20]"
                >
                  <ImageIcon size={17} className="text-[var(--wa-accent)]" />
                  <span>Photos & videos (storage)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAttachOpen(false);
                    stickerInputRef.current?.click();
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#141b20]"
                >
                  <Sticker size={17} className="text-pink-500" />
                  <span>Create sticker</span>
                </button>
                <button
                  type="button"
                  onClick={() => audioInputRef.current?.click()}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#141b20]"
                >
                  <FileAudio size={17} className="text-orange-500" />
                  <span>Audio / voice file</span>
                </button>
                <button
                  type="button"
                  onClick={() => docInputRef.current?.click()}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#141b20]"
                >
                  <FileText size={17} className="text-indigo-500" />
                  <span>Document</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAttachOpen(false);
                    onOpenPollModal();
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#141b20]"
                >
                  <BarChart3 size={17} className="text-amber-500" />
                  <span>Poll</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAttachOpen(false);
                    onOpenLocationModal();
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#141b20]"
                >
                  <MapPin size={17} className="text-emerald-500" />
                  <span>Location</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAttachOpen(false);
                    onOpenContactModal();
                  }}
                  className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#141b20]"
                >
                  <UserRound size={17} className="text-sky-500" />
                  <span>Contact card</span>
                </button>
                {onOpenSchedule && (
                  <button
                    type="button"
                    onClick={() => {
                      setAttachOpen(false);
                      onOpenSchedule(text);
                    }}
                    className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#141b20]"
                  >
                    <CalendarClock size={17} className="text-teal-500" />
                    <span>Schedule message</span>
                  </button>
                )}
              </div>
            </>
          )}

          {/* Quick Replies Popover */}
          {quickOpen && quickReplies && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setQuickOpen(false)} />
              <div className="wa-menu-shadow absolute bottom-[66px] right-14 z-30 w-72 rounded-2xl border border-[#e9edef] dark:border-[#25323b] bg-white dark:bg-[#1f2930] overflow-hidden">
                <div className="flex items-center justify-between border-b border-[#e9edef] dark:border-[#2a3942] px-3.5 py-2.5">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-[#111b21] dark:text-white">
                    <Zap size={13} className="text-[var(--wa-accent)]" />
                    Quick replies
                  </span>
                  {onOpenQuickReplies && (
                    <button
                      type="button"
                      onClick={() => {
                        setQuickOpen(false);
                        onOpenQuickReplies();
                      }}
                      className="text-[11px] font-semibold text-[var(--wa-accent)] hover:underline"
                    >
                      Manage
                    </button>
                  )}
                </div>
                <div className="max-h-56 overflow-y-auto wa-scroll divide-y divide-[#f0f2f5] dark:divide-[#27343c]">
                  {quickReplies.length === 0 ? (
                    <p className="px-3.5 py-4 text-center text-xs text-[#667781] dark:text-[#8696a0]">
                      No templates yet.
                    </p>
                  ) : (
                    quickReplies.map((qr) => (
                      <button
                        key={qr.id}
                        type="button"
                        onClick={() => {
                          setQuickOpen(false);
                          handleTyping(text ? `${text} ${qr.text}` : qr.text);
                          inputRef.current?.focus();
                        }}
                        className="w-full px-3.5 py-2.5 text-left hover:bg-[#f5f6f6] dark:hover:bg-[#141b20] transition-colors"
                      >
                        <p className="text-xs font-semibold text-[var(--wa-accent)]">{qr.label}</p>
                        <p className="mt-0.5 line-clamp-2 text-xs text-[#3b4a54] dark:text-[#d1d7db]">
                          {qr.text}
                        </p>
                      </button>
                    ))
                  )}
                </div>
              </div>
            </>
          )}

          {/* Sleek rounded dark WhatsApp pill composer */}
          <div className="flex min-h-[48px] flex-1 items-end gap-0.5 rounded-[26px] bg-white dark:bg-[#1f2930] px-1.5 py-1 shadow-[0_1px_2px_rgba(0,0,0,0.08)]">
            {recording ? (
              <div className="flex flex-1 items-center justify-between gap-2 px-2 py-1 text-sm">
                <button
                  type="button"
                  onClick={() => stopRecording(true)}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-red-600 dark:text-red-400 hover:bg-red-500/10"
                  title="Cancel recording"
                  aria-label="Cancel voice recording"
                >
                  <Trash2 size={17} />
                </button>
                <span className="flex items-center gap-2 font-medium text-red-600 dark:text-red-400">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse" />
                  <span className="text-xs sm:text-sm">Recording…</span>
                </span>
                <span className="font-mono text-xs tabular-nums text-[#54656f] dark:text-[#aebac1] pr-2">
                  {formatDuration(recordSeconds)}
                </span>
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setAttachOpen(false);
                    setQuickOpen(false);
                    setPickerOpen((o) => !o);
                  }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#54656f] dark:text-[#aebac1] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  title="Emoji & stickers"
                  aria-label="Open emoji and stickers"
                >
                  <Smile size={22} strokeWidth={1.8} />
                </button>

                <textarea
                  ref={inputRef}
                  rows={1}
                  value={text}
                  onChange={(e) => handleTyping(e.target.value)}
                  onKeyDown={handleKeyDown}
                  onPaste={handlePaste}
                  placeholder={editingMsg ? 'Edit message' : 'Message'}
                  className="max-h-32 flex-1 min-w-0 resize-none bg-transparent px-1 py-[8px] text-[15.5px] leading-[22px] text-[#111b21] dark:text-white placeholder:text-[#667781] dark:placeholder:text-[#8696a0] focus:outline-none wa-scroll"
                />

                {quickReplies && (
                  <button
                    type="button"
                    onClick={() => {
                      setPickerOpen(false);
                      setAttachOpen(false);
                      setQuickOpen((o) => !o);
                    }}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#54656f] dark:text-[#aebac1] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                    title="Quick replies"
                    aria-label="Insert quick reply"
                  >
                    <Zap size={18} strokeWidth={1.9} />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setPickerOpen(false);
                    setQuickOpen(false);
                    setAttachOpen((o) => !o);
                  }}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#54656f] dark:text-[#aebac1] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                  title="Attach file, sticker, audio, poll, location, or contact"
                  aria-label="Attach media or file"
                >
                  <Paperclip size={20} strokeWidth={1.9} />
                </button>

                {!text.trim() && !pendingAttachment && (
                  <button
                    type="button"
                    onClick={() => setCameraOpen(true)}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[#54656f] dark:text-[#aebac1] hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
                    title="Open camera"
                    aria-label="Open camera"
                  >
                    <Camera size={21} strokeWidth={1.8} />
                  </button>
                )}
              </>
            )}
          </div>

          {/* Circular accent Mic / Send / Save Edit button */}
          {editingMsg ? (
            <button
              key="save-edit"
              type="button"
              onClick={() => void handleSend()}
              disabled={sending || !text.trim()}
              className="animate-btn-pop flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] text-white shadow-sm transition-colors active:scale-95 disabled:opacity-50"
              title="Save edit"
              aria-label="Save edited message"
            >
              {sending ? <Loader2 size={20} className="animate-spin" /> : <Check size={22} strokeWidth={2.5} />}
            </button>
          ) : text.trim() || pendingAttachment ? (
            <button
              key="send"
              type="button"
              onClick={() => void handleSend()}
              disabled={sending}
              className="animate-btn-pop flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] text-white shadow-sm transition-colors active:scale-95 disabled:opacity-60"
              title="Send"
              aria-label="Send message"
            >
              {sending ? <Loader2 size={20} className="animate-spin" /> : <Send size={20} className="translate-x-[1px]" />}
            </button>
          ) : recording ? (
            <button
              key="send-voice"
              type="button"
              onClick={() => stopRecording(false)}
              className="animate-btn-pop flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] text-white shadow-sm transition-colors active:scale-95"
              title="Send voice message"
              aria-label="Send voice message"
            >
              <Send size={20} className="translate-x-[1px]" />
            </button>
          ) : (
            <button
              key="mic"
              type="button"
              onClick={() => void startRecording()}
              className="animate-btn-pop flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] text-white shadow-sm transition-colors active:scale-95"
              title="Record voice message"
              aria-label="Record voice message"
            >
              <Mic size={21} strokeWidth={2} />
            </button>
          )}
        </footer>
      )}

      {multiItems.length > 0 && (
        <MultiMediaComposerModal
          items={multiItems}
          onUpdateCaption={(id, caption) =>
            setMultiItems((prev) => prev.map((it) => (it.id === id ? { ...it, caption } : it)))
          }
          onRemove={(id) => setMultiItems((prev) => prev.filter((it) => it.id !== id))}
          onSendAll={handleSendMultiItems}
          onClose={() => setMultiItems([])}
        />
      )}

      {cameraOpen && (
        <CameraCaptureModal
          title={`Camera · ${chat.name}`}
          submitLabel="Send"
          maxVideoSeconds={60}
          onCapture={async ({ file, kind, caption }) => {
            try {
              const base64 = await fileToBase64(file);
              await onSendMessage({
                chatJid: chat.jid,
                kind,
                mediaBase64: base64,
                mimetype: file.type || (kind === 'video' ? 'video/mp4' : 'image/jpeg'),
                fileName: file.name,
                text: caption || undefined,
                quotedId: replyTo?.id,
              });
              setReplyTo(null);
              window.requestAnimationFrame(scrollToBottom);
            } catch (err) {
              onError(err instanceof Error ? err.message : 'Failed to send captured media.');
              throw err;
            }
          }}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </div>
  );
}
