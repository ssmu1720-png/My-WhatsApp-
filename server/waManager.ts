import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  Browsers,
  DEF_MEDIA_HOST,
  DisconnectReason,
  downloadContentFromMessage,
  downloadMediaMessage,
  downloadViewOnceMessage,
  fetchLatestBaileysVersion,
  jidNormalizedUser,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
} from 'xspacesocket';
import type { WAMessage, WASocket, proto } from 'xspacesocket';
import { Boom } from '@hapi/boom';
import NodeCache from '@cacheable/node-cache';
import pino from 'pino';
import QRCode from 'qrcode';
import {
  AUTH_DIR,
  LocalStore,
  copyCachedMedia,
  detectMimeFromBuffer,
  ensureDirs,
  findCachedMediaById,
  findCachedThumbnailById,
  jidToPhone,
  safeHttpsUrl,
  saveMediaBuffer,
  saveMediaThumbnail,
} from './store.ts';
import type {
  CallLogItem,
  ChatLabel,
  ChatMessage,
  ChatSummary,
  ConnectionSnapshot,
  ContactRecord,
  GroupDetails,
  InitialAppPayload,
  MeProfile,
  MessageAck,
  MessageKind,
  PinnedMessageEntry,
  PresenceInfo,
  PrivacySettings,
  QuotedInfo,
  ReminderItem,
  ScheduledMessageItem,
  ServerEvent,
  StatusItem,
} from '../shared/types.ts';

type Listener = (event: ServerEvent) => void;

const silentLogger = pino({ level: 'silent' });
const msgRetryCounterCache = new NodeCache({ stdTTL: 600, checkperiod: 120 });

const ACK_MAP: Record<number, MessageAck> = {
  0: 'error',
  1: 'pending',
  2: 'sent',
  3: 'delivered',
  4: 'read',
  5: 'played',
};

function toNumberTs(val: unknown): number {
  if (typeof val === 'number') {
    return val > 1e12 ? val : val * 1000;
  }
  if (typeof val === 'bigint') {
    const n = Number(val);
    return n > 1e12 ? n : n * 1000;
  }
  if (
    val &&
    typeof val === 'object' &&
    'toNumber' in val &&
    typeof (val as { toNumber: () => number }).toNumber === 'function'
  ) {
    const n = (val as { toNumber: () => number }).toNumber();
    return n > 1e12 ? n : n * 1000;
  }
  return Date.now();
}

function unwrapMessageContent(raw: proto.IMessage | null | undefined): {
  content: proto.IMessage | null | undefined;
  isViewOnce: boolean;
} {
  if (!raw) return { content: null, isViewOnce: false };
  let isViewOnce = false;
  let cur: proto.IMessage | null | undefined = raw;

  for (let i = 0; i < 4 && cur; i++) {
    if (cur.ephemeralMessage?.message) {
      cur = cur.ephemeralMessage.message;
      continue;
    }
    if (cur.viewOnceMessage?.message) {
      isViewOnce = true;
      cur = cur.viewOnceMessage.message;
      continue;
    }
    if (cur.viewOnceMessageV2?.message) {
      isViewOnce = true;
      cur = cur.viewOnceMessageV2.message;
      continue;
    }
    if (cur.viewOnceMessageV2Extension?.message) {
      isViewOnce = true;
      cur = cur.viewOnceMessageV2Extension.message;
      continue;
    }
    if (cur.documentWithCaptionMessage?.message) {
      cur = cur.documentWithCaptionMessage.message;
      continue;
    }
    if (cur.editedMessage?.message?.protocolMessage?.editedMessage) {
      cur = cur.editedMessage.message.protocolMessage.editedMessage;
      continue;
    }
    break;
  }
  return { content: cur, isViewOnce };
}

function toBufferMaybe(val: unknown): Buffer | undefined {
  if (!val) return undefined;
  if (Buffer.isBuffer(val)) return val;
  if (val instanceof Uint8Array) return Buffer.from(val);
  if (typeof val === 'string') {
    try {
      const buf = Buffer.from(val, 'base64');
      return buf.length > 0 ? buf : undefined;
    } catch {
      return undefined;
    }
  }
  if (typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    if (rec.type === 'Buffer' && Array.isArray(rec.data)) {
      return Buffer.from(rec.data as number[]);
    }
    if (typeof rec.data === 'string') {
      try {
        return Buffer.from(rec.data, 'base64');
      } catch {
        return undefined;
      }
    }
    const keys = Object.keys(rec);
    if (keys.length > 0 && keys.every((k) => /^\d+$/.test(k))) {
      const arr = new Uint8Array(keys.length);
      for (let i = 0; i < keys.length; i++) {
        arr[i] = Number(rec[String(i)] ?? 0);
      }
      return Buffer.from(arr);
    }
  }
  return undefined;
}

type DownloadMediaType = 'image' | 'video' | 'audio' | 'sticker' | 'document';

function extractDownloadDescriptor(raw: WAMessage): {
  mediaType: DownloadMediaType;
  mediaObj: Record<string, unknown>;
  mediaKey?: Buffer;
  directPath?: string;
  url?: string;
  mimetype?: string;
  fileName?: string;
  isViewOnce: boolean;
} | null {
  const { content, isViewOnce } = unwrapMessageContent(raw.message);
  if (!content) return null;

  const candidates: Array<{ type: DownloadMediaType; obj: unknown; defaultMime: string }> = [
    { type: 'image', obj: content.imageMessage, defaultMime: 'image/jpeg' },
    { type: 'video', obj: content.videoMessage, defaultMime: 'video/mp4' },
    { type: 'sticker', obj: content.stickerMessage, defaultMime: 'image/webp' },
    { type: 'audio', obj: content.audioMessage, defaultMime: 'audio/ogg; codecs=opus' },
    { type: 'document', obj: content.documentMessage, defaultMime: 'application/octet-stream' },
  ];

  for (const c of candidates) {
    if (!c.obj || typeof c.obj !== 'object') continue;
    const obj = c.obj as Record<string, unknown>;
    const mediaKey = toBufferMaybe(obj.mediaKey);
    const directPath =
      typeof obj.directPath === 'string' && obj.directPath.startsWith('/')
        ? obj.directPath
        : undefined;
    const url =
      typeof obj.url === 'string' && /^https?:\/\//i.test(obj.url) ? obj.url : undefined;
    const mimetype =
      typeof obj.mimetype === 'string' && obj.mimetype ? obj.mimetype : c.defaultMime;
    const fileName =
      typeof obj.fileName === 'string' && obj.fileName ? obj.fileName : undefined;
    return {
      mediaType: c.type,
      mediaObj: obj,
      mediaKey,
      directPath,
      url,
      mimetype,
      fileName,
      isViewOnce,
    };
  }
  return null;
}

function previewForMessage(kind: MessageKind, text: string, fileName?: string): string {
  switch (kind) {
    case 'image':
      return text ? `Photo: ${text}` : 'Photo';
    case 'video':
      return text ? `Video: ${text}` : 'Video';
    case 'audio':
      return 'Voice message';
    case 'sticker':
      return 'Sticker';
    case 'document':
      return fileName ? `Document: ${fileName}` : 'Document';
    case 'poll':
      return text ? `Poll: ${text}` : 'Poll';
    case 'location':
      return text ? `Location: ${text}` : 'Location';
    case 'contact':
      return text ? `Contact: ${text}` : 'Contact card';
    case 'revoked':
      return 'This message was deleted';
    default:
      return text || '';
  }
}

export class WhatsAppManager {
  public readonly store = new LocalStore();
  private sock: WASocket | null = null;
  private listeners = new Set<Listener>();
  private reconnectTimer: NodeJS.Timeout | null = null;
  private reconnectAttempts = 0;
  private isConnecting = false;
  private manualClose = false;
  private qrAttempts = 0;
  private cachedWaVersion: { version: [number, number, number]; fetchedAt: number } | null = null;
  private credsSaveQueue: Promise<void> = Promise.resolve();
  private avatarInFlight = new Map<string, Promise<string | null>>();
  private mediaInFlight = new Map<string, Promise<{ path: string; mime: string } | null>>();
  private mediaPrefetchQueue: Array<{ id: string; chatJid?: string; isStatus?: boolean }> = [];
  private mediaPrefetchActive = 0;
  private mediaPrefetchQueued = new Set<string>();

  private connection: ConnectionSnapshot = {
    status: 'idle',
    qrDataUrl: null,
    pairingCode: null,
    pairingPhone: null,
    errorMessage: null,
    me: null,
    syncProgress: null,
    library: 'Casper-Tech Baileys (xspacesocket 1.3.4)',
  };

  private schedulerTimer: NodeJS.Timeout | null = null;

  constructor() {
    ensureDirs();
    if (this.hasSavedSession()) {
      setTimeout(() => {
        void this.connect();
      }, 400);
    }
    this.schedulerTimer = setInterval(() => {
      void this.processDueScheduledMessages();
    }, 15_000);
    this.schedulerTimer.unref?.();
  }

  public hasSavedSession(): boolean {
    return fs.existsSync(path.resolve(AUTH_DIR, 'creds.json'));
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: ServerEvent): void {
    for (const listener of this.listeners) {
      try {
        listener(event);
      } catch {
        // ignore broken listener
      }
    }
  }

  private updateConnection(patch: Partial<ConnectionSnapshot>): void {
    this.connection = { ...this.connection, ...patch };
    this.emit({ type: 'connection:update', payload: this.connection });
  }

  public getConnectionSnapshot(): ConnectionSnapshot {
    return this.connection;
  }

  public getInitialPayload(): InitialAppPayload {
    return {
      connection: this.connection,
      chats: this.store.getSortedChats(600),
      contacts: this.store.getContactsObject(1200),
      messagesByChat: this.store.getSnapshotMessages(35, 25),
      presence: this.store.getPresenceObject(),
      statuses: this.store.getSortedStatuses(),
      calls: this.store.getSortedCalls(),
      blockedJids: Array.from(this.store.blockedJids),
      pinnedMessages: this.store.getPinnedMessagesObject(),
      scheduledMessages: Array.from(this.store.scheduledMessages.values()).sort(
        (a, b) => a.scheduledFor - b.scheduledFor
      ),
      reminders: Array.from(this.store.reminders.values()).sort(
        (a, b) => a.remindAt - b.remindAt
      ),
      chatLabels: this.store.chatLabels,
      chatLabelAssignments: this.store.getChatLabelAssignmentsObject(),
    };
  }

  public getDeltaSince(sinceTs: number) {
    return {
      connection: this.connection,
      ...this.store.getDeltaSince(sinceTs),
      blockedJids: Array.from(this.store.blockedJids),
    };
  }

