import { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Sparkles,
  PenTool,
  CreditCard,
  Crown,
  User as UserIcon,
  LogIn,
  LogOut,
  Globe,
  CheckCircle2,
  AlertCircle,
  Info,
  X,
  FolderDown,
} from 'lucide-react';
import { apiFetch, downloadFileViaBlob, setAuthToken } from './api.ts';
import { DICT, type Lang } from './i18n.ts';
import type {
  ClientJob,
  PlanDefinition,
  UsageSummary,
  UserRecord,
} from './types.ts';
import { CleanerStudio } from './components/CleanerStudio.tsx';
import { WritingStudio } from './components/WritingStudio.tsx';
import { PricingBilling } from './components/PricingBilling.tsx';
import { UserAccount } from './components/UserAccount.tsx';
import { AdminPanel } from './components/AdminPanel.tsx';
import { AuthModal } from './components/AuthModal.tsx';

type NavTab = 'studio' | 'writing' | 'pricing' | 'account' | 'admin';

interface ToastMessage {
  id: number;
  text: string;
  tone: 'success' | 'error' | 'info';
}

const DEFAULT_PLAN: PlanDefinition = {
  id: 'free',
  name: 'Free',
  tagline: '$0/forever · No signup required',
  monthlyPrice: 0,
  yearlyPrice: 0,
  annualTotalPrice: 0,
  guestDailyLimit: 1,
  signedInDailyLimit: 3,
  dailyLimit: 1,
  monthlyLimit: 30,
  unlimited: false,
  maxFileSizeMb: 50,
  maxBatchFiles: 3,
  videoEnabled: true,
  urlImportEnabled: true,
  deepNaturalizeEnabled: true,
  cameraExifEnabled: true,
  priorityProcessing: false,
  features: [],
};

const DEFAULT_USAGE: UsageSummary = {
  usedToday: 0,
  usedThisMonth: 0,
  imagesCleanedToday: 0,
  dailyLimit: 1,
  monthlyLimit: 30,
  remainingToday: 1,
  remainingMonth: 30,
  unlimited: false,
  imageUnlimited: true,
  lifetimeFree: false,
};

