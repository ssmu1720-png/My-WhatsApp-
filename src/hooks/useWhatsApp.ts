import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CallLogItem,
  ChatLabel,
  ChatMessage,
  ChatSummary,
  ConnectionSnapshot,
  ContactRecord,
  GroupDetails,
  InitialAppPayload,
  LinkPreviewData,
  MeProfile,
  PinnedMessageEntry,
  PresenceInfo,
  PrivacySettings,
  ReminderItem,
  ScheduledMessageItem,
  SearchMessageHit,
  ServerEvent,
  StatusItem,
} from '../../shared/types.ts';
import { playMessageTone, playSendClick, type MessageToneId } from '../lib/sounds.ts';

async function api<T>(path: string, options?: RequestInit, timeoutMs = 25000): Promise<T> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      ...options,
      signal: options?.signal ?? controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(options?.headers ?? {}),
      },
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  } finally {
    window.clearTimeout(timer);
  }
}

const DEFAULT_CONNECTION: ConnectionSnapshot = {
  status: 'idle',
  qrDataUrl: null,
  pairingCode: null,
  pairingPhone: null,
  errorMessage: null,
  me: null,
  syncProgress: null,
  library: 'Casper-Tech Baileys (xspacesocket 1.3.4)',
};

function sortChats(list: ChatSummary[]): ChatSummary[] {
  return [...list].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.lastMessageTimestamp - a.lastMessageTimestamp;
  });
}

export interface SoundPreferences {
  messageTone: MessageToneId;
  groupTone: MessageToneId;
  volume: number;
  sendSound: boolean;
  inAppBanners: boolean;
}

export interface IncomingBannerItem {
  id: string;
  chatJid: string;
  senderName: string;
  chatName: string;
  text: string;
  avatarUrl?: string;
  isGroup: boolean;
  timestamp: number;
}

const DEFAULT_SOUND_PREFS: SoundPreferences = {
  messageTone: 'chime',
  groupTone: 'pop',
  volume: 70,
  sendSound: true,
  inAppBanners: true,
};

