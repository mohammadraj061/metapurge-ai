import { useEffect, useState } from 'react';
import {
  User,
  Sparkles,
  ShieldCheck,
  Receipt,
  Lock,
  Loader2,
  HardDrive,
  CheckCircle2,
} from 'lucide-react';
import { apiFetch, formatBytes } from '../api.ts';
import type { InvoiceRecord, PlanDefinition, UsageSummary, UserRecord } from '../types.ts';

interface AccountOverview {
  user: UserRecord;
  plan: PlanDefinition;
  usage: UsageSummary;
  stats: {
    totalCleans: number;
    totalMarkers: number;
    totalBytes: number;
  };
  invoices: InvoiceRecord[];
}

interface Props {
  user: UserRecord;
  onOpenPricing: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function UserAccount({ user, onOpenPricing, onNotify }: Props) {
  const [data, setData] = useState<AccountOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  useEffect(() => {
    setLoading(true);
    apiFetch<AccountOverview>('/api/account/overview')
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user.id, user.plan, user.billingCycle]);

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPw(true);
    try {
      await apiFetch('/api/account/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      onNotify('Password updated successfully.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update password.', 'error');
    } finally {
      setSavingPw(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="p-12 flex items-center justify-center text-slate-500 text-sm gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
        Loading your account…
      </div>
    );
  }

  const planTitle =
    data.user.plan === 'pro'
      ? data.user.billingCycle === 'yearly'
        ? 'Pro Annual ($4.99/mo)'
        : 'Pro Monthly ($7.99/mo)'
      : 'Free ($0/forever)';

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Profile & Subscription Header */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="flex items-center gap-4">
          <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
            <User className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold text-slate-900">{data.user.name}</h2>
            <p className="text-xs text-slate-500">{data.user.email}</p>
            <div className="mt-1.5 flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                <Sparkles className="w-3 h-3" />
                {planTitle}
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 capitalize">
                <CheckCircle2 className="w-3 h-3" />
                {data.user.subscriptionStatus}
              </span>
            </div>
          </div>
        </div>

        <button
          onClick={onOpenPricing}
          className="px-4 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer shrink-0"
        >
          {data.user.plan === 'free' ? 'Upgrade to Pro' : 'Manage Subscription'}
        </button>
      </div>

      {/* Stats Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center justify-between">
            Daily Cleaning Allowance
            <Sparkles className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-2">
            {data.usage.unlimited ? 'Unlimited' : `${data.usage.usedToday} / ${data.usage.dailyLimit} videos`}
          </div>
          <p className="text-[11px] text-emerald-700 font-semibold mt-1">
            Images: 100% Free &amp; Unlimited Forever
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center justify-between">
            Total Files &amp; AI Tags Purged
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-2">
            {data.stats.totalCleans}{' '}
            <span className="text-xs font-sans font-medium text-slate-400">files</span>
          </div>
          <p className="text-[11px] text-emerald-700 font-medium mt-1">
            {data.stats.totalMarkers} AI metadata markers removed
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="text-xs font-semibold text-slate-500 flex items-center justify-between">
            Media Volume Processed
            <HardDrive className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-2">
            {formatBytes(data.stats.totalBytes)}
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Max {data.plan.maxFileSizeMb} MB / file · {data.plan.maxBatchFiles} files / batch
          </p>
        </div>
      </div>

      {/* Invoices + Security */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center gap-2">
            <Receipt className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">Your Billing Invoices</h3>
          </div>
          {data.invoices.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No paid invoices yet. Upgrade to Pro Annual ($4.99/mo) or Pro Monthly ($7.99/mo) anytime.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3">Invoice</th>
                    <th className="px-5 py-3">Plan</th>
                    <th className="px-5 py-3">Amount</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.invoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-5 py-3 font-mono text-slate-700">{inv.id}</td>
                      <td className="px-5 py-3 font-bold text-slate-900">
                        {inv.billingCycle === 'yearly' ? 'Pro Annual' : 'Pro Monthly'}
                      </td>
                      <td className="px-5 py-3 font-mono font-bold text-slate-900">
                        ${inv.amountUsd.toFixed(2)}
                      </td>
                      <td className="px-5 py-3">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {inv.status}
                        </span>
                      </td>
                      <td className="px-5 py-3 text-slate-500">
                        {new Date(inv.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <form
          onSubmit={handleChangePassword}
          className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3.5 h-fit"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
            <Lock className="w-4 h-4 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900">Change Password</h3>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Current Password
            </label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">New Password</label>
            <input
              type="password"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>
          <button
            type="submit"
            disabled={savingPw}
            className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
          >
            {savingPw && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Update Password
          </button>
        </form>
      </div>
    </div>
  );
}
