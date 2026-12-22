import fs from 'node:fs';
import path from 'node:path';
import type {
  CallLogItem,
  ChatMessage,
  ChatSummary,
  ContactRecord,
  PresenceInfo,
  SearchMessageHit,
  StatusItem,
} from '../shared/types.ts';

const ROOT_DIR = process.cwd();
export const AUTH_DIR = path.resolve(ROOT_DIR, '.wa_auth');
export const STORE_DIR = path.resolve(ROOT_DIR, '.wa_store');
export const MEDIA_DIR = path.resolve(ROOT_DIR, '.wa_media');
const STATE_FILE = path.resolve(STORE_DIR, 'state.json');

const MAX_MESSAGES_PER_CHAT = 150;
const MAX_STATUSES = 100;
const MAX_CALLS = 80;

export function ensureDirs(): void {
  for (const dir of [AUTH_DIR, STORE_DIR, MEDIA_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

export function resolveSafeMediaPath(fileName: string): string | null {
  const clean = path.basename(fileName).replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!clean || clean === '.' || clean === '..') return null;
  const resolved = path.resolve(MEDIA_DIR, clean);
  if (!resolved.startsWith(MEDIA_DIR + path.sep)) return null;
  return resolved;
}

export function safeHttpsUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function jidToPhone(jid: string): string {
  if (!jid) return '';
  if (jid.endsWith('@lid')) return '';
  const userPart = jid.split('@')[0]?.split(':')[0] ?? '';
  const digits = userPart.replace(/\D/g, '');
  if (!digits) return userPart;
  return `+${digits}`;
}

export function isPlaceholderOrPhoneName(raw?: string | null, jid?: string): boolean {
  if (!raw) return true;
  const s = raw.trim();
  if (!s) return true;
  if (s === jid) return true;
  if (s.endsWith('@lid') || s.endsWith('@s.whatsapp.net') || s.endsWith('@g.us')) return true;
  if (s === 'WhatsApp Contact' || s === 'Group chat' || s === 'WhatsApp Channel') return true;
  // Pure phone number format (+254 712 345 678, 254712345678, etc.)
  if (/^[+\d\s\-()]+$/.test(s)) return true;
  return false;
}

export interface PersistedState {
  chats: Record<string, ChatSummary>;
  contacts: Record<string, ContactRecord>;
  messages: Record<string, ChatMessage[]>;
  statuses: StatusItem[];
  calls: CallLogItem[];
  lidToPn?: Record<string, string>;
  blockedJids?: string[];
  rawKeys: Record<string, { remoteJid?: string; id?: string; fromMe?: boolean; participant?: string }>;
}

export class LocalStore {
  public chats = new Map<string, ChatSummary>();
  public contacts = new Map<string, ContactRecord>();
  public messages = new Map<string, ChatMessage[]>();
  public presence = new Map<string, PresenceInfo>();
  public statuses = new Map<string, StatusItem>();
  public calls = new Map<string, CallLogItem>();
  public lidToPn = new Map<string, string>();
  public pnToLid = new Map<string, string>();
  public blockedJids = new Set<string>();
  public rawMessages = new Map<string, unknown>(); // in-memory Baileys WAMessage for retries, forwards & media download
  public avatarCache = new Map<string, { url: string | null; fetchedAt: number }>();
  public statusesUpdatedAt = 0;
  public callsUpdatedAt = 0;

  private saveTimer: NodeJS.Timeout | null = null;
  private isSaving = false;
  private pendingSave = false;

  constructor() {
    ensureDirs();
    this.load();
  }

  public load(): void {
    try {
      if (!fs.existsSync(STATE_FILE)) return;
      const content = fs.readFileSync(STATE_FILE, 'utf8');
      const parsed = JSON.parse(content) as Partial<PersistedState>;
      if (parsed.lidToPn) {
        for (const [lid, pn] of Object.entries(parsed.lidToPn)) {
          this.linkLidPn(lid, pn);
        }
      }
      if (Array.isArray(parsed.blockedJids)) {
        for (const jid of parsed.blockedJids) this.blockedJids.add(jid);
      }
      if (parsed.chats) {
        for (const [jid, chat] of Object.entries(parsed.chats)) {
          this.chats.set(jid, { ...chat, blocked: this.blockedJids.has(jid) });
        }
      }
      if (parsed.contacts) {
        for (const [jid, contact] of Object.entries(parsed.contacts)) {
          this.contacts.set(jid, contact);
          if (contact.lid && jid.endsWith('@s.whatsapp.net')) {
            this.linkLidPn(contact.lid, jid);
          } else if (contact.phone && jid.endsWith('@lid')) {
            const digits = contact.phone.replace(/\D/g, '');
            if (digits) this.linkLidPn(jid, `${digits}@s.whatsapp.net`);
          }
        }
      }
      if (parsed.messages) {
        for (const [jid, list] of Object.entries(parsed.messages)) {
          this.messages.set(jid, Array.isArray(list) ? list : []);
        }
      }
      if (Array.isArray(parsed.statuses)) {
        for (const st of parsed.statuses) {
          this.statuses.set(st.id, st);
        }
      }
      if (Array.isArray(parsed.calls)) {
        for (const call of parsed.calls) {
          this.calls.set(call.id, call);
        }
      }
    } catch {
      // Ignore corrupt store file and start fresh
    }
  }

  public linkLidPn(lid?: string | null, pn?: string | null): void {
    if (!lid || !pn) return;
    if (!lid.endsWith('@lid') || !pn.endsWith('@s.whatsapp.net')) return;
    this.lidToPn.set(lid, pn);
    this.pnToLid.set(pn, lid);
  }

  public resolvePhoneForJid(jid: string): string | undefined {
    if (jid.endsWith('@g.us') || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) {
      return undefined;
    }
    if (jid.endsWith('@s.whatsapp.net')) {
      return jidToPhone(jid) || undefined;
    }
    const mappedPn = this.lidToPn.get(jid);
    if (mappedPn) {
      return jidToPhone(mappedPn) || undefined;
    }
    const c = this.contacts.get(jid);
    if (c?.phone && !c.phone.includes('@')) return c.phone;
    return undefined;
  }

  public scheduleSave(): void {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      void this.saveNowAsync();
    }, 6000);
  }

  public saveNow(): void {
    void this.saveNowAsync();
  }

  public async saveNowAsync(): Promise<void> {
    if (this.isSaving) {
      this.pendingSave = true;
      return;
    }
    this.isSaving = true;
    try {
      ensureDirs();
      const chatsObj: Record<string, ChatSummary> = {};
      for (const [k, v] of this.chats) chatsObj[k] = v;

      const contactsObj: Record<string, ContactRecord> = {};
      for (const [k, v] of this.contacts) contactsObj[k] = v;

      const messagesObj: Record<string, ChatMessage[]> = {};
      for (const [k, list] of this.messages) {
        messagesObj[k] = list.slice(-MAX_MESSAGES_PER_CHAT);
      }

      const lidToPnObj: Record<string, string> = {};
      for (const [k, v] of this.lidToPn) lidToPnObj[k] = v;

      const statuses = Array.from(this.statuses.values())
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, MAX_STATUSES);

      const calls = Array.from(this.calls.values())
        .sort((a, b) => b.timestamp - a.timestamp)
        .slice(0, MAX_CALLS);

      const payload: PersistedState = {
        chats: chatsObj,
        contacts: contactsObj,
        messages: messagesObj,
        statuses,
        calls,
        lidToPn: lidToPnObj,
        blockedJids: Array.from(this.blockedJids),
        rawKeys: {},
      };

      const tmp = `${STATE_FILE}.tmp`;
      const serialized = JSON.stringify(payload);
      await fs.promises.writeFile(tmp, serialized, 'utf8');
      await fs.promises.rename(tmp, STATE_FILE);
    } catch {
      // Best-effort persistence
    } finally {
      this.isSaving = false;
      if (this.pendingSave) {
        this.pendingSave = false;
        this.scheduleSave();
      }
    }
  }

  public clearAll(): void {
    this.chats.clear();
    this.contacts.clear();
    this.messages.clear();
    this.presence.clear();
    this.statuses.clear();
    this.calls.clear();
    this.lidToPn.clear();
    this.pnToLid.clear();
    this.blockedJids.clear();
    this.rawMessages.clear();
    this.avatarCache.clear();
    try {
      if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
    } catch {
      // ignore
    }
    try {
      if (fs.existsSync(MEDIA_DIR)) {
        for (const f of fs.readdirSync(MEDIA_DIR)) {
          const fp = resolveSafeMediaPath(f);
          if (fp && fs.existsSync(fp)) fs.unlinkSync(fp);
        }
      }
    } catch {
      // ignore
    }
  }

  public getSavedName(jid: string): string | undefined {
    if (!jid || jid.endsWith('@g.us') || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) {
      return undefined;
    }
    const contact = this.contacts.get(jid);
    if (contact?.name && !isPlaceholderOrPhoneName(contact.name, jid)) return contact.name.trim();
    const altJid = this.lidToPn.get(jid) ?? this.pnToLid.get(jid);
    const altContact = altJid ? this.contacts.get(altJid) : undefined;
    if (altContact?.name && !isPlaceholderOrPhoneName(altContact.name, altJid)) {
      return altContact.name.trim();
    }
    return undefined;
  }

  public getAltJid(jid: string): string | undefined {
    return this.lidToPn.get(jid) ?? this.pnToLid.get(jid);
  }

  public getDisplayName(jid: string): string {
    const saved = this.getSavedName(jid);
    if (saved) return saved;

    const contact = this.contacts.get(jid);
    const altJid = this.getAltJid(jid);
    const altContact = altJid ? this.contacts.get(altJid) : undefined;
    const chat = this.chats.get(jid);

    if (jid.endsWith('@g.us') || jid.endsWith('@newsletter')) {
      if (chat?.name && !isPlaceholderOrPhoneName(chat.name, jid)) return chat.name;
    }
    if (contact?.verifiedName && !isPlaceholderOrPhoneName(contact.verifiedName, jid)) {
      return contact.verifiedName;
    }
    if (altContact?.verifiedName && !isPlaceholderOrPhoneName(altContact.verifiedName, altJid)) {
      return altContact.verifiedName;
    }
    if (contact?.notify && !isPlaceholderOrPhoneName(contact.notify, jid)) {
      return contact.notify;
    }
    if (altContact?.notify && !isPlaceholderOrPhoneName(altContact.notify, altJid)) {
      return altContact.notify;
    }
    if (chat?.name && !isPlaceholderOrPhoneName(chat.name, jid)) {
      return chat.name;
    }

    if (jid.endsWith('@g.us')) return 'Group chat';
    if (jid.endsWith('@newsletter')) return 'WhatsApp Channel';
    const phone = this.resolvePhoneForJid(jid);
    if (phone) return phone;
    return jid.endsWith('@lid') ? 'WhatsApp Contact' : jid;
  }

  public renameContact(jid: string, newName: string): {
    contacts: ContactRecord[];
    chats: ChatSummary[];
    statuses: StatusItem[];
    calls: CallLogItem[];
  } {
    const clean = newName.trim().slice(0, 80);
    const updatedContacts: ContactRecord[] = [];
    const altJid = this.getAltJid(jid);
    const targets = [jid, ...(altJid ? [altJid] : [])];

    for (const targetJid of targets) {
      const prev = this.contacts.get(targetJid);
      const rec: ContactRecord = {
        ...prev,
        jid: targetJid,
        name: clean || undefined,
        phone: prev?.phone ?? this.resolvePhoneForJid(targetJid),
      };
      this.contacts.set(targetJid, rec);
      updatedContacts.push(rec);
    }

    const reconciled = this.reconcileSavedNames(targets);
    this.scheduleSave();
    return { contacts: updatedContacts, ...reconciled };
  }

  public reconcileSavedNames(onlyJids?: string[]): {
    chats: ChatSummary[];
    statuses: StatusItem[];
    calls: CallLogItem[];
  } {
    const filterSet = onlyJids ? new Set(onlyJids) : null;
    const updatedChats: ChatSummary[] = [];
    const updatedStatuses: StatusItem[] = [];
    const updatedCalls: CallLogItem[] = [];

    for (const [jid, ch] of this.chats) {
      if (filterSet && !filterSet.has(jid)) continue;
      if (ch.isGroup || ch.isNewsletter || ch.isBroadcast) continue;
      const bestName = this.getDisplayName(jid);
      const phone = ch.phone ?? this.resolvePhoneForJid(jid);
      if (bestName && bestName !== ch.name && !isPlaceholderOrPhoneName(bestName, jid)) {
        const next: ChatSummary = { ...ch, name: bestName, phone };
        this.chats.set(jid, next);
        updatedChats.push(next);
      } else if (!ch.phone && phone) {
        const next: ChatSummary = { ...ch, phone };
        this.chats.set(jid, next);
        updatedChats.push(next);
      }
    }

    for (const [id, st] of this.statuses) {
      if (st.fromMe) continue;
      if (filterSet && !filterSet.has(st.authorJid)) continue;
      const bestName = this.getDisplayName(st.authorJid);
      if (bestName && bestName !== st.authorName && !isPlaceholderOrPhoneName(bestName, st.authorJid)) {
        const next: StatusItem = { ...st, authorName: bestName };
        this.statuses.set(id, next);
        updatedStatuses.push(next);
      }
    }

    for (const [id, call] of this.calls) {
      if (filterSet && !filterSet.has(call.chatJid)) continue;
      const bestName = this.getDisplayName(call.chatJid);
      if (bestName && bestName !== call.callerName && !isPlaceholderOrPhoneName(bestName, call.chatJid)) {
        const next: CallLogItem = { ...call, callerName: bestName };
        this.calls.set(id, next);
        updatedCalls.push(next);
      }
    }

    if (updatedChats.length > 0 || updatedStatuses.length > 0 || updatedCalls.length > 0) {
      this.scheduleSave();
    }
    return { chats: updatedChats, statuses: updatedStatuses, calls: updatedCalls };
  }

  public upsertChat(partial: Partial<ChatSummary> & { jid: string }): ChatSummary {
    const existing = this.chats.get(partial.jid);
    const isGroup = partial.jid.endsWith('@g.us');
    const isNewsletter = partial.jid.endsWith('@newsletter');
    const isBroadcast = partial.jid.endsWith('@broadcast');

    // For 1-to-1 chats, always prefer the user's saved phone-book contact name over pushName or phone number
    const savedName = !isGroup && !isNewsletter ? this.getSavedName(partial.jid) : undefined;
    const candidatePartial =
      partial.name && !isPlaceholderOrPhoneName(partial.name, partial.jid) ? partial.name : undefined;
    const candidateExisting =
      existing?.name && !isPlaceholderOrPhoneName(existing.name, partial.jid) ? existing.name : undefined;

    const resolvedName =
      savedName ??
      (isGroup || isNewsletter ? candidatePartial ?? candidateExisting : candidatePartial ?? candidateExisting) ??
      this.getDisplayName(partial.jid);

    const merged: ChatSummary = {
      jid: partial.jid,
      name: resolvedName,
      isGroup,
      isNewsletter,
      isBroadcast,
      unreadCount: partial.unreadCount ?? existing?.unreadCount ?? 0,
      lastMessageTimestamp:
        partial.lastMessageTimestamp ?? existing?.lastMessageTimestamp ?? 0,
      lastMessagePreview: partial.lastMessagePreview ?? existing?.lastMessagePreview ?? '',
      lastMessageFromMe: partial.lastMessageFromMe ?? existing?.lastMessageFromMe ?? false,
      lastMessageAck: partial.lastMessageAck ?? existing?.lastMessageAck,
      pinned: partial.pinned ?? existing?.pinned ?? false,
      archived: partial.archived ?? existing?.archived ?? false,
      mutedUntil: partial.mutedUntil ?? existing?.mutedUntil ?? 0,
      favorite: partial.favorite ?? existing?.favorite ?? false,
      blocked: partial.blocked ?? this.blockedJids.has(partial.jid),
      ephemeralExpiration: partial.ephemeralExpiration ?? existing?.ephemeralExpiration ?? 0,
      avatarUrl:
        partial.avatarUrl ?? existing?.avatarUrl ?? this.avatarCache.get(partial.jid)?.url ?? undefined,
      about: partial.about ?? existing?.about,
      phone: partial.phone ?? existing?.phone ?? this.resolvePhoneForJid(partial.jid),
    };

    this.chats.set(merged.jid, merged);
    this.scheduleSave();
    return merged;
  }

  public upsertMessage(msg: ChatMessage): { message: ChatMessage; isNew: boolean } {
    const list = this.messages.get(msg.chatJid) ?? [];
    const idx = list.findIndex((m) => m.id === msg.id);
    let isNew = false;
    let stored: ChatMessage;
    if (idx >= 0) {
      const prev = list[idx];
      stored = {
        ...prev,
        ...msg,
        reactions: msg.reactions.length > 0 ? msg.reactions : prev.reactions,
        starred: msg.starred ?? prev.starred,
        media: msg.media
          ? { ...prev.media, ...msg.media, url: msg.media.url ?? prev.media?.url }
          : prev.media,
        poll: msg.poll ?? prev.poll,
        forwarded: msg.forwarded ?? prev.forwarded,
        isViewOnce: msg.isViewOnce ?? prev.isViewOnce,
      };
      list[idx] = stored;
    } else {
      isNew = true;
      stored = msg;
      list.push(stored);
      list.sort((a, b) => a.timestamp - b.timestamp);
      if (list.length > MAX_MESSAGES_PER_CHAT) {
        list.splice(0, list.length - MAX_MESSAGES_PER_CHAT);
      }
    }
    this.messages.set(msg.chatJid, list);
    this.scheduleSave();
    return { message: stored, isNew };
  }

  public findMessage(id: string, chatJid?: string): ChatMessage | null {
    if (chatJid) {
      return (this.messages.get(chatJid) ?? []).find((m) => m.id === id) ?? null;
    }
    for (const list of this.messages.values()) {
      const found = list.find((m) => m.id === id);
      if (found) return found;
    }
    return null;
  }

  public getChatMessages(chatJid: string, limit = 300): ChatMessage[] {
    const list = this.messages.get(chatJid) ?? [];
    return list.slice(-limit);
  }

  public searchMessages(query: string, limit = 60): SearchMessageHit[] {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    const hits: SearchMessageHit[] = [];
    for (const [chatJid, list] of this.messages) {
      const chat = this.chats.get(chatJid);
      const chatName = chat?.name || this.getDisplayName(chatJid);
      for (let i = list.length - 1; i >= 0; i--) {
        const m = list[i];
        if (m.kind === 'revoked') continue;
        if (
          m.text.toLowerCase().includes(q) ||
          (m.media?.fileName ?? '').toLowerCase().includes(q)
        ) {
          hits.push({
            message: m,
            chatName,
            chatAvatarUrl: chat?.avatarUrl,
            isGroup: chatJid.endsWith('@g.us'),
          });
          if (hits.length >= 250) break;
        }
      }
    }
    hits.sort((a, b) => b.message.timestamp - a.message.timestamp);
    return hits.slice(0, limit);
  }

  public getStarredMessages(): SearchMessageHit[] {
    const hits: SearchMessageHit[] = [];
    for (const [chatJid, list] of this.messages) {
      const chat = this.chats.get(chatJid);
      const chatName = chat?.name || this.getDisplayName(chatJid);
      for (const m of list) {
        if (m.starred && m.kind !== 'revoked') {
          hits.push({
            message: m,
            chatName,
            chatAvatarUrl: chat?.avatarUrl,
            isGroup: chatJid.endsWith('@g.us'),
          });
        }
      }
    }
    hits.sort((a, b) => b.message.timestamp - a.message.timestamp);
    return hits;
  }

  public getSortedChats(maxCount?: number): ChatSummary[] {
    const sorted = Array.from(this.chats.values())
      .filter((c) => !c.jid.endsWith('@broadcast') && c.jid !== 'status@broadcast')
      .sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.lastMessageTimestamp - a.lastMessageTimestamp;
      });
    return typeof maxCount === 'number' ? sorted.slice(0, maxCount) : sorted;
  }

  public getSnapshotMessages(chatLimit = 35, perChatLimit = 25): Record<string, ChatMessage[]> {
    const out: Record<string, ChatMessage[]> = {};
    const topChats = this.getSortedChats(chatLimit);
    for (const ch of topChats) {
      const list = this.messages.get(ch.jid);
      if (list && list.length > 0) {
        out[ch.jid] = list.slice(-perChatLimit);
      }
    }
    return out;
  }

  public getContactsObject(maxCount?: number): Record<string, ContactRecord> {
    const entries = Array.from(this.contacts.entries());
    if (typeof maxCount === 'number') {
      // Sort so saved phone-book contacts (c.name) always come FIRST before verified/notify
      entries.sort(([, a], [, b]) => {
        const score = (c: ContactRecord) =>
          c.name && !isPlaceholderOrPhoneName(c.name, c.jid)
            ? 3
            : c.verifiedName
              ? 2
              : c.notify
                ? 1
                : 0;
        const diff = score(b) - score(a);
        if (diff !== 0) return diff;
        return (a.name || a.verifiedName || a.notify || a.jid).localeCompare(
          b.name || b.verifiedName || b.notify || b.jid
        );
      });
    }
    const out: Record<string, ContactRecord> = {};
    let count = 0;
    for (const [jid, contact] of entries) {
      if (typeof maxCount === 'number' && count >= maxCount) break;
      if (typeof maxCount === 'number') {
        if (!contact.name && !contact.verifiedName && !contact.notify) continue;
      }
      out[jid] = contact;
      count += 1;
    }
    return out;
  }

  public getDeltaSince(sinceTs: number): {
    chats: ChatSummary[];
    messagesByChat: Record<string, ChatMessage[]>;
    statuses?: StatusItem[];
    calls: CallLogItem[];
    serverTime: number;
  } {
    const serverTime = Date.now();
    const chats: ChatSummary[] = [];
    const messagesByChat: Record<string, ChatMessage[]> = {};

    for (const ch of this.chats.values()) {
      if (ch.lastMessageTimestamp >= sinceTs - 5000) {
        chats.push(ch);
        const list = this.messages.get(ch.jid);
        if (list) {
          const fresh = list.filter((m) => m.timestamp >= sinceTs - 5000 || (m.editedAt ?? 0) >= sinceTs - 5000);
          if (fresh.length > 0) {
            messagesByChat[ch.jid] = fresh;
          }
        }
      }
    }
    // Only send statuses array when a status actually changed since last sync ping (cuts lag & re-renders)
    const statuses =
      this.statusesUpdatedAt >= sinceTs - 5000 || sinceTs <= 0
        ? this.getSortedStatuses().slice(0, 120)
        : undefined;
    const calls = this.getSortedCalls().filter((c) => c.timestamp >= sinceTs - 120_000);
    return { chats, messagesByChat, statuses, calls, serverTime };
  }

  public getPresenceObject(): Record<string, PresenceInfo> {
    const out: Record<string, PresenceInfo> = {};
    for (const [jid, p] of this.presence) {
      out[jid] = p;
    }
    return out;
  }

  public getSortedStatuses(): StatusItem[] {
    return Array.from(this.statuses.values()).sort((a, b) => b.timestamp - a.timestamp);
  }

  public getSortedCalls(): CallLogItem[] {
    return Array.from(this.calls.values()).sort((a, b) => b.timestamp - a.timestamp);
  }
}

