import dns from 'node:dns/promises';
import net from 'node:net';
import type { LinkPreviewData } from '../shared/types.ts';

const FETCH_TIMEOUT_MS = 5000;
const MAX_BODY_BYTES = 512 * 1024;
const MAX_REDIRECTS = 3;
const MAX_CACHE_ENTRIES = 200;
const CACHE_TTL_MS = 1000 * 60 * 60 * 6; // 6 hours

interface CacheEntry {
  data: LinkPreviewData;
  fetchedAt: number;
}

const previewCache = new Map<string, CacheEntry>();

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // carrier-grade NAT
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIp(ip: string): boolean {
  const clean = ip.trim().toLowerCase();
  const ver = net.isIP(clean);
  if (ver === 4) return isPrivateIpv4(clean);
  if (ver === 6) {
    if (clean === '::' || clean === '::1') return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateIpv4(clean.slice(7));
    }
    if (clean.startsWith('fc') || clean.startsWith('fd')) return true; // ULA
    if (clean.startsWith('fe8') || clean.startsWith('fe9') || clean.startsWith('fea') || clean.startsWith('feb')) {
      return true; // link-local
    }
    if (clean.startsWith('ff')) return true; // multicast
    return false;
  }
  return true;
}

async function assertPublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only http and https URLs are supported.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not supported.');
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Private or local addresses cannot be previewed.');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('Private or local addresses cannot be previewed.');
    }
    return parsed;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error('Could not resolve host.');
  }
  if (!addresses || addresses.length === 0) {
    throw new Error('Could not resolve host.');
  }
  for (const entry of addresses) {
    if (isPrivateIp(entry.address)) {
      throw new Error('Private or local addresses cannot be previewed.');
    }
  }
  return parsed;
}

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMeta(html: string, keys: string[]): string | undefined {
  for (const key of keys) {
    const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re1 = new RegExp(
      `<meta[^>]+(?:property|name)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
      'i'
    );
    const m1 = re1.exec(html);
    if (m1?.[1]) return decodeHtmlEntities(m1[1]);

    const re2 = new RegExp(
      `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${escaped}["'][^>]*>`,
      'i'
    );
    const m2 = re2.exec(html);
    if (m2?.[1]) return decodeHtmlEntities(m2[1]);
  }
  return undefined;
}

function extractTitle(html: string): string | undefined {
  const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (m?.[1]) return decodeHtmlEntities(m[1]).slice(0, 160);
  return undefined;
}

function safeResolveImageUrl(raw: string | undefined, base: URL): string | undefined {
  if (!raw) return undefined;
  try {
    const resolved = new URL(raw, base);
    if (resolved.protocol === 'https:' || resolved.protocol === 'http:') {
      return resolved.toString();
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function readLimitedText(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_BODY_BYTES) {
          chunks.push(value.subarray(0, Math.max(0, value.byteLength - (total - MAX_BODY_BYTES))));
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
  const merged = Buffer.concat(chunks.map((c) => Buffer.from(c)));
  return merged.toString('utf8');
}

function cachePut(key: string, data: LinkPreviewData): void {
  if (previewCache.has(key)) previewCache.delete(key);
  previewCache.set(key, { data, fetchedAt: Date.now() });
  if (previewCache.size > MAX_CACHE_ENTRIES) {
    const firstKey = previewCache.keys().next().value;
    if (firstKey) previewCache.delete(firstKey);
  }
}

export async function fetchLinkPreview(rawUrl: string): Promise<LinkPreviewData> {
  let targetUrl = await assertPublicUrl(rawUrl);
  const cacheKey = targetUrl.toString();
  const cached = previewCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS) {
    return cached.data;
  }

  let res: Response | null = null;
  let currentUrl = targetUrl;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    try {
      res = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'ChatDeskLinkPreview/1.0',
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.1',
        },
      });
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location) break;
      const nextRaw = new URL(location, currentUrl).toString();
      currentUrl = await assertPublicUrl(nextRaw);
      continue;
    }
    break;
  }

  if (!res || !res.ok) {
    throw new Error('Preview unavailable for this link.');
  }

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/html') && !contentType.includes('application/xhtml+xml')) {
    const fallback: LinkPreviewData = {
      url: currentUrl.toString(),
      title: currentUrl.hostname.replace(/^www\./, ''),
      domain: currentUrl.hostname.replace(/^www\./, ''),
    };
    cachePut(cacheKey, fallback);
    return fallback;
  }

  const html = await readLimitedText(res);
  const domain = currentUrl.hostname.replace(/^www\./, '');
  const title =
    extractMeta(html, ['og:title', 'twitter:title']) ||
    extractTitle(html) ||
    domain;
  const description = extractMeta(html, ['og:description', 'twitter:description', 'description']);
  const siteName = extractMeta(html, ['og:site_name']) || domain;
  const image = safeResolveImageUrl(
    extractMeta(html, ['og:image', 'twitter:image', 'twitter:image:src']),
    currentUrl
  );

  const preview: LinkPreviewData = {
    url: currentUrl.toString(),
    title: title.slice(0, 140),
    description: description ? description.slice(0, 240) : undefined,
    image,
    siteName: siteName.slice(0, 60),
    domain,
  };
  cachePut(cacheKey, preview);
  return preview;
}
