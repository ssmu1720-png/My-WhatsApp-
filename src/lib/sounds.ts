export type MessageToneId = 'pop' | 'chime' | 'crystal' | 'aurora' | 'note' | 'none';
export type RingtoneId = 'classic' | 'marimba' | 'warm' | 'digital' | 'chime';

export const MESSAGE_TONE_OPTIONS: Array<{ id: MessageToneId; label: string }> = [
  { id: 'pop', label: 'Soft Pop' },
  { id: 'chime', label: 'WhatsApp Chime' },
  { id: 'crystal', label: 'Crystal Drop' },
  { id: 'aurora', label: 'Aurora Bell' },
  { id: 'note', label: 'Double Note' },
  { id: 'none', label: 'Silent' },
];

export const RINGTONE_OPTIONS: Array<{ id: RingtoneId; label: string }> = [
  { id: 'classic', label: 'Classic Ring' },
  { id: 'marimba', label: 'Marimba Breeze' },
  { id: 'warm', label: 'Warm Chord' },
  { id: 'digital', label: 'Digital Pulse' },
  { id: 'chime', label: 'Wind Chime' },
];

// Singleton AudioContext avoids browser thread exhaustion and UI hangs during bursts
let sharedCtx: AudioContext | null = null;
let ringtoneTimer: number | null = null;
let activeRingtoneId: RingtoneId | null = null;
let lastMessageSoundAt = 0;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedCtx || sharedCtx.state === 'closed') {
      sharedCtx = new AudioCtx();
    }
    if (sharedCtx.state === 'suspended') {
      void sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  } catch {
    return null;
  }
}

function clampVolume(volumePercent: number): number {
  if (!Number.isFinite(volumePercent)) return 0.7;
  return Math.max(0, Math.min(1, volumePercent / 100));
}

function playNote(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  gainPeak: number,
  type: OscillatorType = 'sine',
  freqEnd?: number
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const t0 = ctx.currentTime + startOffset;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (typeof freqEnd === 'number') {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t0 + duration);
  }
  gain.gain.setValueAtTime(0.0001, t0);
  gain.gain.linearRampToValueAtTime(Math.max(0.0005, gainPeak), t0 + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(t0);
  osc.stop(t0 + duration + 0.02);
}

export function playMessageTone(tone: MessageToneId, volumePercent = 70, bypassThrottle = false): void {
  if (tone === 'none') return;
  const vol = clampVolume(volumePercent);
  if (vol <= 0.001) return;
  const now = Date.now();
  if (!bypassThrottle && now - lastMessageSoundAt < 280) return;
  lastMessageSoundAt = now;

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const base = 0.09 * vol;
    switch (tone) {
      case 'pop':
        playNote(ctx, 520, 0, 0.11, base * 1.1, 'sine', 780);
        break;
      case 'chime':
        playNote(ctx, 660, 0, 0.18, base, 'sine', 880);
        playNote(ctx, 990, 0.09, 0.24, base * 0.7, 'triangle');
        break;
      case 'crystal':
        playNote(ctx, 1174.66, 0, 0.28, base * 0.75, 'sine');
        playNote(ctx, 1567.98, 0.06, 0.34, base * 0.55, 'sine');
        break;
      case 'aurora':
        playNote(ctx, 523.25, 0, 0.25, base * 0.75, 'sine');
        playNote(ctx, 659.25, 0.07, 0.26, base * 0.65, 'sine');
        playNote(ctx, 783.99, 0.14, 0.36, base * 0.55, 'sine');
        break;
      case 'note':
        playNote(ctx, 740, 0, 0.12, base * 0.85, 'triangle');
        playNote(ctx, 987.77, 0.11, 0.2, base * 0.85, 'triangle');
        break;
    }
  } catch {
    // ignore Web Audio autoplay restrictions
  }
}

export function playSendClick(volumePercent = 70): void {
  const vol = clampVolume(volumePercent);
  if (vol <= 0.001) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    playNote(ctx, 620, 0, 0.055, 0.045 * vol, 'sine', 880);
  } catch {
    // ignore
  }
}

function playRingtoneCycle(ringtone: RingtoneId, volumePercent: number): void {
  const vol = clampVolume(volumePercent);
  if (vol <= 0.001) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const base = 0.08 * vol;

  try {
    switch (ringtone) {
      case 'classic':
        playNote(ctx, 440, 0, 0.22, base * 0.8, 'sine');
        playNote(ctx, 554.37, 0, 0.22, base * 0.65, 'sine');
        playNote(ctx, 440, 0.28, 0.22, base * 0.8, 'sine');
        playNote(ctx, 554.37, 0.28, 0.22, base * 0.65, 'sine');
        break;
      case 'marimba': {
        const seq = [523.25, 659.25, 783.99, 659.25, 1046.5, 783.99];
        seq.forEach((freq, i) => {
          playNote(ctx, freq, i * 0.16, 0.2, base * 0.9, 'triangle');
        });
        break;
      }
      case 'warm':
        playNote(ctx, 329.63, 0, 0.9, base * 0.6, 'sine');
        playNote(ctx, 440, 0.04, 0.86, base * 0.55, 'sine');
        playNote(ctx, 554.37, 0.08, 0.82, base * 0.5, 'sine');
        playNote(ctx, 659.25, 0.12, 0.78, base * 0.45, 'triangle');
        break;
      case 'digital':
        [0, 0.14, 0.28, 0.56, 0.7].forEach((offset, i) => {
          playNote(ctx, i % 2 === 0 ? 880 : 1174.66, offset, 0.1, base * 0.65, 'square');
        });
        break;
      case 'chime':
        [1046.5, 1318.5, 1567.98, 1975.53].forEach((freq, i) => {
          playNote(ctx, freq, i * 0.19, 0.6, base * 0.55, 'sine');
        });
        break;
    }
  } catch {
    // ignore
  }
}

export function previewRingtone(ringtone: RingtoneId, volumePercent = 70): void {
  stopRingtone();
  playRingtoneCycle(ringtone, volumePercent);
}

export function startRingtone(ringtone: RingtoneId, volumePercent = 70): void {
  if (ringtoneTimer !== null && activeRingtoneId === ringtone) return;
  stopRingtone();
  activeRingtoneId = ringtone;
  playRingtoneCycle(ringtone, volumePercent);
  ringtoneTimer = window.setInterval(() => {
    playRingtoneCycle(ringtone, volumePercent);
  }, 2400);
}

export function stopRingtone(): void {
  if (ringtoneTimer !== null) {
    window.clearInterval(ringtoneTimer);
    ringtoneTimer = null;
  }
  activeRingtoneId = null;
}