  public async connect(opts?: { forceNewQr?: boolean }): Promise<ConnectionSnapshot> {
    if (this.isConnecting) return this.connection;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    if (opts?.forceNewQr) {
      await this.destroySocket(true);
      this.qrAttempts = 0;
    } else if (this.sock && this.connection.status === 'open') {
      return this.connection;
    } else {
      await this.destroySocket(false);
    }

    this.isConnecting = true;
    this.manualClose = false;
    this.updateConnection({
      status: 'connecting',
      errorMessage: null,
      qrDataUrl: null,
      pairingCode: opts?.forceNewQr ? null : this.connection.pairingCode,
    });

    try {
      ensureDirs();
      const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);

      let version: [number, number, number] | undefined;
      const now = Date.now();
      if (this.cachedWaVersion && now - this.cachedWaVersion.fetchedAt < 6 * 3600 * 1000) {
        version = this.cachedWaVersion.version;
      } else {
        try {
          const fetched = await fetchLatestBaileysVersion();
          version = fetched.version;
          this.cachedWaVersion = { version, fetchedAt: now };
        } catch {
          version = this.cachedWaVersion?.version;
        }
      }

      const sock = makeWASocket({
        version,
        logger: silentLogger,
        browser: Browsers.ubuntu('Chrome'),
        printQRInTerminal: false,
        auth: {
          creds: state.creds,
          keys: makeCacheableSignalKeyStore(state.keys, silentLogger),
        },
        msgRetryCounterCache: msgRetryCounterCache as never,
        generateHighQualityLinkPreview: false,
        syncFullHistory: false,
        markOnlineOnConnect: true,
        keepAliveIntervalMs: 25_000,
        connectTimeoutMs: 60_000,
        defaultQueryTimeoutMs: 60_000,
        retryRequestDelayMs: 500,
        fireInitQueries: true,
        getMessage: async (key) => {
          if (!key.id) return undefined;
          const raw = this.store.rawMessages.get(key.id) as WAMessage | undefined;
          return raw?.message ?? undefined;
        },
      });

      this.sock = sock;

      // Serialize creds.json writes so rapid auth updates never corrupt the session file
      sock.ev.on('creds.update', () => {
        this.credsSaveQueue = this.credsSaveQueue
          .then(async () => {
            await saveCreds();
          })
          .catch(() => {
            // keep queue alive on transient fs error
          });
      });

      sock.ev.on('connection.update', async (update) => {
        const { connection, lastDisconnect, qr } = update;

        if (qr) {
          this.qrAttempts += 1;
          try {
            const dataUrl = await QRCode.toDataURL(qr, {
              width: 320,
              margin: 2,
              errorCorrectionLevel: 'M',
              color: {
                dark: '#111b21',
                light: '#ffffff',
              },
            });
            if (this.connection.status !== 'pairing') {
              this.updateConnection({
                status: 'qr',
                qrDataUrl: dataUrl,
                errorMessage: null,
              });
            } else {
              this.connection = { ...this.connection, qrDataUrl: dataUrl };
              this.emit({ type: 'connection:update', payload: this.connection });
            }
          } catch {
            this.updateConnection({
              status: 'error',
              errorMessage: 'Failed to render QR code.',
            });
          }
        }

        if (connection === 'open') {
          this.qrAttempts = 0;
          this.reconnectAttempts = 0;
          const rawUser = sock.user;
          const jid = rawUser?.id ? jidNormalizedUser(rawUser.id) : '';
          const me: MeProfile = {
            jid,
            name: rawUser?.name || rawUser?.notify || jidToPhone(jid) || 'You',
            phone: jidToPhone(jid),
            about: 'Hey there! I am using WhatsApp.',
          };

          this.updateConnection({
            status: 'open',
            qrDataUrl: null,
            pairingCode: null,
            pairingPhone: null,
            errorMessage: null,
            me,
            syncProgress: null,
          });

          void this.refreshOwnProfile(jid);
          void this.syncParticipatingGroups();
          void this.syncBlocklist();
          setTimeout(() => {
            const recentDirect = this.store
              .getSortedChats(40)
              .filter((c) => !c.isGroup && !c.isNewsletter && !c.isBroadcast)
              .slice(0, 20)
              .map((c) => c.jid);
            if (recentDirect.length > 0) {
              void this.subscribePresenceBatch(recentDirect);
            }
          }, 1200);
        }

        if (connection === 'close') {
          const statusCode = (lastDisconnect?.error as Boom | undefined)?.output?.statusCode;
          const reasonMsg =
            (lastDisconnect?.error as Error | undefined)?.message ?? 'Connection closed.';

          if (this.manualClose) return;

          // Only treat explicit device unlink (loggedOut) as logged out — NEVER wipe cached chat history automatically
          if (statusCode === DisconnectReason.loggedOut) {
            this.reconnectAttempts = 0;
            this.clearAuthFolder();
            this.updateConnection({
              status: 'logged_out',
              qrDataUrl: null,
              pairingCode: null,
              me: null,
              errorMessage:
                'Device was unlinked from WhatsApp. Scan a new QR code or use a pairing code to reconnect (your chat history is kept safe).',
            });
            return;
          }

          if (statusCode === DisconnectReason.restartRequired || statusCode === 515) {
            this.reconnectAttempts = 0;
            this.scheduleReconnect(1000);
            return;
          }

          // Another session briefly replaced this socket (440) — back off gently instead of fighting it
          if (statusCode === DisconnectReason.connectionReplaced || statusCode === 440) {
            this.updateConnection({
              status: 'connecting',
              errorMessage: 'Session paused momentarily — reconnecting cleanly…',
            });
            this.scheduleReconnect(12_000);
            return;
          }

          if (!this.hasSavedSession() && this.qrAttempts >= 6) {
            this.updateConnection({
              status: 'idle',
              qrDataUrl: null,
              errorMessage: 'QR code expired. Click Refresh QR Code to try again.',
            });
            return;
          }

          const delay = Math.min(30_000, Math.round(1200 * Math.pow(1.7, this.reconnectAttempts)));
          this.reconnectAttempts += 1;
          this.updateConnection({
            status: 'connecting',
            errorMessage: statusCode ? `Reconnecting (${statusCode})…` : reasonMsg,
          });
          this.scheduleReconnect(delay);
        }
      });

      sock.ev.on('messaging-history.set', ({ chats, contacts, messages, progress }) => {
        if (typeof progress === 'number') {
          this.updateConnection({ syncProgress: progress });
        }

        const contactUpdates: ContactRecord[] = [];
        for (const c of contacts ?? []) {
          if (!c.id) continue;
          const normId = jidNormalizedUser(c.id);
          if (c.lid && c.phoneNumber) {
            this.store.linkLidPn(jidNormalizedUser(c.lid), jidNormalizedUser(c.phoneNumber));
          } else if (c.lid && normId.endsWith('@s.whatsapp.net')) {
            this.store.linkLidPn(jidNormalizedUser(c.lid), normId);
          } else if (c.phoneNumber && normId.endsWith('@lid')) {
            this.store.linkLidPn(normId, jidNormalizedUser(c.phoneNumber));
          }

          const prev = this.store.contacts.get(normId);
          const merged: ContactRecord = {
            ...prev,
            jid: normId,
            lid: c.lid ? jidNormalizedUser(c.lid) : prev?.lid,
            name: c.name || prev?.name,
            notify: c.notify || prev?.notify,
            verifiedName: c.verifiedName || prev?.verifiedName,
            phone:
              c.phoneNumber
                ? jidToPhone(jidNormalizedUser(c.phoneNumber))
                : this.store.resolvePhoneForJid(normId) ?? prev?.phone,
          };
          this.store.contacts.set(normId, merged);
          contactUpdates.push(merged);
        }
        if (contactUpdates.length > 0) {
          this.emit({ type: 'contacts:upsert', payload: contactUpdates });
        }

        const chatUpdates: ChatSummary[] = [];
        for (const ch of chats ?? []) {
          if (!ch.id) continue;
          const jid = jidNormalizedUser(ch.id);
          if (jid === 'status@broadcast') continue;
          const summary = this.store.upsertChat({
            jid,
            name: ch.name || undefined,
            unreadCount:
              typeof ch.unreadCount === 'number' && ch.unreadCount >= 0 ? ch.unreadCount : undefined,
            lastMessageTimestamp: ch.conversationTimestamp
              ? toNumberTs(ch.conversationTimestamp)
              : undefined,
            pinned: Boolean(ch.pinned),
            archived: Boolean(ch.archived),
            mutedUntil: ch.muteEndTime ? toNumberTs(ch.muteEndTime) : 0,
            ephemeralExpiration:
              typeof ch.ephemeralExpiration === 'number' ? ch.ephemeralExpiration : undefined,
          });
          chatUpdates.push(summary);
        }
        if (chatUpdates.length > 0) {
          this.emit({ type: 'chats:upsert', payload: chatUpdates });
        }

        for (const m of messages ?? []) {
          this.ingestWAMessage(m, false);
        }

        // Reconcile saved phone-book names across all chats, statuses & calls after history sync
        const reconciled = this.store.reconcileSavedNames();
        if (reconciled.chats.length > 0) this.emit({ type: 'chats:upsert', payload: reconciled.chats });
        if (reconciled.statuses.length > 0) this.emit({ type: 'status:upsert', payload: reconciled.statuses });
        if (reconciled.calls.length > 0) this.emit({ type: 'call:upsert', payload: reconciled.calls });

        this.store.scheduleSave();
      });

      sock.ev.on('contacts.upsert', (contacts) => {
        const updated: ContactRecord[] = [];
        for (const c of contacts) {
          if (!c.id) continue;
          const jid = jidNormalizedUser(c.id);
          if (c.lid && c.phoneNumber) {
            this.store.linkLidPn(jidNormalizedUser(c.lid), jidNormalizedUser(c.phoneNumber));
          } else if (c.lid && jid.endsWith('@s.whatsapp.net')) {
            this.store.linkLidPn(jidNormalizedUser(c.lid), jid);
          } else if (c.phoneNumber && jid.endsWith('@lid')) {
            this.store.linkLidPn(jid, jidNormalizedUser(c.phoneNumber));
          }
          const prev = this.store.contacts.get(jid);
          const rec: ContactRecord = {
            ...prev,
            jid,
            lid: c.lid ? jidNormalizedUser(c.lid) : prev?.lid,
            name: c.name || prev?.name,
            notify: c.notify || prev?.notify,
            verifiedName: c.verifiedName || prev?.verifiedName,
            phone:
              c.phoneNumber
                ? jidToPhone(jidNormalizedUser(c.phoneNumber))
                : this.store.resolvePhoneForJid(jid) ?? prev?.phone,
          };
          this.store.contacts.set(jid, rec);
          updated.push(rec);
        }
        if (updated.length > 0) {
          this.emit({ type: 'contacts:upsert', payload: updated });
          const targetJids = new Set<string>();
          for (const rec of updated) {
            targetJids.add(rec.jid);
            const alt = this.store.getAltJid(rec.jid);
            if (alt) targetJids.add(alt);
          }
          const reconciled = this.store.reconcileSavedNames(Array.from(targetJids));
          if (reconciled.chats.length > 0) this.emit({ type: 'chats:upsert', payload: reconciled.chats });
          if (reconciled.statuses.length > 0) this.emit({ type: 'status:upsert', payload: reconciled.statuses });
          if (reconciled.calls.length > 0) this.emit({ type: 'call:upsert', payload: reconciled.calls });
          this.store.scheduleSave();
        }
      });

      sock.ev.on('contacts.update', (contacts) => {
        const updated: ContactRecord[] = [];
        for (const c of contacts) {
          if (!c.id) continue;
          const jid = jidNormalizedUser(c.id);
          if (c.lid && c.phoneNumber) {
            this.store.linkLidPn(jidNormalizedUser(c.lid), jidNormalizedUser(c.phoneNumber));
          } else if (c.lid && jid.endsWith('@s.whatsapp.net')) {
            this.store.linkLidPn(jidNormalizedUser(c.lid), jid);
          } else if (c.phoneNumber && jid.endsWith('@lid')) {
            this.store.linkLidPn(jid, jidNormalizedUser(c.phoneNumber));
          }
          const prev = this.store.contacts.get(jid);
          const rec: ContactRecord = {
            ...prev,
            jid,
            lid: c.lid ? jidNormalizedUser(c.lid) : prev?.lid,
            name: c.name || prev?.name,
            notify: c.notify || prev?.notify,
            verifiedName: c.verifiedName || prev?.verifiedName,
            avatarUrl:
              c.imgUrl && c.imgUrl !== 'changed' && c.imgUrl !== 'removed'
                ? safeHttpsUrl(c.imgUrl)
                : prev?.avatarUrl,
            phone: this.store.resolvePhoneForJid(jid) ?? prev?.phone,
          };
          this.store.contacts.set(jid, rec);
          updated.push(rec);
        }
        if (updated.length > 0) {
          this.emit({ type: 'contacts:upsert', payload: updated });
          const targetJids = new Set<string>();
          for (const rec of updated) {
            targetJids.add(rec.jid);
            const alt = this.store.getAltJid(rec.jid);
            if (alt) targetJids.add(alt);
          }
          const reconciled = this.store.reconcileSavedNames(Array.from(targetJids));
          if (reconciled.chats.length > 0) this.emit({ type: 'chats:upsert', payload: reconciled.chats });
          if (reconciled.statuses.length > 0) this.emit({ type: 'status:upsert', payload: reconciled.statuses });
          if (reconciled.calls.length > 0) this.emit({ type: 'call:upsert', payload: reconciled.calls });
          this.store.scheduleSave();
        }
      });

      sock.ev.on('chats.upsert', (chats) => {
        const out: ChatSummary[] = [];
        for (const ch of chats) {
          if (!ch.id) continue;
          const jid = jidNormalizedUser(ch.id);
          if (jid === 'status@broadcast') continue;
          out.push(
            this.store.upsertChat({
              jid,
              name: ch.name || undefined,
              unreadCount:
                typeof ch.unreadCount === 'number' && ch.unreadCount >= 0
                  ? ch.unreadCount
                  : undefined,
              lastMessageTimestamp: ch.conversationTimestamp
                ? toNumberTs(ch.conversationTimestamp)
                : undefined,
              pinned: Boolean(ch.pinned),
              archived: Boolean(ch.archived),
              mutedUntil: ch.muteEndTime ? toNumberTs(ch.muteEndTime) : 0,
              ephemeralExpiration:
                typeof ch.ephemeralExpiration === 'number' ? ch.ephemeralExpiration : undefined,
            })
          );
        }
        if (out.length > 0) this.emit({ type: 'chats:upsert', payload: out });
      });

      sock.ev.on('chats.update', (updates) => {
        const out: ChatSummary[] = [];
        for (const u of updates) {
          if (!u.id) continue;
          const jid = jidNormalizedUser(u.id);
          if (jid === 'status@broadcast') continue;
          const patch: Partial<ChatSummary> & { jid: string } = { jid };
          if (u.name) patch.name = u.name;
          if (typeof u.unreadCount === 'number' && u.unreadCount >= 0) patch.unreadCount = u.unreadCount;
          if (typeof u.pinned === 'number' || typeof u.pinned === 'boolean') patch.pinned = Boolean(u.pinned);
          if (typeof u.archived === 'boolean') patch.archived = u.archived;
          if (u.muteEndTime !== undefined) patch.mutedUntil = u.muteEndTime ? toNumberTs(u.muteEndTime) : 0;
          if (u.conversationTimestamp) patch.lastMessageTimestamp = toNumberTs(u.conversationTimestamp);
          if (typeof u.ephemeralExpiration === 'number') patch.ephemeralExpiration = u.ephemeralExpiration;
          out.push(this.store.upsertChat(patch));
        }
        if (out.length > 0) this.emit({ type: 'chats:upsert', payload: out });
      });

      sock.ev.on('chats.delete', (deleted) => {
        for (const jid of deleted) {
          const norm = jidNormalizedUser(jid);
          this.store.chats.delete(norm);
          this.store.messages.delete(norm);
        }
        this.store.scheduleSave();
        this.emit({ type: 'chats:delete', payload: deleted.map((d) => jidNormalizedUser(d)) });
      });

      sock.ev.on('messages.upsert', ({ messages, type }) => {
        for (const m of messages) {
          this.ingestWAMessage(m, type === 'notify' || (type === 'append' && !m.key?.fromMe));
        }
      });

      sock.ev.on('messages.update', (updates) => {
        const changed: ChatMessage[] = [];
        for (const { key, update } of updates) {
          if (!key.id || !key.remoteJid) continue;
          const chatJid = jidNormalizedUser(key.remoteJid);
          const existing = this.store.findMessage(key.id, chatJid);
          if (!existing) continue;

          if (typeof update.status === 'number') {
            existing.ack = ACK_MAP[update.status] ?? existing.ack;
          }
          if (update.message) {
            const { content } = unwrapMessageContent(update.message);
            const newText =
              content?.conversation ||
              content?.extendedTextMessage?.text ||
              content?.imageMessage?.caption ||
              content?.videoMessage?.caption;
            if (typeof newText === 'string') {
              existing.text = newText;
              existing.edited = true;
              existing.editedAt = Date.now();
            }
          }
          if (update.messageStubType === 1) {
            existing.kind = 'revoked';
            existing.text = 'This message was deleted';
          }
          this.store.upsertMessage(existing);
          changed.push(existing);

          const chat = this.store.chats.get(chatJid);
          if (chat && existing.timestamp >= chat.lastMessageTimestamp && existing.fromMe) {
            const updatedChat = this.store.upsertChat({
              jid: chatJid,
              lastMessageAck: existing.ack,
              lastMessagePreview: previewForMessage(existing.kind, existing.text, existing.media?.fileName),
            });
            this.emit({ type: 'chats:upsert', payload: [updatedChat] });
          }
        }
        if (changed.length > 0) {
          this.emit({ type: 'messages:update', payload: changed });
        }
      });

      sock.ev.on('messages.reaction', (items) => {
        const changed: ChatMessage[] = [];
        for (const { key, reaction } of items) {
          if (!key.id || !key.remoteJid) continue;
          const chatJid = jidNormalizedUser(key.remoteJid);
          const existing = this.store.findMessage(key.id, chatJid);
          if (!existing) continue;
          const senderJid = jidNormalizedUser(reaction.key?.participant || reaction.key?.remoteJid || '');
          const fromMe = Boolean(reaction.key?.fromMe);
          const filtered = existing.reactions.filter((r) => !(r.senderJid === senderJid && r.fromMe === fromMe));
          if (reaction.text) {
            filtered.push({
              emoji: reaction.text,
              senderJid,
              fromMe,
              timestamp: Date.now(),
            });
          }
          existing.reactions = filtered;
          this.store.upsertMessage(existing);
          changed.push(existing);
        }
        if (changed.length > 0) this.emit({ type: 'messages:update', payload: changed });
      });

      sock.ev.on('messages.delete', (del) => {
        if ('keys' in del) {
          for (const k of del.keys) {
            if (!k.remoteJid || !k.id) continue;
            const chatJid = jidNormalizedUser(k.remoteJid);
            const list = this.store.messages.get(chatJid) ?? [];
            this.store.messages.set(
              chatJid,
              list.filter((m) => m.id !== k.id)
            );
            this.emit({ type: 'messages:delete', payload: { chatJid, ids: [k.id] } });
          }
          this.store.scheduleSave();
        } else if (del.jid) {
          const chatJid = jidNormalizedUser(del.jid);
          this.store.messages.set(chatJid, []);
          this.store.scheduleSave();
        }
      });

      sock.ev.on('presence.update', ({ id, presences }) => {
        const chatJid = jidNormalizedUser(id);
        const altJid = this.store.getAltJid(chatJid);
        const targets = altJid && altJid !== chatJid ? [chatJid, altJid] : [chatJid];
        for (const [participantJid, info] of Object.entries(presences ?? {})) {
          const normParticipant = jidNormalizedUser(participantJid);
          const nextState = (info.lastKnownPresence as PresenceInfo['state']) || 'unavailable';
          const prev = this.store.presence.get(chatJid) ?? (altJid ? this.store.presence.get(altJid) : undefined);
          let lastSeen = info.lastSeen ? toNumberTs(info.lastSeen) : undefined;
          if (!lastSeen) {
            if (
              (nextState === 'unavailable' || nextState === 'paused') &&
              prev &&
              (prev.state === 'available' || prev.state === 'composing' || prev.state === 'recording')
            ) {
              lastSeen = Date.now();
            } else if (prev?.lastSeen) {
              lastSeen = prev.lastSeen;
            }
          }
          const p: PresenceInfo = {
            state: nextState,
            lastSeen,
            participantJid: normParticipant,
          };
          for (const targetJid of targets) {
            this.store.presence.set(targetJid, p);
            this.emit({ type: 'presence:update', payload: { jid: targetJid, info: p } });
          }
          if (lastSeen) {
            this.store.scheduleSave();
          }
        }
      });

      sock.ev.on('call', (calls) => {
        const items: CallLogItem[] = [];
        for (const c of calls) {
          const chatJid = jidNormalizedUser(c.chatId || c.from);
          const item: CallLogItem = {
            id: c.id,
            chatJid,
            callerName: this.store.getDisplayName(chatJid),
            fromMe: false,
            isVideo: Boolean(c.isVideo),
            isGroup: Boolean(c.isGroup),
            status: c.status as CallLogItem['status'],
            timestamp: c.date ? c.date.getTime() : Date.now(),
          };
          this.store.calls.set(item.id, item);
          items.push(item);
        }
        if (items.length > 0) {
          this.store.scheduleSave();
          this.emit({ type: 'call:upsert', payload: items });
        }
      });

      sock.ev.on('groups.update', (groups) => {
        const out: ChatSummary[] = [];
        for (const g of groups) {
          if (!g.id) continue;
          const jid = jidNormalizedUser(g.id);
          out.push(
            this.store.upsertChat({
              jid,
              name: g.subject || undefined,
              about: g.desc || undefined,
              ephemeralExpiration:
                typeof g.ephemeralDuration === 'number' ? g.ephemeralDuration : undefined,
            })
          );
        }
        if (out.length > 0) this.emit({ type: 'chats:upsert', payload: out });
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start WhatsApp connection.';
      this.updateConnection({
        status: 'error',
        errorMessage: msg,
      });
    } finally {
      this.isConnecting = false;
    }

    return this.connection;
  }

  private scheduleReconnect(delayMs: number): void {
    if (this.reconnectTimer || this.manualClose) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.connect();
    }, delayMs);
  }

  private async refreshOwnProfile(jid: string): Promise<void> {
    if (!this.sock || !jid) return;
    try {
      const pic = await this.sock.profilePictureUrl(jid, 'image');
      const safe = safeHttpsUrl(pic);
      if (safe && this.connection.me) {
        this.updateConnection({ me: { ...this.connection.me, avatarUrl: safe } });
      }
    } catch {
      // ignore
    }
    try {
      const statusRes = await this.sock.fetchStatus(jid);
      const first = Array.isArray(statusRes) ? statusRes[0] : statusRes;
      const about = (first as { status?: { status?: string } | string } | undefined)?.status;
      const aboutText = typeof about === 'string' ? about : about?.status;
      if (aboutText && this.connection.me) {
        this.updateConnection({ me: { ...this.connection.me, about: aboutText } });
      }
    } catch {
      // ignore
    }
  }

  private async syncParticipatingGroups(): Promise<void> {
    if (!this.sock) return;
    try {
      const groups = await this.sock.groupFetchAllParticipating();
      const chatUpdates: ChatSummary[] = [];
      for (const [gid, meta] of Object.entries(groups)) {
        const jid = jidNormalizedUser(gid);
        chatUpdates.push(
          this.store.upsertChat({
            jid,
            name: meta.subject || 'Group chat',
            about: meta.desc || undefined,
            ephemeralExpiration: meta.ephemeralDuration ?? undefined,
          })
        );
      }
      if (chatUpdates.length > 0) {
        this.emit({ type: 'chats:upsert', payload: chatUpdates });
      }
    } catch {
      // ignore
    }
  }

  private async syncBlocklist(): Promise<void> {
    if (!this.sock) return;
    try {
      const list = await this.sock.fetchBlocklist();
      this.store.blockedJids.clear();
      for (const j of list) {
        if (j) this.store.blockedJids.add(jidNormalizedUser(j));
      }
      this.store.scheduleSave();
      this.emit({ type: 'blocklist:update', payload: Array.from(this.store.blockedJids) });
    } catch {
      // ignore
    }
  }

  public async requestPairingCode(rawPhone: string): Promise<{ code: string; phone: string }> {
    const cleanPhone = rawPhone.replace(/\D/g, '');
    if (cleanPhone.length < 7 || cleanPhone.length > 15) {
      throw new Error('Enter a valid phone number with country code (digits only, 7–15 digits).');
    }

    if (
      !this.sock ||
      this.connection.status === 'idle' ||
      this.connection.status === 'error' ||
      this.connection.status === 'logged_out'
    ) {
      await this.connect({ forceNewQr: true });
      await new Promise((r) => setTimeout(r, 1800));
    }

    if (!this.sock) {
      throw new Error('WhatsApp socket is not ready yet. Please try again in a second.');
    }

    const code = await this.sock.requestPairingCode(cleanPhone);
    this.updateConnection({
      status: 'pairing',
      pairingCode: code,
      pairingPhone: `+${cleanPhone}`,
      errorMessage: null,
    });

    return { code, phone: `+${cleanPhone}` };
  }

  private ingestWAMessage(raw: WAMessage, isNotify: boolean): void {
    const key = raw.key;
    if (!key?.id || !key.remoteJid) return;
    const remoteJid = jidNormalizedUser(key.remoteJid);
    const id = key.id;

    // Track LID <-> phone mapping from incoming message metadata
    if (key.remoteJidAlt) {
      const alt = jidNormalizedUser(key.remoteJidAlt);
      if (remoteJid.endsWith('@lid') && alt.endsWith('@s.whatsapp.net')) {
        this.store.linkLidPn(remoteJid, alt);
      } else if (alt.endsWith('@lid') && remoteJid.endsWith('@s.whatsapp.net')) {
        this.store.linkLidPn(alt, remoteJid);
      }
    }
    if (key.participant && key.participantAlt) {
      const p = jidNormalizedUser(key.participant);
      const pAlt = jidNormalizedUser(key.participantAlt);
      if (p.endsWith('@lid') && pAlt.endsWith('@s.whatsapp.net')) {
        this.store.linkLidPn(p, pAlt);
      } else if (pAlt.endsWith('@lid') && p.endsWith('@s.whatsapp.net')) {
        this.store.linkLidPn(pAlt, p);
      }
    }

    this.store.rawMessages.set(id, raw);

    if (remoteJid === 'status@broadcast') {
      this.ingestStatus(raw);
      return;
    }

    const { content, isViewOnce } = unwrapMessageContent(raw.message);
    if (!content) return;

    if (content.reactionMessage) {
      const targetId = content.reactionMessage.key?.id;
      const emoji = content.reactionMessage.text ?? '';
      if (targetId) {
        const target = this.store.findMessage(targetId, remoteJid);
        if (target) {
          const senderJid = jidNormalizedUser(key.participant || key.remoteJid || '');
          const fromMe = Boolean(key.fromMe);
          const filtered = target.reactions.filter(
            (r) => !(r.senderJid === senderJid && r.fromMe === fromMe)
          );
          if (emoji) filtered.push({ emoji, senderJid, fromMe, timestamp: Date.now() });
          target.reactions = filtered;
          this.store.upsertMessage(target);
          this.emit({ type: 'messages:update', payload: [target] });
        }
      }
      return;
    }

    if (content.protocolMessage) {
      const protoMsg = content.protocolMessage;
      const targetId = protoMsg.key?.id;
      if (protoMsg.type === 0 && targetId) {
        const target = this.store.findMessage(targetId, remoteJid);
        if (target) {
          target.kind = 'revoked';
          target.text = 'This message was deleted';
          target.media = undefined;
          this.store.upsertMessage(target);
          this.emit({ type: 'messages:update', payload: [target] });
        }
      } else if (protoMsg.type === 14 && targetId && protoMsg.editedMessage) {
        const target = this.store.findMessage(targetId, remoteJid);
        const newText =
          protoMsg.editedMessage.conversation ||
          protoMsg.editedMessage.extendedTextMessage?.text ||
          '';
        if (target && newText) {
          target.text = newText;
          target.edited = true;
          target.editedAt = Date.now();
          this.store.upsertMessage(target);
          this.emit({ type: 'messages:update', payload: [target] });
        }
      }
      return;
    }

    if (content.pollUpdateMessage) {
      const pollKeyId = content.pollUpdateMessage.pollCreationMessageKey?.id;
      if (pollKeyId) {
        const target = this.store.findMessage(pollKeyId, remoteJid);
        if (target?.poll) {
          this.emit({ type: 'messages:update', payload: [target] });
        }
      }
      return;
    }

    let kind: MessageKind = 'text';
    let text = '';
    let media: ChatMessage['media'];
    let poll: ChatMessage['poll'];
    let location: ChatMessage['location'];
    let contact: ChatMessage['contact'];
    let contextInfo: proto.IContextInfo | null | undefined;

    if (content.conversation) {
      kind = 'text';
      text = content.conversation;
    } else if (content.extendedTextMessage) {
      kind = 'text';
      text = content.extendedTextMessage.text ?? '';
      contextInfo = content.extendedTextMessage.contextInfo;
    } else if (content.imageMessage) {
      kind = 'image';
      text = content.imageMessage.caption ?? '';
      contextInfo = content.imageMessage.contextInfo;
      const savedThumb = saveMediaThumbnail(id, content.imageMessage.jpegThumbnail, 'image/jpeg');
      const existingThumb = savedThumb ? savedThumb.url : findCachedThumbnailById(id) ? `/api/media/${encodeURIComponent(id)}?thumb=1` : undefined;
      media = {
        mimetype: content.imageMessage.mimetype ?? 'image/jpeg',
        width: content.imageMessage.width ?? undefined,
        height: content.imageMessage.height ?? undefined,
        fileSize: content.imageMessage.fileLength ? Number(content.imageMessage.fileLength) : undefined,
        hasDownloadable: true,
        url: findCachedMediaById(id) ? `/api/media/${encodeURIComponent(id)}` : undefined,
        thumbUrl: existingThumb,
      };
    } else if (content.videoMessage) {
      kind = 'video';
      text = content.videoMessage.caption ?? '';
      contextInfo = content.videoMessage.contextInfo;
      const savedThumb = saveMediaThumbnail(id, content.videoMessage.jpegThumbnail, 'image/jpeg');
      const existingThumb = savedThumb ? savedThumb.url : findCachedThumbnailById(id) ? `/api/media/${encodeURIComponent(id)}?thumb=1` : undefined;
      media = {
        mimetype: content.videoMessage.mimetype ?? 'video/mp4',
        seconds: content.videoMessage.seconds ?? undefined,
        width: content.videoMessage.width ?? undefined,
        height: content.videoMessage.height ?? undefined,
        fileSize: content.videoMessage.fileLength ? Number(content.videoMessage.fileLength) : undefined,
        hasDownloadable: true,
        url: findCachedMediaById(id) ? `/api/media/${encodeURIComponent(id)}` : undefined,
        thumbUrl: existingThumb,
      };
    } else if (content.audioMessage) {
      kind = 'audio';
      contextInfo = content.audioMessage.contextInfo;
      media = {
        mimetype: content.audioMessage.mimetype ?? 'audio/ogg; codecs=opus',
        seconds: content.audioMessage.seconds ?? undefined,
        isVoiceNote: Boolean(content.audioMessage.ptt),
        fileSize: content.audioMessage.fileLength ? Number(content.audioMessage.fileLength) : undefined,
        hasDownloadable: true,
        url: findCachedMediaById(id) ? `/api/media/${encodeURIComponent(id)}` : undefined,
      };
    } else if (content.stickerMessage) {
      kind = 'sticker';
      contextInfo = content.stickerMessage.contextInfo;
      const rawStickerThumb = content.stickerMessage.pngThumbnail;
      const savedThumb = saveMediaThumbnail(id, rawStickerThumb, 'image/png');
      const existingThumb = savedThumb ? savedThumb.url : findCachedThumbnailById(id) ? `/api/media/${encodeURIComponent(id)}?thumb=1` : undefined;
      media = {
        mimetype: content.stickerMessage.mimetype ?? 'image/webp',
        width: content.stickerMessage.width ?? undefined,
        height: content.stickerMessage.height ?? undefined,
        fileSize: content.stickerMessage.fileLength ? Number(content.stickerMessage.fileLength) : undefined,
        hasDownloadable: true,
        url: findCachedMediaById(id) ? `/api/media/${encodeURIComponent(id)}` : undefined,
        thumbUrl: existingThumb,
      };
    } else if (content.documentMessage) {
      kind = 'document';
      text = content.documentMessage.caption ?? '';
      contextInfo = content.documentMessage.contextInfo;
      const savedThumb = saveMediaThumbnail(id, content.documentMessage.jpegThumbnail, 'image/jpeg');
      const existingThumb = savedThumb ? savedThumb.url : findCachedThumbnailById(id) ? `/api/media/${encodeURIComponent(id)}?thumb=1` : undefined;
      media = {
        mimetype: content.documentMessage.mimetype ?? 'application/octet-stream',
        fileName: content.documentMessage.fileName ?? content.documentMessage.title ?? 'Document',
        fileSize: content.documentMessage.fileLength ? Number(content.documentMessage.fileLength) : undefined,
        hasDownloadable: true,
        url: findCachedMediaById(id) ? `/api/media/${encodeURIComponent(id)}` : undefined,
        thumbUrl: existingThumb,
      };
    } else if (
      content.pollCreationMessage ||
      content.pollCreationMessageV2 ||
      content.pollCreationMessageV3
    ) {
      const p =
        content.pollCreationMessage ||
        content.pollCreationMessageV2 ||
        content.pollCreationMessageV3;
      kind = 'poll';
      text = p?.name ?? 'Poll';
      poll = {
        name: p?.name ?? 'Poll',
        options: (p?.options ?? []).map((o) => ({ name: o.optionName ?? '', votes: [] })),
        selectableCount: p?.selectableOptionsCount ?? 1,
      };
    } else if (content.locationMessage) {
      kind = 'location';
      text = content.locationMessage.name || content.locationMessage.address || 'Shared location';
      location = {
        latitude: content.locationMessage.degreesLatitude ?? 0,
        longitude: content.locationMessage.degreesLongitude ?? 0,
        name: content.locationMessage.name ?? undefined,
        address: content.locationMessage.address ?? undefined,
      };
    } else if (content.contactMessage) {
      kind = 'contact';
      text = content.contactMessage.displayName ?? 'Contact';
      const vcard = content.contactMessage.vcard ?? '';
      const telMatch = vcard.match(/TEL[^:]*:([^\r\n]+)/i);
      contact = {
        displayName: content.contactMessage.displayName ?? 'Contact',
        vcard,
        phone: telMatch?.[1]?.trim(),
      };
    } else {
      return;
    }

    let quoted: QuotedInfo | undefined;
    if (contextInfo?.quotedMessage && contextInfo.stanzaId) {
      const unwrappedQ = unwrapMessageContent(contextInfo.quotedMessage).content;
      let qKind: MessageKind = 'text';
      let qText =
        unwrappedQ?.conversation ||
        unwrappedQ?.extendedTextMessage?.text ||
        unwrappedQ?.imageMessage?.caption ||
        unwrappedQ?.videoMessage?.caption ||
        '';
      if (unwrappedQ?.imageMessage) {
        qKind = 'image';
        qText = qText || 'Photo';
      } else if (unwrappedQ?.videoMessage) {
        qKind = 'video';
        qText = qText || 'Video';
      } else if (unwrappedQ?.audioMessage) {
        qKind = 'audio';
        qText = 'Voice message';
      } else if (unwrappedQ?.documentMessage) {
        qKind = 'document';
        qText = unwrappedQ.documentMessage.fileName || 'Document';
      }
      const qSender = contextInfo.participant ? jidNormalizedUser(contextInfo.participant) : remoteJid;
      quoted = {
        id: contextInfo.stanzaId,
        senderJid: qSender,
        senderName:
          qSender === this.connection.me?.jid ? 'You' : this.store.getDisplayName(qSender),
        text: qText,
        kind: qKind,
      };
    }

    const fromMe = Boolean(key.fromMe);
    const senderJid = fromMe
      ? this.connection.me?.jid ?? 'me'
      : jidNormalizedUser(key.participant || remoteJid);
    const senderName = fromMe
      ? 'You'
      : this.store.getSavedName(senderJid) || raw.pushName || this.store.getDisplayName(senderJid);

    if (!fromMe && raw.pushName && !senderJid.endsWith('@g.us')) {
      const prevC = this.store.contacts.get(senderJid);
      if (!prevC?.notify) {
        this.store.contacts.set(senderJid, {
          ...prevC,
          jid: senderJid,
          notify: raw.pushName,
          phone: this.store.resolvePhoneForJid(senderJid),
        });
      }
    }

    const timestamp = toNumberTs(raw.messageTimestamp);
    const ack: MessageAck = fromMe
      ? typeof raw.status === 'number'
        ? ACK_MAP[raw.status] ?? 'sent'
        : 'sent'
      : 'delivered';

    const chatMsg: ChatMessage = {
      id,
      chatJid: remoteJid,
      senderJid,
      senderName,
      fromMe,
      timestamp,
      kind,
      text,
      ack,
      quoted,
      media,
      poll,
      location,
      contact,
      reactions: [],
      isViewOnce,
      forwarded: Boolean(contextInfo?.isForwarded),
    };

    const { message: stored, isNew } = this.store.upsertMessage(chatMsg);
    const existingChat = this.store.chats.get(remoteJid);
    const isLatest = timestamp >= (existingChat?.lastMessageTimestamp ?? 0);

    const updatedChat = this.store.upsertChat({
      jid: remoteJid,
      name:
        !remoteJid.endsWith('@g.us') && !fromMe && raw.pushName && !existingChat?.name
          ? raw.pushName
          : existingChat?.name,
      lastMessageTimestamp: isLatest ? timestamp : existingChat?.lastMessageTimestamp,
      lastMessagePreview: isLatest
        ? previewForMessage(kind, text, media?.fileName)
        : existingChat?.lastMessagePreview,
      lastMessageFromMe: isLatest ? fromMe : existingChat?.lastMessageFromMe,
      lastMessageAck: isLatest ? ack : existingChat?.lastMessageAck,
      unreadCount:
        isNotify && isNew && !fromMe
          ? (existingChat?.unreadCount ?? 0) + 1
          : existingChat?.unreadCount ?? 0,
    });

    this.emit({ type: 'chats:upsert', payload: [updatedChat] });
    this.emit({
      type: 'messages:upsert',
      payload: { chatJid: remoteJid, messages: [stored] },
    });

    // Persist raw media message metadata & throttle background pre-caching so photos/videos/stickers/docs open reliably
    if (
      media &&
      (kind === 'image' ||
        kind === 'video' ||
        kind === 'audio' ||
        kind === 'sticker' ||
        kind === 'document')
    ) {
      this.store.recordRawMediaMessage(id, raw);
      const ageMs = Date.now() - timestamp;
      const isPrefetchable =
        kind === 'sticker'
          ? ageMs < 7 * 24 * 60 * 60 * 1000
          : kind === 'image'
            ? ageMs < 3 * 24 * 60 * 60 * 1000
            : (kind === 'video' || kind === 'audio') && ageMs < 24 * 60 * 60 * 1000;
      const smallEnough = !media.fileSize || media.fileSize <= 14 * 1024 * 1024;
      if (isPrefetchable && smallEnough && !media.url && !findCachedMediaById(id)) {
        this.enqueueMediaPrefetch(id, remoteJid, false);
      }
    }
  }

  private ingestStatus(raw: WAMessage): void {
    const id = raw.key?.id;
    if (!id) return;
    const { content } = unwrapMessageContent(raw.message);
    if (!content) return;
    const authorJid = raw.key.fromMe
      ? this.connection.me?.jid ?? 'me'
      : jidNormalizedUser(raw.key.participant || raw.key.remoteJid || '');
    const authorName = raw.key.fromMe
      ? 'My status'
      : this.store.getSavedName(authorJid) || raw.pushName || this.store.getDisplayName(authorJid);

    let kind: StatusItem['kind'] | null = null;
    let text = '';
    let backgroundColor: string | undefined;
    let font: number | undefined;
    let mimetype: string | undefined;
    let isVoiceNote: boolean | undefined;
    let seconds: number | undefined;

    if (content.extendedTextMessage) {
      kind = 'text';
      text = content.extendedTextMessage.text ?? '';
      if (typeof content.extendedTextMessage.backgroundArgb === 'number') {
        backgroundColor = `#${(content.extendedTextMessage.backgroundArgb & 0xffffff)
          .toString(16)
          .padStart(6, '0')}`;
      }
      if (typeof content.extendedTextMessage.font === 'number') {
        font = content.extendedTextMessage.font;
      }
    } else if (content.imageMessage) {
      kind = 'image';
      text = content.imageMessage.caption ?? '';
      mimetype = content.imageMessage.mimetype ?? 'image/jpeg';
    } else if (content.videoMessage) {
      kind = 'video';
      text = content.videoMessage.caption ?? '';
      mimetype = content.videoMessage.mimetype ?? 'video/mp4';
      seconds = Number(content.videoMessage.seconds ?? 0) || undefined;
    } else if (content.audioMessage) {
      kind = 'audio';
      mimetype = content.audioMessage.mimetype ?? 'audio/ogg; codecs=opus';
      isVoiceNote = Boolean(content.audioMessage.ptt);
      seconds = Number(content.audioMessage.seconds ?? 0) || undefined;
      text = isVoiceNote ? 'Voice status' : 'Music status';
    }
    if (!kind) return;

    let thumbUrl: string | undefined;
    if (content.imageMessage?.jpegThumbnail) {
      thumbUrl = saveMediaThumbnail(id, content.imageMessage.jpegThumbnail, 'image/jpeg')?.url;
    } else if (content.videoMessage?.jpegThumbnail) {
      thumbUrl = saveMediaThumbnail(id, content.videoMessage.jpegThumbnail, 'image/jpeg')?.url;
    } else if (findCachedThumbnailById(id)) {
      thumbUrl = `/api/media/${encodeURIComponent(id)}?thumb=1`;
    }

    const item: StatusItem = {
      id,
      authorJid,
      authorName,
      timestamp: toNumberTs(raw.messageTimestamp),
      kind,
      text,
      backgroundColor,
      font,
      mimetype,
      isVoiceNote,
      seconds,
      mediaUrl: kind !== 'text' ? `/api/media/${encodeURIComponent(id)}` : undefined,
      thumbUrl,
      fromMe: Boolean(raw.key.fromMe),
      viewed: Boolean(raw.key.fromMe),
    };
    this.store.statuses.set(id, item);
    this.store.statusesUpdatedAt = Date.now();
    this.store.scheduleSave();
    this.emit({ type: 'status:upsert', payload: [item] });

    if (kind !== 'text') {
      this.store.recordRawMediaMessage(id, raw);
      const isRecent = Date.now() - item.timestamp < 24 * 60 * 60 * 1000;
      if (isRecent && !findCachedMediaById(id)) {
        this.enqueueMediaPrefetch(id, undefined, true);
      }
    }
  }

  private ensureSocket(): WASocket {
    if (!this.sock || this.connection.status !== 'open') {
      throw new Error('WhatsApp is not connected. Please link your device first.');
    }
    return this.sock;
  }

  public async sendMessage(params: {
    chatJid: string;
    kind: 'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'poll' | 'location' | 'contact';
    text?: string;
    quotedId?: string;
    mediaBase64?: string;
    mimetype?: string;
    fileName?: string;
    isVoiceNote?: boolean;
    isViewOnce?: boolean;
    pollName?: string;
    pollOptions?: string[];
    selectableCount?: number;
    latitude?: number;
    longitude?: number;
    locationName?: string;
    contactName?: string;
    contactPhone?: string;
  }): Promise<ChatMessage> {
    const sock = this.ensureSocket();
    const chatJid = jidNormalizedUser(params.chatJid);

    const quotedRaw = params.quotedId
      ? (this.store.rawMessages.get(params.quotedId) as WAMessage | undefined)
      : undefined;

    const options = quotedRaw ? { quoted: quotedRaw } : undefined;
    let payload: Record<string, unknown>;
    let localMediaBuffer: Buffer | null = null;
    let localMime = params.mimetype;

    if (params.kind === 'text') {
      const body = (params.text ?? '').trim();
      if (!body) throw new Error('Message cannot be empty.');
      payload = { text: body };
    } else if (
      params.kind === 'image' ||
      params.kind === 'video' ||
      params.kind === 'audio' ||
      params.kind === 'document' ||
      params.kind === 'sticker'
    ) {
      if (!params.mediaBase64) throw new Error('Media data is required.');
      const stripped = params.mediaBase64.includes(',')
        ? params.mediaBase64.split(',')[1]
        : params.mediaBase64;
      localMediaBuffer = Buffer.from(stripped, 'base64');
      if (localMediaBuffer.length > 22 * 1024 * 1024) {
        throw new Error('File exceeds 22 MB upload limit.');
      }

      if (params.kind === 'image') {
        localMime = localMime || 'image/jpeg';
        payload = {
          image: localMediaBuffer,
          caption: params.text || undefined,
          mimetype: localMime,
          viewOnce: Boolean(params.isViewOnce),
        };
      } else if (params.kind === 'video') {
        localMime = localMime || 'video/mp4';
        payload = {
          video: localMediaBuffer,
          caption: params.text || undefined,
          mimetype: localMime,
          viewOnce: Boolean(params.isViewOnce),
        };
      } else if (params.kind === 'audio') {
        localMime = localMime || 'audio/ogg; codecs=opus';
        const isPtt = Boolean(params.isVoiceNote);
        const waMime = isPtt && localMime.includes('webm')
          ? 'audio/ogg; codecs=opus'
          : localMime;
        payload = {
          audio: localMediaBuffer,
          mimetype: waMime,
          ptt: isPtt,
        };
      } else if (params.kind === 'sticker') {
        localMime = localMime || 'image/webp';
        payload = {
          sticker: localMediaBuffer,
          mimetype: 'image/webp',
        };
      } else {
        localMime = localMime || 'application/octet-stream';
        payload = {
          document: localMediaBuffer,
          mimetype: localMime,
          fileName: params.fileName || 'document',
          caption: params.text || undefined,
        };
      }
    } else if (params.kind === 'poll') {
      const name = (params.pollName ?? '').trim();
      const opts = (params.pollOptions ?? []).map((o) => o.trim()).filter(Boolean);
      if (!name || opts.length < 2) {
        throw new Error('Polls require a question and at least 2 options.');
      }
      payload = {
        poll: {
          name,
          values: opts.slice(0, 12),
          selectableCount: Math.max(1, Math.min(params.selectableCount ?? 1, opts.length)),
        },
      };
    } else if (params.kind === 'location') {
      payload = {
        location: {
          degreesLatitude: Number(params.latitude ?? 0),
          degreesLongitude: Number(params.longitude ?? 0),
          name: params.locationName || undefined,
        },
      };
    } else if (params.kind === 'contact') {
      const displayName = (params.contactName ?? '').trim();
      const digits = (params.contactPhone ?? '').replace(/\D/g, '');
      if (!displayName || !digits) throw new Error('Contact name and phone number are required.');
      const vcard = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        `FN:${displayName}`,
        `TEL;type=CELL;type=VOICE;waid=${digits}:+${digits}`,
        'END:VCARD',
      ].join('\n');
      payload = {
        contacts: {
          displayName,
          contacts: [{ vcard }],
        },
      };
    } else {
      throw new Error('Unsupported message type.');
    }

    const sendWithTimeout = async (sendOpts?: { quoted: WAMessage }) => {
      return Promise.race([
        sock.sendMessage(chatJid, payload as never, sendOpts),
        new Promise<never>((_, reject) =>
          setTimeout(
            () => reject(new Error('WhatsApp took too long to respond. Please check your connection and try again.')),
            25000
          )
        ),
      ]);
    };

    let sent: WAMessage | undefined;
    try {
      sent = await sendWithTimeout(options);
    } catch (err) {
      if (options?.quoted) {
        // Stale quoted message keys can fail on Baileys; retry cleanly without quote
        sent = await sendWithTimeout(undefined);
      } else {
        const domain = chatJid.split('@')[1] || 'unknown';
        console.error(`[WA sendMessage failed] kind=${params.kind} domain=${domain}:`, err instanceof Error ? err.message : err);
        throw err;
      }
    }
    const msgId = sent?.key?.id ?? `local_${Date.now()}`;
    if (sent) {
      if (localMediaBuffer) {
        this.store.recordRawMediaMessage(msgId, sent);
      } else {
        this.store.rawMessages.set(msgId, sent);
      }
    }

    let mediaUrl: string | undefined;
    if (localMediaBuffer) {
      const saved = saveMediaBuffer(msgId, localMediaBuffer, localMime, params.fileName);
      if (saved) mediaUrl = saved.url;
    }

    const quotedInfo: QuotedInfo | undefined = params.quotedId
      ? (() => {
          const q = this.store.findMessage(params.quotedId, chatJid);
          if (!q) return undefined;
          return {
            id: q.id,
            senderJid: q.senderJid,
            senderName: q.fromMe ? 'You' : q.senderName,
            text: q.text || previewForMessage(q.kind, q.text, q.media?.fileName),
            kind: q.kind,
          };
        })()
      : undefined;

    const stored: ChatMessage = {
      id: msgId,
      chatJid,
      senderJid: this.connection.me?.jid ?? 'me',
      senderName: 'You',
      fromMe: true,
      timestamp: Date.now(),
      kind: params.kind,
      text:
        params.kind === 'poll'
          ? params.pollName ?? ''
          : params.kind === 'contact'
            ? params.contactName ?? ''
            : params.kind === 'location'
              ? params.locationName ?? 'Location'
              : params.text ?? '',
      ack: 'sent',
      quoted: quotedInfo,
      isViewOnce: Boolean(params.isViewOnce),
      media:
        params.kind === 'image' ||
        params.kind === 'video' ||
        params.kind === 'audio' ||
        params.kind === 'document' ||
        params.kind === 'sticker'
          ? {
              mimetype: localMime || 'application/octet-stream',
              fileName: params.fileName,
              fileSize: localMediaBuffer?.length,
              isVoiceNote: Boolean(params.isVoiceNote),
              url: mediaUrl,
              hasDownloadable: true,
            }
          : undefined,
      poll:
        params.kind === 'poll'
          ? {
              name: params.pollName ?? '',
              options: (params.pollOptions ?? [])
                .map((o) => o.trim())
                .filter(Boolean)
                .map((name) => ({ name, votes: [] })),
              selectableCount: Math.max(1, params.selectableCount ?? 1),
            }
          : undefined,
      location:
        params.kind === 'location'
          ? {
              latitude: Number(params.latitude ?? 0),
              longitude: Number(params.longitude ?? 0),
              name: params.locationName,
            }
          : undefined,
      contact:
        params.kind === 'contact'
          ? {
              displayName: params.contactName ?? '',
              phone: `+${(params.contactPhone ?? '').replace(/\D/g, '')}`,
            }
          : undefined,
      reactions: [],
    };

    this.store.upsertMessage(stored);
    const updatedChat = this.store.upsertChat({
      jid: chatJid,
      lastMessageTimestamp: stored.timestamp,
      lastMessagePreview: previewForMessage(stored.kind, stored.text, stored.media?.fileName),
      lastMessageFromMe: true,
      lastMessageAck: 'sent',
      unreadCount: 0,
    });

    this.emit({ type: 'chats:upsert', payload: [updatedChat] });
    this.emit({ type: 'messages:upsert', payload: { chatJid, messages: [stored] } });
    return stored;
  }

  public async forwardMessages(
    sourceChatJid: string,
    messageIds: string[],
    targetChatJids: string[]
  ): Promise<number> {
    const sock = this.ensureSocket();
    const srcJid = jidNormalizedUser(sourceChatJid);
    let sentCount = 0;

    for (const msgId of messageIds) {
      const msg = this.store.findMessage(msgId, srcJid);
      if (!msg || msg.kind === 'revoked') continue;
      const raw = this.store.rawMessages.get(msgId) as WAMessage | undefined;

      for (const rawTarget of targetChatJids) {
        const targetJid = jidNormalizedUser(rawTarget);
        if (raw) {
          const forwarded = await sock.sendMessage(targetJid, { forward: raw });
          const newId = forwarded?.key?.id ?? `fwd_${Date.now()}_${sentCount}`;
          if (forwarded) {
            if (msg.media) {
              this.store.recordRawMediaMessage(newId, forwarded);
            } else {
              this.store.rawMessages.set(newId, forwarded);
            }
          }
          const copiedMedia = msg.media ? copyCachedMedia(msgId, newId) : null;
          const stored: ChatMessage = {
            ...msg,
            id: newId,
            chatJid: targetJid,
            senderJid: this.connection.me?.jid ?? 'me',
            senderName: 'You',
            fromMe: true,
            timestamp: Date.now(),
            ack: 'sent',
            quoted: undefined,
            media: msg.media
              ? {
                  ...msg.media,
                  url: copiedMedia?.url ?? msg.media.url,
                  thumbUrl: findCachedThumbnailById(newId)
                    ? `/api/media/${encodeURIComponent(newId)}?thumb=1`
                    : msg.media.thumbUrl,
                }
              : undefined,
            reactions: [],
            forwarded: true,
          };
          this.store.upsertMessage(stored);
          const chat = this.store.upsertChat({
            jid: targetJid,
            lastMessageTimestamp: stored.timestamp,
            lastMessagePreview: previewForMessage(stored.kind, stored.text, stored.media?.fileName),
            lastMessageFromMe: true,
            lastMessageAck: 'sent',
          });
          this.emit({ type: 'chats:upsert', payload: [chat] });
          this.emit({ type: 'messages:upsert', payload: { chatJid: targetJid, messages: [stored] } });
          sentCount += 1;
        } else if (msg.kind === 'text' && msg.text) {
          await this.sendMessage({ chatJid: targetJid, kind: 'text', text: msg.text });
          sentCount += 1;
        }
      }
    }
    return sentCount;
  }

  public async fetchMoreHistory(chatJid: string, count = 40): Promise<{ requested: boolean; messages: ChatMessage[] }> {
    const normJid = jidNormalizedUser(chatJid);
    const list = this.store.messages.get(normJid) ?? [];
    if (list.length === 0 || !this.sock || this.connection.status !== 'open') {
      return { requested: false, messages: list };
    }
    const oldest = list[0];
    try {
      await this.sock.fetchMessageHistory(
        count,
        {
          remoteJid: normJid,
          id: oldest.id,
          fromMe: oldest.fromMe,
          participant: normJid.endsWith('@g.us') && !oldest.fromMe ? oldest.senderJid : undefined,
        },
        oldest.timestamp
      );
      return { requested: true, messages: this.store.getChatMessages(normJid, 300) };
    } catch {
      return { requested: false, messages: this.store.getChatMessages(normJid, 300) };
    }
  }

  public async editMessage(chatJid: string, messageId: string, newText: string): Promise<ChatMessage> {
    const sock = this.ensureSocket();
    const normJid = jidNormalizedUser(chatJid);
    const trimmed = newText.trim();
    if (!trimmed) throw new Error('Edited message cannot be empty.');
    const existing = this.store.findMessage(messageId, normJid);
    if (!existing) throw new Error('Message not found.');
    if (!existing.fromMe) throw new Error('You can only edit your own messages.');
    if (existing.kind === 'revoked') throw new Error('Cannot edit a deleted message.');
    if (existing.kind !== 'text') throw new Error('Only text messages can be edited.');
    if (existing.text.trim() === trimmed) return existing;

    await sock.sendMessage(normJid, {
      text: trimmed,
      edit: {
        remoteJid: normJid,
        fromMe: true,
        id: messageId,
      },
    });

    existing.text = trimmed;
    existing.edited = true;
    existing.editedAt = Date.now();
    this.store.upsertMessage(existing);
    this.emit({ type: 'messages:update', payload: [existing] });
    return existing;
  }

  public async deleteMessage(chatJid: string, messageId: string, forEveryone: boolean): Promise<void> {
    const normJid = jidNormalizedUser(chatJid);
    const existing = this.store.findMessage(messageId, normJid);
    if (!existing) return;

    if (forEveryone) {
      const sock = this.ensureSocket();
      await sock.sendMessage(normJid, {
        delete: {
          remoteJid: normJid,
          fromMe: existing.fromMe,
          id: messageId,
          participant: normJid.endsWith('@g.us') && !existing.fromMe ? existing.senderJid : undefined,
        },
      });
      existing.kind = 'revoked';
      existing.text = 'This message was deleted';
      existing.media = undefined;
      this.store.upsertMessage(existing);
      this.emit({ type: 'messages:update', payload: [existing] });
    } else {
      const list = this.store.messages.get(normJid) ?? [];
      this.store.messages.set(
        normJid,
        list.filter((m) => m.id !== messageId)
      );
      this.store.scheduleSave();
      this.emit({ type: 'messages:delete', payload: { chatJid: normJid, ids: [messageId] } });
    }
  }

  public async reactMessage(chatJid: string, messageId: string, emoji: string): Promise<void> {
    const sock = this.ensureSocket();
    const normJid = jidNormalizedUser(chatJid);
    const existing = this.store.findMessage(messageId, normJid);
    if (!existing) throw new Error('Message not found.');

    await sock.sendMessage(normJid, {
      react: {
        text: emoji,
        key: {
          remoteJid: normJid,
          fromMe: existing.fromMe,
          id: messageId,
          participant: normJid.endsWith('@g.us') && !existing.fromMe ? existing.senderJid : undefined,
        },
      },
    });

    const meJid = this.connection.me?.jid ?? 'me';
    const filtered = existing.reactions.filter((r) => !r.fromMe);
    if (emoji) {
      filtered.push({ emoji, senderJid: meJid, fromMe: true, timestamp: Date.now() });
    }
    existing.reactions = filtered;
    this.store.upsertMessage(existing);
    this.emit({ type: 'messages:update', payload: [existing] });
  }

  public toggleStarMessage(chatJid: string, messageId: string): ChatMessage | null {
    const normJid = jidNormalizedUser(chatJid);
    const existing = this.store.findMessage(messageId, normJid);
    if (!existing) return null;
    existing.starred = !existing.starred;
    this.store.upsertMessage(existing);
    this.emit({ type: 'messages:update', payload: [existing] });
    return existing;
  }

  public async votePoll(chatJid: string, messageId: string, optionName: string): Promise<ChatMessage> {
    const normJid = jidNormalizedUser(chatJid);
    const existing = this.store.findMessage(messageId, normJid);
    if (!existing || !existing.poll) throw new Error('Poll not found.');

    const sock = this.ensureSocket();
    const anySock = sock as unknown as {
      sendPollVote?: (
        jid: string,
        pollKey: { remoteJid: string; id: string; fromMe: boolean },
        options: string[]
      ) => Promise<unknown>;
    };

    const meJid = this.connection.me?.jid ?? 'me';
    const isSingle = existing.poll.selectableCount <= 1;

    const nextSelected: string[] = [];
    for (const opt of existing.poll.options) {
      const had = opt.votes.includes(meJid);
      if (opt.name === optionName) {
        if (!had) {
          opt.votes = [...opt.votes, meJid];
          nextSelected.push(opt.name);
        } else {
          opt.votes = opt.votes.filter((v) => v !== meJid);
        }
      } else if (isSingle) {
        opt.votes = opt.votes.filter((v) => v !== meJid);
      } else if (had) {
        nextSelected.push(opt.name);
      }
    }

    if (typeof anySock.sendPollVote === 'function') {
      try {
        await anySock.sendPollVote(
          normJid,
          { remoteJid: normJid, id: messageId, fromMe: existing.fromMe },
          nextSelected
        );
      } catch {
        // Ignore if message key is not in upstream retry cache
      }
    }

    this.store.upsertMessage(existing);
    this.emit({ type: 'messages:update', payload: [existing] });
    return existing;
  }

  public async markChatRead(chatJid: string): Promise<void> {
    const normJid = jidNormalizedUser(chatJid);
    const chat = this.store.chats.get(normJid);
    if (chat && chat.unreadCount > 0) {
      const updated = this.store.upsertChat({ jid: normJid, unreadCount: 0 });
      this.emit({ type: 'chats:upsert', payload: [updated] });
    }
    if (!this.sock || this.connection.status !== 'open') return;
    const msgs = this.store.messages.get(normJid) ?? [];
    const unreadKeys = msgs
      .filter((m) => !m.fromMe)
      .slice(-10)
      .map((m) => ({
        remoteJid: normJid,
        id: m.id,
        participant: normJid.endsWith('@g.us') ? m.senderJid : undefined,
      }));
    if (unreadKeys.length > 0) {
      try {
        await this.sock.readMessages(unreadKeys);
      } catch {
        // ignore
      }
    }
  }

  public async markChatUnread(chatJid: string): Promise<void> {
    const normJid = jidNormalizedUser(chatJid);
    const updated = this.store.upsertChat({ jid: normJid, unreadCount: 1 });
    this.emit({ type: 'chats:upsert', payload: [updated] });
    if (this.sock && this.connection.status === 'open') {
      try {
        const lastMsg = (this.store.messages.get(normJid) ?? []).slice(-1)[0];
        if (lastMsg) {
          await this.sock.chatModify(
            {
              markRead: false,
              lastMessages: [
                {
                  key: { remoteJid: normJid, fromMe: lastMsg.fromMe, id: lastMsg.id },
                  messageTimestamp: Math.floor(lastMsg.timestamp / 1000),
                },
              ],
            },
            normJid
          );
        }
      } catch {
        // ignore
      }
    }
  }

  public async setDisappearingMessages(chatJid: string, seconds: number): Promise<ChatSummary> {
    const sock = this.ensureSocket();
    const normJid = jidNormalizedUser(chatJid);
    const allowed = [0, 86400, 604800, 7776000];
    const duration = allowed.includes(seconds) ? seconds : 0;

    if (normJid.endsWith('@g.us')) {
      await sock.groupToggleEphemeral(normJid, duration);
    } else {
      await sock.sendMessage(normJid, {
        disappearingMessagesInChat: duration === 0 ? false : duration,
      });
    }

    const updated = this.store.upsertChat({ jid: normJid, ephemeralExpiration: duration });
    this.emit({ type: 'chats:upsert', payload: [updated] });
    return updated;
  }

  public async setBlockStatus(jid: string, block: boolean): Promise<string[]> {
    const sock = this.ensureSocket();
    const normJid = jidNormalizedUser(jid);
    await sock.updateBlockStatus(normJid, block ? 'block' : 'unblock');
    if (block) {
      this.store.blockedJids.add(normJid);
    } else {
      this.store.blockedJids.delete(normJid);
    }
    if (this.store.chats.has(normJid)) {
      const updated = this.store.upsertChat({ jid: normJid, blocked: block });
      this.emit({ type: 'chats:upsert', payload: [updated] });
    }
    const list = Array.from(this.store.blockedJids);
    this.store.scheduleSave();
    this.emit({ type: 'blocklist:update', payload: list });
    return list;
  }

  public async updateChatFlags(
    chatJid: string,
    patch: { pinned?: boolean; archived?: boolean; muted?: boolean; favorite?: boolean }
  ): Promise<ChatSummary> {
    const normJid = jidNormalizedUser(chatJid);
    const mutedUntil =
      patch.muted === undefined ? undefined : patch.muted ? Date.now() + 8 * 60 * 60 * 1000 : 0;

    if (this.sock && this.connection.status === 'open') {
      try {
        const lastMsg = (this.store.messages.get(normJid) ?? []).slice(-1)[0];
        const lastMessages = lastMsg
          ? [
              {
                key: { remoteJid: normJid, fromMe: lastMsg.fromMe, id: lastMsg.id },
                messageTimestamp: Math.floor(lastMsg.timestamp / 1000),
              },
            ]
          : [];
        if (patch.pinned !== undefined) {
          await this.sock.chatModify({ pin: patch.pinned }, normJid);
        }
        if (patch.archived !== undefined) {
          await this.sock.chatModify({ archive: patch.archived, lastMessages }, normJid);
        }
        if (patch.muted !== undefined) {
          await this.sock.chatModify({ mute: patch.muted ? 8 * 60 * 60 * 1000 : null }, normJid);
        }
      } catch {
        // Keep local update if app-state patch isn't available yet
      }
    }

    const updated = this.store.upsertChat({
      jid: normJid,
      pinned: patch.pinned,
      archived: patch.archived,
      mutedUntil,
      favorite: patch.favorite,
    });
    this.emit({ type: 'chats:upsert', payload: [updated] });
    return updated;
  }

  public clearChatMessages(chatJid: string): void {
    const normJid = jidNormalizedUser(chatJid);
    this.store.messages.set(normJid, []);
    const updated = this.store.upsertChat({
      jid: normJid,
      lastMessagePreview: '',
      unreadCount: 0,
    });
    this.store.scheduleSave();
    this.emit({ type: 'chats:upsert', payload: [updated] });
  }

  public deleteChat(chatJid: string): void {
    const normJid = jidNormalizedUser(chatJid);
    this.store.chats.delete(normJid);
    this.store.messages.delete(normJid);
    this.store.scheduleSave();
    this.emit({ type: 'chats:delete', payload: [normJid] });
  }

  public async sendPresence(
    chatJid: string,
    state: 'composing' | 'recording' | 'paused'
  ): Promise<void> {
    if (!this.sock || this.connection.status !== 'open') return;
    try {
      await this.sock.sendPresenceUpdate(state, jidNormalizedUser(chatJid));
    } catch {
      // ignore
    }
  }

  public async subscribePresence(chatJid: string): Promise<void> {
    if (!this.sock || this.connection.status !== 'open') return;
    const norm = jidNormalizedUser(chatJid);
    const alt = this.store.getAltJid(norm);
    const targets = alt && alt !== norm ? [norm, alt] : [norm];
    for (const target of targets) {
      if (target.endsWith('@newsletter') || target.endsWith('@broadcast')) continue;
      try {
        await this.sock.presenceSubscribe(target);
      } catch {
        // ignore
      }
    }
  }

  public async subscribePresenceBatch(jids: string[]): Promise<void> {
    if (!this.sock || this.connection.status !== 'open') return;
    const unique = Array.from(new Set(jids.slice(0, 25).map((j) => jidNormalizedUser(j))));
    for (const jid of unique) {
      if (jid.endsWith('@g.us') || jid.endsWith('@newsletter') || jid.endsWith('@broadcast')) {
        continue;
      }
      await this.subscribePresence(jid);
    }
  }

  public async checkNumberAndStartChat(
    rawPhone: string
  ): Promise<{ exists: boolean; chat: ChatSummary | null; phone: string }> {
    const digits = rawPhone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      throw new Error('Enter a valid phone number with country code.');
    }
    const sock = this.ensureSocket();
    const results = await sock.onWhatsApp(digits);
    const match = results?.[0];
    if (!match || !match.exists) {
      return { exists: false, chat: null, phone: `+${digits}` };
    }
    const jid = jidNormalizedUser(match.jid);
    const chat = this.store.upsertChat({
      jid,
      phone: `+${digits}`,
      lastMessageTimestamp: this.store.chats.get(jid)?.lastMessageTimestamp || Date.now(),
    });
    this.emit({ type: 'chats:upsert', payload: [chat] });
    return { exists: true, chat, phone: `+${digits}` };
  }

  public async createGroup(subject: string, participantJids: string[]): Promise<ChatSummary> {
    const sock = this.ensureSocket();
    const cleanSubject = subject.trim();
    if (!cleanSubject) throw new Error('Group name is required.');
    const jids = participantJids.map((j) => jidNormalizedUser(j)).filter(Boolean);
    if (jids.length === 0) throw new Error('Select at least one participant.');

    const meta = await sock.groupCreate(cleanSubject, jids);
    const jid = jidNormalizedUser(meta.id);
    const chat = this.store.upsertChat({
      jid,
      name: meta.subject || cleanSubject,
      lastMessageTimestamp: Date.now(),
      lastMessagePreview: 'Group created',
    });
    this.emit({ type: 'chats:upsert', payload: [chat] });
    return chat;
  }

  public async getGroupDetails(jid: string): Promise<GroupDetails> {
    const sock = this.ensureSocket();
    const norm = jidNormalizedUser(jid);
    const meta = await sock.groupMetadata(norm);
    return {
      jid: norm,
      subject: meta.subject || 'Group chat',
      description: meta.desc || '',
      owner: meta.owner ? jidNormalizedUser(meta.owner) : undefined,
      creation: meta.creation ? toNumberTs(meta.creation) : undefined,
      announce: Boolean(meta.announce),
      restrict: Boolean(meta.restrict),
      ephemeralDuration: meta.ephemeralDuration ?? 0,
      participants: (meta.participants ?? []).map((p) => {
        const pJid = jidNormalizedUser(p.id);
        return {
          jid: pJid,
          name: pJid === this.connection.me?.jid ? 'You' : this.store.getDisplayName(pJid),
          phone: this.store.resolvePhoneForJid(pJid) || jidToPhone(pJid),
          isAdmin: p.admin === 'admin' || p.admin === 'superadmin',
          isSuperAdmin: p.admin === 'superadmin',
          avatarUrl: this.store.avatarCache.get(pJid)?.url ?? undefined,
        };
      }),
    };
  }

  public async updateGroupSubject(jid: string, subject: string): Promise<ChatSummary> {
    const sock = this.ensureSocket();
    const norm = jidNormalizedUser(jid);
    const trimmed = subject.trim();
    if (!trimmed) throw new Error('Group name cannot be empty.');
    await sock.groupUpdateSubject(norm, trimmed);
    const updated = this.store.upsertChat({ jid: norm, name: trimmed });
    this.emit({ type: 'chats:upsert', payload: [updated] });
    return updated;
  }

  public async updateGroupDescription(jid: string, description: string): Promise<void> {
    const sock = this.ensureSocket();
    const norm = jidNormalizedUser(jid);
    await sock.groupUpdateDescription(norm, description.trim() || undefined);
    const updated = this.store.upsertChat({ jid: norm, about: description.trim() });
    this.emit({ type: 'chats:upsert', payload: [updated] });
  }

  public async updateGroupParticipants(
    jid: string,
    participants: string[],
    action: 'add' | 'remove' | 'promote' | 'demote'
  ): Promise<GroupDetails> {
    const sock = this.ensureSocket();
    const norm = jidNormalizedUser(jid);
    const clean = participants.map((p) => jidNormalizedUser(p)).filter(Boolean);
    if (clean.length === 0) throw new Error('Select at least one participant.');
    await sock.groupParticipantsUpdate(norm, clean, action);
    return this.getGroupDetails(norm);
  }

  public async updateGroupSetting(
    jid: string,
    setting: 'announcement' | 'not_announcement' | 'locked' | 'unlocked'
  ): Promise<GroupDetails> {
    const sock = this.ensureSocket();
    const norm = jidNormalizedUser(jid);
    await sock.groupSettingUpdate(norm, setting);
    return this.getGroupDetails(norm);
  }

  public async getGroupInviteLink(jid: string): Promise<string> {
    const sock = this.ensureSocket();
    const code = await sock.groupInviteCode(jidNormalizedUser(jid));
    if (!code) throw new Error('Could not retrieve group invite link.');
    return `https://chat.whatsapp.com/${code}`;
  }

  public async revokeGroupInviteLink(jid: string): Promise<string> {
    const sock = this.ensureSocket();
    const code = await sock.groupRevokeInvite(jidNormalizedUser(jid));
    if (!code) throw new Error('Could not reset group invite link.');
    return `https://chat.whatsapp.com/${code}`;
  }

  public async joinGroupByInvite(rawLinkOrCode: string): Promise<ChatSummary> {
    const sock = this.ensureSocket();
    const trimmed = rawLinkOrCode.trim();
    const match = trimmed.match(/chat\.whatsapp\.com\/([A-Za-z0-9]+)/i);
    const code = (match ? match[1] : trimmed).replace(/[^A-Za-z0-9]/g, '');
    if (!code) throw new Error('Enter a valid WhatsApp group invite link or code.');
    const groupJid = await sock.groupAcceptInvite(code);
    if (!groupJid) throw new Error('Unable to join group.');
    const norm = jidNormalizedUser(groupJid);
    let subject = 'Group chat';
    try {
      const meta = await sock.groupMetadata(norm);
      if (meta.subject) subject = meta.subject;
    } catch {
      // ignore
    }
    const chat = this.store.upsertChat({
      jid: norm,
      name: subject,
      lastMessageTimestamp: Date.now(),
      lastMessagePreview: 'Joined via invite link',
    });
    this.emit({ type: 'chats:upsert', payload: [chat] });
    return chat;
  }

  public async leaveGroup(jid: string): Promise<void> {
    const sock = this.ensureSocket();
    const norm = jidNormalizedUser(jid);
    await sock.groupLeave(norm);
    this.deleteChat(norm);
  }

  public async getPrivacySettings(): Promise<PrivacySettings> {
    const sock = this.ensureSocket();
    const raw = await sock.fetchPrivacySettings(true);
    return {
      last: String(raw.last ?? 'all'),
      online: String(raw.online ?? 'all'),
      profile: String(raw.profile ?? 'all'),
      status: String(raw.status ?? 'all'),
      readreceipts: String(raw.readreceipts ?? 'all'),
      groupadd: String(raw.groupadd ?? 'all'),
    };
  }

  public async updatePrivacySetting(
    key: keyof PrivacySettings,
    value: string
  ): Promise<PrivacySettings> {
    const sock = this.ensureSocket();
    switch (key) {
      case 'last':
        await sock.updateLastSeenPrivacy(value as never);
        break;
      case 'online':
        await sock.updateOnlinePrivacy(value as never);
        break;
      case 'profile':
        await sock.updateProfilePicturePrivacy(value as never);
        break;
      case 'status':
        await sock.updateStatusPrivacy(value as never);
        break;
      case 'readreceipts':
        await sock.updateReadReceiptsPrivacy(value as never);
        break;
      case 'groupadd':
        await sock.updateGroupsAddPrivacy(value as never);
        break;
    }
    return this.getPrivacySettings();
  }

  public async getAvatarUrl(jid: string): Promise<string | null> {
    const norm = jidNormalizedUser(jid);
    const cached = this.store.avatarCache.get(norm);
    if (cached && Date.now() - cached.fetchedAt < 1000 * 60 * 60) {
      return cached.url;
    }
    if (!this.sock || this.connection.status !== 'open') return cached?.url ?? null;

    const pending = this.avatarInFlight.get(norm);
    if (pending) return pending;

    const task = (async () => {
      try {
        const pic = await this.sock!.profilePictureUrl(norm, 'image');
        const safe = safeHttpsUrl(pic) ?? null;
        this.store.avatarCache.set(norm, { url: safe, fetchedAt: Date.now() });
        if (safe) {
          const existingChat = this.store.chats.get(norm);
          if (existingChat && existingChat.avatarUrl !== safe) {
            existingChat.avatarUrl = safe;
            this.store.scheduleSave();
          }
        }
        return safe;
      } catch {
        this.store.avatarCache.set(norm, { url: null, fetchedAt: Date.now() });
        return null;
      } finally {
        this.avatarInFlight.delete(norm);
      }
    })();

    this.avatarInFlight.set(norm, task);
    return task;
  }

  private enqueueMediaPrefetch(id: string, chatJid?: string, isStatus = false): void {
    const cleanId = id.replace(/\.[^/.]+$/, '');
    if (this.mediaPrefetchQueued.has(cleanId) || this.mediaInFlight.has(cleanId)) return;
    if (this.mediaPrefetchQueue.length > 150) return;
    this.mediaPrefetchQueued.add(cleanId);
    this.mediaPrefetchQueue.push({ id: cleanId, chatJid, isStatus });
    this.pumpMediaPrefetchQueue();
  }

  private pumpMediaPrefetchQueue(): void {
    while (this.mediaPrefetchActive < 4 && this.mediaPrefetchQueue.length > 0) {
      const next = this.mediaPrefetchQueue.shift()!;
      this.mediaPrefetchActive += 1;
      void this.getOrDownloadMedia(next.id, { chatJid: next.chatJid })
        .catch(() => null)
        .finally(() => {
          this.mediaPrefetchActive -= 1;
          this.mediaPrefetchQueued.delete(next.id);
          this.pumpMediaPrefetchQueue();
        });
    }
  }

  public getMediaThumbnail(id: string): { path: string; mime: string } | null {
    const cleanId = id.replace(/\.[^/.]+$/, '');
    return findCachedThumbnailById(id) ?? (cleanId !== id ? findCachedThumbnailById(cleanId) : null);
  }

  public hasRawMedia(id: string): boolean {
    const cleanId = id.replace(/\.[^/.]+$/, '');
    return Boolean(this.store.rawMessages.get(id) ?? this.store.rawMessages.get(cleanId));
  }

  public isReconnecting(): boolean {
    return this.connection.status === 'connecting' || this.connection.status === 'idle';
  }

  private async streamToBuffer(stream: AsyncIterable<Uint8Array | Buffer>): Promise<Buffer> {
    const chunks: Buffer[] = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    return Buffer.concat(chunks);
  }

  public async getOrDownloadMedia(
    id: string,
    opts?: { chatJid?: string }
  ): Promise<{ path: string; mime: string } | null> {
    const cleanId = id.replace(/\.[^/.]+$/, '');
    const cached = findCachedMediaById(id) ?? (cleanId !== id ? findCachedMediaById(cleanId) : null);
    if (cached) return cached;

    const existingTask = this.mediaInFlight.get(cleanId);
    if (existingTask) return existingTask;

    const raw = (this.store.rawMessages.get(id) ??
      this.store.rawMessages.get(cleanId)) as WAMessage | undefined;
    if (!raw) return null;

    const task = (async () => {
      const desc = extractDownloadDescriptor(raw);
      const notifyUpdated = (savedUrl: string, detectedMime: string) => {
        const storedMsg = this.store.findMessage(cleanId, opts?.chatJid);
        if (storedMsg?.media) {
          const nextUrl = `/api/media/${encodeURIComponent(cleanId)}`;
          if (storedMsg.media.url !== nextUrl || (detectedMime && storedMsg.media.mimetype !== detectedMime)) {
            storedMsg.media = {
              ...storedMsg.media,
              url: savedUrl ? nextUrl : storedMsg.media.url,
              mimetype: detectedMime && detectedMime !== 'application/octet-stream'
                ? detectedMime
                : storedMsg.media.mimetype,
            };
            this.store.upsertMessage(storedMsg);
            this.emit({ type: 'messages:update', payload: [storedMsg] });
          }
        }
      };

      const saveAndReturn = (buffer: Buffer | null): { path: string; mime: string } | null => {
        if (!buffer || buffer.length === 0) return null;
        const storedMsg = this.store.findMessage(cleanId, opts?.chatJid);
        const hintMime =
          desc?.mimetype ||
          storedMsg?.media?.mimetype ||
          (storedMsg?.kind === 'sticker' ? 'image/webp' : 'application/octet-stream');
        const detectedMime = detectMimeFromBuffer(buffer, hintMime);
        const fileName = desc?.fileName ?? storedMsg?.media?.fileName ?? undefined;
        const saved = saveMediaBuffer(cleanId, buffer, detectedMime, fileName);
        if (!saved) return null;
        notifyUpdated(saved.url, detectedMime);
        return findCachedMediaById(saved.fileName);
      };

      const reuploadCtx = this.sock
        ? {
            logger: silentLogger,
            reuploadRequest: this.sock.updateMediaMessage,
          }
        : undefined;

      try {
        let buffer: Buffer | null = null;

        // 1. Direct download via directPath on mmg.whatsapp.net (works even if `url` is missing or on a.whatsapp.net, and even before socket finishes reconnecting)
        if (desc?.directPath && desc.mediaKey) {
          try {
            const stream = await downloadContentFromMessage(
              {
                mediaKey: desc.mediaKey,
                directPath: desc.directPath,
                url: undefined,
              },
              desc.mediaType,
              { host: DEF_MEDIA_HOST } as never
            );
            const candidate = await this.streamToBuffer(stream);
            if (candidate.length > 0) buffer = candidate;
          } catch {
            // Fall through to next strategy
          }
        }

        // 2. View-once recovery helper (requests sender reupload if URL/directPath missing)
        if (!buffer && desc?.isViewOnce && this.sock) {
          try {
            const vo = await downloadViewOnceMessage(raw, 'buffer', {}, reuploadCtx);
            if (Buffer.isBuffer(vo) && vo.length > 0) buffer = vo;
          } catch {
            // Fall through
          }
        }

        // 3. Standard Baileys downloadMediaMessage with reupload fallback (handles expired links when socket is open)
        if (!buffer && this.sock) {
          try {
            const dl = await downloadMediaMessage(raw, 'buffer', {}, reuploadCtx);
            if (Buffer.isBuffer(dl) && dl.length > 0) buffer = dl;
          } catch (err) {
            console.warn(
              `[media] downloadMediaMessage failed for ${cleanId}:`,
              (err as Error)?.message ?? err
            );
          }
        }

        // 4. Direct URL fallback (for messages that carry a valid CDN URL without directPath)
        if (!buffer && desc?.url && desc.mediaKey) {
          try {
            const stream = await downloadContentFromMessage(
              {
                mediaKey: desc.mediaKey,
                directPath: desc.directPath,
                url: desc.url,
              },
              desc.mediaType,
              {}
            );
            const candidate = await this.streamToBuffer(stream);
            if (candidate.length > 0) buffer = candidate;
          } catch {
            // Fall through
          }
        }

        // 5. Explicit reupload request via socket if still missing (refreshes stale CDN URLs/directPath for older photos/stickers)
        if (!buffer && this.sock && typeof this.sock.updateMediaMessage === 'function') {
          try {
            const refreshed = await this.sock.updateMediaMessage(raw);
            if (refreshed) {
              this.store.recordRawMediaMessage(cleanId, refreshed);
              const refreshedDesc = extractDownloadDescriptor(refreshed);
              if (refreshedDesc?.directPath && refreshedDesc.mediaKey) {
                const stream = await downloadContentFromMessage(
                  {
                    mediaKey: refreshedDesc.mediaKey,
                    directPath: refreshedDesc.directPath,
                    url: refreshedDesc.url,
                  },
                  refreshedDesc.mediaType,
                  { host: DEF_MEDIA_HOST } as never
                );
                const candidate = await this.streamToBuffer(stream);
                if (candidate.length > 0) buffer = candidate;
              } else {
                const dl = await downloadMediaMessage(refreshed, 'buffer', {}, undefined);
                if (Buffer.isBuffer(dl) && dl.length > 0) buffer = dl;
              }
            }
          } catch (err) {
            console.warn(
              `[media] reupload fallback failed for ${cleanId}:`,
              (err as Error)?.message ?? err
            );
          }
        }

        return saveAndReturn(buffer);
      } catch (err) {
        console.warn(`[media] failed to download ${cleanId}:`, (err as Error)?.message ?? err);
        return null;
      } finally {
        this.mediaInFlight.delete(cleanId);
      }
    })();

    this.mediaInFlight.set(cleanId, task);
    return task;
  }

  private collectStatusRecipients(): string[] {
    const recipients = new Set<string>();
    for (const jid of this.store.contacts.keys()) {
      if (jid.endsWith('@s.whatsapp.net')) recipients.add(jid);
      else if (jid.endsWith('@lid')) {
        const pn = this.store.lidToPn.get(jid);
        if (pn) recipients.add(pn);
      }
      if (recipients.size >= 150) break;
    }
    if (this.connection.me?.jid) recipients.add(this.connection.me.jid);
    return Array.from(recipients);
  }

  public async postStatus(params: {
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
    musicStyle?: 'pill' | 'vinyl' | 'cassette' | 'card';
  }): Promise<StatusItem> {
    const sock = this.ensureSocket();
    let payload: Record<string, unknown>;
    let localBuf: Buffer | null = null;
    let savedMime = params.mimetype || 'image/jpeg';

    const decodeB64 = (dataUrl: string) =>
      Buffer.from(dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl, 'base64');

    if (params.kind === 'image' && params.mediaBase64) {
      localBuf = decodeB64(params.mediaBase64);
      savedMime = params.mimetype || 'image/jpeg';
      const musicCaption =
        params.musicTitle && !params.text.includes(params.musicTitle)
          ? [params.text, `♪ ${params.musicTitle}${params.musicArtist ? ` — ${params.musicArtist}` : ''}`]
              .filter(Boolean)
              .join('\n')
          : params.text;
      payload = { image: localBuf, caption: musicCaption || undefined };
    } else if (params.kind === 'video' && params.mediaBase64) {
      localBuf = decodeB64(params.mediaBase64);
      savedMime = params.mimetype || 'video/mp4';
      const musicCaption =
        params.musicTitle && !params.text.includes(params.musicTitle)
          ? [params.text, `♪ ${params.musicTitle}${params.musicArtist ? ` — ${params.musicArtist}` : ''}`]
              .filter(Boolean)
              .join('\n')
          : params.text;
      payload = {
        video: localBuf,
        mimetype: savedMime,
        caption: musicCaption || undefined,
      };
    } else if (params.kind === 'audio' && (params.mediaBase64 || params.audioBase64)) {
      localBuf = decodeB64((params.mediaBase64 || params.audioBase64)!);
      const isPtt = Boolean(params.isVoiceNote);
      savedMime = isPtt ? 'audio/ogg; codecs=opus' : params.mimetype || params.audioMimetype || 'audio/mpeg';
      payload = {
        audio: localBuf,
        mimetype: savedMime,
        ptt: isPtt,
      };
    } else {
      const musicText =
        params.musicTitle && !params.text.includes(params.musicTitle)
          ? [params.text, `♪ ${params.musicTitle}${params.musicArtist ? ` — ${params.musicArtist}` : ''}`]
              .filter(Boolean)
              .join('\n')
          : params.text;
      payload = { text: musicText };
    }

    const statusJidList = this.collectStatusRecipients();
    const sent = await sock.sendMessage('status@broadcast', payload as never, {
      backgroundColor: params.backgroundColor || '#008069',
      font: typeof params.font === 'number' ? Math.max(0, Math.min(5, Math.floor(params.font))) : 1,
      statusJidList,
    });
    const id = sent?.key?.id ?? `status_${Date.now()}`;
    let mediaUrl: string | undefined;
    if (localBuf) {
      const saved = saveMediaBuffer(id, localBuf, savedMime);
      mediaUrl = saved?.url;
    }

    // If a music/audio overlay track was attached to a text/image/video status, save it locally for synchronized playback
    let audioUrl: string | undefined;
    if (params.kind !== 'audio' && params.audioBase64) {
      const audioBuf = decodeB64(params.audioBase64);
      const savedAudio = saveMediaBuffer(`${id}_music`, audioBuf, params.audioMimetype || 'audio/mpeg');
      audioUrl = savedAudio?.url;
    } else if (params.kind === 'audio') {
      audioUrl = mediaUrl;
    }

    const item: StatusItem = {
      id,
      authorJid: this.connection.me?.jid ?? 'me',
      authorName: 'My status',
      timestamp: Date.now(),
      kind: params.kind,
      text: params.text,
      backgroundColor: params.backgroundColor || '#008069',
      font: params.font,
      mediaUrl,
      audioUrl,
      mimetype: savedMime,
      isVoiceNote: params.isVoiceNote,
      musicTitle: params.musicTitle || undefined,
      musicArtist: params.musicArtist || undefined,
      musicStyle: params.musicStyle || 'pill',
      fromMe: true,
      viewed: true,
    };
    this.store.statuses.set(id, item);
    this.store.statusesUpdatedAt = Date.now();
    this.store.scheduleSave();
    this.emit({ type: 'status:upsert', payload: [item] });
    return item;
  }

  public markStatusViewed(id: string): void {
    const item = this.store.statuses.get(id);
    if (!item) return;
    item.viewed = true;
    this.store.statuses.set(id, item);
    this.store.statusesUpdatedAt = Date.now();
    this.store.scheduleSave();
    this.emit({ type: 'status:upsert', payload: [item] });
  }

  public async reactToStatus(statusId: string, emoji: string): Promise<void> {
    const sock = this.ensureSocket();
    const item = this.store.statuses.get(statusId);
    if (!item) throw new Error('Status not found.');
    const raw = this.store.rawMessages.get(statusId) as WAMessage | undefined;
    const key = raw?.key ?? {
      remoteJid: 'status@broadcast',
      id: statusId,
      fromMe: item.fromMe,
      participant: item.authorJid,
    };
    const statusJidList = item.fromMe
      ? this.collectStatusRecipients()
      : Array.from(new Set([item.authorJid, this.connection.me?.jid || ''].filter(Boolean)));
    if (typeof (sock as unknown as { reactToStatus?: unknown }).reactToStatus === 'function') {
      await sock.reactToStatus('status@broadcast', key, emoji, statusJidList);
    } else {
      await sock.sendMessage(item.authorJid, { text: emoji });
    }
  }

  public async replyToStatus(statusId: string, text: string): Promise<ChatMessage> {
    const item = this.store.statuses.get(statusId);
    if (!item) throw new Error('Status not found.');
    const trimmed = text.trim();
    if (!trimmed) throw new Error('Reply text cannot be empty.');
    const targetJid = jidNormalizedUser(item.authorJid);
    return this.sendMessage({
      chatJid: targetJid,
      kind: 'text',
      text: `↪ Status reply: ${trimmed}`,
    });
  }

  public async deleteStatus(statusId: string): Promise<void> {
    const sock = this.ensureSocket();
    const item = this.store.statuses.get(statusId);
    if (!item || !item.fromMe) throw new Error('You can only delete your own status updates.');
    const statusJidList = this.collectStatusRecipients();
    await sock.sendMessage(
      'status@broadcast',
      {
        delete: {
          remoteJid: 'status@broadcast',
          fromMe: true,
          id: statusId,
        },
      } as never,
      { statusJidList }
    );
    this.store.statuses.delete(statusId);
    this.store.statusesUpdatedAt = Date.now();
    this.store.scheduleSave();
    this.emit({ type: 'status:delete', payload: [statusId] });
  }

  public async rejectCall(callId: string, callFrom: string): Promise<void> {
    const sock = this.ensureSocket();
    await sock.rejectCall(callId, jidNormalizedUser(callFrom));
    const existing = this.store.calls.get(callId);
    if (existing) {
      existing.status = 'reject';
      this.store.scheduleSave();
      this.emit({ type: 'call:upsert', payload: [existing] });
    }
  }

  public async updateProfile(params: { name?: string; about?: string }): Promise<MeProfile> {
    const sock = this.ensureSocket();
    if (params.name?.trim()) {
      await sock.updateProfileName(params.name.trim());
    }
    if (params.about?.trim()) {
      await sock.updateProfileStatus(params.about.trim());
    }
    const me: MeProfile = {
      jid: this.connection.me?.jid ?? '',
      phone: this.connection.me?.phone ?? '',
      avatarUrl: this.connection.me?.avatarUrl,
      name: params.name?.trim() || this.connection.me?.name || 'You',
      about: params.about?.trim() || this.connection.me?.about || '',
    };
    this.updateConnection({ me });
    return me;
  }

  public async updateProfilePhoto(base64: string): Promise<MeProfile> {
    const sock = this.ensureSocket();
    const jid = this.connection.me?.jid;
    if (!jid) throw new Error('Account not ready.');
    const stripped = base64.includes(',') ? base64.split(',')[1] : base64;
    const buf = Buffer.from(stripped, 'base64');
    await sock.updateProfilePicture(jid, buf);
    this.store.avatarCache.delete(jid);
    await this.refreshOwnProfile(jid);
    return this.connection.me!;
  }

  public async removeProfilePhoto(): Promise<MeProfile> {
    const sock = this.ensureSocket();
    const jid = this.connection.me?.jid;
    if (!jid) throw new Error('Account not ready.');
    await sock.removeProfilePicture(jid);
    this.store.avatarCache.delete(jid);
    const me: MeProfile = { ...this.connection.me!, avatarUrl: undefined };
    this.updateConnection({ me });
    return me;
  }

  public async logout(): Promise<void> {
    this.manualClose = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.sock) {
      try {
        await this.sock.logout();
      } catch {
        // ignore
      }
      await this.destroySocket(false);
    }
    this.clearAuthFolder();
    this.store.clearAll();
    this.updateConnection({
      status: 'idle',
      qrDataUrl: null,
      pairingCode: null,
      pairingPhone: null,
      me: null,
      syncProgress: null,
      errorMessage: null,
    });
  }

  public async resetSession(): Promise<void> {
    this.manualClose = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    await this.destroySocket(false);
    this.clearAuthFolder();
    this.store.clearAll();
    this.updateConnection({
      status: 'idle',
      qrDataUrl: null,
      pairingCode: null,
      pairingPhone: null,
      me: null,
      syncProgress: null,
      errorMessage: null,
    });
  }

  private clearAuthFolder(): void {
    try {
      if (fs.existsSync(AUTH_DIR)) {
        fs.rmSync(AUTH_DIR, { recursive: true, force: true });
      }
      ensureDirs();
    } catch {
      // ignore
    }
  }

  public renameContact(jid: string, newName: string) {
    const cleanJid = jidNormalizedUser(jid);
    const result = this.store.renameContact(cleanJid, newName);
    if (result.contacts.length > 0) this.emit({ type: 'contacts:upsert', payload: result.contacts });
    if (result.chats.length > 0) this.emit({ type: 'chats:upsert', payload: result.chats });
    if (result.statuses.length > 0) this.emit({ type: 'status:upsert', payload: result.statuses });
    if (result.calls.length > 0) this.emit({ type: 'call:upsert', payload: result.calls });
    return result;
  }

  public syncSavedNames() {
    const reconciled = this.store.reconcileSavedNames();
    if (reconciled.chats.length > 0) this.emit({ type: 'chats:upsert', payload: reconciled.chats });
    if (reconciled.statuses.length > 0) this.emit({ type: 'status:upsert', payload: reconciled.statuses });
    if (reconciled.calls.length > 0) this.emit({ type: 'call:upsert', payload: reconciled.calls });
    return {
      updatedChats: reconciled.chats.length,
      updatedStatuses: reconciled.statuses.length,
      updatedCalls: reconciled.calls.length,
    };
  }

  public async broadcastMessage(targetChatJids: string[], text: string): Promise<number> {
    const cleanText = text.trim();
    if (!cleanText) throw new Error('Message text is required.');
    const uniqueTargets = Array.from(new Set(targetChatJids.map((j) => j.trim()).filter(Boolean))).slice(0, 50);
    if (uniqueTargets.length === 0) throw new Error('Select at least one recipient.');
    let sent = 0;
    for (const chatJid of uniqueTargets) {
      await this.sendMessage({ chatJid, kind: 'text', text: cleanText });
      sent += 1;
    }
    return sent;
  }

  public async pinMessage(
    chatJid: string,
    messageId: string,
    unpin = false,
    durationSec = 604800
  ): Promise<PinnedMessageEntry[]> {
    const cleanJid = jidNormalizedUser(chatJid);
    const list = [...(this.store.pinnedMessages.get(cleanJid) ?? [])];
    const msg = this.store.findMessage(messageId, cleanJid);

    if (this.sock && this.connection.status === 'open') {
      try {
        const key = {
          remoteJid: cleanJid,
          id: messageId,
          fromMe: Boolean(msg?.fromMe),
          participant: cleanJid.endsWith('@g.us') && !msg?.fromMe ? msg?.senderJid : undefined,
        };
        await this.sock.sendMessage(cleanJid, {
          pin: key,
          type: unpin ? 2 : 1,
          time: unpin ? undefined : durationSec,
        } as never);
      } catch {
        // Keep local pin state even if WhatsApp server rejects pin on older messages
      }
    }

    let next: PinnedMessageEntry[];
    if (unpin) {
      next = list.filter((p) => p.messageId !== messageId);
    } else {
      const expiresAt = durationSec > 0 ? Date.now() + durationSec * 1000 : undefined;
      const filtered = list.filter((p) => p.messageId !== messageId);
      next = [
        {
          messageId,
          pinnedAt: Date.now(),
          pinnedBy: this.connection.me?.jid,
          expiresAt,
        },
        ...filtered,
      ].slice(0, 3);
    }

    if (next.length > 0) this.store.pinnedMessages.set(cleanJid, next);
    else this.store.pinnedMessages.delete(cleanJid);
    this.store.scheduleSave();
    this.emit({ type: 'pin:update', payload: { chatJid: cleanJid, pins: next } });
    return next;
  }

  public scheduleMessage(chatJid: string, text: string, scheduledFor: number): ScheduledMessageItem {
    const cleanJid = jidNormalizedUser(chatJid);
    const cleanText = text.trim();
    if (!cleanJid || !cleanText) throw new Error('Chat and message text are required.');
    const targetMs = Number(scheduledFor);
    if (!Number.isFinite(targetMs) || targetMs < Date.now() + 5000) {
      throw new Error('Scheduled time must be in the future.');
    }
    const item: ScheduledMessageItem = {
      id: `sch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      chatJid: cleanJid,
      text: cleanText.slice(0, 4000),
      scheduledFor: targetMs,
      createdAt: Date.now(),
      status: 'pending',
    };
    this.store.scheduledMessages.set(item.id, item);
    this.store.scheduleSave();
    this.emit({ type: 'scheduled:upsert', payload: item });
    return item;
  }

  public cancelScheduledMessage(id: string): void {
    const item = this.store.scheduledMessages.get(id);
    if (!item) return;
    this.store.scheduledMessages.delete(id);
    this.store.scheduleSave();
    this.emit({ type: 'scheduled:delete', payload: id });
  }

  public listScheduledMessages(): ScheduledMessageItem[] {
    return Array.from(this.store.scheduledMessages.values()).sort(
      (a, b) => a.scheduledFor - b.scheduledFor
    );
  }

  private isProcessingScheduled = false;
  private async processDueScheduledMessages(): Promise<void> {
    if (this.isProcessingScheduled) return;
    if (!this.sock || this.connection.status !== 'open') return;
    this.isProcessingScheduled = true;
    try {
      const now = Date.now();
      for (const item of Array.from(this.store.scheduledMessages.values())) {
        if (item.status !== 'pending' || item.scheduledFor > now) continue;
        try {
          await this.sendMessage({ chatJid: item.chatJid, kind: 'text', text: item.text });
          const updated: ScheduledMessageItem = { ...item, status: 'sent', error: undefined };
          this.store.scheduledMessages.set(item.id, updated);
          this.emit({ type: 'scheduled:upsert', payload: updated });
        } catch (err) {
          const updated: ScheduledMessageItem = {
            ...item,
            status: 'failed',
            error: err instanceof Error ? err.message : 'Failed to send.',
          };
          this.store.scheduledMessages.set(item.id, updated);
          this.emit({ type: 'scheduled:upsert', payload: updated });
        }
        this.store.scheduleSave();
      }
    } finally {
      this.isProcessingScheduled = false;
    }
  }

  public addReminder(chatJid: string, messageId: string, text: string, remindAt: number): ReminderItem {
    const cleanJid = jidNormalizedUser(chatJid);
    const targetMs = Number(remindAt);
    if (!cleanJid || !messageId) throw new Error('Chat and message are required.');
    if (!Number.isFinite(targetMs) || targetMs < Date.now() + 5000) {
      throw new Error('Reminder time must be in the future.');
    }
    const rem: ReminderItem = {
      id: `rem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
      chatJid: cleanJid,
      messageId,
      text: (text || 'Reminder').trim().slice(0, 240),
      remindAt: targetMs,
      done: false,
      createdAt: Date.now(),
    };
    this.store.reminders.set(rem.id, rem);
    this.store.scheduleSave();
    this.emit({ type: 'reminder:upsert', payload: rem });
    return rem;
  }

  public completeReminder(id: string, done = true): ReminderItem | null {
    const existing = this.store.reminders.get(id);
    if (!existing) return null;
    const updated: ReminderItem = { ...existing, done };
    this.store.reminders.set(id, updated);
    this.store.scheduleSave();
    this.emit({ type: 'reminder:upsert', payload: updated });
    return updated;
  }

  public deleteReminder(id: string): void {
    if (!this.store.reminders.has(id)) return;
    this.store.reminders.delete(id);
    this.store.scheduleSave();
    this.emit({ type: 'reminder:delete', payload: id });
  }

  public listReminders(): ReminderItem[] {
    return Array.from(this.store.reminders.values()).sort((a, b) => a.remindAt - b.remindAt);
  }

  public createLabel(name: string, color: string): ChatLabel {
    const cleanName = name.trim().slice(0, 32);
    if (!cleanName) throw new Error('Folder name is required.');
    const safeColor = /^#[0-9a-fA-F]{6}$/.test(color) ? color : '#1daa61';
    const label: ChatLabel = {
      id: `lbl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      color: safeColor,
      createdAt: Date.now(),
    };
    this.store.chatLabels = [...this.store.chatLabels, label].slice(0, 30);
    this.store.scheduleSave();
    this.emit({
      type: 'labels:update',
      payload: {
        labels: this.store.chatLabels,
        assignments: this.store.getChatLabelAssignmentsObject(),
      },
    });
    return label;
  }

  public deleteLabel(id: string): void {
    this.store.chatLabels = this.store.chatLabels.filter((l) => l.id !== id);
    for (const [jid, list] of this.store.chatLabelAssignments) {
      const next = list.filter((x) => x !== id);
      if (next.length > 0) this.store.chatLabelAssignments.set(jid, next);
      else this.store.chatLabelAssignments.delete(jid);
    }
    this.store.scheduleSave();
    this.emit({
      type: 'labels:update',
      payload: {
        labels: this.store.chatLabels,
        assignments: this.store.getChatLabelAssignmentsObject(),
      },
    });
  }

  public setChatLabels(chatJid: string, labelIds: string[]): string[] {
    const cleanJid = jidNormalizedUser(chatJid);
    const validIds = new Set(this.store.chatLabels.map((l) => l.id));
    const next = Array.from(new Set(labelIds.filter((id) => validIds.has(id))));
    if (next.length > 0) this.store.chatLabelAssignments.set(cleanJid, next);
    else this.store.chatLabelAssignments.delete(cleanJid);
    this.store.scheduleSave();
    this.emit({
      type: 'labels:update',
      payload: {
        labels: this.store.chatLabels,
        assignments: this.store.getChatLabelAssignmentsObject(),
      },
    });
    return next;
  }

  private async destroySocket(setManual: boolean): Promise<void> {
    if (setManual) this.manualClose = true;
    const old = this.sock;
    this.sock = null;
    if (old) {
      try {
        const events = [
          'connection.update',
          'creds.update',
          'messaging-history.set',
          'contacts.upsert',
          'contacts.update',
          'chats.upsert',
          'chats.update',
          'chats.delete',
          'messages.upsert',
          'messages.update',
          'messages.delete',
          'message-receipt.update',
          'presence.update',
          'call',
          'groups.update',
          'group-participants.update',
        ] as const;
        for (const ev of events) {
          old.ev.removeAllListeners(ev as never);
        }
        old.ws?.close();
      } catch {
        // ignore
      }
    }
  }
}
