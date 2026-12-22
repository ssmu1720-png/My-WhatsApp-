import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Circle,
  Copy,
  Hand,
  Link2,
  Maximize2,
  MessageSquare,
  Mic,
  MicOff,
  Minimize2,
  MonitorUp,
  MoreHorizontal,
  Phone,
  PhoneOff,
  PictureInPicture2,
  Pin,
  RefreshCw,
  Send,
  Settings2,
  Smile,
  Sparkles,
  Square,
  Users,
  Video,
  VideoOff,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { CallLogItem } from '../../shared/types.ts';
import { formatDuration, formatTime } from '../lib/format.ts';
import {
  playMessageTone,
  startRingtone,
  stopRingtone,
  type RingtoneId,
} from '../lib/sounds.ts';
import { Avatar } from './Avatar.tsx';

export type VideoFilterId = 'normal' | 'warm' | 'cool' | 'soft' | 'mono';

const VIDEO_FILTERS: Array<{ id: VideoFilterId; label: string; css: string }> = [
  { id: 'normal', label: 'Normal', css: 'none' },
  { id: 'warm', label: 'Warm', css: 'sepia(0.28) saturate(1.25) brightness(1.04)' },
  { id: 'cool', label: 'Cool', css: 'hue-rotate(12deg) saturate(1.05) contrast(1.05)' },
  { id: 'soft', label: 'Soft', css: 'brightness(1.1) contrast(0.94) saturate(1.12)' },
  { id: 'mono', label: 'Mono', css: 'grayscale(1) contrast(1.12)' },
];

const CALL_REACTIONS = ['👍', '❤️', '😂', '👏', '🎉', '🔥'];

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
};

interface RemotePeer {
  peerId: string;
  name: string;
  stream: MediaStream | null;
  muted: boolean;
  videoOff: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  speaking: boolean;
  connectionState: RTCPeerConnectionState;
}

interface CallChatMessage {
  id: string;
  fromPeerId: string;
  name: string;
  text: string;
  timestamp: number;
  mine: boolean;
}

interface FloatingReaction {
  id: string;
  emoji: string;
  name: string;
  leftPct: number;
}

