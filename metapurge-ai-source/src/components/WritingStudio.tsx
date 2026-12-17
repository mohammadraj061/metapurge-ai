import { useEffect, useState } from 'react';
import {
  PenTool,
  FolderKanban,
  Search,
  Plus,
  Save,
  ExternalLink,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  Image as ImageIcon,
  Send,
  Globe,
  Code,
  Eye,
  Copy,
  X,
  BarChart3,
  ListChecks,
  Clock,
  RotateCcw,
  Ban,
} from 'lucide-react';
import { apiFetch } from '../api.ts';

interface SerpPalStatus {
  connected: boolean;
  serverUrl: string;
  keyPreview: string;
  serverName?: string;
  serverVersion?: string;
  toolCount: number;
  error?: string;
}

interface SerpPalProject {
  id: string;
  name: string;
  domain?: string;
  role?: string;
  articles?: number;
  avgScore?: number | null;
}

interface SerpPalArticleSummary {
  id: string;
  projectId: string;
  projectName?: string;
  keyword: string;
  title?: string;
  score?: number | null;
  words?: number;
  state?: string;
  analysisStatus?: string;
  targetUrl?: string;
  updatedAt?: string;
}

interface SerpPalArticleDetail {
  id: string;
  projectId: string;
  projectName?: string;
  keyword: string;
  title?: string;
  metaDescription?: string;
  score?: number | null;
  words?: number;
  state?: string;
  editorUrl?: string;
  analysisStatus?: string;
  contentHtml?: string;
  headings?: Array<{ level: number; text: string }>;
  seoGuide?: {
    targetScore?: number;
    targetWords?: number;
    competitorScores?: { best?: number; median?: number };
    parts?: Record<string, number | null>;
    termsToAdd?: string[];
    termsOverused?: string[];
    headingTerms?: string[];
    topicsMissing?: string[];
    questions?: string[];
    tips?: string[];
  };
}

interface SerpPalSite {
  id: string;
  name?: string;
  url?: string;
  type?: string;
}

interface SerpPalMediaItem {
  id: string;
  url?: string;
  kind?: string;
  alt?: string;
  name?: string;
  createdAt?: string;
}

interface SerpPalPostItem {
  id: string;
  title?: string;
  status?: string;
  siteName?: string;
  liveUrl?: string;
  scheduledAt?: string;
  publishedAt?: string;
  error?: string;
}

interface Props {
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
}

function scoreColor(score?: number | null): string {
  if (score === null || score === undefined) return 'bg-slate-100 text-slate-600 border-slate-200';
  if (score >= 75) return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (score >= 45) return 'bg-amber-50 text-amber-800 border-amber-200';
  return 'bg-red-50 text-red-700 border-red-200';
}

