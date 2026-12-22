import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  KeyRound,
  Loader2,
  Lock,
  MessageSquare,
  Moon,
  QrCode,
  RefreshCw,
  Smartphone,
  Sun,
} from 'lucide-react';
import type { ConnectionSnapshot } from '../../shared/types.ts';
import { formatPairingCode } from '../lib/format.ts';

interface LoginScreenProps {
  connection: ConnectionSnapshot;
  darkMode: boolean;
  onToggleTheme: () => void;
  onConnect: (forceNewQr?: boolean) => Promise<ConnectionSnapshot>;
  onRequestPairingCode: (phone: string) => Promise<{ code: string; phone: string }>;
  onReset: () => Promise<void>;
  cachedChatsCount: number;
  onViewCached?: () => void;
}

export function LoginScreen({
  connection,
  darkMode,
  onToggleTheme,
  onConnect,
  onRequestPairingCode,
  onReset,
  cachedChatsCount,
  onViewCached,
}: LoginScreenProps) {
  const [mode, setMode] = useState<'qr' | 'phone'>('qr');
  const [phoneInput, setPhoneInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const handleStartQr = async (force = false) => {
    setLocalError(null);
    setSubmitting(true);
    try {
      await onConnect(force);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to start connection.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePairSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);
    const cleaned = phoneInput.replace(/\D/g, '');
    if (cleaned.length < 7 || cleaned.length > 15) {
      setLocalError('Include your country code and phone number (7–15 digits).');
      return;
    }
    setSubmitting(true);
    try {
      await onRequestPairingCode(cleaned);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Could not generate pairing code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopyCode = async () => {
    if (!connection.pairingCode) return;
    try {
      await navigator.clipboard.writeText(connection.pairingCode.replace(/-/g, ''));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  };

  const errorText = localError || connection.errorMessage;
  const formattedCode = connection.pairingCode ? formatPairingCode(connection.pairingCode) : null;

  return (
    <div className="relative h-dvh w-screen overflow-y-auto bg-[#f0f2f5] dark:bg-[#0b141a] text-[#111b21] dark:text-[#e9edef] transition-colors">
      {/* Authentic subtle WhatsApp top emerald band */}
      <div className="h-44 w-full bg-[#008069] dark:bg-[#111b21] border-b border-transparent dark:border-[#222e35]">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-6 pt-7">
          <div className="flex items-center gap-3 text-white">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">
              <MessageSquare size={21} strokeWidth={2.2} />
            </div>
            <span className="text-lg font-semibold tracking-tight whitespace-nowrap">ChatDesk</span>
          </div>

          <button
            type="button"
            onClick={onToggleTheme}
            className="flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-white/90 hover:bg-white/10 transition-colors whitespace-nowrap shrink-0"
            aria-label={darkMode ? 'Switch to light theme' : 'Switch to dark theme'}
          >
            {darkMode ? <Sun size={15} /> : <Moon size={15} />}
            <span>{darkMode ? 'Light mode' : 'Dark mode'}</span>
          </button>
        </div>
      </div>

      {/* Main linking card */}
      <div className="mx-auto -mt-24 max-w-5xl px-4 pb-12 sm:px-6">
        <div className="overflow-hidden rounded-xl bg-white dark:bg-[#111b21] border border-[#e9edef] dark:border-[#222e35] shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] items-stretch">
            {/* Left column: instructions & method switch */}
            <div className="flex flex-col justify-between p-7 sm:p-10">
              <div>
                <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-[#111b21] dark:text-[#e9edef] [text-wrap:balance]">
                  Link WhatsApp directly in this browser
                </h1>
                <p className="mt-3 text-sm sm:text-[15px] leading-relaxed text-[#54656f] dark:text-[#8696a0] max-w-md">
                  Connect your account directly through Casper-Tech Baileys. Messages, groups, media, polls, and updates open right here with no redirects.
                </p>

                {/* Interactive segmented control */}
                <div className="mt-7 inline-flex items-center gap-1 rounded-lg bg-[#f0f2f5] dark:bg-[#202c33] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setMode('qr');
                      setLocalError(null);
                    }}
                    className={`flex items-center gap-2 rounded-md px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      mode === 'qr'
                        ? 'bg-white dark:bg-[#111b21] text-[#111b21] dark:text-[#e9edef] shadow-xs'
                        : 'text-[#54656f] dark:text-[#8696a0] hover:text-[#111b21] dark:hover:text-[#e9edef]'
                    }`}
                  >
                    <QrCode size={14} />
                    <span>Scan QR Code</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMode('phone');
                      setLocalError(null);
                    }}
                    className={`flex items-center gap-2 rounded-md px-4 py-2 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      mode === 'phone'
                        ? 'bg-white dark:bg-[#111b21] text-[#111b21] dark:text-[#e9edef] shadow-xs'
                        : 'text-[#54656f] dark:text-[#8696a0] hover:text-[#111b21] dark:hover:text-[#e9edef]'
                    }`}
                  >
                    <KeyRound size={14} />
                    <span>Link with Phone</span>
                  </button>
                </div>

                {/* Step instructions */}
                {mode === 'qr' ? (
                  <ol className="mt-7 space-y-3.5 text-sm text-[#3b4a54] dark:text-[#aebac1]">
                    <li className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#202c33] text-xs font-semibold tabular-nums text-[#008069] dark:text-[#00a884]">
                        1
                      </span>
                      <span>Open WhatsApp on your phone</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#202c33] text-xs font-semibold tabular-nums text-[#008069] dark:text-[#00a884]">
                        2
                      </span>
                      <span>
                        Tap <strong className="font-semibold text-[#111b21] dark:text-[#e9edef]">Menu</strong> on Android or{' '}
                        <strong className="font-semibold text-[#111b21] dark:text-[#e9edef]">Settings</strong> on iPhone
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#202c33] text-xs font-semibold tabular-nums text-[#008069] dark:text-[#00a884]">
                        3
                      </span>
                      <span>
                        Select <strong className="font-semibold text-[#111b21] dark:text-[#e9edef]">Linked devices</strong> and tap{' '}
                        <strong className="font-semibold text-[#111b21] dark:text-[#e9edef]">Link a device</strong>
                      </span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#202c33] text-xs font-semibold tabular-nums text-[#008069] dark:text-[#00a884]">
                        4
                      </span>
                      <span>Point your camera at the QR code on the right</span>
                    </li>
                  </ol>
                ) : (
                  <ol className="mt-7 space-y-3.5 text-sm text-[#3b4a54] dark:text-[#aebac1]">
                    <li className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#202c33] text-xs font-semibold tabular-nums text-[#008069] dark:text-[#00a884]">
                        1
                      </span>
                      <span>Enter your phone number with country code (for example, 254712345678)</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#202c33] text-xs font-semibold tabular-nums text-[#008069] dark:text-[#00a884]">
                        2
                      </span>
                      <span>Open WhatsApp on your phone, then Linked devices → Link a device</span>
                    </li>
                    <li className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#f0f2f5] dark:bg-[#202c33] text-xs font-semibold tabular-nums text-[#008069] dark:text-[#00a884]">
                        3
                      </span>
                      <span>Tap <strong className="font-semibold text-[#111b21] dark:text-[#e9edef]">Link with phone number instead</strong> and enter the 8-character code</span>
                    </li>
                  </ol>
                )}

                {errorText && (
                  <div className="mt-6 rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/30 px-4 py-3 text-xs text-red-700 dark:text-red-300">
                    {errorText}
                  </div>
                )}
              </div>

              <div className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-[#e9edef] dark:border-[#222e35] pt-5 text-xs text-[#667781] dark:text-[#8696a0]">
                <span className="flex items-center gap-1.5">
                  <Lock size={13} />
                  <span>End-to-end encrypted session stored locally</span>
                </span>
                {cachedChatsCount > 0 && onViewCached && (
                  <button
                    type="button"
                    onClick={onViewCached}
                    className="font-medium text-[#008069] dark:text-[#00a884] hover:underline whitespace-nowrap"
                  >
                    Open {cachedChatsCount} cached chats
                  </button>
                )}
              </div>
            </div>

            {/* Right column: live QR code or phone pairing form */}
            <div className="flex flex-col items-center justify-center border-t lg:border-t-0 lg:border-l border-[#e9edef] dark:border-[#222e35] bg-[#f7f8fa] dark:bg-[#162127] p-8 sm:p-10">
              {mode === 'qr' ? (
                <div className="flex flex-col items-center text-center w-full max-w-xs">
                  <div className="relative flex h-64 w-64 items-center justify-center overflow-hidden rounded-xl bg-white border border-[#e9edef] dark:border-[#2a3942] shadow-xs p-3">
                    {connection.qrDataUrl ? (
                      <img
                        src={connection.qrDataUrl}
                        alt="WhatsApp linking QR code"
                        className="h-full w-full object-contain"
                      />
                    ) : connection.status === 'connecting' || submitting ? (
                      <div className="flex flex-col items-center gap-3 text-[#54656f]">
                        <Loader2 size={28} className="animate-spin text-[#008069]" />
                        <span className="text-xs font-medium">Generating live QR code…</span>
                      </div>
                    ) : (
                      <div className="flex flex-col items-center gap-3 px-4 text-[#54656f]">
                        <QrCode size={44} className="text-[#8696a0]" strokeWidth={1.5} />
                        <span className="text-xs leading-relaxed">
                          Click below to open a real WhatsApp socket and generate your QR code.
                        </span>
                      </div>
                    )}
                  </div>

                  <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleStartQr(Boolean(connection.qrDataUrl))}
                      disabled={submitting || connection.status === 'connecting'}
                      className="inline-flex items-center gap-2 rounded-lg bg-[#008069] hover:bg-[#006b58] dark:bg-[#00a884] dark:hover:bg-[#029676] px-5 py-2.5 text-sm font-medium text-white transition-colors disabled:opacity-60 whitespace-nowrap"
                    >
                      {submitting || connection.status === 'connecting' ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <RefreshCw size={15} />
                      )}
                      <span>{connection.qrDataUrl ? 'Refresh QR Code' : 'Generate QR Code'}</span>
                    </button>

                    {(connection.status === 'logged_out' || connection.status === 'error') && (
                      <button
                        type="button"
                        onClick={() => void onReset()}
                        className="rounded-lg border border-[#d1d7db] dark:border-[#374248] px-4 py-2.5 text-sm font-medium text-[#3b4a54] dark:text-[#e9edef] hover:bg-[#e9edef]/60 dark:hover:bg-[#202c33] transition-colors whitespace-nowrap"
                      >
                        Reset
                      </button>
                    )}
                  </div>

                  <p className="mt-4 text-xs text-[#667781] dark:text-[#8696a0]">
                    QR refreshes automatically while waiting for your scan.
                  </p>
                </div>
              ) : (
                <div className="w-full max-w-xs">
                  <div className="flex flex-col items-center text-center mb-6">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-[#008069]/10 dark:bg-[#00a884]/15 text-[#008069] dark:text-[#00a884]">
                      <Smartphone size={22} />
                    </div>
                    <h2 className="mt-3 text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
                      Pair with phone number
                    </h2>
                    <p className="mt-1 text-xs text-[#667781] dark:text-[#8696a0]">
                      Receive an 8-character code from WhatsApp.
                    </p>
                  </div>

                  <form onSubmit={(e) => void handlePairSubmit(e)} className="space-y-4">
                    <div>
                      <label
                        htmlFor="wa-pair-phone"
                        className="block text-xs font-medium text-[#3b4a54] dark:text-[#aebac1] mb-1.5"
                      >
                        Phone number with country code
                      </label>
                      <input
                        id="wa-pair-phone"
                        type="tel"
                        inputMode="numeric"
                        value={phoneInput}
                        onChange={(e) => setPhoneInput(e.target.value)}
                        placeholder="e.g. 254712345678"
                        className="w-full rounded-lg border border-[#d1d7db] dark:border-[#374248] bg-white dark:bg-[#202c33] px-3.5 py-2.5 text-sm font-mono tabular-nums text-[#111b21] dark:text-[#e9edef] placeholder:text-[#8696a0] focus:border-[#008069] dark:focus:border-[#00a884] focus:outline-none"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#008069] hover:bg-[#006b58] dark:bg-[#00a884] dark:hover:bg-[#029676] px-4 py-2.5 text-sm font-medium text-white transition-colors disabled:opacity-60"
                    >
                      {submitting && <Loader2 size={15} className="animate-spin" />}
                      <span>Get Pairing Code</span>
                    </button>
                  </form>

                  {formattedCode && (
                    <div className="mt-6 rounded-xl border border-[#e9edef] dark:border-[#2a3942] bg-white dark:bg-[#111b21] p-5 text-center">
                      <p className="text-xs text-[#667781] dark:text-[#8696a0]">
                        Enter on {connection.pairingPhone || 'your phone'}
                      </p>
                      <div className="mt-2 font-mono text-2xl font-semibold tracking-[0.18em] tabular-nums text-[#111b21] dark:text-[#e9edef]">
                        {formattedCode}
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopyCode()}
                        className="mt-3 inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-[#008069] dark:text-[#00a884] hover:bg-[#008069]/10 dark:hover:bg-[#00a884]/10 transition-colors"
                      >
                        {copied ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copied ? 'Copied' : 'Copy code'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
