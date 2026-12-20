import { useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { navigate } from '../lib/router.ts';
import { useAuth } from '../context/AuthContext.tsx';

export function DeleteAccountSection() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!user || user.role === 'MAIN_HEAD_ADMIN') {
    return null;
  }

  const canConfirm = confirmText.trim().toUpperCase() === 'DELETE' && !busy;

  const handleDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canConfirm) return;
    setError('');
    setBusy(true);
    try {
      const res = await apiFetch('/api/auth/delete-account', {
        method: 'POST',
        body: JSON.stringify({ confirmation: 'DELETE' }),
      });
      const payload = (await res.json().catch(() => null)) as { error?: string } | null;
      if (!res.ok) {
        setError(payload?.error || 'Could not delete your account right now.');
        return;
      }
      await logout();
      navigate('/');
    } catch {
      setError('Network error while deleting your account. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-rose-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="font-display text-base font-bold text-rose-800 flex items-center gap-2">
            <Trash2 className="h-4 w-4 shrink-0" />
            Delete Account
          </h2>
          <p className="mt-1.5 text-xs leading-relaxed text-slate-600">
            Permanently deactivate your Dwadie profile and remove your personal contact details (name, email, phone, and WhatsApp). Completed order and financial ledger records remain archived securely without your personal details as required for marketplace accounting.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setError('');
            setConfirmText('');
            setOpen(true);
          }}
          className="rounded-xl border border-rose-300 bg-rose-50 px-4 py-2 text-xs font-bold text-rose-800 hover:bg-rose-100 transition-colors whitespace-nowrap min-h-[40px]"
        >
          Delete My Account
        </button>
      </div>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 pb-safe">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 text-slate-900 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-rose-700">
                <AlertTriangle className="h-5 w-5 shrink-0" />
                <h3 className="font-display text-lg font-extrabold text-[#07193f]">
                  Confirm Account Deletion
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close dialog"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-slate-600">
              This action cannot be undone. You will be signed out immediately, and any active orders must be completed before deletion can proceed.
            </p>

            {error && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-800">
                {error}
              </div>
            )}

            <form onSubmit={handleDelete} className="mt-4 space-y-4">
              <div>
                <label
                  htmlFor="delete-account-confirm"
                  className="mb-1.5 block text-xs font-semibold text-slate-700"
                >
                  Type <span className="font-mono font-bold text-rose-700">DELETE</span> to confirm
                </label>
                <input
                  id="delete-account-confirm"
                  type="text"
                  autoComplete="off"
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  placeholder="DELETE"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono focus:border-rose-600 focus:outline-none min-h-[44px]"
                />
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 min-h-[44px]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!canConfirm}
                  className="rounded-xl bg-rose-700 px-4 py-2 text-xs font-bold text-white hover:bg-rose-800 disabled:opacity-40 transition-colors min-h-[44px]"
                >
                  {busy ? 'Deleting...' : 'Permanently Delete Account'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