export function useWhatsApp(
  soundEnabled: boolean,
  activeChatJid: string | null,
  desktopNotifications = false,
  soundPrefs: SoundPreferences = DEFAULT_SOUND_PREFS
) {
  const [hydrated, setHydrated] = useState(false);
  const [wsConnected, setWsConnected] = useState(false);
  const [connection, setConnection] = useState<ConnectionSnapshot>(DEFAULT_CONNECTION);
  const [chatsMap, setChatsMap] = useState<Record<string, ChatSummary>>({});
  const [contacts, setContacts] = useState<Record<string, ContactRecord>>({});
  const [messagesByChat, setMessagesByChat] = useState<Record<string, ChatMessage[]>>({});
  const [presence, setPresence] = useState<Record<string, PresenceInfo>>({});
  const [statuses, setStatuses] = useState<StatusItem[]>([]);
  const [calls, setCalls] = useState<CallLogItem[]>([]);
  const [blockedJids, setBlockedJids] = useState<string[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<Record<string, PinnedMessageEntry[]>>({});
  const [scheduledMessages, setScheduledMessages] = useState<ScheduledMessageItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [chatLabels, setChatLabels] = useState<ChatLabel[]>([]);
  const [chatLabelAssignments, setChatLabelAssignments] = useState<Record<string, string[]>>({});
  const [incomingBanner, setIncomingBanner] = useState<IncomingBannerItem | null>(null);
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const soundPrefsRef = useRef(soundPrefs);
  const desktopNotificationsRef = useRef(desktopNotifications);
  const activeChatJidRef = useRef(activeChatJid);
  const chatsMapRef = useRef<Record<string, ChatSummary>>({});
  const hydratedRef = useRef(false);
  const lastSyncRef = useRef<number>(Date.now());

  soundEnabledRef.current = soundEnabled;
  soundPrefsRef.current = soundPrefs;
  desktopNotificationsRef.current = desktopNotifications;
  activeChatJidRef.current = activeChatJid;
  chatsMapRef.current = chatsMap;

  const dismissBanner = useCallback(() => {
    setIncomingBanner(null);
    if (bannerTimerRef.current) {
      window.clearTimeout(bannerTimerRef.current);
      bannerTimerRef.current = null;
    }
  }, []);

  const showToast = useCallback((text: string, tone: 'ok' | 'error' = 'ok') => {
    setToast({ text, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const applyInit = useCallback((payload: InitialAppPayload) => {
    setConnection(payload.connection);
    const nextChats: Record<string, ChatSummary> = {};
    for (const ch of payload.chats) nextChats[ch.jid] = ch;
    setChatsMap(nextChats);
    chatsMapRef.current = nextChats;
    setContacts(payload.contacts || {});
    setMessagesByChat(payload.messagesByChat || {});
    setPresence(payload.presence || {});
    setStatuses(payload.statuses || []);
    setCalls(payload.calls || []);
    setBlockedJids(payload.blockedJids || []);
    setPinnedMessages(payload.pinnedMessages || {});
    setScheduledMessages(payload.scheduledMessages || []);
    setReminders(payload.reminders || []);
    setChatLabels(payload.chatLabels || []);
    setChatLabelAssignments(payload.chatLabelAssignments || {});
    hydratedRef.current = true;
    setHydrated(true);
  }, []);

  const handleEvent = useCallback(
    (event: ServerEvent) => {
      switch (event.type) {
        case 'init':
          applyInit(event.payload);
          break;
        case 'connection:update':
          setConnection(event.payload);
          break;
        case 'chats:upsert':
          setChatsMap((prev) => {
            if (event.payload.length === 0) return prev;
            let changed = false;
            let next = prev;
            for (const ch of event.payload) {
              const cur = next[ch.jid];
              if (
                cur &&
                cur.name === ch.name &&
                cur.unreadCount === ch.unreadCount &&
                cur.lastMessageTimestamp === ch.lastMessageTimestamp &&
                cur.lastMessagePreview === ch.lastMessagePreview &&
                cur.pinned === ch.pinned &&
                cur.archived === ch.archived &&
                cur.mutedUntil === ch.mutedUntil &&
                cur.favorite === ch.favorite &&
                cur.avatarUrl === ch.avatarUrl
              ) {
                continue;
              }
              if (!changed) {
                next = { ...prev };
                changed = true;
              }
              next[ch.jid] = { ...next[ch.jid], ...ch };
            }
            return next;
          });
          break;
        case 'chats:update':
          setChatsMap((prev) => {
            if (event.payload.length === 0) return prev;
            let changed = false;
            let next = prev;
            for (const u of event.payload) {
              const base = next[u.jid];
              if (base) {
                let entryDiff = false;
                for (const k of Object.keys(u) as Array<keyof ChatSummary>) {
                  if (base[k] !== u[k]) {
                    entryDiff = true;
                    break;
                  }
                }
                if (!entryDiff) continue;
                if (!changed) {
                  next = { ...prev };
                  changed = true;
                }
                next[u.jid] = { ...base, ...u };
              } else {
                if (!changed) {
                  next = { ...prev };
                  changed = true;
                }
                next[u.jid] = {
                  name: u.name || u.phone || u.jid,
                  isGroup: u.jid.endsWith('@g.us'),
                  isNewsletter: u.jid.endsWith('@newsletter'),
                  isBroadcast: u.jid.endsWith('@broadcast'),
                  unreadCount: 0,
                  lastMessageTimestamp: 0,
                  lastMessagePreview: '',
                  lastMessageFromMe: false,
                  pinned: false,
                  archived: false,
                  mutedUntil: 0,
                  favorite: false,
                  ...u,
                };
              }
            }
            return next;
          });
          break;
        case 'chats:delete':
          setChatsMap((prev) => {
            const next = { ...prev };
            for (const jid of event.payload) delete next[jid];
            return next;
          });
          setMessagesByChat((prev) => {
            const next = { ...prev };
            for (const jid of event.payload) delete next[jid];
            return next;
          });
          break;
        case 'messages:upsert': {
          const { chatJid, messages } = event.payload;
          let gotFreshIncoming = false;
          let newestIncoming: ChatMessage | null = null;

          setMessagesByChat((prev) => {
            const list = [...(prev[chatJid] ?? [])];
            const indexById = new Map<string, number>();
            list.forEach((m, i) => indexById.set(m.id, i));
            for (const msg of messages) {
              const idx = indexById.get(msg.id);
              if (idx !== undefined) {
                list[idx] = { ...list[idx], ...msg };
              } else {
                indexById.set(msg.id, list.length);
                list.push(msg);
                if (!msg.fromMe && Date.now() - msg.timestamp < 30000) {
                  gotFreshIncoming = true;
                  newestIncoming = msg;
                }
              }
            }
            list.sort((a, b) => a.timestamp - b.timestamp);
            return { ...prev, [chatJid]: list };
          });

          if (hydratedRef.current && gotFreshIncoming && newestIncoming) {
            const nm = newestIncoming as ChatMessage;
            const chat = chatsMapRef.current[chatJid];
            const isMuted = Boolean(chat && (chat.mutedUntil === -1 || chat.mutedUntil > Date.now()));
            const isActiveVisible =
              activeChatJidRef.current === chatJid && document.visibilityState === 'visible';
            if (!isActiveVisible && !isMuted) {
              const sp = soundPrefsRef.current;
              const isGroup = chatJid.endsWith('@g.us');
              if (soundEnabledRef.current) {
                playMessageTone(isGroup ? sp.groupTone : sp.messageTone, sp.volume);
              }
              if (sp.inAppBanners && document.visibilityState === 'visible') {
                setIncomingBanner({
                  id: nm.id,
                  chatJid,
                  senderName: nm.senderName || chat?.name || 'New message',
                  chatName: chat?.name || nm.senderName || 'WhatsApp Chat',
                  text: nm.text || (nm.kind === 'audio' ? 'Voice message' : `[${nm.kind}]`),
                  avatarUrl: chat?.avatarUrl,
                  isGroup,
                  timestamp: nm.timestamp,
                });
                if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
                bannerTimerRef.current = window.setTimeout(() => setIncomingBanner(null), 5500);
              }
              if (
                desktopNotificationsRef.current &&
                typeof Notification !== 'undefined' &&
                Notification.permission === 'granted' &&
                document.visibilityState !== 'visible'
              ) {
                try {
                  new Notification(chat?.name || nm.senderName || 'New WhatsApp message', {
                    body: nm.text || nm.kind,
                  });
                } catch {
                  // ignore
                }
              }
            }
          }
          break;
        }
        case 'messages:update':
          setMessagesByChat((prev) => {
            let changed = false;
            let next = prev;
            for (const updated of event.payload) {
              const list = next[updated.chatJid];
              if (!list) continue;
              const idx = list.findIndex((m) => m.id === updated.id);
              if (idx >= 0) {
                if (!changed) {
                  next = { ...prev };
                  changed = true;
                }
                const copy = [...list];
                copy[idx] = { ...copy[idx], ...updated };
                next[updated.chatJid] = copy;
              }
            }
            return next;
          });
          break;
        case 'messages:delete':
          setMessagesByChat((prev) => {
            const list = prev[event.payload.chatJid];
            if (!list) return prev;
            const idSet = new Set(event.payload.ids);
            return {
              ...prev,
              [event.payload.chatJid]: list.filter((m) => !idSet.has(m.id)),
            };
          });
          break;
        case 'contacts:upsert':
          setContacts((prev) => {
            const next = { ...prev };
            for (const c of event.payload) {
              next[c.jid] = { ...next[c.jid], ...c };
            }
            return next;
          });
          break;
        case 'presence:update':
          setPresence((prev) => {
            const cur = prev[event.payload.jid];
            const nxt = event.payload.info;
            if (
              cur &&
              cur.state === nxt.state &&
              cur.lastSeen === nxt.lastSeen &&
              cur.participantJid === nxt.participantJid
            ) {
              return prev;
            }
            return { ...prev, [event.payload.jid]: nxt };
          });
          break;
        case 'status:upsert':
          setStatuses((prev) => {
            const byId = new Map<string, StatusItem>();
            for (const item of prev) byId.set(item.id, item);
            for (const item of event.payload) byId.set(item.id, item);
            return Array.from(byId.values()).sort((a, b) => b.timestamp - a.timestamp);
          });
          break;
        case 'status:delete': {
          const delSet = new Set(event.payload);
          setStatuses((prev) => prev.filter((item) => !delSet.has(item.id)));
          break;
        }
        case 'call:upsert':
          setCalls((prev) => {
            const byId = new Map<string, CallLogItem>();
            for (const item of prev) byId.set(item.id, item);
            for (const item of event.payload) byId.set(item.id, item);
            return Array.from(byId.values()).sort((a, b) => b.timestamp - a.timestamp);
          });
          break;
        case 'blocklist:update':
          setBlockedJids(event.payload);
          break;
        case 'pin:update':
          setPinnedMessages((prev) => {
            const next = { ...prev };
            if (event.payload.pins.length > 0) next[event.payload.chatJid] = event.payload.pins;
            else delete next[event.payload.chatJid];
            return next;
          });
          break;
        case 'scheduled:upsert':
          setScheduledMessages((prev) => {
            const rest = prev.filter((x) => x.id !== event.payload.id);
            return [...rest, event.payload].sort((a, b) => a.scheduledFor - b.scheduledFor);
          });
          break;
        case 'scheduled:delete':
          setScheduledMessages((prev) => prev.filter((x) => x.id !== event.payload));
          break;
        case 'reminder:upsert':
          setReminders((prev) => {
            const rest = prev.filter((x) => x.id !== event.payload.id);
            return [...rest, event.payload].sort((a, b) => a.remindAt - b.remindAt);
          });
          break;
        case 'reminder:delete':
          setReminders((prev) => prev.filter((x) => x.id !== event.payload));
          break;
        case 'labels:update':
          setChatLabels(event.payload.labels);
          setChatLabelAssignments(event.payload.assignments);
          break;
      }
    },
    [applyInit]
  );

  useEffect(() => {
    let active = true;
    let pingInterval: number | null = null;

    const connectWs = () => {
      if (!active) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => {
        if (!active) return;
        const wasRetry = retryRef.current > 0;
        retryRef.current = 0;
        setWsConnected(true);
        if (pingInterval) window.clearInterval(pingInterval);
        pingInterval = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25000);
        // Catch up any messages missed while reconnecting
        if (wasRetry) {
          void api<{
            connection: ConnectionSnapshot;
            chats: ChatSummary[];
            messagesByChat: Record<string, ChatMessage[]>;
            statuses?: StatusItem[];
            calls?: CallLogItem[];
            presence?: Record<string, PresenceInfo>;
            blockedJids: string[];
            serverTime: number;
          }>(`/api/sync?since=${encodeURIComponent(lastSyncRef.current)}`)
            .then((delta) => {
              if (!active) return;
              lastSyncRef.current = delta.serverTime;
              setConnection(delta.connection);
              setBlockedJids(delta.blockedJids || []);
              if (delta.chats.length > 0) {
                handleEvent({ type: 'chats:upsert', payload: delta.chats });
              }
              for (const [jid, msgs] of Object.entries(delta.messagesByChat || {})) {
                handleEvent({ type: 'messages:upsert', payload: { chatJid: jid, messages: msgs } });
              }
              if (delta.presence && typeof delta.presence === 'object') {
                setPresence((prev) => ({ ...prev, ...delta.presence }));
              }
              if (Array.isArray(delta.statuses)) {
                setStatuses(delta.statuses);
              }
              if (Array.isArray(delta.calls) && delta.calls.length > 0) {
                handleEvent({ type: 'call:upsert', payload: delta.calls });
              }
            })
            .catch(() => {});
        }
      };

      ws.onmessage = (ev) => {
        if (!active) return;
        try {
          const parsed = JSON.parse(String(ev.data)) as ServerEvent | { type: 'pong' };
          if (parsed.type === 'pong') return;
          lastSyncRef.current = Date.now();
          handleEvent(parsed as ServerEvent);
        } catch {
          // ignore
        }
      };

      ws.onclose = () => {
        if (!active) return;
        if (pingInterval) {
          window.clearInterval(pingInterval);
          pingInterval = null;
        }
        setWsConnected(false);
        const delay = Math.min(8000, 600 * Math.pow(1.6, retryRef.current));
        retryRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(connectWs, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connectWs();

    void api<InitialAppPayload>('/api/state')
      .then((data) => {
        if (active) {
          lastSyncRef.current = Date.now();
          applyInit(data);
        }
      })
      .catch(() => {
        if (active) setHydrated(true);
      });

    return () => {
      active = false;
      if (pingInterval) window.clearInterval(pingInterval);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (bannerTimerRef.current) window.clearTimeout(bannerTimerRef.current);
      wsRef.current?.close();
    };
  }, [applyInit, handleEvent]);

  // Always-on 60-second heartbeat ping for messages & statuses (and fast 3.5s fallback if WS drops)
  useEffect(() => {
    if (!hydrated) return;
    let active = true;
    const poll = () => {
      void api<{
        connection: ConnectionSnapshot;
        chats: ChatSummary[];
        messagesByChat: Record<string, ChatMessage[]>;
        statuses?: StatusItem[];
        calls?: CallLogItem[];
        presence?: Record<string, PresenceInfo>;
        blockedJids: string[];
        serverTime: number;
      }>(`/api/sync?since=${encodeURIComponent(lastSyncRef.current)}`)
        .then((delta) => {
          if (!active) return;
          lastSyncRef.current = delta.serverTime;
          setConnection((prev) =>
            prev.status === delta.connection.status &&
            prev.errorMessage === delta.connection.errorMessage &&
            prev.syncProgress === delta.connection.syncProgress &&
            prev.qrDataUrl === delta.connection.qrDataUrl
              ? prev
              : delta.connection
          );
          if (Array.isArray(delta.blockedJids)) {
            setBlockedJids((prev) =>
              prev.length === delta.blockedJids.length &&
              prev.every((id, i) => id === delta.blockedJids[i])
                ? prev
                : delta.blockedJids
            );
          }
          if (delta.chats.length > 0) {
            handleEvent({ type: 'chats:upsert', payload: delta.chats });
          }
          for (const [jid, msgs] of Object.entries(delta.messagesByChat || {})) {
            handleEvent({ type: 'messages:upsert', payload: { chatJid: jid, messages: msgs } });
          }
          if (delta.presence && typeof delta.presence === 'object') {
            const entries = Object.entries(delta.presence);
            if (entries.length > 0) {
              setPresence((prev) => {
                let changed = false;
                let next = prev;
                for (const [k, v] of entries) {
                  const cur = next[k];
                  if (
                    cur &&
                    cur.state === v.state &&
                    cur.lastSeen === v.lastSeen &&
                    cur.participantJid === v.participantJid
                  ) {
                    continue;
                  }
                  if (!changed) {
                    next = { ...prev };
                    changed = true;
                  }
                  next[k] = v;
                }
                return next;
              });
            }
          }
          if (Array.isArray(delta.statuses)) {
            const incoming = delta.statuses;
            setStatuses((prev) => {
              if (
                prev.length === incoming.length &&
                prev.every((p, i) => {
                  const n = incoming[i];
                  return n && p.id === n.id && p.viewed === n.viewed && p.timestamp === n.timestamp;
                })
              ) {
                return prev;
              }
              return incoming;
            });
          }
          if (Array.isArray(delta.calls) && delta.calls.length > 0) {
            handleEvent({ type: 'call:upsert', payload: delta.calls });
          }
        })
        .catch(() => {});
    };

    const intervalMs = wsConnected ? 60_000 : 3_500;
    const timer = window.setInterval(poll, intervalMs);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        poll();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [wsConnected, hydrated, handleEvent]);

  const chats = useMemo(() => sortChats(Object.values(chatsMap)), [chatsMap]);

  const unreadTotal = useMemo(
    () =>
      chats
        .filter((c) => !c.archived && !c.isNewsletter && c.unreadCount > 0)
        .reduce((acc, c) => acc + c.unreadCount, 0),
    [chats]
  );

  // Sync browser tab title with live unread badge count
  useEffect(() => {
    const base = 'ChatDesk — WhatsApp Web Client';
    document.title = unreadTotal > 0 ? `(${unreadTotal}) ${base}` : base;
  }, [unreadTotal]);

  const actions = useMemo(
    () => ({
      connect: async (forceNewQr = false) => {
        const snap = await api<ConnectionSnapshot>('/api/connect', {
          method: 'POST',
          body: JSON.stringify({ forceNewQr }),
        });
        setConnection(snap);
        return snap;
      },
      requestPairingCode: async (phoneNumber: string) => {
        return api<{ code: string; phone: string }>('/api/pair', {
          method: 'POST',
          body: JSON.stringify({ phoneNumber }),
        });
      },
      logout: async () => {
        await api('/api/logout', { method: 'POST' });
        showToast('Device unlinked cleanly.');
      },
      resetSession: async () => {
        await api('/api/reset-session', { method: 'POST' });
        showToast('Session cleared.');
      },
      sendMessage: async (payload: {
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
      }) => {
        const tempId = `temp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        if (payload.kind === 'text' && payload.text) {
          const optimistic: ChatMessage = {
            id: tempId,
            chatJid: payload.chatJid,
            senderJid: 'me',
            senderName: 'You',
            fromMe: true,
            timestamp: Date.now(),
            kind: 'text',
            text: payload.text,
            ack: 'pending',
            reactions: [],
          };
          setMessagesByChat((prev) => ({
            ...prev,
            [payload.chatJid]: [...(prev[payload.chatJid] ?? []), optimistic],
          }));
        }

        try {
          const sent = await api<ChatMessage>('/api/messages/send', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
          setMessagesByChat((prev) => {
            const list = (prev[payload.chatJid] ?? []).filter((m) => m.id !== tempId);
            if (!list.some((m) => m.id === sent.id)) {
              list.push(sent);
            }
            list.sort((a, b) => a.timestamp - b.timestamp);
            return { ...prev, [payload.chatJid]: list };
          });
          setChatsMap((prev) => {
            const existing = prev[payload.chatJid];
            if (!existing) return prev;
            return {
              ...prev,
              [payload.chatJid]: {
                ...existing,
                lastMessageTimestamp: sent.timestamp,
                lastMessagePreview: sent.text || sent.media?.fileName || sent.kind,
                lastMessageFromMe: true,
                lastMessageAck: sent.ack,
                unreadCount: 0,
              },
            };
          });
          if (soundEnabledRef.current && soundPrefsRef.current.sendSound) {
            playSendClick(soundPrefsRef.current.volume);
          }
          return sent;
        } catch (err) {
          setMessagesByChat((prev) => ({
            ...prev,
            [payload.chatJid]: (prev[payload.chatJid] ?? []).filter((m) => m.id !== tempId),
          }));
          throw err;
        }
      },
      forwardMessages: async (
        sourceChatJid: string,
        messageIds: string[],
        targetChatJids: string[]
      ) => {
        const res = await api<{ ok: boolean; count: number }>('/api/messages/forward', {
          method: 'POST',
          body: JSON.stringify({ sourceChatJid, messageIds, targetChatJids }),
        });
        showToast(`Forwarded ${res.count} message${res.count === 1 ? '' : 's'}.`);
        return res;
      },
      searchMessages: async (q: string) => {
        const res = await api<{ hits: SearchMessageHit[] }>(
          `/api/messages/search?q=${encodeURIComponent(q)}`
        );
        return res.hits;
      },
      getStarredMessages: async () => {
        const res = await api<{ hits: SearchMessageHit[] }>('/api/messages/starred');
        return res.hits;
      },
      editMessage: async (chatJid: string, messageId: string, text: string) => {
        const updated = await api<ChatMessage>('/api/messages/edit', {
          method: 'POST',
          body: JSON.stringify({ chatJid, messageId, text }),
        });
        handleEvent({ type: 'messages:update', payload: [updated] });
        return updated;
      },
      deleteMessage: async (chatJid: string, messageId: string, forEveryone: boolean) => {
        await api('/api/messages/delete', {
          method: 'POST',
          body: JSON.stringify({ chatJid, messageId, forEveryone }),
        });
        if (!forEveryone) {
          handleEvent({ type: 'messages:delete', payload: { chatJid, ids: [messageId] } });
        }
      },
      reactMessage: async (chatJid: string, messageId: string, emoji: string) => {
        await api('/api/messages/react', {
          method: 'POST',
          body: JSON.stringify({ chatJid, messageId, emoji }),
        });
      },
      toggleStar: async (chatJid: string, messageId: string) => {
        const updated = await api<ChatMessage | { ok: false }>('/api/messages/star', {
          method: 'POST',
          body: JSON.stringify({ chatJid, messageId }),
        });
        if ('id' in updated) {
          handleEvent({ type: 'messages:update', payload: [updated] });
        }
      },
      votePoll: async (chatJid: string, messageId: string, optionName: string) => {
        const updated = await api<ChatMessage>('/api/messages/vote', {
          method: 'POST',
          body: JSON.stringify({ chatJid, messageId, optionName }),
        });
        if (updated?.id) {
          handleEvent({ type: 'messages:update', payload: [updated] });
        }
      },
      loadChatMessages: async (chatJid: string) => {
        const res = await api<{ messages: ChatMessage[] }>(
          `/api/chats/${encodeURIComponent(chatJid)}/messages`
        );
        setMessagesByChat((prev) => ({ ...prev, [chatJid]: res.messages }));
        return res.messages;
      },
      fetchMoreHistory: async (chatJid: string, count = 40) => {
        const res = await api<{ requested: boolean; messages: ChatMessage[] }>(
          `/api/chats/${encodeURIComponent(chatJid)}/fetch-history`,
          { method: 'POST', body: JSON.stringify({ count }) }
        );
        if (res.messages.length > 0) {
          setMessagesByChat((prev) => ({ ...prev, [chatJid]: res.messages }));
        }
        showToast(res.requested ? 'Requesting older messages…' : 'All synced messages loaded.');
        return res;
      },
      markRead: async (chatJid: string) => {
        await api('/api/chats/read', {
          method: 'POST',
          body: JSON.stringify({ chatJid }),
        });
      },
      markUnread: async (chatJid: string) => {
        await api('/api/chats/unread', {
          method: 'POST',
          body: JSON.stringify({ chatJid }),
        });
      },
      setDisappearing: async (chatJid: string, seconds: number) => {
        await api('/api/chats/disappearing', {
          method: 'POST',
          body: JSON.stringify({ chatJid, seconds }),
        });
        showToast(seconds === 0 ? 'Disappearing messages turned off.' : 'Disappearing timer updated.');
      },
      updateChat: async (
        chatJid: string,
        patch: { pinned?: boolean; archived?: boolean; muted?: boolean; favorite?: boolean }
      ) => {
        await api('/api/chats/update', {
          method: 'POST',
          body: JSON.stringify({ chatJid, ...patch }),
        });
      },
      clearChat: async (chatJid: string) => {
        await api('/api/chats/clear', {
          method: 'POST',
          body: JSON.stringify({ chatJid }),
        });
        showToast('Chat messages cleared.');
      },
      deleteChat: async (chatJid: string) => {
        await api('/api/chats/delete', {
          method: 'POST',
          body: JSON.stringify({ chatJid }),
        });
        showToast('Chat removed.');
      },
      blockContact: async (jid: string, block: boolean) => {
        await api('/api/contacts/block', {
          method: 'POST',
          body: JSON.stringify({ jid, block }),
        });
        showToast(block ? 'Contact blocked.' : 'Contact unblocked.');
      },
      renameContact: async (jid: string, name: string) => {
        const res = await api<{
          ok: boolean;
          contacts: ContactRecord[];
          chats: ChatSummary[];
          statuses: StatusItem[];
          calls: CallLogItem[];
        }>('/api/contacts/rename', {
          method: 'POST',
          body: JSON.stringify({ jid, name }),
        });
        if (res.contacts?.length) handleEvent({ type: 'contacts:upsert', payload: res.contacts });
        if (res.chats?.length) handleEvent({ type: 'chats:upsert', payload: res.chats });
        if (res.statuses?.length) handleEvent({ type: 'status:upsert', payload: res.statuses });
        if (res.calls?.length) handleEvent({ type: 'call:upsert', payload: res.calls });
        showToast(name.trim() ? `Saved as "${name.trim()}".` : 'Custom name cleared.');
        return res;
      },
      syncSavedNames: async () => {
        const res = await api<{
          ok: boolean;
          updatedChats: number;
          updatedStatuses: number;
          updatedCalls: number;
        }>('/api/contacts/sync-names', { method: 'POST' });
        const total = res.updatedChats + res.updatedStatuses + res.updatedCalls;
        showToast(total > 0 ? `Synced ${total} saved name${total === 1 ? '' : 's'}.` : 'All saved names are up to date.');
        return res;
      },
      broadcastMessage: async (targetChatJids: string[], text: string) => {
        const res = await api<{ ok: boolean; count: number }>('/api/messages/broadcast', {
          method: 'POST',
          body: JSON.stringify({ targetChatJids, text }),
        });
        showToast(`Broadcast sent to ${res.count} chat${res.count === 1 ? '' : 's'}.`);
        return res;
      },
      sendPresence: async (
        chatJid: string,
        state: 'composing' | 'recording' | 'paused' | 'subscribe'
      ) => {
        await api('/api/chats/presence', {
          method: 'POST',
          body: JSON.stringify({ chatJid, state }),
        }).catch(() => {});
      },
      subscribePresenceBatch: async (jids: string[]) => {
        if (jids.length === 0) return;
        await api('/api/presence/batch-subscribe', {
          method: 'POST',
          body: JSON.stringify({ jids }),
        }).catch(() => {});
      },
      checkNumberAndStartChat: async (phone: string) => {
        return api<{ exists: boolean; chat: ChatSummary | null; phone: string }>('/api/chats/check', {
          method: 'POST',
          body: JSON.stringify({ phone }),
        });
      },
      createGroup: async (subject: string, participants: string[]) => {
        const g = await api<ChatSummary>('/api/groups/create', {
          method: 'POST',
          body: JSON.stringify({ subject, participants }),
        });
        showToast(`Created group "${g.name}".`);
        return g;
      },
      joinGroupByInvite: async (invite: string) => {
        const g = await api<ChatSummary>('/api/groups/join', {
          method: 'POST',
          body: JSON.stringify({ invite }),
        });
        showToast(`Joined "${g.name}".`);
        return g;
      },
      getGroupDetails: async (jid: string) => {
        return api<GroupDetails>(`/api/groups/${encodeURIComponent(jid)}`);
      },
      updateGroupSubject: async (jid: string, subject: string) => {
        await api(`/api/groups/${encodeURIComponent(jid)}/subject`, {
          method: 'POST',
          body: JSON.stringify({ subject }),
        });
        showToast('Group name updated.');
      },
      updateGroupDescription: async (jid: string, description: string) => {
        await api(`/api/groups/${encodeURIComponent(jid)}/description`, {
          method: 'POST',
          body: JSON.stringify({ description }),
        });
        showToast('Group description updated.');
      },
      updateGroupParticipants: async (
        jid: string,
        participants: string[],
        action: 'add' | 'remove' | 'promote' | 'demote'
      ) => {
        const details = await api<GroupDetails>(
          `/api/groups/${encodeURIComponent(jid)}/participants`,
          { method: 'POST', body: JSON.stringify({ participants, action }) }
        );
        showToast(`Updated group participants.`);
        return details;
      },
      updateGroupSetting: async (
        jid: string,
        setting: 'announcement' | 'not_announcement' | 'locked' | 'unlocked'
      ) => {
        const details = await api<GroupDetails>(
          `/api/groups/${encodeURIComponent(jid)}/setting`,
          { method: 'POST', body: JSON.stringify({ setting }) }
        );
        showToast('Group settings updated.');
        return details;
      },
      getGroupInviteLink: async (jid: string) => {
        const res = await api<{ url: string }>(`/api/groups/${encodeURIComponent(jid)}/invite`);
        return res.url;
      },
      revokeGroupInviteLink: async (jid: string) => {
        const res = await api<{ url: string }>(
          `/api/groups/${encodeURIComponent(jid)}/invite/revoke`,
          { method: 'POST' }
        );
        showToast('Invite link reset.');
        return res.url;
      },
      leaveGroup: async (jid: string) => {
        await api(`/api/groups/${encodeURIComponent(jid)}/leave`, { method: 'POST' });
        showToast('Left group.');
      },
      getPrivacySettings: async () => {
        return api<PrivacySettings>('/api/privacy');
      },
      updatePrivacySetting: async (key: keyof PrivacySettings, value: string) => {
        const res = await api<PrivacySettings>('/api/privacy', {
          method: 'POST',
          body: JSON.stringify({ key, value }),
        });
        showToast('Privacy setting saved.');
        return res;
      },
      postStatus: async (payload: {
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
      }) => {
        const st = await api<StatusItem>('/api/status/post', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Status published.');
        return st;
      },
      markStatusViewed: async (id: string) => {
        await api('/api/status/viewed', {
          method: 'POST',
          body: JSON.stringify({ id }),
        });
      },
      reactToStatus: async (id: string, emoji: string) => {
        await api('/api/status/react', {
          method: 'POST',
          body: JSON.stringify({ id, emoji }),
        });
        showToast(`Reacted ${emoji} to status.`);
      },
      replyToStatus: async (id: string, text: string) => {
        const msg = await api<ChatMessage>('/api/status/reply', {
          method: 'POST',
          body: JSON.stringify({ id, text }),
        });
        showToast('Reply sent.');
        return msg;
      },
      deleteStatus: async (id: string) => {
        await api(`/api/status/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        });
        setStatuses((prev) => prev.filter((item) => item.id !== id));
        showToast('Status deleted.');
      },
      rejectCall: async (callId: string, callFrom: string) => {
        await api('/api/calls/reject', {
          method: 'POST',
          body: JSON.stringify({ callId, callFrom }),
        });
        showToast('Call declined.');
      },
      updateProfile: async (payload: { name?: string; about?: string }) => {
        const me = await api<MeProfile>('/api/profile/update', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        showToast('Profile updated.');
        return me;
      },
      updateProfilePhoto: async (mediaBase64: string) => {
        const me = await api<MeProfile>('/api/profile/photo', {
          method: 'POST',
          body: JSON.stringify({ mediaBase64 }),
        });
        showToast('Profile photo updated.');
        return me;
      },
      removeProfilePhoto: async () => {
        const me = await api<MeProfile>('/api/profile/photo', { method: 'DELETE' });
        showToast('Profile photo removed.');
        return me;
      },
      pinMessage: async (chatJid: string, messageId: string, unpin = false, durationSec = 604800) => {
        const res = await api<{ ok: boolean; pins: PinnedMessageEntry[] }>('/api/messages/pin', {
          method: 'POST',
          body: JSON.stringify({ chatJid, messageId, unpin, durationSec }),
        });
        showToast(unpin ? 'Message unpinned.' : 'Message pinned.');
        return res.pins;
      },
      scheduleMessage: async (chatJid: string, text: string, scheduledFor: number) => {
        const item = await api<ScheduledMessageItem>('/api/scheduled', {
          method: 'POST',
          body: JSON.stringify({ chatJid, text, scheduledFor }),
        });
        showToast('Message scheduled.');
        return item;
      },
      cancelScheduledMessage: async (id: string) => {
        await api(`/api/scheduled/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('Scheduled message cancelled.');
      },
      addReminder: async (chatJid: string, messageId: string, text: string, remindAt: number) => {
        const item = await api<ReminderItem>('/api/reminders', {
          method: 'POST',
          body: JSON.stringify({ chatJid, messageId, text, remindAt }),
        });
        showToast('Reminder set.');
        return item;
      },
      completeReminder: async (id: string, done = true) => {
        return api<ReminderItem>(`/api/reminders/${encodeURIComponent(id)}/done`, {
          method: 'POST',
          body: JSON.stringify({ done }),
        });
      },
      deleteReminder: async (id: string) => {
        await api(`/api/reminders/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('Reminder removed.');
      },
      createLabel: async (name: string, color: string) => {
        const lbl = await api<ChatLabel>('/api/labels', {
          method: 'POST',
          body: JSON.stringify({ name, color }),
        });
        showToast(`Created folder "${lbl.name}".`);
        return lbl;
      },
      deleteLabel: async (id: string) => {
        await api(`/api/labels/${encodeURIComponent(id)}`, { method: 'DELETE' });
        showToast('Folder removed.');
      },
      setChatLabels: async (chatJid: string, labelIds: string[]) => {
        const res = await api<{ ok: boolean; labelIds: string[] }>(
          `/api/chats/${encodeURIComponent(chatJid)}/labels`,
          { method: 'POST', body: JSON.stringify({ labelIds }) }
        );
        return res.labelIds;
      },
      fetchLinkPreview: async (url: string) => {
        return api<LinkPreviewData>(`/api/link-preview?url=${encodeURIComponent(url)}`, undefined, 8000);
      },
      summarizeChat: async (chatJid: string) => {
        return api<{ summary: string; keyPoints: string[]; actionItems: string[] }>(
          '/api/ai/summarize',
          { method: 'POST', body: JSON.stringify({ chatJid }) },
          40000
        );
      },
      getSmartReplies: async (chatJid: string) => {
        return api<{ replies: string[] }>(
          '/api/ai/smart-replies',
          { method: 'POST', body: JSON.stringify({ chatJid }) },
          20000
        );
      },
      translateMessage: async (text: string, targetLanguage: string) => {
        return api<{ translated: string }>(
          '/api/ai/translate',
          { method: 'POST', body: JSON.stringify({ text, targetLanguage }) },
          20000
        );
      },
      transcribeVoiceNote: async (messageId: string, chatJid: string) => {
        return api<{ transcript: string }>(
          '/api/ai/transcribe',
          { method: 'POST', body: JSON.stringify({ messageId, chatJid }) },
          45000
        );
      },
      getLockStatus: async () => {
        return api<{ enabled: boolean }>('/api/lock/status');
      },
      setLockPin: async (pin: string, currentPin?: string) => {
        return api<{ ok: boolean; enabled: boolean }>('/api/lock/set', {
          method: 'POST',
          body: JSON.stringify({ pin, currentPin }),
        });
      },
      verifyLockPin: async (pin: string) => {
        return api<{ ok: boolean }>('/api/lock/verify', {
          method: 'POST',
          body: JSON.stringify({ pin }),
        });
      },
      disableLockPin: async (currentPin: string) => {
        return api<{ ok: boolean; enabled: boolean }>('/api/lock/disable', {
          method: 'POST',
          body: JSON.stringify({ currentPin }),
        });
      },
    }),
    [showToast, handleEvent]
  );

  return {
    hydrated,
    wsConnected,
    connection,
    chats,
    chatsMap,
    contacts,
    messagesByChat,
    presence,
    statuses,
    calls,
    blockedJids,
    pinnedMessages,
    scheduledMessages,
    reminders,
    chatLabels,
    chatLabelAssignments,
    incomingBanner,
    dismissBanner,
    unreadTotal,
    toast,
    showToast,
    actions,
  };
}
