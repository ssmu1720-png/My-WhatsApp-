import type { MessageToneId, RingtoneId } from './sounds.ts';

export type ThemePresetId = 'green' | 'blue' | 'violet' | 'gold';

export interface ThemePreset {
  id: ThemePresetId;
  label: string;
  accent: string;
  accentHover: string;
  outBubbleLight: string;
  outBubbleDark: string;
  outTextLight: string;
  outTextDark: string;
  softBgLight: string;
  softBgDark: string;
  badgeText: string;
}

export const THEME_PRESETS: Record<ThemePresetId, ThemePreset> = {
  green: {
    id: 'green',
    label: 'WhatsApp Green',
    accent: '#1daa61',
    accentHover: '#199956',
    outBubbleLight: '#d9fdd3',
    outBubbleDark: '#144d37',
    outTextLight: '#111b21',
    outTextDark: '#e9edef',
    softBgLight: '#e7fce3',
    softBgDark: '#0a332c',
    badgeText: '#008069',
  },
  blue: {
    id: 'blue',
    label: 'Ocean Blue',
    accent: '#1c84ff',
    accentHover: '#1270e0',
    outBubbleLight: '#d6e9ff',
    outBubbleDark: '#1a56a8',
    outTextLight: '#0f172a',
    outTextDark: '#f1f5f9',
    softBgLight: '#e0eeff',
    softBgDark: '#102a4d',
    badgeText: '#1c6ed5',
  },
  violet: {
    id: 'violet',
    label: 'Midnight Violet',
    accent: '#7c5cff',
    accentHover: '#6a47f5',
    outBubbleLight: '#e8e2ff',
    outBubbleDark: '#47309e',
    outTextLight: '#18102e',
    outTextDark: '#f3f0ff',
    softBgLight: '#efeaff',
    softBgDark: '#261a52',
    badgeText: '#6a47f5',
  },
  gold: {
    id: 'gold',
    label: 'Amber Gold',
    accent: '#d9a441',
    accentHover: '#c48f2e',
    outBubbleLight: '#faeec8',
    outBubbleDark: '#6b4b16',
    outTextLight: '#241905',
    outTextDark: '#fff8e8',
    softBgLight: '#fdf4db',
    softBgDark: '#3b290b',
    badgeText: '#9c6b12',
  },
};

export interface WallpaperOption {
  id: string;
  label: string;
  kind: 'default' | 'plain' | 'gradient' | 'custom';
  css?: string;
}

export const WALLPAPER_PRESETS: WallpaperOption[] = [
  { id: 'default', label: 'Classic Doodle', kind: 'default' },
  { id: 'plain', label: 'Clean Solid', kind: 'plain' },
  {
    id: 'midnight',
    label: 'Midnight Dusk',
    kind: 'gradient',
    css: 'linear-gradient(160deg, #0b141a 0%, #162a3d 55%, #0e1e2b 100%)',
  },
  {
    id: 'emerald',
    label: 'Deep Forest',
    kind: 'gradient',
    css: 'linear-gradient(160deg, #0b1b17 0%, #13382e 55%, #0b1514 100%)',
  },
  {
    id: 'sunset',
    label: 'Warm Horizon',
    kind: 'gradient',
    css: 'linear-gradient(160deg, #271722 0%, #572c3c 50%, #241921 100%)',
  },
  {
    id: 'cobalt',
    label: 'Cobalt Mist',
    kind: 'gradient',
    css: 'linear-gradient(160deg, #0e1a2b 0%, #193763 50%, #0d1624 100%)',
  },
];

export type FontFamilyId = 'luxury' | 'sans' | 'mono';
export type FontSizeId = 'compact' | 'normal' | 'large';
export type BubbleStyleId = 'rounded' | 'classic' | 'sharp';
export type DensityId = 'comfortable' | 'compact';

export interface AppAppearance {
  preset: ThemePresetId;
  wallpaperId: string;
  customWallpaperUrl: string;
  fontFamily: FontFamilyId;
  fontSize: FontSizeId;
  bubbleStyle: BubbleStyleId;
  density: DensityId;
  wallpaperDim: number;
  enterToSend: boolean;
  showOnlineBadges: boolean;
  autoDownloadMedia: boolean;
  sendTypingIndicators: boolean;
  desktopNotifications: boolean;
  messageTone: MessageToneId;
  groupTone: MessageToneId;
  ringtone: RingtoneId;
  soundVolume: number;
  sendSound: boolean;
  inAppBanners: boolean;
  autoLockMinutes: number;
  lockedChatJids: string[];
  smartRepliesEnabled: boolean;
  linkPreviewsEnabled: boolean;
}