function RemoteVideoTile({
  peer,
  speakerMuted,
  sinkId,
  pinned,
  onTogglePin,
}: {
  peer: RemotePeer;
  speakerMuted: boolean;
  sinkId: string;
  pinned: boolean;
  onTogglePin: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !peer.stream) return;
    if (el.srcObject !== peer.stream) {
      el.srcObject = peer.stream;
    }
    void el.play().catch(() => {});
    if (sinkId && 'setSinkId' in el) {
      const withSink = el as HTMLVideoElement & { setSinkId: (id: string) => Promise<void> };
      void withSink.setSinkId(sinkId).catch(() => {});
    }
  }, [peer.stream, sinkId, peer.videoOff, peer.screenSharing]);

  const videoTracks = peer.stream?.getVideoTracks() ?? [];
  const hasLiveVideo =
    (peer.screenSharing || !peer.videoOff) &&
    videoTracks.some((t) => t.enabled && t.readyState !== 'ended');

  const requestPip = async () => {
    try {
      if (ref.current && document.pictureInPictureEnabled && !document.pictureInPictureElement) {
        await ref.current.requestPictureInPicture();
      } else if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      }
    } catch {
      // ignore PiP unsupported errors
    }
  };

  return (
    <div
      className={`group relative flex h-full w-full items-center justify-center overflow-hidden rounded-3xl bg-[#162027] transition-all duration-200 ${
        peer.speaking && !peer.muted
          ? 'ring-2 ring-[var(--wa-accent)] shadow-[0_0_24px_rgba(29,170,97,0.35)]'
          : 'ring-1 ring-white/10'
      }`}
    >
      <video
        ref={ref}
        autoPlay
        playsInline
        muted={speakerMuted}
        className={`h-full w-full ${
          peer.screenSharing ? 'object-contain bg-black' : 'object-cover'
        } ${hasLiveVideo ? 'opacity-100' : 'opacity-0 absolute pointer-events-none'}`}
      />
      {!hasLiveVideo && (
        <div className="flex flex-col items-center gap-3 text-white px-4">
          <div
            className={`rounded-full p-1.5 transition-all ${
              peer.speaking && !peer.muted
                ? 'ring-4 ring-[var(--wa-accent)]/70 scale-105'
                : 'ring-2 ring-white/15'
            }`}
          >
            <Avatar jid={peer.peerId} name={peer.name} size="xl" />
          </div>
          <p className="text-base font-semibold">{peer.name}</p>
          <span className="text-xs text-white/55">
            {peer.connectionState === 'connected'
              ? peer.videoOff
                ? 'Voice only'
                : 'Audio connected'
              : 'Connecting…'}
          </span>
        </div>
      )}

      {/* Top badges */}
      <div className="absolute left-3 top-3 flex items-center gap-2">
        {peer.screenSharing && (
          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--wa-accent)]/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow">
            <MonitorUp size={12} />
            <span>Presenting</span>
          </span>
        )}
        {peer.handRaised && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-black shadow">
            <Hand size={12} />
            <span>Hand raised</span>
          </span>
        )}
      </div>

      {/* Hover pin / PiP controls */}
      <div className="absolute right-3 top-3 flex items-center gap-1.5 opacity-0 transition-opacity group-hover:opacity-100">
        {hasLiveVideo && (
          <button
            type="button"
            onClick={() => void requestPip()}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
            title="Picture in Picture"
          >
            <PictureInPicture2 size={14} />
          </button>
        )}
        <button
          type="button"
          onClick={onTogglePin}
          className={`flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
            pinned ? 'bg-[var(--wa-accent)] text-white' : 'bg-black/60 text-white hover:bg-black/80'
          }`}
          title={pinned ? 'Unpin participant' : 'Pin participant'}
        >
          <Pin size={14} />
        </button>
      </div>

      {/* Bottom name pill */}
      <div className="absolute bottom-3 left-3 flex items-center gap-1.5 rounded-full bg-black/60 backdrop-blur-sm px-3 py-1 text-xs font-medium text-white">
        {peer.muted ? (
          <MicOff size={12} className="text-red-400" />
        ) : peer.speaking ? (
          <span className="h-2 w-2 rounded-full bg-[var(--wa-accent)] animate-pulse" />
        ) : null}
        <span className="max-w-[160px] truncate">{peer.name}</span>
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
  const [screenSharing, setScreenSharing] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [speakerMuted, setSpeakerMuted] = useState(false);
  const [facingMode, setFacingMode] = useState<'user' | 'environment'>('user');
  const [mirrorSelf, setMirrorSelf] = useState(true);
  const [filterId, setFilterId] = useState<VideoFilterId>('normal');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [pinnedPeerId, setPinnedPeerId] = useState<string | null>(null);
  const [networkQuality, setNetworkQuality] = useState<'good' | 'fair' | 'poor'>('good');
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [selfSpeaking, setSelfSpeaking] = useState(false);

  const [showFilters, setShowFilters] = useState(false);
  const [showReactions, setShowReactions] = useState(false);
  const [showChat, setShowChat] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  const [chatMessages, setChatMessages] = useState<CallChatMessage[]>([]);
  const [chatDraft, setChatDraft] = useState('');
  const [unreadChatCount, setUnreadChatCount] = useState(0);
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);

  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);
  const [audioOutputs, setAudioOutputs] = useState<MediaDeviceInfo[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedCamId, setSelectedCamId] = useState('');
  const [selectedSinkId, setSelectedSinkId] = useState('');

  const [copied, setCopied] = useState(false);
  const [inviteSent, setInviteSent] = useState(false);
  const [remotePeers, setRemotePeers] = useState<Record<string, RemotePeer>>({});

  const rootRef = useRef<HTMLDivElement>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const savedCameraTrackRef = useRef<MediaStreamTrack | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const showChatRef = useRef(showChat);
  const mediaStateRef = useRef({ muted: false, videoOff: !initialVideo, screenSharing: false, handRaised: false });
  const myPeerIdRef = useRef(`p_${Math.random().toString(36).slice(2, 10)}`);

  showChatRef.current = showChat;
  mediaStateRef.current = { muted, videoOff, screenSharing, handRaised };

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

  // Helper to show a floating emoji reaction
  const pushReaction = useCallback((emoji: string, name: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const leftPct = 20 + Math.random() * 60;
    setReactions((prev) => [...prev.slice(-8), { id, emoji, name, leftPct }]);
    window.setTimeout(() => {
      setReactions((prev) => prev.filter((r) => r.id !== id));
    }, 3200);
  }, []);

  // Load available devices
  const refreshDevices = useCallback(async () => {
    try {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      const list = await navigator.mediaDevices.enumerateDevices();
      setAudioInputs(list.filter((d) => d.kind === 'audioinput'));
      setVideoInputs(list.filter((d) => d.kind === 'videoinput'));
      setAudioOutputs(list.filter((d) => d.kind === 'audiooutput'));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (joined) void refreshDevices();
  }, [joined, refreshDevices]);

  // Duration timer
  useEffect(() => {
    if (peerList.length === 0) {
      setElapsed(0);
      return;
    }
    const timer = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(timer);
  }, [peerList.length]);

  // Recording timer
  useEffect(() => {
    if (!recording) {
      setRecordSeconds(0);
      return;
    }
    const t = window.setInterval(() => setRecordSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [recording]);

  // Fullscreen listener
  useEffect(() => {
    const onFs = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFs);
    return () => document.removeEventListener('fullscreenchange', onFs);
  }, []);

  // Audio activity detection for local mic (simple lightweight interval, single AudioContext)
  useEffect(() => {
    if (!joined || muted || !localStreamRef.current) {
      setSelfSpeaking(false);
      return;
    }
    let ctx: AudioContext | null = null;
    let rafTimer: number | null = null;
    try {
      const tracks = localStreamRef.current.getAudioTracks();
      if (tracks.length === 0) return;
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(new MediaStream([tracks[0]]));
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      rafTimer = window.setInterval(() => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i++) sum += data[i];
        const avg = sum / data.length;
        setSelfSpeaking(avg > 20);
      }, 220);
    } catch {
      // ignore analyser errors
    }
    return () => {
      if (rafTimer) window.clearInterval(rafTimer);
      void ctx?.close().catch(() => {});
    };
  }, [joined, muted, selectedMicId, peerList.length]);

  // Network quality monitor via getStats()
  useEffect(() => {
    if (peerList.length === 0) {
      setNetworkQuality('good');
      return;
    }
    const timer = window.setInterval(async () => {
      const firstPc = pcsRef.current.values().next().value as RTCPeerConnection | undefined;
      if (!firstPc) return;
      try {
        const stats = await firstPc.getStats();
        let rtt = 0;
        let packetsLost = 0;
        stats.forEach((report) => {
          if (report.type === 'candidate-pair' && report.state === 'succeeded' && report.currentRoundTripTime) {
            rtt = Number(report.currentRoundTripTime) * 1000;
          }
          if (report.type === 'inbound-rtp' && typeof report.packetsLost === 'number') {
            packetsLost += report.packetsLost;
          }
        });
        if (rtt > 350 || packetsLost > 40) setNetworkQuality('poor');
        else if (rtt > 160 || packetsLost > 10) setNetworkQuality('fair');
        else setNetworkQuality('good');
      } catch {
        // ignore
      }
    }, 4000);
    return () => window.clearInterval(timer);
  }, [peerList.length]);

  const sendSignal = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const broadcastMediaState = useCallback(
    (patch?: Partial<typeof mediaStateRef.current>) => {
      const next = { ...mediaStateRef.current, ...patch };
      sendSignal({ type: 'rtc:media-state', ...next });
    },
    [sendSignal]
  );

  const cleanupPeer = useCallback((peerId: string) => {
    const pc = pcsRef.current.get(peerId);
    if (pc) {
      pc.onicecandidate = null;
      pc.ontrack = null;
      pc.onconnectionstatechange = null;
      pc.oniceconnectionstatechange = null;
      pc.close();
      pcsRef.current.delete(peerId);
    }
    pendingIceRef.current.delete(peerId);
    remoteStreamsRef.current.delete(peerId);
    setPinnedPeerId((curr) => (curr === peerId ? null : curr));
    setRemotePeers((prev) => {
      if (!prev[peerId]) return prev;
      const next = { ...prev };
      delete next[peerId];
      return next;
    });
  }, []);

  const flushIceQueue = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(peerId);
    if (!queued || queued.length === 0) return;
    pendingIceRef.current.delete(peerId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // ignore stale candidate
      }
    }
  }, []);

  const attachTracksToPc = useCallback((pc: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const screenTrack = screenStreamRef.current?.getVideoTracks()[0];
    const audioTrack = stream.getAudioTracks()[0];
    const camTrack = stream.getVideoTracks()[0];
    if (audioTrack) pc.addTrack(audioTrack, stream);
    if (screenTrack) {
      pc.addTrack(screenTrack, screenStreamRef.current!);
    } else if (camTrack) {
      pc.addTrack(camTrack, stream);
    }
  }, []);

  const createPeerConnection = useCallback(
    (peerId: string, name: string): RTCPeerConnection => {
      const existing = pcsRef.current.get(peerId);
      if (existing) {
        if (name && name !== 'Guest') {
          setRemotePeers((prev) =>
            prev[peerId] ? { ...prev, [peerId]: { ...prev[peerId], name } } : prev
          );
        }
        return existing;
      }

      const pc = new RTCPeerConnection(ICE_SERVERS);
      pcsRef.current.set(peerId, pc);

      setRemotePeers((prev) => ({
        ...prev,
        [peerId]: prev[peerId] ?? {
          peerId,
          name: name || 'Participant',
          stream: null,
          muted: false,
          videoOff: !initialVideo,
          screenSharing: false,
          handRaised: false,
          speaking: false,
          connectionState: 'connecting',
        },
      }));

      attachTracksToPc(pc);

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
        let merged = remoteStreamsRef.current.get(peerId);
        if (!merged) {
          merged = ev.streams[0] ? ev.streams[0] : new MediaStream();
          remoteStreamsRef.current.set(peerId, merged);
        }
        if (!merged.getTracks().some((t) => t.id === ev.track.id)) {
          merged.addTrack(ev.track);
        }
        const clone = new MediaStream(merged.getTracks());
        remoteStreamsRef.current.set(peerId, clone);
        setRemotePeers((prev) => ({
          ...prev,
          [peerId]: {
            peerId,
            name: prev[peerId]?.name ?? (name || 'Participant'),
            stream: clone,
            muted: prev[peerId]?.muted ?? false,
            videoOff:
              ev.track.kind === 'video' ? false : prev[peerId]?.videoOff ?? !initialVideo,
            screenSharing: prev[peerId]?.screenSharing ?? false,
            handRaised: prev[peerId]?.handRaised ?? false,
            speaking: prev[peerId]?.speaking ?? false,
            connectionState: pc.connectionState,
          },
        }));
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed' && typeof pc.restartIce === 'function') {
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        }
      };

      pc.onconnectionstatechange = () => {
        setRemotePeers((prev) =>
          prev[peerId]
            ? { ...prev, [peerId]: { ...prev[peerId], connectionState: pc.connectionState } }
            : prev
        );
        if (pc.connectionState === 'connected') {
          setStatusText('Connected');
          broadcastMediaState();
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          cleanupPeer(peerId);
        }
      };

      return pc;
    },
    [attachTracksToPc, broadcastMediaState, cleanupPeer, initialVideo, sendSignal]
  );

  // Acquire media & connect signaling socket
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
            audio: {
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: true,
            },
            video: initialVideo
              ? { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }
              : false,
          });
          if (!active) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = stream;
          const vTrack = stream.getVideoTracks()[0];
          if (vTrack) savedCameraTrackRef.current = vTrack;
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = stream;
            void localVideoRef.current.play().catch(() => {});
          }
          void refreshDevices();
        } catch {
          try {
            const audioOnly = await navigator.mediaDevices.getUserMedia({
              audio: { echoCancellation: true, noiseSuppression: true },
              video: false,
            });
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
            setErrorText('Microphone/camera permission denied — joined in listen-only mode.');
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
            screenSharing?: boolean;
            handRaised?: boolean;
            text?: string;
            emoji?: string;
            id?: string;
            timestamp?: number;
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
            playMessageTone('pop', 45, true);
            createPeerConnection(msg.peerId, msg.name || 'Participant');
          } else if (msg.type === 'rtc:offer' && msg.fromPeerId && msg.sdp) {
            const pc = createPeerConnection(msg.fromPeerId, msg.name || 'Participant');
            // Polite-peer glare handling so mid-call camera/screen-share renegotiation never fails
            if (pc.signalingState !== 'stable') {
              await Promise.all([
                pc.setLocalDescription({ type: 'rollback' }).catch(() => {}),
                pc.setRemoteDescription(new RTCSessionDescription(msg.sdp)),
              ]);
            } else {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            }
            await flushIceQueue(msg.fromPeerId, pc);
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal({
              type: 'rtc:answer',
              targetPeerId: msg.fromPeerId,
              sdp: answer,
            });
          } else if (msg.type === 'rtc:answer' && msg.fromPeerId && msg.sdp) {
            const pc = pcsRef.current.get(msg.fromPeerId);
            if (pc && pc.signalingState === 'have-local-offer') {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              await flushIceQueue(msg.fromPeerId, pc);
            }
          } else if (msg.type === 'rtc:ice' && msg.fromPeerId && msg.candidate) {
            const pc = pcsRef.current.get(msg.fromPeerId);
            if (pc && pc.remoteDescription && pc.remoteDescription.type) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
            } else {
              const q = pendingIceRef.current.get(msg.fromPeerId) ?? [];
              q.push(msg.candidate);
              pendingIceRef.current.set(msg.fromPeerId, q.slice(-60));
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
                  screenSharing: Boolean(msg.screenSharing),
                  handRaised: Boolean(msg.handRaised),
                },
              };
            });
          } else if (msg.type === 'rtc:chat' && msg.fromPeerId && msg.text) {
            setChatMessages((prev) => [
              ...prev,
              {
                id: msg.id || `${Date.now()}`,
                fromPeerId: msg.fromPeerId!,
                name: msg.name || 'Participant',
                text: msg.text!,
                timestamp: msg.timestamp || Date.now(),
                mine: false,
              },
            ]);
            if (!showChatRef.current) {
              setUnreadChatCount((n) => n + 1);
            }
          } else if (msg.type === 'rtc:reaction' && msg.emoji) {
            pushReaction(msg.emoji, msg.name || 'Participant');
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
      try {
        recorderRef.current?.stop();
      } catch {
        // ignore
      }
      sendSignal({ type: 'rtc:leave' });
      wsRef.current?.close();
      wsRef.current = null;
      for (const pc of pcsRef.current.values()) {
        pc.close();
      }
      pcsRef.current.clear();
      pendingIceRef.current.clear();
      remoteStreamsRef.current.clear();
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      localStreamRef.current?.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      savedCameraTrackRef.current?.stop();
      savedCameraTrackRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joined, safeRoomId]);

  const renegotiateAll = useCallback(async () => {
    for (const [peerId, pc] of pcsRef.current.entries()) {
      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSignal({ type: 'rtc:offer', targetPeerId: peerId, sdp: offer });
      } catch {
        // ignore transient state
      }
    }
  }, [sendSignal]);

  const replaceVideoTrackOnAll = useCallback(
    async (newTrack: MediaStreamTrack | null, targetStream?: MediaStream) => {
      let needsNegotiation = false;
      for (const pc of pcsRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender && newTrack) {
          await sender.replaceTrack(newTrack).catch(() => {});
        } else if (!sender && newTrack && targetStream) {
          pc.addTrack(newTrack, targetStream);
          needsNegotiation = true;
        }
      }
      if (needsNegotiation) {
        await renegotiateAll();
      }
    },
    [renegotiateAll]
  );

  const toggleMic = () => {
    const next = !muted;
    setMuted(next);
    const tracks = localStreamRef.current?.getAudioTracks() ?? [];
    for (const t of tracks) t.enabled = !next;
    broadcastMediaState({ muted: next });
  };

  const stopScreenShare = useCallback(async () => {
    const screen = screenStreamRef.current;
    screenStreamRef.current = null;
    if (screen) {
      screen.getTracks().forEach((t) => {
        t.onended = null;
        t.stop();
      });
    }
    const camTrack = savedCameraTrackRef.current;
    const localStream = localStreamRef.current;
    if (camTrack && localStream) {
      camTrack.enabled = !videoOff;
      await replaceVideoTrackOnAll(camTrack, localStream);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStream;
      }
    } else if (localStream && localVideoRef.current) {
      localVideoRef.current.srcObject = localStream;
    }
    setScreenSharing(false);
    broadcastMediaState({ screenSharing: false, videoOff });
  }, [broadcastMediaState, replaceVideoTrackOnAll, videoOff]);

  const toggleScreenShare = async () => {
    if (screenSharing) {
      await stopScreenShare();
      return;
    }
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setErrorText('Screen sharing is not supported in this browser.');
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 60 } },
        audio: true,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) {
        displayStream.getTracks().forEach((t) => t.stop());
        return;
      }
      screenStreamRef.current = displayStream;
      setScreenSharing(true);
      setErrorText(null);

      // Show screen preview in self-view PiP
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = displayStream;
        void localVideoRef.current.play().catch(() => {});
      }

      await replaceVideoTrackOnAll(screenTrack, displayStream);
      broadcastMediaState({ screenSharing: true, videoOff: false });

      screenTrack.onended = () => {
        void stopScreenShare();
      };
    } catch {
      // user cancelled browser share picker
    }
  };

  const toggleCamera = async () => {
    const nextOff = !videoOff;
    const stream = localStreamRef.current;
    if (!nextOff && !screenSharing && stream && stream.getVideoTracks().length === 0 && navigator.mediaDevices?.getUserMedia) {
      try {
        const vidStream = await navigator.mediaDevices.getUserMedia({
          video: selectedCamId
            ? { deviceId: { exact: selectedCamId }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } },
        });
        const vTrack = vidStream.getVideoTracks()[0];
        if (vTrack) {
          savedCameraTrackRef.current = vTrack;
          stream.addTrack(vTrack);
          await replaceVideoTrackOnAll(vTrack, stream);
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = stream;
            void localVideoRef.current.play().catch(() => {});
          }
          void refreshDevices();
        }
      } catch {
        setErrorText('Could not access camera.');
        return;
      }
    } else if (stream) {
      for (const t of stream.getVideoTracks()) {
        t.enabled = !nextOff;
      }
    }
    setVideoOff(nextOff);
    broadcastMediaState({ videoOff: nextOff });
  };

  const flipCamera = async () => {
    if (screenSharing || !navigator.mediaDevices?.getUserMedia) return;
    const nextFacing = facingMode === 'user' ? 'environment' : 'user';
    try {
      const vidStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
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
        savedCameraTrackRef.current = newTrack;
        await replaceVideoTrackOnAll(newTrack, stream);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
      }
      setFacingMode(nextFacing);
    } catch {
      setErrorText('Camera flip not available on this device.');
    }
  };

  const switchMicDevice = async (deviceId: string) => {
    setSelectedMicId(deviceId);
    if (!navigator.mediaDevices?.getUserMedia || !localStreamRef.current) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true },
      });
      const newTrack = s.getAudioTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = !muted;
      for (const old of localStreamRef.current.getAudioTracks()) {
        old.stop();
        localStreamRef.current.removeTrack(old);
      }
      localStreamRef.current.addTrack(newTrack);
      for (const pc of pcsRef.current.values()) {
        const sender = pc.getSenders().find((sd) => sd.track?.kind === 'audio');
        if (sender) await sender.replaceTrack(newTrack).catch(() => {});
      }
    } catch {
      setErrorText('Failed to switch microphone.');
    }
  };

  const switchCamDevice = async (deviceId: string) => {
    setSelectedCamId(deviceId);
    if (screenSharing || !navigator.mediaDevices?.getUserMedia || !localStreamRef.current) return;
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        video: { deviceId: { exact: deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      const newTrack = s.getVideoTracks()[0];
      if (!newTrack) return;
      newTrack.enabled = !videoOff;
      savedCameraTrackRef.current = newTrack;
      for (const old of localStreamRef.current.getVideoTracks()) {
        old.stop();
        localStreamRef.current.removeTrack(old);
      }
      localStreamRef.current.addTrack(newTrack);
      await replaceVideoTrackOnAll(newTrack, localStreamRef.current);
      if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
    } catch {
      setErrorText('Failed to switch camera.');
    }
  };

  const toggleHandRaise = () => {
    const next = !handRaised;
    setHandRaised(next);
    broadcastMediaState({ handRaised: next });
  };

  const toggleFullscreen = async () => {
    try {
      if (!document.fullscreenElement && rootRef.current) {
        await rootRef.current.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // ignore
    }
  };

  const toggleRecording = () => {
    if (recording) {
      try {
        recorderRef.current?.stop();
      } catch {
        // ignore
      }
      setRecording(false);
      return;
    }
    const sourceStream = screenStreamRef.current || localStreamRef.current;
    if (!sourceStream || typeof MediaRecorder === 'undefined') {
      setErrorText('Recording is not supported in this browser.');
      return;
    }
    try {
      const tracks = [
        ...(sourceStream.getVideoTracks() ?? []),
        ...(localStreamRef.current?.getAudioTracks() ?? []),
      ];
      const recStream = new MediaStream(tracks);
      const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
        ? 'video/webm;codecs=vp9,opus'
        : MediaRecorder.isTypeSupported('video/webm')
          ? 'video/webm'
          : 'audio/webm';
      const rec = new MediaRecorder(recStream, { mimeType: mime });
      recordedChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        if (recordedChunksRef.current.length === 0) return;
        const blob = new Blob(recordedChunksRef.current, { type: mime });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `chatdesk-call-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.webm`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 3000);
      };
      rec.start(1000);
      recorderRef.current = rec;
      setRecording(true);
    } catch {
      setErrorText('Could not start call recording.');
    }
  };

  const sendCallReaction = (emoji: string) => {
    const name = (isGuest ? guestName : displayName).trim() || 'You';
    pushReaction(emoji, name);
    sendSignal({ type: 'rtc:reaction', emoji });
    setShowReactions(false);
  };

  const sendCallChat = () => {
    const text = chatDraft.trim();
    if (!text) return;
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const name = (isGuest ? guestName : displayName).trim() || 'You';
    setChatMessages((prev) => [
      ...prev,
      { id, fromPeerId: myPeerIdRef.current, name, text, timestamp: Date.now(), mine: true },
    ]);
    sendSignal({ type: 'rtc:chat', id, text });
    setChatDraft('');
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

  const pinnedPeer = pinnedPeerId ? remotePeers[pinnedPeerId] ?? null : null;
  const sidePeers = pinnedPeer ? peerList.filter((p) => p.peerId !== pinnedPeer.peerId) : [];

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
            Live voice, video, screen sharing & in-call chat directly in your browser.
          </p>

          <input
            type="text"
            value={guestName}
            onChange={(e) => setGuestName(e.target.value)}
            placeholder="Your name"
            maxLength={40}
            className="mt-5 w-full rounded-xl border border-white/15 bg-black/30 px-4 py-3 text-sm text-white placeholder:text-white/45 focus:border-[var(--wa-accent)] focus:outline-none"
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
              className="flex-[1.5] rounded-full bg-[var(--wa-accent)] py-2.5 text-sm font-bold text-white hover:bg-[var(--wa-accent-hover)]"
            >
              Join call
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div ref={rootRef} className="fixed inset-0 z-50 flex flex-col bg-[#0b1014] text-white">
      {/* Top Bar */}
      <header className="relative z-20 flex h-[64px] shrink-0 items-center justify-between bg-gradient-to-b from-black/80 to-transparent px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--wa-accent)]/20 text-[var(--wa-accent)]">
            {screenSharing ? (
              <MonitorUp size={18} />
            ) : initialVideo ? (
              <Video size={18} />
            ) : (
              <Phone size={18} />
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate text-sm font-bold">{targetName}</p>
            <div className="flex items-center gap-2 text-xs tabular-nums text-white/70">
              <span>
                {peerList.length > 0
                  ? `${formatDuration(elapsed)} · ${peerList.length + 1} in call`
                  : statusText}
              </span>
              {peerList.length > 0 && (
                <span
                  className={`inline-flex items-center gap-1 ${
                    networkQuality === 'good'
                      ? 'text-emerald-400'
                      : networkQuality === 'fair'
                        ? 'text-amber-400'
                        : 'text-red-400'
                  }`}
                  title={`Connection: ${networkQuality}`}
                >
                  {networkQuality === 'poor' ? <WifiOff size={12} /> : <Wifi size={12} />}
                </span>
              )}
              {recording && (
                <span className="inline-flex items-center gap-1 rounded-full bg-red-600/90 px-2 py-0.5 text-[10px] font-bold text-white">
                  <Circle size={8} fill="currentColor" className="animate-pulse" />
                  REC {formatDuration(recordSeconds)}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleCopyLink()}
            className="flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs font-semibold transition-colors hover:bg-white/20"
            title="Copy call link"
          >
            {copied ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
            <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy link'}</span>
          </button>
          {onSendInviteLink && (
            <button
              type="button"
              onClick={() => void handleSendInvite()}
              className="flex items-center gap-1.5 rounded-full bg-[var(--wa-accent)] px-3 py-1.5 text-xs font-bold transition-colors hover:bg-[var(--wa-accent-hover)]"
            >
              {inviteSent ? <Check size={14} /> : <Send size={13} />}
              <span className="hidden sm:inline">{inviteSent ? 'Invite sent' : 'Send invite'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => void toggleFullscreen()}
            className="hidden sm:flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
            title={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </header>

      {/* Main Content Area (Stage + optional In-Call Chat Drawer) */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div className="relative flex-1 min-w-0 p-3 sm:p-5">
          {/* Floating Emoji Reactions */}
          <div className="pointer-events-none absolute inset-x-0 bottom-10 z-30 h-48 overflow-hidden">
            {reactions.map((r) => (
              <div
                key={r.id}
                className="absolute bottom-0 flex flex-col items-center animate-bounce"
                style={{ left: `${r.leftPct}%` }}
              >
                <span className="text-3xl drop-shadow-lg">{r.emoji}</span>
                <span className="mt-0.5 rounded-full bg-black/60 px-2 py-0.5 text-[10px] text-white/90">
                  {r.name}
                </span>
              </div>
            ))}
          </div>

          {peerList.length === 0 ? (
            <div className="flex h-full w-full flex-col items-center justify-center rounded-3xl bg-gradient-to-b from-[#132026] via-[#0e171c] to-[#0b1014] px-6 text-center ring-1 ring-white/10">
              <div className="relative mb-5">
                <div className="absolute -inset-4 rounded-full bg-[var(--wa-accent)]/15 animate-ping" />
                <Avatar jid={safeRoomId} name={targetName} url={targetAvatar} size="xl" />
              </div>
              <h2 className="text-2xl font-bold">{targetName}</h2>
              <p className="mt-1.5 text-sm text-white/75">{statusText}</p>

              <div className="mt-7 w-full max-w-md rounded-2xl border border-white/12 bg-black/35 p-4 text-left">
                <div className="mb-2 flex items-center gap-2 text-xs font-bold text-[var(--wa-accent)]">
                  <Link2 size={14} />
                  <span>Live Call Link (Voice, Video & Screen Share)</span>
                </div>
                <div className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                  <span className="min-w-0 flex-1 truncate font-mono text-xs text-white/85">
                    {callUrl}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleCopyLink()}
                    className="shrink-0 rounded-lg bg-white/15 px-2.5 py-1 text-[11px] font-semibold hover:bg-white/25"
                  >
                    {copied ? 'Copied!' : 'Copy'}
                  </button>
                </div>
                <p className="mt-2.5 text-[11.5px] leading-relaxed text-white/60">
                  Share this link so up to 6 participants can join with HD video, voice, screen sharing, reactions, and live chat in their browser.
                </p>
                {onSendInviteLink && (
                  <button
                    type="button"
                    onClick={() => void handleSendInvite()}
                    className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-[var(--wa-accent)] py-2 text-xs font-bold text-white hover:bg-[var(--wa-accent-hover)]"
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
          ) : pinnedPeer ? (
            <div className="flex h-full w-full flex-col gap-3 lg:flex-row">
              <div className="min-h-0 flex-1">
                <RemoteVideoTile
                  peer={pinnedPeer}
                  speakerMuted={speakerMuted}
                  sinkId={selectedSinkId}
                  pinned
                  onTogglePin={() => setPinnedPeerId(null)}
                />
              </div>
              {sidePeers.length > 0 && (
                <div className="flex h-36 shrink-0 gap-2 overflow-x-auto lg:h-full lg:w-56 lg:flex-col lg:overflow-y-auto">
                  {sidePeers.map((peer) => (
                    <div key={peer.peerId} className="h-full w-48 shrink-0 lg:h-40 lg:w-full">
                      <RemoteVideoTile
                        peer={peer}
                        speakerMuted={speakerMuted}
                        sinkId={selectedSinkId}
                        pinned={false}
                        onTogglePin={() => setPinnedPeerId(peer.peerId)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div
              className={`grid h-full w-full gap-3 ${
                peerList.length === 1
                  ? 'grid-cols-1'
                  : peerList.length === 2
                    ? 'grid-cols-1 md:grid-cols-2'
                    : peerList.length <= 4
                      ? 'grid-cols-2 grid-rows-2'
                      : 'grid-cols-2 md:grid-cols-3'
              }`}
            >
              {peerList.map((peer) => (
                <RemoteVideoTile
                  key={peer.peerId}
                  peer={peer}
                  speakerMuted={speakerMuted}
                  sinkId={selectedSinkId}
                  pinned={false}
                  onTogglePin={() => setPinnedPeerId(peer.peerId)}
                />
              ))}
            </div>
          )}

          {/* Local Self-View PiP */}
          <div
            className={`absolute bottom-5 right-5 z-20 h-32 w-24 sm:h-40 sm:w-32 overflow-hidden rounded-2xl bg-[#162027] shadow-2xl transition-all ${
              screenSharing
                ? 'w-44 sm:w-56 h-28 sm:h-32 ring-2 ring-[var(--wa-accent)]'
                : selfSpeaking && !muted
                  ? 'ring-2 ring-[var(--wa-accent)]'
                  : 'ring-2 ring-white/20'
            }`}
          >
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              style={{ filter: screenSharing ? 'none' : activeFilterCss }}
              className={`h-full w-full ${screenSharing ? 'object-contain bg-black' : 'object-cover'} ${
                !screenSharing && mirrorSelf && facingMode === 'user' ? '-scale-x-100' : ''
              } ${videoOff && !screenSharing ? 'opacity-0' : 'opacity-100'}`}
            />
            {videoOff && !screenSharing && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-1 text-white/75">
                <VideoOff size={18} />
                <span className="text-[10px] font-semibold">Camera off</span>
              </div>
            )}
            <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between">
              <span className="rounded-full bg-black/60 px-2 py-0.5 text-[10px] font-semibold text-white">
                {screenSharing ? 'Your screen' : 'You'}
              </span>
              {handRaised && (
                <span className="rounded-full bg-amber-500 p-1 text-black">
                  <Hand size={10} />
                </span>
              )}
            </div>
          </div>

          {/* Popovers: Video Filters */}
          {showFilters && (
            <div className="absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1.5 rounded-full border border-white/15 bg-black/85 px-3 py-2 shadow-2xl backdrop-blur-md">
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

          {/* Popovers: Reactions */}
          {showReactions && (
            <div className="absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-white/15 bg-black/85 px-3 py-2 shadow-2xl backdrop-blur-md">
              {CALL_REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => sendCallReaction(emoji)}
                  className="flex h-10 w-10 items-center justify-center rounded-full text-xl transition-transform hover:scale-125 hover:bg-white/15"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}

          {/* Popovers: Device Settings */}
          {showSettings && (
            <div className="absolute bottom-5 left-1/2 z-30 w-[300px] -translate-x-1/2 space-y-3 rounded-2xl border border-white/15 bg-[#162027]/95 p-4 text-left shadow-2xl backdrop-blur-md">
              <div className="flex items-center justify-between">
                <h4 className="text-xs font-semibold uppercase tracking-wider text-white/75">
                  Audio & Video Devices
                </h4>
                <button
                  type="button"
                  onClick={() => setShowSettings(false)}
                  className="text-white/60 hover:text-white"
                >
                  <X size={14} />
                </button>
              </div>
              {audioInputs.length > 0 && (
                <div>
                  <label className="mb-1 block text-[11px] text-white/60">Microphone</label>
                  <select
                    value={selectedMicId}
                    onChange={(e) => void switchMicDevice(e.target.value)}
                    className="w-full rounded-lg bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none"
                  >
                    <option value="">Default microphone</option>
                    {audioInputs.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Microphone ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {videoInputs.length > 0 && (
                <div>
                  <label className="mb-1 block text-[11px] text-white/60">Camera</label>
                  <select
                    value={selectedCamId}
                    onChange={(e) => void switchCamDevice(e.target.value)}
                    className="w-full rounded-lg bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none"
                  >
                    <option value="">Default camera</option>
                    {videoInputs.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Camera ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              {audioOutputs.length > 0 && (
                <div>
                  <label className="mb-1 block text-[11px] text-white/60">Speaker</label>
                  <select
                    value={selectedSinkId}
                    onChange={(e) => setSelectedSinkId(e.target.value)}
                    className="w-full rounded-lg bg-black/40 px-2.5 py-1.5 text-xs text-white outline-none"
                  >
                    <option value="">Default speaker</option>
                    {audioOutputs.map((d, i) => (
                      <option key={d.deviceId || i} value={d.deviceId}>
                        {d.label || `Speaker ${i + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <label className="flex items-center justify-between text-xs text-white/85 pt-1">
                <span>Mirror my camera</span>
                <input
                  type="checkbox"
                  checked={mirrorSelf}
                  onChange={(e) => setMirrorSelf(e.target.checked)}
                  className="h-4 w-4 accent-[var(--wa-accent)]"
                />
              </label>
            </div>
          )}

          {/* Popovers: More Menu */}
          {showMoreMenu && (
            <div className="absolute bottom-5 left-1/2 z-30 w-52 -translate-x-1/2 rounded-2xl border border-white/15 bg-[#162027]/95 p-1.5 shadow-2xl backdrop-blur-md">
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  toggleRecording();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-white hover:bg-white/10"
              >
                {recording ? (
                  <Square size={14} className="text-red-400" fill="currentColor" />
                ) : (
                  <Circle size={14} className="text-red-400" />
                )}
                <span>{recording ? 'Stop recording' : 'Record call (local)'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  setShowSettings(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-white hover:bg-white/10"
              >
                <Settings2 size={14} />
                <span>Audio & video devices</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  setShowFilters((s) => !s);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-white hover:bg-white/10"
              >
                <Sparkles size={14} />
                <span>Video filters</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  void flipCamera();
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-white hover:bg-white/10"
              >
                <RefreshCw size={14} />
                <span>Flip camera</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMoreMenu(false);
                  setSpeakerMuted((s) => !s);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-xs text-white hover:bg-white/10"
              >
                {speakerMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
                <span>{speakerMuted ? 'Unmute speaker' : 'Mute speaker'}</span>
              </button>
            </div>
          )}
        </div>

        {/* In-Call Chat Drawer */}
        {showChat && (
          <aside className="flex w-full sm:w-80 shrink-0 flex-col border-l border-white/10 bg-[#111b21]">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
              <div className="flex items-center gap-2">
                <MessageSquare size={16} className="text-[var(--wa-accent)]" />
                <span className="text-sm font-semibold">In-Call Chat</span>
              </div>
              <button
                type="button"
                onClick={() => setShowChat(false)}
                className="rounded-full p-1 text-white/60 hover:bg-white/10 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>
            <div className="flex-1 space-y-2.5 overflow-y-auto p-3">
              {chatMessages.length === 0 ? (
                <p className="py-8 text-center text-xs text-white/45">
                  Messages sent here stay inside this live call.
                </p>
              ) : (
                chatMessages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex flex-col ${m.mine ? 'items-end' : 'items-start'}`}
                  >
                    <span className="mb-0.5 text-[10px] text-white/50">
                      {m.mine ? 'You' : m.name} · {formatTime(m.timestamp)}
                    </span>
                    <div
                      className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                        m.mine
                          ? 'bg-[var(--wa-accent)] text-white'
                          : 'bg-[#202c33] text-[#e9edef]'
                      }`}
                    >
                      {m.text}
                    </div>
                  </div>
                ))
              )}
            </div>
            <div className="flex items-center gap-2 border-t border-white/10 p-3">
              <input
                type="text"
                value={chatDraft}
                onChange={(e) => setChatDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') sendCallChat();
                }}
                placeholder="Send a message…"
                className="flex-1 rounded-full bg-[#202c33] px-3.5 py-2 text-xs text-white placeholder:text-white/45 outline-none"
              />
              <button
                type="button"
                onClick={sendCallChat}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--wa-accent)] text-white hover:bg-[var(--wa-accent-hover)]"
              >
                <Send size={14} />
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* Bottom Controls Bar */}
      <footer className="relative z-20 flex shrink-0 flex-wrap items-center justify-center gap-2 sm:gap-3 bg-gradient-to-t from-black/90 to-transparent px-3 pb-5 pt-2.5">
        <button
          type="button"
          onClick={toggleMic}
          className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-colors ${
            muted ? 'bg-white text-zinc-900' : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          title={muted ? 'Unmute mic' : 'Mute mic'}
        >
          {muted ? <MicOff size={19} /> : <Mic size={19} />}
        </button>

        <button
          type="button"
          onClick={() => void toggleCamera()}
          className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-colors ${
            videoOff ? 'bg-white text-zinc-900' : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          title={videoOff ? 'Turn camera on' : 'Turn camera off'}
        >
          {videoOff ? <VideoOff size={19} /> : <Video size={19} />}
        </button>

        <button
          type="button"
          onClick={() => void toggleScreenShare()}
          className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-colors ${
            screenSharing
              ? 'bg-[var(--wa-accent)] text-white ring-2 ring-[var(--wa-accent)]/50'
              : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          title={screenSharing ? 'Stop sharing screen' : 'Share screen'}
        >
          <MonitorUp size={19} />
        </button>

        <button
          type="button"
          onClick={toggleHandRaise}
          className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-colors ${
            handRaised ? 'bg-amber-500 text-black' : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          title={handRaised ? 'Lower hand' : 'Raise hand'}
        >
          <Hand size={19} />
        </button>

        <button
          type="button"
          onClick={() => {
            setShowFilters(false);
            setShowSettings(false);
            setShowMoreMenu(false);
            setShowReactions((s) => !s);
          }}
          className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-colors ${
            showReactions ? 'bg-[var(--wa-accent)] text-white' : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          title="Send reaction"
        >
          <Smile size={19} />
        </button>

        <button
          type="button"
          onClick={() => {
            setShowChat((s) => {
              const next = !s;
              if (next) setUnreadChatCount(0);
              return next;
            });
          }}
          className={`relative flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-colors ${
            showChat ? 'bg-[var(--wa-accent)] text-white' : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          title="In-call chat"
        >
          <MessageSquare size={19} />
          {unreadChatCount > 0 && !showChat && (
            <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              {unreadChatCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setShowFilters(false);
            setShowReactions(false);
            setShowSettings(false);
            setShowMoreMenu((s) => !s);
          }}
          className={`flex h-11 w-11 sm:h-12 sm:w-12 items-center justify-center rounded-full transition-colors ${
            showMoreMenu || recording
              ? 'bg-[var(--wa-accent)] text-white'
              : 'bg-white/15 text-white hover:bg-white/25'
          }`}
          title="More call options"
        >
          <MoreHorizontal size={19} />
        </button>

        <button
          type="button"
          onClick={onClose}
          className="ml-1 flex h-11 w-14 sm:h-12 sm:w-16 items-center justify-center rounded-full bg-red-600 text-white shadow-lg transition-colors hover:bg-red-700"
          title="End call"
        >
          <PhoneOff size={20} />
        </button>
      </footer>

      {peerList.length > 0 && (
        <div className="pointer-events-none fixed left-1/2 top-16 flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-black/55 px-3 py-1 text-[11px] text-white/85 backdrop-blur-sm">
          <Users size={12} />
          <span>{peerList.length + 1} connected live</span>
        </div>
      )}
    </div>
  );
}

interface IncomingCallBannerProps {
  call: CallLogItem;
  ringtone?: RingtoneId;
  volume?: number;
  soundEnabled?: boolean;
  onAnswer?: () => void;
  onDecline: () => Promise<void>;
  onMessage: () => void;
  onDismiss: () => void;
}

export function IncomingCallBanner({
  call,
  ringtone = 'marimba',
  volume = 70,
  soundEnabled = true,
  onAnswer,
  onDecline,
  onMessage,
  onDismiss,
}: IncomingCallBannerProps) {
  useEffect(() => {
    if (soundEnabled) {
      startRingtone(ringtone, volume);
    }
    return () => {
      stopRingtone();
    };
  }, [call.id, ringtone, volume, soundEnabled]);

  return (
    <div className="fixed left-1/2 top-4 z-50 w-[92vw] max-w-sm -translate-x-1/2 rounded-2xl border border-white/15 bg-[#111b21]/95 p-4 text-white shadow-2xl backdrop-blur-xl">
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
          onClick={() => {
            stopRingtone();
            onDismiss();
          }}
          className="flex h-7 w-7 items-center justify-center rounded-full text-white/60 hover:bg-white/10"
          aria-label="Dismiss"
        >
          <X size={16} />
        </button>
      </div>
      <div className="mt-3.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            stopRingtone();
            void onDecline();
          }}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-red-600 py-2 text-xs font-bold text-white hover:bg-red-700"
        >
          <PhoneOff size={14} />
          <span>Decline</span>
        </button>
        {onAnswer && (
          <button
            type="button"
            onClick={() => {
              stopRingtone();
              onAnswer();
            }}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-full bg-[var(--wa-accent)] py-2 text-xs font-bold text-white hover:bg-[var(--wa-accent-hover)]"
          >
            {call.isVideo ? <Video size={14} /> : <Phone size={14} />}
            <span>Call Link</span>
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            stopRingtone();
            onMessage();
          }}
          className="flex items-center justify-center gap-1.5 rounded-full bg-white/12 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
        >
          <MessageSquare size={14} />
        </button>
      </div>
    </div>
  );
}
