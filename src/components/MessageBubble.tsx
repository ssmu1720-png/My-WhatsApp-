import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bell,
  Check,
  CheckCheck,
  CheckSquare,
  ChevronDown,
  Clock,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Forward,
  ImageOff,
  Info,
  Languages,
  Loader2,
  MapPin,
  Maximize2,
  Mic,
  Pause,
  Pencil,
  Pin,
  Play,
  Reply,
  RotateCcw,
  Smile,
  Square,
  Star,
  Trash2,
  UserRound,
} from 'lucide-react';
import type { ChatMessage, LinkPreviewData } from '../../shared/types.ts';
import {
  avatarColorFor,
  downloadMediaUrl,
  formatDuration,
  formatFileSize,
  formatTime,
  isSafeUrl,
} from '../lib/format.ts';
import { Avatar } from './Avatar.tsx';

const QUICK_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

function buildWaveform(seed: string, bars = 28): number[] {
  let hash = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const out: number[] = [];
  for (let i = 0; i < bars; i++) {
    hash ^= i * 131;
    hash = Math.imul(hash, 16777619);
    const norm = ((hash >>> 0) % 100) / 100;
    out.push(0.22 + norm * 0.78);
  }
  return out;
}

function VoiceNotePlayer({
  src,
  seed,
  isOut,
  senderName,
}: {
  src: string;
  seed: string;
  isOut: boolean;
  senderName: string;
}) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);
  const waveform = useMemo(() => buildWaveform(seed, 30), [seed]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = rate;
  }, [rate]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      void el.play().catch(() => {});
    }
  };

  const progress = duration > 0 ? Math.min(1, current / duration) : 0;

  return (
    <div className="flex min-w-[230px] sm:min-w-[268px] items-center gap-2.5 py-1 pr-1">
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setCurrent(0);
        }}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (Number.isFinite(e.currentTarget.duration)) {
            setDuration(e.currentTarget.duration);
          }
        }}
      />

      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          togglePlay();
        }}
        aria-label={playing ? 'Pause voice note' : 'Play voice note'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full hover:bg-black/10 dark:hover:bg-white/10 transition-colors ${
          isOut
            ? 'text-[var(--wa-out-fg-light)]/80 dark:text-[var(--wa-out-fg-dark)]/90'
            : 'text-[#54656f] dark:text-[#aebac1]'
        }`}
      >
        {playing ? (
          <Pause size={21} fill="currentColor" strokeWidth={1.5} />
        ) : (
          <Play size={21} fill="currentColor" strokeWidth={1.5} className="ml-0.5" />
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div
          className="flex h-7 items-center gap-[2px] cursor-pointer"
          role="slider"
          aria-label="Voice note progress"
          aria-valuemin={0}
          aria-valuemax={Math.round(duration || 100)}
          aria-valuenow={Math.round(current)}
          onClick={(e) => {
            e.stopPropagation();
            const el = audioRef.current;
            if (!el || !duration) return;
            const rect = e.currentTarget.getBoundingClientRect();
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            el.currentTime = ratio * duration;
            setCurrent(el.currentTime);
          }}
        >
          {waveform.map((amp, i) => {
            const active = i / waveform.length <= progress;
            return (
              <span
                key={i}
                className={`w-[3px] rounded-full transition-colors ${
                  active
                    ? isOut
                      ? 'bg-[var(--wa-accent)] dark:bg-[#7bd4ff]'
                      : 'bg-[var(--wa-accent)] dark:bg-[#53bdeb]'
                    : isOut
                      ? 'bg-black/20 dark:bg-white/30'
                      : 'bg-[#b3c1c8] dark:bg-[#586a73]'
                }`}
                style={{ height: `${Math.round(amp * 22)}px` }}
              />
            );
          })}
        </div>
        <div
          className={`mt-0.5 flex items-center justify-between text-[10.5px] tabular-nums ${
            isOut
              ? 'text-[var(--wa-out-fg-light)]/65 dark:text-[var(--wa-out-fg-dark)]/75'
              : 'text-[#667781] dark:text-[#aebac1]'
          }`}
        >
          <span>{formatDuration(playing || current > 0 ? current : duration)}</span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setRate((r) => (r === 1 ? 1.5 : r === 1.5 ? 2 : 1));
            }}
            className="rounded-full bg-black/10 dark:bg-white/15 px-1.5 py-0.2 font-semibold text-[10px] hover:bg-black/20"
            aria-label="Change playback speed"
          >
            {rate}x
          </button>
        </div>
      </div>

      <div className="relative shrink-0">
        <div
          className="flex h-10 w-10 items-center justify-center rounded-full text-xs font-semibold text-white"
          style={{ backgroundColor: avatarColorFor(seed) }}
          aria-hidden="true"
        >
          {senderName.slice(0, 1).toUpperCase() || 'A'}
        </div>
        <span
          className={`absolute -bottom-0.5 -left-1 flex h-4 w-4 items-center justify-center rounded-full ${
            isOut
              ? 'bg-[var(--wa-out-bg-light)] dark:bg-[var(--wa-out-bg-dark)] text-[var(--wa-accent)] dark:text-[#7bd4ff]'
              : 'bg-white dark:bg-[#202c33] text-[var(--wa-accent)]'
          }`}
        >
          <Mic size={11} strokeWidth={2.5} />
        </span>
      </div>
    </div>
  );
}

interface MessageBubbleProps {
  message: ChatMessage;
  quotedMessage?: ChatMessage;
  isGroup: boolean;
  meJid: string;
  showSenderName: boolean;
  isFirstInGroup?: boolean;
  isLastInGroup?: boolean;
  isFresh?: boolean;
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: (id: string) => void;
  onEnterSelect?: (id: string) => void;
  onReply: (msg: ChatMessage) => void;
  onForward: (msg: ChatMessage) => void;
  onInfo: (msg: ChatMessage) => void;
  onEdit: (msg: ChatMessage) => void;
  onDelete: (msg: ChatMessage, forEveryone: boolean) => void;
  onReact: (msg: ChatMessage, emoji: string) => void;
  onStar: (msg: ChatMessage) => void;
  onVotePoll: (msg: ChatMessage, optionName: string) => void;
  onOpenMedia: (msg: ChatMessage) => void;
  onJumpToMessage?: (id: string) => void;
  isPinned?: boolean;
  onPin?: (msg: ChatMessage, unpin: boolean) => void;
  onRemind?: (msg: ChatMessage) => void;
  linkPreviewsEnabled?: boolean;
  onFetchLinkPreview?: (url: string) => Promise<LinkPreviewData>;
  onTranslate?: (text: string, targetLanguage: string) => Promise<string>;
  onTranscribe?: (msg: ChatMessage) => Promise<string>;
}

const URL_REGEX = /https?:\/\/[^\s<>'"]+/i;
const TRANSLATE_LANGS = ['English', 'Spanish', 'French', 'Swahili', 'Arabic', 'Portuguese', 'German', 'Hindi'];
const previewMemoryCache = new Map<string, LinkPreviewData | null>();
const MAX_CONCURRENT_PREVIEWS = 2;
let activePreviewFetches = 0;
const previewQueue: Array<() => void> = [];

function enqueueLinkPreview(
  url: string,
  fetcher: (u: string) => Promise<LinkPreviewData>
): Promise<LinkPreviewData | null> {
  if (previewMemoryCache.has(url)) {
    return Promise.resolve(previewMemoryCache.get(url) ?? null);
  }
  return new Promise((resolve) => {
    const run = () => {
      activePreviewFetches += 1;
      fetcher(url)
        .then((data) => {
          previewMemoryCache.set(url, data);
          resolve(data);
        })
        .catch(() => {
          previewMemoryCache.set(url, null);
          resolve(null);
        })
        .finally(() => {
          activePreviewFetches -= 1;
          const next = previewQueue.shift();
          if (next) next();
        });
    };
    if (activePreviewFetches < MAX_CONCURRENT_PREVIEWS) {
      run();
    } else {
      previewQueue.push(run);
    }
  });
}

export const MessageBubble = memo(function MessageBubble({
  message,
  quotedMessage,
  isGroup,
  meJid,
  showSenderName,
  isFirstInGroup = true,
  isLastInGroup = true,
  isFresh = false,
  selectMode = false,
  selected = false,
  onToggleSelect,
  onEnterSelect,
  onReply,
  onForward,
  onInfo,
  onEdit,
  onDelete,
  onReact,
  onStar,
  onVotePoll,
  onOpenMedia,
  onJumpToMessage,
  isPinned = false,
  onPin,
  onRemind,
  linkPreviewsEnabled = true,
  onFetchLinkPreview,
  onTranslate,
  onTranscribe,
}: MessageBubbleProps) {
  const [reactOpen, setReactOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [mediaLoaded, setMediaLoaded] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [autoRetryDone, setAutoRetryDone] = useState(0);
  const [quotedThumbFailed, setQuotedThumbFailed] = useState(false);
  const [audioFailed, setAudioFailed] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [linkPreview, setLinkPreview] = useState<LinkPreviewData | null>(null);
  const [translateOpen, setTranslateOpen] = useState(false);
  const [translatedText, setTranslatedText] = useState<string | null>(null);
  const [translateLang, setTranslateLang] = useState('English');
  const [translating, setTranslating] = useState(false);
  const [transcript, setTranscript] = useState<string | null>(null);
  const [transcribing, setTranscribing] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [burstEmoji, setBurstEmoji] = useState<{ emoji: string; nonce: number } | null>(null);
  const [editedFlash, setEditedFlash] = useState(false);
  const [downloadingMedia, setDownloadingMedia] = useState(false);
  const [downloadedMedia, setDownloadedMedia] = useState(false);
  const prevEditedAtRef = useRef<number | undefined>(message.editedAt);
  const burstTimerRef = useRef<number | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const mediaRetryTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const prev = prevEditedAtRef.current;
    prevEditedAtRef.current = message.editedAt;
    if (message.editedAt && prev !== message.editedAt) {
      setEditedFlash(true);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      flashTimerRef.current = window.setTimeout(() => setEditedFlash(false), 820);
    }
  }, [message.editedAt]);

  useEffect(() => {
    return () => {
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
      if (flashTimerRef.current) window.clearTimeout(flashTimerRef.current);
      if (mediaRetryTimerRef.current) window.clearTimeout(mediaRetryTimerRef.current);
    };
  }, []);

  const triggerReaction = (emoji: string) => {
    if (emoji) {
      setBurstEmoji({ emoji, nonce: Date.now() });
      if (burstTimerRef.current) window.clearTimeout(burstTimerRef.current);
      burstTimerRef.current = window.setTimeout(() => setBurstEmoji(null), 650);
    }
    onReact(message, emoji);
  };

  const firstUrl = useMemo(() => {
    if (!linkPreviewsEnabled || message.kind !== 'text' || !message.text) return null;
    const match = URL_REGEX.exec(message.text);
    if (!match?.[0]) return null;
    return match[0].replace(/[.,;:!?)\]]+$/, '');
  }, [linkPreviewsEnabled, message.kind, message.text]);

  useEffect(() => {
    if (!firstUrl || !onFetchLinkPreview) {
      setLinkPreview(null);
      return;
    }
    if (previewMemoryCache.has(firstUrl)) {
      setLinkPreview(previewMemoryCache.get(firstUrl) ?? null);
      return;
    }
    let cancelled = false;
    void enqueueLinkPreview(firstUrl, onFetchLinkPreview).then((data) => {
      if (!cancelled) setLinkPreview(data);
    });
    return () => {
      cancelled = true;
    };
  }, [firstUrl, onFetchLinkPreview]);

  const handleRunTranslate = async (lang: string) => {
    if (!onTranslate || !message.text) return;
    setTranslateLang(lang);
    setTranslating(true);
    setAiError(null);
    try {
      const out = await onTranslate(message.text, lang);
      setTranslatedText(out);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Translation failed.');
    } finally {
      setTranslating(false);
    }
  };

  const handleRunTranscribe = async () => {
    if (!onTranscribe || transcribing) return;
    setTranscribing(true);
    setAiError(null);
    try {
      const out = await onTranscribe(message);
      setTranscript(out);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Transcription failed.');
    } finally {
      setTranscribing(false);
    }
  };

  const isOut = message.fromMe;
  const baseMediaSrc =
    message.media?.url && isSafeUrl(message.media.url)
      ? message.media.url
      : message.media?.hasDownloadable ||
          message.kind === 'sticker' ||
          message.kind === 'image' ||
          message.kind === 'video'
        ? `/api/media/${encodeURIComponent(message.id)}`
        : null;

  const safeThumbSrc =
    message.media?.thumbUrl && isSafeUrl(message.media.thumbUrl) && !thumbFailed
      ? message.media.thumbUrl
      : null;

  useEffect(() => {
    setMediaFailed(false);
    setMediaLoaded(false);
    setAudioFailed(false);
    setThumbFailed(false);
    setRetryCount(0);
    setAutoRetryDone(0);
    if (mediaRetryTimerRef.current) {
      window.clearTimeout(mediaRetryTimerRef.current);
      mediaRetryTimerRef.current = null;
    }
  }, [message.id, baseMediaSrc]);

  const handleMediaError = () => {
    if (autoRetryDone < 2 && baseMediaSrc) {
      const nextAttempt = autoRetryDone + 1;
      const delayMs = nextAttempt === 1 ? 1400 : 3200;
      setAutoRetryDone(nextAttempt);
      if (mediaRetryTimerRef.current) window.clearTimeout(mediaRetryTimerRef.current);
      mediaRetryTimerRef.current = window.setTimeout(() => {
        setMediaFailed(false);
        setMediaLoaded(false);
        setRetryCount((n) => n + 1);
      }, delayMs);
      return;
    }
    setMediaFailed(true);
  };

  const mediaSrc = baseMediaSrc
    ? retryCount > 0
      ? `${baseMediaSrc}${baseMediaSrc.includes('?') ? '&' : '?'}r=${retryCount}`
      : baseMediaSrc
    : null;

  const quotedMediaSrc = useMemo(() => {
    if (!quotedMessage) return null;
    if (
      quotedMessage.kind !== 'image' &&
      quotedMessage.kind !== 'sticker' &&
      quotedMessage.kind !== 'video'
    ) {
      return null;
    }
    if (quotedMessage.media?.url && isSafeUrl(quotedMessage.media.url)) {
      return quotedMessage.media.url;
    }
    if (quotedMessage.media?.thumbUrl && isSafeUrl(quotedMessage.media.thumbUrl)) {
      return quotedMessage.media.thumbUrl;
    }
    if (quotedMessage.media?.hasDownloadable) {
      return `/api/media/${encodeURIComponent(quotedMessage.id)}`;
    }
    return null;
  }, [quotedMessage]);

  useEffect(() => {
    setQuotedThumbFailed(false);
  }, [quotedMediaSrc]);

  const isVoiceNote =
    message.kind === 'audio' &&
    Boolean(
      message.media?.isVoiceNote ||
        message.media?.mimetype?.includes('ogg') ||
        message.media?.mimetype?.includes('opus')
    );

  const renderTicks = (forceLight = false) => {
    if (!isOut || message.kind === 'revoked') return null;
    const neutral = forceLight
      ? 'text-white/80'
      : 'text-[var(--wa-out-fg-light)]/55 dark:text-[var(--wa-out-fg-dark)]/70';
    switch (message.ack) {
      case 'pending':
        return (
          <span key="pending" className="animate-ack-pending" title="Sending">
            <Clock size={12} className={neutral} />
          </span>
        );
      case 'sent':
        return (
          <span key="sent" className="animate-ack-pop" title="Sent">
            <Check size={14} strokeWidth={2.2} className={neutral} />
          </span>
        );
      case 'delivered':
        return (
          <span key="delivered" className="animate-ack-pop" title="Delivered">
            <CheckCheck size={14} strokeWidth={2.2} className={neutral} />
          </span>
        );
      case 'read':
      case 'played':
        return (
          <span
            key={message.ack}
            className="animate-ack-read"
            title={message.ack === 'played' ? 'Played' : 'Read'}
          >
            <CheckCheck size={14} strokeWidth={2.2} className="text-[#53bdeb]" />
          </span>
        );
      default:
        return null;
    }
  };

  const groupedReactions = message.reactions.reduce<
    Array<{ emoji: string; count: number; mine: boolean }>
  >((acc, r) => {
    const existing = acc.find((item) => item.emoji === r.emoji);
    if (existing) {
      existing.count += 1;
      if (r.fromMe) existing.mine = true;
    } else {
      acc.push({ emoji: r.emoji, count: 1, mine: r.fromMe });
    }
    return acc;
  }, []);

  const totalPollVotes = message.poll
    ? message.poll.options.reduce((sum, opt) => sum + opt.votes.length, 0)
    : 0;

  const isPureText = message.kind === 'text' && !message.forwarded && !message.isViewOnce;
  const isSticker = message.kind === 'sticker';
  const isMediaFullBleed =
    (message.kind === 'image' || message.kind === 'video') && Boolean(mediaSrc) && !mediaFailed;
  const showQuickForward =
    !selectMode &&
    message.kind !== 'revoked' &&
    Boolean(mediaSrc) &&
    !mediaFailed &&
    (isSticker || message.kind === 'image' || message.kind === 'video');
  const canDownloadMedia =
    Boolean(baseMediaSrc) &&
    (message.kind === 'image' ||
      message.kind === 'video' ||
      message.kind === 'audio' ||
      message.kind === 'sticker' ||
      message.kind === 'document');

  const handleDownloadMedia = async () => {
    if (!baseMediaSrc || downloadingMedia) return;
    setDownloadingMedia(true);
    try {
      const ext =
        message.kind === 'sticker'
          ? 'webp'
          : message.kind === 'video'
            ? 'mp4'
            : message.kind === 'audio'
              ? 'ogg'
              : message.kind === 'image'
                ? 'jpg'
                : 'bin';
      const name =
        message.media?.fileName || `${message.kind}_${message.id.slice(0, 8)}.${ext}`;
      const ok = await downloadMediaUrl(baseMediaSrc, name, message.media?.mimetype);
      if (ok) {
        setDownloadedMedia(true);
        window.setTimeout(() => setDownloadedMedia(false), 1800);
      }
    } finally {
      setDownloadingMedia(false);
    }
  };
  const timeString = formatTime(message.timestamp);

  const metaColorClass = isOut
    ? 'text-[var(--wa-out-fg-light)]/60 dark:text-[var(--wa-out-fg-dark)]/75'
    : 'text-[#667781] dark:text-[#aebac1]';

  const bubbleRadiusClass = isOut
    ? isFirstInGroup
      ? 'rounded-[var(--wa-bubble-radius)] rounded-tr-[4px]'
      : 'rounded-[var(--wa-bubble-radius)]'
    : isFirstInGroup
      ? 'rounded-[var(--wa-bubble-radius)] rounded-tl-[4px]'
      : 'rounded-[var(--wa-bubble-radius)]';

  return (
    <div
      id={`msg-${message.id}`}
      onClick={() => {
        if (selectMode && onToggleSelect && message.kind !== 'revoked') {
          onToggleSelect(message.id);
        }
      }}
      className={`group relative flex w-full items-start gap-2 px-2.5 sm:px-[4%] lg:px-[7%] ${
        selectMode ? 'cursor-pointer py-0.5 hover:bg-[var(--wa-accent)]/5' : ''
      } ${selected ? 'bg-[var(--wa-accent)]/12' : ''} ${
        isOut ? 'justify-end' : 'justify-start'
      } ${groupedReactions.length > 0 ? 'mb-[16px]' : isLastInGroup ? 'mb-[10px]' : 'mb-[3px]'} ${
        isFirstInGroup ? 'mt-0.5' : ''
      } ${isFresh ? (isOut ? 'animate-msg-in-out' : 'animate-msg-in-in') : ''}`}
    >
      {selectMode && (
        <button
          type="button"
          className="mt-1.5 mr-1 shrink-0 text-[var(--wa-accent)] order-first"
          aria-label={selected ? 'Deselect message' : 'Select message'}
        >
          {selected ? <CheckSquare size={18} /> : <Square size={18} className="text-[#8696a0]" />}
        </button>
      )}

      {/* Compact avatar for first incoming message in a group run */}
      {isGroup && !isOut && !selectMode && (
        <div className="w-7 shrink-0 mt-0.5">
          {isFirstInGroup ? (
            <Avatar jid={message.senderJid} name={message.senderName} size="xs" lazyFetch />
          ) : null}
        </div>
      )}

      <div className="relative flex max-w-[85%] sm:max-w-[70%] lg:max-w-[60%] items-center gap-2">
        {/* Floating action buttons on left of outgoing bubbles (quick-forward for media/stickers + hover react) */}
        {!selectMode && message.kind !== 'revoked' && isOut && (
          <div className="flex shrink-0 items-center gap-1.5">
            {!showQuickForward && (
              <>
                {message.kind === 'text' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      setReactOpen(false);
                      onEdit(message);
                    }}
                    className="hidden sm:flex h-7 w-7 items-center justify-center rounded-full bg-black/50 dark:bg-[#1f2c33]/95 text-white shadow-sm opacity-0 group-hover:opacity-100 transition-all duration-150 hover:bg-black/70 hover:scale-105 active:scale-95"
                    title="Edit message"
                    aria-label="Edit message"
                  >
                    <Pencil size={13} />
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    setReactOpen((o) => !o);
                  }}
                  className={`hidden sm:flex h-7 w-7 items-center justify-center rounded-full bg-black/50 dark:bg-[#1f2c33]/95 text-white shadow-sm transition-all duration-150 hover:bg-black/70 hover:scale-105 active:scale-95 ${
                    reactOpen ? 'opacity-100 scale-105' : 'opacity-0 group-hover:opacity-100'
                  }`}
                  title="React"
                  aria-label="React"
                >
                  <Smile size={14} />
                </button>
              </>
            )}
            {showQuickForward && (
              <>
                <button
                  type="button"
                  disabled={downloadingMedia}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDownloadMedia();
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white shadow-sm transition-transform hover:scale-105 hover:bg-black/80 active:scale-95"
                  title={downloadedMedia ? 'Saved!' : 'Download'}
                  aria-label="Download media"
                >
                  {downloadingMedia ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : downloadedMedia ? (
                    <Check size={14} className="text-emerald-300" />
                  ) : (
                    <Download size={14} strokeWidth={2.2} />
                  )}
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onForward(message);
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white shadow-sm transition-transform hover:scale-105 hover:bg-black/80 active:scale-95"
                  title="Forward"
                  aria-label="Forward media"
                >
                  <Forward size={15} strokeWidth={2.2} />
                </button>
              </>
            )}
          </div>
        )}

        <div className="relative min-w-0">
          {/* Authentic curved WhatsApp SVG bubble tail on first message of a run */}
          {isFirstInGroup && !isSticker && (
            isOut ? (
              <svg
                viewBox="0 0 8 13"
                width="8"
                height="13"
                aria-hidden="true"
                className="pointer-events-none absolute -right-[6px] top-0 fill-[var(--wa-out-bg-light)] dark:fill-[var(--wa-out-bg-dark)]"
              >
                <path d="M5.188 1H0v11.193l6.467-8.625C7.526 2.156 6.958 1 5.188 1z" />
              </svg>
            ) : (
              <svg
                viewBox="0 0 8 13"
                width="8"
                height="13"
                aria-hidden="true"
                className="pointer-events-none absolute -left-[6px] top-0 fill-white dark:fill-[#1f2c34]"
              >
                <path d="M1.533 3.568L8 12.193V1H2.812C1.042 1 .474 2.156 1.533 3.568z" />
              </svg>
            )
          )}

          {/* Quick reaction emoji picker */}
          {reactOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setReactOpen(false)} />
              <div
                className={`wa-menu-shadow animate-picker-pop absolute -top-12 z-30 flex items-center gap-0.5 rounded-full bg-white dark:bg-[#233138] px-2 py-1 ${
                  isOut ? 'right-0 origin-bottom-right' : 'left-0 origin-bottom-left'
                }`}
              >
                {QUICK_REACTIONS.map((emoji, idx) => (
                  <button
                    key={emoji}
                    type="button"
                    style={{ animationDelay: `${idx * 24}ms` }}
                    onClick={(e) => {
                      e.stopPropagation();
                      triggerReaction(emoji);
                      setReactOpen(false);
                    }}
                    className="animate-reaction-in flex h-8 w-8 items-center justify-center rounded-full text-lg hover:bg-[#f0f2f5] dark:hover:bg-[#182229] transition-transform duration-150 hover:scale-125 active:scale-90"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </>
          )}

          {/* One-shot floating reaction burst */}
          {burstEmoji && (
            <span
              key={burstEmoji.nonce}
              aria-hidden="true"
              className={`animate-reaction-burst pointer-events-none absolute -top-1 z-30 text-2xl select-none ${
                isOut ? 'right-4' : 'left-4'
              }`}
            >
              {burstEmoji.emoji}
            </span>
          )}

          {/* Context dropdown menu */}
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-20" onClick={() => setMenuOpen(false)} />
              <div
                className={`wa-menu-shadow animate-menu-pop absolute top-7 z-30 w-44 rounded-xl bg-white dark:bg-[#233138] py-1.5 ${
                  isOut ? 'right-1 origin-top-right' : 'left-1 origin-top-left'
                }`}
              >
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onReply(message);
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                >
                  <Reply size={14} />
                  <span>Reply</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    setReactOpen(true);
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                >
                  <Smile size={14} />
                  <span>React</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onForward(message);
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                >
                  <Forward size={14} />
                  <span>Forward</span>
                </button>
                {canDownloadMedia && (
                  <button
                    type="button"
                    disabled={downloadingMedia}
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      void handleDownloadMedia();
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Download size={14} />
                    <span>{downloadedMedia ? 'Saved' : 'Download'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onInfo(message);
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                >
                  <Info size={14} />
                  <span>Message info</span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onStar(message);
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                >
                  <Star size={14} fill={message.starred ? 'currentColor' : 'none'} />
                  <span>{message.starred ? 'Unstar' : 'Star'}</span>
                </button>
                {onPin && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      onPin(message, isPinned);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Pin size={14} />
                    <span>{isPinned ? 'Unpin' : 'Pin'}</span>
                  </button>
                )}
                {onRemind && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      onRemind(message);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Bell size={14} />
                    <span>Remind me</span>
                  </button>
                )}
                {onTranslate && message.kind === 'text' && message.text && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      setTranslateOpen(true);
                      if (!translatedText) void handleRunTranslate(translateLang);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Languages size={14} />
                    <span>Translate</span>
                  </button>
                )}
                {isOut && message.kind === 'text' && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      onEdit(message);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Pencil size={14} />
                    <span>Edit</span>
                  </button>
                )}
                {onEnterSelect && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      onEnterSelect(message.id);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <CheckSquare size={14} />
                    <span>Select</span>
                  </button>
                )}
                <div className="my-1 border-t border-[#e9edef] dark:border-[#2a3942]" />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMenuOpen(false);
                    onDelete(message, false);
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                >
                  <Trash2 size={14} />
                  <span>Delete for me</span>
                </button>
                {isOut && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMenuOpen(false);
                      onDelete(message, true);
                    }}
                    className="flex w-full items-center gap-2.5 px-4 py-2 text-left text-[13px] font-medium text-red-600 dark:text-red-400 hover:bg-[#f5f6f6] dark:hover:bg-[#182229]"
                  >
                    <Trash2 size={14} />
                    <span>Delete for everyone</span>
                  </button>
                )}
              </div>
            </>
          )}

          {/* Bubble body */}
          <div
            onDoubleClick={(e) => {
              if (selectMode || message.kind === 'revoked') return;
              e.stopPropagation();
              onReply(message);
            }}
            className={`relative transition-[box-shadow,background-color] duration-200 ${
              editedFlash ? 'animate-edited-flash' : ''
            } ${
              isSticker
                ? 'bg-transparent p-0'
                : isMediaFullBleed
                  ? `wa-bubble-shadow overflow-hidden p-[4px] ${bubbleRadiusClass} ${
                      isOut
                        ? 'bg-[var(--wa-out-bg-light)] dark:bg-[var(--wa-out-bg-dark)] text-[var(--wa-out-fg-light)] dark:text-[var(--wa-out-fg-dark)]'
                        : 'bg-white dark:bg-[#1f2c34] text-[#111b21] dark:text-[#e9edef]'
                    }`
                  : `wa-bubble-shadow px-[11px] pt-[7px] pb-[8px] ${bubbleRadiusClass} ${
                      isOut
                        ? 'bg-[var(--wa-out-bg-light)] dark:bg-[var(--wa-out-bg-dark)] text-[var(--wa-out-fg-light)] dark:text-[var(--wa-out-fg-dark)]'
                        : 'bg-white dark:bg-[#1f2c34] text-[#111b21] dark:text-[#e9edef]'
                    }`
            }`}
          >
            {/* Hover menu chevron */}
            {!selectMode && message.kind !== 'revoked' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setReactOpen(false);
                  setMenuOpen((o) => !o);
                }}
                aria-label="Message options"
                className={`absolute right-1.5 top-1.5 z-10 flex h-5 w-6 items-center justify-center rounded-full transition-opacity ${
                  isMediaFullBleed || isSticker
                    ? 'bg-black/45 text-white'
                    : isOut
                      ? 'bg-black/10 dark:bg-white/15 text-[var(--wa-out-fg-light)] dark:text-[var(--wa-out-fg-dark)]'
                      : 'bg-black/5 dark:bg-white/10 text-[#667781] dark:text-[#aebac1]'
                } ${menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
              >
                <ChevronDown size={15} />
              </button>
            )}

            {/* Forwarded label */}
            {message.forwarded && message.kind !== 'revoked' && (
              <div
                className={`mb-0.5 flex items-center gap-1 text-[11px] italic ${metaColorClass} ${
                  isMediaFullBleed ? 'px-1.5 pt-1' : ''
                }`}
              >
                <Forward size={11} />
                <span>Forwarded</span>
              </div>
            )}

            {/* Sender name in groups */}
            {isGroup && !isOut && showSenderName && !isSticker && (
              <div
                className={`mb-0.5 text-[12.5px] font-semibold leading-tight truncate ${
                  isMediaFullBleed ? 'px-1.5 pt-1' : ''
                }`}
                style={{ color: avatarColorFor(message.senderJid) }}
              >
                {message.senderName}
              </div>
            )}

            {/* Quoted message reply card (with sticker/photo thumbnail like latest WhatsApp!) */}
            {message.quoted && message.kind !== 'revoked' && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onJumpToMessage?.(message.quoted!.id);
                }}
                className={`mb-1.5 flex w-full items-stretch overflow-hidden rounded-[10px] bg-black/[0.08] dark:bg-black/25 text-left hover:bg-black/[0.12] dark:hover:bg-black/35 transition-colors ${
                  isMediaFullBleed ? 'mx-0.5 w-[calc(100%-4px)]' : ''
                }`}
              >
                <span
                  className="w-[4px] shrink-0"
                  style={{
                    backgroundColor: isOut
                      ? '#7cc0ff'
                      : avatarColorFor(message.quoted.senderJid),
                  }}
                />
                <div className="min-w-0 flex-1 px-2.5 py-1.5 flex flex-col justify-center">
                  <p
                    className="text-[12px] font-semibold truncate"
                    style={{
                      color: isOut ? '#9ad0ff' : avatarColorFor(message.quoted.senderJid),
                    }}
                  >
                    {message.quoted.senderName}
                  </p>
                  {quotedMediaSrc && !quotedThumbFailed && quotedMessage?.kind === 'sticker' ? (
                    <img
                      src={quotedMediaSrc}
                      alt="Quoted sticker"
                      onError={() => setQuotedThumbFailed(true)}
                      className="mt-1 h-12 w-12 rounded-md object-contain"
                    />
                  ) : (
                    <p
                      className={`line-clamp-2 text-[12.5px] ${
                        isOut
                          ? 'text-[var(--wa-out-fg-light)]/75 dark:text-white/80'
                          : 'text-[#54656f] dark:text-[#aebac1]'
                      }`}
                    >
                      {message.quoted.text}
                    </p>
                  )}
                </div>
                {quotedMediaSrc && !quotedThumbFailed && quotedMessage?.kind !== 'sticker' && (
                  <img
                    src={quotedMediaSrc}
                    alt="Quoted media"
                    onError={() => setQuotedThumbFailed(true)}
                    className="h-14 w-14 shrink-0 object-cover"
                  />
                )}
              </button>
            )}

            {/* View once indicator */}
            {message.isViewOnce && message.kind !== 'revoked' && (
              <div
                className={`mb-1 flex items-center gap-1 text-[11px] font-medium ${
                  isOut
                    ? 'text-[var(--wa-out-fg-light)]/80 dark:text-[#9ad0ff]'
                    : 'text-[var(--wa-accent)]'
                } ${isMediaFullBleed ? 'px-1.5 pt-1' : ''}`}
              >
                <Eye size={12} />
                <span>View once</span>
              </div>
            )}

            {/* Message content */}
            {message.kind === 'revoked' ? (
              <div className={`flex items-center gap-1.5 pr-12 text-[13.5px] italic ${metaColorClass}`}>
                <Ban size={13} />
                <span>This message was deleted</span>
              </div>
            ) : isSticker ? (
              <div className="relative inline-flex flex-col items-end">
                {mediaSrc && !mediaFailed ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      if (selectMode) return;
                      e.stopPropagation();
                      onOpenMedia(message);
                    }}
                    className="relative block h-36 w-36 sm:h-40 sm:w-40 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--wa-accent)] transition-transform hover:scale-[1.04] active:scale-[0.98]"
                    title="View sticker"
                    aria-label="View sticker"
                  >
                    {!mediaLoaded && (
                      safeThumbSrc ? (
                        <img
                          src={safeThumbSrc}
                          alt=""
                          aria-hidden="true"
                          onError={() => setThumbFailed(true)}
                          className="absolute inset-0 h-full w-full object-contain opacity-80 blur-[1px]"
                        />
                      ) : (
                        <div className="absolute inset-3 rounded-2xl bg-black/15 dark:bg-white/10 animate-pulse" />
                      )
                    )}
                    <img
                      key={mediaSrc}
                      src={mediaSrc}
                      alt="Sticker"
                      onLoad={() => setMediaLoaded(true)}
                      onError={handleMediaError}
                      className={`h-full w-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.28)] transition-opacity duration-200 ${
                        mediaLoaded ? 'opacity-100' : 'opacity-0'
                      }`}
                      loading="lazy"
                      decoding="async"
                    />
                  </button>
                ) : safeThumbSrc ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setMediaFailed(false);
                      setMediaLoaded(false);
                      setAutoRetryDone(0);
                      setRetryCount((n) => n + 1);
                    }}
                    className="relative flex h-36 w-36 sm:h-40 sm:w-40 items-center justify-center rounded-2xl focus:outline-none"
                    title="Tap to reload full sticker"
                  >
                    <img
                      src={safeThumbSrc}
                      alt="Sticker preview"
                      onError={() => setThumbFailed(true)}
                      className="h-full w-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.28)]"
                    />
                    <span className="absolute bottom-1 right-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/65 text-white shadow">
                      <RotateCcw size={11} />
                    </span>
                  </button>
                ) : (
                  <div className="flex h-32 w-32 flex-col items-center justify-center rounded-2xl bg-black/45 text-white/85 text-xs gap-2 p-2 text-center">
                    <ImageOff size={20} />
                    <span>Sticker preview unavailable</span>
                    {baseMediaSrc && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMediaFailed(false);
                          setMediaLoaded(false);
                          setAutoRetryDone(0);
                          setRetryCount((n) => n + 1);
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-white/15 hover:bg-white/25 px-2.5 py-0.5 text-[10.5px] font-medium text-white"
                      >
                        <RotateCcw size={10} />
                        <span>Retry</span>
                      </button>
                    )}
                  </div>
                )}
                <div className="mt-1 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-0.5 text-[10.5px] leading-none tabular-nums text-white">
                  {message.starred && <Star size={9} fill="currentColor" className="text-amber-300" />}
                  <span>{timeString}</span>
                  {renderTicks(true)}
                </div>
              </div>
            ) : message.kind === 'image' && mediaSrc && !mediaFailed ? (
              <div className="relative">
                <button
                  type="button"
                  onClick={(e) => {
                    if (selectMode) return;
                    e.stopPropagation();
                    onOpenMedia(message);
                  }}
                  className="relative block w-full overflow-hidden rounded-[12px] bg-black/10 dark:bg-white/5"
                >
                  {!mediaLoaded && (
                    safeThumbSrc ? (
                      <img
                        src={safeThumbSrc}
                        alt=""
                        aria-hidden="true"
                        onError={() => setThumbFailed(true)}
                        className="absolute inset-0 h-full w-full object-cover blur-sm scale-105"
                      />
                    ) : (
                      <div className="absolute inset-0 animate-pulse bg-black/10 dark:bg-white/10" />
                    )
                  )}
                  <img
                    key={mediaSrc}
                    src={mediaSrc}
                    alt={message.text || 'Shared photo'}
                    onLoad={() => setMediaLoaded(true)}
                    onError={handleMediaError}
                    className={`max-h-80 w-full min-w-[205px] max-w-[330px] object-cover transition-opacity duration-200 ${
                      mediaLoaded ? 'opacity-100' : 'opacity-0'
                    }`}
                    loading="lazy"
                    decoding="async"
                  />
                </button>
                {message.text ? (
                  <p className="px-2 pt-1.5 pb-0.5 whitespace-pre-wrap break-words text-[14.5px] leading-[20px]">
                    {message.text}
                    <span className="inline-block w-16" aria-hidden="true" />
                  </p>
                ) : (
                  <div className="pointer-events-none absolute bottom-2 right-2 flex items-center gap-1 rounded-full bg-black/60 px-2 py-0.5 text-[10.5px] tabular-nums text-white">
                    {message.starred && <Star size={9} fill="currentColor" className="text-amber-300" />}
                    <span>{timeString}</span>
                    {renderTicks(true)}
                  </div>
                )}
              </div>
            ) : message.kind === 'video' && mediaSrc && !mediaFailed ? (
              <div className="relative">
                <video
                  key={mediaSrc}
                  src={mediaSrc}
                  poster={safeThumbSrc ?? undefined}
                  controls
                  playsInline
                  preload="metadata"
                  onError={handleMediaError}
                  className="max-h-80 w-full min-w-[225px] max-w-[340px] rounded-[12px] bg-black"
                />
                {!selectMode && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenMedia(message);
                    }}
                    className="absolute left-2 top-2 inline-flex h-8 w-8 items-center justify-center rounded-full bg-black/55 text-white hover:bg-black/75 transition-colors"
                    title="Open video fullscreen"
                    aria-label="Open video fullscreen"
                  >
                    <Maximize2 size={14} />
                  </button>
                )}
                {message.text && (
                  <p className="px-2 pt-1.5 pb-0.5 whitespace-pre-wrap break-words text-[14.5px] leading-[20px]">
                    {message.text}
                    <span className="inline-block w-16" aria-hidden="true" />
                  </p>
                )}
              </div>
            ) : (message.kind === 'image' || message.kind === 'video') && (mediaFailed || !mediaSrc) ? (
              safeThumbSrc ? (
                <div className="relative overflow-hidden rounded-[12px] min-w-[215px] max-w-[330px]">
                  <img
                    src={safeThumbSrc}
                    alt={message.text || (message.kind === 'video' ? 'Video preview' : 'Photo preview')}
                    onError={() => setThumbFailed(true)}
                    className="max-h-72 w-full object-cover blur-[2px] brightness-75"
                  />
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/25 p-3 text-white">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setMediaFailed(false);
                        setMediaLoaded(false);
                        setAutoRetryDone(0);
                        setRetryCount((n) => n + 1);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-full bg-black/65 hover:bg-black/80 px-3.5 py-1.5 text-xs font-semibold shadow"
                    >
                      <RotateCcw size={12} />
                      <span>Tap to load {message.kind === 'video' ? 'video' : 'photo'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex min-w-[225px] items-center justify-between gap-3 rounded-xl bg-black/10 dark:bg-white/10 px-3 py-2.5 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <ImageOff size={17} className="shrink-0 opacity-75" />
                    <span className="truncate">
                      {message.kind === 'video' ? 'Video unavailable' : 'Photo unavailable'}
                    </span>
                  </div>
                  {baseMediaSrc && (
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setMediaFailed(false);
                          setMediaLoaded(false);
                          setAutoRetryDone(0);
                          setRetryCount((n) => n + 1);
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-black/15 dark:bg-white/15 hover:bg-black/25 dark:hover:bg-white/25 px-2.5 py-1 text-[11px] font-medium"
                      >
                        <RotateCcw size={11} />
                        <span>Retry</span>
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpenMedia(message);
                        }}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-black/10 dark:bg-white/10 hover:bg-black/20"
                        title="Open in viewer"
                        aria-label="Open in viewer"
                      >
                        <Maximize2 size={11} />
                      </button>
                    </div>
                  )}
                </div>
              )
            ) : message.kind === 'audio' && mediaSrc ? (
              <div>
                {audioFailed ? (
                  <div className="flex min-w-[220px] items-center justify-between gap-2 rounded-xl bg-black/10 dark:bg-white/10 px-3 py-2 text-xs">
                    <span className="truncate">Audio unavailable</span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setAudioFailed(false);
                        setRetryCount((n) => n + 1);
                      }}
                      className="inline-flex items-center gap-1 rounded-full bg-black/15 dark:bg-white/15 px-2.5 py-1 text-[11px] font-medium"
                    >
                      <RotateCcw size={11} />
                      <span>Retry</span>
                    </button>
                  </div>
                ) : isVoiceNote ? (
                  <VoiceNotePlayer
                    src={mediaSrc}
                    seed={message.senderJid || message.id}
                    isOut={isOut}
                    senderName={message.senderName}
                  />
                ) : (
                  <div className="flex min-w-[240px] flex-col gap-1 py-1 pr-1">
                    <audio
                      src={mediaSrc}
                      controls
                      preload="metadata"
                      onError={() => setAudioFailed(true)}
                      className="h-9 w-full max-w-[270px]"
                    />
                  </div>
                )}
                {onTranscribe && (
                  <div className="mt-1">
                    {transcript ? (
                      <div className="rounded-lg bg-black/[0.06] dark:bg-black/25 px-2.5 py-1.5 text-xs leading-relaxed">
                        {transcript}
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={transcribing}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleRunTranscribe();
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-black/[0.06] dark:bg-white/10 px-2.5 py-1 text-[11px] font-medium hover:bg-black/10 dark:hover:bg-white/20 disabled:opacity-50"
                      >
                        {transcribing ? (
                          <Loader2 size={11} className="animate-spin" />
                        ) : (
                          <Languages size={11} />
                        )}
                        <span>{transcribing ? 'Transcribing…' : 'Transcribe'}</span>
                      </button>
                    )}
                    {aiError && <p className="mt-1 text-[11px] text-red-500">{aiError}</p>}
                  </div>
                )}
              </div>
            ) : message.kind === 'document' ? (
              <a
                href={mediaSrc || '#'}
                download={message.media?.fileName || 'document'}
                className="flex min-w-[230px] items-center gap-3 rounded-xl bg-black/[0.06] dark:bg-black/25 p-2.5 hover:bg-black/[0.1] dark:hover:bg-black/35 transition-colors"
              >
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[var(--wa-accent)]/20 text-[var(--wa-accent)]">
                  <FileText size={20} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-medium">
                    {message.media?.fileName || 'Document'}
                  </p>
                  <p className={`text-[11px] tabular-nums ${metaColorClass}`}>
                    {formatFileSize(message.media?.fileSize) || message.media?.mimetype || 'File'}
                  </p>
                </div>
                <Download size={16} className="shrink-0 opacity-75" />
              </a>
            ) : message.kind === 'poll' && message.poll ? (
              <div className="min-w-[240px] sm:min-w-[280px] py-1 pr-1">
                <p className="text-[14.5px] font-semibold leading-snug">{message.poll.name}</p>
                <p className={`mt-0.5 text-[11px] ${metaColorClass}`}>
                  {message.poll.selectableCount > 1 ? 'Select one or more' : 'Select one'}
                </p>
                <div className="mt-2.5 space-y-2.5">
                  {message.poll.options.map((opt) => {
                    const voted = opt.votes.includes(meJid) || opt.votes.includes('me');
                    const pct =
                      totalPollVotes > 0 ? Math.round((opt.votes.length / totalPollVotes) * 100) : 0;
                    return (
                      <button
                        key={opt.name}
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onVotePoll(message, opt.name);
                        }}
                        className="block w-full text-left"
                      >
                        <div className="flex items-center justify-between gap-2 text-[13px]">
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border-2 ${
                                voted
                                  ? 'border-[var(--wa-accent)] bg-[var(--wa-accent)] text-white'
                                  : 'border-current opacity-50'
                              }`}
                            >
                              {voted && <Check size={9} strokeWidth={3.5} />}
                            </span>
                            <span className="truncate">{opt.name}</span>
                          </span>
                          <span className={`shrink-0 text-xs tabular-nums ${metaColorClass}`}>
                            {opt.votes.length}
                          </span>
                        </div>
                        <div className="mt-1 ml-6 h-1.5 w-[calc(100%-1.5rem)] overflow-hidden rounded-full bg-black/15 dark:bg-white/15">
                          <div
                            className="h-full rounded-full bg-[var(--wa-accent)] transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : message.kind === 'location' && message.location ? (
              <a
                href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(
                  message.location.latitude
                )}&mlon=${encodeURIComponent(message.location.longitude)}#map=15/${encodeURIComponent(
                  message.location.latitude
                )}/${encodeURIComponent(message.location.longitude)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-w-[225px] items-start gap-2.5 rounded-xl bg-black/[0.06] dark:bg-black/25 p-2.5 hover:bg-black/[0.1] dark:hover:bg-black/35 transition-colors"
              >
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--wa-accent)]/20 text-[var(--wa-accent)]">
                  <MapPin size={18} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[13.5px] font-medium truncate">
                    {message.location.name || 'Shared location'}
                  </p>
                  <p className={`text-[11px] font-mono tabular-nums ${metaColorClass}`}>
                    {message.location.latitude.toFixed(5)}, {message.location.longitude.toFixed(5)}
                  </p>
                </div>
                <ExternalLink size={13} className="shrink-0 mt-0.5 opacity-70" />
              </a>
            ) : message.kind === 'contact' && message.contact ? (
              <div className="flex min-w-[215px] items-center gap-3 py-1 pr-2">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)]/20 text-[var(--wa-accent)]">
                  <UserRound size={19} />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-[14px] font-semibold">{message.contact.displayName}</p>
                  {message.contact.phone && (
                    <p className={`truncate text-xs font-mono tabular-nums ${metaColorClass}`}>
                      {message.contact.phone}
                    </p>
                  )}
                </div>
              </div>
            ) : (
              <div>
                {linkPreview && isSafeUrl(linkPreview.url) && (
                  <a
                    href={linkPreview.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="mb-1.5 block overflow-hidden rounded-xl border border-black/10 bg-black/[0.05] dark:border-white/10 dark:bg-black/25 hover:opacity-95 transition-opacity max-w-[320px]"
                  >
                    {linkPreview.image && isSafeUrl(linkPreview.image) && (
                      <img
                        src={linkPreview.image}
                        alt={linkPreview.title}
                        className="h-32 w-full object-cover"
                        loading="lazy"
                      />
                    )}
                    <div className="px-2.5 py-2">
                      <p className="text-[10.5px] font-medium uppercase tracking-wide opacity-65">
                        {linkPreview.siteName || linkPreview.domain}
                      </p>
                      <p className="mt-0.5 line-clamp-2 text-[13px] font-semibold leading-snug">
                        {linkPreview.title}
                      </p>
                      {linkPreview.description && (
                        <p className="mt-0.5 line-clamp-2 text-[11.5px] opacity-75">
                          {linkPreview.description}
                        </p>
                      )}
                    </div>
                  </a>
                )}
                <p className="whitespace-pre-wrap break-words text-[14.5px] leading-[20px]">
                  {message.text}
                  <span
                    className={`inline-block align-bottom ${
                      isOut
                        ? message.edited
                          ? 'w-[88px]'
                          : 'w-[68px]'
                        : message.edited
                          ? 'w-[72px]'
                          : 'w-[52px]'
                    }`}
                    aria-hidden="true"
                  />
                </p>
                {translateOpen && (
                  <div
                    onClick={(e) => e.stopPropagation()}
                    className="mt-2 rounded-lg border border-black/10 bg-black/[0.04] p-2 text-xs dark:border-white/10 dark:bg-black/25"
                  >
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <select
                        value={translateLang}
                        onChange={(e) => void handleRunTranslate(e.target.value)}
                        className="rounded bg-transparent text-[11px] font-semibold outline-none"
                      >
                        {TRANSLATE_LANGS.map((lang) => (
                          <option key={lang} value={lang} className="text-black">
                            {lang}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => setTranslateOpen(false)}
                        className="text-[10.5px] opacity-65 hover:opacity-100"
                      >
                        Hide
                      </button>
                    </div>
                    {translating ? (
                      <span className="inline-flex items-center gap-1 opacity-70">
                        <Loader2 size={11} className="animate-spin" /> Translating…
                      </span>
                    ) : aiError ? (
                      <p className="text-red-500">{aiError}</p>
                    ) : (
                      <p className="whitespace-pre-wrap leading-relaxed">{translatedText}</p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Inline corner timestamp & ticks (stickers & captionless images have their own pill) */}
            {!isSticker && !(message.kind === 'image' && mediaSrc && !mediaFailed && !message.text) && (
              <div
                className={`flex items-center justify-end gap-[3px] text-[11px] leading-none tabular-nums ${metaColorClass} ${
                  isPureText || (isMediaFullBleed && message.text) || message.kind === 'revoked'
                    ? 'absolute bottom-[6px] right-[10px]'
                    : 'mt-1'
                }`}
              >
                {message.starred && <Star size={10} fill="currentColor" className="text-amber-400" />}
                {message.edited && (
                  <span
                    key={message.editedAt ?? 1}
                    className="animate-edited-badge-in mr-0.5 text-[10.5px]"
                  >
                    edited
                  </span>
                )}
                <span>{timeString}</span>
                {renderTicks()}
              </div>
            )}
          </div>

          {/* Reaction pills tucked tightly under bubble */}
          {groupedReactions.length > 0 && (
            <div
              className={`absolute -bottom-3 z-10 flex items-center gap-0.5 ${
                isOut ? 'right-2' : 'left-2'
              }`}
            >
              {groupedReactions.map((r) => (
                <button
                  key={`${r.emoji}-${r.count}-${r.mine ? 1 : 0}`}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    triggerReaction(r.mine ? '' : r.emoji);
                  }}
                  className={`animate-reaction-pop inline-flex items-center gap-0.5 rounded-full border px-1.5 py-[1px] text-[12px] shadow-xs transition-[transform,colors] duration-150 hover:scale-110 active:scale-90 ${
                    r.mine
                      ? 'border-[var(--wa-accent)]/40 bg-[var(--wa-soft-bg-light)] dark:bg-[var(--wa-soft-bg-dark)] text-[#111b21] dark:text-white'
                      : 'border-black/5 dark:border-[#2a3942] bg-white dark:bg-[#233138] text-[#111b21] dark:text-[#e9edef]'
                  }`}
                >
                  <span>{r.emoji}</span>
                  {r.count > 1 && <span className="text-[10.5px] tabular-nums">{r.count}</span>}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Floating action buttons on right of incoming bubbles (quick-forward for stickers/media + hover react) */}
        {!selectMode && message.kind !== 'revoked' && !isOut && (
          <div className="flex shrink-0 items-center gap-1.5">
            {showQuickForward && (
              <>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onForward(message);
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white shadow-sm transition-transform hover:scale-105 hover:bg-black/80 active:scale-95"
                  title="Forward"
                  aria-label="Forward media"
                >
                  <Forward size={15} strokeWidth={2.2} />
                </button>
                <button
                  type="button"
                  disabled={downloadingMedia}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDownloadMedia();
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white shadow-sm transition-transform hover:scale-105 hover:bg-black/80 active:scale-95"
                  title={downloadedMedia ? 'Saved!' : 'Download'}
                  aria-label="Download media"
                >
                  {downloadingMedia ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : downloadedMedia ? (
                    <Check size={14} className="text-emerald-300" />
                  ) : (
                    <Download size={14} strokeWidth={2.2} />
                  )}
                </button>
              </>
            )}
            {!showQuickForward && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuOpen(false);
                  setReactOpen((o) => !o);
                }}
                className={`hidden sm:flex h-7 w-7 items-center justify-center rounded-full bg-black/50 dark:bg-[#1f2c33]/95 text-white shadow-sm transition-all duration-150 hover:bg-black/70 hover:scale-105 active:scale-95 ${
                  reactOpen ? 'opacity-100 scale-105' : 'opacity-0 group-hover:opacity-100'
                }`}
                title="React"
                aria-label="React"
              >
                <Smile size={14} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
});
