import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Link2,
  MessageSquare,
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  RefreshCw,
  Send,
  Sparkles,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { CallLogItem } from '../../shared/types.ts';
import { formatDuration } from '../lib/format.ts';
import { Avatar } from './Avatar.tsx';

export type VideoFilterId = 'normal' | 'warm' | 'cool' | 'soft' | 'mono';

const VIDEO_FILTERS: Array<{ id: VideoFilterId; label: string; css: string }> = [
  { id: 'normal', label: 'Normal', css: 'none' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.28) saturate(1.25) brightness(1.04)' },
  { id: 'cool', label: 'Cool', css: 'hue-rotate(12deg) saturate(1.05) contrast(1.05)' },
  { id: 'soft', label: 'Soft', css: 'brightness(1.1) contrast(0.94) saturate(1.12)' },
  { id: 'mono', label: 'Mono', css: 'grayscale(1) contrast(1.12)' },
];

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

interface RemotePeer {
  peerId: string;
  name: string;
  stream: MediaStream | null;
  muted: boolean;
  videoOff: boolean;
}

function RemoteVideoTile({
  peer,
  speakerMuted,
  isVideoRoom,
}: {
  peer: RemotePeer;
  speakerMuted: boolean;
  isVideoRoom: boolean;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (ref.current && peer.stream) {
      ref.current.srcObject = peer.stream;
      void ref.current.play().catch(() => {});
    }
  }, [peer.stream]);

  const hasLiveVideo =
    isVideoRoom &&
    !peer.videoOff &&
    Boolean(peer.stream?.getVideoTracks().some((t) => t.enabled && t.readyState === 'live'));

  return (
    <div className="relative flex h-full w-full items-center justify-center overflow-hidden rounded-3xl bg-[#162027] ring-1 ring-white/10">
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={speakerMuted}
        className={`h-full w-full object-cover ${hasLiveVideo ? 'opacity-100' : 'opacity-0 absolute'}`}
      />
      {!hasLiveVideo && (
        <div className="flex flex-col items-center gap-3 text-white">
          <div className="rounded-full p-1 ring-2 ring-[var(--wa-accent)]/60">
            <Avatar jid={peer.peerId} name={peer.name} size="xl" />
          </div>
          <p className="text-base font-semibold">{peer.name}</p>
        </div>
      )}
      <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-xs font-medium text-white">
        {peer.muted && <MicOff size={12} className="text-red-400" />}
        <span className="truncate max-w-[140px]">{peer.name}</span>
      </div>
    </div>
  );
}

interface CallPanelProps {
  roomId: string;
  targetJid?: string;
  targetName: string;
  targetAvatar?: string;
  initialVideo: boolean;
  displayName: string;
  isGuest?: boolean;
  onSendInviteLink?: (url: string) => Promise<void>;
  onClose: () => void;
}

