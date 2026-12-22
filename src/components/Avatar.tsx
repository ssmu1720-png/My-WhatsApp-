import { memo, useEffect, useRef, useState } from 'react';
import { Radio, Users } from 'lucide-react';
import { avatarColorFor, getInitials, isSafeUrl } from '../lib/format.ts';

interface AvatarProps {
  jid: string;
  name: string;
  url?: string;
  isGroup?: boolean;
  isNewsletter?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  lazyFetch?: boolean;
  isOnline?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-7 w-7 text-[11px]',
  sm: 'h-10 w-10 text-xs',
  md: 'h-[49px] w-[49px] text-[15px]',
  lg: 'h-14 w-14 text-base',
  xl: 'h-28 w-28 text-3xl',
};

const ICON_SIZES: Record<NonNullable<AvatarProps['size']>, number> = {
  xs: 13,
  sm: 16,
  md: 19,
  lg: 24,
  xl: 44,
};

const ONLINE_DOT_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'h-2 w-2 right-0 bottom-0 ring-[1.5px]',
  sm: 'h-2.5 w-2.5 right-0 bottom-0 ring-2',
  md: 'h-3 w-3 right-0.5 bottom-0.5 ring-2',
  lg: 'h-3.5 w-3.5 right-0.5 bottom-0.5 ring-2',
  xl: 'h-5 w-5 right-1.5 bottom-1.5 ring-[3px]',
};

const resolvedAvatarMemo = new Map<string, string | null>();
const inFlightAvatars = new Map<string, Promise<string | null>>();

// Limit concurrent avatar fetches so opening the chat list never floods the server or browser
const MAX_CONCURRENT_AVATARS = 4;
let activeAvatarFetches = 0;
const avatarQueue: Array<() => void> = [];

function scheduleAvatarFetch(jid: string): Promise<string | null> {
  if (resolvedAvatarMemo.has(jid)) {
    return Promise.resolve(resolvedAvatarMemo.get(jid) ?? null);
  }
  const existing = inFlightAvatars.get(jid);
  if (existing) return existing;

  const promise = new Promise<string | null>((resolve) => {
    const run = () => {
      activeAvatarFetches += 1;
      fetch(`/api/avatar/${encodeURIComponent(jid)}`)
        .then((r) => (r.ok ? r.json() : { url: null }))
        .then((d: { url?: string | null }) => {
          const safe = d.url && isSafeUrl(d.url) ? d.url : null;
          resolvedAvatarMemo.set(jid, safe);
          resolve(safe);
        })
        .catch(() => {
          resolvedAvatarMemo.set(jid, null);
          resolve(null);
        })
        .finally(() => {
          activeAvatarFetches -= 1;
          inFlightAvatars.delete(jid);
          const next = avatarQueue.shift();
          if (next) next();
        });
    };

    if (activeAvatarFetches < MAX_CONCURRENT_AVATARS) {
      run();
    } else {
      avatarQueue.push(run);
    }
  });

  inFlightAvatars.set(jid, promise);
  return promise;
}

export const Avatar = memo(function Avatar({
  jid,
  name,
  url,
  isGroup,
  isNewsletter,
  size = 'md',
  lazyFetch = false,
  isOnline = false,
  className = '',
}: AvatarProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [fetchedUrl, setFetchedUrl] = useState<string | null>(() => {
    if (url && isSafeUrl(url)) return url;
    return resolvedAvatarMemo.get(jid) ?? null;
  });
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    if (url && isSafeUrl(url)) {
      setFetchedUrl(url);
      setBroken(false);
      return;
    }
    if (!lazyFetch || !jid || jid.endsWith('@broadcast') || jid === 'me') return;
    if (resolvedAvatarMemo.has(jid)) {
      setFetchedUrl(resolvedAvatarMemo.get(jid) ?? null);
      return;
    }

    let cancelled = false;
    let observer: IntersectionObserver | null = null;

    const triggerFetch = () => {
      void scheduleAvatarFetch(jid).then((safe) => {
        if (!cancelled && safe) {
          setFetchedUrl(safe);
          setBroken(false);
        }
      });
    };

    const el = containerRef.current;
    if (typeof IntersectionObserver !== 'undefined' && el) {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) {
            observer?.disconnect();
            observer = null;
            triggerFetch();
          }
        },
        { rootMargin: '180px' }
      );
      observer.observe(el);
    } else {
      triggerFetch();
    }

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [jid, url, lazyFetch]);

  const showImage = Boolean(fetchedUrl && !broken && isSafeUrl(fetchedUrl));
  const bg = avatarColorFor(jid || name);

  return (
    <div ref={containerRef} className={`relative inline-flex shrink-0 ${className}`}>
      <div
        className={`overflow-hidden rounded-full flex items-center justify-center font-semibold text-white select-none ${SIZE_CLASSES[size]}`}
        style={{ backgroundColor: showImage ? undefined : bg }}
        aria-hidden="true"
      >
        {showImage ? (
          <img
            src={fetchedUrl!}
            alt={name}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover"
            onError={() => setBroken(true)}
          />
        ) : isNewsletter ? (
          <Radio size={ICON_SIZES[size]} strokeWidth={2} />
        ) : isGroup ? (
          <Users size={ICON_SIZES[size]} strokeWidth={2} />
        ) : (
          <span>{getInitials(name || jid)}</span>
        )}
      </div>
      {isOnline && !isGroup && !isNewsletter && (
        <span
          className={`pointer-events-none absolute rounded-full bg-[#22c55e] ring-white dark:ring-[#111b21] shadow-sm ${ONLINE_DOT_CLASSES[size]}`}
          title="Online"
          aria-label="Online"
        />
      )}
    </div>
  );
});
