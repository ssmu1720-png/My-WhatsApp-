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

export interface AppAppearance {
  preset: ThemePresetId;
  wallpaperId: string;
  customWallpaperUrl: string;
}

const APPEARANCE_KEY = 'chatdesk_appearance_v1';

export const DEFAULT_APPEARANCE: AppAppearance = {
  preset: 'green',
  wallpaperId: 'default',
  customWallpaperUrl: '',
};

export function loadAppearance(): AppAppearance {
  try {
    const raw = window.localStorage.getItem(APPEARANCE_KEY);
    if (!raw) return DEFAULT_APPEARANCE;
    const parsed = JSON.parse(raw) as Partial<AppAppearance>;
    const preset: ThemePresetId =
      parsed.preset && parsed.preset in THEME_PRESETS ? parsed.preset : 'green';
    return {
      preset,
      wallpaperId: typeof parsed.wallpaperId === 'string' ? parsed.wallpaperId : 'default',
      customWallpaperUrl:
        typeof parsed.customWallpaperUrl === 'string' &&
        (parsed.customWallpaperUrl.startsWith('data:image/') ||
          parsed.customWallpaperUrl === '')
          ? parsed.customWallpaperUrl
          : '',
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
}
