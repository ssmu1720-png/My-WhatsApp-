import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  FolderOpen,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  Square,
  SwitchCamera,
  Video,
  X,
} from 'lucide-react';
import { downloadMediaUrl, formatDuration } from '../lib/format.ts';

export interface CapturedMediaResult {
  file: File;
  kind: 'image' | 'video';
  caption: string;
}

interface CameraCaptureModalProps {
  title?: string;
  submitLabel?: string;
  showCaption?: boolean;
  maxVideoSeconds?: number;
  allowVideo?: boolean;
  onCapture: (result: CapturedMediaResult) => void | Promise<void>;
  onClose: () => void;
}

export function CameraCaptureModal({
  title = 'Camera',
  submitLabel = 'Send',
  showCaption = true,
  maxVideoSeconds = 60,
  allowVideo = true,
  onCapture,
  onClose,
}: CameraCaptureModalProps) {
  const [mode, setMode] = useState<'photo' | 'video'>('photo');
  const [facing, setFacing] = useState<'user' | 'environment'>('environment');
  const [starting, setStarting] = useState(true);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [caption, setCaption] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [captured, setCaptured] = useState<{
    file: File;
    kind: 'image' | 'video';
    previewUrl: string;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const storageInputRef = useRef<HTMLInputElement | null>(null);
  const nativeCaptureRef = useRef<HTMLInputElement | null>(null);

  const stopTracks = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    recorderRef.current = null;
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const startCamera = useCallback(
    async (targetFacing: 'user' | 'environment', needAudio: boolean) => {
      stopTracks();
      setStarting(true);
      setCameraError(null);
      if (!navigator.mediaDevices?.getUserMedia) {
        setStarting(false);
        setCameraError('Live camera is unavailable here. Use device storage or native camera below.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: needAudio,
        });
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
      } catch (err) {
        // If audio blocked in video mode, retry video-only
        if (needAudio) {
          try {
            const videoOnly = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: targetFacing } },
              audio: false,
            });
            streamRef.current = videoOnly;
            if (videoRef.current) {
              videoRef.current.srcObject = videoOnly;
              await videoRef.current.play().catch(() => {});
            }
            setStarting(false);
            return;
          } catch {
            // fall through to error
          }
        }
        const name = (err as DOMException)?.name;
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setCameraError(
            'Camera permission was denied. Allow camera access in your browser, or pick a file from storage.'
          );
        } else {
          setCameraError('Could not open camera on this device. You can choose a photo or video from storage.');
        }
      } finally {
        setStarting(false);
      }
    },
    [stopTracks]
  );

  useEffect(() => {
    if (captured) return;
    void startCamera(facing, mode === 'video');
    return () => {
      stopTracks();
    };
  }, [facing, mode, captured, startCamera, stopTracks]);

  useEffect(() => {
    return () => {
      stopTracks();
    };
  }, [stopTracks]);

  useEffect(() => {
    if (!captured) return;
    return () => {
      URL.revokeObjectURL(captured.previewUrl);
    };
  }, [captured]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        stopTracks();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, stopTracks, submitting]);

  const handleTakePhoto = () => {
    const vid = videoRef.current;
    if (!vid || vid.videoWidth === 0 || vid.videoHeight === 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (facing === 'user') {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `photo_${Date.now()}.jpg`, { type: 'image/jpeg' });
        const previewUrl = URL.createObjectURL(blob);
        stopTracks();
        setCaptured({ file, kind: 'image', previewUrl });
      },
      'image/jpeg',
      0.92
    );
  };

  const stopVideoRecording = useCallback(() => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.stop();
    }
    setRecording(false);
  }, []);

  const startVideoRecording = () => {
    const stream = streamRef.current;
    if (!stream || typeof MediaRecorder === 'undefined') {
      setCameraError('Video recording is not supported in this browser. Pick a video from storage instead.');
      return;
    }
    const mime = MediaRecorder.isTypeSupported('video/mp4;codecs=avc1,mp4a.40.2')
      ? 'video/mp4;codecs=avc1,mp4a.40.2'
      : MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : '';
    try {
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      setRecordSeconds(0);
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const finalMime = rec.mimeType || 'video/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        if (blob.size < 1000) return;
        const ext = finalMime.includes('mp4') ? 'mp4' : 'webm';
        const file = new File([blob], `video_${Date.now()}.${ext}`, { type: finalMime });
        const previewUrl = URL.createObjectURL(blob);
        stopTracks();
        setCaptured({ file, kind: 'video', previewUrl });
      };
      recorderRef.current = rec;
      rec.start(200);
      setRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          if (next >= maxVideoSeconds) {
            stopVideoRecording();
          }
          return next;
        });
      }, 1000);
    } catch {
      setCameraError('Could not start video recording. Try Photo mode or pick from storage.');
    }
  };

  const handlePickedFile = (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    const isVideo =
      file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v|3gp|mkv)$/i.test(lower);
    const kind: 'image' | 'video' = isVideo ? 'video' : 'image';
    const previewUrl = URL.createObjectURL(file);
    stopTracks();
    setCaptured({ file, kind, previewUrl });
  };

  const handleConfirm = async () => {
    if (!captured || submitting) return;
    setSubmitting(true);
    try {
      await onCapture({
        file: captured.file,
        kind: captured.kind,
        caption: caption.trim(),
      });
      onClose();
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex flex-col bg-black text-white select-none">
      {/* Hidden storage & native camera inputs */}
      <input
        ref={storageInputRef}
        type="file"
        accept={allowVideo ? 'image/*,video/*' : 'image/*'}
        className="hidden"
        onChange={(e) => {
          handlePickedFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={nativeCaptureRef}
        type="file"
        accept={mode === 'video' ? 'video/*' : 'image/*'}
        capture="environment"
        className="hidden"
        onChange={(e) => {
          handlePickedFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />

      {/* Top Header */}
      <div className="flex shrink-0 items-center justify-between bg-gradient-to-b from-black/80 to-transparent px-4 py-3 z-10">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              stopTracks();
              onClose();
            }}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
            aria-label="Close camera"
          >
            <X size={20} />
          </button>
          <div>
            <p className="text-sm font-bold leading-tight">{title}</p>
            {recording && (
              <p className="flex items-center gap-1.5 text-[11px] font-mono text-red-400 tabular-nums">
                <span className="h-2 w-2 rounded-full bg-red-500 animate-pulse" />
                {formatDuration(recordSeconds)} / {formatDuration(maxVideoSeconds)}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2">
          {captured && (
            <button
              type="button"
              onClick={() =>
                void downloadMediaUrl(captured.previewUrl, captured.file.name, captured.file.type)
              }
              className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
              title="Save copy to device"
              aria-label="Save copy to device"
            >
              <Download size={18} />
            </button>
          )}
          {!captured && !recording && (
            <>
              <button
                type="button"
                onClick={() => storageInputRef.current?.click()}
                className="flex h-10 items-center gap-1.5 rounded-full bg-white/10 px-3.5 text-xs font-semibold hover:bg-white/20 transition-colors"
                title="Choose from device storage"
              >
                <FolderOpen size={16} />
                <span className="hidden sm:inline">Storage</span>
              </button>
              <button
                type="button"
                onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 transition-colors"
                title="Switch camera"
                aria-label="Switch camera"
              >
                <SwitchCamera size={19} />
              </button>
            </>
          )}
        </div>
      </div>

      {/* Viewport */}
      <div className="relative flex flex-1 min-h-0 items-center justify-center overflow-hidden bg-black">
        {captured ? (
          captured.kind === 'image' ? (
            <img
              src={captured.previewUrl}
              alt="Captured preview"
              className="max-h-full max-w-full object-contain animate-status-in"
            />
          ) : (
            <video
              src={captured.previewUrl}
              controls
              playsInline
              autoPlay
              className="max-h-full max-w-full object-contain animate-status-in"
            />
          )
        ) : cameraError ? (
          <div className="max-w-sm px-6 text-center space-y-4">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-white/10">
              <Camera size={30} className="text-white/80" />
            </div>
            <p className="text-sm leading-relaxed text-white/90">{cameraError}</p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => void startCamera(facing, mode === 'video')}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 px-4 py-2 text-xs font-semibold"
              >
                <RefreshCw size={14} />
                <span>Retry camera</span>
              </button>
              <button
                type="button"
                onClick={() => nativeCaptureRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 hover:bg-white/25 px-4 py-2 text-xs font-semibold"
              >
                <Camera size={14} />
                <span>Device camera</span>
              </button>
              <button
                type="button"
                onClick={() => storageInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-4 py-2 text-xs font-semibold text-white"
              >
                <FolderOpen size={14} />
                <span>Choose from storage</span>
              </button>
            </div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className={`h-full w-full object-contain ${facing === 'user' ? '-scale-x-100' : ''}`}
            />
            {starting && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70">
                <Loader2 size={28} className="animate-spin text-[var(--wa-accent)]" />
                <span className="text-xs text-white/80">Opening camera…</span>
              </div>
            )}
          </>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="shrink-0 bg-gradient-to-t from-black/95 via-black/75 to-transparent px-4 pt-4 pb-6">
        {captured ? (
          <div className="mx-auto flex max-w-xl flex-col gap-3">
            {showCaption && (
              <input
                type="text"
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !submitting) void handleConfirm();
                }}
                placeholder="Add a caption…"
                maxLength={500}
                className="w-full rounded-full border border-white/20 bg-white/12 px-4 py-2.5 text-sm text-white placeholder:text-white/60 focus:border-[var(--wa-accent)] focus:outline-none"
              />
            )}
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  setCaptured(null);
                  setCaption('');
                }}
                className="inline-flex items-center gap-2 rounded-full bg-white/12 hover:bg-white/20 px-4 py-2.5 text-xs font-semibold transition-colors"
              >
                <RotateCcw size={15} />
                <span>Retake</span>
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleConfirm()}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-6 py-2.5 text-sm font-bold text-white shadow-lg transition-colors disabled:opacity-60"
              >
                {submitting ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
                <span>{submitting ? 'Sending…' : submitLabel}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mx-auto flex max-w-md flex-col items-center gap-4">
            {allowVideo && !recording && (
              <div className="flex items-center gap-1 rounded-full bg-white/12 p-1">
                <button
                  type="button"
                  onClick={() => setMode('photo')}
                  className={`flex items-center gap-1.5 rounded-full px-4 py-1 text-xs font-semibold transition-colors ${
                    mode === 'photo' ? 'bg-white text-zinc-950' : 'text-white/80 hover:text-white'
                  }`}
                >
                  <Camera size={13} />
                  <span>Photo</span>
                </button>
                <button
                  type="button"
                  onClick={() => setMode('video')}
                  className={`flex items-center gap-1.5 rounded-full px-4 py-1 text-xs font-semibold transition-colors ${
                    mode === 'video' ? 'bg-white text-zinc-950' : 'text-white/80 hover:text-white'
                  }`}
                >
                  <Video size={13} />
                  <span>Video</span>
                </button>
              </div>
            )}

            <div className="flex w-full items-center justify-around">
              <button
                type="button"
                onClick={() => storageInputRef.current?.click()}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white/12 hover:bg-white/22 transition-colors"
                title="Open device storage"
                aria-label="Open device storage"
              >
                <FolderOpen size={20} />
              </button>

              {mode === 'photo' ? (
                <button
                  type="button"
                  disabled={starting || Boolean(cameraError)}
                  onClick={handleTakePhoto}
                  className="flex h-[70px] w-[70px] items-center justify-center rounded-full border-4 border-white p-1 transition-transform hover:scale-105 active:scale-90 disabled:opacity-40"
                  aria-label="Take photo"
                >
                  <span className="h-full w-full rounded-full bg-white" />
                </button>
              ) : recording ? (
                <button
                  type="button"
                  onClick={stopVideoRecording}
                  className="flex h-[70px] w-[70px] items-center justify-center rounded-full border-4 border-red-400 bg-red-600/30 transition-transform hover:scale-105 active:scale-90"
                  aria-label="Stop recording"
                >
                  <Square size={24} fill="currentColor" className="text-red-400" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={starting || Boolean(cameraError)}
                  onClick={startVideoRecording}
                  className="flex h-[70px] w-[70px] items-center justify-center rounded-full border-4 border-white p-1 transition-transform hover:scale-105 active:scale-90 disabled:opacity-40"
                  aria-label="Start recording video"
                >
                  <span className="h-full w-full rounded-full bg-red-500" />
                </button>
              )}

              <button
                type="button"
                disabled={recording}
                onClick={() => setFacing((f) => (f === 'user' ? 'environment' : 'user'))}
                className="flex h-11 w-11 items-center justify-center rounded-full bg-white/12 hover:bg-white/22 transition-colors disabled:opacity-40"
                title="Switch camera"
                aria-label="Switch camera"
              >
                <SwitchCamera size={20} />
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
