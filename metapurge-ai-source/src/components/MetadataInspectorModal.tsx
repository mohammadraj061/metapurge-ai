import {
  X,
  ShieldAlert,
  ShieldCheck,
  Download,
  FileJson,
  ArrowRight,
  Fingerprint,
  MapPin,
  Cpu,
  CheckCircle2,
  AlertTriangle,
} from 'lucide-react';
import { downloadFileViaBlob, formatBytes } from '../api.ts';
import type { ClientJob, InspectionReport, MetadataFinding } from '../types.ts';

interface Props {
  job: ClientJob | null;
  onClose: () => void;
  onClean: (jobId: string) => void;
  cleaningId: string | null;
}

function severityStyle(sev: MetadataFinding['severity']): string {
  switch (sev) {
    case 'critical':
      return 'bg-red-50 text-red-700 border-red-200';
    case 'high':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'medium':
      return 'bg-yellow-50 text-yellow-800 border-yellow-200';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200';
  }
}

function ReportBadgeRow({ label, active, goodWhenFalse = true }: { label: string; active: boolean; goodWhenFalse?: boolean }) {
  const isRisk = goodWhenFalse ? active : !active;
  return (
    <div
      className={`flex items-center justify-between px-3 py-2 rounded-lg border text-xs font-medium ${
        isRisk
          ? 'bg-red-50/70 border-red-200 text-red-700'
          : 'bg-emerald-50/70 border-emerald-200 text-emerald-700'
      }`}
    >
      <span>{label}</span>
      <span className="font-mono font-semibold">{active ? 'DETECTED' : 'CLEAN'}</span>
    </div>
  );
}