export function WritingStudio({ onNotify }: Props) {
  const [subTab, setSubTab] = useState<'editor' | 'media' | 'publishing'>('editor');
  const [status, setStatus] = useState<SerpPalStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(true);

  const [projects, setProjects] = useState<SerpPalProject[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [articles, setArticles] = useState<SerpPalArticleSummary[]>([]);
  const [loadingArticles, setLoadingArticles] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'todo' | 'published'>('all');

  const [activeArticle, setActiveArticle] = useState<SerpPalArticleDetail | null>(null);
  const [loadingArticle, setLoadingArticle] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editMeta, setEditMeta] = useState('');
  const [editHtml, setEditHtml] = useState('');
  const [editorView, setEditorView] = useState<'html' | 'preview'>('html');
  const [savingArticle, setSavingArticle] = useState(false);

  // Keyword analysis modal
  const [analyzeOpen, setAnalyzeOpen] = useState(false);
  const [newKeyword, setNewKeyword] = useState('');
  const [newLocation, setNewLocation] = useState('2840');
  const [newLanguage, setNewLanguage] = useState('en');
  const [analyzing, setAnalyzing] = useState(false);

  // Media & Graphics
  const [mediaItems, setMediaItems] = useState<SerpPalMediaItem[]>([]);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [mediaUrlInput, setMediaUrlInput] = useState('');
  const [mediaAltInput, setMediaAltInput] = useState('');
  const [addingMedia, setAddingMedia] = useState(false);

  const [graphicKind, setGraphicKind] = useState<'hero' | 'steps' | 'checklist'>('hero');
  const [graphicTitle, setGraphicTitle] = useState('');
  const [graphicSub, setGraphicSub] = useState('');
  const [graphicItemsText, setGraphicItemsText] = useState('');
  const [creatingGraphic, setCreatingGraphic] = useState(false);

  // Sites & Publishing
  const [sites, setSites] = useState<SerpPalSite[]>([]);
  const [posts, setPosts] = useState<SerpPalPostItem[]>([]);
  const [loadingPub, setLoadingPub] = useState(false);
  const [publishModalOpen, setPublishModalOpen] = useState(false);
  const [publishSiteId, setPublishSiteId] = useState('');
  const [publishDraft, setPublishDraft] = useState(true);
  const [publishWhen, setPublishWhen] = useState('');
  const [publishing, setPublishing] = useState(false);

  const boot = async () => {
    setLoadingStatus(true);
    try {
      const st = await apiFetch<SerpPalStatus>('/api/writing/status');
      setStatus(st);
      if (st.connected) {
        const projRes = await apiFetch<{ projects?: SerpPalProject[] }>('/api/writing/projects');
        const list = projRes.projects || [];
        setProjects(list);
        if (list.length > 0) {
          setSelectedProjectId((prev) => prev || list[0].id);
        }
      }
    } catch (err) {
      setStatus({
        connected: false,
        serverUrl: 'https://serppal.com/mcp',
        keyPreview: '',
        toolCount: 0,
        error: err instanceof Error ? err.message : 'Connection failed',
      });
    } finally {
      setLoadingStatus(false);
    }
  };

  useEffect(() => {
    boot();
  }, []);

  const fetchArticles = async (projectId = selectedProjectId, search = searchQuery, filter = statusFilter) => {
    if (!status?.connected) return;
    setLoadingArticles(true);
    try {
      const qs = new URLSearchParams();
      if (projectId) qs.set('project_id', projectId);
      if (search.trim()) qs.set('search', search.trim());
      if (filter !== 'all') qs.set('status', filter);
      qs.set('limit', '30');
      const res = await apiFetch<{ articles?: SerpPalArticleSummary[] }>(
        `/api/writing/articles?${qs.toString()}`
      );
      setArticles(res.articles || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load articles.', 'error');
    } finally {
      setLoadingArticles(false);
    }
  };

  useEffect(() => {
    if (status?.connected) {
      fetchArticles(selectedProjectId, searchQuery, statusFilter);
    }
  }, [status?.connected, selectedProjectId, statusFilter]);

  const openArticle = async (id: string) => {
    setLoadingArticle(true);
    try {
      const data = await apiFetch<SerpPalArticleDetail>(`/api/writing/articles/${id}`);
      setActiveArticle(data);
      setEditTitle(data.title || '');
      setEditMeta(data.metaDescription || '');
      setEditHtml(data.contentHtml || '');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load article details.', 'error');
    } finally {
      setLoadingArticle(false);
    }
  };

  const handleSaveArticle = async () => {
    if (!activeArticle) return;
    setSavingArticle(true);
    try {
      await apiFetch(`/api/writing/articles/${activeArticle.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          title: editTitle,
          meta: editMeta,
          content_html: editHtml,
        }),
      });
      onNotify('Article saved & SEO content score recalculated!', 'success');
      await openArticle(activeArticle.id);
      await fetchArticles();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed.', 'error');
    } finally {
      setSavingArticle(false);
    }
  };

  const handleAnalyzeKeyword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProjectId || !newKeyword.trim()) return;
    setAnalyzing(true);
    try {
      await apiFetch('/api/writing/analyze', {
        method: 'POST',
        body: JSON.stringify({
          project_id: selectedProjectId,
          keyword: newKeyword.trim(),
          location: Number(newLocation),
          language: newLanguage,
        }),
      });
      setAnalyzeOpen(false);
      setNewKeyword('');
      onNotify(
        'Keyword SEO analysis started! SerpPal builds the competitor brief in 2–4 minutes.',
        'success'
      );
      await fetchArticles();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Keyword analysis failed.', 'error');
    } finally {
      setAnalyzing(false);
    }
  };

  const loadMediaLibrary = async () => {
    setLoadingMedia(true);
    try {
      const res = await apiFetch<{ media?: SerpPalMediaItem[]; items?: SerpPalMediaItem[] }>(
        '/api/writing/media'
      );
      setMediaItems(res.media || res.items || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load media library.', 'error');
    } finally {
      setLoadingMedia(false);
    }
  };

  const loadPublishing = async () => {
    setLoadingPub(true);
    try {
      const [sitesRes, postsRes] = await Promise.all([
        selectedProjectId
          ? apiFetch<{ sites?: SerpPalSite[] }>(`/api/writing/sites?project_id=${selectedProjectId}`)
          : Promise.resolve({ sites: [] }),
        apiFetch<{ posts?: SerpPalPostItem[] }>(
          selectedProjectId ? `/api/writing/posts?project_id=${selectedProjectId}` : '/api/writing/posts'
        ),
      ]);
      const siteList = sitesRes.sites || [];
      setSites(siteList);
      if (siteList.length > 0 && !publishSiteId) setPublishSiteId(siteList[0].id);
      setPosts(postsRes.posts || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to load publishing queue.', 'error');
    } finally {
      setLoadingPub(false);
    }
  };

  useEffect(() => {
    if (!status?.connected) return;
    if (subTab === 'media') loadMediaLibrary();
    if (subTab === 'publishing') loadPublishing();
  }, [subTab, status?.connected, selectedProjectId]);

  const handleAddMediaUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mediaUrlInput.trim()) return;
    setAddingMedia(true);
    try {
      await apiFetch('/api/writing/media/url', {
        method: 'POST',
        body: JSON.stringify({ url: mediaUrlInput.trim(), alt: mediaAltInput.trim() || undefined }),
      });
      setMediaUrlInput('');
      setMediaAltInput('');
      onNotify('Media added to your SerpPal library!', 'success');
      await loadMediaLibrary();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to add media.', 'error');
    } finally {
      setAddingMedia(false);
    }
  };

  const handleCreateGraphic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!graphicTitle.trim()) return;
    setCreatingGraphic(true);
    try {
      const lines = graphicItemsText
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter(Boolean);

      const payload: Record<string, unknown> = {
        kind: graphicKind,
        title: graphicTitle.trim(),
      };
      if (graphicKind === 'hero') {
        if (graphicSub.trim()) payload.sub = graphicSub.trim();
        if (lines.length > 0) payload.chips = lines.slice(0, 4);
      } else if (graphicKind === 'checklist') {
        payload.items = lines.length >= 3 ? lines.slice(0, 7) : ['Research target keyword', 'Optimize headings & terms', 'Publish clean media'];
      } else if (graphicKind === 'steps') {
        payload.items = (lines.length >= 3 ? lines.slice(0, 6) : ['Step 1: Analyze', 'Step 2: Write', 'Step 3: Publish']).map((line) => {
          const [t, d] = line.split('|').map((s) => s.trim());
          return { t: t || line, d: d || 'Actionable execution step' };
        });
      }

      await apiFetch('/api/writing/graphics', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setGraphicTitle('');
      setGraphicSub('');
      setGraphicItemsText('');
      onNotify('1200×675 WebP article graphic created in SerpPal Media Library!', 'success');
      await loadMediaLibrary();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create graphic.', 'error');
    } finally {
      setCreatingGraphic(false);
    }
  };

  const handlePublishArticle = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeArticle || !publishSiteId) return;
    setPublishing(true);
    try {
      await apiFetch('/api/writing/publish', {
        method: 'POST',
        body: JSON.stringify({
          article_id: activeArticle.id,
          site_id: publishSiteId,
          as_draft: publishDraft,
          when: publishWhen.trim() || undefined,
        }),
      });
      setPublishModalOpen(false);
      onNotify(publishDraft ? 'Article sent as draft to your site!' : 'Article published/scheduled!', 'success');
      await loadPublishing();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Publish failed.', 'error');
    } finally {
      setPublishing(false);
    }
  };

  const handlePostAction = async (postId: string, action: 'cancel' | 'retry' | 'reschedule') => {
    try {
      await apiFetch(`/api/writing/posts/${postId}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, when: action === 'reschedule' ? 'now' : undefined }),
      });
      onNotify(`Post ${action} request succeeded.`, 'success');
      await loadPublishing();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Action failed.', 'error');
    }
  };

  const insertSnippet = (snippet: string) => {
    setEditHtml((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${snippet}`);
  };

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-6 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-500/20 text-indigo-200 border border-indigo-400/30">
              <PenTool className="w-3 h-3" />
              SerpPal SEO Writing &amp; Publishing Suite
            </span>
            {loadingStatus ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-white/10 text-slate-300">
                <Loader2 className="w-3 h-3 animate-spin" />
                Connecting MCP…
              </span>
            ) : status?.connected ? (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                <CheckCircle2 className="w-3 h-3" />
                MCP Connected · {status.toolCount} Tools Live
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-500/20 text-red-300 border border-red-400/30">
                <AlertCircle className="w-3 h-3" />
                Disconnected
              </span>
            )}
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
            SEO Writing Studio &amp; Competitor Content Optimizer
          </h1>
          <p className="text-xs text-slate-300">
            Analyze Google keywords, write &amp; optimize articles with live 0–100 SEO scores, generate
            1200×675 WebP graphics, and publish directly to connected sites.
          </p>
        </div>

        {/* Sub-tab Switcher */}
        <div className="flex items-center gap-1.5 bg-white/10 p-1 rounded-xl border border-white/10 self-start lg:self-center shrink-0">
          {[
            { id: 'editor' as const, label: 'Articles & SEO', icon: PenTool },
            { id: 'media' as const, label: 'Graphics & Media', icon: ImageIcon },
            { id: 'publishing' as const, label: 'Sites & Posts', icon: Send },
          ].map((item) => {
            const Icon = item.icon;
            const active = subTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setSubTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-bold transition cursor-pointer ${
                  active ? 'bg-white text-slate-900' : 'text-slate-200 hover:bg-white/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {!loadingStatus && status && !status.connected && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-center space-y-2">
          <AlertCircle className="w-6 h-6 text-red-600 mx-auto" />
          <h3 className="text-sm font-bold text-red-900">Unable to connect to SerpPal MCP</h3>
          <p className="text-xs text-red-700">{status.error}</p>
          <button
            onClick={boot}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 text-white text-xs font-bold cursor-pointer mt-2"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry Connection
          </button>
        </div>
      )}

      {/* SUBTAB 1: ARTICLES & SEO EDITOR */}
      {status?.connected && subTab === 'editor' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left Rail: Projects + Article List */}
          <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="p-4 border-b border-slate-100 space-y-3 bg-slate-50/70">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <FolderKanban className="w-4 h-4 text-indigo-600" />
                  Project
                </div>
                <button
                  onClick={() => setAnalyzeOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Keyword
                </button>
              </div>

              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-800"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({p.articles ?? 0})
                  </option>
                ))}
              </select>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') fetchArticles();
                  }}
                  placeholder="Search keyword or title…"
                  className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-1 bg-slate-200/70 p-0.5 rounded-lg">
                {(['all', 'todo', 'published'] as const).map((st) => (
                  <button
                    key={st}
                    onClick={() => setStatusFilter(st)}
                    className={`py-1 rounded-md text-[11px] font-bold capitalize cursor-pointer ${
                      statusFilter === st ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            <div className="max-h-[560px] overflow-y-auto divide-y divide-slate-100">
              {loadingArticles ? (
                <div className="p-8 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-indigo-600" />
                  Loading articles…
                </div>
              ) : articles.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  No articles found. Click &quot;+ New Keyword&quot; to analyze a topic.
                </div>
              ) : (
                articles.map((art) => {
                  const isSelected = activeArticle?.id === art.id;
                  return (
                    <button
                      key={art.id}
                      onClick={() => openArticle(art.id)}
                      className={`w-full text-left p-3.5 transition cursor-pointer ${
                        isSelected ? 'bg-indigo-50/80 border-l-4 border-indigo-600' : 'hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                          {art.title || art.keyword}
                        </div>
                        <span
                          className={`shrink-0 text-[11px] font-mono font-extrabold px-2 py-0.5 rounded-md border ${scoreColor(
                            art.score
                          )}`}
                        >
                          {art.score ?? '—'}
                        </span>
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
                        <span className="truncate max-w-[150px] font-mono text-indigo-700/80">
                          {art.keyword}
                        </span>
                        <span>{art.words ?? 0} w</span>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          {/* Middle: Article SEO Editor */}
          <div className="lg:col-span-6 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            {loadingArticle ? (
              <div className="p-16 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-5 h-5 animate-spin text-indigo-600" />
                Loading article &amp; competitor SEO guide…
              </div>
            ) : !activeArticle ? (
              <div className="p-14 text-center space-y-2.5">
                <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto">
                  <PenTool className="w-6 h-6" />
                </div>
                <h3 className="text-sm font-bold text-slate-900">Select an article to write &amp; optimize</h3>
                <p className="text-xs text-slate-500 max-w-sm mx-auto">
                  Pick any article from your SerpPal project on the left to view its real-time SEO
                  content score, competitor keywords, and live HTML editor.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {/* Editor Top Bar */}
                <div className="px-5 py-3.5 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[11px] font-mono font-bold text-indigo-600 uppercase">
                      Target Keyword: {activeArticle.keyword}
                    </div>
                    <div className="text-xs text-slate-500 flex items-center gap-2 mt-0.5">
                      <span>{activeArticle.words ?? 0} words</span>
                      <span>•</span>
                      <span>Score: {activeArticle.score ?? 0}/100</span>
                      {activeArticle.editorUrl && (
                        <>
                          <span>•</span>
                          <a
                            href={activeArticle.editorUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-indigo-600 hover:underline font-semibold"
                          >
                            Open in SerpPal
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={async () => {
                        await loadPublishing();
                        setPublishModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5 text-indigo-600" />
                      Publish
                    </button>
                    <button
                      onClick={handleSaveArticle}
                      disabled={savingArticle}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-60 cursor-pointer"
                    >
                      {savingArticle ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      Save &amp; Score
                    </button>
                  </div>
                </div>

                {/* Title & Meta Description */}
                <div className="p-5 space-y-3.5">
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-700">SEO Title</label>
                      <span className="text-[11px] font-mono text-slate-400">
                        {editTitle.length} chars
                      </span>
                    </div>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      placeholder="Compelling SEO article title…"
                      className="w-full px-3.5 py-2 text-sm font-semibold rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-xs font-bold text-slate-700">Meta Description</label>
                      <span
                        className={`text-[11px] font-mono ${
                          editMeta.length >= 140 && editMeta.length <= 165
                            ? 'text-emerald-600 font-bold'
                            : 'text-slate-400'
                        }`}
                      >
                        {editMeta.length} / 155 chars
                      </span>
                    </div>
                    <textarea
                      rows={2}
                      value={editMeta}
                      onChange={(e) => setEditMeta(e.target.value)}
                      placeholder="150-160 character SEO summary…"
                      className="w-full px-3.5 py-2 text-xs rounded-xl border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Content Toolbar & Body */}
                <div className="p-5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => insertSnippet('<h2>Section Heading</h2>')}
                        className="px-2 py-1 rounded-md text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      >
                        + H2
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('<h3>Subheading</h3>')}
                        className="px-2 py-1 rounded-md text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      >
                        + H3
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('<p>Write your paragraph here.</p>')}
                        className="px-2 py-1 rounded-md text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      >
                        + Paragraph
                      </button>
                      <button
                        type="button"
                        onClick={() => insertSnippet('<ul>\n  <li>Key point one</li>\n  <li>Key point two</li>\n</ul>')}
                        className="px-2 py-1 rounded-md text-[11px] font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                      >
                        + List
                      </button>
                    </div>

                    <div className="inline-flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setEditorView('html')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                          editorView === 'html' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        <Code className="w-3 h-3" />
                        HTML
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditorView('preview')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-bold cursor-pointer ${
                          editorView === 'preview' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'
                        }`}
                      >
                        <Eye className="w-3 h-3" />
                        Preview
                      </button>
                    </div>
                  </div>

                  {editorView === 'html' ? (
                    <textarea
                      rows={16}
                      value={editHtml}
                      onChange={(e) => setEditHtml(e.target.value)}
                      placeholder="<h2>Introduction</h2><p>Start writing your SEO-optimized article…</p>"
                      className="w-full p-3.5 rounded-xl border border-slate-300 text-xs font-mono text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  ) : (
                    <div
                      className="min-h-[340px] max-h-[480px] overflow-y-auto p-5 rounded-xl border border-slate-200 bg-slate-50/60 text-sm text-slate-800 space-y-3 [&_h2]:text-lg [&_h2]:font-extrabold [&_h2]:text-slate-900 [&_h3]:text-base [&_h3]:font-bold [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5"
                      dangerouslySetInnerHTML={{
                        __html: editHtml || '<p class="text-slate-400">No content yet.</p>',
                      }}
                    />
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Right Rail: Live SerpPal SEO Guide */}
          <div className="lg:col-span-3 bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-5">
            <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
              <BarChart3 className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">Competitor SEO Guide</h3>
            </div>

            {!activeArticle?.seoGuide ? (
              <p className="text-xs text-slate-400">
                Open an article to see live SerpPal competitor terms, target word count, and missing
                topics.
              </p>
            ) : (
              <>
                {/* Score Gauge */}
                <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-semibold text-slate-600">SEO Content Score</span>
                    <span className="text-2xl font-extrabold font-mono text-indigo-600">
                      {activeArticle.score ?? 0}
                      <span className="text-xs text-slate-400 font-normal">
                        /{activeArticle.seoGuide.targetScore ?? 80} target
                      </span>
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-200 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 rounded-full transition-all"
                      style={{ width: `${Math.min(100, activeArticle.score ?? 0)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>Words: {activeArticle.words ?? 0}</span>
                    <span>Target: ~{activeArticle.seoGuide.targetWords ?? 1000}w</span>
                  </div>
                </div>

                {/* Terms to Add */}
                {activeArticle.seoGuide.termsToAdd && activeArticle.seoGuide.termsToAdd.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-slate-800 flex items-center justify-between">
                      <span>Terms to Add</span>
                      <span className="text-[10px] text-slate-400">Click to insert</span>
                    </div>
                    <div className="flex flex-wrap gap-1.5 max-h-48 overflow-y-auto pr-1">
                      {activeArticle.seoGuide.termsToAdd.slice(0, 24).map((term) => {
                        const cleanWord = term.split('(')[0].trim();
                        return (
                          <button
                            key={term}
                            type="button"
                            onClick={() => {
                              insertSnippet(cleanWord + ' ');
                              onNotify(`Inserted "${cleanWord}"`, 'info');
                            }}
                            className="text-[11px] font-medium px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 transition cursor-pointer text-left"
                          >
                            {term}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Missing Topics */}
                {activeArticle.seoGuide.topicsMissing && activeArticle.seoGuide.topicsMissing.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-slate-800">Missing Topics</div>
                    <ul className="space-y-1.5 text-xs text-slate-600">
                      {activeArticle.seoGuide.topicsMissing.slice(0, 6).map((topic) => (
                        <li
                          key={topic}
                          className="p-2 rounded-lg bg-amber-50/70 border border-amber-200/70 text-[11px] text-amber-900"
                        >
                          {topic}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Tips */}
                {activeArticle.seoGuide.tips && activeArticle.seoGuide.tips.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-xs font-bold text-slate-800">Actionable SEO Tips</div>
                    <ul className="space-y-1.5">
                      {activeArticle.seoGuide.tips.slice(0, 5).map((tip) => (
                        <li key={tip} className="text-[11px] text-slate-600 flex items-start gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-indigo-500 shrink-0 mt-0.5" />
                          <span>{tip}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: GRAPHICS & MEDIA LIBRARY */}
      {status?.connected && subTab === 'media' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Create Graphic + Add URL */}
          <div className="lg:col-span-5 space-y-5">
            <form
              onSubmit={handleCreateGraphic}
              className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4"
            >
              <div className="flex items-center gap-2 border-b border-slate-100 pb-3">
                <ListChecks className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Create 1200×675 Article Graphic (WebP)
                </h3>
              </div>

              <div className="grid grid-cols-3 gap-2">
                {(['hero', 'steps', 'checklist'] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setGraphicKind(k)}
                    className={`py-2 rounded-xl border text-xs font-bold capitalize cursor-pointer ${
                      graphicKind === k
                        ? 'bg-indigo-50 border-indigo-500 text-indigo-800'
                        : 'bg-white border-slate-200 text-slate-600'
                    }`}
                  >
                    {k}
                  </button>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Graphic Title</label>
                <input
                  type="text"
                  required
                  value={graphicTitle}
                  onChange={(e) => setGraphicTitle(e.target.value)}
                  placeholder="e.g. 5 Proven Steps to Reduce Belly Fat"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                />
              </div>

              {graphicKind === 'hero' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Subtitle (optional)
                  </label>
                  <input
                    type="text"
                    value={graphicSub}
                    onChange={(e) => setGraphicSub(e.target.value)}
                    placeholder="Evidence-backed nutrition & lifestyle guide"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
                  />
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {graphicKind === 'hero'
                    ? 'Badge Chips (one per line, max 4)'
                    : graphicKind === 'steps'
                    ? 'Steps (one per line: Title | Short description)'
                    : 'Checklist Items (one per line, 3–7 items)'}
                </label>
                <textarea
                  rows={4}
                  value={graphicItemsText}
                  onChange={(e) => setGraphicItemsText(e.target.value)}
                  placeholder={
                    graphicKind === 'steps'
                      ? 'Analyze Keyword | Run competitor SERP brief\nOptimize Copy | Add missing semantic terms\nPublish | Push live to WordPress'
                      : 'High Protein Meals\nDaily Walking\nQuality Sleep'
                  }
                  className="w-full p-3 text-xs rounded-xl border border-slate-300"
                />
              </div>

              <button
                type="submit"
                disabled={creatingGraphic}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {creatingGraphic && <Loader2 className="w-4 h-4 animate-spin" />}
                Generate WebP Graphic in SerpPal
              </button>
            </form>

            <form
              onSubmit={handleAddMediaUrl}
              className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-3"
            >
              <h3 className="text-sm font-bold text-slate-900">Import Media by Public URL</h3>
              <input
                type="url"
                required
                value={mediaUrlInput}
                onChange={(e) => setMediaUrlInput(e.target.value)}
                placeholder="https://example.com/photo.jpg"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
              <input
                type="text"
                value={mediaAltInput}
                onChange={(e) => setMediaAltInput(e.target.value)}
                placeholder="Alt text (optional)"
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
              />
              <button
                type="submit"
                disabled={addingMedia}
                className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                {addingMedia && <Loader2 className="w-4 h-4 animate-spin" />}
                Add to SerpPal Library
              </button>
            </form>
          </div>

          {/* Media Gallery */}
          <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">
                SerpPal Media Library ({mediaItems.length})
              </h3>
              <button
                onClick={loadMediaLibrary}
                className="text-xs font-semibold text-indigo-600 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>
            {loadingMedia ? (
              <div className="p-10 text-center text-xs text-slate-500">Loading media library…</div>
            ) : mediaItems.length === 0 ? (
              <div className="p-10 text-center text-xs text-slate-500">
                No media items in SerpPal yet. Generate a WebP graphic or import a URL on the left.
              </div>
            ) : (
              <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-4 max-h-[580px] overflow-y-auto">
                {mediaItems.map((m) => (
                  <div
                    key={m.id}
                    className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50 flex flex-col"
                  >
                    {m.url && (
                      <img
                        src={m.url}
                        alt={m.alt || m.name || 'Media'}
                        className="w-full h-36 object-cover bg-slate-900"
                      />
                    )}
                    <div className="p-3 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 truncate">
                          {m.alt || m.name || m.id}
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">{m.id}</div>
                      </div>
                      {m.url && (
                        <button
                          onClick={async () => {
                            await navigator.clipboard.writeText(
                              `<img src="${m.url}" alt="${m.alt || ''}" />`
                            );
                            onNotify('Copied <img> HTML tag!', 'success');
                          }}
                          className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-indigo-50 text-indigo-600 cursor-pointer shrink-0"
                          title="Copy HTML <img> tag"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 3: CONNECTED SITES & POSTS QUEUE */}
      {status?.connected && subTab === 'publishing' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center gap-2">
              <Globe className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">Connected Sites ({sites.length})</h3>
            </div>
            {loadingPub ? (
              <div className="p-6 text-center text-xs text-slate-500">Loading sites…</div>
            ) : sites.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500">
                No WordPress or Webhook sites connected to this SerpPal project yet. Connect a site in
                your SerpPal account to publish in 1 click.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {sites.map((s) => (
                  <div key={s.id} className="p-4">
                    <div className="text-xs font-bold text-slate-900">{s.name || s.url || s.id}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{s.url}</div>
                    {s.type && (
                      <span className="inline-block mt-1.5 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase bg-indigo-50 text-indigo-700">
                        {s.type}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-indigo-600" />
                <h3 className="text-sm font-bold text-slate-900">
                  Published &amp; Scheduled Posts ({posts.length})
                </h3>
              </div>
              <button
                onClick={loadPublishing}
                className="text-xs font-semibold text-indigo-600 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh
              </button>
            </div>
            {loadingPub ? (
              <div className="p-8 text-center text-xs text-slate-500">Loading posts…</div>
            ) : posts.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No posts published or scheduled yet. Open an article in the Editor tab and click
                &quot;Publish&quot;.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {posts.map((post) => (
                  <div
                    key={post.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        {post.title || `Post ${post.id}`}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-2">
                        <span className="uppercase font-bold text-indigo-600">{post.status}</span>
                        {post.siteName && <span>• {post.siteName}</span>}
                        {post.liveUrl && (
                          <a
                            href={post.liveUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-emerald-600 hover:underline inline-flex items-center gap-0.5"
                          >
                            View Live <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {(post.status === 'scheduled' || post.status === 'failed') && (
                        <>
                          <button
                            onClick={() => handlePostAction(post.id, 'reschedule')}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-bold cursor-pointer"
                          >
                            Publish Now
                          </button>
                          <button
                            onClick={() => handlePostAction(post.id, 'retry')}
                            className="p-1.5 rounded-lg bg-slate-100 text-slate-600 cursor-pointer"
                            title="Retry"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handlePostAction(post.id, 'cancel')}
                            className="p-1.5 rounded-lg bg-red-50 text-red-600 cursor-pointer"
                            title="Cancel"
                          >
                            <Ban className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Analyze New Keyword */}
      {analyzeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900">Analyze New SEO Keyword</h3>
              <button
                onClick={() => setAnalyzeOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAnalyzeKeyword} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Target Keyword
                </label>
                <input
                  type="text"
                  required
                  value={newKeyword}
                  onChange={(e) => setNewKeyword(e.target.value)}
                  placeholder="e.g. best ai metadata cleaner for facebook"
                  className="w-full px-3.5 py-2.5 text-sm rounded-xl border border-slate-300"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Country</label>
                  <select
                    value={newLocation}
                    onChange={(e) => setNewLocation(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="2840">United States</option>
                    <option value="2826">United Kingdom</option>
                    <option value="2050">Bangladesh</option>
                    <option value="2356">India</option>
                    <option value="2124">Canada</option>
                    <option value="2036">Australia</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Language</label>
                  <select
                    value={newLanguage}
                    onChange={(e) => setNewLanguage(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                  >
                    <option value="en">English (en)</option>
                    <option value="bn">Bengali (bn)</option>
                    <option value="es">Spanish (es)</option>
                    <option value="de">German (de)</option>
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={analyzing}
                className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                {analyzing && <Loader2 className="w-4 h-4 animate-spin" />}
                Start Competitor Analysis
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Publish Article */}
      {publishModalOpen && activeArticle && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-bold text-slate-900">Publish Article via SerpPal</h3>
              <button
                onClick={() => setPublishModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handlePublishArticle} className="p-5 space-y-4">
              <div className="text-xs font-semibold text-slate-700 bg-slate-50 p-3 rounded-xl border border-slate-200">
                {activeArticle.title || activeArticle.keyword}
              </div>

              {sites.length === 0 ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  No publishing sites are connected to this SerpPal project yet. Connect WordPress or a
                  webhook in your SerpPal dashboard first.
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Destination Site
                    </label>
                    <select
                      value={publishSiteId}
                      onChange={(e) => setPublishSiteId(e.target.value)}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white"
                    >
                      {sites.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name || s.url || s.id}
                        </option>
                      ))}
                    </select>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={publishDraft}
                      onChange={(e) => setPublishDraft(e.target.checked)}
                      className="accent-indigo-600"
                    />
                    Send as Draft (recommended)
                  </label>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Schedule ISO Time (leave empty to publish now)
                    </label>
                    <input
                      type="text"
                      value={publishWhen}
                      onChange={(e) => setPublishWhen(e.target.value)}
                      placeholder="e.g. 2026-12-20T09:00:00+06:00"
                      className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={publishing}
                    className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    {publishing && <Loader2 className="w-4 h-4 animate-spin" />}
                    {publishDraft ? 'Send Draft to Site' : 'Publish Now'}
                  </button>
                </>
              )}
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
