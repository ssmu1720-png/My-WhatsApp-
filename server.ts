import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { WebSocketServer, WebSocket } from 'ws';
import { WhatsAppManager } from './server/waManager.ts';
import { fetchLinkPreview } from './server/linkPreview.ts';
import {
  generateSmartReplies,
  summarizeMessages,
  transcribeAudioBuffer,
  translateText,
} from './server/ai.ts';
import type { PrivacySettings } from './shared/types.ts';
import { createServer as createViteServer } from 'vite';

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function bootstrap(): Promise<void> {
  const app = express();
  app.set('trust proxy', 1);

  const wa = new WhatsAppManager();

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  app.use(express.json({ limit: '30mb' }));

  const appUrlHost = (() => {
    try {
      return process.env.APP_URL ? new URL(process.env.APP_URL).host.toLowerCase() : '';
    } catch {
      return '';
    }
  })();

  app.use('/api', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') {
      next();
      return;
    }
    const fetchSite = String(req.headers['sec-fetch-site'] || '').toLowerCase();
    if (fetchSite === 'same-origin') {
      next();
      return;
    }
    const origin = req.headers.origin;
    if (!origin) {
      next();
      return;
    }
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const forwardedHost = String(req.headers['x-forwarded-host'] || '')
        .split(',')[0]
        .trim()
        .toLowerCase();
      const host = String(req.headers.host || '').toLowerCase();
      if (
        originHost === host ||
        (forwardedHost && originHost === forwardedHost) ||
        (appUrlHost && originHost === appUrlHost)
      ) {
        next();
        return;
      }
      if (
        originHost.startsWith('localhost:') ||
        originHost.startsWith('127.0.0.1:') ||
        (originHost.endsWith('.run.app') && host.startsWith('127.0.0.1:')) ||
        (originHost.endsWith('.run.app') && host.startsWith('localhost:'))
      ) {
        next();
        return;
      }
    } catch {
      // fall through
    }
    res.status(403).json({ error: 'Cross-origin request rejected.' });
  });

  const handle = (
    fn: (req: express.Request, res: express.Response) => Promise<void> | void
  ): express.RequestHandler => {
    return async (req, res) => {
      try {
        await fn(req, res);
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unexpected server error.';
        if (!res.headersSent) {
          res.status(400).json({ error: message });
        }
      }
    };
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.get(
    '/api/state',
    handle((_req, res) => {
      res.json(wa.getInitialPayload());
    })
  );

  app.get(
    '/api/sync',
    handle((req, res) => {
      const since = Number(req.query.since ?? 0);
      res.json(wa.getDeltaSince(Number.isFinite(since) ? since : 0));
    })
  );

  app.get(
    '/api/contacts',
    handle((_req, res) => {
      res.json({ contacts: wa.store.getContactsObject() });
    })
  );

  app.post(
    '/api/connect',
    handle(async (req, res) => {
      const forceNewQr = Boolean(req.body?.forceNewQr);
      const snapshot = await wa.connect({ forceNewQr });
      res.json(snapshot);
    })
  );

  app.post(
    '/api/pair',
    handle(async (req, res) => {
      const phoneNumber = String(req.body?.phoneNumber ?? '');
      const result = await wa.requestPairingCode(phoneNumber);
      res.json(result);
    })
  );

  app.post(
    '/api/logout',
    handle(async (_req, res) => {
      await wa.logout();
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/reset-session',
    handle(async (_req, res) => {
      await wa.resetSession();
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/messages/send',
    handle(async (req, res) => {
      const body = req.body ?? {};
      const chatJid = String(body.chatJid ?? '').trim();
      const kind = String(body.kind ?? 'text');
      if (!chatJid) {
        res.status(400).json({ error: 'chatJid is required.' });
        return;
      }
      const allowedKinds = ['text', 'image', 'video', 'audio', 'document', 'sticker', 'poll', 'location', 'contact'];
      if (!allowedKinds.includes(kind)) {
        res.status(400).json({ error: 'Unsupported message kind.' });
        return;
      }
      const msg = await wa.sendMessage({
        chatJid,
        kind: kind as 'text' | 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'poll' | 'location' | 'contact',
        text: typeof body.text === 'string' ? body.text : undefined,
        quotedId: typeof body.quotedId === 'string' ? body.quotedId : undefined,
        mediaBase64: typeof body.mediaBase64 === 'string' ? body.mediaBase64 : undefined,
        mimetype: typeof body.mimetype === 'string' ? body.mimetype : undefined,
        fileName: typeof body.fileName === 'string' ? body.fileName : undefined,
        isVoiceNote: Boolean(body.isVoiceNote),
        isViewOnce: Boolean(body.isViewOnce),
        pollName: typeof body.pollName === 'string' ? body.pollName : undefined,
        pollOptions: Array.isArray(body.pollOptions) ? body.pollOptions.map(String) : undefined,
        selectableCount: typeof body.selectableCount === 'number' ? body.selectableCount : undefined,
        latitude: typeof body.latitude === 'number' ? body.latitude : undefined,
        longitude: typeof body.longitude === 'number' ? body.longitude : undefined,
        locationName: typeof body.locationName === 'string' ? body.locationName : undefined,
        contactName: typeof body.contactName === 'string' ? body.contactName : undefined,
        contactPhone: typeof body.contactPhone === 'string' ? body.contactPhone : undefined,
      });
      res.json(msg);
    })
  );

  app.post(
    '/api/messages/forward',
    handle(async (req, res) => {
      const sourceChatJid = String(req.body?.sourceChatJid ?? '');
      const messageIds = Array.isArray(req.body?.messageIds) ? req.body.messageIds.map(String) : [];
      const targetChatJids = Array.isArray(req.body?.targetChatJids) ? req.body.targetChatJids.map(String) : [];
      const count = await wa.forwardMessages(sourceChatJid, messageIds, targetChatJids);
      res.json({ ok: true, count });
    })
  );

  app.post(
    '/api/messages/broadcast',
    handle(async (req, res) => {
      const targetChatJids = Array.isArray(req.body?.targetChatJids)
        ? req.body.targetChatJids.map(String)
        : [];
      const text = String(req.body?.text ?? '');
      const count = await wa.broadcastMessage(targetChatJids, text);
      res.json({ ok: true, count });
    })
  );

  app.get(
    '/api/messages/search',
    handle((req, res) => {
      const q = String(req.query.q ?? '');
      res.json({ hits: wa.store.searchMessages(q, 60) });
    })
  );

  app.get(
    '/api/messages/starred',
    handle((_req, res) => {
      res.json({ hits: wa.store.getStarredMessages() });
    })
  );

  app.post(
    '/api/messages/edit',
    handle(async (req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const messageId = String(req.body?.messageId ?? '');
      const text = String(req.body?.text ?? '');
      const updated = await wa.editMessage(chatJid, messageId, text);
      res.json(updated);
    })
  );

  app.post(
    '/api/messages/delete',
    handle(async (req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const messageId = String(req.body?.messageId ?? '');
      const forEveryone = Boolean(req.body?.forEveryone);
      await wa.deleteMessage(chatJid, messageId, forEveryone);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/messages/react',
    handle(async (req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const messageId = String(req.body?.messageId ?? '');
      const emoji = String(req.body?.emoji ?? '');
      await wa.reactMessage(chatJid, messageId, emoji);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/messages/star',
    handle((req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const messageId = String(req.body?.messageId ?? '');
      const updated = wa.toggleStarMessage(chatJid, messageId);
      res.json(updated ?? { ok: false });
    })
  );

  app.post(
    '/api/messages/vote',
    handle(async (req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const messageId = String(req.body?.messageId ?? '');
      const optionName = String(req.body?.optionName ?? '');
      const updated = await wa.votePoll(chatJid, messageId, optionName);
      res.json(updated);
    })
  );

  app.get(
    '/api/chats/:jid/messages',
    handle((req, res) => {
      const jid = decodeURIComponent(req.params.jid);
      res.json({ messages: wa.store.getChatMessages(jid, 400) });
    })
  );

  app.post(
    '/api/chats/:jid/fetch-history',
    handle(async (req, res) => {
      const jid = decodeURIComponent(req.params.jid);
      const count = Math.min(100, Math.max(10, Number(req.body?.count ?? 40)));
      const result = await wa.fetchMoreHistory(jid, count);
      res.json(result);
    })
  );

  app.post(
    '/api/chats/read',
    handle(async (req, res) => {
      await wa.markChatRead(String(req.body?.chatJid ?? ''));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/chats/unread',
    handle(async (req, res) => {
      await wa.markChatUnread(String(req.body?.chatJid ?? ''));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/chats/disappearing',
    handle(async (req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const seconds = Number(req.body?.seconds ?? 0);
      const updated = await wa.setDisappearingMessages(chatJid, seconds);
      res.json(updated);
    })
  );

  app.post(
    '/api/chats/update',
    handle(async (req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const updated = await wa.updateChatFlags(chatJid, {
        pinned: typeof req.body?.pinned === 'boolean' ? req.body.pinned : undefined,
        archived: typeof req.body?.archived === 'boolean' ? req.body.archived : undefined,
        muted: typeof req.body?.muted === 'boolean' ? req.body.muted : undefined,
        favorite: typeof req.body?.favorite === 'boolean' ? req.body.favorite : undefined,
      });
      res.json(updated);
    })
  );

  app.post(
    '/api/chats/clear',
    handle((req, res) => {
      wa.clearChatMessages(String(req.body?.chatJid ?? ''));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/chats/delete',
    handle((req, res) => {
      wa.deleteChat(String(req.body?.chatJid ?? ''));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/chats/presence',
    handle(async (req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const state = String(req.body?.state ?? 'paused');
      if (state === 'subscribe') {
        await wa.subscribePresence(chatJid);
      } else if (state === 'composing' || state === 'recording' || state === 'paused') {
        await wa.sendPresence(chatJid, state);
      }
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/chats/check',
    handle(async (req, res) => {
      const result = await wa.checkNumberAndStartChat(String(req.body?.phone ?? ''));
      res.json(result);
    })
  );

  app.get(
    '/api/contacts/blocklist',
    handle((_req, res) => {
      res.json({ blockedJids: Array.from(wa.store.blockedJids) });
    })
  );

  app.post(
    '/api/contacts/block',
    handle(async (req, res) => {
      const jid = String(req.body?.jid ?? '');
      const block = Boolean(req.body?.block);
      const blockedJids = await wa.setBlockStatus(jid, block);
      res.json({ blockedJids });
    })
  );

  app.post(
    '/api/contacts/rename',
    handle((req, res) => {
      const jid = String(req.body?.jid ?? '').trim();
      const name = String(req.body?.name ?? '').slice(0, 80);
      if (!jid) {
        res.status(400).json({ error: 'Contact jid is required.' });
        return;
      }
      const result = wa.renameContact(jid, name);
      res.json({ ok: true, ...result });
    })
  );

  app.post(
    '/api/contacts/sync-names',
    handle((_req, res) => {
      const summary = wa.syncSavedNames();
      res.json({ ok: true, ...summary });
    })
  );

  app.post(
    '/api/groups/create',
    handle(async (req, res) => {
      const subject = String(req.body?.subject ?? '');
      const participants = Array.isArray(req.body?.participants) ? req.body.participants.map(String) : [];
      const group = await wa.createGroup(subject, participants);
      res.json(group);
    })
  );

  app.post(
    '/api/groups/join',
    handle(async (req, res) => {
      const invite = String(req.body?.invite ?? '');
      const chat = await wa.joinGroupByInvite(invite);
      res.json(chat);
    })
  );

  app.get(
    '/api/groups/:jid',
    handle(async (req, res) => {
      const details = await wa.getGroupDetails(decodeURIComponent(req.params.jid));
      res.json(details);
    })
  );

  app.post(
    '/api/groups/:jid/subject',
    handle(async (req, res) => {
      const updated = await wa.updateGroupSubject(
        decodeURIComponent(req.params.jid),
        String(req.body?.subject ?? '')
      );
      res.json(updated);
    })
  );

  app.post(
    '/api/groups/:jid/description',
    handle(async (req, res) => {
      await wa.updateGroupDescription(
        decodeURIComponent(req.params.jid),
        String(req.body?.description ?? '')
      );
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/groups/:jid/participants',
    handle(async (req, res) => {
      const action = String(req.body?.action ?? '');
      if (!['add', 'remove', 'promote', 'demote'].includes(action)) {
        res.status(400).json({ error: 'Invalid participant action.' });
        return;
      }
      const participants = Array.isArray(req.body?.participants) ? req.body.participants.map(String) : [];
      const details = await wa.updateGroupParticipants(
        decodeURIComponent(req.params.jid),
        participants,
        action as 'add' | 'remove' | 'promote' | 'demote'
      );
      res.json(details);
    })
  );

  app.post(
    '/api/groups/:jid/setting',
    handle(async (req, res) => {
      const setting = String(req.body?.setting ?? '');
      if (!['announcement', 'not_announcement', 'locked', 'unlocked'].includes(setting)) {
        res.status(400).json({ error: 'Invalid group setting.' });
        return;
      }
      const details = await wa.updateGroupSetting(
        decodeURIComponent(req.params.jid),
        setting as 'announcement' | 'not_announcement' | 'locked' | 'unlocked'
      );
      res.json(details);
    })
  );

  app.get(
    '/api/groups/:jid/invite',
    handle(async (req, res) => {
      const url = await wa.getGroupInviteLink(decodeURIComponent(req.params.jid));
      res.json({ url });
    })
  );

  app.post(
    '/api/groups/:jid/invite/revoke',
    handle(async (req, res) => {
      const url = await wa.revokeGroupInviteLink(decodeURIComponent(req.params.jid));
      res.json({ url });
    })
  );

  app.post(
    '/api/groups/:jid/leave',
    handle(async (req, res) => {
      await wa.leaveGroup(decodeURIComponent(req.params.jid));
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/privacy',
    handle(async (_req, res) => {
      const settings = await wa.getPrivacySettings();
      res.json(settings);
    })
  );

  app.post(
    '/api/privacy',
    handle(async (req, res) => {
      const key = String(req.body?.key ?? '') as keyof PrivacySettings;
      const value = String(req.body?.value ?? '');
      const allowedKeys: Array<keyof PrivacySettings> = [
        'last',
        'online',
        'profile',
        'status',
        'readreceipts',
        'groupadd',
      ];
      if (!allowedKeys.includes(key)) {
        res.status(400).json({ error: 'Invalid privacy setting.' });
        return;
      }
      const settings = await wa.updatePrivacySetting(key, value);
      res.json(settings);
    })
  );

  app.post(
    '/api/status/post',
    handle(async (req, res) => {
      const body = req.body ?? {};
      const allowedKinds = ['text', 'image', 'video', 'audio'];
      const kind = allowedKinds.includes(body.kind) ? body.kind : 'text';
      const allowedStyles = ['pill', 'vinyl', 'cassette', 'card'];
      const musicStyle = allowedStyles.includes(body.musicStyle) ? body.musicStyle : undefined;
      const item = await wa.postStatus({
        kind,
        text: String(body.text ?? ''),
        backgroundColor: typeof body.backgroundColor === 'string' ? body.backgroundColor : undefined,
        font: typeof body.font === 'number' ? body.font : undefined,
        mediaBase64: typeof body.mediaBase64 === 'string' ? body.mediaBase64 : undefined,
        mimetype: typeof body.mimetype === 'string' ? body.mimetype : undefined,
        audioBase64: typeof body.audioBase64 === 'string' ? body.audioBase64 : undefined,
        audioMimetype: typeof body.audioMimetype === 'string' ? body.audioMimetype : undefined,
        isVoiceNote: Boolean(body.isVoiceNote),
        musicTitle: typeof body.musicTitle === 'string' ? body.musicTitle.slice(0, 80) : undefined,
        musicArtist: typeof body.musicArtist === 'string' ? body.musicArtist.slice(0, 80) : undefined,
        musicStyle,
      });
      res.json(item);
    })
  );

  app.post(
    '/api/status/viewed',
    handle((req, res) => {
      wa.markStatusViewed(String(req.body?.id ?? ''));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/status/react',
    handle(async (req, res) => {
      const statusId = String(req.body?.id ?? '');
      const emoji = String(req.body?.emoji ?? '').slice(0, 12);
      if (!statusId || !emoji) {
        res.status(400).json({ error: 'Status id and emoji are required.' });
        return;
      }
      await wa.reactToStatus(statusId, emoji);
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/status/reply',
    handle(async (req, res) => {
      const statusId = String(req.body?.id ?? '');
      const text = String(req.body?.text ?? '');
      if (!statusId || !text.trim()) {
        res.status(400).json({ error: 'Status id and reply text are required.' });
        return;
      }
      const msg = await wa.replyToStatus(statusId, text);
      res.json(msg);
    })
  );

  app.delete(
    '/api/status/:id',
    handle(async (req, res) => {
      await wa.deleteStatus(String(req.params.id ?? ''));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/calls/reject',
    handle(async (req, res) => {
      await wa.rejectCall(String(req.body?.callId ?? ''), String(req.body?.callFrom ?? ''));
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/avatar/:jid',
    handle(async (req, res) => {
      const url = await wa.getAvatarUrl(decodeURIComponent(req.params.jid));
      res.json({ url });
    })
  );

  app.get(
    '/api/storage/stats',
    handle((_req, res) => {
      res.json(wa.store.getMediaCacheStats());
    })
  );

  app.post(
    '/api/media/clear-cache',
    handle((_req, res) => {
      const result = wa.store.clearMediaCache();
      res.json({ ok: true, ...result });
    })
  );

  app.post(
    '/api/presence/batch-subscribe',
    handle(async (req, res) => {
      const jids = Array.isArray(req.body?.jids)
        ? req.body.jids.filter((j: unknown): j is string => typeof j === 'string').slice(0, 25)
        : [];
      await wa.subscribePresenceBatch(jids);
      res.json({ ok: true, count: jids.length });
    })
  );

  app.get(
    '/api/media/:id',
    handle(async (req, res) => {
      const id = decodeURIComponent(req.params.id);
      const wantThumb = req.query.thumb === '1';

      if (wantThumb) {
        const thumb = wa.getMediaThumbnail(id) ?? (await wa.getOrDownloadMedia(id));
        if (!thumb) {
          res.status(404).json({ error: 'Thumbnail unavailable.' });
          return;
        }
        try {
          const st = fs.statSync(thumb.path);
          res.setHeader('Content-Type', thumb.mime || 'image/jpeg');
          res.setHeader('Cache-Control', 'private, max-age=86400');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          res.setHeader('Content-Length', String(st.size));
          fs.createReadStream(thumb.path).pipe(res);
          return;
        } catch {
          res.status(404).json({ error: 'Thumbnail unavailable.' });
          return;
        }
      }

      const found = await wa.getOrDownloadMedia(id);
      if (!found) {
        if (wa.hasRawMedia(id) && wa.isReconnecting()) {
          res.setHeader('Retry-After', '2');
          res.status(503).json({ error: 'Reconnecting to WhatsApp — retrying media shortly.' });
          return;
        }
        res.status(404).json({
          error: 'Media unavailable.',
          hasThumb: Boolean(wa.getMediaThumbnail(id)),
        });
        return;
      }

      let stat: fs.Stats;
      try {
        stat = fs.statSync(found.path);
      } catch {
        res.status(404).json({ error: 'Media unavailable.' });
        return;
      }

      const fileSize = stat.size;
      const mime = found.mime || 'application/octet-stream';
      const downloadMode = req.query.download === '1';
      res.setHeader('Content-Type', mime);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'private, max-age=3600');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      if (downloadMode) {
        const mimeExtMap: Record<string, string> = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp',
          'image/gif': 'gif',
          'video/mp4': 'mp4',
          'video/webm': 'webm',
          'video/quicktime': 'mov',
          'audio/mpeg': 'mp3',
          'audio/mp4': 'm4a',
          'audio/ogg': 'ogg',
          'audio/wav': 'wav',
          'audio/webm': 'webm',
          'application/pdf': 'pdf',
        };
        const baseMime = mime.split(';')[0].trim().toLowerCase();
        const fallbackExt = mimeExtMap[baseMime] || 'bin';
        const rawName = typeof req.query.name === 'string' ? req.query.name : '';
        const cleaned = rawName
          .replace(/[/\\:*?"<>|\r\n]+/g, '_')
          .replace(/^\.+/, '')
          .trim()
          .slice(0, 96);
        const finalName = cleaned
          ? /\.[a-zA-Z0-9]{2,5}$/.test(cleaned)
            ? cleaned
            : `${cleaned}.${fallbackExt}`
          : `chatdesk_${id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'media'}.${fallbackExt}`;
        res.setHeader(
          'Content-Disposition',
          `attachment; filename="${finalName}"; filename*=UTF-8''${encodeURIComponent(finalName)}`
        );
      } else {
        res.setHeader('Content-Disposition', 'inline');
      }

      const range = req.headers.range;
      if (range && typeof range === 'string') {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
        if (!match) {
          res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
          return;
        }
        const start = match[1] ? Number.parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(Number.parseInt(match[2], 10), fileSize - 1) : fileSize - 1;
        if (!Number.isFinite(start) || !Number.isFinite(end) || start > end || start >= fileSize) {
          res.status(416).setHeader('Content-Range', `bytes */${fileSize}`).end();
          return;
        }
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
        res.setHeader('Content-Length', String(end - start + 1));
        fs.createReadStream(found.path, { start, end }).pipe(res);
        return;
      }

      res.setHeader('Content-Length', String(fileSize));
      fs.createReadStream(found.path).pipe(res);
    })
  );

  app.post(
    '/api/profile/update',
    handle(async (req, res) => {
      const me = await wa.updateProfile({
        name: typeof req.body?.name === 'string' ? req.body.name : undefined,
        about: typeof req.body?.about === 'string' ? req.body.about : undefined,
      });
      res.json(me);
    })
  );

  app.post(
    '/api/profile/photo',
    handle(async (req, res) => {
      const base64 = String(req.body?.mediaBase64 ?? '');
      if (!base64) {
        res.status(400).json({ error: 'Image data is required.' });
        return;
      }
      const me = await wa.updateProfilePhoto(base64);
      res.json(me);
    })
  );

  app.delete(
    '/api/profile/photo',
    handle(async (_req, res) => {
      const me = await wa.removeProfilePhoto();
      res.json(me);
    })
  );

  app.post(
    '/api/messages/pin',
    handle(async (req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const messageId = String(req.body?.messageId ?? '');
      const unpin = Boolean(req.body?.unpin);
      const durationSec = typeof req.body?.durationSec === 'number' ? req.body.durationSec : 604800;
      if (!chatJid || !messageId) {
        res.status(400).json({ error: 'chatJid and messageId are required.' });
        return;
      }
      const pins = await wa.pinMessage(chatJid, messageId, unpin, durationSec);
      res.json({ ok: true, pins });
    })
  );

  app.get(
    '/api/scheduled',
    handle((_req, res) => {
      res.json({ items: wa.listScheduledMessages() });
    })
  );

  app.post(
    '/api/scheduled',
    handle((req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const text = String(req.body?.text ?? '');
      const scheduledFor = Number(req.body?.scheduledFor ?? 0);
      const item = wa.scheduleMessage(chatJid, text, scheduledFor);
      res.json(item);
    })
  );

  app.delete(
    '/api/scheduled/:id',
    handle((req, res) => {
      wa.cancelScheduledMessage(String(req.params.id ?? ''));
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/reminders',
    handle((_req, res) => {
      res.json({ items: wa.listReminders() });
    })
  );

  app.post(
    '/api/reminders',
    handle((req, res) => {
      const chatJid = String(req.body?.chatJid ?? '');
      const messageId = String(req.body?.messageId ?? '');
      const text = String(req.body?.text ?? '');
      const remindAt = Number(req.body?.remindAt ?? 0);
      const item = wa.addReminder(chatJid, messageId, text, remindAt);
      res.json(item);
    })
  );

  app.post(
    '/api/reminders/:id/done',
    handle((req, res) => {
      const done = req.body?.done !== false;
      const item = wa.completeReminder(String(req.params.id ?? ''), done);
      res.json(item ?? { ok: false });
    })
  );

  app.delete(
    '/api/reminders/:id',
    handle((req, res) => {
      wa.deleteReminder(String(req.params.id ?? ''));
      res.json({ ok: true });
    })
  );

  app.get(
    '/api/labels',
    handle((_req, res) => {
      res.json({
        labels: wa.store.chatLabels,
        assignments: wa.store.getChatLabelAssignmentsObject(),
      });
    })
  );

  app.post(
    '/api/labels',
    handle((req, res) => {
      const name = String(req.body?.name ?? '');
      const color = String(req.body?.color ?? '#1daa61');
      const label = wa.createLabel(name, color);
      res.json(label);
    })
  );

  app.delete(
    '/api/labels/:id',
    handle((req, res) => {
      wa.deleteLabel(String(req.params.id ?? ''));
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/chats/:jid/labels',
    handle((req, res) => {
      const jid = decodeURIComponent(req.params.jid);
      const labelIds = Array.isArray(req.body?.labelIds) ? req.body.labelIds.map(String) : [];
      const saved = wa.setChatLabels(jid, labelIds);
      res.json({ ok: true, labelIds: saved });
    })
  );

  app.get(
    '/api/link-preview',
    handle(async (req, res) => {
      const rawUrl = String(req.query.url ?? '').trim();
      if (!rawUrl || rawUrl.length > 2000) {
        res.status(400).json({ error: 'A valid url query parameter is required.' });
        return;
      }
      const preview = await fetchLinkPreview(rawUrl);
      res.json(preview);
    })
  );

  app.post(
    '/api/ai/summarize',
    handle(async (req, res) => {
      const chatJid = String(req.body?.chatJid ?? '').trim();
      if (!chatJid) {
        res.status(400).json({ error: 'chatJid is required.' });
        return;
      }
      const chat = wa.store.chats.get(chatJid);
      const msgs = wa.store.getChatMessages(chatJid, 80);
      const result = await summarizeMessages(
        chat?.name || wa.store.getDisplayName(chatJid),
        msgs.map((m) => ({
          sender: m.senderName || 'Contact',
          fromMe: m.fromMe,
          text: m.text || '',
          timestamp: m.timestamp,
        }))
      );
      res.json(result);
    })
  );

  app.post(
    '/api/ai/smart-replies',
    handle(async (req, res) => {
      const chatJid = String(req.body?.chatJid ?? '').trim();
      if (!chatJid) {
        res.status(400).json({ error: 'chatJid is required.' });
        return;
      }
      const chat = wa.store.chats.get(chatJid);
      const msgs = wa.store.getChatMessages(chatJid, 16);
      const replies = await generateSmartReplies(
        chat?.name || wa.store.getDisplayName(chatJid),
        msgs.map((m) => ({
          sender: m.senderName || 'Contact',
          fromMe: m.fromMe,
          text: m.text || '',
          timestamp: m.timestamp,
        }))
      );
      res.json({ replies });
    })
  );

  app.post(
    '/api/ai/translate',
    handle(async (req, res) => {
      const text = String(req.body?.text ?? '');
      const targetLanguage = String(req.body?.targetLanguage ?? 'English');
      const translated = await translateText(text, targetLanguage);
      res.json({ translated });
    })
  );

  app.post(
    '/api/ai/transcribe',
    handle(async (req, res) => {
      const messageId = String(req.body?.messageId ?? '').trim();
      const chatJid = String(req.body?.chatJid ?? '').trim();
      if (!messageId) {
        res.status(400).json({ error: 'messageId is required.' });
        return;
      }
      const msg = wa.store.findMessage(messageId, chatJid || undefined);
      const found = await wa.getOrDownloadMedia(messageId);
      if (!found) {
        res.status(404).json({ error: 'Voice note audio is unavailable.' });
        return;
      }
      const buf = await fs.promises.readFile(found.path);
      const transcript = await transcribeAudioBuffer(buf, msg?.media?.mimetype || found.mime);
      res.json({ transcript });
    })
  );

  app.get(
    '/api/lock/status',
    handle((_req, res) => {
      res.json(wa.store.getLockStatus());
    })
  );

  app.post(
    '/api/lock/set',
    handle((req, res) => {
      const pin = String(req.body?.pin ?? '');
      const currentPin = typeof req.body?.currentPin === 'string' ? req.body.currentPin : undefined;
      wa.store.setLockPin(pin, currentPin);
      res.json({ ok: true, enabled: true });
    })
  );

  app.post(
    '/api/lock/verify',
    handle((req, res) => {
      const pin = String(req.body?.pin ?? '');
      const valid = wa.store.verifyLockPin(pin);
      if (!valid) {
        res.status(401).json({ ok: false, error: 'Incorrect passcode.' });
        return;
      }
      res.json({ ok: true });
    })
  );

  app.post(
    '/api/lock/disable',
    handle((req, res) => {
      const currentPin = String(req.body?.currentPin ?? '');
      wa.store.disableLockPin(currentPin);
      res.json({ ok: true, enabled: false });
    })
  );

  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });
  const rtcWss = new WebSocketServer({ noServer: true });

  // WebRTC peer-to-peer signaling rooms (max 4 peers per room) for real Voice & Video Call Links
  interface RtcPeer {
    peerId: string;
    name: string;
    socket: WebSocket;
  }
  const rtcRooms = new Map<string, Map<string, RtcPeer>>();

  const sendJson = (ws: WebSocket, data: unknown) => {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(data));
    }
  };

  rtcWss.on('connection', (socket) => {
    let joinedRoom = '';
    let myPeerId = '';

    const leaveCurrent = () => {
      if (!joinedRoom || !myPeerId) return;
      const room = rtcRooms.get(joinedRoom);
      if (room) {
        room.delete(myPeerId);
        for (const p of room.values()) {
          sendJson(p.socket, { type: 'rtc:peer-left', peerId: myPeerId });
        }
        if (room.size === 0) rtcRooms.delete(joinedRoom);
      }
      joinedRoom = '';
      myPeerId = '';
    };

    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as {
          type?: string;
          roomId?: string;
          peerId?: string;
          targetPeerId?: string;
          name?: string;
          sdp?: unknown;
          candidate?: unknown;
          muted?: boolean;
          videoOff?: boolean;
          screenSharing?: boolean;
          handRaised?: boolean;
          text?: string;
          emoji?: string;
          id?: string;
          timestamp?: number;
        };

        if (msg.type === 'ping') {
          sendJson(socket, { type: 'pong' });
          return;
        }

        if (msg.type === 'rtc:join') {
          const roomId = String(msg.roomId ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
          const peerId = String(msg.peerId ?? '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48);
          const name = String(msg.name ?? 'Guest').slice(0, 60);
          if (!roomId || !peerId) return;

          leaveCurrent();
          let room = rtcRooms.get(roomId);
          if (!room) {
            room = new Map();
            rtcRooms.set(roomId, room);
          }
          if (room.size >= 6 && !room.has(peerId)) {
            sendJson(socket, { type: 'rtc:error', error: 'Call room is full (max 6 participants).' });
            return;
          }
          const existingPeers = Array.from(room.values()).map((p) => ({
            peerId: p.peerId,
            name: p.name,
          }));
          joinedRoom = roomId;
          myPeerId = peerId;
          room.set(peerId, { peerId, name, socket });

          sendJson(socket, { type: 'rtc:joined', roomId, peers: existingPeers });
          for (const p of room.values()) {
            if (p.peerId !== peerId) {
              sendJson(p.socket, { type: 'rtc:peer-joined', peerId, name });
            }
          }
          return;
        }

        if (!joinedRoom || !myPeerId) return;
        const room = rtcRooms.get(joinedRoom);
        if (!room) return;
        const myEntry = room.get(myPeerId);

        if (msg.type === 'rtc:offer' || msg.type === 'rtc:answer' || msg.type === 'rtc:ice') {
          const target = msg.targetPeerId ? room.get(msg.targetPeerId) : undefined;
          if (target) {
            sendJson(target.socket, {
              type: msg.type,
              fromPeerId: myPeerId,
              name: myEntry?.name || msg.name || 'Guest',
              sdp: msg.sdp,
              candidate: msg.candidate,
            });
          }
        } else if (msg.type === 'rtc:media-state') {
          for (const p of room.values()) {
            if (p.peerId !== myPeerId) {
              sendJson(p.socket, {
                type: 'rtc:media-state',
                fromPeerId: myPeerId,
                muted: Boolean(msg.muted),
                videoOff: Boolean(msg.videoOff),
                screenSharing: Boolean(msg.screenSharing),
                handRaised: Boolean(msg.handRaised),
              });
            }
          }
        } else if (msg.type === 'rtc:chat') {
          const text = String(msg.text ?? '').trim().slice(0, 600);
          if (!text) return;
          const payload = {
            type: 'rtc:chat',
            id: String(msg.id ?? `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
            fromPeerId: myPeerId,
            name: myEntry?.name || 'Guest',
            text,
            timestamp: Date.now(),
          };
          for (const p of room.values()) {
            if (p.peerId !== myPeerId) {
              sendJson(p.socket, payload);
            }
          }
        } else if (msg.type === 'rtc:reaction') {
          const emoji = String(msg.emoji ?? '').trim().slice(0, 12);
          if (!emoji) return;
          const payload = {
            type: 'rtc:reaction',
            id: String(msg.id ?? `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`),
            fromPeerId: myPeerId,
            name: myEntry?.name || 'Guest',
            emoji,
          };
          for (const p of room.values()) {
            if (p.peerId !== myPeerId) {
              sendJson(p.socket, payload);
            }
          }
        } else if (msg.type === 'rtc:leave') {
          leaveCurrent();
        }
      } catch {
        // ignore invalid signaling frame
      }
    });

    socket.on('close', leaveCurrent);
    socket.on('error', leaveCurrent);
  });

  server.on('upgrade', (req, socket, head) => {
    const pathname = (req.url ?? '').split('?')[0];
    if (pathname === '/ws') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit('connection', ws, req);
      });
    } else if (pathname === '/rtc') {
      rtcWss.handleUpgrade(req, socket, head, (ws) => {
        rtcWss.emit('connection', ws, req);
      });
    }
  });

  wss.on('connection', (socket) => {
    const send = (data: unknown) => sendJson(socket, data);

    // Send only lightweight connection snapshot on WS open; client hydrates state via GET /api/state
    send({ type: 'connection:update', payload: wa.getConnectionSnapshot() });

    const unsub = wa.subscribe((event) => send(event));

    socket.on('message', (raw) => {
      try {
        const msg = JSON.parse(String(raw)) as { type?: string };
        if (msg.type === 'ping') {
          send({ type: 'pong' });
        } else if (msg.type === 'sync') {
          send({ type: 'connection:update', payload: wa.getConnectionSnapshot() });
        }
      } catch {
        // ignore invalid client frame
      }
    });

    socket.on('close', unsub);
    socket.on('error', unsub);
  });

  if (isProduction) {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/') || req.path === '/ws' || req.path === '/rtc') {
        next();
        return;
      }
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`ChatDesk server listening on http://localhost:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
