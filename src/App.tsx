import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Lock, MessageSquare, MessageSquarePlus, Users, X } from 'lucide-react';
import type { ChatMessage, StatusItem } from '../shared/types.ts';
import { useWhatsApp } from './hooks/useWhatsApp.ts';
import { clearDraft, loadDrafts, saveDraft, type DraftMap } from './lib/drafts.ts';
import {
  applyAppearanceVars,
  loadAppearance,
  saveAppearance,
  type AppAppearance,
} from './lib/theme.ts';
import { isSafeUrl, resolveContactName } from './lib/format.ts';
import { Avatar } from './components/Avatar.tsx';
import { AppLockScreen, PinSetupModal } from './components/AppLockModal.tsx';
import {
  LabelsModal,
  RemindersModal,
  ScheduleMessageModal,
  SummaryModal,
} from './components/ExtraModals.tsx';
import { LoginScreen } from './components/LoginScreen.tsx';
import { NavRail, type NavTab } from './components/NavRail.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import { ContactsPanel } from './components/ContactsPanel.tsx';
import {
  BroadcastModal,
  loadQuickReplies,
  QuickRepliesModal,
  saveQuickReplies,
  type QuickReplyItem,
} from './components/FeatureModals.tsx';
import { ChatPane, type StickerItem } from './components/ChatPane.tsx';
import { InfoDrawer } from './components/InfoDrawer.tsx';
import {
  BlockedContactsModal,
  ContactPickerModal,
  CreatePollModal,
  ForwardModal,
  JoinGroupModal,
  LocationModal,
  MediaLightbox,
  MessageInfoModal,
  NewChatModal,
  NewGroupModal,
  PrivacyModal,
  ProfileModal,
  StarredMessagesModal,
  WallpaperModal,
} from './components/Modals.tsx';
import {
  PostStatusModal,
  StatusViewer,
  type StatusCreatorTab,
} from './components/StatusViews.tsx';
import { CallPanel, IncomingCallBanner } from './components/CallPanel.tsx';

