export type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'qr'
  | 'pairing'
  | 'open'
  | 'logged_out'
  | 'error';

export type MessageKind =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'document'
  | 'sticker'
  | 'poll'
  | 'location'
  | 'contact'
  | 'system'
  | 'revoked';

export type MessageAck = 'pending' | 'sent' | 'delivered' | 'read' | 'played' | 'error';

export interface ReactionItem {
  emoji: string;
  senderJid: string;
  fromMe: boolean;
  timestamp: number;
}

export interface QuotedInfo {
  id: string;
  senderJid: string;
  senderName: string;
  text: string;
  kind: MessageKind;
}

export interface PollOption {
  name: string;
  votes: string[]; // voter JIDs
}

export interface PollData {
  name: string;
  options: PollOption[];
  selectableCount: number;
}

export interface MediaInfo {
  mimetype: string;
  fileName?: string;
  fileSize?: number;
  width?: number;
  height?: number;
  seconds?: number;
  isVoiceNote?: boolean;
  url?: string; // relative /api/media/:id
  thumbUrl?: string; // relative /api/media/:id?thumb=1
  hasDownloadable: boolean;
}

export interface LocationInfo {
  latitude: number;
  longitude: number;
  name?: string;
  address?: string;
}

export interface ContactCardInfo {
  displayName: string;
  vcard?: string;
  phone?: string;
}

export interface ChatMessage {
  id: string;
  chatJid: string;
  senderJid: string;
  senderName: string;
  fromMe: boolean;
  timestamp: number; // unix ms
  kind: MessageKind;
  text: string;
  ack: MessageAck;
  quoted?: QuotedInfo;
  media?: MediaInfo;
  poll?: PollData;
  location?: LocationInfo;
  contact?: ContactCardInfo;
  reactions: ReactionItem[];
  starred?: boolean;
  edited?: boolean;
  editedAt?: number;
  isViewOnce?: boolean;
  forwarded?: boolean;
}

export interface ChatSummary {
  jid: string;
  name: string;
  isGroup: boolean;
  isNewsletter: boolean;
  isBroadcast: boolean;
  unreadCount: number;
  lastMessageTimestamp: number;
  lastMessagePreview: string;
  lastMessageFromMe: boolean;
  lastMessageAck?: MessageAck;
  pinned: boolean;
  archived: boolean;
  mutedUntil: number; // 0 if not muted, -1 for forever, or unix ms
  favorite: boolean;
  blocked?: boolean;
  ephemeralExpiration?: number; // seconds: 0, 86400, 604800, 7776000
  avatarUrl?: string;
  about?: string;
  phone?: string;
}

export interface ContactRecord {
  jid: string;
  lid?: string;
  name?: string;
  notify?: string;
  verifiedName?: string;
  phone?: string;
  avatarUrl?: string;
  about?: string;
}

export interface PresenceInfo {
  state: 'available' | 'unavailable' | 'composing' | 'recording' | 'paused';
  lastSeen?: number;
  participantJid?: string;
}

export interface StatusItem {
  id: string;
  authorJid: string;
  authorName: string;
  timestamp: number;
  kind: 'text' | 'image' | 'video' | 'audio';
  text: string;
  backgroundColor?: string;
  font?: number;
  mediaUrl?: string;
  thumbUrl?: string;
  audioUrl?: string;
  mimetype?: string;
  isVoiceNote?: boolean;
  seconds?: number;
  musicTitle?: string;
  musicArtist?: string;
  musicStyle?: 'pill' | 'vinyl' | 'cassette' | 'card';
  fromMe: boolean;
  viewed: boolean;
}

export interface CallLogItem {
  id: string;
  chatJid: string;
  callerName: string;
  fromMe: boolean;
  isVideo: boolean;
  isGroup: boolean;
  status: 'offer' | 'ringing' | 'timeout' | 'reject' | 'accept' | 'terminate';
  timestamp: number;
}

export interface GroupParticipantInfo {
  jid: string;
  name: string;
  phone: string;
  isAdmin: boolean;
  isSuperAdmin: boolean;
  avatarUrl?: string;
}

