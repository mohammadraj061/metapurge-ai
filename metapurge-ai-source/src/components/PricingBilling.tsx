import { useEffect, useState } from 'react';
import {
  Check,
  CreditCard,
  ShieldCheck,
  Sparkles,
  Receipt,
  Loader2,
  X,
  Lock,
} from 'lucide-react';
import { apiFetch } from '../api.ts';
import type {
  InvoiceRecord,
  PlanDefinition,
  PlanId,
  UsageSummary,
  UserRecord,
} from '../types.ts';

interface Props {
  user: UserRecord | null;
  plans: PlanDefinition[];
  currentPlan: PlanDefinition;
  onPlanChanged: (payload: { user: UserRecord; plan: PlanDefinition; usage: UsageSummary }) => void;
  onRequireAuth: () => void;
  onStartFree: () => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

interface PricingCardConfig {
  key: 'free' | 'pro_annual' | 'pro_monthly';
  planId: PlanId;
  billingCycle: 'monthly' | 'yearly';
  title: string;
  priceMain: string;
  priceUnit: string;
  popular?: boolean;
  savingsBadge?: string;
  billingSubtext?: string;
  ctaLabel: string;
  features: string[];
}

const PRICING_CARDS: PricingCardConfig[] = [
  {
    key: 'free',
    planId: 'free',
    billingCycle: 'monthly',
    title: 'Free',
    priceMain: '$0',
    priceUnit: '/forever',
    ctaLabel: 'Start Free',
    features: [
      'Unlimited Image AI label cleaning (100% Free Forever)',
      '1 free video clean/day (no account)',
      '3 free video cleans/day (signed in)',
      'All 6 cleaning & naturalizing modes',
      'Google Drive & direct URL link import',
      'No signup required',
    ],
  },
  {
    key: 'pro_annual',
    planId: 'pro',
    billingCycle: 'yearly',
    title: 'Pro Annual',
    priceMain: '$4.99',
    priceUnit: '/month',
    popular: true,
    savingsBadge: 'Save 37% vs monthly',
    billingSubtext: 'Billed annually for $59.99',
    ctaLabel: 'Upgrade to Pro',
    features: [
      'Unlimited HD/4K video + image AI label cleaning',
      'Up to 500 MB video files & 100-file batch ZIP export',
      'All 6 cleaning & naturalizing modes + Camera EXIF',
      'Google Drive bulk import & Forensic JSON Audit',
      'Priority processing',
      'Cancel anytime',
    ],
  },
  {
    key: 'pro_monthly',
    planId: 'pro',
    billingCycle: 'monthly',
    title: 'Pro Monthly',
    priceMain: '$7.99',
    priceUnit: '/month',
    billingSubtext: 'Billed monthly · flexible plan',
    ctaLabel: 'Upgrade to Pro',
    features: [
      'Unlimited HD/4K video + image AI label cleaning',
      'Up to 500 MB video files & 100-file batch ZIP export',
      'All 6 cleaning & naturalizing modes + Camera EXIF',
      'Google Drive bulk import & Forensic JSON Audit',
      'Priority processing',
      'Cancel anytime',
    ],
  },
];

export function PricingBilling({
  user,
  currentPlan,
  onPlanChanged,
  onRequireAuth,
  onStartFree,
  onNotify,
}: Props) {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [checkoutCard, setCheckoutCard] = useState<PricingCardConfig | null>(null);
  const [cardNumber, setCardNumber] = useState('4242 4242 4242 4242');
  const [paymentMethod, setPaymentMethod] = useState<'stripe' | 'sslcommerz'>('stripe');
  const [submitting, setSubmitting] = useState(false);

  const loadBilling = async () => {
    try {
      const res = await apiFetch<{ invoices: InvoiceRecord[] }>('/api/billing/overview');
      setInvoices(res.invoices || []);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadBilling();
  }, [user?.id, currentPlan.id, user?.billingCycle]);

  const isCardActive = (card: PricingCardConfig): boolean => {
    if (!user) return card.key === 'free';
    if (card.planId === 'free') return user.plan === 'free';
    return user.plan === 'pro' && user.billingCycle === card.billingCycle;
  };

  const handleSelectCard = (card: PricingCardConfig) => {
    if (card.planId === 'free' && !user) {
      onStartFree();
      return;
    }
    if (!user) {
      onRequireAuth();
      onNotify('Sign in or create a free account to upgrade to Pro.', 'info');
      return;
    }
    setCheckoutCard(card);
  };

  const confirmCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutCard) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{
        user: UserRecord;
        plan: PlanDefinition;
        usage: UsageSummary;
      }>('/api/billing/subscribe', {
        method: 'POST',
        body: JSON.stringify({
          planId: checkoutCard.planId,
          billingCycle: checkoutCard.billingCycle,
          cardLast4: cardNumber.replace(/\D/g, '').slice(-4) || '4242',
        }),
      });
      onPlanChanged(res);
      setCheckoutCard(null);
      await loadBilling();
      onNotify(`Subscription updated to ${checkoutCard.title}!`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Checkout failed.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="text-center max-w-2xl mx-auto space-y-3">
        {user?.role === 'superadmin' && (
          <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-amber-50 text-amber-900 border border-amber-300 text-xs font-extrabold">
            Super Admin Lifetime Free Access Active — Every feature is 100% free &amp; unlimited for you forever.
          </div>
        )}
        <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-xs font-bold">
          <Sparkles className="w-3.5 h-3.5" />
          Image Cleaning is 100% Free Forever for All Users
        </div>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
          Free Unlimited Image Cleaning. Go Pro for Unlimited Videos.
        </h2>
        <p className="text-sm text-slate-600">
          Clean unlimited images for free with zero signup. Free accounts also include 1 video/day (guest)
          or 3 videos/day (signed in) — upgrade to Pro for unlimited HD/4K video cleaning &amp; priority speed.
        </p>
      </div>

      {/* Exact 3-Card Pricing Grid */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-5xl mx-auto items-stretch">
        {PRICING_CARDS.map((card) => {
          const active = isCardActive(card);
          const isPop = Boolean(card.popular);

          return (
            <div
              key={card.key}
              className={`relative rounded-2xl p-6 sm:p-7 flex flex-col justify-between border transition ${
                isPop
                  ? 'bg-slate-900 text-white border-indigo-500 ring-2 ring-indigo-500/25 shadow-xl md:-translate-y-1'
                  : 'bg-white text-slate-900 border-slate-200 shadow-xs'
              }`}
            >
              {isPop && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <span className="px-3.5 py-1 rounded-full text-[11px] font-extrabold uppercase tracking-wider bg-indigo-500 text-white shadow-sm">
                    POPULAR
                  </span>
                </div>
              )}

              <div>
                <h3 className="text-lg font-extrabold tracking-tight">{card.title}</h3>

                <div className="mt-4 flex items-baseline gap-1">
                  <span className="text-4xl font-extrabold font-mono tracking-tight">
                    {card.priceMain}
                  </span>
                  <span className={`text-sm font-medium ${isPop ? 'text-slate-300' : 'text-slate-500'}`}>
                    {card.priceUnit}
                  </span>
                </div>

                <div className="mt-2.5 min-h-[42px] space-y-1">
                  {card.savingsBadge && (
                    <span className="inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                      {card.savingsBadge}
                    </span>
                  )}
                  {card.billingSubtext && (
                    <p className={`text-xs font-medium ${isPop ? 'text-slate-300' : 'text-slate-500'}`}>
                      {card.billingSubtext}
                    </p>
                  )}
                </div>

                <ul className="mt-5 mb-7 space-y-3 border-t pt-5 border-slate-200/15">
                  {card.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2.5 text-xs sm:text-[13px] leading-snug">
                      <Check
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          isPop ? 'text-emerald-400' : 'text-emerald-600'
                        }`}
                      />
                      <span className={isPop ? 'text-slate-200' : 'text-slate-700'}>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                onClick={() => handleSelectCard(card)}
                disabled={user?.role === 'superadmin' || (active && Boolean(user))}
                className={`w-full py-3 px-4 rounded-xl text-sm font-bold transition cursor-pointer disabled:cursor-default ${
                  user?.role === 'superadmin'
                    ? isPop
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                    : active && user
                    ? isPop
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : isPop
                    ? 'bg-indigo-500 hover:bg-indigo-400 text-white shadow-sm'
                    : card.planId === 'free'
                    ? 'bg-slate-100 hover:bg-slate-200 text-slate-900 border border-slate-200'
                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                }`}
              >
                {user?.role === 'superadmin'
                  ? 'Included Free Forever (Super Admin) ✓'
                  : active && user
                  ? 'Current Active Plan ✓'
                  : card.ctaLabel}
              </button>
            </div>
          );
        })}
      </div>

      {/* Billing History */}
      {user && invoices.length > 0 && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden max-w-5xl mx-auto">
          <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Receipt className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">Billing History &amp; Invoices</h3>
            </div>
            <span className="text-xs text-slate-500">{user.email}</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase text-[10px] font-bold border-b border-slate-200">
                <tr>
                  <th className="px-6 py-3">Invoice ID</th>
                  <th className="px-6 py-3">Plan</th>
                  <th className="px-6 py-3">Billing Cycle</th>
                  <th className="px-6 py-3">Amount</th>
                  <th className="px-6 py-3">Card / Method</th>
                  <th className="px-6 py-3">Status</th>
                  <th className="px-6 py-3">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50/60">
                    <td className="px-6 py-3 font-mono font-medium text-slate-700">{inv.id}</td>
                    <td className="px-6 py-3 font-bold text-slate-900">
                      {inv.plan === 'pro'
                        ? inv.billingCycle === 'yearly'
                          ? 'Pro Annual'
                          : 'Pro Monthly'
                        : 'Free'}
                    </td>
                    <td className="px-6 py-3 capitalize text-slate-600">{inv.billingCycle}</td>
                    <td className="px-6 py-3 font-mono font-bold text-slate-900">
                      ${inv.amountUsd.toFixed(2)}
                    </td>
                    <td className="px-6 py-3 font-mono text-slate-600">•••• {inv.cardLast4}</td>
                    <td className="px-6 py-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-6 py-3 text-slate-500">
                      {new Date(inv.createdAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Checkout Modal */}
      {checkoutCard && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-base font-bold text-slate-900">Activate {checkoutCard.title}</h3>
                <p className="text-xs text-slate-500">
                  Secure Subscription Checkout · Stripe &amp; bKash/SSLCommerz ready
                </p>
              </div>
              <button
                onClick={() => setCheckoutCard(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={confirmCheckout} className="p-6 space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold text-slate-900">{checkoutCard.title}</div>
                  <div className="text-[11px] text-slate-500">
                    {checkoutCard.planId === 'free'
                      ? 'Free forever'
                      : checkoutCard.billingCycle === 'yearly'
                      ? '$4.99/month · Save 37%'
                      : '$7.99/month · Cancel anytime'}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-lg font-extrabold font-mono text-slate-900">
                    {checkoutCard.planId === 'free'
                      ? '$0'
                      : checkoutCard.billingCycle === 'yearly'
                      ? '$59.99'
                      : '$7.99'}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {checkoutCard.planId === 'free'
                      ? 'forever'
                      : checkoutCard.billingCycle === 'yearly'
                      ? 'billed annually'
                      : 'billed monthly'}
                  </div>
                </div>
              </div>

              {checkoutCard.planId === 'pro' && (
                <>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('stripe')}
                      className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        paymentMethod === 'stripe'
                          ? 'bg-indigo-50 border-indigo-500 text-indigo-800'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <CreditCard className="w-4 h-4" />
                      Stripe Card
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('sslcommerz')}
                      className={`p-2.5 rounded-xl border text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        paymentMethod === 'sslcommerz'
                          ? 'bg-indigo-50 border-indigo-500 text-indigo-800'
                          : 'bg-white border-slate-200 text-slate-600'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4" />
                      bKash / SSLCommerz
                    </button>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                      {paymentMethod === 'stripe' ? 'Card Number' : 'Wallet / Reference Number'}
                    </label>
                    <input
                      type="text"
                      value={cardNumber}
                      onChange={(e) => setCardNumber(e.target.value)}
                      className="w-full px-3.5 py-2.5 text-sm font-mono rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-sm font-bold flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                {checkoutCard.planId === 'free'
                  ? 'Confirm Switch to Free'
                  : `Activate ${checkoutCard.title}`}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
