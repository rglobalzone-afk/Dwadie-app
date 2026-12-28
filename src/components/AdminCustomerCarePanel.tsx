import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  Clock,
  Headphones,
  Loader2,
  Mail,
  MessageCircle,
  Phone,
  RefreshCw,
  Save,
} from 'lucide-react';
import { apiFetch } from '../lib/firebase.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { CustomerCareContact } from '../types.ts';
import { CustomerCareContactCard } from './CustomerCareContactCard.tsx';

export function AdminCustomerCarePanel() {
  const { refreshSettings } = useAuth();
  const [form, setForm] = useState({
    whatsapp: '',
    phone: '',
    email: '',
    officeAddress: '',
    officeHours: '',
  });
  const [meta, setMeta] = useState<{ updatedAt: string | null; updatedByEmail: string | null }>({
    updatedAt: null,
    updatedByEmail: null,
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadContact = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/admin/customer-care');
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setFeedback({ type: 'err', text: body.error || `Could not load contact info (HTTP ${res.status}).` });
        return;
      }
      const data = (await res.json()) as { customerCare: CustomerCareContact };
      const c = data.customerCare;
      setForm({
        whatsapp: c?.whatsapp || '',
        phone: c?.phone || '',
        email: c?.email || '',
        officeAddress: c?.officeAddress || '',
        officeHours: c?.officeHours || '',
      });
      setMeta({
        updatedAt: c?.updatedAt || null,
        updatedByEmail: c?.updatedByEmail || null,
      });
    } catch {
      setFeedback({ type: 'err', text: 'Network error while loading customer care details.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContact();
  }, [loadContact]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch('/api/admin/customer-care', {
        method: 'PUT',
        body: JSON.stringify(form),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        customerCare?: CustomerCareContact;
      };
      if (!res.ok) {
        setFeedback({ type: 'err', text: data.error || `Failed to save contact details (HTTP ${res.status}).` });
        return;
      }
      if (data.customerCare) {
        setMeta({
          updatedAt: data.customerCare.updatedAt || null,
          updatedByEmail: data.customerCare.updatedByEmail || null,
        });
      }
      await refreshSettings();
      setFeedback({
        type: 'ok',
        text: 'Customer care contacts and head office address saved. Visitors, customers, and traders can now see and use them across the app.',
      });
    } catch {
      setFeedback({ type: 'err', text: 'Network error while saving customer care details.' });
    } finally {
      setSaving(false);
    }
  };

  const previewContact: CustomerCareContact = {
    ...form,
    updatedAt: meta.updatedAt,
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-slate-800 bg-[#111827] p-5">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-emerald-500/30 bg-emerald-500/15 text-emerald-300">
            <Headphones className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-white">Customer Care &amp; Head Office Contact</h2>
            <p className="mt-1 text-xs text-slate-400">
              Add or update the official WhatsApp number, telephone line, email address, and company head office address. Changes appear immediately on Help &amp; Support, footers, and inside customer &amp; trader accounts.
            </p>
            {meta.updatedAt && (
              <p className="mt-1.5 text-[11px] text-slate-500">
                Last updated {new Date(meta.updatedAt).toLocaleString()}
                {meta.updatedByEmail ? ` by ${meta.updatedByEmail}` : ''}
              </p>
            )}
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadContact()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/80 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-60"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Reload
        </button>
      </div>

      <form
        onSubmit={(e) => void handleSave(e)}
        className="rounded-2xl border border-slate-800 bg-[#111827] p-6 space-y-5"
      >
        {loading ? (
          <div className="flex items-center gap-2 py-6 text-xs text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading current contact details...
          </div>
        ) : (
          <>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="cc-whatsapp" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />
                  WhatsApp Number
                </label>
                <input
                  id="cc-whatsapp"
                  type="tel"
                  maxLength={32}
                  value={form.whatsapp}
                  onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                  placeholder="e.g. +233 24 000 0000"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>

              <div>
                <label htmlFor="cc-phone" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Phone className="h-3.5 w-3.5 text-sky-400" />
                  Telephone Number
                </label>
                <input
                  id="cc-phone"
                  type="tel"
                  maxLength={32}
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  placeholder="e.g. +233 30 000 0000"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>

              <div>
                <label htmlFor="cc-email" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Mail className="h-3.5 w-3.5 text-violet-400" />
                  Customer Care Email
                </label>
                <input
                  id="cc-email"
                  type="email"
                  maxLength={120}
                  value={form.email}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="e.g. support@dwadiegh.com"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>

              <div>
                <label htmlFor="cc-hours" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Clock className="h-3.5 w-3.5 text-amber-400" />
                  Support / Office Hours (Optional)
                </label>
                <input
                  id="cc-hours"
                  type="text"
                  maxLength={160}
                  value={form.officeHours}
                  onChange={(e) => setForm({ ...form, officeHours: e.target.value })}
                  placeholder="e.g. Mon – Sat, 8:00 AM – 6:00 PM"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20"
                />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="cc-address" className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <Building2 className="h-3.5 w-3.5 text-amber-300" />
                  Company Head Office Address
                </label>
                <textarea
                  id="cc-address"
                  rows={3}
                  maxLength={400}
                  value={form.officeAddress}
                  onChange={(e) => setForm({ ...form, officeAddress: e.target.value })}
                  placeholder="Enter street address, landmark, city, region, and GhanaPost GPS code (e.g. GA-123-4567)"
                  className="w-full rounded-xl border border-slate-700 bg-slate-950/70 px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:border-violet-500 focus:outline-none focus:ring-2 focus:ring-violet-500/20 resize-y"
                />
                <p className="mt-1 text-right text-[11px] text-slate-500 tabular-nums">
                  {form.officeAddress.length}/400
                </p>
              </div>
            </div>

            {feedback && (
              <div
                className={`flex items-start gap-2 rounded-xl px-4 py-3 text-xs ${
                  feedback.type === 'ok'
                    ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
                    : 'border border-rose-500/30 bg-rose-500/10 text-rose-200'
                }`}
              >
                {feedback.type === 'ok' ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                )}
                <span>{feedback.text}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition-colors disabled:opacity-60"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <Save className="h-4 w-4" />
                  Save Customer Care Details
                </>
              )}
            </button>
          </>
        )}
      </form>

      {/* Live Preview */}
      <div className="rounded-2xl border border-slate-800 bg-[#111827] p-5 space-y-3">
        <div>
          <h3 className="text-sm font-bold text-white">Live Preview (How Customers, Traders &amp; Visitors See It)</h3>
          <p className="text-xs text-slate-400">Appears on the Help &amp; Support page and inside Customer &amp; Trader accounts.</p>
        </div>
        <div className="rounded-xl bg-white p-4">
          <CustomerCareContactCard variant="full" contactOverride={previewContact} />
        </div>
      </div>
    </div>
  );
}