function RawTagsTable({ report, title }: { report: InspectionReport; title: string }) {
  const entries = Object.entries(report.rawTags);
  return (
    <div className="border border-slate-200 rounded-xl overflow-hidden bg-white">
      <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
        <span className="text-xs font-semibold text-slate-700 uppercase tracking-wider">{title}</span>
        <span className="text-xs font-mono text-slate-500">{entries.length} tags</span>
      </div>
      {entries.length === 0 ? (
        <div className="p-5 text-center text-xs text-emerald-700 bg-emerald-50/40 font-medium flex items-center justify-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          Zero hidden metadata tags found in file container
        </div>
      ) : (
        <div className="max-h-56 overflow-y-auto divide-y divide-slate-100">
          {entries.map(([k, v]) => (
            <div key={k} className="px-4 py-2 text-xs grid grid-cols-12 gap-3 hover:bg-slate-50/70">
              <span className="col-span-4 font-mono font-medium text-slate-600 truncate" title={k}>
                {k}
              </span>
              <span className="col-span-8 font-mono text-slate-800 break-all">{v}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function MetadataInspectorModal({ job, onClose, onClean, cleaningId }: Props) {
  if (!job) return null;

  const before = job.beforeReport;
  const after = job.afterReport;
  const hashChanged = Boolean(after && before.sha256 !== after.sha256);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50/80">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                after && after.riskScore === 0
                  ? 'bg-emerald-100 text-emerald-700'
                  : before.riskScore >= 55
                  ? 'bg-red-100 text-red-700'
                  : 'bg-indigo-100 text-indigo-700'
              }`}
            >
              {after && after.riskScore === 0 ? (
                <ShieldCheck className="w-5 h-5" />
              ) : (
                <ShieldAlert className="w-5 h-5" />
              )}
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-slate-900 truncate">{job.originalName}</h3>
              <p className="text-xs text-slate-500 flex items-center gap-2 flex-wrap">
                <span className="uppercase font-mono">{job.kind}</span>
                <span>•</span>
                <span>{formatBytes(before.fileSize)}</span>
                {before.width && before.height && (
                  <>
                    <span>•</span>
                    <span className="font-mono">
                      {before.width}×{before.height}
                    </span>
                  </>
                )}
                {before.durationSec !== undefined && (
                  <>
                    <span>•</span>
                    <span className="font-mono">{before.durationSec}s</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <button
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {/* Risk Score Comparison Strip */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-xs font-medium text-slate-500 mb-1">Original AI Label Risk</div>
              <div className="flex items-baseline gap-2">
                <span
                  className={`text-2xl font-extrabold font-mono ${
                    before.riskScore >= 55
                      ? 'text-red-600'
                      : before.riskScore > 0
                      ? 'text-amber-600'
                      : 'text-emerald-600'
                  }`}
                >
                  {before.riskScore}/100
                </span>
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-700">
                  {before.riskLevel}
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1.5">
                {before.findings.length} footprint finding(s) across {before.totalTagsFound} tags
              </p>
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-center">
              <div className="text-xs font-medium text-slate-500 mb-1">Post-Clean Verification</div>
              {after ? (
                <>
                  <div className="flex items-baseline gap-2">
                    <span className="text-2xl font-extrabold font-mono text-emerald-600">
                      {after.riskScore}/100
                    </span>
                    <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      {after.riskLevel === 'NONE' ? 'VERIFIED CLEAN' : after.riskLevel}
                    </span>
                  </div>
                  <p className="text-xs text-emerald-700 mt-1.5 font-medium">
                    {after.totalTagsFound === 0
                      ? '100% metadata containers stripped'
                      : `${after.totalTagsFound} clean camera/stream field(s) remaining`}
                  </p>
                </>
              ) : (
                <div className="text-xs text-slate-500 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
                  Not cleaned yet. Click &quot;Clean File&quot; below to strip all detected markers.
                </div>
              )}
            </div>

            <div className="p-4 rounded-xl border border-slate-200 bg-slate-50">
              <div className="text-xs font-medium text-slate-500 mb-1 flex items-center gap-1.5">
                <Fingerprint className="w-3.5 h-3.5 text-indigo-600" />
                SHA-256 File Fingerprint
              </div>
              <div className="text-[11px] font-mono text-slate-600 break-all">
                <span className="text-slate-400">Before: </span>
                {before.sha256.slice(0, 26)}…
              </div>
              {after ? (
                <div className="text-[11px] font-mono text-emerald-700 break-all mt-1">
                  <span className="text-slate-400">After: </span>
                  {after.sha256.slice(0, 26)}…
                  {hashChanged && (
                    <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-sans font-semibold text-[10px]">
                      HASH RESET
                    </span>
                  )}
                </div>
              ) : (
                <div className="text-[11px] text-slate-400 mt-1">Pending sanitization</div>
              )}
            </div>
          </div>

          {/* Provenance Matrix */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2.5">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <Cpu className="w-3.5 h-3.5 text-red-500" />
                Before Cleaning — Provenance Signals
              </h4>
              <div className="grid grid-cols-2 gap-2">
                <ReportBadgeRow label="C2PA / JUMBF" active={before.hasC2PA} />
                <ReportBadgeRow label="IPTC AI Source" active={before.hasIPTCAI} />
                <ReportBadgeRow label="XMP AI Tags" active={before.hasXMPAI} />
                <ReportBadgeRow label="GPS Location" active={before.hasGPS} />
                <ReportBadgeRow label="EXIF / Software" active={before.hasEXIF} />
                <ReportBadgeRow label="PNG AI Chunks" active={before.hasPNGChunks} />
              </div>
            </div>

            <div className="space-y-2.5">
              <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                After Cleaning — Verified State
              </h4>
              {after ? (
                <div className="grid grid-cols-2 gap-2">
                  <ReportBadgeRow label="C2PA / JUMBF" active={after.hasC2PA} />
                  <ReportBadgeRow label="IPTC AI Source" active={after.hasIPTCAI} />
                  <ReportBadgeRow label="XMP AI Tags" active={after.hasXMPAI} />
                  <ReportBadgeRow label="GPS Location" active={after.hasGPS} />
                  <ReportBadgeRow label="EXIF / Software" active={after.hasEXIF} />
                  <ReportBadgeRow label="PNG AI Chunks" active={after.hasPNGChunks} />
                </div>
              ) : (
                <div className="h-[116px] rounded-xl border border-dashed border-slate-300 flex items-center justify-center text-xs text-slate-400">
                  Run cleaning engine to generate post-clean verification
                </div>
              )}
            </div>
          </div>

          {/* Detected AI Footprints List */}
          <div>
            <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-3 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-indigo-600" />
              Detected Metadata Footprints ({before.findings.length})
            </h4>
            {before.findings.length === 0 ? (
              <div className="p-4 rounded-xl border border-emerald-200 bg-emerald-50 text-emerald-800 text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4" />
                No embedded AI provenance or privacy footprints were detected in the original file.
              </div>
            ) : (
              <div className="space-y-2.5">
                {before.findings.map((f, idx) => {
                  const stillPresent = Boolean(
                    after?.findings.some((af) => af.category === f.category && af.key === f.key)
                  );
                  return (
                    <div
                      key={`${f.category}-${f.key}-${idx}`}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${severityStyle(
                              f.severity
                            )}`}
                          >
                            {f.severity}
                          </span>
                          <span className="text-sm font-semibold text-slate-900">{f.label}</span>
                          <span className="text-[11px] font-mono text-slate-400">{f.key}</span>
                        </div>
                        <p className="text-xs font-mono text-slate-700 bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100 break-all">
                          {f.value}
                        </p>
                        <p className="text-xs text-slate-500">{f.facebookImpact}</p>
                      </div>
                      {after && (
                        <span
                          className={`shrink-0 text-[11px] font-bold px-2.5 py-1 rounded-full self-start ${
                            stillPresent
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          {stillPresent ? 'RETAINED' : 'STRIPPED ✓'}
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Side-by-side Raw Tags */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <RawTagsTable report={before} title="Original Raw Metadata" />
            {after ? (
              <RawTagsTable report={after} title="Cleaned Output Raw Metadata" />
            ) : (
              <div className="border border-dashed border-slate-200 rounded-xl flex items-center justify-center p-8 text-xs text-slate-400">
                Cleaned output metadata will appear here after processing
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {job.auditUrl && (
              <button
                type="button"
                onClick={() =>
                  downloadFileViaBlob(job.auditUrl!, `${job.id}_forensic_audit.json`).catch(() => {})
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 transition cursor-pointer"
              >
                <FileJson className="w-4 h-4 text-indigo-600" />
                Export JSON Audit
              </button>
            )}
          </div>
          <div className="flex items-center gap-2.5">
            {job.status !== 'cleaned' ? (
              <button
                onClick={() => onClean(job.id)}
                disabled={cleaningId === job.id}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 transition cursor-pointer"
              >
                {cleaningId === job.id ? 'Cleaning…' : 'Clean Now'}
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              job.downloadUrl && (
                <button
                  type="button"
                  onClick={() =>
                    downloadFileViaBlob(
                      job.downloadUrl!,
                      job.outputName || `cleaned_${job.originalName}`
                    ).catch(() => {})
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 transition cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download Clean File
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