const APPEARANCE_KEY = 'chatdesk_appearance_v1';

export const DEFAULT_APPEARANCE: AppAppearance = {
  preset: 'green',
  wallpaperId: 'default',
  customWallpaperUrl: '',
  fontFamily: 'luxury',
  fontSize: 'normal',
  bubbleStyle: 'rounded',
  density: 'comfortable',
  wallpaperDim: 48,
  enterToSend: true,
  showOnlineBadges: true,
  autoDownloadMedia: true,
  sendTypingIndicators: true,
  desktopNotifications: false,
  messageTone: 'chime',
  groupTone: 'pop',
  ringtone: 'marimba',
  soundVolume: 70,
  sendSound: true,
  inAppBanners: true,
  autoLockMinutes: 0,
  lockedChatJids: [],
  smartRepliesEnabled: true,
  linkPreviewsEnabled: true,
};

export const FONT_OPTIONS: Array<{ id: FontFamilyId; label: string; sample: string; stack: string }> = [
  {
    id: 'luxury',
    label: 'Playfair Luxury',
    sample: 'Aa',
    stack: '"Playfair Display", Georgia, Cambria, serif',
  },
  {
    id: 'sans',
    label: 'Manrope Sans',
    sample: 'Aa',
    stack: '"Manrope", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  },
  {
    id: 'mono',
    label: 'IBM Editorial',
    sample: 'Aa',
    stack: '"IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace',
  },
];

const FONT_SIZE_PX: Record<FontSizeId, string> = {
  compact: '13.5px',
  normal: '15px',
  large: '16.5px',
};

const BUBBLE_RADIUS_PX: Record<BubbleStyleId, string> = {
  rounded: '16px',
  classic: '10px',
  sharp: '4px',
};

export function loadAppearance(): AppAppearance {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const parsed = JSON.parse(raw) as Partial<AppAppearance>;
    const preset: ThemePresetId =
      parsed.preset && parsed.preset in THEME_PRESETS ? parsed.preset : 'green';
    const fontFamily: FontFamilyId =
      parsed.fontFamily === 'sans' || parsed.fontFamily === 'mono' || parsed.fontFamily === 'luxury'
        ? parsed.fontFamily
        : 'luxury';
    const fontSize: FontSizeId =
      parsed.fontSize === 'compact' || parsed.fontSize === 'large' || parsed.fontSize === 'normal'
        ? parsed.fontSize
        : 'normal';
    const bubbleStyle: BubbleStyleId =
      parsed.bubbleStyle === 'classic' || parsed.bubbleStyle === 'sharp' || parsed.bubbleStyle === 'rounded'
        ? parsed.bubbleStyle
        : 'rounded';
    const density: DensityId =
      parsed.density === 'compact' || parsed.density === 'comfortable'
        ? parsed.density
        : 'comfortable';
    const wallpaperDim =
      typeof parsed.wallpaperDim === 'number' && Number.isFinite(parsed.wallpaperDim)
        ? Math.max(10, Math.min(90, parsed.wallpaperDim))
        : DEFAULT_APPEARANCE.wallpaperDim;

    return {
      preset,
      wallpaperId: typeof parsed.wallpaperId === 'string' ? parsed.wallpaperId : 'default',
      customWallpaperUrl:
        typeof parsed.customWallpaperUrl === 'string' &&
        (parsed.customWallpaperUrl.startsWith('data:image/') ||
          parsed.customWallpaperUrl === '')
          ? parsed.customWallpaperUrl
          : '',
      fontFamily,
      fontSize,
      bubbleStyle,
      density,
      wallpaperDim,
      enterToSend: typeof parsed.enterToSend === 'boolean' ? parsed.enterToSend : true,
      showOnlineBadges:
        typeof parsed.showOnlineBadges === 'boolean' ? parsed.showOnlineBadges : true,
      autoDownloadMedia:
        typeof parsed.autoDownloadMedia === 'boolean' ? parsed.autoDownloadMedia : true,
      sendTypingIndicators:
        typeof parsed.sendTypingIndicators === 'boolean' ? parsed.sendTypingIndicators : true,
      desktopNotifications:
        typeof parsed.desktopNotifications === 'boolean' ? parsed.desktopNotifications : false,
      messageTone:
        parsed.messageTone === 'pop' ||
        parsed.messageTone === 'chime' ||
        parsed.messageTone === 'crystal' ||
        parsed.messageTone === 'aurora' ||
        parsed.messageTone === 'note' ||
        parsed.messageTone === 'none'
          ? parsed.messageTone
          : DEFAULT_APPEARANCE.messageTone,
      groupTone:
        parsed.groupTone === 'pop' ||
        parsed.groupTone === 'chime' ||
        parsed.groupTone === 'crystal' ||
        parsed.groupTone === 'aurora' ||
        parsed.groupTone === 'note' ||
        parsed.groupTone === 'none'
          ? parsed.groupTone
          : DEFAULT_APPEARANCE.groupTone,
      ringtone:
        parsed.ringtone === 'classic' ||
        parsed.ringtone === 'marimba' ||
        parsed.ringtone === 'warm' ||
        parsed.ringtone === 'digital' ||
        parsed.ringtone === 'chime'
          ? parsed.ringtone
          : DEFAULT_APPEARANCE.ringtone,
      soundVolume:
        typeof parsed.soundVolume === 'number' && Number.isFinite(parsed.soundVolume)
          ? Math.max(0, Math.min(100, parsed.soundVolume))
          : DEFAULT_APPEARANCE.soundVolume,
      sendSound: typeof parsed.sendSound === 'boolean' ? parsed.sendSound : true,
      inAppBanners: typeof parsed.inAppBanners === 'boolean' ? parsed.inAppBanners : true,
      autoLockMinutes:
        typeof parsed.autoLockMinutes === 'number' &&
        [0, 1, 5, 15, 30].includes(parsed.autoLockMinutes)
          ? parsed.autoLockMinutes
          : 0,
      lockedChatJids: Array.isArray(parsed.lockedChatJids)
        ? parsed.lockedChatJids.filter((j): j is string => typeof j === 'string').slice(0, 200)
        : [],
      smartRepliesEnabled:
        typeof parsed.smartRepliesEnabled === 'boolean' ? parsed.smartRepliesEnabled : true,
      linkPreviewsEnabled:
        typeof parsed.linkPreviewsEnabled === 'boolean' ? parsed.linkPreviewsEnabled : true,
    };
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function saveAppearance(next: AppAppearance): void {
  try {
    window.localStorage.setItem(APPEARANCE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  applyAppearanceVars(next);
}

export function applyAppearanceVars(appearance: AppAppearance): void {
  const p = THEME_PRESETS[appearance.preset] || THEME_PRESETS.green;
  const font = FONT_OPTIONS.find((f) => f.id === appearance.fontFamily) ?? FONT_OPTIONS[0];
  const root = document.documentElement;
  root.style.setProperty('--wa-accent', p.accent);
  root.style.setProperty('--wa-accent-hover', p.accentHover);
  root.style.setProperty('--wa-out-bg-light', p.outBubbleLight);
  root.style.setProperty('--wa-out-bg-dark', p.outBubbleDark);
  root.style.setProperty('--wa-out-fg-light', p.outTextLight);
  root.style.setProperty('--wa-out-fg-dark', p.outTextDark);
  root.style.setProperty('--wa-soft-bg-light', p.softBgLight);
  root.style.setProperty('--wa-soft-bg-dark', p.softBgDark);
  root.style.setProperty('--wa-badge-fg', p.badgeText);
  root.style.setProperty('--wa-app-font', font.stack);
  root.style.setProperty('--wa-font-scale', FONT_SIZE_PX[appearance.fontSize] ?? '15px');
  root.style.setProperty('--wa-bubble-radius', BUBBLE_RADIUS_PX[appearance.bubbleStyle] ?? '16px');
  const dim = Math.max(0.1, Math.min(0.9, appearance.wallpaperDim / 100));
  root.style.setProperty('--wa-wallpaper-dim-light', String(Math.min(0.92, dim + 0.08)));
  root.style.setProperty('--wa-wallpaper-dim-dark', String(dim));
}
