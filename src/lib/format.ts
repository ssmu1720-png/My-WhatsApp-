const AVATAR_PALETTE = [
  '#0f766e',
  '#0369a1',
  '#4338ca',
  '#9333ea',
  '#be123c',
  '#b45309',
  '#15803d',
  '#475569',
];

export function avatarColorFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  return AVATAR_PALETTE[Math.abs(hash) % AVATAR_PALETTE.length];
}

export function getInitials(name: string): string {
  const cleaned = name.replace(/[^\p{L}\p{N}\s]/gu, '').trim();
  if (!cleaned) return '#';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function formatTime(ts: number): string {
  if (!ts) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatChatListTime(ts: number): string {
  if (!ts) return '';
  const date = new Date(ts);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return formatTime(ts);

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return 'Yesterday';

  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 7) {
    return date.toLocaleDateString([], { weekday: 'short' });
  }
  return date.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function formatDateDivider(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) return 'Today';

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate();
  if (isYesterday) return 'Yesterday';

  return date.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: date.getFullYear() === now.getFullYear() ? undefined : 'numeric',
  });
}

export function formatLastSeen(ts?: number): string {
  if (!ts) return '';
  const date = new Date(ts);
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const t = formatTime(ts);
  if (sameDay) return `last seen today at ${t}`;
  return `last seen ${formatChatListTime(ts)} at ${t}`;
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '0:00';
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatPairingCode(code: string): string {
  const clean = code.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.length === 8) {
    return `${clean.slice(0, 4)}-${clean.slice(4)}`;
  }
  return code;
}

export function isSameDay(a: number, b: number): boolean {
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

export function isSafeUrl(raw?: string): boolean {
  if (!raw) return false;
  if (raw.startsWith('/api/') || raw.startsWith('/src/')) return true;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

export function isPlaceholderName(raw?: string | null, jid?: string): boolean {
  if (!raw) return true;
  const s = raw.trim();
  if (!s) return true;
  if (jid && s === jid) return true;
  if (s.endsWith('@lid') || s.endsWith('@s.whatsapp.net') || s.endsWith('@g.us')) return true;
  if (s === 'WhatsApp Contact' || s === 'Group chat' || s === 'WhatsApp Channel') return true;
  if (/^[+\d\s\-()]+$/.test(s)) return true;
  return false;
}

export function resolveContactName(
  jid: string,
  contacts: Record<string, { name?: string; verifiedName?: string; notify?: string; lid?: string; phone?: string }>,
  fallback?: string
): string {
  if (!jid) return fallback || 'WhatsApp Contact';
  if (jid.endsWith('@g.us') || jid.endsWith('@newsletter')) return fallback || jid;
  const direct = contacts[jid];
  if (direct?.name && !isPlaceholderName(direct.name, jid)) return direct.name.trim();
  if (direct?.lid && contacts[direct.lid]?.name && !isPlaceholderName(contacts[direct.lid].name, direct.lid)) {
    return contacts[direct.lid].name!.trim();
  }
  if (fallback && !isPlaceholderName(fallback, jid)) return fallback;
  if (direct?.verifiedName && !isPlaceholderName(direct.verifiedName, jid)) return direct.verifiedName.trim();
  if (direct?.notify && !isPlaceholderName(direct.notify, jid)) return direct.notify.trim();
  if (fallback && !fallback.endsWith('@lid')) return fallback;
  if (direct?.phone) return direct.phone;
  return jid.endsWith('@lid') ? 'WhatsApp Contact' : jid.split('@')[0];
}

export function exportChatToTxt(
  chatName: string,
  messages: Array<{ timestamp: number; fromMe: boolean; senderName: string; kind: string; text: string }>
): void {
  const lines = messages.map((m) => {
    const dt = new Date(m.timestamp).toLocaleString();
    const sender = m.fromMe ? 'You' : m.senderName;
    const body = m.text || `[${m.kind}]`;
    return `[${dt}] ${sender}: ${body}`;
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = chatName.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'chat';
  a.href = url;
  a.download = `WhatsApp_Chat_${safeName}.txt`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function extensionForMime(mime?: string, fallback = 'bin'): string {
  const base = (mime ?? '').split(';')[0].trim().toLowerCase();
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'video/mp4': 'mp4',
    'video/webm': 'webm',
    'video/quicktime': 'mov',
    'video/3gpp': '3gp',
    'audio/mpeg': 'mp3',
    'audio/mp3': 'mp3',
    'audio/mp4': 'm4a',
    'audio/ogg': 'ogg',
    'audio/opus': 'opus',
    'audio/wav': 'wav',
    'audio/webm': 'webm',
    'application/pdf': 'pdf',
  };
  return map[base] || fallback;
}

export function sanitizeDownloadName(raw: string, extFallback = 'bin'): string {
  const cleaned = raw
    .replace(/[/\\:*?"<>|\r\n]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 96);
  if (!cleaned) return `media_${Date.now()}.${extFallback}`;
  return /\.[a-zA-Z0-9]{2,5}$/.test(cleaned) ? cleaned : `${cleaned}.${extFallback}`;
}

export async function downloadMediaUrl(
  rawUrl: string,
  suggestedName?: string,
  mimeHint?: string
): Promise<boolean> {
  if (!rawUrl) return false;
  const ext = extensionForMime(mimeHint, 'bin');
  const fileName = sanitizeDownloadName(suggestedName || `chatdesk_media_${Date.now()}`, ext);

  let targetUrl = rawUrl;
  if (rawUrl.startsWith('/api/media/')) {
    const sep = rawUrl.includes('?') ? '&' : '?';
    targetUrl = `${rawUrl}${sep}download=1&name=${encodeURIComponent(fileName)}`;
  }

  try {
    if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
      const a = document.createElement('a');
      a.href = rawUrl;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return true;
    }

    const res = await fetch(targetUrl);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const resolvedExt = extensionForMime(blob.type || mimeHint, ext);
    const finalName = sanitizeDownloadName(suggestedName || fileName, resolvedExt);
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = finalName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
    return true;
  } catch {
    // Fallback to direct anchor download (never window.open)
    try {
      const a = document.createElement('a');
      a.href = targetUrl;
      a.download = fileName;
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      return true;
    } catch {
      return false;
    }
  }
}



