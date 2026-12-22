import {
  CircleDashed,
  MessageSquare,
  Moon,
  Phone,
  Settings,
  Sun,
  Users,
} from 'lucide-react';
import type { MeProfile } from '../../shared/types.ts';
import { Avatar } from './Avatar.tsx';

export type NavTab = 'chats' | 'contacts' | 'status' | 'channels' | 'calls' | 'settings';

interface NavRailProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  unreadTotal: number;
  unviewedStatuses: number;
  darkMode: boolean;
  onToggleTheme: () => void;
  me: MeProfile | null;
  onOpenProfile: () => void;
  hideMobileBar?: boolean;
}

const ITEMS: Array<{ id: NavTab; label: string; icon: typeof MessageSquare }> = [
  { id: 'chats', label: 'Chats', icon: MessageSquare },
  { id: 'contacts', label: 'Contacts', icon: Users },
  { id: 'status', label: 'Updates', icon: CircleDashed },
  { id: 'calls', label: 'Calls', icon: Phone },
];

export function NavRail({
  activeTab,
  onSelectTab,
  unreadTotal,
  unviewedStatuses,
  darkMode,
  onToggleTheme,
  me,
  onOpenProfile,
  hideMobileBar = false,
}: NavRailProps) {
  return (
    <>
      {/* Desktop vertical navigation rail */}
      <aside
        className="hidden md:flex h-full w-[64px] shrink-0 flex-col items-center justify-between border-r border-[#e9edef] dark:border-[#222e35] bg-[#f0f2f5] dark:bg-[#202c33] py-3"
        aria-label="Primary navigation"
      >
        <div className="flex flex-col items-center gap-1.5">
          {ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const badge =
              item.id === 'chats'
                ? unreadTotal
                : item.id === 'status'
                  ? unviewedStatuses
                  : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                title={item.label}
                aria-label={item.label}
                aria-current={active ? 'page' : undefined}
                className={`relative flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
                  active
                    ? 'bg-[var(--wa-soft-bg-light)] dark:bg-[var(--wa-soft-bg-dark)] text-[var(--wa-badge-fg)] dark:text-[var(--wa-accent)]'
                    : 'text-[#54656f] dark:text-[#aebac1] hover:bg-black/5 dark:hover:bg-white/5'
                }`}
              >
                <Icon size={21} strokeWidth={active ? 2.2 : 1.75} />
                {badge > 0 && (
                  <span className="absolute -right-1 -top-0.5 flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-[var(--wa-accent)] px-1 text-[10px] font-bold tabular-nums text-white ring-2 ring-[#f0f2f5] dark:ring-[#202c33]">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleTheme}
            title={darkMode ? 'Light theme' : 'Dark theme'}
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
            className="flex h-10 w-10 items-center justify-center rounded-full text-[#54656f] dark:text-[#aebac1] hover:bg-black/5 dark:hover:bg-white/5 transition-colors"
          >
            {darkMode ? <Sun size={20} strokeWidth={1.75} /> : <Moon size={20} strokeWidth={1.75} />}
          </button>

          <button
            type="button"
            onClick={() => onSelectTab('settings')}
            title="Settings"
            aria-label="Settings"
            className={`flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
              activeTab === 'settings'
                ? 'bg-[var(--wa-soft-bg-light)] dark:bg-[var(--wa-soft-bg-dark)] text-[var(--wa-badge-fg)] dark:text-[var(--wa-accent)]'
                : 'text-[#54656f] dark:text-[#aebac1] hover:bg-black/5 dark:hover:bg-white/5'
            }`}
          >
            <Settings size={20} strokeWidth={activeTab === 'settings' ? 2.2 : 1.75} />
          </button>

          <button
            type="button"
            onClick={onOpenProfile}
            title={me?.name || 'Profile'}
            aria-label="Open profile"
            className="mt-1.5 rounded-full ring-2 ring-transparent hover:ring-[var(--wa-accent)]/60 transition-all"
          >
            <Avatar jid={me?.jid || 'me'} name={me?.name || 'You'} url={me?.avatarUrl} size="sm" className="!h-9 !w-9" />
          </button>
        </div>
      </aside>

      {/* Mobile bottom tab bar matching modern WhatsApp mobile (hidden inside active chat so composer is never covered) */}
      {!hideMobileBar && (
      <nav
        className="flex md:hidden fixed bottom-0 left-0 right-0 z-30 h-[62px] items-center justify-around border-t border-[#e9edef] dark:border-[#222e35] bg-white dark:bg-[#111b21] pb-safe"
        aria-label="Mobile navigation"
      >
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const badge =
            item.id === 'chats'
              ? unreadTotal
              : item.id === 'status'
                ? unviewedStatuses
                : 0;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              className="relative flex flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium transition-colors"
            >
              <span
                className={`relative flex h-7 w-14 items-center justify-center rounded-full transition-colors ${
                  active
                    ? 'bg-[var(--wa-soft-bg-light)] dark:bg-[var(--wa-soft-bg-dark)] text-[var(--wa-badge-fg)] dark:text-[var(--wa-accent)]'
                    : 'text-[#54656f] dark:text-[#aebac1]'
                }`}
              >
                <Icon size={20} strokeWidth={active ? 2.2 : 1.75} />
                {badge > 0 && (
                  <span className="absolute right-2 -top-0.5 flex min-w-[16px] h-[16px] items-center justify-center rounded-full bg-[var(--wa-accent)] px-1 text-[9.5px] font-bold tabular-nums text-white">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
              </span>
              <span
                className={
                  active
                    ? 'font-semibold text-[#111b21] dark:text-[#e9edef]'
                    : 'text-[#54656f] dark:text-[#8696a0]'
                }
              >
                {item.label}
              </span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => onSelectTab('settings')}
          className="flex flex-col items-center justify-center gap-0.5 px-2 py-1 text-[11px] font-medium transition-colors"
        >
          <span
            className={`flex h-7 w-14 items-center justify-center rounded-full transition-colors ${
              activeTab === 'settings'
                ? 'bg-[var(--wa-soft-bg-light)] dark:bg-[var(--wa-soft-bg-dark)] text-[var(--wa-badge-fg)] dark:text-[var(--wa-accent)]'
                : 'text-[#54656f] dark:text-[#aebac1]'
            }`}
          >
            <Settings size={20} strokeWidth={activeTab === 'settings' ? 2.2 : 1.75} />
          </span>
          <span
            className={
              activeTab === 'settings'
                ? 'font-semibold text-[#111b21] dark:text-[#e9edef]'
                : 'text-[#54656f] dark:text-[#8696a0]'
            }
          >
            Settings
          </span>
        </button>
      </nav>
      )}
    </>
  );
}
