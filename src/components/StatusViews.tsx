import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Disc3,
  Download,
  FolderOpen,
  Heart,
  Image as ImageIcon,
  ImageOff,
  Loader2,
  Mic,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Type,
  Upload,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { StatusItem } from '../../shared/types.ts';
import {
  downloadMediaUrl,
  formatChatListTime,
  formatDuration,
  formatTime,
  isSafeUrl,
} from '../lib/format.ts';
import { Avatar } from './Avatar.tsx';
import { CameraCaptureModal } from './CameraCaptureModal.tsx';

export type StatusCreatorTab = 'text' | 'media' | 'voice' | 'music';
export type MusicStickerStyle = 'pill' | 'vinyl' | 'cassette' | 'card';

export interface PostStatusPayload {
  kind: 'text' | 'image' | 'video' | 'audio';
  text: string;
  backgroundColor?: string;
  font?: number;
  mediaBase64?: string;
  mimetype?: string;
  audioBase64?: string;
  audioMimetype?: string;
  isVoiceNote?: boolean;
  musicTitle?: string;
  musicArtist?: string;
  musicStyle?: MusicStickerStyle;
}

const MAX_MEDIA_BYTES = 20 * 1024 * 1024;
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;
const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '🙏', '👏', '🔥'];

export const STATUS_BACKGROUNDS: Array<{ id: string; hex: string; gradient: string; label: string }> = [
  { id: 'emerald', hex: '#008069', gradient: 'linear-gradient(155deg, #00a884 0%, #005c4b 100%)', label: 'Emerald' },
  { id: 'ocean', hex: '#1d4ed8', gradient: 'linear-gradient(155deg, #2563eb 0%, #0f172a 100%)', label: 'Ocean' },
  { id: 'sunset', hex: '#c2410c', gradient: 'linear-gradient(155deg, #f97316 0%, #be123c 100%)', label: 'Sunset' },
  { id: 'berry', hex: '#7e22ce', gradient: 'linear-gradient(155deg, #a855f7 0%, #4c1d95 100%)', label: 'Violet' },
  { id: 'rose', hex: '#be185d', gradient: 'linear-gradient(155deg, #ec4899 0%, #831843 100%)', label: 'Rose' },
  { id: 'gold', hex: '#a16207', gradient: 'linear-gradient(155deg, #eab308 0%, #713f12 100%)', label: 'Amber' },
  { id: 'midnight', hex: '#0f172a', gradient: 'linear-gradient(155deg, #1e293b 0%, #020617 100%)', label: 'Night' },
  { id: 'teal', hex: '#0f766e', gradient: 'linear-gradient(155deg, #14b8a6 0%, #134e4a 100%)', label: 'Lagoon' },
];

export const STATUS_FONTS: Array<{ id: number; label: string; className: string }> = [
  { id: 0, label: 'Clean', className: 'font-sans font-semibold tracking-tight' },
  { id: 1, label: 'Bold', className: 'font-sans font-extrabold tracking-tight uppercase' },
  { id: 2, label: 'Serif', className: 'font-serif font-semibold' },
  { id: 3, label: 'Mono', className: 'font-mono font-medium' },
  { id: 4, label: 'Italic', className: 'font-serif italic font-medium' },
  { id: 5, label: 'Soft', className: 'font-sans font-medium tracking-wide' },
];

const MUSIC_STYLES: Array<{ id: MusicStickerStyle; label: string }> = [
  { id: 'pill', label: 'Pill' },
  { id: 'vinyl', label: 'Vinyl' },
  { id: 'cassette', label: 'Cassette' },
  { id: 'card', label: 'Lyrics Card' },
];

function getBgStyle(hex?: string): string {
  const match = STATUS_BACKGROUNDS.find((b) => b.hex.toLowerCase() === (hex ?? '').toLowerCase());
  return match ? match.gradient : hex || STATUS_BACKGROUNDS[0].gradient;
}

function getFontClass(fontIdx?: number): string {
  return STATUS_FONTS.find((f) => f.id === fontIdx)?.className ?? STATUS_FONTS[0].className;
}

