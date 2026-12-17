import { useEffect, useState } from 'react';
import {
  DollarSign,
  Users,
  ShieldCheck,
  Activity,
  Settings,
  Save,
  Lock,
  Loader2,
  CheckCircle2,
  Trash2,
  PauseCircle,
  PlayCircle,
  Receipt,
  Crown,
} from 'lucide-react';
import { apiFetch, formatBytes } from '../api.ts';
import type { PlanId, UserRecord } from '../types.ts';

interface AdminOverview {
  metrics: {
    mrr: number;
    arr: number;
    totalUsers: number;
    paidSubscribers: number;
    totalCleans: number;
    totalMarkersPurged: number;
    totalBytesProcessed: number;
    activeTempFiles: number;
    planBreakdown: { free: number; proAnnual: number; proMonthly: number };
  };
  users: UserRecord[];
  recentInvoices: Array<{
    id: string;
    userEmail: string;
    userName: string;
    plan: string;
    billingCycle: string;
    amountUsd: number;
    status: string;
    createdAt: string;
  }>;
  settings: Record<string, string>;
}

interface Props {
  user: UserRecord | null;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

export function AdminPanel({ user, onNotify }: Props) {
  const [data, setData] = useState<AdminOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsForm, setSettingsForm] = useState<Record<string, string>>({});
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPw, setSavingPw] = useState(false);

  const load = async () => {
    if (!user || user.role !== 'superadmin') return;
    setLoading(true);
    try {
      const res = await apiFetch<AdminOverview>('/api/admin/overview');
      setData(res);
      setSettingsForm(res.settings || {});
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load Super Admin console.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [user?.id, user?.role]);

  if (!user || user.role !== 'superadmin') {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-10 text-center max-w-md mx-auto space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-red-50 text-red-600 flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <h2 className="text-base font-extrabold text-slate-900">Restricted Area</h2>
        <p className="text-xs text-slate-500">
          This dashboard is exclusively reserved for the single Super Admin owner account.
        </p>
      </div>
    );
  }

  const updateUserPlan = async (userId: string, composite: string) => {
    const [planId, billingCycle] =
      composite === 'pro_yearly'
        ? (['pro', 'yearly'] as [PlanId, 'yearly'])
        : composite === 'pro_monthly'
        ? (['pro', 'monthly'] as [PlanId, 'monthly'])
        : (['free', 'monthly'] as [PlanId, 'monthly']);
    try {
      await apiFetch(`/api/admin/users/${userId}/plan`, {
        method: 'PATCH',
        body: JSON.stringify({ planId, billingCycle }),
      });
      onNotify('Customer subscription updated.', 'success');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Update failed.', 'error');
    }
  };

  const toggleUserStatus = async (u: UserRecord) => {
    const nextStatus = u.subscriptionStatus === 'active' ? 'paused' : 'active';
    try {
      await apiFetch(`/api/admin/users/${u.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      onNotify(`User ${u.name} set to ${nextStatus}.`, 'info');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Status update failed.', 'error');
    }
  };

  const deleteUser = async (u: UserRecord) => {
    try {
      await apiFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      onNotify(`Removed user ${u.email}.`, 'info');
      await load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      await apiFetch('/api/admin/settings', {
        method: 'PATCH',
        body: JSON.stringify(settingsForm),
      });
      onNotify('SaaS settings saved.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save settings.', 'error');
    } finally {
      setSavingSettings(false);
    }
  };

  const changeSuperAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPw(true);
    try {
      await apiFetch('/api/account/password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      onNotify('Super Admin password updated securely.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to change password.', 'error');
    } finally {
      setSavingPw(false);
    }
  };

  if (loading || !data) {
    return (
      <div className="p-12 flex items-center justify-center text-slate-500 text-sm gap-2">
        <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
        Loading Super Admin Console…
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Super Admin Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-11 h-11 rounded-xl bg-amber-500/15 border border-amber-400/30 text-amber-400 flex items-center justify-center shrink-0">
            <Crown className="w-5 h-5" />
          </div>
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
              Single Owner Mode · Exclusive Access
            </div>
            <h2 className="text-lg font-extrabold tracking-tight">Super Admin Revenue &amp; User Control</h2>
          </div>
        </div>
        <div className="text-xs text-slate-300 font-mono bg-white/5 border border-white/10 px-3.5 py-2 rounded-xl">
          Owner: {user.email}
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            Monthly Recurring Revenue
            <DollarSign className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-2">
            ${data.metrics.mrr.toFixed(2)}
          </div>
          <div className="text-[11px] text-emerald-700 font-medium mt-1">
            ARR Run-Rate: ${data.metrics.arr.toFixed(2)}/yr
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            Paid Pro Customers
            <Users className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-2">
            {data.metrics.paidSubscribers}{' '}
            <span className="text-sm font-normal text-slate-400">/ {data.metrics.totalUsers} users</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Annual: {data.metrics.planBreakdown.proAnnual} · Monthly:{' '}
            {data.metrics.planBreakdown.proMonthly} · Free: {data.metrics.planBreakdown.free}
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            AI Footprints Purged
            <ShieldCheck className="w-4 h-4 text-indigo-600" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-2">
            {data.metrics.totalMarkersPurged.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-500 mt-1">
            Across {data.metrics.totalCleans} cleaned images &amp; videos
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs">
          <div className="flex items-center justify-between text-xs font-semibold text-slate-500">
            Throughput &amp; Privacy
            <Activity className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-2xl font-extrabold font-mono text-slate-900 mt-2">
            {formatBytes(data.metrics.totalBytesProcessed)}
          </div>
          <div className="text-[11px] text-emerald-700 font-medium mt-1 flex items-center gap-1">
            <CheckCircle2 className="w-3 h-3" />
            {data.metrics.activeTempFiles} active temp file(s) (auto-shred ON)
          </div>
        </div>
      </div>

      {/* Customer Management + Settings/Security */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Registered Users Table */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                Registered Users ({data.users.length})
              </h3>
              <span className="text-[11px] text-slate-500">All customer accounts have standard User role</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-5 py-3">Status</th>
                    <th className="px-5 py-3">Subscription Plan</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.users.map((u) => {
                    const composite =
                      u.plan === 'free'
                        ? 'free'
                        : u.billingCycle === 'yearly'
                        ? 'pro_yearly'
                        : 'pro_monthly';
                    return (
                      <tr key={u.id} className="hover:bg-slate-50/60">
                        <td className="px-5 py-3">
                          <div className="font-bold text-slate-900">{u.name}</div>
                          <div className="text-[11px] text-slate-500">{u.email}</div>
                        </td>
                        <td className="px-5 py-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                              u.subscriptionStatus === 'active'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                : 'bg-amber-50 text-amber-800 border border-amber-200'
                            }`}
                          >
                            {u.subscriptionStatus}
                          </span>
                        </td>
                        <td className="px-5 py-3">
                          <select
                            value={composite}
                            onChange={(e) => updateUserPlan(u.id, e.target.value)}
                            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800"
                          >
                            <option value="free">Free ($0/forever)</option>
                            <option value="pro_yearly">Pro Annual ($4.99/mo · $59.99/yr)</option>
                            <option value="pro_monthly">Pro Monthly ($7.99/mo)</option>
                          </select>
                        </td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              onClick={() => toggleUserStatus(u)}
                              title={u.subscriptionStatus === 'active' ? 'Pause subscription' : 'Activate'}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 cursor-pointer"
                            >
                              {u.subscriptionStatus === 'active' ? (
                                <PauseCircle className="w-4 h-4" />
                              ) : (
                                <PlayCircle className="w-4 h-4 text-emerald-600" />
                              )}
                            </button>
                            <button
                              onClick={() => deleteUser(u)}
                              title="Delete customer account"
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Recent Subscription Invoices */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center gap-2">
              <Receipt className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">Recent Subscription Payments</h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                  <tr>
                    <th className="px-5 py-3">Customer</th>
                    <th className="px-5 py-3">Plan</th>
                    <th className="px-5 py-3">Amount</th>
                    <th className="px-5 py-3">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentInvoices.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/60">
                      <td className="px-5 py-3">
                        <div className="font-semibold text-slate-900">{inv.userName || 'Customer'}</div>
                        <div className="text-[11px] text-slate-500">{inv.userEmail}</div>
                      </td>
                      <td className="px-5 py-3 font-bold text-slate-800">
                        {inv.billingCycle === 'yearly' ? 'Pro Annual' : 'Pro Monthly'}
                      </td>
                      <td className="px-5 py-3 font-mono font-bold text-emerald-700">
                        ${inv.amountUsd.toFixed(2)}
                      </td>
                      <td className="px-5 py-3 text-slate-500">
                        {new Date(inv.createdAt).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column: SaaS Settings + Super Admin Password */}
        <div className="lg:col-span-4 space-y-5">
          <form
            onSubmit={saveSettings}
            className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Settings className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">Monetization &amp; Privacy Config</h3>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">SaaS Brand Name</label>
              <input
                type="text"
                value={settingsForm.brandName || ''}
                onChange={(e) => setSettingsForm((s) => ({ ...s, brandName: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Auto-Shred Privacy Window (Minutes)
              </label>
              <input
                type="number"
                min={5}
                max={1440}
                value={settingsForm.autoDeleteMinutes || '30'}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, autoDeleteMinutes: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Payment Gateway Mode
              </label>
              <select
                value={settingsForm.stripeMode || 'test'}
                onChange={(e) => setSettingsForm((s) => ({ ...s, stripeMode: e.target.value }))}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
              >
                <option value="test">Test / Sandbox Mode</option>
                <option value="live">Production Live Mode</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Stripe Publishable Key
              </label>
              <input
                type="text"
                value={settingsForm.stripePublishableKey || ''}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, stripePublishableKey: e.target.value }))
                }
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300"
              />
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-800">SerpPal MCP Server</label>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                  {settingsForm.serppalKeyPreview ? 'Connected' : 'Not set'}
                </span>
              </div>
              <input
                type="url"
                value={settingsForm.serppalMcpUrl || ''}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, serppalMcpUrl: e.target.value }))
                }
                placeholder="https://serppal.com/mcp"
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300"
              />
              <input
                type="password"
                value={settingsForm.serppalApiKey || ''}
                onChange={(e) =>
                  setSettingsForm((s) => ({ ...s, serppalApiKey: e.target.value }))
                }
                placeholder={
                  settingsForm.serppalKeyPreview
                    ? `Current key: ${settingsForm.serppalKeyPreview} (leave blank to keep)`
                    : 'Paste SerpPal Bearer key to update'
                }
                className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300"
              />
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {savingSettings ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              Save SaaS Settings
            </button>
          </form>

          <form
            onSubmit={changeSuperAdminPassword}
            className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3.5"
          >
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <Lock className="w-4 h-4 text-amber-600" />
              <h3 className="text-sm font-bold text-slate-900">Super Admin Security</h3>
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
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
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
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
            </div>
            <button
              type="submit"
              disabled={savingPw}
              className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 transition cursor-pointer"
            >
              {savingPw && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Update Super Admin Password
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