export interface GroupDetails {
  jid: string;
  subject: string;
  description: string;
  owner?: string;
  creation?: number;
  participants: GroupParticipantInfo[];
  announce: boolean;
  restrict: boolean;
  ephemeralDuration?: number;
}

export interface PrivacySettings {
  last: string;
  online: string;
  profile: string;
  status: string;
  readreceipts: string;
  groupadd: string;
}

export interface SearchMessageHit {
  message: ChatMessage;
  chatName: string;
  chatAvatarUrl?: string;
  isGroup: boolean;
}

export interface MeProfile {
  jid: string;
  name: string;
  phone: string;
  avatarUrl?: string;
  about?: string;
}

export interface ConnectionSnapshot {
  status: ConnectionStatus;
  qrDataUrl: string | null;
  pairingCode: string | null;
  pairingPhone: string | null;
  errorMessage: string | null;
  me: MeProfile | null;
  syncProgress: number | null;
  library: string;
}

export interface LinkPreviewData {
  url: string;
  title: string;
  description?: string;
  image?: string;
  siteName?: string;
  domain: string;
}

export interface PinnedMessageEntry {
  messageId: string;
  pinnedAt: number;
  pinnedBy?: string;
  expiresAt?: number;
}

export interface ScheduledMessageItem {
  id: string;
  chatJid: string;
  text: string;
  scheduledFor: number; // unix ms
  createdAt: number;
  status: 'pending' | 'sent' | 'failed' | 'cancelled';
  error?: string;
}

export interface ReminderItem {
  id: string;
  chatJid: string;
  messageId: string;
  text: string;
  remindAt: number; // unix ms
  done: boolean;
  createdAt: number;
}

export interface ChatLabel {
  id: string;
  name: string;
  color: string;
  createdAt: number;
}

export interface InitialAppPayload {
  connection: ConnectionSnapshot;
  chats: ChatSummary[];
  contacts: Record<string, ContactRecord>;
  messagesByChat: Record<string, ChatMessage[]>;
  presence: Record<string, PresenceInfo>;
  statuses: StatusItem[];
  calls: CallLogItem[];
  blockedJids: string[];
  pinnedMessages?: Record<string, PinnedMessageEntry[]>;
  scheduledMessages?: ScheduledMessageItem[];
  reminders?: ReminderItem[];
  chatLabels?: ChatLabel[];
  chatLabelAssignments?: Record<string, string[]>;
}

export type ServerEvent =
  | { type: 'init'; payload: InitialAppPayload }
  | { type: 'connection:update'; payload: ConnectionSnapshot }
  | { type: 'chats:upsert'; payload: ChatSummary[] }
  | { type: 'chats:update'; payload: Array<Partial<ChatSummary> & { jid: string }> }
  | { type: 'chats:delete'; payload: string[] }
  | { type: 'messages:upsert'; payload: { chatJid: string; messages: ChatMessage[] } }
  | { type: 'messages:update'; payload: ChatMessage[] }
  | { type: 'messages:delete'; payload: { chatJid: string; ids: string[] } }
  | { type: 'contacts:upsert'; payload: ContactRecord[] }
  | { type: 'presence:update'; payload: { jid: string; info: PresenceInfo } }
  | { type: 'status:upsert'; payload: StatusItem[] }
  | { type: 'status:delete'; payload: string[] }
  | { type: 'call:upsert'; payload: CallLogItem[] }
  | { type: 'blocklist:update'; payload: string[] }
  | { type: 'pin:update'; payload: { chatJid: string; pins: PinnedMessageEntry[] } }
  | { type: 'scheduled:upsert'; payload: ScheduledMessageItem }
  | { type: 'scheduled:delete'; payload: string }
  | { type: 'reminder:upsert'; payload: ReminderItem }
  | { type: 'reminder:delete'; payload: string }
  | { type: 'labels:update'; payload: { labels: ChatLabel[]; assignments: Record<string, string[]> } };
