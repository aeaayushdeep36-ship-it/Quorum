import {
  AlertTriangle,
  Check,
  Copy,
  KeyRound,
  LogOut,
  Trash2,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useState } from 'react';
import type { UserIdentity } from '../shared/types';
import { validateUsername } from '../shared/usernames';

interface AccountSheetProps {
  open: boolean;
  user: UserIdentity;
  planCount: number;
  onClose: () => void;
  onSaveUsername: (
    raw: string,
  ) => { ok: boolean; error?: string } | Promise<{ ok: boolean; error?: string }>;
  onGenerateRecoveryLink: () => string | null | Promise<string | null>;
  onForgetDevice: () => void | Promise<void>;
  onDeleteAllData: () => void | Promise<void>;
}

export function AccountSheet({
  open,
  user,
  planCount,
  onClose,
  onSaveUsername,
  onGenerateRecoveryLink,
  onForgetDevice,
  onDeleteAllData,
}: AccountSheetProps) {
  const [handleInput, setHandleInput] = useState(user.username);
  const [saveMessage, setSaveMessage] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [recoveryUrl, setRecoveryUrl] = useState<string | null>(null);
  const [copiedRecovery, setCopiedRecovery] = useState(false);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);

  useEffect(() => {
    setHandleInput(user.username);
    setSaveMessage(null);
    setSaveError(null);
    setDeleteConfirmInput('');
    setShowDeleteConfirm(false);
  }, [user.username, open]);

  // Escape key closes sheet
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const liveValidation = validateUsername(handleInput);

  const handleSave = async () => {
    setSaveMessage(null);
    setSaveError(null);
    const res = await onSaveUsername(handleInput);
    if (!res.ok) {
      setSaveError(res.error ?? 'Unable to update handle.');
      return;
    }
    setSaveMessage(`Display handle updated to @${liveValidation.normalized}`);
  };

  const handleGenerateRecovery = async () => {
    const link = await onGenerateRecoveryLink();
    if (!link) return;
    setRecoveryUrl(link);
    setCopiedRecovery(false);
  };

  const handleCopyRecovery = async () => {
    if (!recoveryUrl) return;
    try {
      await navigator.clipboard.writeText(recoveryUrl);
      setCopiedRecovery(true);
      setTimeout(() => setCopiedRecovery(false), 2000);
    } catch {
      setCopiedRecovery(false);
    }
  };

  const canConfirmDelete =
    deleteConfirmInput.trim().toLowerCase() === user.username.toLowerCase();

  return (
    <AnimatePresence>
      {open && (
        <div
          className="no-print fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label="Your Quorum identity and privacy controls"
        >
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="absolute inset-0"
            style={{
              backgroundColor: 'color-mix(in srgb, var(--ink) 34%, transparent)',
            }}
          />

          {/* Slide-over panel */}
          <motion.div
            data-lenis-prevent
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            className="relative z-10 flex h-full w-full max-w-md flex-col overflow-y-auto border-l border-[var(--border)] bg-[var(--surface)] p-6 sm:p-7"
          >
            <div className="flex items-start justify-between gap-4 border-b border-[var(--border)] pb-5">
              <div>
                <h2 className="font-display text-2xl font-semibold text-[var(--ink)]">
                  Your Quorum Identity
                </h2>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Password-less anonymous session · Zero email or personal info
                </p>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Close account sheet"
                className="inline-flex h-9 w-9 cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] text-[var(--ink)] hover:border-[var(--primary)]"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="mt-6 space-y-7">
              {/* 1. Public Display Handle */}
              <section>
                <label
                  htmlFor="account-handle-input"
                  className="block text-sm font-semibold text-[var(--ink)]"
                >
                  Public Display Handle
                </label>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Shown only on plans you explicitly choose to share. Your
                  handle never grants account access.
                </p>

                <div className="mt-3 flex gap-2">
                  <input
                    id="account-handle-input"
                    type="text"
                    value={handleInput}
                    onChange={(e) => setHandleInput(e.target.value)}
                    maxLength={20}
                    className="flex-1 rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--ink)]"
                  />
                  <button
                    type="button"
                    onClick={handleSave}
                    disabled={!liveValidation.valid}
                    className="shrink-0 cursor-pointer rounded-xl bg-[var(--primary)] px-4 py-2.5 text-xs font-semibold whitespace-nowrap text-[var(--primary-fg)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Save Handle
                  </button>
                </div>

                {!liveValidation.valid && handleInput.trim().length > 0 && (
                  <p
                    className="mt-2 text-xs"
                    style={{ color: 'var(--status-critical-ink)' }}
                  >
                    {liveValidation.reason}
                  </p>
                )}
                {saveError && (
                  <p
                    role="alert"
                    className="mt-2 text-xs font-medium"
                    style={{ color: 'var(--status-critical-ink)' }}
                  >
                    {saveError}
                  </p>
                )}
                {saveMessage && (
                  <p
                    className="mt-2 text-xs font-medium"
                    style={{ color: 'var(--status-resolved-ink)' }}
                  >
                    {saveMessage}
                  </p>
                )}
              </section>

              {/* 2. Single-Use Recovery Link */}
              <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface-subtle)] p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[var(--ink)]">
                  <KeyRound className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                  <span>Save Recovery Link</span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
                  Use a single-use recovery link to restore your plans on a new
                  browser. Generating a new code replaces any previous code.
                </p>

                <div
                  className="mt-3 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs"
                  style={{
                    backgroundColor: 'var(--status-warning-bg)',
                    borderColor: 'var(--status-warning-border)',
                    color: 'var(--status-warning-ink)',
                  }}
                >
                  <AlertTriangle
                    className="mt-0.5 h-3.5 w-3.5 shrink-0"
                    aria-hidden="true"
                  />
                  <span>
                    Anyone with this link can take over your plans. Keep it
                    private.
                  </span>
                </div>

                <button
                  type="button"
                  onClick={handleGenerateRecovery}
                  className="mt-3.5 w-full cursor-pointer rounded-xl border border-[var(--muted)] bg-[var(--surface)] px-4 py-2.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--primary)] hover:text-[var(--primary)]"
                >
                  Generate Single-Use Link
                </button>

                {recoveryUrl && (
                  <div className="mt-3 space-y-2">
                    <input
                      type="text"
                      readOnly
                      aria-label="Generated recovery link"
                      value={recoveryUrl}
                      className="font-mono-num w-full rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[11px] text-[var(--ink)]"
                    />
                    <button
                      type="button"
                      onClick={handleCopyRecovery}
                      className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[var(--primary)] hover:underline"
                    >
                      {copiedRecovery ? (
                        <>
                          <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Recovery link copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Copy recovery link</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </section>

              {/* 3. Device & Deletion Controls */}
              <section className="space-y-3 border-t border-[var(--border)] pt-6">
                <button
                  type="button"
                  onClick={() => {
                    onForgetDevice();
                    onClose();
                  }}
                  className="flex w-full cursor-pointer items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-left text-xs font-semibold text-[var(--ink)] transition-colors hover:border-[var(--muted)]"
                >
                  <span className="inline-flex items-center gap-2">
                    <LogOut className="h-4 w-4 text-[var(--muted)]" aria-hidden="true" />
                    <span>Forget this device</span>
                  </span>
                  <span className="text-[var(--muted)]">Rotate session</span>
                </button>

                {!showDeleteConfirm ? (
                  <button
                    type="button"
                    onClick={() => setShowDeleteConfirm(true)}
                    className="flex w-full cursor-pointer items-center justify-between rounded-xl border px-4 py-3 text-left text-xs font-semibold transition-colors"
                    style={{
                      backgroundColor: 'var(--status-critical-bg)',
                      borderColor: 'var(--status-critical-border)',
                      color: 'var(--status-critical-ink)',
                    }}
                  >
                    <span className="inline-flex items-center gap-2">
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                      <span>Delete all my data</span>
                    </span>
                    <span className="tnum">{planCount} plans</span>
                  </button>
                ) : (
                  <div
                    className="space-y-3 rounded-2xl border p-4"
                    style={{
                      backgroundColor: 'var(--status-critical-bg)',
                      borderColor: 'var(--status-critical-border)',
                      color: 'var(--status-critical-ink)',
                    }}
                  >
                    <p className="text-xs font-semibold">
                      Type <span className="font-mono-num">{user.username}</span>{' '}
                      to permanently delete your identity and all {planCount}{' '}
                      saved plans:
                    </p>
                    <input
                      type="text"
                      value={deleteConfirmInput}
                      onChange={(e) => setDeleteConfirmInput(e.target.value)}
                      placeholder={user.username}
                      aria-label="Confirm username to delete all data"
                      className="w-full rounded-lg border border-[var(--status-critical-border)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)]"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!canConfirmDelete}
                        onClick={() => {
                          onDeleteAllData();
                          onClose();
                        }}
                        className="cursor-pointer rounded-lg px-3.5 py-2 text-xs font-semibold text-[var(--primary-fg)] disabled:cursor-not-allowed disabled:opacity-45"
                        style={{
                          backgroundColor: 'var(--agent-critic-solid)',
                        }}
                      >
                        Permanently Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDeleteConfirm(false)}
                        className="cursor-pointer rounded-lg border border-[var(--status-critical-border)] bg-[var(--surface)] px-3 py-2 text-xs font-semibold text-[var(--ink)]"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
