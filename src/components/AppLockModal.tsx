import { useEffect, useState } from 'react';
import { Delete, Lock, ShieldCheck, X } from 'lucide-react';

export function AppLockScreen({
  title = 'ChatDesk is locked',
  subtitle = 'Enter your passcode to continue',
  onVerify,
  onCancel,
}: {
  title?: string;
  subtitle?: string;
  onVerify: (pin: string) => Promise<boolean>;
  onCancel?: () => void;
}) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const submitPin = async (candidate: string) => {
    if (candidate.length < 4 || checking) return;
    setChecking(true);
    setError(null);
    try {
      const ok = await onVerify(candidate);
      if (!ok) {
        setError('Incorrect passcode. Please try again.');
        setPin('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect passcode.');
      setPin('');
    } finally {
      setChecking(false);
    }
  };

  const pressDigit = (d: string) => {
    if (pin.length >= 6 || checking) return;
    const next = pin + d;
    setPin(next);
    setError(null);
  };

  const backspace = () => {
    if (checking) return;
    setPin((p) => p.slice(0, -1));
    setError(null);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        pressDigit(e.key);
      } else if (e.key === 'Backspace') {
        backspace();
      } else if (e.key === 'Enter' && pin.length >= 4) {
        void submitPin(pin);
      } else if (e.key === 'Escape' && onCancel) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#0b141a]/88 backdrop-blur-xl px-4">
      <div className="relative w-full max-w-[340px] rounded-3xl border border-white/10 bg-[#111b21]/95 p-7 text-center shadow-2xl">
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="absolute right-4 top-4 rounded-full p-2 text-[#8696a0] hover:bg-white/10 hover:text-white"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        )}

        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--wa-accent)]/15 text-[var(--wa-accent)]">
          <Lock className="h-7 w-7" />
        </div>
        <h2 className="mt-4 text-xl font-semibold text-[#e9edef]">{title}</h2>
        <p className="mt-1 text-xs text-[#8696a0]">{subtitle}</p>

        <div className="mt-6 flex items-center justify-center gap-3">
          {[0, 1, 2, 3, 4, 5].map((idx) => (
            <span
              key={idx}
              className={`h-3.5 w-3.5 rounded-full transition-all duration-150 ${
                idx < pin.length
                  ? 'scale-110 bg-[var(--wa-accent)]'
                  : idx < 4
                    ? 'border border-[#54656f] bg-transparent'
                    : 'border border-[#3b4a54]/60 bg-transparent opacity-50'
              }`}
            />
          ))}
        </div>

        <div className="mt-3 min-h-[18px] text-xs text-[#f15c6d]">{error ?? ''}</div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => pressDigit(digit)}
              className="h-14 rounded-2xl bg-[#202c33] text-xl font-semibold text-[#e9edef] transition hover:bg-[#2a3942] active:scale-95"
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={backspace}
            className="flex h-14 items-center justify-center rounded-2xl bg-[#202c33]/60 text-[#aebac1] transition hover:bg-[#2a3942] active:scale-95"
            aria-label="Backspace"
          >
            <Delete className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={() => pressDigit('0')}
            className="h-14 rounded-2xl bg-[#202c33] text-xl font-semibold text-[#e9edef] transition hover:bg-[#2a3942] active:scale-95"
          >
            0
          </button>
          <button
            type="button"
            disabled={pin.length < 4 || checking}
            onClick={() => void submitPin(pin)}
            className="flex h-14 items-center justify-center rounded-2xl bg-[var(--wa-accent)] text-sm font-semibold text-white transition hover:bg-[var(--wa-accent-hover)] disabled:opacity-40 active:scale-95"
          >
            {checking ? '…' : 'OK'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function PinSetupModal({
  enabled,
  autoLockMinutes,
  onChangeAutoLock,
  onSetPin,
  onDisablePin,
  onLockNow,
  onClose,
}: {
  enabled: boolean;
  autoLockMinutes: number;
  onChangeAutoLock: (mins: number) => void;
  onSetPin: (pin: string, currentPin?: string) => Promise<void>;
  onDisablePin: (currentPin: string) => Promise<void>;
  onLockNow: () => void;
  onClose: () => void;
}) {
  const [currentPin, setCurrentPin] = useState('');
  const [newPin, setNewPin] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    setError(null);
    if (!/^\d{4,6}$/.test(newPin)) {
      setError('Passcode must be 4 to 6 digits.');
      return;
    }
    if (newPin !== confirmPin) {
      setError('Passcodes do not match.');
      return;
    }
    setBusy(true);
    try {
      await onSetPin(newPin, enabled ? currentPin : undefined);
      setCurrentPin('');
      setNewPin('');
      setConfirmPin('');
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save passcode.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisable = async () => {
    setError(null);
    if (!currentPin) {
      setError('Enter your current passcode to turn off App Lock.');
      return;
    }
    setBusy(true);
    try {
      await onDisablePin(currentPin);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Incorrect passcode.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-[420px] rounded-2xl border border-[#d1d7db] bg-white shadow-2xl dark:border-[#2a3942] dark:bg-[#202c33]">
        <div className="flex items-center justify-between border-b border-[#e9edef] px-5 py-4 dark:border-[#2a3942]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[var(--wa-accent)]/15 text-[var(--wa-accent)]">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-[#111b21] dark:text-[#e9edef]">
                App & Chat Lock
              </h3>
              <p className="text-[11px] text-[#667781] dark:text-[#8696a0]">
                {enabled ? 'Passcode protection is active' : 'Protect chats with a 4–6 digit PIN'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#54656f] hover:bg-[#f0f2f5] dark:text-[#aebac1] dark:hover:bg-[#2a3942]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {enabled && (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#54656f] dark:text-[#aebac1]">
                Current Passcode
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={currentPin}
                onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ''))}
                placeholder="Enter current PIN"
                className="w-full rounded-xl border border-[#d1d7db] bg-[#f7f8fa] px-3.5 py-2.5 text-sm text-[#111b21] outline-none focus:border-[var(--wa-accent)] dark:border-[#3b4a54] dark:bg-[#111b21] dark:text-[#e9edef]"
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#54656f] dark:text-[#aebac1]">
                {enabled ? 'New Passcode' : 'Create Passcode'}
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
                placeholder="4–6 digits"
                className="w-full rounded-xl border border-[#d1d7db] bg-[#f7f8fa] px-3.5 py-2.5 text-sm text-[#111b21] outline-none focus:border-[var(--wa-accent)] dark:border-[#3b4a54] dark:bg-[#111b21] dark:text-[#e9edef]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#54656f] dark:text-[#aebac1]">
                Confirm
              </label>
              <input
                type="password"
                inputMode="numeric"
                maxLength={6}
                value={confirmPin}
                onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
                placeholder="Repeat PIN"
                className="w-full rounded-xl border border-[#d1d7db] bg-[#f7f8fa] px-3.5 py-2.5 text-sm text-[#111b21] outline-none focus:border-[var(--wa-accent)] dark:border-[#3b4a54] dark:bg-[#111b21] dark:text-[#e9edef]"
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-[#54656f] dark:text-[#aebac1]">
              Auto-lock after inactivity
            </label>
            <div className="grid grid-cols-5 gap-1.5">
              {[
                { m: 0, label: 'Off' },
                { m: 1, label: '1m' },
                { m: 5, label: '5m' },
                { m: 15, label: '15m' },
                { m: 30, label: '30m' },
              ].map((opt) => (
                <button
                  key={opt.m}
                  type="button"
                  onClick={() => onChangeAutoLock(opt.m)}
                  className={`rounded-lg py-2 text-xs font-medium transition ${
                    autoLockMinutes === opt.m
                      ? 'bg-[var(--wa-accent)] text-white'
                      : 'bg-[#f0f2f5] text-[#54656f] hover:bg-[#e4e8ec] dark:bg-[#111b21] dark:text-[#aebac1] dark:hover:bg-[#2a3942]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <p className="rounded-lg bg-[#f15c6d]/10 px-3 py-2 text-xs text-[#d63649] dark:text-[#ff8594]">
              {error}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            {enabled ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDisable()}
                  className="rounded-xl px-3 py-2 text-xs font-medium text-[#d63649] hover:bg-[#f15c6d]/10"
                >
                  Turn off
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onLockNow();
                  }}
                  className="rounded-xl bg-[#f0f2f5] px-3 py-2 text-xs font-medium text-[#111b21] hover:bg-[#e4e8ec] dark:bg-[#2a3942] dark:text-[#e9edef]"
                >
                  Lock now
                </button>
              </div>
            ) : (
              <span />
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleSave()}
              className="rounded-xl bg-[var(--wa-accent)] px-5 py-2.5 text-sm font-medium text-white transition hover:bg-[var(--wa-accent-hover)] disabled:opacity-50"
            >
              {busy ? 'Saving…' : enabled ? 'Update PIN' : 'Enable Lock'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