export function CallPanel({
  roomId,
  targetName,
  targetAvatar,
  initialVideo,
  displayName,
  isGuest = false,
  onSendInviteLink,
  onClose,
}: CallPanelProps) {
  const [guestName, setGuestName] = useState(displayName || 'Guest');
  const [joined, setJoined] = useState(!isGuest);
  const [statusText, setStatusText] = useState('Connecting…');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);

  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(!initialVideo);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [filterId, setFilterId] = useState<VideoFilterId>('normal');
  const [showFilters, setShowFilters] = useState(false);
  const [copied, setCopied] = useState(false);
  const [inviteSent, setInviteSent] = useState(false);
  const [remotePeers, setRemotePeers] = useState<Record<string, RemotePeer>>({});

  const localVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const myPeerIdRef = useRef(`p_${Math.random().toString(36).slice(2, 10)}`);

  const safeRoomId = useMemo(
    () => roomId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || 'call_room',
    [roomId]
  );

  const callUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/?call=${encodeURIComponent(safeRoomId)}`;
  }, [safeRoomId]);

  const activeFilterCss = VIDEO_FILTERS.find((f) => f.id === filterId)?.css ?? 'none';
  const peerList = useMemo(() => Object.values(remotePeers), [remotePeers]);

  // Call duration timer once connected to at least 1 peer
  useEffect(() => {
    if (peerList.length === 0) {
      setElapsed(0);
      return;
    }
    const timer = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [peerList.length]);

  const sendSignal = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const cleanupPeer = useCallback((peerId: string) => {
    const pc = pcsRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.close();
      pcsRef.current.delete(peerId);
    }
    setRemotePeers((prev) => {
      if (!prev[peerId]) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  const createPeerConnection = useCallback(
    (peerId: string, name: string): RTCPeerConnection => {
      const existing = pcsRef.current.get(peerId);
      if (existing) return existing;

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcsRef.current.set(peerId, pc);

      setRemotePeers((prev) => ({
        ...prev,
        [peerId]: prev[peerId] ?? {
          peerId,
          name,
          stream: null,
          muted: false,
          videoOff: !initialVideo,
        },
      }));

      const stream = localStreamRef.current;
      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendSignal({
            type: 'rtc:ice',
            targetPeerId: peerId,
            candidate: ev.candidate,
          });
        }
      };

      pc.ontrack = (ev) => {
        const remoteStream = ev.streams[0];
        if (!remoteStream) return;
        setRemotePeers((prev) => ({
          ...prev,
          [peerId]: {
            peerId,
            name: prev[peerId]?.name ?? name,
            stream: remoteStream,
            muted: prev[peerId]?.muted ?? false,
            videoOff: prev[peerId]?.videoOff ?? false,
          },
        }));
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setStatusText('Connected');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupPeer(peerId);
        }
      };

      return pc;
    },
    [cleanupPeer, initialVideo, sendSignal]
  );

  // Acquire media & open /rtc WebSocket once joined
  useEffect(() => {
    if (!joined) return;
    let active = true;
    let pingTimer: number | null = null;

    const start = async () => {
      setErrorText(null);
      setStatusText('Joining call room…');

      if (navigator.mediaDevices?.getUserMedia) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: { echoCancellation: true, noiseSuppression: true },
            video: initialVideo ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } : false,
          });
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = stream;
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = stream;
            void localVideoRef.current.play().catch(() => {});
          }
        } catch {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            if (!active) {
              audioOnly.getTracks().forEach((t) => t.stop());
              return;
            }
            localStreamRef.current = audioOnly;
            setVideoOff(true);
            setErrorText('Camera unavailable — joined with microphone only.');
          } catch {
            setMuted(true);
            setVideoOff(true);
            setErrorText('No camera/mic permission — joined in listen-only mode.');
          }
        }
      }

      if (!active) return;

      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/rtc`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        sendSignal({
          type: 'rtc:join',
          roomId: safeRoomId,
          peerId: myPeerIdRef.current,
          name: (isGuest ? guestName : displayName).trim() || 'Guest',
        });
        pingTimer = window.setInterval(() => {
          sendSignal({ type: 'ping' });
        }, 25000);
      };

      ws.onmessage = async (ev) => {
        if (!active) return;
        try {
          const msg = JSON.parse(String(ev.data)) as {
            type?: string;
            peers?: Array<{ peerId: string; name: string }>;
            peerId?: string;
            fromPeerId?: string;
            name?: string;
            sdp?: RTCSessionDescriptionInit;
            candidate?: RTCIceCandidateInit;
            muted?: boolean;
            videoOff?: boolean;
            error?: string;
          };

          if (msg.type === 'rtc:error') {
            setErrorText(msg.error || 'Could not join call room.');
            return;
          }

          if (msg.type === 'rtc:joined') {
            const others = msg.peers ?? [];
            setStatusText(others.length > 0 ? 'Connecting peer…' : 'Waiting for others to join…');
            for (const other of others) {
              const pc = createPeerConnection(other.peerId, other.name);
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              sendSignal({
                type: 'rtc:offer',
                targetPeerId: other.peerId,
                sdp: offer,
              });
            }
          } else if (msg.type === 'rtc:peer-joined' && msg.peerId) {
            setStatusText('Connecting peer…');
            createPeerConnection(msg.peerId, msg.name || 'Guest');
          } else if (msg.type === 'rtc:offer' && msg.fromPeerId && msg.sdp) {
            const pc = createPeerConnection(msg.fromPeerId, 'Guest');
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal({
              type: 'rtc:answer',
              targetPeerId: msg.fromPeerId,
              sdp: answer,
            });
          } else if (msg.type === 'rtc:answer' && msg.fromPeerId && msg.sdp) {
            const pc = pcsRef.current.get(msg.fromPeerId);
            if (pc) {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            }
          } else if (msg.type === 'rtc:ice' && msg.fromPeerId && msg.candidate) {
            const pc = pcsRef.current.get(msg.fromPeerId);
            if (pc) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
            }
          } else if (msg.type === 'rtc:media-state' && msg.fromPeerId) {
            const pid = msg.fromPeerId;
            setRemotePeers((prev) => {
              const existing = prev[pid];
              if (!existing) return prev;
              return {
                ...prev,
                [pid]: {
                  ...existing,
                  muted: Boolean(msg.muted),
                  videoOff: Boolean(msg.videoOff),
                },
              };
            });
          } else if (msg.type === 'rtc:peer-left' && msg.peerId) {
            cleanupPeer(msg.peerId);
            if (pcsRef.current.size === 0) {
              setStatusText('Waiting for others to join…');
            }
          }
        } catch {
          // ignore malformed signaling frame
        }
      };

      ws.onclose = () => {
        if (active) setStatusText('Reconnecting…');
      };
    };

    void start();

    return () => {
      active = false;
      if (pingTimer) window.clearInterval(pingTimer);
      sendSignal({ type: 'rtc:leave' });
      wsRef.current?.close();
      wsRef.current = null;
      for (const pc of pcsRef.current.values()) {
        pc.close();
      }
      pcsRef.current.clear();
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, safeRoomId]);

  const toggleMic = () => {
    const next = !muted;
    setMuted(next);
    const tracks = localStreamRef.current?.getAudioTracks() ?? [];
    for (const t of tracks) t.enabled = !next;
    sendSignal({ type: 'rtc:media-state', muted: next, videoOff });
  };

  const toggleCamera = async () => {
    const nextOff = !videoOff;
    const stream = localStreamRef.current;
    if (!nextOff && stream && stream.getVideoTracks().length === 0 && navigator.mediaDevices?.getUserMedia) {
      try {
        const vidStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode },
        });
        const vTrack = vidStream.getVideoTracks()[0];
        if (vTrack) {
          stream.addTrack(vTrack);
          for (const pc of pcsRef.current.values()) {
            pc.addTrack(vTrack, stream);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            for (const [peerId, targetPc] of pcsRef.current.entries()) {
              if (targetPc === pc) {
                sendSignal({ type: 'rtc:offer', targetPeerId: peerId, sdp: offer });
              }
            }
          }
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = stream;
            void localVideoRef.current.play().catch(() => {});
          }
        }
      } catch {
        setErrorText('Could not enable camera.');
        return;
      }
    } else if (stream) {
      for (const t of stream.getVideoTracks()) {
        t.enabled = !nextOff;
      }
    }
    setVideoOff(nextOff);
    sendSignal({ type: 'rtc:media-state', muted, videoOff: nextOff });
  };

  const flipCamera = async () => {
    if (!navigator.mediaDevices?.getUserMedia) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const vidStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing },
      });
      const newTrack = vidStream.getVideoTracks()[0];
      if (!newTrack) return;
      const stream = localStreamRef.current;
      if (stream) {
        for (const old of stream.getVideoTracks()) {
          old.stop();
          stream.removeTrack(old);
        }
        stream.addTrack(newTrack);
        for (const pc of pcsRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) await sender.replaceTrack(newTrack);
        }
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      }
      setFacingMode(nextFacing);
    } catch {
      setErrorText('Camera flip not available on this device.');
    }
  };

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(callUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  const handleSendInvite = async () => {
    if (!onSendInviteLink || inviteSent) return;
    await onSendInviteLink(callUrl);
    setInviteSent(true);
    window.setTimeout(() => setInviteSent(false), 3000);
  };

  // Pre-join guest lobby
  if (!joined) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0b141a] p-4 text-white">
        <div className="w-full max-w-md rounded-3xl border border-white/10 bg-[#142027] p-6 text-center shadow-2xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-[var(--wa-accent)]/20 text-[var(--wa-accent)]">
            {initialVideo ? <Video size={30} /> : <Phone size={28} />}
          </div>
          <h2 className="mt-4 text-xl font-bold">Join WhatsApp Call Link</h2>
          <p className="mt-1 text-xs text-white/65">
            Direct browser audio & video call — no WhatsApp login required.
          </p>

          <input
            type="text"
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            placeholder="Your name"
            maxLength={40}
            className="mt-5 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-[var(--wa-accent)]"
          />

          <div className="mt-4 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 rounded-full border border-white/15 py-2.5 text-sm font-semibold text-white/80 hover:bg-white/10"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setJoined(true)}
              className="flex-[1.5] rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] py-2.5 text-sm font-bold text-white"
            >
              Join call
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#0b1014] text-white">
      {/* Top Bar */}
      <header className="relative z-20 flex h-[64px] shrink-0 items-center justify-between px-4 sm:px-6 bg-gradient-to-b from-black/75 to-transparent">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)]/20 text-[var(--wa-accent)]">
            {initialVideo ? <Video size={18} /> : <Phone size={18} />}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">{targetName}</p>
            <p className="text-xs text-white/70 tabular-nums">
              {peerList.length > 0
                ? `${formatDuration(elapsed)} · ${peerList.length + 1} in call`
                : statusText}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="flex items-center gap-1.5 rounded-full bg-white/10 hover:bg-white/20 px-3 py-1.5 text-xs font-semibold transition-colors"
            title="Copy call link"
          >
            {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy link'}</span>
          </button>
          {onSendInviteLink && (
            <button
              type="button"
              onClick={() => void handleSendInvite()}
              className="flex items-center gap-1.5 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-3 py-1.5 text-xs font-bold transition-colors"
            >
              {inviteSent ? <Check size={14} /> : <Send size={13} />}
              <span>{inviteSent ? 'Invite sent' : 'Send invite'}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Call Stage */}
      <div className="relative flex-1 min-h-0 p-3 sm:p-5">
        {peerList.length === 0 ? (
          <div className="flex h-full w-full flex-col items-center justify-center rounded-3xl bg-gradient-to-b from-[#132026] via-[#0e171c] to-[#0b1014] px-6 text-center ring-1 ring-white/10">
            <div className="relative mb-5">
              <div className="absolute -inset-4 rounded-full bg-[var(--wa-accent)]/15 animate-ping" />
              <Avatar jid={safeRoomId} name={targetName} url={targetAvatar} size="xl" />
            </div>
            <h2 className="text-2xl font-bold">{targetName}</h2>
            <p className="mt-1.5 text-sm text-white/75">{statusText}</p>

            {/* Shareable Call Link Card */}
            <div className="mt-7 w-full max-w-md rounded-2xl border border-white/12 bg-black/35 p-4 text-left">
              <div className="flex items-center gap-2 text-xs font-bold text-[var(--wa-accent)] mb-2">
                <Link2 size={14} />
                <span>Live Call Link</span>
              </div>
              <div className="flex items-center gap-2 rounded-xl bg-white/5 px-3 py-2 border border-white/10">
                <span className="min-w-0 flex-1 truncate font-mono text-xs text-white/85">
                  {callUrl}
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="shrink-0 rounded-lg bg-white/15 hover:bg-white/25 px-2.5 py-1 text-[11px] font-semibold"
                >
                  {copied ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <p className="mt-2.5 text-[11.5px] leading-relaxed text-white/60">
                Share this link so the other person can join live audio & video right in their browser. (Direct mobile WhatsApp VoIP calls aren&apos;t bridged over Web.)
              </p>
              {onSendInviteLink && (
                <button
                  type="button"
                  onClick={() => void handleSendInvite()}
                  className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] py-2 text-xs font-bold text-white"
                >
                  {inviteSent ? <Check size={14} /> : <Send size={13} />}
                  <span>{inviteSent ? 'Sent to WhatsApp chat!' : 'Send call invite in chat'}</span>
                </button>
              )}
            </div>

            {errorText && (
              <p className="mt-4 rounded-xl bg-amber-500/15 px-4 py-2 text-xs font-medium text-amber-200">
                {errorText}
              </p>
            )}
          </div>
        ) : (
          <div
            className={`grid h-full w-full gap-3 ${
              peerList.length === 1
                ? 'grid-cols-1'
                : peerList.length === 2
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-2 grid-rows-2'
            }`}
          >
            {peerList.map((peer) => (
              <RemoteVideoTile
                key={peer.peerId}
                peer={peer}
                speakerMuted={speakerMuted}
                isVideoRoom={initialVideo || !peer.videoOff}
              />
            ))}
          </div>
        )}

        {/* Local Self-View PiP */}
        <div className="absolute bottom-6 right-6 z-20 h-36 w-26 sm:h-44 sm:w-32 overflow-hidden rounded-2xl bg-[#162027] ring-2 ring-white/25 shadow-2xl">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            style={{ filter: activeFilterCss }}
            className={`h-full w-full object-cover ${facingMode === 'user' ? '-scale-x-100' : ''} ${
              videoOff ? 'opacity-0' : 'opacity-100'
            }`}
          />
          {videoOff && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-white/75">
              <VideoOff size={20} />
              <span className="text-[10px] font-semibold">Camera off</span>
            </div>
          )}
          <span className="absolute bottom-1.5 left-2 rounded-full bg-black/55 px-2 py-0.5 text-[10px] font-semibold text-white">
            You
          </span>
        </div>

        {/* Video Filters Popover */}
        {showFilters && (
          <div className="absolute bottom-6 left-1/2 z-30 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/80 border border-white/15 px-3 py-2 shadow-2xl">
            {VIDEO_FILTERS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setFilterId(f.id)}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors ${
                  filterId === f.id
                    ? 'bg-[var(--wa-accent)] text-white'
                    : 'text-white/80 hover:bg-white/15'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Bottom Controls Bar */}
      <footer className="relative z-20 flex shrink-0 items-center justify-center gap-3 sm:gap-4 px-4 pb-6 pt-3 bg-gradient-to-t from-black/85 to-transparent">
        <button
          type="button"
          onClick={toggleMic}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
            muted ? 'bg-white text-zinc-900' : 'bg-white/15 hover:bg-white/25 text-white'
          }`}
          title={muted ? 'Unmute mic' : 'Mute mic'}
        >
          {muted ? <MicOff size={20} /> : <Mic size={20} />}
        </button>

        <button
          type="button"
          onClick={() => void toggleCamera()}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
            videoOff ? 'bg-white text-zinc-900' : 'bg-white/15 hover:bg-white/25 text-white'
          }`}
          title={videoOff ? 'Turn camera on' : 'Turn camera off'}
        >
          {videoOff ? <VideoOff size={20} /> : <Video size={20} />}
        </button>

        {!videoOff && (
          <>
            <button
              type="button"
              onClick={() => void flipCamera()}
              className="flex h-12 w-12 items-center justify-center rounded-full bg-white/15 hover:bg-white/25 text-white transition-colors"
              title="Flip camera"
            >
              <RefreshCw size={19} />
            </button>
            <button
              type="button"
              onClick={() => setShowFilters((s) => !s)}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                showFilters || filterId !== 'normal'
                  ? 'bg-[var(--wa-accent)] text-white'
                  : 'bg-white/15 hover:bg-white/25 text-white'
              }`}
              title="Video filters"
            >
              <Sparkles size={19} />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => setSpeakerMuted((s) => !s)}
          className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
            speakerMuted ? 'bg-white text-zinc-900' : 'bg-white/15 hover:bg-white/25 text-white'
          }`}
          title={speakerMuted ? 'Unmute speaker' : 'Mute speaker'}
        >
          {speakerMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
        </button>

        <button
          type="button"
          onClick={onClose}
          className="flex h-12 w-14 items-center justify-center rounded-full bg-red-600 hover:bg-red-700 text-white shadow-lg transition-colors"
          title="End call"
        >
          <PhoneOff size={21} />
        </button>
      </footer>

      {peerList.length > 0 && (
        <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 flex items-center gap-1.5 rounded-full bg-black/50 px-3 py-1 text-[11px] text-white/80">
          <Users size={12} />
          <span>{peerList.length + 1} connected live</span>
        </div>
      )}
    </div>
  );
}