function readFileAsBase64(file: File): Promise<{ base64: string; mimetype: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const comma = dataUrl.indexOf(',');
      if (comma < 0) {
        reject(new Error('Could not read file.'));
        return;
      }
      resolve({
        base64: dataUrl.slice(comma + 1),
        mimetype: file.type || 'application/octet-stream',
        dataUrl,
      });
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

function EqualizerBars({ playing, light = true }: { playing: boolean; light?: boolean }) {
  const barCls = light ? 'bg-white' : 'bg-[var(--wa-accent)]';
  return (
    <span className="inline-flex h-4 items-end gap-[2px]" aria-hidden="true">
      <span className={`w-[2.5px] rounded-full ${barCls} ${playing ? 'animate-eq-1' : 'h-1.5'}`} />
      <span className={`w-[2.5px] rounded-full ${barCls} ${playing ? 'animate-eq-2' : 'h-3'}`} />
      <span className={`w-[2.5px] rounded-full ${barCls} ${playing ? 'animate-eq-3' : 'h-2'}`} />
    </span>
  );
}

export function MusicSticker({
  title,
  artist,
  style = 'pill',
  playing = true,
  compact = false,
}: {
  title?: string;
  artist?: string;
  style?: MusicStickerStyle;
  playing?: boolean;
  compact?: boolean;
}) {
  const safeTitle = title?.trim() || 'Music track';
  const safeArtist = artist?.trim() || 'Original audio';

  if (style === 'vinyl') {
    return (
      <div
        className={`flex flex-col items-center gap-3 rounded-3xl bg-black/72 border border-white/15 text-white shadow-2xl ${
          compact ? 'px-4 py-3' : 'px-7 py-6'
        }`}
      >
        <div
          className={`relative flex items-center justify-center rounded-full bg-gradient-to-br from-zinc-900 via-zinc-800 to-black ring-4 ring-white/15 shadow-xl ${
            compact ? 'h-16 w-16' : 'h-32 w-32'
          } ${playing ? 'animate-vinyl-spin' : ''}`}
        >
          <div className="absolute inset-2 rounded-full border border-white/10" />
          <div className="absolute inset-4 rounded-full border border-white/10" />
          <div
            className={`flex items-center justify-center rounded-full bg-gradient-to-tr from-[var(--wa-accent)] to-emerald-300 text-zinc-950 ${
              compact ? 'h-7 w-7' : 'h-12 w-12'
            }`}
          >
            <Music2 size={compact ? 13 : 20} strokeWidth={2.5} />
          </div>
          <span className="absolute h-2 w-2 rounded-full bg-zinc-950" />
        </div>
        <div className="text-center max-w-[220px]">
          <p className={`truncate font-bold leading-tight ${compact ? 'text-xs' : 'text-base'}`}>
            {safeTitle}
          </p>
          <p className={`truncate text-white/75 ${compact ? 'text-[10px]' : 'text-xs mt-0.5'}`}>
            {safeArtist}
          </p>
        </div>
      </div>
    );
  }

  if (style === 'cassette') {
    return (
      <div
        className={`rounded-2xl bg-[#1a1d21]/92 border-2 border-white/25 text-white shadow-2xl ${
          compact ? 'w-[200px] p-2.5' : 'w-[270px] p-3.5'
        }`}
      >
        <div className="rounded-lg bg-[#fef3c7] px-3 py-1.5 text-zinc-900">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[9px] font-mono font-bold uppercase tracking-wider text-amber-800">
              SIDE A · 30S
            </span>
            <EqualizerBars playing={playing} light={false} />
          </div>
          <p className={`truncate font-bold leading-tight mt-0.5 ${compact ? 'text-xs' : 'text-sm'}`}>
            {safeTitle}
          </p>
          <p className="truncate text-[11px] text-zinc-600">{safeArtist}</p>
        </div>
        <div className="mt-2.5 flex items-center justify-center gap-6 rounded-md bg-black/70 py-2">
          <Disc3
            size={compact ? 20 : 26}
            className={`text-white/85 ${playing ? 'animate-vinyl-spin' : ''}`}
          />
          <div className="h-2.5 w-14 rounded-sm bg-zinc-800 border border-white/15" />
          <Disc3
            size={compact ? 20 : 26}
            className={`text-white/85 ${playing ? 'animate-vinyl-spin' : ''}`}
          />
        </div>
      </div>
    );
  }

  if (style === 'card') {
    return (
      <div
        className={`rounded-2xl bg-white/95 text-[#111b21] shadow-2xl border border-black/10 ${
          compact ? 'w-[210px] p-3' : 'w-[275px] p-4'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[var(--wa-accent)] to-emerald-700 text-white shadow">
            <Music2 size={20} />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-bold leading-tight">{safeTitle}</p>
            <p className="truncate text-xs text-[#54656f] mt-0.5">{safeArtist}</p>
          </div>
          <EqualizerBars playing={playing} light={false} />
        </div>
        <div className="mt-3 h-1 w-full overflow-hidden rounded-full bg-black/10">
          <div className={`h-full rounded-full bg-[var(--wa-accent)] ${playing ? 'w-3/5 animate-pulse' : 'w-2/5'}`} />
        </div>
      </div>
    );
  }

  return (
    <div className="inline-flex max-w-[90%] items-center gap-2.5 rounded-full bg-black/75 border border-white/20 px-3.5 py-2 text-white shadow-lg">
      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)] text-white">
        <Music2 size={14} />
      </div>
      <div className="min-w-0 flex-1 pr-1">
        <p className="truncate text-xs font-bold leading-tight">{safeTitle}</p>
        <p className="truncate text-[10.5px] text-white/75 leading-tight">{safeArtist}</p>
      </div>
      <EqualizerBars playing={playing} />
    </div>
  );
}

interface PostStatusModalProps {
  initialTab?: StatusCreatorTab;
  onClose: () => void;
  onSubmit: (payload: PostStatusPayload) => Promise<void>;
}

export function PostStatusModal({
  initialTab = 'text',
  onClose,
  onSubmit,
}: PostStatusModalProps) {
  const [tab, setTab] = useState<StatusCreatorTab>(initialTab);
  const [text, setText] = useState('');
  const [bgIndex, setBgIndex] = useState(0);
  const [fontIdx, setFontIdx] = useState(0);

  // Photo / Video state
  const [mediaFile, setMediaFile] = useState<{
    kind: 'image' | 'video';
    base64: string;
    mimetype: string;
    previewUrl: string;
    name: string;
  } | null>(null);

  // Music overlay or standalone audio track state
  const [musicOpen, setMusicOpen] = useState(initialTab === 'music');
  const [audioFile, setAudioFile] = useState<{
    base64: string;
    mimetype: string;
    previewUrl: string;
    name: string;
  } | null>(null);
  const [musicTitle, setMusicTitle] = useState('');
  const [musicArtist, setMusicArtist] = useState('');
  const [musicStyle, setMusicStyle] = useState<MusicStickerStyle>('pill');

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [voiceClip, setVoiceClip] = useState<{
    base64: string;
    mimetype: string;
    previewUrl: string;
    seconds: number;
  } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);
  const recSecondsRef = useRef(0);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [dragging, setDragging] = useState(false);

  const mediaInputRef = useRef<HTMLInputElement>(null);
  const musicInputRef = useRef<HTMLInputElement>(null);

  const bg = STATUS_BACKGROUNDS[bgIndex];

  useEffect(() => {
    return () => {
      if (recTimerRef.current) window.clearInterval(recTimerRef.current);
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
        mediaRecorderRef.current.stream.getTracks().forEach((t) => t.stop());
      }
      if (mediaFile?.previewUrl) URL.revokeObjectURL(mediaFile.previewUrl);
      if (audioFile?.previewUrl) URL.revokeObjectURL(audioFile.previewUrl);
      if (voiceClip?.previewUrl) URL.revokeObjectURL(voiceClip.previewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopRecording = useCallback(() => {
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
    setRecording(false);
  }, []);

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone recording is not supported in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      recChunksRef.current = [];
      recSecondsRef.current = 0;
      setRecSeconds(0);

      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recChunksRef.current, { type: rec.mimeType || 'audio/webm' });
        if (blob.size < 400) {
          setError('Recording was too short. Hold and speak for at least a second.');
          return;
        }
        const previewUrl = URL.createObjectURL(blob);
        const reader = new FileReader();
        reader.onload = () => {
          const dataUrl = String(reader.result || '');
          const comma = dataUrl.indexOf(',');
          if (comma >= 0) {
            setVoiceClip((prev) => {
              if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
              return {
                base64: dataUrl.slice(comma + 1),
                mimetype: blob.type || 'audio/webm',
                previewUrl,
                seconds: Math.max(1, recSecondsRef.current),
              };
            });
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = rec;
      rec.start(150);
      setRecording(true);

      recTimerRef.current = window.setInterval(() => {
        recSecondsRef.current += 1;
        setRecSeconds(recSecondsRef.current);
        if (recSecondsRef.current >= 30) {
          stopRecording();
        }
      }, 1000);
    } catch {
      setError('Could not access microphone. Please allow microphone permission.');
    }
  };

  const handleSelectMedia = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    const lower = file.name.toLowerCase();
    const isVideo =
      file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|3gp|mkv)$/i.test(lower);
    const isImage =
      file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|heic|heif|bmp)$/i.test(lower);
    if (!isVideo && !isImage) {
      setError('Please select a photo (JPG, PNG, WebP) or video (MP4, WebM, MOV).');
      return;
    }
    if (file.size > MAX_MEDIA_BYTES) {
      setError('Media must be 20 MB or smaller.');
      return;
    }
    try {
      const { base64, mimetype } = await readFileAsBase64(file);
      const previewUrl = URL.createObjectURL(file);
      const resolvedMime = isVideo
        ? mimetype !== 'application/octet-stream'
          ? mimetype
          : 'video/mp4'
        : mimetype !== 'application/octet-stream'
          ? mimetype
          : 'image/jpeg';
      setMediaFile((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return {
          kind: isVideo ? 'video' : 'image',
          base64,
          mimetype: resolvedMime,
          previewUrl,
          name: file.name,
        };
      });
      setTab('media');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load media.');
    }
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.kind === 'file' && (item.type.startsWith('image/') || item.type.startsWith('video/'))) {
          const f = item.getAsFile();
          if (f) {
            e.preventDefault();
            void handleSelectMedia(f);
            break;
          }
        }
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !cameraOpen && !busy) {
        onClose();
      }
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraOpen, busy, onClose]);

  const handleDropMedia = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const f = e.dataTransfer?.files?.[0];
    if (f) void handleSelectMedia(f);
  };

  const handleSelectAudio = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    if (!file.type.startsWith('audio/')) {
      setError('Please select an audio file (MP3, M4A, WAV, OGG, WebM).');
      return;
    }
    if (file.size > MAX_AUDIO_BYTES) {
      setError('Audio track must be 15 MB or smaller.');
      return;
    }
    try {
      const { base64, mimetype } = await readFileAsBase64(file);
      const previewUrl = URL.createObjectURL(file);
      setAudioFile((prev) => {
        if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
        return {
          base64,
          mimetype: mimetype || 'audio/mpeg',
          previewUrl,
          name: file.name,
        };
      });
      if (!musicTitle.trim()) {
        const cleanName = file.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ');
        setMusicTitle(cleanName.slice(0, 60));
      }
      setMusicOpen(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audio.');
    }
  };

  const handlePublish = async () => {
    setError(null);
    try {
      let payload: PostStatusPayload;
      if (tab === 'text') {
        if (!text.trim()) {
          setError('Type something for your status update.');
          return;
        }
        payload = {
          kind: 'text',
          text: text.trim(),
          backgroundColor: bg.hex,
          font: fontIdx,
          ...(audioFile || musicTitle.trim()
            ? {
                audioBase64: audioFile?.base64,
                audioMimetype: audioFile?.mimetype,
                musicTitle: musicTitle.trim() || undefined,
                musicArtist: musicArtist.trim() || undefined,
                musicStyle,
              }
            : {}),
        };
      } else if (tab === 'media') {
        if (!mediaFile) {
          setError('Upload a photo or video first.');
          return;
        }
        payload = {
          kind: mediaFile.kind,
          text: text.trim(),
          backgroundColor: bg.hex,
          mediaBase64: mediaFile.base64,
          mimetype: mediaFile.mimetype,
          ...(audioFile || musicTitle.trim()
            ? {
                audioBase64: audioFile?.base64,
                audioMimetype: audioFile?.mimetype,
                musicTitle: musicTitle.trim() || undefined,
                musicArtist: musicArtist.trim() || undefined,
                musicStyle,
              }
            : {}),
        };
      } else if (tab === 'voice') {
        if (!voiceClip) {
          setError('Record a voice status before publishing.');
          return;
        }
        payload = {
          kind: 'audio',
          text: text.trim(),
          backgroundColor: bg.hex,
          audioBase64: voiceClip.base64,
          audioMimetype: voiceClip.mimetype,
          isVoiceNote: true,
        };
      } else {
        if (!audioFile) {
          setError('Select a song or audio file to share on your status.');
          return;
        }
        payload = {
          kind: 'audio',
          text: text.trim(),
          backgroundColor: bg.hex,
          audioBase64: audioFile.base64,
          audioMimetype: audioFile.mimetype,
          isVoiceNote: false,
          musicTitle: musicTitle.trim() || audioFile.name,
          musicArtist: musicArtist.trim() || undefined,
          musicStyle,
        };
      }

      setBusy(true);
      await onSubmit(payload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish status.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3 sm:p-5">
      <div className="flex max-h-[94dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white dark:bg-[#111b21] shadow-2xl border border-[#e9edef] dark:border-[#222e35]">
        {/* Header */}
        <div className="flex shrink-0 items-center justify-between border-b border-[#e9edef] dark:border-[#222e35] px-4 py-3">
          <div className="flex items-center gap-3">
            <h2 className="text-base font-bold text-[#111b21] dark:text-white">New status update</h2>
            <div className="flex items-center gap-1 rounded-full bg-[#f0f2f5] dark:bg-[#1f2c34] p-0.5">
              {(
                [
                  { id: 'text', label: 'Text', icon: Type },
                  { id: 'media', label: 'Photo / Video', icon: Video },
                  { id: 'voice', label: 'Voice', icon: Mic },
                  { id: 'music', label: 'Music', icon: Music2 },
                ] as const
              ).map((t) => {
                const Icon = t.icon;
                const active = tab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setTab(t.id);
                      setError(null);
                      if (t.id === 'music') setMusicOpen(true);
                    }}
                    className={`flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--wa-accent)] text-white shadow-xs'
                        : 'text-[#54656f] dark:text-[#aebac1] hover:text-[#111b21] dark:hover:text-white'
                    }`}
                  >
                    <Icon size={13} />
                    <span className="hidden sm:inline">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-full text-[#54656f] dark:text-[#aebac1] hover:bg-[#f0f2f5] dark:hover:bg-[#202c33]"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <div className="grid flex-1 min-h-0 overflow-y-auto md:grid-cols-[1fr_290px]">
          {/* Live Story Preview */}
          <div className="flex flex-col items-center justify-center bg-[#0b1014] p-4 sm:p-5">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={handleDropMedia}
              className={`relative flex aspect-[9/15] w-full max-w-[290px] flex-col items-center justify-center overflow-hidden rounded-3xl shadow-2xl ring-2 transition-all ${
                dragging ? 'ring-[var(--wa-accent)] scale-[1.01]' : 'ring-white/10'
              }`}
              style={{ background: bg.gradient }}
            >
              {tab === 'media' && mediaFile?.kind === 'image' && (
                <img
                  src={mediaFile.previewUrl}
                  alt="Status preview"
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
              {tab === 'media' && mediaFile?.kind === 'video' && (
                <video
                  src={mediaFile.previewUrl}
                  controls
                  playsInline
                  className="absolute inset-0 h-full w-full object-cover"
                />
              )}
              {tab === 'media' && !mediaFile && (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-white/40 bg-black/25 px-5 py-6 text-white text-center mx-4">
                  <div className="flex items-center gap-2">
                    <ImageIcon size={24} />
                    <Video size={24} />
                  </div>
                  <p className="text-sm font-semibold">Add a photo or video</p>
                  <p className="text-[11px] text-white/75">Drop, paste, capture, or pick from storage · Max 20 MB</p>
                  <div className="flex flex-col w-full gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setCameraOpen(true)}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-4 py-2 text-xs font-bold text-white transition-colors"
                    >
                      <Camera size={14} />
                      <span>Open camera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => mediaInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-full bg-white/15 hover:bg-white/25 px-4 py-2 text-xs font-semibold text-white transition-colors"
                    >
                      <FolderOpen size={14} />
                      <span>Choose from storage</span>
                    </button>
                  </div>
                </div>
              )}

              {tab === 'text' && (
                <textarea
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Type a status…"
                  maxLength={700}
                  rows={5}
                  className={`relative z-10 w-full resize-none bg-transparent px-6 text-center text-2xl leading-snug text-white placeholder:text-white/55 focus:outline-none ${getFontClass(fontIdx)}`}
                />
              )}

              {tab === 'voice' && (
                <div className="relative z-10 flex flex-col items-center gap-4 px-5 text-center text-white">
                  <div
                    className={`flex h-20 w-20 items-center justify-center rounded-full bg-white/15 ring-4 ${
                      recording ? 'ring-white animate-pulse' : 'ring-white/30'
                    }`}
                  >
                    <Mic size={34} />
                  </div>
                  <div>
                    <p className="text-lg font-bold tabular-nums">
                      {formatDuration(recording ? recSeconds : voiceClip?.seconds ?? 0)}
                    </p>
                    <p className="text-xs text-white/80 mt-0.5">
                      {recording
                        ? 'Recording voice status (max 30s)…'
                        : voiceClip
                          ? 'Voice status ready to share'
                          : 'Tap Record below to speak'}
                    </p>
                  </div>
                  {voiceClip && !recording && (
                    <audio src={voiceClip.previewUrl} controls className="w-[220px] h-9" />
                  )}
                </div>
              )}

              {tab === 'music' && (
                <div className="relative z-10 flex flex-col items-center gap-4 px-4">
                  <MusicSticker
                    title={musicTitle || 'Choose a song'}
                    artist={musicArtist || 'Upload MP3, M4A, WAV or OGG'}
                    style={musicStyle}
                    playing={Boolean(audioFile)}
                  />
                  {audioFile && (
                    <audio src={audioFile.previewUrl} controls className="w-[220px] h-9" />
                  )}
                </div>
              )}

              {/* Music overlay sticker for Text / Photo / Video */}
              {(tab === 'text' || tab === 'media') && (musicTitle.trim() || audioFile) && (
                <div className="absolute top-4 left-0 right-0 z-20 flex justify-center px-3 pointer-events-none">
                  <MusicSticker
                    title={musicTitle || audioFile?.name}
                    artist={musicArtist}
                    style={musicStyle}
                    compact={musicStyle === 'vinyl'}
                  />
                </div>
              )}

              {/* Caption preview on Media */}
              {tab === 'media' && text.trim() && (
                <div className="absolute bottom-4 left-3 right-3 z-20 rounded-xl bg-black/55 px-3 py-2 text-center text-xs font-medium text-white">
                  {text}
                </div>
              )}
            </div>
          </div>

          {/* Controls panel */}
          <div className="flex flex-col gap-4 border-t md:border-t-0 md:border-l border-[#e9edef] dark:border-[#222e35] p-4">
            {/* Hidden file inputs */}
            <input
              ref={mediaInputRef}
              type="file"
              accept="image/*,video/*"
              className="hidden"
              onChange={(e) => {
                void handleSelectMedia(e.target.files?.[0]);
                e.target.value = '';
              }}
            />
            <input
              ref={musicInputRef}
              type="file"
              accept="audio/*"
              className="hidden"
              onChange={(e) => {
                void handleSelectAudio(e.target.files?.[0]);
                e.target.value = '';
              }}
            />

            {/* Background Palette (for Text, Voice, Music) */}
            {tab !== 'media' && (
              <div>
                <p className="text-xs font-semibold text-[#54656f] dark:text-[#aebac1] mb-2">
                  Background
                </p>
                <div className="grid grid-cols-4 gap-2">
                  {STATUS_BACKGROUNDS.map((b, i) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => setBgIndex(i)}
                      title={b.label}
                      className={`h-8 rounded-lg transition-transform ${
                        bgIndex === i ? 'ring-2 ring-[var(--wa-accent)] scale-105' : 'opacity-85 hover:opacity-100'
                      }`}
                      style={{ background: b.gradient }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Font switcher for Text */}
            {tab === 'text' && (
              <div>
                <p className="text-xs font-semibold text-[#54656f] dark:text-[#aebac1] mb-2">
                  Font style
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {STATUS_FONTS.map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFontIdx(f.id)}
                      className={`rounded-lg border px-2 py-1.5 text-xs transition-colors ${f.className} ${
                        fontIdx === f.id
                          ? 'border-[var(--wa-accent)] bg-[var(--wa-accent)]/12 text-[var(--wa-accent)]'
                          : 'border-[#e9edef] dark:border-[#2a3942] text-[#3b4a54] dark:text-[#d1d7db] hover:bg-[#f5f6f6] dark:hover:bg-[#1f2c34]'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Media capture / upload + caption */}
            {tab === 'media' && (
              <div className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCameraOpen(true)}
                    className="flex items-center justify-center gap-1.5 rounded-xl bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-3 py-2.5 text-xs font-bold text-white transition-colors"
                  >
                    <Camera size={14} />
                    <span>Camera</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => mediaInputRef.current?.click()}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#8696a0]/60 bg-[#f5f7f8] dark:bg-[#1b2730] px-3 py-2.5 text-xs font-semibold text-[#111b21] dark:text-white hover:border-[var(--wa-accent)] transition-colors"
                  >
                    <Upload size={14} />
                    <span>Storage</span>
                  </button>
                </div>
                {mediaFile && (
                  <div className="flex items-center justify-between gap-2 rounded-lg bg-[#f5f7f8] dark:bg-[#1b2730] px-2.5 py-1.5 text-[11px] text-[#54656f] dark:text-[#aebac1]">
                    <span className="truncate">{mediaFile.name}</span>
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(mediaFile.previewUrl);
                        setMediaFile(null);
                      }}
                      className="shrink-0 font-semibold text-red-500 hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                )}
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Add a caption…"
                  maxLength={500}
                  className="w-full rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-[#f5f7f8] dark:bg-[#1b2730] px-3.5 py-2.5 text-sm text-[#111b21] dark:text-white placeholder:text-[#8696a0] focus:outline-none focus:border-[var(--wa-accent)]"
                />
              </div>
            )}

            {/* Voice recording controls */}
            {tab === 'voice' && (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  {!recording ? (
                    <button
                      type="button"
                      onClick={() => void startRecording()}
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-red-600 hover:bg-red-700 px-4 py-2.5 text-xs font-bold text-white transition-colors"
                    >
                      <Mic size={15} />
                      <span>{voiceClip ? 'Re-record' : 'Start recording'}</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={stopRecording}
                      className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-zinc-900 dark:bg-white px-4 py-2.5 text-xs font-bold text-white dark:text-zinc-900 transition-colors"
                    >
                      <Square size={14} fill="currentColor" />
                      <span>Stop ({formatDuration(recSeconds)})</span>
                    </button>
                  )}
                  {voiceClip && !recording && (
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(voiceClip.previewUrl);
                        setVoiceClip(null);
                        setRecSeconds(0);
                      }}
                      className="flex h-10 w-10 items-center justify-center rounded-xl border border-[#e9edef] dark:border-[#2a3942] text-[#54656f] dark:text-[#aebac1] hover:text-red-500"
                      title="Discard recording"
                    >
                      <RotateCcw size={15} />
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  placeholder="Optional label…"
                  maxLength={140}
                  className="w-full rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-[#f5f7f8] dark:bg-[#1b2730] px-3.5 py-2 text-sm text-[#111b21] dark:text-white placeholder:text-[#8696a0] focus:outline-none focus:border-[var(--wa-accent)]"
                />
              </div>
            )}

            {/* Music Sticker Section (always shown for Music tab, toggleable for Text/Media) */}
            {tab !== 'voice' && (
              <div className="rounded-xl border border-[#e9edef] dark:border-[#222e35] bg-[#f8f9fa] dark:bg-[#182229] p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold text-[#111b21] dark:text-white">
                    <Music2 size={14} className="text-[var(--wa-accent)]" />
                    Music sticker
                  </span>
                  {tab !== 'music' && (
                    <button
                      type="button"
                      onClick={() => setMusicOpen((o) => !o)}
                      className="text-[11px] font-semibold text-[var(--wa-accent)] hover:underline"
                    >
                      {musicOpen ? 'Hide' : 'Add music'}
                    </button>
                  )}
                </div>

                {(musicOpen || tab === 'music') && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      onClick={() => musicInputRef.current?.click()}
                      className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[#8696a0]/60 bg-white dark:bg-[#111b21] px-2.5 py-2 text-xs font-medium text-[#111b21] dark:text-white hover:border-[var(--wa-accent)]"
                    >
                      <Music2 size={13} className="text-[var(--wa-accent)]" />
                      <span className="truncate">
                        {audioFile ? audioFile.name : 'Upload audio (MP3, M4A, WAV, OGG)'}
                      </span>
                    </button>
                    {audioFile && (
                      <div className="flex items-center justify-between text-[11px] text-[#54656f] dark:text-[#aebac1]">
                        <span className="truncate">Audio attached</span>
                        <button
                          type="button"
                          onClick={() => {
                            URL.revokeObjectURL(audioFile.previewUrl);
                            setAudioFile(null);
                          }}
                          className="font-semibold text-red-500 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    )}
                    <input
                      type="text"
                      value={musicTitle}
                      onChange={(e) => setMusicTitle(e.target.value)}
                      placeholder="Song title"
                      maxLength={80}
                      className="w-full rounded-lg border border-[#e9edef] dark:border-[#2a3942] bg-white dark:bg-[#111b21] px-3 py-1.5 text-xs text-[#111b21] dark:text-white focus:outline-none focus:border-[var(--wa-accent)]"
                    />
                    <input
                      type="text"
                      value={musicArtist}
                      onChange={(e) => setMusicArtist(e.target.value)}
                      placeholder="Artist name"
                      maxLength={80}
                      className="w-full rounded-lg border border-[#e9edef] dark:border-[#2a3942] bg-white dark:bg-[#111b21] px-3 py-1.5 text-xs text-[#111b21] dark:text-white focus:outline-none focus:border-[var(--wa-accent)]"
                    />
                    <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                      {MUSIC_STYLES.map((st) => (
                        <button
                          key={st.id}
                          type="button"
                          onClick={() => setMusicStyle(st.id)}
                          className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                            musicStyle === st.id
                              ? 'bg-[var(--wa-accent)] text-white'
                              : 'bg-white dark:bg-[#111b21] border border-[#e9edef] dark:border-[#2a3942] text-[#54656f] dark:text-[#aebac1]'
                          }`}
                        >
                          {st.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'music' && (
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder="Caption (optional)…"
                maxLength={200}
                className="w-full rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-[#f5f7f8] dark:bg-[#1b2730] px-3.5 py-2 text-sm text-[#111b21] dark:text-white placeholder:text-[#8696a0] focus:outline-none focus:border-[var(--wa-accent)]"
              />
            )}

            {error && (
              <p className="rounded-lg bg-red-500/12 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400">
                {error}
              </p>
            )}

            <div className="mt-auto pt-2 flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 rounded-full border border-[#d1d7db] dark:border-[#374248] py-2.5 text-xs font-semibold text-[#3b4a54] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#202c33]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy || recording}
                onClick={() => void handlePublish()}
                className="flex flex-[1.5] items-center justify-center gap-2 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] disabled:opacity-50 py-2.5 text-xs font-bold text-white transition-colors"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />}
                <span>{busy ? 'Uploading status…' : 'Publish status'}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {cameraOpen && (
        <CameraCaptureModal
          title="Capture status"
          submitLabel="Use for status"
          maxVideoSeconds={30}
          showCaption={false}
          onCapture={async ({ file }) => {
            await handleSelectMedia(file);
          }}
          onClose={() => setCameraOpen(false)}
        />
      )}
    </div>
  );
}

interface StatusViewerProps {
  items: StatusItem[];
  initialIndex?: number;
  onClose: () => void;
  onViewed: (id: string) => void;
  onReact: (id: string, emoji: string) => Promise<void>;
  onReply: (id: string, text: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  onAddStatus?: (tab?: StatusCreatorTab) => void;
  onNextAuthor?: () => void;
  onPrevAuthor?: () => void;
}

export function StatusViewer({
  items,
  initialIndex = 0,
  onClose,
  onViewed,
  onReact,
  onReply,
  onDelete,
  onAddStatus,
  onNextAuthor,
  onPrevAuthor,
}: StatusViewerProps) {
  const authorKey = items[0]?.fromMe ? '__me__' : items[0]?.authorJid ?? '';
  const safeInitial = Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1));
  const [index, setIndex] = useState(safeInitial);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [reactionBurst, setReactionBurst] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [mediaFailed, setMediaFailed] = useState(false);
  const [mediaRetry, setMediaRetry] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);
  const [myReactions, setMyReactions] = useState<Record<string, string>>(() => {
    try {
      const raw = window.localStorage.getItem('chatdesk_status_reactions');
      return raw ? (JSON.parse(raw) as Record<string, string>) : {};
    } catch {
      return {};
    }
  });

  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const elapsedRef = useRef(0);
  const durationRef = useRef(6000);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const onViewedRef = useRef(onViewed);
  onViewedRef.current = onViewed;

  const clampedIndex = Math.min(Math.max(0, index), Math.max(0, items.length - 1));
  const current = items[clampedIndex] ?? null;

  // Reset slide index ONLY when switching author (NOT when `items` or unviewed index shifts after marking viewed!)
  useEffect(() => {
    setIndex(Math.min(Math.max(0, initialIndex), Math.max(0, items.length - 1)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authorKey]);

  const [autoRetryDone, setAutoRetryDone] = useState(0);

  // Reset progress/media state ONLY when the active status ID changes
  useEffect(() => {
    if (!current) return;
    elapsedRef.current = 0;
    setProgress(0);
    setAutoplayBlocked(false);
    setMediaFailed(false);
    setMediaRetry(0);
    setAutoRetryDone(0);
    setDownloaded(false);
    setMediaLoading(current.kind === 'image' || current.kind === 'video');
    const defaultMs = current.seconds && current.seconds > 0
      ? Math.min(30000, Math.max(4000, current.seconds * 1000))
      : current.kind === 'video' || current.kind === 'audio'
        ? 15000
        : 6000;
    durationRef.current = defaultMs;
    if (!current.viewed) {
      onViewedRef.current(current.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.id]);

  const goNext = useCallback(() => {
    if (clampedIndex + 1 < items.length) {
      setIndex(clampedIndex + 1);
    } else if (onNextAuthor) {
      onNextAuthor();
    } else {
      onClose();
    }
  }, [clampedIndex, items.length, onNextAuthor, onClose]);

  const goPrev = useCallback(() => {
    if (clampedIndex > 0) {
      setIndex(clampedIndex - 1);
    } else if (onPrevAuthor) {
      onPrevAuthor();
    } else {
      elapsedRef.current = 0;
      setProgress(0);
    }
  }, [clampedIndex, onPrevAuthor]);

  // Auto-advance progress bar (pauses cleanly while buffering/loading media or failed)
  useEffect(() => {
    if (!current || paused || mediaLoading) return;
    const tickMs = 80;
    const timer = window.setInterval(() => {
      const vid = videoRef.current;
      const aud = audioRef.current;
      if (current.kind === 'video' && vid && !mediaFailed) {
        if (Number.isFinite(vid.duration) && vid.duration > 0) {
          const pct = Math.min(100, (vid.currentTime / vid.duration) * 100);
          setProgress(pct);
          if (vid.ended) goNext();
        }
        return;
      }
      if (current.kind === 'audio' && aud && !mediaFailed && Number.isFinite(aud.duration) && aud.duration > 0) {
        const pct = Math.min(100, (aud.currentTime / aud.duration) * 100);
        setProgress(pct);
        if (aud.ended) goNext();
        return;
      }
      if (mediaFailed) return;
      elapsedRef.current += tickMs;
      const pct = Math.min(100, (elapsedRef.current / durationRef.current) * 100);
      setProgress(pct);
      if (elapsedRef.current >= durationRef.current) {
        goNext();
      }
    }, tickMs);
    return () => window.clearInterval(timer);
  }, [current?.id, current?.kind, paused, mediaLoading, mediaFailed, goNext]);

  // Sync media playback & pause/mute
  useEffect(() => {
    const vid = videoRef.current;
    const aud = audioRef.current;
    if (vid) {
      vid.muted = muted;
      if (paused) vid.pause();
      else {
        void vid.play().catch(() => setAutoplayBlocked(true));
      }
    }
    if (aud) {
      aud.muted = muted;
      if (paused) aud.pause();
      else {
        void aud.play().catch(() => setAutoplayBlocked(true));
      }
    }
  }, [current?.id, paused, muted]);

  // Keyboard navigation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === ' ') {
        e.preventDefault();
        setPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goNext, goPrev, onClose]);

  const audioSrc = useMemo(() => {
    if (!current) return null;
    if (current.audioUrl && isSafeUrl(current.audioUrl)) return current.audioUrl;
    if (current.kind === 'audio' && current.mediaUrl && isSafeUrl(current.mediaUrl)) {
      return current.mediaUrl;
    }
    return null;
  }, [current]);

  if (!current) return null;

  const baseMediaSrc = current.mediaUrl && isSafeUrl(current.mediaUrl) ? current.mediaUrl : null;
  const safeThumbSrc = current.thumbUrl && isSafeUrl(current.thumbUrl) ? current.thumbUrl : null;
  const mediaSrc = baseMediaSrc
    ? mediaRetry > 0
      ? `${baseMediaSrc}${baseMediaSrc.includes('?') ? '&' : '?'}r=${mediaRetry}`
      : baseMediaSrc
    : null;
  const handleStatusMediaError = () => {
    if (autoRetryDone < 1 && baseMediaSrc) {
      setAutoRetryDone(1);
      window.setTimeout(() => {
        setMediaFailed(false);
        setMediaLoading(true);
        setMediaRetry((r) => r + 1);
      }, 1500);
      return;
    }
    setMediaLoading(false);
    setMediaFailed(true);
  };
  const downloadableSrc = baseMediaSrc || audioSrc;
  const hasMusicOverlay = Boolean(
    current.kind !== 'audio' && (current.musicTitle || current.audioUrl)
  );
  const canToggleAudio = current.kind === 'video' || Boolean(audioSrc);

  const handleDownloadStatus = async () => {
    if (!downloadableSrc || downloading) return;
    setDownloading(true);
    setPaused(true);
    try {
      const ext =
        current.kind === 'video' ? 'mp4' : current.kind === 'audio' ? 'mp3' : 'jpg';
      const label = (current.fromMe ? 'my_status' : current.authorName)
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .slice(0, 24);
      const ok = await downloadMediaUrl(
        downloadableSrc,
        `status_${label}_${current.id.slice(0, 6)}.${ext}`,
        current.mimetype
      );
      if (ok) {
        setDownloaded(true);
        window.setTimeout(() => setDownloaded(false), 1800);
      }
    } finally {
      setDownloading(false);
      setPaused(false);
    }
  };

  const handleReact = async (emoji: string) => {
    setMyReactions((prev) => {
      const next = { ...prev, [current.id]: emoji };
      try {
        window.localStorage.setItem('chatdesk_status_reactions', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
    setReactionBurst(emoji);
    window.setTimeout(() => setReactionBurst(null), 900);
    await onReact(current.id, emoji).catch(() => {});
  };

  const myReaction = myReactions[current.id];
  const isLiked = myReaction === '❤️';

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = replyText.trim();
    if (!clean || sendingReply) return;
    setSendingReply(true);
    setPaused(true);
    try {
      await onReply(current.id, clean);
      setReplyText('');
      setPaused(false);
    } finally {
      setSendingReply(false);
    }
  };

  const handleDelete = async () => {
    if (deleting) return;
    setDeleting(true);
    setPaused(true);
    try {
      await onDelete(current.id);
      if (items.length <= 1) onClose();
      else setIndex((i) => Math.max(0, i - 1));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/95 select-none">
      {/* Prev author arrow */}
      <button
        type="button"
        onClick={goPrev}
        className="hidden sm:flex absolute left-4 z-30 h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
        aria-label="Previous status"
      >
        <ChevronLeft size={24} />
      </button>

      {/* Main story card */}
      <div
        onTouchStart={(e) => {
          const t = e.touches[0];
          touchStartRef.current = { x: t.clientX, y: t.clientY };
        }}
        onTouchEnd={(e) => {
          const start = touchStartRef.current;
          touchStartRef.current = null;
          if (!start) return;
          const t = e.changedTouches[0];
          const dx = t.clientX - start.x;
          const dy = t.clientY - start.y;
          if (Math.abs(dx) > 65 && Math.abs(dx) > Math.abs(dy) * 1.3) {
            if (dx < 0) goNext();
            else goPrev();
          } else if (dy > 90 && Math.abs(dx) < 55) {
            onClose();
          }
        }}
        className="relative flex h-full w-full sm:h-[92dvh] sm:max-w-[440px] flex-col overflow-hidden sm:rounded-3xl shadow-2xl"
        style={{ background: getBgStyle(current.backgroundColor) }}
      >
        {/* Top segmented progress bars */}
        <div className="absolute top-0 left-0 right-0 z-30 bg-gradient-to-b from-black/75 via-black/35 to-transparent px-3 pt-3 pb-6">
          <div className="flex items-center gap-1 mb-2.5">
            {items.map((st, idx) => (
              <div key={st.id} className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/30">
                <div
                  className="h-full rounded-full bg-white transition-[width] duration-75 ease-linear"
                  style={{
                    width: idx < clampedIndex ? '100%' : idx === clampedIndex ? `${progress}%` : '0%',
                  }}
                />
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 text-white">
            <div className="flex min-w-0 items-center gap-2.5">
              <Avatar jid={current.authorJid} name={current.authorName} size="sm" lazyFetch />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold leading-tight">
                  {current.fromMe ? 'My status' : current.authorName}
                </p>
                <p className="text-[11px] text-white/75 tabular-nums">
                  {formatChatListTime(current.timestamp)} · {formatTime(current.timestamp)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1">
              {canToggleAudio && (
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
                  title={muted ? 'Unmute' : 'Mute'}
                  aria-label={muted ? 'Unmute' : 'Mute'}
                >
                  {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                </button>
              )}
              {downloadableSrc && (
                <button
                  type="button"
                  disabled={downloading}
                  onClick={() => void handleDownloadStatus()}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
                  title="Download status"
                  aria-label="Download status"
                >
                  {downloading ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : downloaded ? (
                    <Check size={16} className="text-emerald-300" />
                  ) : (
                    <Download size={15} />
                  )}
                </button>
              )}
              {current.fromMe && onAddStatus && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onAddStatus('media');
                  }}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
                  title="Add another status"
                  aria-label="Add another status"
                >
                  <Plus size={16} />
                </button>
              )}
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
                title={paused ? 'Resume' : 'Pause'}
                aria-label={paused ? 'Resume' : 'Pause'}
              >
                {paused ? <Play size={15} /> : <Pause size={15} />}
              </button>
              {current.fromMe && (
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDelete()}
                  className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-red-500/80 transition-colors"
                  title="Delete status"
                  aria-label="Delete status"
                >
                  {deleting ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />}
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
          </div>
        </div>

        {/* Hidden synchronized audio track */}
        {audioSrc && (
          <audio
            key={current.id}
            ref={audioRef}
            src={audioSrc}
            autoPlay
            playsInline
            muted={muted}
            onEnded={goNext}
            onPlay={() => setAutoplayBlocked(false)}
          />
        )}

        {/* Tap zones for prev/next & hold-to-pause */}
        <div
          key={current.id}
          className="animate-status-in relative flex flex-1 items-center justify-center overflow-hidden"
          onPointerDown={() => setPaused(true)}
          onPointerUp={() => setPaused(false)}
          onPointerLeave={() => setPaused(false)}
          onDoubleClick={() => {
            if (!current.fromMe) void handleReact('❤️');
          }}
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goPrev();
            }}
            className="absolute inset-y-16 left-0 z-10 w-1/3 cursor-pointer"
            aria-label="Previous"
          />
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              goNext();
            }}
            className="absolute inset-y-16 right-0 z-10 w-2/3 cursor-pointer"
            aria-label="Next"
          />

          {/* Story Content */}
          {(current.kind === 'image' || current.kind === 'video') && mediaLoading && !mediaFailed && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-black/35">
              <Loader2 size={30} className="animate-spin text-white/90" />
            </div>
          )}

          {(current.kind === 'image' || current.kind === 'video') && (mediaFailed || !mediaSrc) && (
            <div className="z-20 flex flex-col items-center gap-3 rounded-2xl bg-black/55 px-6 py-5 text-white text-center">
              <ImageOff size={28} className="text-white/75" />
              <p className="text-sm font-medium">
                {current.kind === 'video' ? 'Could not load video status' : 'Could not load photo status'}
              </p>
              {baseMediaSrc && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setMediaFailed(false);
                    setMediaLoading(true);
                    setMediaRetry((r) => r + 1);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/20 hover:bg-white/30 px-4 py-1.5 text-xs font-semibold"
                >
                  <RotateCcw size={13} />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}

          {current.kind === 'image' && mediaSrc && !mediaFailed && (
            <>
              {mediaLoading && safeThumbSrc && (
                <img
                  src={safeThumbSrc}
                  alt=""
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 h-full w-full object-contain blur-md opacity-70"
                />
              )}
              <img
                key={mediaSrc}
                src={mediaSrc}
                alt={current.text || 'Status image'}
                onLoad={() => setMediaLoading(false)}
                onError={handleStatusMediaError}
                className="relative h-full w-full object-contain bg-black/80"
              />
            </>
          )}

          {current.kind === 'video' && mediaSrc && !mediaFailed && (
            <video
              key={`${current.id}-${mediaRetry}`}
              ref={videoRef}
              src={mediaSrc}
              poster={safeThumbSrc ?? undefined}
              autoPlay
              playsInline
              muted={muted}
              onLoadedData={() => setMediaLoading(false)}
              onWaiting={() => setMediaLoading(true)}
              onPlaying={() => {
                setMediaLoading(false);
                setAutoplayBlocked(false);
              }}
              onError={handleStatusMediaError}
              onEnded={goNext}
              className="h-full w-full object-contain bg-black"
            />
          )}

          {current.kind === 'text' && (
            <div className="px-8 text-center">
              <p
                className={`text-3xl leading-snug text-white whitespace-pre-wrap break-words ${getFontClass(
                  current.font
                )}`}
              >
                {current.text}
              </p>
            </div>
          )}

          {current.kind === 'audio' && current.isVoiceNote && (
            <div className="flex flex-col items-center gap-5 px-8 text-center text-white">
              <div className="relative flex h-28 w-28 items-center justify-center rounded-full bg-white/15 ring-4 ring-white/30">
                <Mic size={44} className={!paused ? 'animate-pulse' : ''} />
              </div>
              <EqualizerBars playing={!paused && !muted} />
              <div className="space-y-1">
                <p className="text-lg font-bold">Voice status</p>
                {current.seconds ? (
                  <p className="text-xs text-white/75 tabular-nums">{formatDuration(current.seconds)}</p>
                ) : null}
                {current.text && (
                  <p className="text-sm text-white/90 mt-2 max-w-[260px]">{current.text}</p>
                )}
              </div>
            </div>
          )}

          {current.kind === 'audio' && !current.isVoiceNote && (
            <div className="flex flex-col items-center gap-5 px-6">
              <MusicSticker
                title={current.musicTitle || current.text || 'Music status'}
                artist={current.musicArtist || current.authorName}
                style={current.musicStyle || 'vinyl'}
                playing={!paused && !muted}
              />
              {current.text && !current.text.startsWith('♪ ') && (
                <p className="max-w-[280px] text-center text-sm font-medium text-white/95">
                  {current.text}
                </p>
              )}
            </div>
          )}

          {/* Overlay music sticker on image/video/text */}
          {hasMusicOverlay && (
            <div className="absolute top-20 left-0 right-0 z-20 flex justify-center px-4 pointer-events-none">
              <MusicSticker
                title={current.musicTitle}
                artist={current.musicArtist}
                style={current.musicStyle || 'pill'}
                playing={!paused && !muted}
                compact={current.musicStyle === 'vinyl'}
              />
            </div>
          )}

          {/* Caption for image/video */}
          {(current.kind === 'image' || current.kind === 'video') && current.text && (
            <div className="absolute bottom-24 left-4 right-4 z-20 flex justify-center pointer-events-none">
              <p className="rounded-xl bg-black/60 px-4 py-2 text-center text-sm font-medium text-white max-w-full break-words">
                {current.text}
              </p>
            </div>
          )}

          {/* Autoplay fallback button */}
          {autoplayBlocked && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setMuted(false);
                setPaused(false);
                void videoRef.current?.play().catch(() => {});
                void audioRef.current?.play().catch(() => {});
                setAutoplayBlocked(false);
              }}
              className="absolute z-30 flex items-center gap-2 rounded-full bg-black/75 px-4 py-2.5 text-xs font-bold text-white ring-1 ring-white/25 shadow-xl"
            >
              <Play size={14} fill="currentColor" />
              <span>Tap to play audio</span>
            </button>
          )}

          {/* Reaction burst animation */}
          {reactionBurst && (
            <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center">
              <span className="text-7xl animate-bounce drop-shadow-2xl">{reactionBurst}</span>
            </div>
          )}
        </div>

        {/* Bottom Reply & Reactions bar */}
        <div className="relative z-30 bg-gradient-to-t from-black/85 via-black/55 to-transparent px-3 pt-4 pb-4">
          {current.fromMe ? (
            <div className="flex items-center justify-between rounded-full bg-white/10 px-4 py-2.5 text-xs text-white/90">
              <span>Posted to My status · 24h visibility</span>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleDelete()}
                className="font-bold text-red-300 hover:text-red-200"
              >
                {deleting ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5">
              {/* Quick emoji reactions */}
              <div className="flex items-center justify-between px-1">
                {QUICK_REACTIONS.map((emoji) => {
                  const active = myReaction === emoji;
                  return (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => void handleReact(emoji)}
                      className={`flex h-9 w-9 items-center justify-center rounded-full text-xl transition-transform hover:scale-125 ${
                        active
                          ? 'bg-white/30 ring-2 ring-white/80 scale-110'
                          : 'bg-white/10 hover:bg-white/25'
                      }`}
                      title={`React ${emoji}`}
                    >
                      {emoji}
                    </button>
                  );
                })}
              </div>

              {myReaction && (
                <div className="flex justify-center">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-[11px] font-medium text-white/95">
                    <span>You reacted</span>
                    <span>{myReaction}</span>
                  </span>
                </div>
              )}

              <form onSubmit={(e) => void handleSendReply(e)} className="flex items-center gap-2">
                <input
                  type="text"
                  value={replyText}
                  onFocus={() => setPaused(true)}
                  onBlur={() => {
                    if (!replyText.trim()) setPaused(false);
                  }}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder={`Reply to ${current.authorName}…`}
                  className="flex-1 rounded-full bg-white/15 border border-white/20 px-4 py-2.5 text-sm text-white placeholder:text-white/65 focus:outline-none focus:bg-white/20"
                />
                {replyText.trim() ? (
                  <button
                    type="submit"
                    disabled={sendingReply}
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)] text-white"
                    aria-label="Send reply"
                  >
                    {sendingReply ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleReact('❤️')}
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-colors ${
                      isLiked
                        ? 'bg-rose-500 text-white'
                        : 'bg-white/15 text-white hover:bg-rose-500/80'
                    }`}
                    aria-label={isLiked ? 'Liked status' : 'Like status'}
                    title={isLiked ? 'Liked' : 'Like status'}
                  >
                    <Heart size={18} fill={isLiked ? 'currentColor' : 'none'} />
                  </button>
                )}
              </form>
            </div>
          )}
        </div>
      </div>

      {/* Next author arrow */}
      <button
        type="button"
        onClick={goNext}
        className="hidden sm:flex absolute right-4 z-30 h-11 w-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 transition-colors"
        aria-label="Next status"
      >
        <ChevronRight size={24} />
      </button>
    </div>
  );
}