export function extFromMime(mimetype?: string): string {
  const mime = (mimetype ?? '').split(';')[0].trim().toLowerCase();
  const map: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'image/gif': '.gif',
    'video/mp4': '.mp4',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'audio/ogg': '.ogg',
    'audio/mpeg': '.mp3',
    'audio/mp4': '.m4a',
    'audio/webm': '.webm',
    'audio/wav': '.wav',
    'application/pdf': '.pdf',
    'text/plain': '.txt',
  };
  return map[mime] ?? '.bin';
}

export function saveMediaBuffer(
  id: string,
  buffer: Buffer,
  mimetype?: string,
  fileName?: string
): { fileName: string; url: string } | null {
  ensureDirs();
  const ext =
    fileName && path.extname(fileName)
      ? path.extname(fileName).replace(/[^a-zA-Z0-9.]/g, '')
      : extFromMime(mimetype);
  const diskName = `${sanitizeId(id)}${ext}`;
  const fullPath = resolveSafeMediaPath(diskName);
  if (!fullPath) return null;
  fs.writeFileSync(fullPath, buffer);
  return { fileName: diskName, url: `/api/media/${encodeURIComponent(diskName)}` };
}

export function findCachedMediaById(id: string): { path: string; mime: string } | null {
  ensureDirs();
  const cleanId = sanitizeId(id);
  try {
    const direct = resolveSafeMediaPath(id);
    if (direct && fs.existsSync(direct) && fs.statSync(direct).isFile()) {
      return { path: direct, mime: mimeFromExt(path.extname(direct)) };
    }
    const files = fs.readdirSync(MEDIA_DIR);
    const matched = files.find((f) => f.startsWith(`${cleanId}.`));
    if (!matched) return null;
    const fp = resolveSafeMediaPath(matched);
    if (!fp || !fs.existsSync(fp)) return null;
    return { path: fp, mime: mimeFromExt(path.extname(fp)) };
  } catch {
    return null;
  }
}

export function mimeFromExt(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.gif':
      return 'image/gif';
    case '.mp4':
      return 'video/mp4';
    case '.mov':
      return 'video/quicktime';
    case '.webm':
      return 'video/webm';
    case '.ogg':
      return 'audio/ogg';
    case '.mp3':
      return 'audio/mpeg';
    case '.m4a':
      return 'audio/mp4';
    case '.wav':
      return 'audio/wav';
    case '.pdf':
      return 'application/pdf';
    case '.txt':
      return 'text/plain; charset=utf-8';
    default:
      return 'application/octet-stream';
  }
}
