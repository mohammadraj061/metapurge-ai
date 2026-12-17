import { useRef, useState } from 'react';
import {
  UploadCloud,
  Link2,
  Sparkles,
  ShieldCheck,
  ShieldAlert,
  Download,
  Eye,
  Trash2,
  PackageCheck,
  Sliders,
  Loader2,
  CheckCircle2,
  RefreshCw,
  Fingerprint,
  Camera,
  HardDrive,
  FileJson,
  Clock,
  ExternalLink,
  Copy,
  X,
} from 'lucide-react';
import { apiFetch, downloadFileViaBlob, formatBytes, isEmbeddedIframe } from '../api.ts';
import { DICT, type Lang } from '../i18n.ts';
import type {
  CameraExifProfile,
  CleaningOptions,
  ClientJob,
  OutputImageFormat,
  PlanDefinition,
  PlatformPreset,
  UsageSummary,
} from '../types.ts';
import { MetadataInspectorModal } from './MetadataInspectorModal.tsx';

interface Props {
  lang: Lang;
  userSignedIn: boolean;
  jobs: ClientJob[];
  plan: PlanDefinition;
  usage: UsageSummary;
  onJobsAdded: (newJobs: ClientJob[], usage: UsageSummary) => void;
  onJobUpdated: (job: ClientJob, usage: UsageSummary) => void;
  onJobsBatchUpdated: (updatedJobs: ClientJob[], usage: UsageSummary) => void;
  onJobDeleted: (jobId: string) => void;
  onNotify: (msg: string, tone?: 'success' | 'error' | 'info') => void;
  onOpenPricing: () => void;
  onRequireAuth: () => void;
}

const PLATFORM_PRESETS: Array<{
  id: PlatformPreset;
  label: string;
  badge: string;
  apply: Partial<CleaningOptions>;
}> = [
  {
    id: 'facebook',
    label: 'Facebook / Meta',
    badge: 'Recommended',
    apply: { mode: 'deep_facebook', hashReset: true, outputFormat: 'jpeg', quality: 93 },
  },
  {
    id: 'instagram',
    label: 'Instagram Reels/Feed',
    badge: 'C2PA + XMP',
    apply: { mode: 'deep_facebook', hashReset: true, outputFormat: 'jpeg', quality: 94 },
  },
  {
    id: 'tiktok',
    label: 'TikTok Video/Photo',
    badge: 'MP4 + EXIF',
    apply: { mode: 'deep_facebook', hashReset: true, outputFormat: 'original', quality: 92 },
  },
  {
    id: 'pinterest',
    label: 'Pinterest',
    badge: 'Hash Reset',
    apply: { mode: 'deep_facebook', hashReset: true, outputFormat: 'jpeg', quality: 92 },
  },
  {
    id: 'etsy',
    label: 'Etsy / POD',
    badge: 'Lossless',
    apply: { mode: 'lossless', hashReset: false, outputFormat: 'original', quality: 96 },
  },
  {
    id: 'custom',
    label: 'Camera Naturalize',
    badge: 'iPhone EXIF',
    apply: { mode: 'deep_facebook', hashReset: true, outputFormat: 'jpeg', cameraExifProfile: 'iphone16pro', quality: 93 },
  },
];