function makeCallRoomId(): string {
  return `call_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function readInitialCallParam(): string | null {
  try {
    const raw = new URLSearchParams(window.location.search).get('call') ?? '';
    const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
    return cleaned || null;
  } catch {
    return null;
  }
}

export default function App() {
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return window.localStorage.getItem('chatdesk_theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [appearance, setAppearance] = useState<AppAppearance>(() => {
    const initial = loadAppearance();
    return initial;
  });
  const [soundEnabled, setSoundEnabled] = useState(() => {
    try {
      return window.localStorage.getItem('chatdesk_sound') !== 'off';
    } catch {
      return true;
    }
  });

  const [activeTab, setActiveTab] = useState<NavTab>('chats');
  const [activeChatJid, setActiveChatJid] = useState<string | null>(null);
  const [unreadDividerByChat, setUnreadDividerByChat] = useState<Record<string, number>>({});
  const [focusMessageId, setFocusMessageId] = useState<string | null>(null);
  const [infoOpen, setInfoOpen] = useState(false);
  const [showLinkingOverride, setShowLinkingOverride] = useState(false);
  const [allowCachedView, setAllowCachedView] = useState(false);

  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [joinGroupOpen, setJoinGroupOpen] = useState(false);
  const [starredOpen, setStarredOpen] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [blockedOpen, setBlockedOpen] = useState(false);
  const [pollModalOpen, setPollModalOpen] = useState(false);
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [contactModalOpen, setContactModalOpen] = useState(false);
  const [forwardMsgIds, setForwardMsgIds] = useState<string[] | null>(null);
  const [infoMsg, setInfoMsg] = useState<ChatMessage | null>(null);
  const [postStatusTab, setPostStatusTab] = useState<StatusCreatorTab | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [wallpaperModalOpen, setWallpaperModalOpen] = useState(false);
  const [broadcastOpen, setBroadcastOpen] = useState(false);
  const [quickRepliesOpen, setQuickRepliesOpen] = useState(false);
  const [quickReplies, setQuickReplies] = useState<QuickReplyItem[]>(() => loadQuickReplies());
  const [activeCall, setActiveCall] = useState<{
    roomId: string;
    jid?: string;
    name: string;
    avatarUrl?: string;
    isVideo: boolean;
    isGuest?: boolean;
  } | null>(() => {
    const room = readInitialCallParam();
    return room
      ? {
          roomId: room,
          name: 'WhatsApp Call Link',
          isVideo: true,
          isGuest: true,
        }
      : null;
  });
  const [dismissedCallIds, setDismissedCallIds] = useState<Set<string>>(() => new Set());
  const [viewingAuthorJid, setViewingAuthorJid] = useState<string | null>(null);
  const [lightboxMsg, setLightboxMsg] = useState<ChatMessage | null>(null);
  const [drafts, setDrafts] = useState<DraftMap>(() => loadDrafts());
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleInitialText, setScheduleInitialText] = useState('');
  const [remindersOpen, setRemindersOpen] = useState(false);
  const [labelsOpen, setLabelsOpen] = useState(false);
  const [pinSetupOpen, setPinSetupOpen] = useState(false);
  const [appLockEnabled, setAppLockEnabled] = useState(false);
  const [appLocked, setAppLocked] = useState(false);
  const [lockedChatsUnlocked, setLockedChatsUnlocked] = useState(false);
  const [pinPrompt, setPinPrompt] = useState<
    null | { kind: 'lockedFilter' } | { kind: 'openChat'; jid: string; msgId?: string }
  >(null);
  const pinResolveRef = useRef<((ok: boolean) => void) | null>(null);
  const [summaryState, setSummaryState] = useState<{
    open: boolean;
    loading: boolean;
    error: string | null;
    data: { summary: string; keyPoints: string[]; actionItems: string[] } | null;
  }>({ open: false, loading: false, error: null, data: null });

  const soundPrefs = useMemo(
    () => ({
      messageTone: appearance.messageTone,
      groupTone: appearance.groupTone,
      volume: appearance.soundVolume,
      sendSound: appearance.sendSound,
      inAppBanners: appearance.inAppBanners,
    }),
    [
      appearance.messageTone,
      appearance.groupTone,
      appearance.soundVolume,
      appearance.sendSound,
      appearance.inAppBanners,
    ]
  );

  const {
    hydrated,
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
  } = useWhatsApp(soundEnabled, activeChatJid, appearance.desktopNotifications, soundPrefs);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      window.localStorage.setItem('chatdesk_theme', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    applyAppearanceVars(appearance);
  }, [appearance]);

  const updateAppearance = (patch: Partial<AppAppearance>) => {
    setAppearance((prev) => {
      const next: AppAppearance = { ...prev, ...patch };
      saveAppearance(next);
      return next;
    });
  };

  useEffect(() => {
    try {
      window.localStorage.setItem('chatdesk_sound', soundEnabled ? 'on' : 'off');
    } catch {
      // ignore
    }
  }, [soundEnabled]);

  useEffect(() => {
    if (connection.status === 'open') {
      setShowLinkingOverride(false);
      setAllowCachedView(false);
    }
  }, [connection.status]);

  // Fetch app lock status once hydrated
  useEffect(() => {
    if (!hydrated) return;
    let active = true;
    void actions
      .getLockStatus()
      .then((res) => {
        if (!active) return;
        setAppLockEnabled(res.enabled);
        if (res.enabled) setAppLocked(true);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [hydrated, actions]);

  // Idle auto-lock timer
  useEffect(() => {
    if (!appLockEnabled || appLocked || !appearance.autoLockMinutes) return;
    const ms = appearance.autoLockMinutes * 60 * 1000;
    let timer = window.setTimeout(() => {
      setAppLocked(true);
      setLockedChatsUnlocked(false);
    }, ms);
    const reset = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setAppLocked(true);
        setLockedChatsUnlocked(false);
      }, ms);
    };
    const events = ['mousemove', 'keydown', 'click', 'touchstart'] as const;
    events.forEach((ev) => window.addEventListener(ev, reset, { passive: true }));
    return () => {
      window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, reset));
    };
  }, [appLockEnabled, appLocked, appearance.autoLockMinutes]);

  // Keep presence subscriptions fresh for recent 1-on-1 chats so online badges stay live
  useEffect(() => {
    if (connection.status !== 'open' || chats.length === 0) return;
    const directJids = chats
      .filter((c) => !c.isGroup && !c.isNewsletter && !c.isBroadcast)
      .slice(0, 20)
      .map((c) => c.jid);
    if (directJids.length === 0) return;
    void actions.subscribePresenceBatch(directJids);
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void actions.subscribePresenceBatch(directJids);
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [connection.status, chats.length, actions]);

  // Always prioritize saved phone-book contact names live across chats, statuses, and calls
  const displayChats = useMemo(
    () =>
      chats.map((c) =>
        c.isGroup || c.isNewsletter
          ? c
          : { ...c, name: resolveContactName(c.jid, contacts, c.name) }
      ),
    [chats, contacts]
  );

  const displayChatsMap = useMemo(() => {
    const map: typeof chatsMap = {};
    for (const c of displayChats) map[c.jid] = c;
    return map;
  }, [displayChats]);

  const displayStatuses = useMemo(
    () =>
      statuses.map((s) =>
        s.fromMe
          ? s
          : { ...s, authorName: resolveContactName(s.authorJid, contacts, s.authorName) }
      ),
    [statuses, contacts]
  );

  const displayCalls = useMemo(
    () =>
      calls.map((c) => ({
        ...c,
        callerName: resolveContactName(c.chatJid, contacts, c.callerName),
      })),
    [calls, contacts]
  );

  const activeChat = activeChatJid ? displayChatsMap[activeChatJid] ?? chatsMap[activeChatJid] ?? null : null;
  const activeMessages = activeChatJid ? messagesByChat[activeChatJid] ?? [] : [];
  const contactsList = useMemo(() => Object.values(contacts), [contacts]);
  const unviewedStatuses = useMemo(
    () => displayStatuses.filter((s) => !s.fromMe && !s.viewed).length,
    [displayStatuses]
  );

  // Cap sticker scan to the 60 most recent chats to prevent main-thread lag
  const recentStickers = useMemo<StickerItem[]>(() => {
    const seen = new Set<string>();
    const list: StickerItem[] = [];
    const scannedJids = chats.slice(0, 60).map((c) => c.jid);
    for (const jid of scannedJids) {
      const msgs = messagesByChat[jid];
      if (!msgs) continue;
      for (let i = msgs.length - 1; i >= 0; i--) {
        const m = msgs[i];
        if (m.kind !== 'sticker') continue;
        const url =
          m.media?.url && isSafeUrl(m.media.url)
            ? m.media.url
            : m.media?.hasDownloadable
              ? `/api/media/${encodeURIComponent(m.id)}`
              : null;
        if (!url || seen.has(url)) continue;
        const thumbUrl =
          m.media?.thumbUrl && isSafeUrl(m.media.thumbUrl) ? m.media.thumbUrl : undefined;
        seen.add(url);
        list.push({ id: m.id, url, thumbUrl });
        if (list.length >= 24) return list;
      }
    }
    return list;
  }, [chats, messagesByChat]);

  const openChatImmediate = useCallback(
    (jid: string, targetMsgId?: string) => {
      const existingUnread = chatsMap[jid]?.unreadCount ?? 0;
      setUnreadDividerByChat((prev) => ({
        ...prev,
        [jid]: existingUnread > 0 ? existingUnread : 0,
      }));
      setActiveChatJid(jid);
      setFocusMessageId(targetMsgId ?? null);
      setInfoOpen(false);
      void actions.loadChatMessages(jid).catch(() => {});
      void actions.markRead(jid).catch(() => {});
    },
    [chatsMap, actions]
  );

  const handleSelectChat = (jid: string, targetMsgId?: string) => {
    if (appLockEnabled && !lockedChatsUnlocked && appearance.lockedChatJids.includes(jid)) {
      setPinPrompt({ kind: 'openChat', jid, msgId: targetMsgId });
      return;
    }
    openChatImmediate(jid, targetMsgId);
  };

  const draftTimerRef = useRef<number | null>(null);
  const handleDraftChange = useCallback((chatJid: string, text: string) => {
    if (draftTimerRef.current) {
      window.clearTimeout(draftTimerRef.current);
      draftTimerRef.current = null;
    }
    if (!text.trim()) {
      setDrafts(() => clearDraft(chatJid));
      return;
    }
    draftTimerRef.current = window.setTimeout(() => {
      draftTimerRef.current = null;
      setDrafts(() => saveDraft(chatJid, text));
    }, 350);
  }, []);

  useEffect(() => {
    return () => {
      if (draftTimerRef.current) window.clearTimeout(draftTimerRef.current);
    };
  }, []);

  const handleUnlockLockedFilter = useCallback(() => {
    if (!appLockEnabled || lockedChatsUnlocked) return Promise.resolve(true);
    return new Promise<boolean>((resolve) => {
      pinResolveRef.current = resolve;
      setPinPrompt({ kind: 'lockedFilter' });
    });
  }, [appLockEnabled, lockedChatsUnlocked]);

  const handleToggleLockChat = useCallback(
    (jid: string) => {
      if (!appLockEnabled) {
        setPinSetupOpen(true);
        showToast('Set an App Lock PIN first to lock chats.');
        return;
      }
      const isLocked = appearance.lockedChatJids.includes(jid);
      const next = isLocked
        ? appearance.lockedChatJids.filter((x) => x !== jid)
        : [...appearance.lockedChatJids, jid];
      updateAppearance({ lockedChatJids: next });
      showToast(isLocked ? 'Chat unlocked.' : 'Chat moved to Locked Chats.');
      if (!isLocked && activeChatJid === jid) {
        setActiveChatJid(null);
        setInfoOpen(false);
      }
    },
    [appLockEnabled, appearance.lockedChatJids, activeChatJid, showToast]
  );

  const handleOpenSummary = useCallback(async () => {
    if (!activeChatJid) return;
    setSummaryState({ open: true, loading: true, error: null, data: null });
    try {
      const data = await actions.summarizeChat(activeChatJid);
      setSummaryState({ open: true, loading: false, error: null, data });
    } catch (err) {
      setSummaryState({
        open: true,
        loading: false,
        error: err instanceof Error ? err.message : 'Could not summarize chat.',
        data: null,
      });
    }
  }, [activeChatJid, actions]);

  const handleGetSmartReplies = useCallback(
    async (chatJid: string) => {
      const res = await actions.getSmartReplies(chatJid);
      return res.replies;
    },
    [actions]
  );

  const handleTranslateMessage = useCallback(
    async (text: string, lang: string) => {
      const res = await actions.translateMessage(text, lang);
      return res.translated;
    },
    [actions]
  );

  const handleTranscribeVoiceNote = useCallback(
    async (msgId: string, chatJid: string) => {
      const res = await actions.transcribeVoiceNote(msgId, chatJid);
      return res.transcript;
    },
    [actions]
  );

  // Grouped status authors for story viewer navigation
  const statusAuthorGroups = useMemo(() => {
    const map = new Map<string, StatusItem[]>();
    for (const s of displayStatuses) {
      const key = s.fromMe ? '__me__' : s.authorJid;
      const list = map.get(key) ?? [];
      list.push(s);
      map.set(key, list);
    }
    return Array.from(map.entries())
      .map(([key, items]) => ({
        key,
        items: [...items].sort((a, b) => a.timestamp - b.timestamp),
        hasUnviewed: items.some((x) => !x.fromMe && !x.viewed),
        latestTs: Math.max(...items.map((x) => x.timestamp)),
      }))
      .sort((a, b) => {
        if (a.key === '__me__') return -1;
        if (b.key === '__me__') return 1;
        if (a.hasUnviewed !== b.hasUnviewed) return a.hasUnviewed ? -1 : 1;
        return b.latestTs - a.latestTs;
      });
  }, [displayStatuses]);

  const activeAuthorIndex = useMemo(
    () => (viewingAuthorJid ? statusAuthorGroups.findIndex((g) => g.key === viewingAuthorJid) : -1),
    [viewingAuthorJid, statusAuthorGroups]
  );
  const activeAuthorGroup = activeAuthorIndex >= 0 ? statusAuthorGroups[activeAuthorIndex] : null;

  const incomingCallOffer = useMemo(() => {
    const now = Date.now();
    return (
      displayCalls.find(
        (c) =>
          !c.fromMe &&
          c.status === 'offer' &&
          now - c.timestamp < 90_000 &&
          !dismissedCallIds.has(c.id)
      ) ?? null
    );
  }, [displayCalls, dismissedCallIds]);

  const closeActiveCall = () => {
    setActiveCall(null);
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('call')) {
        url.searchParams.delete('call');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // ignore
    }
  };

  // Allow direct guest callers opening ?call=ROOM_ID to join immediately without WhatsApp QR login
  if (activeCall?.isGuest && (!hydrated || connection.status !== 'open')) {
    return (
      <CallPanel
        roomId={activeCall.roomId}
        targetName={activeCall.name}
        initialVideo={activeCall.isVideo}
        displayName={connection.me?.name || 'Guest'}
        isGuest
        onClose={closeActiveCall}
      />
    );
  }

  if (!hydrated) {
    return (
      <div className="flex h-dvh w-screen flex-col items-center justify-center bg-[#f0f2f5] dark:bg-[#0b141a] text-[#54656f] dark:text-[#8696a0]">
        <Loader2 size={28} className="animate-spin text-[#008069] dark:text-[#00a884]" />
        <p className="mt-3 text-sm font-medium">Loading ChatDesk…</p>
      </div>
    );
  }

  const shouldShowLogin =
    showLinkingOverride || (connection.status !== 'open' && !allowCachedView);

  if (shouldShowLogin) {
    return (
      <>
        <LoginScreen
          connection={connection}
          darkMode={darkMode}
          onToggleTheme={() => setDarkMode((d) => !d)}
          onConnect={actions.connect}
          onRequestPairingCode={actions.requestPairingCode}
          onReset={actions.resetSession}
          cachedChatsCount={chats.length}
          onViewCached={
            chats.length > 0
              ? () => {
                  setAllowCachedView(true);
                  setShowLinkingOverride(false);
                }
              : undefined
          }
        />
        {toast && (
          <div
            className={`fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2.5 text-xs font-medium text-white shadow-lg ${
              toast.tone === 'error' ? 'bg-red-600' : 'bg-[#111b21] dark:bg-[#233138]'
            }`}
          >
            {toast.text}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex h-dvh w-screen overflow-hidden bg-[#f0f2f5] dark:bg-[#0b141a] text-[#111b21] dark:text-[#e9edef]">
      <NavRail
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        unreadTotal={unreadTotal}
        unviewedStatuses={unviewedStatuses}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        me={connection.me}
        onOpenProfile={() => setProfileOpen(true)}
        hideMobileBar={Boolean(activeChat)}
      />

      <div
        className={`h-full min-h-0 shrink-0 w-full md:w-[360px] lg:w-[400px] ${
          activeChat ? 'hidden md:block' : 'block'
        }`}
      >
        {activeTab === 'contacts' ? (
          <ContactsPanel
            contacts={contactsList}
            onSelectChat={(jid) => handleSelectChat(jid)}
            onStartCall={(jid, name, isVideo) =>
              setActiveCall({
                roomId: makeCallRoomId(),
                jid,
                name,
                avatarUrl: displayChatsMap[jid]?.avatarUrl,
                isVideo,
              })
            }
            onRenameContact={async (jid, name) => {
              await actions.renameContact(jid, name);
            }}
            onSyncNames={async () => {
              await actions.syncSavedNames();
            }}
            onOpenNewChat={() => setNewChatOpen(true)}
          />
        ) : (
          <Sidebar
            activeTab={activeTab}
            chats={displayChats}
            presence={presence}
            statuses={displayStatuses}
            calls={displayCalls}
            blockedCount={blockedJids.length}
            connection={connection}
            activeChatJid={activeChatJid}
            darkMode={darkMode}
            appearance={appearance}
            soundEnabled={soundEnabled}
            onToggleTheme={() => setDarkMode((d) => !d)}
            onUpdateAppearance={updateAppearance}
            onOpenWallpaperPicker={() => setWallpaperModalOpen(true)}
            onToggleSound={() => setSoundEnabled((s) => !s)}
            onSelectChat={handleSelectChat}
            onSearchMessages={actions.searchMessages}
            onUpdateChat={actions.updateChat}
            onMarkUnread={actions.markUnread}
            onMarkRead={actions.markRead}
            onDeleteChat={async (jid) => {
              await actions.deleteChat(jid);
              if (activeChatJid === jid) setActiveChatJid(null);
            }}
            onOpenNewChat={() => setNewChatOpen(true)}
            onOpenNewGroup={() => setNewGroupOpen(true)}
            onOpenJoinGroup={() => setJoinGroupOpen(true)}
            onOpenStarred={() => setStarredOpen(true)}
            onOpenPrivacy={() => setPrivacyOpen(true)}
            onOpenBlocked={() => setBlockedOpen(true)}
            onOpenPostStatus={(tab) => setPostStatusTab(tab ?? 'media')}
            onViewStatus={(st) => {
              setViewingAuthorJid(st.fromMe ? '__me__' : st.authorJid);
            }}
            onOpenProfile={() => setProfileOpen(true)}
            onOpenLinking={() => setShowLinkingOverride(true)}
            onLogout={async () => {
              await actions.logout();
              setActiveChatJid(null);
              setAllowCachedView(false);
            }}
            onRejectCall={actions.rejectCall}
            onStartCall={(jid, name, isVideo) =>
              setActiveCall({
                roomId: makeCallRoomId(),
                jid,
                name,
                avatarUrl: displayChatsMap[jid]?.avatarUrl,
                isVideo,
              })
            }
            onCreateCallLink={() =>
              setActiveCall({
                roomId: makeCallRoomId(),
                name: 'WhatsApp Call Link',
                isVideo: true,
              })
            }
            onOpenBroadcast={() => setBroadcastOpen(true)}
            onOpenQuickReplies={() => setQuickRepliesOpen(true)}
            onSyncSavedNames={async () => {
              await actions.syncSavedNames();
            }}
            drafts={drafts}
            labels={chatLabels}
            labelAssignments={chatLabelAssignments}
            lockedChatJids={appearance.lockedChatJids}
            appLockEnabled={appLockEnabled}
            scheduledCount={scheduledMessages.filter((s) => s.status === 'pending').length}
            reminderCount={reminders.filter((r) => !r.done).length}
            onOpenLabels={() => setLabelsOpen(true)}
            onOpenAppLock={() => setPinSetupOpen(true)}
            onLockNow={() => {
              setAppLocked(true);
              setLockedChatsUnlocked(false);
            }}
            onOpenScheduled={() => {
              setScheduleInitialText('');
              setScheduleOpen(true);
            }}
            onOpenReminders={() => setRemindersOpen(true)}
            onUnlockLockedFilter={handleUnlockLockedFilter}
          />
        )}
      </div>

      <main
        className={`relative h-full min-h-0 min-w-0 flex-1 ${
          activeChat ? 'flex' : 'hidden md:flex'
        }`}
      >
        {activeChat ? (
          <>
            <div className="h-full min-h-0 min-w-0 flex-1">
              <ChatPane
                chat={activeChat}
                messages={activeMessages}
                presence={presence[activeChat.jid]}
                contacts={contacts}
                quickReplies={quickReplies}
                onOpenQuickReplies={() => setQuickRepliesOpen(true)}
                meJid={connection.me?.jid || 'me'}
                appearance={appearance}
                recentStickers={recentStickers}
                initialUnreadCount={unreadDividerByChat[activeChat.jid] ?? 0}
                focusMessageId={focusMessageId}
                onClearFocusMessage={() => setFocusMessageId(null)}
                onBackMobile={() => setActiveChatJid(null)}
                onOpenInfo={() => setInfoOpen((o) => !o)}
                onStartCall={(isVideo) =>
                  setActiveCall({
                    roomId: makeCallRoomId(),
                    jid: activeChat.jid,
                    name: activeChat.name,
                    avatarUrl: activeChat.avatarUrl,
                    isVideo,
                  })
                }
                onOpenWallpaperPicker={() => setWallpaperModalOpen(true)}
                onOpenPollModal={() => setPollModalOpen(true)}
                onOpenLocationModal={() => setLocationModalOpen(true)}
                onOpenContactModal={() => setContactModalOpen(true)}
                onOpenForwardModal={(ids) => setForwardMsgIds(ids)}
                onOpenMessageInfo={(m) => setInfoMsg(m)}
                onOpenMedia={(msg) => setLightboxMsg(msg)}
                onLoadOlderMessages={async () => {
                  await actions.fetchMoreHistory(activeChat.jid, 40);
                }}
                onClearChat={() => actions.clearChat(activeChat.jid)}
                onSendMessage={actions.sendMessage}
                onEditMessage={actions.editMessage}
                onDeleteMessage={actions.deleteMessage}
                onReactMessage={actions.reactMessage}
                onStarMessage={actions.toggleStar}
                onVotePoll={actions.votePoll}
                onSendPresence={actions.sendPresence}
                onError={(msg) => showToast(msg, 'error')}
                pinnedEntries={pinnedMessages[activeChat.jid] ?? []}
                onPinMessage={async (msgId, unpin) => {
                  await actions.pinMessage(activeChat.jid, msgId, unpin);
                }}
                onRemindMessage={(msg) => {
                  void actions.addReminder(
                    activeChat.jid,
                    msg.id,
                    msg.text || `[${msg.kind}]`,
                    Date.now() + 60 * 60 * 1000
                  );
                }}
                onOpenSchedule={(draftText) => {
                  setScheduleInitialText(draftText);
                  setScheduleOpen(true);
                }}
                onSummarizeChat={() => void handleOpenSummary()}
                onGetSmartReplies={handleGetSmartReplies}
                onFetchLinkPreview={actions.fetchLinkPreview}
                onTranslateMessage={handleTranslateMessage}
                onTranscribeVoiceNote={handleTranscribeVoiceNote}
                draftText={drafts[activeChat.jid] ?? ''}
                onDraftChange={handleDraftChange}
              />
            </div>

            {infoOpen && (
              <div className="absolute inset-0 z-30 sm:relative sm:inset-auto sm:z-auto h-full">
                <InfoDrawer
                  chat={activeChat}
                  messages={activeMessages}
                  contacts={contactsList}
                  presence={presence[activeChat.jid]}
                  onClose={() => setInfoOpen(false)}
                  onFetchGroupDetails={actions.getGroupDetails}
                  onUpdateGroupSubject={actions.updateGroupSubject}
                  onUpdateGroupDescription={actions.updateGroupDescription}
                  onUpdateGroupParticipants={actions.updateGroupParticipants}
                  onUpdateGroupSetting={actions.updateGroupSetting}
                  onGetGroupInvite={actions.getGroupInviteLink}
                  onRevokeGroupInvite={actions.revokeGroupInviteLink}
                  onLeaveGroup={async (jid) => {
                    await actions.leaveGroup(jid);
                    setActiveChatJid(null);
                    setInfoOpen(false);
                  }}
                  onSetDisappearing={(seconds) => actions.setDisappearing(activeChat.jid, seconds)}
                  onBlockContact={(block) => actions.blockContact(activeChat.jid, block)}
                  onUpdateChat={(patch) => actions.updateChat(activeChat.jid, patch)}
                  onClearChat={() => actions.clearChat(activeChat.jid)}
                  onDeleteChat={async () => {
                    await actions.deleteChat(activeChat.jid);
                    setActiveChatJid(null);
                    setInfoOpen(false);
                  }}
                  onRenameContact={async (jid, name) => {
                    await actions.renameContact(jid, name);
                  }}
                  onOpenMedia={(msg) => setLightboxMsg(msg)}
                  chatLabels={chatLabels}
                  assignedLabelIds={chatLabelAssignments[activeChat.jid] ?? []}
                  onSetChatLabels={async (labelIds) => {
                    await actions.setChatLabels(activeChat.jid, labelIds);
                  }}
                  isChatLocked={appearance.lockedChatJids.includes(activeChat.jid)}
                  onToggleLockChat={() => handleToggleLockChat(activeChat.jid)}
                />
              </div>
            )}
          </>
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center border-l border-[#e9edef] dark:border-[#1f2a30] bg-[#f0f2f5] dark:bg-[#0e151a] px-8 text-center">
            <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--wa-soft-bg-light)] dark:bg-[var(--wa-soft-bg-dark)] text-[var(--wa-accent)]">
              <MessageSquare size={32} strokeWidth={1.7} />
            </div>
            <h2 className="font-luxury mt-6 text-3xl font-semibold tracking-tight text-[#111b21] dark:text-white [text-wrap:balance]">
              {connection.me?.name ? `Welcome back, ${connection.me.name}` : 'ChatDesk for Web'}
            </h2>
            <p className="mt-2.5 max-w-md text-sm leading-relaxed text-[#54656f] dark:text-[#8696a0]">
              Send and receive real WhatsApp messages, stickers, media, voice notes, locations, contacts, polls, and groups directly from this browser window.
            </p>

            <div className="mt-7 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => setNewChatOpen(true)}
                className="inline-flex items-center gap-2 rounded-full bg-[var(--wa-accent)] hover:bg-[var(--wa-accent-hover)] px-5 py-2.5 text-sm font-semibold text-white transition-colors"
              >
                <MessageSquarePlus size={16} />
                <span>New chat</span>
              </button>
              <button
                type="button"
                onClick={() => setNewGroupOpen(true)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#202c33] px-4 py-2 text-sm font-medium text-[#111b21] dark:text-[#e9edef] hover:bg-[#f5f6f6] dark:hover:bg-[#2a3942] transition-colors"
              >
                <Users size={16} />
                <span>New group</span>
              </button>
            </div>

            <div className="mt-10 flex items-center gap-1.5 text-xs text-[#667781] dark:text-[#8696a0]">
              <Lock size={12} />
              <span>Your personal messages are end-to-end encrypted</span>
            </div>
          </div>
        )}
      </main>

      {/* Modals */}
      {newChatOpen && (
        <NewChatModal
          contacts={contactsList}
          onClose={() => setNewChatOpen(false)}
          onStartByPhone={actions.checkNumberAndStartChat}
          onSelectJid={(jid) => handleSelectChat(jid)}
        />
      )}

      {newGroupOpen && (
        <NewGroupModal
          contacts={contactsList}
          onClose={() => setNewGroupOpen(false)}
          onCreate={async (subject, participants) => {
            const g = await actions.createGroup(subject, participants);
            handleSelectChat(g.jid);
          }}
        />
      )}

      {joinGroupOpen && (
        <JoinGroupModal
          onClose={() => setJoinGroupOpen(false)}
          onJoin={async (invite) => {
            const g = await actions.joinGroupByInvite(invite);
            handleSelectChat(g.jid);
          }}
        />
      )}

      {starredOpen && (
        <StarredMessagesModal
          onClose={() => setStarredOpen(false)}
          onLoad={actions.getStarredMessages}
          onJump={(jid, msgId) => handleSelectChat(jid, msgId)}
        />
      )}

      {privacyOpen && (
        <PrivacyModal
          onClose={() => setPrivacyOpen(false)}
          onLoad={actions.getPrivacySettings}
          onUpdate={actions.updatePrivacySetting}
        />
      )}

      {blockedOpen && (
        <BlockedContactsModal
          blockedJids={blockedJids}
          contacts={contacts}
          onClose={() => setBlockedOpen(false)}
          onUnblock={(jid) => actions.blockContact(jid, false)}
        />
      )}

      {forwardMsgIds && activeChat && (
        <ForwardModal
          chats={displayChats}
          count={forwardMsgIds.length}
          onClose={() => setForwardMsgIds(null)}
          onConfirm={async (targets) => {
            await actions.forwardMessages(activeChat.jid, forwardMsgIds, targets);
          }}
        />
      )}

      {broadcastOpen && (
        <BroadcastModal
          chats={displayChats}
          onClose={() => setBroadcastOpen(false)}
          onSend={async (targets, text) => {
            await actions.broadcastMessage(targets, text);
          }}
        />
      )}

      {quickRepliesOpen && (
        <QuickRepliesModal
          replies={quickReplies}
          onChange={(next) => {
            setQuickReplies(next);
            saveQuickReplies(next);
          }}
          onClose={() => setQuickRepliesOpen(false)}
        />
      )}

      {infoMsg && <MessageInfoModal message={infoMsg} onClose={() => setInfoMsg(null)} />}

      {pollModalOpen && activeChat && (
        <CreatePollModal
          onClose={() => setPollModalOpen(false)}
          onSubmit={async (question, options, allowMultiple) => {
            await actions.sendMessage({
              chatJid: activeChat.jid,
              kind: 'poll',
              pollName: question,
              pollOptions: options,
              selectableCount: allowMultiple ? options.length : 1,
            });
          }}
        />
      )}

      {locationModalOpen && activeChat && (
        <LocationModal
          onClose={() => setLocationModalOpen(false)}
          onSubmit={async (lat, lng, name) => {
            await actions.sendMessage({
              chatJid: activeChat.jid,
              kind: 'location',
              latitude: lat,
              longitude: lng,
              locationName: name,
            });
          }}
        />
      )}

      {contactModalOpen && activeChat && (
        <ContactPickerModal
          contacts={contactsList}
          onClose={() => setContactModalOpen(false)}
          onSubmit={async (name, phone) => {
            await actions.sendMessage({
              chatJid: activeChat.jid,
              kind: 'contact',
              contactName: name,
              contactPhone: phone,
            });
          }}
        />
      )}

      {postStatusTab && (
        <PostStatusModal
          initialTab={postStatusTab}
          onClose={() => setPostStatusTab(null)}
          onSubmit={async (payload) => {
            await actions.postStatus(payload);
          }}
        />
      )}

      {profileOpen && (
        <ProfileModal
          me={connection.me}
          onClose={() => setProfileOpen(false)}
          onSave={actions.updateProfile}
          onUploadPhoto={actions.updateProfilePhoto}
          onRemovePhoto={actions.removeProfilePhoto}
        />
      )}

      {activeAuthorGroup && (
        <StatusViewer
          items={activeAuthorGroup.items}
          initialIndex={Math.max(
            0,
            activeAuthorGroup.items.findIndex((s) => !s.fromMe && !s.viewed)
          )}
          onClose={() => setViewingAuthorJid(null)}
          onViewed={(id) => {
            void actions.markStatusViewed(id).catch(() => {});
          }}
          onReact={async (id, emoji) => {
            await actions.reactToStatus(id, emoji);
          }}
          onReply={async (id, text) => {
            await actions.replyToStatus(id, text);
          }}
          onDelete={async (id) => {
            await actions.deleteStatus(id);
          }}
          onAddStatus={(tab) => setPostStatusTab(tab ?? 'media')}
          onNextAuthor={
            activeAuthorIndex + 1 < statusAuthorGroups.length
              ? () => setViewingAuthorJid(statusAuthorGroups[activeAuthorIndex + 1].key)
              : undefined
          }
          onPrevAuthor={
            activeAuthorIndex > 0
              ? () => setViewingAuthorJid(statusAuthorGroups[activeAuthorIndex - 1].key)
              : undefined
          }
        />
      )}

      {lightboxMsg && (
        <MediaLightbox
          message={lightboxMsg}
          mediaList={activeMessages.filter(
            (m) => m.kind === 'image' || m.kind === 'video' || m.kind === 'sticker'
          )}
          onSelectMessage={(m) => setLightboxMsg(m)}
          onClose={() => setLightboxMsg(null)}
          onForward={(msg) => setForwardMsgIds([msg.id])}
        />
      )}

      {wallpaperModalOpen && (
        <WallpaperModal
          appearance={appearance}
          onClose={() => setWallpaperModalOpen(false)}
          onChange={updateAppearance}
        />
      )}

      {activeCall && (
        <CallPanel
          roomId={activeCall.roomId}
          targetJid={activeCall.jid}
          targetName={activeCall.name}
          targetAvatar={activeCall.avatarUrl}
          initialVideo={activeCall.isVideo}
          displayName={connection.me?.name || 'WhatsApp User'}
          onSendInviteLink={
            activeCall.jid
              ? async (url) => {
                  await actions.sendMessage({
                    chatJid: activeCall.jid!,
                    kind: 'text',
                    text: `${activeCall.isVideo ? '📹 Video' : '📞 Voice'} call link — tap to join live:\n${url}`,
                  });
                  showToast('Call link sent in WhatsApp chat!');
                }
              : undefined
          }
          onClose={closeActiveCall}
        />
      )}

      {incomingCallOffer && !activeCall && (
        <IncomingCallBanner
          call={incomingCallOffer}
          ringtone={appearance.ringtone}
          volume={appearance.soundVolume}
          soundEnabled={soundEnabled}
          onAnswer={() => {
            const roomId = makeCallRoomId();
            setDismissedCallIds((prev) => new Set(prev).add(incomingCallOffer.id));
            setActiveCall({
              roomId,
              jid: incomingCallOffer.chatJid,
              name: incomingCallOffer.callerName,
              avatarUrl: displayChatsMap[incomingCallOffer.chatJid]?.avatarUrl,
              isVideo: incomingCallOffer.isVideo,
            });
          }}
          onDecline={async () => {
            setDismissedCallIds((prev) => new Set(prev).add(incomingCallOffer.id));
            await actions.rejectCall(incomingCallOffer.id, incomingCallOffer.chatJid);
          }}
          onMessage={() => {
            setDismissedCallIds((prev) => new Set(prev).add(incomingCallOffer.id));
            handleSelectChat(incomingCallOffer.chatJid);
          }}
          onDismiss={() => {
            setDismissedCallIds((prev) => new Set(prev).add(incomingCallOffer.id));
          }}
        />
      )}

      {/* Floating Mute-Aware In-App Notification Banner */}
      {incomingBanner && !appLocked && !activeCall && (
        <div className="fixed right-4 top-4 z-50 flex w-[92vw] max-w-sm items-center gap-3 rounded-2xl border border-[#e9edef] dark:border-white/15 bg-white/95 dark:bg-[#111b21]/95 p-3 shadow-2xl backdrop-blur-xl">
          <Avatar
            jid={incomingBanner.chatJid}
            name={incomingBanner.chatName}
            url={incomingBanner.avatarUrl}
            isGroup={incomingBanner.isGroup}
            size="sm"
          />
          <button
            type="button"
            onClick={() => {
              dismissBanner();
              handleSelectChat(incomingBanner.chatJid);
            }}
            className="min-w-0 flex-1 text-left"
          >
            <p className="truncate text-xs font-bold text-[#111b21] dark:text-white">
              {incomingBanner.chatName}
            </p>
            <p className="mt-0.5 truncate text-xs text-[#54656f] dark:text-[#aebac1]">
              {incomingBanner.isGroup ? `${incomingBanner.senderName}: ` : ''}
              {incomingBanner.text}
            </p>
          </button>
          <button
            type="button"
            onClick={dismissBanner}
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#8696a0] hover:bg-black/5 dark:hover:bg-white/10"
            aria-label="Dismiss notification"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {scheduleOpen && (
        <ScheduleMessageModal
          chat={activeChat}
          initialText={scheduleInitialText}
          scheduledItems={scheduledMessages}
          chatsMap={displayChatsMap}
          onSchedule={async (chatJid, text, scheduledFor) => {
            await actions.scheduleMessage(chatJid, text, scheduledFor);
          }}
          onCancelItem={actions.cancelScheduledMessage}
          onClose={() => setScheduleOpen(false)}
        />
      )}

      {remindersOpen && (
        <RemindersModal
          reminders={reminders}
          chatsMap={displayChatsMap}
          onToggleDone={async (id, done) => {
            await actions.completeReminder(id, done);
          }}
          onDelete={actions.deleteReminder}
          onJumpToMessage={(jid, msgId) => handleSelectChat(jid, msgId)}
          onClose={() => setRemindersOpen(false)}
        />
      )}

      {labelsOpen && (
        <LabelsModal
          labels={chatLabels}
          onCreate={async (name, color) => {
            await actions.createLabel(name, color);
          }}
          onDelete={actions.deleteLabel}
          onClose={() => setLabelsOpen(false)}
        />
      )}

      {summaryState.open && activeChat && (
        <SummaryModal
          chatName={activeChat.name}
          loading={summaryState.loading}
          error={summaryState.error}
          data={summaryState.data}
          onClose={() => setSummaryState({ open: false, loading: false, error: null, data: null })}
        />
      )}

      {pinSetupOpen && (
        <PinSetupModal
          enabled={appLockEnabled}
          autoLockMinutes={appearance.autoLockMinutes}
          onChangeAutoLock={(mins) => updateAppearance({ autoLockMinutes: mins })}
          onSetPin={async (pin, currentPin) => {
            await actions.setLockPin(pin, currentPin);
            setAppLockEnabled(true);
            setAppLocked(false);
            showToast('App Lock passcode saved.');
          }}
          onDisablePin={async (currentPin) => {
            await actions.disableLockPin(currentPin);
            setAppLockEnabled(false);
            setAppLocked(false);
            setLockedChatsUnlocked(true);
            showToast('App Lock turned off.');
          }}
          onLockNow={() => {
            setAppLocked(true);
            setLockedChatsUnlocked(false);
          }}
          onClose={() => setPinSetupOpen(false)}
        />
      )}

      {pinPrompt && !appLocked && (
        <AppLockScreen
          title={pinPrompt.kind === 'lockedFilter' ? 'Locked Chats' : 'Chat is locked'}
          subtitle="Enter your passcode to view locked conversations"
          onVerify={async (pin) => {
            await actions.verifyLockPin(pin);
            setLockedChatsUnlocked(true);
            const pending = pinPrompt;
            setPinPrompt(null);
            if (pending.kind === 'lockedFilter') {
              pinResolveRef.current?.(true);
              pinResolveRef.current = null;
            } else {
              openChatImmediate(pending.jid, pending.msgId);
            }
            return true;
          }}
          onCancel={() => {
            if (pinPrompt.kind === 'lockedFilter') {
              pinResolveRef.current?.(false);
              pinResolveRef.current = null;
            }
            setPinPrompt(null);
          }}
        />
      )}

      {appLocked && (
        <AppLockScreen
          onVerify={async (pin) => {
            await actions.verifyLockPin(pin);
            setAppLocked(false);
            return true;
          }}
        />
      )}

      {toast && (
        <div
          className={`fixed bottom-16 md:bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-lg px-4 py-2.5 text-xs font-medium text-white shadow-lg ${
            toast.tone === 'error' ? 'bg-red-600' : 'bg-[#111b21] dark:bg-[#233138]'
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