export default function App() {
  const [lang, setLang] = useState<Lang>('en');
  const [tab, setTab] = useState<NavTab>('studio');
  const [user, setUser] = useState<UserRecord | null>(null);
  const [plan, setPlan] = useState<PlanDefinition>(DEFAULT_PLAN);
  const [plans, setPlans] = useState<PlanDefinition[]>([]);
  const [usage, setUsage] = useState<UsageSummary>(DEFAULT_USAGE);
  const [jobs, setJobs] = useState<ClientJob[]>([]);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const t = DICT[lang];
  const isSuperAdmin = user?.role === 'superadmin';

  const notify = (text: string, tone: 'success' | 'error' | 'info' = 'info') => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, text, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((item) => item.id !== id));
    }, 4500);
  };

  const loadBootstrap = async () => {
    try {
      const [me, files] = await Promise.all([
        apiFetch<{
          user: UserRecord | null;
          plan: PlanDefinition;
          plans: PlanDefinition[];
          usage: UsageSummary;
        }>('/api/me'),
        apiFetch<{ jobs: ClientJob[]; usage: UsageSummary }>('/api/files'),
      ]);
      setUser(me.user);
      setPlan(me.plan);
      setPlans(me.plans);
      setUsage(files.usage || me.usage);
      setJobs(files.jobs || []);
      if (me.user?.role !== 'superadmin' && tab === 'admin') {
        setTab('studio');
      }
    } catch {
      // ignore initial boot error
    }
  };

  useEffect(() => {
    loadBootstrap();
  }, []);

  const handleLogout = async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setTab('studio');
    await loadBootstrap();
    notify('Signed out.', 'info');
  };

  // Role-based clean navigation:
  // - Guests: Cleaner Studio, Pricing
  // - Regular Users: Cleaner Studio, Pricing, My Account
  // - Single Super Admin: Cleaner Studio, Pricing, Super Admin
  const navItems: Array<{ id: NavTab; label: string; icon: typeof Sparkles }> = [
    { id: 'studio', label: t.navStudio, icon: Sparkles },
    { id: 'writing', label: t.navWriting, icon: PenTool },
    { id: 'pricing', label: t.navPricing, icon: CreditCard },
    ...(user && !isSuperAdmin ? [{ id: 'account' as NavTab, label: t.navAccount, icon: UserIcon }] : []),
    ...(isSuperAdmin ? [{ id: 'admin' as NavTab, label: t.navAdmin, icon: Crown }] : []),
  ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/90">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          {/* Brand */}
          <button
            onClick={() => setTab('studio')}
            className="flex items-center gap-2.5 text-left cursor-pointer shrink-0"
          >
            <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shadow-xs">
              <ShieldCheck className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <div className="text-sm font-extrabold text-slate-900 tracking-tight leading-none flex items-center gap-1.5">
                MetaPurge
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-700">
                  AI
                </span>
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5 hidden sm:block">
                {t.brandSubtitle}
              </div>
            </div>
          </button>

          {/* Navigation Tabs */}
          <nav className="hidden md:flex items-center gap-1 bg-slate-100 p-1 rounded-xl border border-slate-200/80">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <Icon
                    className={`w-3.5 h-3.5 ${
                      active
                        ? item.id === 'admin'
                          ? 'text-amber-500'
                          : 'text-indigo-600'
                        : 'text-slate-400'
                    }`}
                  />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Right Controls */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => {
                downloadFileViaBlob('/api/files/project-source.zip', 'metapurge-ai-source.zip').catch((e) => {
                  notify(e instanceof Error ? e.message : 'ZIP download failed', 'error');
                });
                notify('Downloading metapurge-ai-source.zip…', 'success');
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-xs font-bold text-indigo-700 transition cursor-pointer"
              title="Download full project source code ZIP for GitHub"
            >
              <FolderDown className="w-3.5 h-3.5 text-indigo-600" />
              <span className="hidden sm:inline">Source ZIP</span>
            </button>

            <button
              onClick={() => setLang((l) => (l === 'en' ? 'bn' : 'en'))}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition cursor-pointer"
              title="Switch English / বাংলা"
            >
              <Globe className="w-3.5 h-3.5 text-indigo-600" />
              {lang === 'en' ? 'বাংলা' : 'EN'}
            </button>

            {user ? (
              <div className="flex items-center gap-2">
                {isSuperAdmin ? (
                  <button
                    onClick={() => setTab('admin')}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-[11px] font-bold text-amber-800 cursor-pointer"
                  >
                    <Crown className="w-3.5 h-3.5 text-amber-600" />
                    Super Admin · Free Forever
                  </button>
                ) : (
                  <button
                    onClick={() => setTab('pricing')}
                    className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-indigo-50 border border-indigo-200 text-[11px] font-bold text-indigo-700 cursor-pointer"
                  >
                    {user.plan === 'pro'
                      ? user.billingCycle === 'yearly'
                        ? 'Pro Annual'
                        : 'Pro Monthly'
                      : 'Free Plan'}
                  </button>
                )}

                <div className="hidden lg:block text-right leading-tight">
                  <div className="text-xs font-bold text-slate-900">{user.name}</div>
                  <div className="text-[10px] text-slate-500">{user.email}</div>
                </div>
                <button
                  onClick={handleLogout}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-600 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                  title={t.signOut}
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t.signOut}</span>
                </button>
              </div>
            ) : (
              <button
                onClick={() => setAuthModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" />
                {t.signIn}
              </button>
            )}
          </div>
        </div>

        {/* Mobile Nav Strip */}
        <div className="md:hidden border-t border-slate-200 px-3 py-2 flex items-center gap-1 overflow-x-auto bg-slate-50">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer ${
                  active ? 'bg-slate-900 text-white' : 'text-slate-600 bg-white border border-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {tab === 'studio' && (
          <CleanerStudio
            lang={lang}
            userSignedIn={Boolean(user)}
            jobs={jobs}
            plan={plan}
            usage={usage}
            onJobsAdded={(newJobs, nextUsage) => {
              setJobs((prev) => [...newJobs, ...prev]);
              setUsage(nextUsage);
            }}
            onJobUpdated={(updated, nextUsage) => {
              setJobs((prev) => prev.map((j) => (j.id === updated.id ? updated : j)));
              setUsage(nextUsage);
            }}
            onJobsBatchUpdated={(updatedList, nextUsage) => {
              const map = new Map(updatedList.map((j) => [j.id, j]));
              setJobs((prev) => prev.map((j) => map.get(j.id) || j));
              setUsage(nextUsage);
            }}
            onJobDeleted={(id) => {
              setJobs((prev) => prev.filter((j) => j.id !== id));
            }}
            onNotify={notify}
            onOpenPricing={() => setTab('pricing')}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}

        {tab === 'writing' && <WritingStudio onNotify={notify} />}

        {tab === 'pricing' && (
          <PricingBilling
            user={user}
            plans={plans}
            currentPlan={plan}
            onPlanChanged={(res) => {
              setUser(res.user);
              setPlan(res.plan);
              setUsage(res.usage);
            }}
            onRequireAuth={() => setAuthModalOpen(true)}
            onStartFree={() => setTab('studio')}
            onNotify={notify}
          />
        )}

        {tab === 'account' && user && !isSuperAdmin && (
          <UserAccount
            user={user}
            onOpenPricing={() => setTab('pricing')}
            onNotify={notify}
          />
        )}

        {tab === 'admin' && isSuperAdmin && (
          <AdminPanel user={user} onNotify={notify} />
        )}
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex items-center gap-2 font-medium text-slate-700">
            <ShieldCheck className="w-4 h-4 text-emerald-600" />
            MetaPurge AI · Facebook AI Label &amp; Metadata Sanitizer
          </div>
          <div>
            Strips C2PA · IPTC DigitalSourceType · XMP · EXIF · GPS · PNG Chunks · MP4/MOV Atoms
          </div>
        </div>
      </footer>

      {/* Auth Modal */}
      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onSuccess={async (payload) => {
          setUser(payload.user);
          setPlan(payload.plan);
          setUsage(payload.usage);
          await loadBootstrap();
          if (payload.user.role === 'superadmin') {
            setTab('admin');
            notify('Signed in as Super Admin.', 'success');
          } else {
            notify(`Welcome, ${payload.user.name}!`, 'success');
          }
        }}
      />

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-4 right-4 z-50 space-y-2 max-w-sm w-full px-4 sm:px-0">
          {toasts.map((toast) => (
            <div
              key={toast.id}
              className={`rounded-xl px-4 py-3 shadow-lg border text-xs font-semibold flex items-start gap-2.5 ${
                toast.tone === 'success'
                  ? 'bg-emerald-950 text-emerald-50 border-emerald-800'
                  : toast.tone === 'error'
                  ? 'bg-red-950 text-red-50 border-red-800'
                  : 'bg-slate-900 text-slate-50 border-slate-700'
              }`}
            >
              {toast.tone === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : toast.tone === 'error' ? (
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              ) : (
                <Info className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />
              )}
              <span className="flex-1 leading-relaxed">{toast.text}</span>
              <button
                onClick={() => setToasts((prev) => prev.filter((item) => item.id !== toast.id))}
                className="text-white/60 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
