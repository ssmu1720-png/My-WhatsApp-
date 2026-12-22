import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CallLogItem,
  ChatMessage,
  ChatSummary,
  ConnectionSnapshot,
  ContactRecord,
  GroupDetails,
  InitialAppPayload,
  MeProfile,
  PresenceInfo,
  PrivacySettings,
  SearchMessageHit,
  ServerEvent,
  StatusItem,
} from '../../shared/types.ts';

async function api<T>(path: string, options?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...options,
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

function playIncomingChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.23);
  } catch {
    // ignore autoplay restriction
  }
}

export function useWhatsApp(soundEnabled: boolean, activeChatJid: string | null) {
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
  const [toast, setToast] = useState<{ text: string; tone: 'ok' | 'error' } | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const retryRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const activeChatJidRef = useRef(activeChatJid);
  const hydratedRef = useRef(false);
  const lastSyncRef = useRef<number>(Date.now());

  soundEnabledRef.current = soundEnabled;
  activeChatJidRef.current = activeChatJid;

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
    setContacts(payload.contacts || {});
    setMessagesByChat(payload.messagesByChat || {});
    setPresence(payload.presence || {});
    setStatuses(payload.statuses || []);
    setCalls(payload.calls || []);
    setBlockedJids(payload.blockedJids || []);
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
            const next = { ...prev };
            for (const ch of event.payload) {
              next[ch.jid] = { ...next[ch.jid], ...ch };
            }
            return next;
          });
          break;
        case 'chats:update':
          setChatsMap((prev) => {
            const next = { ...prev };
            for (const u of event.payload) {
              const base = next[u.jid];
              if (base) {
                next[u.jid] = { ...base, ...u };
              } else {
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
            const isActiveVisible =
              activeChatJidRef.current === chatJid && document.visibilityState === 'visible';
            if (!isActiveVisible) {
              if (soundEnabledRef.current) playIncomingChime();
              if (
                typeof Notification !== 'undefined' &&
                Notification.permission === 'granted' &&
                document.visibilityState !== 'visible'
              ) {
                const nm = newestIncoming as ChatMessage;
                try {
                  new Notification(nm.senderName || 'New WhatsApp message', {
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
            const next = { ...prev };
            for (const updated of event.payload) {
              const list = next[updated.chatJid];
              if (!list) continue;
              const idx = list.findIndex((m) => m.id === updated.id);
              if (idx >= 0) {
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
          setPresence((prev) => ({ ...prev, [event.payload.jid]: event.payload.info }));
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
          if (Array.isArray(delta.statuses)) {
            setStatuses(delta.statuses);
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
    unreadTotal,
    toast,
    showToast,
    actions,
  };
}
