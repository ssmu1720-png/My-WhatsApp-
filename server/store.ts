import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { BufferJSON } from 'xspacesocket';
import type {
  CallLogItem,
  ChatLabel,
  ChatMessage,
  ChatSummary,
  ContactRecord,
  PinnedMessageEntry,
  PresenceInfo,
  ReminderItem,
  ScheduledMessageItem,
  SearchMessageHit,
  StatusItem,
} from '../shared/types.ts';

const ROOT_DIR = process.cwd();
export const AUTH_DIR = path.resolve(ROOT_DIR, '.wa_auth');
export const STORE_DIR = path.resolve(ROOT_DIR, '.wa_store');
export const MEDIA_DIR = path.resolve(ROOT_DIR, '.wa_media');
const STATE_FILE = path.resolve(STORE_DIR, 'state.json');
const RAW_MEDIA_FILE = path.resolve(STORE_DIR, 'raw_media.json');
const LOCK_FILE = path.resolve(STORE_DIR, 'lock.json');
const MAX_RAW_MEDIA_PERSIST = 400;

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
  presence?: Record<string, PresenceInfo>;
  pinnedMessages?: Record<string, PinnedMessageEntry[]>;
  scheduledMessages?: ScheduledMessageItem[];
  reminders?: ReminderItem[];
  chatLabels?: ChatLabel[];
  chatLabelAssignments?: Record<string, string[]>;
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
  public pinnedMessages = new Map<string, PinnedMessageEntry[]>();
  public scheduledMessages = new Map<string, ScheduledMessageItem>();
  public reminders = new Map<string, ReminderItem>();
  public chatLabels: ChatLabel[] = [];
  public chatLabelAssignments = new Map<string, string[]>();
  public rawMessages = new Map<string, unknown>(); // in-memory Baileys WAMessage for retries, forwards & media download
  private rawMediaOrder: string[] = [];
  private rawMediaSaveTimer: NodeJS.Timeout | null = null;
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
      if (parsed.presence && typeof parsed.presence === 'object') {
        for (const [jid, info] of Object.entries(parsed.presence)) {
          if (info && typeof info === 'object') {
            this.presence.set(jid, {
              state: 'unavailable',
              lastSeen: info.lastSeen,
              participantJid: info.participantJid,
            });
          }
        }
      }
      if (parsed.pinnedMessages && typeof parsed.pinnedMessages === 'object') {
        for (const [jid, list] of Object.entries(parsed.pinnedMessages)) {
          if (Array.isArray(list) && list.length > 0) {
            this.pinnedMessages.set(jid, list.slice(0, 10));
          }
        }
      }
      if (Array.isArray(parsed.scheduledMessages)) {
        for (const item of parsed.scheduledMessages) {
          if (item && item.id) this.scheduledMessages.set(item.id, item);
        }
      }
      if (Array.isArray(parsed.reminders)) {
        for (const rem of parsed.reminders) {
          if (rem && rem.id) this.reminders.set(rem.id, rem);
        }
      }
      if (Array.isArray(parsed.chatLabels)) {
        this.chatLabels = parsed.chatLabels.filter((l) => l && l.id && l.name).slice(0, 30);
      }
      if (parsed.chatLabelAssignments && typeof parsed.chatLabelAssignments === 'object') {
        for (const [jid, ids] of Object.entries(parsed.chatLabelAssignments)) {
          if (Array.isArray(ids) && ids.length > 0) {
            this.chatLabelAssignments.set(jid, ids.map(String));
          }
        }
      }
    } catch {
      // Ignore corrupt store file and start fresh
    }
    this.loadRawMediaMessages();
  }

  public recordRawMediaMessage(id: string, raw: unknown): void {
    this.rawMessages.set(id, raw);
    this.pruneRawMessagesMemory();
    const idx = this.rawMediaOrder.indexOf(id);
    if (idx >= 0) this.rawMediaOrder.splice(idx, 1);
    this.rawMediaOrder.push(id);
    if (this.rawMediaOrder.length > MAX_RAW_MEDIA_PERSIST) {
      this.rawMediaOrder.splice(0, this.rawMediaOrder.length - MAX_RAW_MEDIA_PERSIST);
    }
    if (!this.rawMediaSaveTimer) {
      this.rawMediaSaveTimer = setTimeout(() => {
        this.rawMediaSaveTimer = null;
        void this.saveRawMediaMessagesAsync();
      }, 4500);
    }
  }

  public pruneRawMessagesMemory(maxSize = 1500): void {
    if (this.rawMessages.size <= maxSize) return;
    const pinned = new Set(this.rawMediaOrder);
    for (const key of this.rawMessages.keys()) {
      if (this.rawMessages.size <= maxSize) break;
      if (pinned.has(key)) continue;
      this.rawMessages.delete(key);
    }
  }

  private loadRawMediaMessages(): void {
    try {
      if (!fs.existsSync(RAW_MEDIA_FILE)) return;
      const rawText = fs.readFileSync(RAW_MEDIA_FILE, 'utf8');
      const parsed = JSON.parse(rawText, BufferJSON.reviver) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object') return;
      for (const [id, msg] of Object.entries(parsed)) {
        this.rawMessages.set(id, msg);
        this.rawMediaOrder.push(id);
      }
      if (this.rawMediaOrder.length > MAX_RAW_MEDIA_PERSIST) {
        this.rawMediaOrder.splice(0, this.rawMediaOrder.length - MAX_RAW_MEDIA_PERSIST);
      }
    } catch {
      // Ignore corrupt raw media cache
    }
  }

  private async saveRawMediaMessagesAsync(): Promise<void> {
    try {
      ensureDirs();
      const obj: Record<string, unknown> = {};
      for (const id of this.rawMediaOrder) {
        const msg = this.rawMessages.get(id);
        if (msg) obj[id] = msg;
      }
      const tmp = `${RAW_MEDIA_FILE}.tmp`;
      const serialized = JSON.stringify(obj, BufferJSON.replacer);
      await fs.promises.writeFile(tmp, serialized, 'utf8');
      await fs.promises.rename(tmp, RAW_MEDIA_FILE);
    } catch {
      // Best-effort persistence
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

      const presenceObj: Record<string, PresenceInfo> = {};
      for (const [k, v] of this.presence) {
        if (v.lastSeen) {
          presenceObj[k] = {
            state: 'unavailable',
            lastSeen: v.lastSeen,
            participantJid: v.participantJid,
          };
        }
      }

      const pinnedObj: Record<string, PinnedMessageEntry[]> = {};
      for (const [k, v] of this.pinnedMessages) {
        if (v.length > 0) pinnedObj[k] = v;
      }
      const labelAssignObj: Record<string, string[]> = {};
      for (const [k, v] of this.chatLabelAssignments) {
        if (v.length > 0) labelAssignObj[k] = v;
      }

      const payload: PersistedState = {
        chats: chatsObj,
        contacts: contactsObj,
        messages: messagesObj,
        statuses,
        calls,
        lidToPn: lidToPnObj,
        blockedJids: Array.from(this.blockedJids),
        presence: presenceObj,
        pinnedMessages: pinnedObj,
        scheduledMessages: Array.from(this.scheduledMessages.values()).slice(-120),
        reminders: Array.from(this.reminders.values()).slice(-120),
        chatLabels: this.chatLabels.slice(0, 30),
        chatLabelAssignments: labelAssignObj,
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
    this.pinnedMessages.clear();
    this.scheduledMessages.clear();
    this.reminders.clear();
    this.chatLabels = [];
    this.chatLabelAssignments.clear();
    this.rawMessages.clear();
    this.rawMediaOrder = [];
    this.avatarCache.clear();
    try {
      if (fs.existsSync(STATE_FILE)) fs.unlinkSync(STATE_FILE);
      if (fs.existsSync(RAW_MEDIA_FILE)) fs.unlinkSync(RAW_MEDIA_FILE);
      if (fs.existsSync(LOCK_FILE)) fs.unlinkSync(LOCK_FILE);
    } catch {
      // ignore
    }
    this.clearMediaCache();
  }

  public getPinnedMessagesObject(): Record<string, PinnedMessageEntry[]> {
    const out: Record<string, PinnedMessageEntry[]> = {};
    const now = Date.now();
    for (const [jid, list] of this.pinnedMessages) {
      const valid = list.filter((p) => !p.expiresAt || p.expiresAt > now);
      if (valid.length > 0) out[jid] = valid;
    }
    return out;
  }

  public getChatLabelAssignmentsObject(): Record<string, string[]> {
    const out: Record<string, string[]> = {};
    for (const [jid, ids] of this.chatLabelAssignments) {
      if (ids.length > 0) out[jid] = ids;
    }
    return out;
  }

  public getLockStatus(): { enabled: boolean } {
    try {
      if (!fs.existsSync(LOCK_FILE)) return { enabled: false };
      const parsed = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')) as {
        hash?: string;
        salt?: string;
      };
      return { enabled: Boolean(parsed?.hash && parsed?.salt) };
    } catch {
      return { enabled: false };
    }
  }

  private hashPin(pin: string, saltHex: string): Buffer {
    return crypto.scryptSync(pin, Buffer.from(saltHex, 'hex'), 32);
  }

  public setLockPin(pin: string, currentPin?: string): void {
    const clean = pin.trim();
    if (!/^\d{4,6}$/.test(clean)) {
      throw new Error('Passcode must be 4 to 6 digits.');
    }
    if (this.getLockStatus().enabled && !this.verifyLockPin(currentPin || '')) {
      throw new Error('Current passcode is incorrect.');
    }
    ensureDirs();
    const saltHex = crypto.randomBytes(16).toString('hex');
    const hashHex = this.hashPin(clean, saltHex).toString('hex');
    const tmp = `${LOCK_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ salt: saltHex, hash: hashHex, updatedAt: Date.now() }), 'utf8');
    fs.renameSync(tmp, LOCK_FILE);
  }

  public verifyLockPin(pin: string): boolean {
    try {
      if (!fs.existsSync(LOCK_FILE)) return true;
      const parsed = JSON.parse(fs.readFileSync(LOCK_FILE, 'utf8')) as {
        hash?: string;
        salt?: string;
      };
      if (!parsed?.hash || !parsed?.salt) return true;
      const expected = Buffer.from(parsed.hash, 'hex');
      const actual = this.hashPin(pin.trim(), parsed.salt);
      if (expected.length !== actual.length) return false;
      return crypto.timingSafeEqual(expected, actual);
    } catch {
      return false;
    }
  }

  public disableLockPin(currentPin: string): void {
    if (this.getLockStatus().enabled && !this.verifyLockPin(currentPin)) {
      throw new Error('Current passcode is incorrect.');
    }
    try {
      if (fs.existsSync(LOCK_FILE)) fs.unlinkSync(LOCK_FILE);
    } catch {
      // ignore
    }
  }

  public getMediaCacheStats(): { fileCount: number; totalBytes: number } {
    ensureDirs();
    let fileCount = 0;
    let totalBytes = 0;
    try {
      for (const f of fs.readdirSync(MEDIA_DIR)) {
        const fp = resolveSafeMediaPath(f);
        if (!fp) continue;
        const st = fs.statSync(fp);
        if (st.isFile()) {
          fileCount += 1;
          totalBytes += st.size;
        }
      }
    } catch {
      // ignore
    }
    return { fileCount, totalBytes };
  }

  public clearMediaCache(): { deletedFiles: number; freedBytes: number } {
    ensureDirs();
    let deletedFiles = 0;
    let freedBytes = 0;
    try {
      for (const f of fs.readdirSync(MEDIA_DIR)) {
        const fp = resolveSafeMediaPath(f);
        if (!fp || !fs.existsSync(fp)) continue;
        const st = fs.statSync(fp);
        if (st.isFile()) {
          freedBytes += st.size;
          fs.unlinkSync(fp);
          deletedFiles += 1;
        }
      }
    } catch {
      // ignore
    }
    return { deletedFiles, freedBytes };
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
          ? {
              ...prev.media,
              ...msg.media,
              url: msg.media.url ?? prev.media?.url,
              thumbUrl: msg.media.thumbUrl ?? prev.media?.thumbUrl,
            }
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
    presence: Record<string, PresenceInfo>;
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
    return {
      chats,
      messagesByChat,
      statuses,
      calls,
      presence: this.getPresenceObject(),
      serverTime,
    };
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
    'image/svg+xml': '.svg',
    'video/mp4': '.mp4',
    'video/x-m4v': '.m4v',
    'video/3gpp': '.3gp',
    'video/webm': '.webm',
    'video/quicktime': '.mov',
    'audio/ogg': '.ogg',
    'audio/opus': '.opus',
    'audio/aac': '.aac',
    'audio/mpeg': '.mp3',
    'audio/mp4': '.m4a',
    'audio/x-m4a': '.m4a',
    'audio/webm': '.webm',
    'audio/wav': '.wav',
    'application/pdf': '.pdf',
    'text/plain': '.txt',
  };
  return map[mime] ?? '.bin';
}

export function detectMimeFromBuffer(buffer: Buffer, fallback?: string): string {
  if (buffer.length >= 12) {
    // WebP: RIFF....WEBP
    if (
      buffer[0] === 0x52 &&
      buffer[1] === 0x49 &&
      buffer[2] === 0x46 &&
      buffer[3] === 0x46 &&
      buffer[8] === 0x57 &&
      buffer[9] === 0x45 &&
      buffer[10] === 0x42 &&
      buffer[11] === 0x50
    ) {
      return 'image/webp';
    }
    // MP4 / MOV / 3GP: ....ftyp
    if (buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70) {
      const brand = buffer.subarray(8, 12).toString('ascii').toLowerCase();
      if (brand.startsWith('m4a')) return 'audio/mp4';
      if (brand.startsWith('qt')) return 'video/quicktime';
      if (brand.startsWith('3gp')) return 'video/3gpp';
      return 'video/mp4';
    }
  }
  if (buffer.length >= 4) {
    // JPEG
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
    // PNG
    if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
      return 'image/png';
    }
    // GIF
    if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x38) {
      return 'image/gif';
    }
    // OGG
    if (buffer[0] === 0x4f && buffer[1] === 0x67 && buffer[2] === 0x67 && buffer[3] === 0x53) {
      return 'audio/ogg; codecs=opus';
    }
    // WebM / Matroska
    if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
      return fallback?.startsWith('audio/') ? 'audio/webm' : 'video/webm';
    }
    // PDF
    if (buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46) {
      return 'application/pdf';
    }
    // MP3 (ID3 or MPEG sync)
    if (
      (buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) ||
      (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
    ) {
      return 'audio/mpeg';
    }
  }
  const cleanFallback = (fallback ?? '').split(';')[0].trim().toLowerCase();
  if (cleanFallback && cleanFallback !== 'application/octet-stream') {
    return fallback!;
  }
  return 'application/octet-stream';
}

export function saveMediaBuffer(
  id: string,
  buffer: Buffer,
  mimetype?: string,
  fileName?: string
): { fileName: string; url: string } | null {
  if (!buffer || buffer.length === 0) return null;
  ensureDirs();
  const detectedMime = detectMimeFromBuffer(buffer, mimetype);
  const rawExt = fileName && path.extname(fileName) ? path.extname(fileName).replace(/[^a-zA-Z0-9.]/g, '') : '';
  const mimeExt = extFromMime(detectedMime);
  const ext = mimeExt !== '.bin' ? mimeExt : rawExt || '.bin';
  const diskName = `${sanitizeId(id)}${ext}`;
  const fullPath = resolveSafeMediaPath(diskName);
  if (!fullPath) return null;
  fs.writeFileSync(fullPath, buffer);
  return { fileName: diskName, url: `/api/media/${encodeURIComponent(diskName)}` };
}

export function saveMediaThumbnail(
  id: string,
  thumb: Uint8Array | Buffer | string | null | undefined,
  hintMime?: string
): { fileName: string; url: string } | null {
  if (!thumb) return null;
  let buf: Buffer | null = null;
  if (Buffer.isBuffer(thumb)) buf = thumb;
  else if (thumb instanceof Uint8Array) buf = Buffer.from(thumb);
  else if (typeof thumb === 'string' && thumb.length > 0) {
    try {
      buf = Buffer.from(thumb.includes(',') ? thumb.split(',')[1] : thumb, 'base64');
    } catch {
      return null;
    }
  }
  if (!buf || buf.length < 32 || buf.length > 512 * 1024) return null;
  ensureDirs();
  const mime = detectMimeFromBuffer(buf, hintMime || 'image/jpeg');
  const ext = mime === 'image/png' ? '.png' : mime === 'image/webp' ? '.webp' : '.jpg';
  const diskName = `${sanitizeId(id)}__thumb${ext}`;
  const fullPath = resolveSafeMediaPath(diskName);
  if (!fullPath) return null;
  try {
    fs.writeFileSync(fullPath, buf);
    return {
      fileName: diskName,
      url: `/api/media/${encodeURIComponent(id)}?thumb=1`,
    };
  } catch {
    return null;
  }
}

export function findCachedThumbnailById(id: string): { path: string; mime: string } | null {
  ensureDirs();
  const cleanId = sanitizeId(id.replace(/\.[^/.]+$/, ''));
  try {
    for (const ext of ['.jpg', '.png', '.webp']) {
      const fp = resolveSafeMediaPath(`${cleanId}__thumb${ext}`);
      if (fp && fs.existsSync(fp) && fs.statSync(fp).size > 0) {
        return { path: fp, mime: mimeFromExt(ext) };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function copyCachedMedia(sourceId: string, targetId: string): { fileName: string; url: string } | null {
  const existing = findCachedMediaById(sourceId);
  if (!existing) return null;
  const ext = path.extname(existing.path) || '.bin';
  const diskName = `${sanitizeId(targetId)}${ext}`;
  const dest = resolveSafeMediaPath(diskName);
  if (!dest) return null;
  try {
    fs.copyFileSync(existing.path, dest);
    const thumb = findCachedThumbnailById(sourceId);
    if (thumb) {
      const tExt = path.extname(thumb.path) || '.jpg';
      const tDest = resolveSafeMediaPath(`${sanitizeId(targetId)}__thumb${tExt}`);
      if (tDest) fs.copyFileSync(thumb.path, tDest);
    }
    return { fileName: diskName, url: `/api/media/${encodeURIComponent(targetId)}` };
  } catch {
    return null;
  }
}

export function findCachedMediaById(id: string): { path: string; mime: string } | null {
  ensureDirs();
  const cleanId = sanitizeId(id);
  const baseId = sanitizeId(id.replace(/\.[^/.]+$/, ''));
  try {
    const direct = resolveSafeMediaPath(id);
    if (direct && fs.existsSync(direct) && fs.statSync(direct).isFile()) {
      const st = fs.statSync(direct);
      if (st.size > 0) {
        return { path: direct, mime: mimeFromExt(path.extname(direct)) };
      }
    }
    const files = fs.readdirSync(MEDIA_DIR);
    const matched = files.find(
      (f) =>
        !f.includes('__thumb.') &&
        (f.startsWith(`${cleanId}.`) || (baseId !== cleanId && f.startsWith(`${baseId}.`)))
    );
    if (!matched) return null;
    const fp = resolveSafeMediaPath(matched);
    if (!fp || !fs.existsSync(fp)) return null;
    if (fs.statSync(fp).size === 0) return null;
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
    case '.svg':
      return 'image/svg+xml';
    case '.mp4':
      return 'video/mp4';
    case '.m4v':
      return 'video/x-m4v';
    case '.3gp':
      return 'video/3gpp';
    case '.mov':
      return 'video/quicktime';
    case '.webm':
      return 'video/webm';
    case '.ogg':
    case '.oga':
    case '.opus':
      return 'audio/ogg; codecs=opus';
    case '.aac':
      return 'audio/aac';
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