export function CleanerStudio({
  lang,
  userSignedIn,
  jobs,
  plan,
  usage,
  onJobsAdded,
  onJobUpdated,
  onJobsBatchUpdated,
  onJobDeleted,
  onNotify,
  onOpenPricing,
  onRequireAuth,
}: Props) {
  const t = DICT[lang];
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [inputTab, setInputTab] = useState<'upload' | 'link'>('upload');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [urlText, setUrlText] = useState('');
  const [importingUrl, setImportingUrl] = useState(false);

  const [options, setOptions] = useState<CleaningOptions>({
    mode: 'deep_facebook',
    platform: 'facebook',
    outputFormat: 'original',
    cameraExifProfile: 'none',
    hashReset: true,
    quality: 93,
  });

  const [cleaningId, setCleaningId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [autoDownload, setAutoDownload] = useState(true);
  const [batchCleaning, setBatchCleaning] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [inspectingJobId, setInspectingJobId] = useState<string | null>(null);
  const [saveDialog, setSaveDialog] = useState<{
    filename: string;
    downloadUrl: string;
    previewUrl?: string;
    kind: 'image' | 'video' | 'zip';
  } | null>(null);

  const inIframe = isEmbeddedIframe();

  const inspectingJob = jobs.find((j) => j.id === inspectingJobId) || null;
  const pendingJobs = jobs.filter((j) => j.status !== 'cleaned');
  const cleanedJobs = jobs.filter((j) => j.status === 'cleaned');

  const detectedLinks = urlText
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const gdriveCount = detectedLinks.filter((u) => /drive\.google\.com|docs\.google\.com/i.test(u)).length;

  const applyPreset = (preset: (typeof PLATFORM_PRESETS)[number]) => {
    setOptions((prev) => ({
      ...prev,
      platform: preset.id,
      ...preset.apply,
    }));
  };

  const handleUploadFiles = async (fileList: FileList | File[]) => {
    const arr = Array.from(fileList);
    if (arr.length === 0) return;

    const form = new FormData();
    for (const f of arr) {
      form.append('files', f);
    }

    setUploading(true);
    try {
      const res = await apiFetch<{
        jobs: ClientJob[];
        errors: Array<{ file: string; error: string }>;
        usage: UsageSummary;
      }>('/api/files/upload', {
        method: 'POST',
        body: form,
      });
      if (res.jobs.length > 0) {
        onJobsAdded(res.jobs, res.usage);
        onNotify(
          `Inspected ${res.jobs.length} file(s). Review AI footprints and click Clean.`,
          'success'
        );
      }
      if (res.errors?.length) {
        onNotify(res.errors.map((e) => `${e.file}: ${e.error}`).join(' | '), 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed.', 'error');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleImportUrls = async () => {
    if (detectedLinks.length === 0) {
      onNotify('Please paste a Google Drive or direct image/video URL first.', 'error');
      return;
    }
    setImportingUrl(true);
    try {
      const res = await apiFetch<{
        jobs: ClientJob[];
        errors: Array<{ url: string; error: string }>;
        usage: UsageSummary;
      }>('/api/files/import-url', {
        method: 'POST',
        body: JSON.stringify({ urls: detectedLinks }),
      });
      if (res.jobs.length > 0) {
        onJobsAdded(res.jobs, res.usage);
        setUrlText('');
        onNotify(`Imported & inspected ${res.jobs.length} file(s) from link.`, 'success');
      }
      if (res.errors?.length) {
        onNotify(res.errors[0].error, 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to import link.', 'error');
    } finally {
      setImportingUrl(false);
    }
  };

  const handleDownloadSingle = async (job: ClientJob, fromAuto = false) => {
    if (!job.downloadUrl) return;
    const filename = job.outputName || `cleaned_${job.originalName}`;

    if (inIframe) {
      // Embedded preview iframes often block programmatic downloads (missing allow-downloads).
      // Attempt native download AND open the Save Dialog with New-Tab + Right-Click Save options.
      downloadFileViaBlob(job.downloadUrl, filename).catch(() => {});
      setSaveDialog({
        filename,
        downloadUrl: job.downloadUrl,
        previewUrl: job.cleanedPreviewUrl || job.previewUrl,
        kind: job.kind,
      });
      if (!fromAuto) {
        onNotify(
          'Click "Download in New Tab" or Right-Click the preview → Save As to save to your computer.',
          'info'
        );
      }
      return;
    }

    setDownloadingId(job.id);
    try {
      await downloadFileViaBlob(job.downloadUrl, filename);
      onNotify(`Download started for "${filename}".`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Download failed.', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDownloadAudit = async (job: ClientJob) => {
    if (!job.auditUrl) return;
    try {
      await downloadFileViaBlob(job.auditUrl, `${job.id}_forensic_audit.json`);
      onNotify('Downloaded JSON forensic audit report.', 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Audit download failed.', 'error');
    }
  };

  const handleCleanSingle = async (jobId: string) => {
    setCleaningId(jobId);
    try {
      const res = await apiFetch<{ job: ClientJob; usage: UsageSummary }>(
        `/api/files/${jobId}/clean`,
        {
          method: 'POST',
          body: JSON.stringify(options),
        }
      );
      onJobUpdated(res.job, res.usage);
      onNotify(
        `Cleaned "${res.job.originalName}" — AI Risk Score reduced to ${res.job.afterReport?.riskScore ?? 0}/100!`,
        'success'
      );
      if (autoDownload && res.job.downloadUrl) {
        await handleDownloadSingle(res.job, true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Cleaning failed.';
      onNotify(msg, 'error');
      if (msg.toLowerCase().includes('quota')) {
        onOpenPricing();
      }
    } finally {
      setCleaningId(null);
    }
  };

  const handleCleanAll = async () => {
    if (pendingJobs.length === 0) return;
    setBatchCleaning(true);
    try {
      const res = await apiFetch<{
        jobs: ClientJob[];
        errors: Array<{ id: string; error: string }>;
        usage: UsageSummary;
      }>('/api/files/clean-batch', {
        method: 'POST',
        body: JSON.stringify({
          jobIds: pendingJobs.map((j) => j.id),
          options,
        }),
      });
      if (res.jobs.length > 0) {
        onJobsBatchUpdated(res.jobs, res.usage);
        onNotify(`Batch cleaned ${res.jobs.length} file(s) successfully!`, 'success');
        if (autoDownload) {
          if (res.jobs.length === 1 && res.jobs[0].downloadUrl) {
            await handleDownloadSingle(res.jobs[0]);
          } else {
            await downloadFileViaBlob(
              '/api/files/download-zip',
              `metapurge_cleaned_${res.jobs.length}_files.zip`,
              {
                method: 'POST',
                body: JSON.stringify({ jobIds: res.jobs.map((j) => j.id) }),
              }
            ).catch(() => {});
          }
        }
      }
      if (res.errors.length > 0) {
        onNotify(res.errors[0].error, 'error');
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Batch cleaning failed.', 'error');
    } finally {
      setBatchCleaning(false);
    }
  };

  const handleDownloadZip = async () => {
    if (cleanedJobs.length === 0) return;
    const zipFilename = `metapurge_cleaned_${cleanedJobs.length}_files.zip`;
    const zipGetUrl = `/api/files/download-zip?ids=${encodeURIComponent(
      cleanedJobs.map((j) => j.id).join(',')
    )}`;

    if (inIframe) {
      downloadFileViaBlob(zipGetUrl, zipFilename).catch(() => {});
      setSaveDialog({
        filename: zipFilename,
        downloadUrl: zipGetUrl,
        kind: 'zip',
      });
      onNotify('Click "Download ZIP in New Tab" to save the archive to your computer.', 'info');
      return;
    }

    setDownloadingZip(true);
    try {
      await downloadFileViaBlob('/api/files/download-zip', zipFilename, {
        method: 'POST',
        body: JSON.stringify({ jobIds: cleanedJobs.map((j) => j.id) }),
      });
      onNotify(`Download started for ZIP archive (${cleanedJobs.length} files).`, 'success');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'ZIP download failed.', 'error');
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleDelete = async (jobId: string) => {
    try {
      await apiFetch(`/api/files/${jobId}`, { method: 'DELETE' });
      onJobDeleted(jobId);
      if (inspectingJobId === jobId) setInspectingJobId(null);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed.', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Embedded Preview Helper Bar */}
      {inIframe && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900">
          <span className="font-medium">
            {lang === 'bn'
              ? 'প্রিভিউ ফ্রেম অটো-ডাউনলোড ব্লক করতে পারে। সরাসরি কম্পিউটারে ১-ক্লিক ও অটো ডাউনলোডের জন্য নতুন ট্যাবে ওপেন করুন।'
              : 'Embedded preview frames restrict direct file saves. Open in a full browser tab for instant 1-click & auto-downloads.'}
          </span>
          <a
            href={typeof window !== 'undefined' ? window.location.href : '/'}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-amber-900 hover:bg-amber-800 text-white font-bold shrink-0 transition"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            {lang === 'bn' ? 'নতুন ট্যাবে ওপেন করুন' : 'Open Full Tab'}
          </a>
        </div>
      )}

      {/* Compact Hero Banner */}
      <div className="bg-slate-900 text-white rounded-2xl p-6 sm:p-7 relative overflow-hidden border border-slate-800 shadow-sm">
        <div className="absolute -right-24 -top-24 w-72 h-72 rounded-full bg-indigo-500/20 blur-3xl pointer-events-none" />
        <div className="absolute right-24 -bottom-24 w-64 h-64 rounded-full bg-emerald-500/15 blur-3xl pointer-events-none" />

        <div className="relative max-w-3xl space-y-2.5">
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-semibold text-indigo-200">
              <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              Meta / Facebook · Instagram · TikTok · C2PA + IPTC + XMP + MP4
            </div>
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-[11px] font-bold text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Image Cleaning 100% Free Forever
            </div>
          </div>
          <h1 className="text-xl sm:text-2xl lg:text-[28px] font-extrabold tracking-tight leading-tight">
            {t.heroTitle}
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">{t.heroDesc}</p>
        </div>
      </div>

      {/* Main 2-Column Workspace: Left = Input + Queue, Right = Sanitization Engine */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column (8 cols) */}
        <div className="lg:col-span-8 space-y-6">
          {/* Input Card: Upload OR Google Drive / Direct URL */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="flex border-b border-slate-200 bg-slate-50/70">
              <button
                onClick={() => setInputTab('upload')}
                className={`flex-1 py-3.5 px-4 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer border-b-2 ${
                  inputTab === 'upload'
                    ? 'border-indigo-600 text-indigo-700 bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <UploadCloud className="w-4 h-4" />
                {t.tabUpload}
              </button>
              <button
                onClick={() => setInputTab('link')}
                className={`flex-1 py-3.5 px-4 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition cursor-pointer border-b-2 ${
                  inputTab === 'link'
                    ? 'border-indigo-600 text-indigo-700 bg-white'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`}
              >
                <Link2 className="w-4 h-4" />
                {t.tabLink}
              </button>
            </div>

            {inputTab === 'upload' ? (
              <div className="p-5">
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragging(false);
                    if (e.dataTransfer.files?.length) {
                      handleUploadFiles(e.dataTransfer.files);
                    }
                  }}
                  onClick={() => fileInputRef.current?.click()}
                  className={`rounded-xl border-2 border-dashed p-8 sm:p-10 text-center transition cursor-pointer ${
                    dragging
                      ? 'border-indigo-500 bg-indigo-50/60'
                      : 'border-slate-300 hover:border-indigo-400 hover:bg-slate-50/70'
                  }`}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*,.jpg,.jpeg,.png,.webp,.avif,.mp4,.mov,.webm,.mkv,.m4v"
                    className="hidden"
                    onChange={(e) => {
                      if (e.target.files?.length) handleUploadFiles(e.target.files);
                    }}
                  />
                  <div className="w-12 h-12 rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mx-auto mb-3.5">
                    {uploading ? (
                      <Loader2 className="w-6 h-6 animate-spin" />
                    ) : (
                      <UploadCloud className="w-6 h-6" />
                    )}
                  </div>
                  <p className="text-sm sm:text-base font-bold text-slate-900">
                    {uploading ? 'Scanning metadata & footprints…' : t.dropTitle}
                  </p>
                  <p className="text-xs text-slate-500 mt-1.5">{t.dropSub}</p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px] font-medium text-slate-500">
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200">
                      Max {plan.maxFileSizeMb} MB / file ({plan.name})
                    </span>
                    <span className="px-2.5 py-1 rounded-full bg-slate-100 border border-slate-200">
                      Up to {plan.maxBatchFiles} files / batch
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-5 space-y-3.5">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                    <HardDrive className="w-4 h-4 text-emerald-600" />
                    Google Drive, Dropbox &amp; Direct Image/Video URLs
                  </div>
                  {detectedLinks.length > 0 && (
                    <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                      {detectedLinks.length} link(s) ready
                      {gdriveCount > 0 ? ` · ${gdriveCount} Google Drive` : ''}
                    </span>
                  )}
                </div>

                <textarea
                  rows={4}
                  value={urlText}
                  onChange={(e) => setUrlText(e.target.value)}
                  placeholder={t.urlPlaceholder}
                  className="w-full rounded-xl border border-slate-300 p-3.5 text-xs sm:text-sm font-mono text-slate-800 placeholder:font-sans placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <p className="text-[11px] text-slate-500">{t.urlTip}</p>
                  <button
                    onClick={handleImportUrls}
                    disabled={importingUrl || detectedLinks.length === 0}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-50 transition shrink-0 cursor-pointer"
                  >
                    {importingUrl ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        {t.importing}
                      </>
                    ) : (
                      <>
                        <Link2 className="w-4 h-4" />
                        {t.importBtn}
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Forensic Queue Section */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70">
              <div className="flex items-center gap-2.5">
                <h2 className="text-sm font-bold text-slate-900">{t.queueTitle}</h2>
                <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded-full bg-slate-200/80 text-slate-700">
                  {jobs.length}
                </span>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                {pendingJobs.length > 0 && (
                  <button
                    onClick={handleCleanAll}
                    disabled={batchCleaning}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition disabled:opacity-60 cursor-pointer"
                  >
                    {batchCleaning ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="w-3.5 h-3.5" />
                    )}
                    {t.cleanAll} ({pendingJobs.length})
                  </button>
                )}

                {cleanedJobs.length > 0 && (
                  <button
                    onClick={handleDownloadZip}
                    disabled={downloadingZip}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-60 cursor-pointer"
                  >
                    {downloadingZip ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <PackageCheck className="w-3.5 h-3.5" />
                    )}
                    {t.downloadZip} ({cleanedJobs.length})
                  </button>
                )}
              </div>
            </div>

            {jobs.length === 0 ? (
              <div className="p-10 text-center space-y-2">
                <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
                  <ShieldCheck className="w-6 h-6" />
                </div>
                <p className="text-sm font-bold text-slate-800">{t.emptyQueueTitle}</p>
                <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                  {t.emptyQueueDesc}
                </p>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {jobs.map((job) => {
                  const before = job.beforeReport;
                  const after = job.afterReport;
                  const isCleaned = job.status === 'cleaned' && Boolean(after);
                  const isBusy = cleaningId === job.id || job.status === 'cleaning';

                  return (
                    <div
                      key={job.id}
                      className="p-4 sm:p-5 hover:bg-slate-50/50 transition flex flex-col sm:flex-row gap-4"
                    >
                      {/* Thumbnail / Video Preview */}
                      <div className="w-full sm:w-28 h-36 sm:h-24 rounded-xl bg-slate-900 overflow-hidden shrink-0 border border-slate-200 relative">
                        {job.kind === 'image' ? (
                          <img
                            src={isCleaned && job.cleanedPreviewUrl ? job.cleanedPreviewUrl : job.previewUrl}
                            alt={job.originalName}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <video
                            src={isCleaned && job.cleanedPreviewUrl ? job.cleanedPreviewUrl : job.previewUrl}
                            muted
                            playsInline
                            controls
                            className="w-full h-full object-cover"
                          />
                        )}
                        <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md text-[10px] font-bold uppercase bg-slate-950/75 text-white">
                          {job.kind}
                        </span>
                      </div>

                      {/* Metadata Summary & Actions */}
                      <div className="flex-1 min-w-0 space-y-2.5">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-sm font-bold text-slate-900 truncate max-w-[280px]">
                                {job.originalName}
                              </h3>
                              <span className="text-[10px] font-semibold uppercase px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200">
                                {job.sourceType === 'gdrive'
                                  ? 'Google Drive'
                                  : job.sourceType === 'url'
                                  ? 'URL Link'
                                  : job.sourceType === 'demo'
                                  ? 'Demo Sample'
                                  : 'Upload'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-500 mt-0.5 font-mono">
                              {formatBytes(before.fileSize)}
                              {after ? ` → ${formatBytes(after.fileSize)}` : ''}
                              {before.width && before.height ? ` · ${before.width}×${before.height}` : ''}
                              {before.durationSec !== undefined ? ` · ${before.durationSec}s` : ''}
                            </p>
                          </div>

                          {/* Status / Risk Score Pill */}
                          {isCleaned && after ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              CLEAN · {before.riskScore}→{after.riskScore}
                            </span>
                          ) : before.riskScore >= 55 ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-red-50 text-red-700 border border-red-200 shrink-0">
                              <ShieldAlert className="w-3.5 h-3.5" />
                              AI RISK {before.riskScore}/100
                            </span>
                          ) : before.riskScore > 0 ? (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200 shrink-0">
                              <ShieldAlert className="w-3.5 h-3.5" />
                              META {before.riskScore}/100
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-600 border border-slate-200 shrink-0">
                              NO AI TAGS
                            </span>
                          )}
                        </div>

                        {/* Footprint Tags */}
                        <div className="flex flex-wrap gap-1.5">
                          {before.hasC2PA && (
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                                isCleaned && !after?.hasC2PA
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 line-through'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              C2PA Credentials
                            </span>
                          )}
                          {before.hasIPTCAI && (
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                                isCleaned && !after?.hasIPTCAI
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 line-through'
                                  : 'bg-red-50 text-red-700 border-red-200'
                              }`}
                            >
                              IPTC trainedAlgorithmicMedia
                            </span>
                          )}
                          {before.hasXMPAI && (
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                                isCleaned && !after?.hasXMPAI
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 line-through'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              XMP AI Tags
                            </span>
                          )}
                          {before.hasGPS && (
                            <span
                              className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${
                                isCleaned && !after?.hasGPS
                                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200 line-through'
                                  : 'bg-amber-50 text-amber-800 border-amber-200'
                              }`}
                            >
                              GPS Coordinates
                            </span>
                          )}
                          {before.detectedTools.slice(0, 3).map((tool) => (
                            <span
                              key={tool}
                              className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${
                                isCleaned
                                  ? 'bg-slate-50 text-slate-400 border-slate-200 line-through'
                                  : 'bg-indigo-50 text-indigo-700 border-indigo-200'
                              }`}
                            >
                              {tool}
                            </span>
                          ))}
                          {isCleaned && after && before.sha256 !== after.sha256 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 border border-emerald-200">
                              <Fingerprint className="w-3 h-3" />
                              SHA-256 Reset
                            </span>
                          )}
                        </div>

                        {/* Action Buttons */}
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {isCleaned && job.downloadUrl ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDownloadSingle(job)}
                                disabled={downloadingId === job.id}
                                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition disabled:opacity-60 cursor-pointer"
                              >
                                {downloadingId === job.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Download className="w-3.5 h-3.5" />
                                )}
                                {t.downloadClean}
                              </button>
                              <a
                                href={job.downloadUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="p-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition"
                                title="Open direct download in new tab"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            </div>
                          ) : (
                            <button
                              onClick={() => handleCleanSingle(job.id)}
                              disabled={isBusy}
                              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition disabled:opacity-60 cursor-pointer"
                            >
                              {isBusy ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  {t.cleaning}
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3.5 h-3.5" />
                                  {t.cleanNow}
                                </>
                              )}
                            </button>
                          )}

                          <button
                            onClick={() => setInspectingJobId(job.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-semibold transition cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5 text-indigo-600" />
                            {t.inspectAudit}
                          </button>

                          {isCleaned && (
                            <>
                              <button
                                onClick={() => handleCleanSingle(job.id)}
                                disabled={isBusy}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-xs font-medium transition cursor-pointer"
                                title="Re-clean with updated settings"
                              >
                                <RefreshCw className="w-3.5 h-3.5" />
                                {t.reclean}
                              </button>
                              {job.auditUrl && (
                                <button
                                  type="button"
                                  onClick={() => handleDownloadAudit(job)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-600 border border-slate-200 text-xs font-medium transition cursor-pointer"
                                  title="Download JSON Audit"
                                >
                                  <FileJson className="w-3.5 h-3.5" />
                                  JSON
                                </button>
                              )}
                            </>
                          )}

                          <button
                            onClick={() => handleDelete(job.id)}
                            className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 transition cursor-pointer"
                            title="Shred & delete immediately"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Right Column (4 cols): Sanitization Engine Controls + Quota Card */}
        <div className="lg:col-span-4 space-y-5">
          {/* Engine Controls Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3.5">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-600" />
                <h2 className="text-sm font-bold text-slate-900">{t.engineTitle}</h2>
              </div>
              <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700">
                v2.4 Engine
              </span>
            </div>

            {/* Target Platform Presets */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-700 block">{t.platformPreset}</label>
              <div className="grid grid-cols-2 gap-2">
                {PLATFORM_PRESETS.map((p) => {
                  const active = options.platform === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => applyPreset(p)}
                      className={`text-left px-3 py-2 rounded-xl border text-xs transition cursor-pointer ${
                        active
                          ? 'bg-indigo-50 border-indigo-500 text-indigo-900 shadow-2xs'
                          : 'bg-white border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      <div className="font-bold truncate">{p.label}</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">{p.badge}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Cleaning Mode */}
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-700 block">{t.cleaningMode}</label>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => setOptions((o) => ({ ...o, mode: 'deep_facebook', hashReset: true }))}
                  className={`w-full text-left p-3 rounded-xl border transition cursor-pointer ${
                    options.mode === 'deep_facebook'
                      ? 'bg-indigo-50/80 border-indigo-500'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900">{t.modeDeep}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-600 text-white">
                      Best for FB
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">{t.modeDeepDesc}</p>
                </button>

                <button
                  type="button"
                  onClick={() => setOptions((o) => ({ ...o, mode: 'lossless', hashReset: false }))}
                  className={`w-full text-left p-3 rounded-xl border transition cursor-pointer ${
                    options.mode === 'lossless'
                      ? 'bg-indigo-50/80 border-indigo-500'
                      : 'bg-white border-slate-200 hover:border-slate-300'
                  }`}
                >
                  <div className="text-xs font-bold text-slate-900">{t.modeLossless}</div>
                  <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">{t.modeLosslessDesc}</p>
                </button>
              </div>
            </div>

            {/* Synthetic Camera EXIF Injection */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                <Camera className="w-3.5 h-3.5 text-indigo-600" />
                {t.cameraExif}
              </label>
              <select
                value={options.cameraExifProfile}
                onChange={(e) =>
                  setOptions((o) => ({
                    ...o,
                    cameraExifProfile: e.target.value as CameraExifProfile,
                  }))
                }
                className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="none">{t.cameraNone}</option>
                <option value="iphone16pro">Apple iPhone 16 Pro (24mm f/1.78)</option>
                <option value="sonya7iv">Sony A7 IV (FE 35mm f/1.4 GM)</option>
                <option value="canoneosr5">Canon EOS R5 (RF 50mm f/1.2L)</option>
                <option value="samsungs24ultra">Samsung Galaxy S24 Ultra (Wide f/1.7)</option>
              </select>
            </div>

            {/* Output Format + Hash Reset */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  {t.outputFormat}
                </label>
                <select
                  value={options.outputFormat}
                  onChange={(e) =>
                    setOptions((o) => ({ ...o, outputFormat: e.target.value as OutputImageFormat }))
                  }
                  className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="original">Keep Original</option>
                  <option value="jpeg">JPEG (Best for FB)</option>
                  <option value="png">PNG (Lossless)</option>
                  <option value="webp">WebP (Modern)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-700 block mb-1.5">
                  Export Quality ({options.quality}%)
                </label>
                <input
                  type="range"
                  min={80}
                  max={100}
                  value={options.quality}
                  onChange={(e) => setOptions((o) => ({ ...o, quality: Number(e.target.value) }))}
                  className="w-full accent-indigo-600 mt-2"
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
              <div className="flex items-center gap-2">
                <Fingerprint className="w-4 h-4 text-indigo-600 shrink-0" />
                <span className="text-xs font-semibold text-slate-800">{t.hashResetLabel}</span>
              </div>
              <input
                type="checkbox"
                checked={options.hashReset}
                onChange={(e) => setOptions((o) => ({ ...o, hashReset: e.target.checked }))}
                className="w-4 h-4 accent-indigo-600 rounded"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-emerald-50/60 border border-emerald-200/80 cursor-pointer">
              <div className="flex items-center gap-2">
                <Download className="w-4 h-4 text-emerald-600 shrink-0" />
                <span className="text-xs font-semibold text-slate-800">
                  {lang === 'bn' ? 'ক্লিন শেষে অটো ডাউনলোড করুন' : 'Auto-download after cleaning'}
                </span>
              </div>
              <input
                type="checkbox"
                checked={autoDownload}
                onChange={(e) => setAutoDownload(e.target.checked)}
                className="w-4 h-4 accent-emerald-600 rounded"
              />
            </label>
          </div>

          {/* Usage Quota & Privacy Shield Card */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  {usage.lifetimeFree ? 'Owner Access' : 'Active Subscription'}
                </div>
                <div className="text-sm font-bold text-slate-900 mt-0.5">
                  {usage.lifetimeFree ? 'Super Admin · Lifetime Free' : plan.name}
                </div>
              </div>
              {!usage.lifetimeFree && (
                <button
                  onClick={onOpenPricing}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition cursor-pointer"
                >
                  {t.upgrade}
                </button>
              )}
            </div>

            {/* Always-Free Image Banner */}
            <div className="p-2.5 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
              <span className="text-xs font-bold text-emerald-800 flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Image Cleaning
              </span>
              <span className="text-[11px] font-extrabold text-emerald-700 uppercase">
                100% Free · Unlimited
              </span>
            </div>

            <div className="space-y-1.5">
              {usage.lifetimeFree ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-amber-900">
                    All Tools &amp; Videos Unlimited Forever
                  </span>
                  <span className="text-[11px] font-mono font-bold text-amber-700">LIFETIME</span>
                </div>
              ) : usage.unlimited ? (
                <div className="p-3 rounded-xl bg-indigo-50 border border-indigo-200 flex items-center justify-between">
                  <span className="text-xs font-bold text-indigo-800">Unlimited Videos Active</span>
                  <span className="text-[11px] font-mono font-bold text-indigo-700">
                    {usage.usedToday} today
                  </span>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600 font-medium">Video Cleans ({t.quotaToday})</span>
                    <span className="font-mono font-bold text-slate-900">
                      {usage.usedToday} / {usage.dailyLimit} free
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full bg-indigo-600 rounded-full transition-all"
                      style={{
                        width: `${Math.min(100, (usage.usedToday / Math.max(1, usage.dailyLimit)) * 100)}%`,
                      }}
                    />
                  </div>
                  {!userSignedIn && (
                    <div className="pt-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span>Guest video: 1/day</span>
                      <button
                        type="button"
                        onClick={onRequireAuth}
                        className="text-indigo-600 font-bold hover:underline cursor-pointer"
                      >
                        Sign in for 3 free/day →
                      </button>
                    </div>
                  )}
                </>
              )}
              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                <span>Batch: up to {plan.maxBatchFiles} files</span>
                <span>Max: {plan.maxFileSizeMb} MB</span>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 flex items-center gap-2 text-[11px] text-slate-500">
              <Clock className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>{t.privacyNote}</span>
            </div>
          </div>
        </div>
      </div>

      {/* What MetaPurge AI Strips — Feature Grid */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-xs p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-slate-100 pb-4">
          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
              Deep Forensic Coverage
            </span>
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 mt-0.5">
              Every AI Label &amp; Hidden Metadata Container Stripped in One Pass
            </h2>
          </div>
          <span className="text-xs text-slate-500">
            Works with Midjourney · DALL-E · Firefly · Sora · Runway · Kling · Stable Diffusion · CapCut
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[
            {
              title: 'C2PA / JUMBF Content Credentials',
              desc: 'Removes signed provenance manifests from OpenAI, Adobe Firefly, Meta AI, and Google Imagen that trigger Facebook "AI Info" badges.',
            },
            {
              title: 'IPTC DigitalSourceType & XMP',
              desc: 'Strips trainedAlgorithmicMedia, compositeSynthetic, CreatorTool, and Photoshop Generative Fill edit histories.',
            },
            {
              title: 'MP4 / MOV / WebM Video Atoms',
              desc: 'Cleans video container tags, auxiliary data/subtitle tracks, chapters, QuickTime metadata, and Sora/Runway/Kling encoder strings.',
            },
            {
              title: 'PNG Prompt & ComfyUI Chunks',
              desc: 'Deletes embedded tEXt, iTXt, zTXt, and eXIf chunks carrying Stable Diffusion prompts, seeds, CFG scale, and ComfyUI workflows.',
            },
            {
              title: 'EXIF, GPS & Device Identifiers',
              desc: 'Wipes GPS coordinates, timestamps, and serial numbers — with optional realistic iPhone / Sony / Canon camera EXIF injection.',
            },
            {
              title: 'SHA-256 & Fingerprint Reset',
              desc: 'Fresh export with imperceptible sub-pixel naturalization resets file hashes for clean Facebook, Reels, Instagram, and TikTok uploads.',
            },
          ].map((item) => (
            <div
              key={item.title}
              className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 space-y-1.5"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                {item.title}
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{item.desc}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Forensic Audit Modal */}
      <MetadataInspectorModal
        job={inspectingJob}
        onClose={() => setInspectingJobId(null)}
        onClean={handleCleanSingle}
        cleaningId={cleaningId}
      />

      {/* Save Cleaned File Dialog (Guaranteed Save even inside sandboxed preview iframes) */}
      {saveDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-slate-900 truncate">
                  {lang === 'bn' ? 'ক্লিন ফাইল সেভ করুন' : 'Save Cleaned File to Computer'}
                </h3>
                <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
                  {saveDialog.filename}
                </p>
              </div>
              <button
                onClick={() => setSaveDialog(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-200/70 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {saveDialog.previewUrl && saveDialog.kind === 'image' && (
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-900 max-h-64 flex items-center justify-center">
                  <img
                    src={saveDialog.previewUrl}
                    alt={saveDialog.filename}
                    className="max-h-64 w-auto object-contain"
                  />
                </div>
              )}

              {saveDialog.previewUrl && saveDialog.kind === 'video' && (
                <div className="rounded-xl overflow-hidden border border-slate-200 bg-slate-900">
                  <video
                    src={saveDialog.previewUrl}
                    controls
                    className="w-full max-h-64"
                  />
                </div>
              )}

              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 leading-relaxed">
                {lang === 'bn'
                  ? 'নিচের "ডাইরেক্ট ডাউনলোড (নতুন ট্যাব)" বাটনে ক্লিক করলে ফাইলটি সরাসরি আপনার কম্পিউটারে সেভ হবে। অথবা উপরের ইমেজ/ভিডিওতে Right-Click → Save As করুন।'
                  : 'Click "Download in New Tab" below to save directly to your computer Downloads folder — or Right-Click the cleaned media above → Save As.'}
              </div>

              <div className="flex flex-col sm:flex-row gap-2.5">
                <a
                  href={saveDialog.downloadUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition"
                >
                  <Download className="w-4 h-4" />
                  {lang === 'bn' ? 'ডাইরেক্ট ডাউনলোড (নতুন ট্যাব)' : 'Download in New Tab'}
                </a>

                <button
                  type="button"
                  onClick={async () => {
                    const fullUrl = new URL(saveDialog.downloadUrl, window.location.origin).toString();
                    await navigator.clipboard.writeText(fullUrl);
                    onNotify('Direct download link copied! Paste in any browser tab.', 'success');
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-200 text-xs font-bold cursor-pointer transition"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {lang === 'bn' ? 'লিংক কপি' : 'Copy Link'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