interface IncomingCallBannerProps {
  call: CallLogItem;
  onDecline: () => Promise<void>;
  onMessage: () => void;
  onDismiss: () => void;
}

export function IncomingCallBanner({
  call,
  onDecline,
  onMessage,
  onDismiss,
}: IncomingCallBannerProps) {
  useEffect(() => {
    let ctx: AudioContext | null = null;
    let ringTimer: number | null = null;

    const ringOnce = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        ctx = ctx ?? new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, ctx.currentTime);
        osc.frequency.setValueAtTime(660, ctx.currentTime + 0.2);
        gain.gain.setValueAtTime(0.05, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.55);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.56);
      } catch {
        // ignore autoplay restrictions
      }
    };

    ringOnce();
    ringTimer = window.setInterval(ringOnce, 2200);
    return () => {
      if (ringTimer) window.clearInterval(ringTimer);
      void ctx?.close().catch(() => {});
    };
  }, [call.id]);

  return (
    <div className="fixed top-4 left-1/2 z-50 w-[92vw] max-w-sm -translate-x-1/2 rounded-2xl border border-white/15 bg-[#111b21] p-4 text-white shadow-2xl">
      <div className="flex items-center gap-3">
        <div className="relative">
          <span className="absolute -inset-1 rounded-full bg-[var(--wa-accent)]/40 animate-ping" />
          <Avatar jid={call.chatJid} name={call.callerName} size="md" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">{call.callerName}</p>
          <p className="flex items-center gap-1.5 text-xs text-[var(--wa-accent)]">
            {call.isVideo ? <Video size={13} /> : <Phone size={13} />}
            <span>Incoming WhatsApp {call.isVideo ? 'video' : 'voice'} call…</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/10"
          aria-label="Dismiss"
        >
          <X size={16} />
        </button>
      </div>
      <div className="mt-3.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => void onDecline()}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-red-600 hover:bg-red-700 py-2 text-xs font-bold text-white"
        >
          <PhoneOff size={14} />
          <span>Decline</span>
        </button>
        <button
          type="button"
          onClick={onMessage}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white/12 hover:bg-white/20 py-2 text-xs font-semibold text-white"
        >
          <MessageSquare size={14} />
          <span>Message</span>
        </button>
      </div>
    </div>
  );
}
