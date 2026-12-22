const DRAFTS_KEY = 'chatdesk_drafts_v1';

export type DraftMap = Record<string, string>;

export function loadDrafts(): DraftMap {
  try {
    const raw = window.localStorage.getItem(DRAFTS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: DraftMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.length > 0) out[k] = v.slice(0, 4000);
    }
    return out;
  } catch {
    return {};
  }
}

export function persistDrafts(drafts: DraftMap): void {
  try {
    const clean: DraftMap = {};
    for (const [k, v] of Object.entries(drafts)) {
      if (v && v.trim().length > 0) clean[k] = v.slice(0, 4000);
    }
    window.localStorage.setItem(DRAFTS_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage quota errors
  }
}

export function getDraft(chatJid: string): string {
  const map = loadDrafts();
  return map[chatJid] ?? '';
}

export function saveDraft(chatJid: string, text: string): DraftMap {
  const map = loadDrafts();
  if (text.trim().length > 0) {
    map[chatJid] = text.slice(0, 4000);
  } else {
    delete map[chatJid];
  }
  persistDrafts(map);
  return map;
}

export function clearDraft(chatJid: string): DraftMap {
  const map = loadDrafts();
  delete map[chatJid];
  persistDrafts(map);
  return map;
}
