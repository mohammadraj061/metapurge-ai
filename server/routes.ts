import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import express from 'express';
import multer from 'multer';
import archiver from 'archiver';
import { db, hashPassword, verifyPassword, rowToUser, UPLOAD_DIR } from './db.ts';
import { PLANS, PLAN_LIST } from './plans.ts';
import {
  attachAuth,
  createSession,
  getUsageSummary,
  requireSuperAdmin,
  requireUser,
} from './auth.ts';
import { inspectMedia } from './metadataInspector.ts';
import { cleanMediaFile } from './cleaner.ts';
import { importMediaFromUrl } from './urlImporter.ts';
import { generateDemoAiImage, generateDemoAiVideo } from './demoGenerator.ts';
import {
  callSerpPalTool,
  getMaskedSerpPalKey,
  getSerpPalConfig,
  getSerpPalStatus,
} from './serppalClient.ts';
import type {
  CleaningOptions,
  FileJob,
  InspectionReport,
  PlanId,
} from './types.ts';

export const apiRouter = express.Router();

apiRouter.get('/files/project-source.zip', (_req, res) => {
  const zipPath = path.join(process.cwd(), 'metapurge-ai-source.zip');
  if (!fs.existsSync(zipPath)) {
    res.status(404).json({ error: 'Source ZIP not found at ' + zipPath });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="metapurge-ai-source.zip"');
  fs.createReadStream(zipPath).pipe(res);
});

apiRouter.use(attachAuth);

const ALLOWED_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.avif',
  '.tiff',
  '.tif',
  '.gif',
  '.mp4',
  '.mov',
  '.webm',
  '.mkv',
  '.m4v',
  '.avi',
]);

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase() || '.bin';
    const safeExt = ALLOWED_EXTENSIONS.has(ext) ? ext : '.bin';
    cb(null, `${Date.now()}_${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: 1024 * 1024 * 1024,
    files: 100,
  },
});

function rowToJob(row: Record<string, unknown>): FileJob {
  return {
    id: String(row.id),
    ownerId: String(row.owner_id),
    originalName: String(row.original_name),
    sourceType: row.source_type as FileJob['sourceType'],
    sourceUrl: row.source_url ? String(row.source_url) : undefined,
    kind: row.kind as FileJob['kind'],
    status: row.status as FileJob['status'],
    errorMessage: row.error_message ? String(row.error_message) : undefined,
    inputPath: String(row.input_path),
    outputPath: row.output_path ? String(row.output_path) : undefined,
    outputName: row.output_name ? String(row.output_name) : undefined,
    beforeReport: JSON.parse(String(row.before_report)) as InspectionReport,
    afterReport: row.after_report ? (JSON.parse(String(row.after_report)) as InspectionReport) : undefined,
    cleaningOptions: row.cleaning_options
      ? (JSON.parse(String(row.cleaning_options)) as CleaningOptions)
      : undefined,
    createdAt: String(row.created_at),
    cleanedAt: row.cleaned_at ? String(row.cleaned_at) : undefined,
    expiresAt: String(row.expires_at),
  };
}

function serializeJobForClient(job: FileJob) {
  return {
    id: job.id,
    originalName: job.originalName,
    sourceType: job.sourceType,
    sourceUrl: job.sourceUrl,
    kind: job.kind,
    status: job.status,
    errorMessage: job.errorMessage,
    outputName: job.outputName,
    beforeReport: job.beforeReport,
    afterReport: job.afterReport,
    cleaningOptions: job.cleaningOptions,
    createdAt: job.createdAt,
    cleanedAt: job.cleanedAt,
    expiresAt: job.expiresAt,
    previewUrl: `/api/files/${job.id}/preview?variant=original`,
    cleanedPreviewUrl: job.outputPath ? `/api/files/${job.id}/preview?variant=cleaned` : undefined,
    downloadUrl: job.outputPath ? `/api/files/${job.id}/download` : undefined,
    auditUrl: job.afterReport ? `/api/files/${job.id}/audit` : undefined,
  };
}

function getAutoDeleteMinutes(): number {
  const row = db
    .prepare('SELECT value FROM saas_settings WHERE key = ?')
    .get('autoDeleteMinutes') as { value: string } | undefined;
  const parsed = Number(row?.value);
  return Number.isFinite(parsed) && parsed >= 5 ? parsed : 30;
}

function insertJobRecord(params: {
  ownerId: string;
  originalName: string;
  sourceType: FileJob['sourceType'];
  sourceUrl?: string;
  inputPath: string;
  beforeReport: InspectionReport;
}): FileJob {
  const id = `job_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date();
  const expires = new Date(now.getTime() + getAutoDeleteMinutes() * 60 * 1000);

  db.prepare(
    `INSERT INTO jobs (
      id, owner_id, original_name, source_type, source_url, kind, status,
      input_path, before_report, created_at, expires_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'inspected', ?, ?, ?, ?)`
  ).run(
    id,
    params.ownerId,
    params.originalName,
    params.sourceType,
    params.sourceUrl || null,
    params.beforeReport.kind,
    params.inputPath,
    JSON.stringify(params.beforeReport),
    now.toISOString(),
    expires.toISOString()
  );

  const row = db.prepare('SELECT * FROM jobs WHERE id = ?').get(id) as Record<string, unknown>;
  return rowToJob(row);
}

function parseCleaningOptions(body: Record<string, unknown> | undefined): CleaningOptions {
  const b = body || {};
  const mode = b.mode === 'lossless' ? 'lossless' : 'deep_facebook';
  const validPlatforms = new Set(['facebook', 'instagram', 'tiktok', 'pinterest', 'etsy', 'custom']);
  const platform = validPlatforms.has(String(b.platform))
    ? (String(b.platform) as CleaningOptions['platform'])
    : 'facebook';
  const validFormats = new Set(['original', 'jpeg', 'png', 'webp']);
  const outputFormat = validFormats.has(String(b.outputFormat))
    ? (String(b.outputFormat) as CleaningOptions['outputFormat'])
    : 'original';
  const validCameras = new Set(['none', 'iphone16pro', 'sonya7iv', 'canoneosr5', 'samsungs24ultra']);
  const cameraExifProfile = validCameras.has(String(b.cameraExifProfile))
    ? (String(b.cameraExifProfile) as CleaningOptions['cameraExifProfile'])
    : 'none';
  const hashReset = b.hashReset === undefined ? mode === 'deep_facebook' : Boolean(b.hashReset);
  const quality = Math.min(100, Math.max(70, Number(b.quality) || 93));

  return {
    mode,
    platform,
    outputFormat,
    cameraExifProfile,
    hashReset,
    quality,
  };
}

// ---------- HEALTH & SESSION ----------

apiRouter.get('/health', (_req, res) => {
  res.json({ status: 'ok', service: 'MetaPurge AI', timestamp: new Date().toISOString() });
});

apiRouter.get('/me', (req, res) => {
  const auth = req.auth!;
  const usage = getUsageSummary(
    auth.ownerId,
    auth.plan,
    Boolean(auth.user),
    auth.user?.role === 'superadmin'
  );
  res.json({
    user: auth.user,
    plan: auth.plan,
    plans: PLAN_LIST,
    usage,
  });
});

// ---------- AUTH (ALL PUBLIC SIGNUPS ARE STRICTLY REGULAR USERS) ----------

apiRouter.post('/auth/register', (req, res) => {
  const { name, email, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(name || '').trim();
  const cleanPass = String(password || '');

  if (!cleanName || cleanName.length < 2) {
    res.status(400).json({ error: 'Please enter your name (at least 2 characters).' });
    return;
  }
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    res.status(400).json({ error: 'Please enter a valid email address.' });
    return;
  }
  if (cleanPass.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(cleanEmail);
  if (existing) {
    res.status(409).json({ error: 'An account with this email already exists.' });
    return;
  }

  const userId = `usr_${crypto.randomBytes(8).toString('hex')}`;
  const now = new Date().toISOString();
  // Role is ALWAYS 'user' — only the single seeded Super Admin can hold 'superadmin'
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, role, plan, billing_cycle, subscription_status, created_at)
     VALUES (?, ?, ?, ?, 'user', 'free', 'monthly', 'active', ?)`
  ).run(userId, cleanEmail, cleanName, hashPassword(cleanPass), now);

  const guestOwner = req.auth?.ownerId;
  if (guestOwner?.startsWith('guest_')) {
    db.prepare('UPDATE jobs SET owner_id = ? WHERE owner_id = ?').run(userId, guestOwner);
  }

  const token = createSession(userId);
  const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as Record<string, unknown>;
  const user = rowToUser(userRow);
  const plan = PLANS[user.plan];

  res.status(201).json({
    token,
    user,
    plan,
    usage: getUsageSummary(user.id, plan, true),
  });
});

apiRouter.post('/auth/login', (req, res) => {
  const { email, password } = req.body || {};
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPass = String(password || '');

  const row = db
    .prepare('SELECT * FROM users WHERE email = ?')
    .get(cleanEmail) as Record<string, unknown> | undefined;

  if (!row || !verifyPassword(cleanPass, String(row.password_hash))) {
    res.status(401).json({ error: 'Invalid email or password.' });
    return;
  }

  const user = rowToUser(row);
  const guestOwner = req.auth?.ownerId;
  if (guestOwner?.startsWith('guest_')) {
    db.prepare('UPDATE jobs SET owner_id = ? WHERE owner_id = ?').run(user.id, guestOwner);
  }

  const token = createSession(user.id);
  const isSuper = user.role === 'superadmin';
  const plan = isSuper
    ? PLANS.pro
    : user.subscriptionStatus === 'active'
    ? PLANS[user.plan] || PLANS.free
    : PLANS.free;
  res.json({
    token,
    user,
    plan,
    usage: getUsageSummary(user.id, plan, true, isSuper),
  });
});

apiRouter.post('/auth/logout', (req, res) => {
  const authHeader = req.headers.authorization || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }
  res.json({ ok: true });
});

// ---------- USER ACCOUNT ----------

apiRouter.get('/account/overview', requireUser, (req, res) => {
  const auth = req.auth!;
  const stats = db
    .prepare(
      `SELECT COUNT(*) as totalCleans, COALESCE(SUM(markers_removed), 0) as totalMarkers, COALESCE(SUM(bytes_processed), 0) as totalBytes
       FROM usage_logs WHERE owner_id = ? AND action = 'clean'`
    )
    .get(auth.user!.id) as { totalCleans: number; totalMarkers: number; totalBytes: number };

  const invoices = db
    .prepare('SELECT * FROM invoices WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
    .all(auth.user!.id) as Record<string, unknown>[];

  res.json({
    user: auth.user,
    plan: auth.plan,
    usage: getUsageSummary(auth.user!.id, auth.plan, true),
    stats: {
      totalCleans: Number(stats.totalCleans || 0),
      totalMarkers: Number(stats.totalMarkers || 0),
      totalBytes: Number(stats.totalBytes || 0),
    },
    invoices: invoices.map((i) => ({
      id: String(i.id),
      plan: String(i.plan),
      billingCycle: String(i.billing_cycle),
      amountUsd: Number(i.amount_usd),
      status: String(i.status),
      cardLast4: String(i.card_last4),
      createdAt: String(i.created_at),
    })),
  });
});

apiRouter.post('/account/password', requireUser, (req, res) => {
  const auth = req.auth!;
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = String(req.body?.newPassword || '');

  if (newPassword.length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }

  const row = db
    .prepare('SELECT password_hash FROM users WHERE id = ?')
    .get(auth.user!.id) as { password_hash: string } | undefined;

  if (!row || !verifyPassword(currentPassword, row.password_hash)) {
    res.status(400).json({ error: 'Current password is incorrect.' });
    return;
  }

  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
    hashPassword(newPassword),
    auth.user!.id
  );
  res.json({ ok: true });
});

// ---------- FILES & METADATA CLEANING ----------

apiRouter.get('/files', (req, res) => {
  const auth = req.auth!;
  const rows = db
    .prepare('SELECT * FROM jobs WHERE owner_id = ? ORDER BY created_at DESC LIMIT 60')
    .all(auth.ownerId) as Record<string, unknown>[];

  const jobs = rows.map((r) => serializeJobForClient(rowToJob(r)));
  res.json({ jobs, usage: getUsageSummary(auth.ownerId, auth.plan, Boolean(auth.user), auth.user?.role === 'superadmin') });
});

apiRouter.post('/files/upload', upload.array('files', 100), async (req, res) => {
  const auth = req.auth!;
  const files = (req.files as Express.Multer.File[]) || [];

  if (files.length === 0) {
    res.status(400).json({ error: 'No files were uploaded.' });
    return;
  }

  if (files.length > auth.plan.maxBatchFiles) {
    for (const f of files) {
      if (fs.existsSync(f.path)) fs.unlinkSync(f.path);
    }
    res.status(403).json({
      error: `Your ${auth.plan.name} plan allows up to ${auth.plan.maxBatchFiles} files per batch. Upgrade to Pro for up to 100 files per batch.`,
    });
    return;
  }

  const maxBytes = auth.plan.maxFileSizeMb * 1024 * 1024;
  const createdJobs = [];
  const errors: Array<{ file: string; error: string }> = [];

  for (const file of files) {
    try {
      if (file.size > maxBytes) {
        fs.unlinkSync(file.path);
        errors.push({
          file: file.originalname,
          error: `Exceeds your ${auth.plan.name} limit of ${auth.plan.maxFileSizeMb} MB.`,
        });
        continue;
      }

      const ext = path.extname(file.originalname).toLowerCase();
      if (
        ext &&
        !ALLOWED_EXTENSIONS.has(ext) &&
        !file.mimetype.startsWith('image/') &&
        !file.mimetype.startsWith('video/')
      ) {
        fs.unlinkSync(file.path);
        errors.push({
          file: file.originalname,
          error: 'Unsupported format. Please upload JPG, PNG, WebP, AVIF, MP4, MOV, or WebM.',
        });
        continue;
      }

      const beforeReport = await inspectMedia(file.path, file.mimetype);
      const job = insertJobRecord({
        ownerId: auth.ownerId,
        originalName: file.originalname,
        sourceType: 'upload',
        inputPath: file.path,
        beforeReport,
      });
      createdJobs.push(serializeJobForClient(job));
    } catch (err) {
      if (fs.existsSync(file.path)) fs.unlinkSync(file.path);
      errors.push({
        file: file.originalname,
        error: err instanceof Error ? err.message : 'Failed to inspect file.',
      });
    }
  }

  res.status(createdJobs.length > 0 ? 201 : 400).json({
    jobs: createdJobs,
    errors,
    usage: getUsageSummary(auth.ownerId, auth.plan, Boolean(auth.user), auth.user?.role === 'superadmin'),
  });
});

apiRouter.post('/files/import-url', async (req, res) => {
  const auth = req.auth!;
  const rawUrls: string[] = Array.isArray(req.body?.urls)
    ? req.body.urls
    : typeof req.body?.url === 'string'
    ? [req.body.url]
    : [];

  const urls = rawUrls
    .map((u) => String(u || '').trim())
    .filter(Boolean)
    .slice(0, auth.plan.maxBatchFiles);

  if (urls.length === 0) {
    res.status(400).json({ error: 'Please paste at least one Google Drive or direct image/video link.' });
    return;
  }

  const maxBytes = auth.plan.maxFileSizeMb * 1024 * 1024;
  const createdJobs = [];
  const errors: Array<{ url: string; error: string }> = [];

  for (const url of urls) {
    try {
      const imported = await importMediaFromUrl(url, maxBytes);
      const beforeReport = await inspectMedia(imported.filePath, imported.mimeType);
      const job = insertJobRecord({
        ownerId: auth.ownerId,
        originalName: imported.originalName,
        sourceType: imported.sourceType,
        sourceUrl: url,
        inputPath: imported.filePath,
        beforeReport,
      });
      createdJobs.push(serializeJobForClient(job));
    } catch (err) {
      errors.push({
        url,
        error: err instanceof Error ? err.message : 'Failed to import URL.',
      });
    }
  }

  res.status(createdJobs.length > 0 ? 201 : 400).json({
    jobs: createdJobs,
    errors,
    usage: getUsageSummary(auth.ownerId, auth.plan, Boolean(auth.user), auth.user?.role === 'superadmin'),
  });
});

apiRouter.post('/files/demo', async (req, res) => {
  const auth = req.auth!;
  const kind = req.body?.kind === 'video' ? 'video' : 'image';
  try {
    const generated = kind === 'video' ? await generateDemoAiVideo() : await generateDemoAiImage();
    const beforeReport = await inspectMedia(generated.filePath, generated.mimeType);
    const job = insertJobRecord({
      ownerId: auth.ownerId,
      originalName: generated.originalName,
      sourceType: 'demo',
      inputPath: generated.filePath,
      beforeReport,
    });
    res.status(201).json({
      job: serializeJobForClient(job),
      usage: getUsageSummary(auth.ownerId, auth.plan, Boolean(auth.user), auth.user?.role === 'superadmin'),
    });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Failed to generate demo sample.',
    });
  }
});

async function executeCleanForJob(job: FileJob, options: CleaningOptions): Promise<FileJob> {
  db.prepare(`UPDATE jobs SET status = 'cleaning', error_message = NULL WHERE id = ?`).run(job.id);
  try {
    const { outputPath, outputName, afterReport } = await cleanMediaFile(
      job.id,
      job.kind,
      job.inputPath,
      job.originalName,
      options
    );
    const cleanedAt = new Date().toISOString();
    db.prepare(
      `UPDATE jobs
       SET status = 'cleaned', output_path = ?, output_name = ?, after_report = ?, cleaning_options = ?, cleaned_at = ?
       WHERE id = ?`
    ).run(
      outputPath,
      outputName,
      JSON.stringify(afterReport),
      JSON.stringify(options),
      cleanedAt,
      job.id
    );

    const markersRemoved = Math.max(0, job.beforeReport.findings.length - afterReport.findings.length);
    db.prepare(
      `INSERT INTO usage_logs (id, owner_id, kind, action, markers_removed, bytes_processed, created_at)
       VALUES (?, ?, ?, 'clean', ?, ?, ?)`
    ).run(
      `ulg_${crypto.randomBytes(6).toString('hex')}`,
      job.ownerId,
      job.kind,
      markersRemoved,
      job.beforeReport.fileSize,
      cleanedAt
    );

    const updatedRow = db.prepare('SELECT * FROM jobs WHERE id = ?').get(job.id) as Record<string, unknown>;
    return rowToJob(updatedRow);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Cleaning failed.';
    db.prepare(`UPDATE jobs SET status = 'error', error_message = ? WHERE id = ?`).run(msg, job.id);
    throw err;
  }
}

apiRouter.post('/files/:id/clean', async (req, res) => {
  const auth = req.auth!;
  const isSuper = auth.user?.role === 'superadmin';
  const row = db
    .prepare('SELECT * FROM jobs WHERE id = ? AND owner_id = ?')
    .get(req.params.id, auth.ownerId) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'File job not found or expired.' });
    return;
  }

  const job = rowToJob(row);
  const usage = getUsageSummary(auth.ownerId, auth.plan, Boolean(auth.user), isSuper);

  // Image cleaning is 100% FREE & UNLIMITED for all users.
  // Super Admin has lifetime free unlimited access to everything.
  if (job.kind === 'video' && !usage.unlimited && (usage.remainingToday <= 0 || usage.remainingMonth <= 0)) {
    res.status(402).json({
      error: auth.user
        ? `You used all ${usage.dailyLimit} free video cleans today (Image cleaning is always 100% free!). Upgrade to Pro ($4.99/mo billed annually) for unlimited videos.`
        : `You used your 1 free guest video clean today (Image cleaning is always 100% free!). Sign in for 3 free video cleans/day or upgrade to Pro.`,
      code: 'QUOTA_EXCEEDED',
    });
    return;
  }

  if (!fs.existsSync(job.inputPath)) {
    res.status(410).json({ error: 'Source file was auto-purged for privacy. Please re-upload.' });
    return;
  }

  const options = parseCleaningOptions(req.body);
  try {
    const updated = await executeCleanForJob(job, options);
    res.json({
      job: serializeJobForClient(updated),
      usage: getUsageSummary(auth.ownerId, auth.plan, Boolean(auth.user), isSuper),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to clean media.' });
  }
});

apiRouter.post('/files/clean-batch', async (req, res) => {
  const auth = req.auth!;
  const isSuper = auth.user?.role === 'superadmin';
  const jobIds: string[] = Array.isArray(req.body?.jobIds) ? req.body.jobIds.map(String) : [];
  if (jobIds.length === 0) {
    res.status(400).json({ error: 'No files selected for batch cleaning.' });
    return;
  }

  const options = parseCleaningOptions(req.body?.options || req.body);
  const cleanedJobs = [];
  const errors: Array<{ id: string; error: string }> = [];

  for (const id of jobIds) {
    const row = db
      .prepare('SELECT * FROM jobs WHERE id = ? AND owner_id = ?')
      .get(id, auth.ownerId) as Record<string, unknown> | undefined;
    if (!row) {
      errors.push({ id, error: 'Not found.' });
      continue;
    }

    const job = rowToJob(row);
    const usage = getUsageSummary(auth.ownerId, auth.plan, Boolean(auth.user), isSuper);

    // Images are 100% free & unlimited; only videos count toward Free daily quota
    if (job.kind === 'video' && !usage.unlimited && (usage.remainingToday <= 0 || usage.remainingMonth <= 0)) {
      errors.push({
        id,
        error: auth.user
          ? 'Daily free video limit (3/day) reached. Upgrade to Pro for unlimited videos (images remain 100% free).'
          : 'Free guest video limit (1/day) reached. Sign in for 3/day or upgrade to Pro (images remain 100% free).',
      });
      continue;
    }

    if (!fs.existsSync(job.inputPath)) {
      errors.push({ id, error: 'Source file expired.' });
      continue;
    }

    try {
      const updated = await executeCleanForJob(job, options);
      cleanedJobs.push(serializeJobForClient(updated));
    } catch (err) {
      errors.push({ id, error: err instanceof Error ? err.message : 'Cleaning error.' });
    }
  }

  res.json({
    jobs: cleanedJobs,
    errors,
    usage: getUsageSummary(auth.ownerId, auth.plan, Boolean(auth.user), isSuper),
  });
});

apiRouter.get('/files/:id/preview', (req, res) => {
  const row = db
    .prepare('SELECT * FROM jobs WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).end();
    return;
  }
  const job = rowToJob(row);
  const variant = req.query.variant === 'cleaned' ? 'cleaned' : 'original';
  const targetPath = variant === 'cleaned' && job.outputPath ? job.outputPath : job.inputPath;

  if (!fs.existsSync(targetPath)) {
    res.status(404).end();
    return;
  }
  res.sendFile(targetPath);
});

apiRouter.get('/files/:id/download', (req, res) => {
  const row = db
    .prepare('SELECT * FROM jobs WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  const job = rowToJob(row);
  if (!job.outputPath || !fs.existsSync(job.outputPath)) {
    res.status(404).json({ error: 'Cleaned file is not ready or has expired.' });
    return;
  }
  const safeName = (job.outputName || `cleaned_${job.originalName}`).replace(/["\r\n]/g, '_');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="${safeName}"; filename*=UTF-8''${encodeURIComponent(safeName)}`
  );
  res.sendFile(job.outputPath);
});

apiRouter.get('/files/:id/audit', (req, res) => {
  const row = db
    .prepare('SELECT * FROM jobs WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;
  if (!row) {
    res.status(404).json({ error: 'Job not found.' });
    return;
  }
  const job = rowToJob(row);
  const report = {
    service: 'MetaPurge AI Forensic Metadata Audit',
    generatedAt: new Date().toISOString(),
    jobId: job.id,
    originalName: job.originalName,
    cleanedName: job.outputName,
    mediaKind: job.kind,
    cleaningOptions: job.cleaningOptions,
    verification: {
      c2paRemoved: job.beforeReport.hasC2PA && !job.afterReport?.hasC2PA,
      iptcAiRemoved: job.beforeReport.hasIPTCAI && !job.afterReport?.hasIPTCAI,
      xmpAiRemoved: job.beforeReport.hasXMPAI && !job.afterReport?.hasXMPAI,
      gpsRemoved: job.beforeReport.hasGPS && !job.afterReport?.hasGPS,
      hashReset: Boolean(job.afterReport && job.beforeReport.sha256 !== job.afterReport.sha256),
      riskScoreBefore: job.beforeReport.riskScore,
      riskScoreAfter: job.afterReport?.riskScore ?? null,
    },
    before: job.beforeReport,
    after: job.afterReport || null,
  };
  res.setHeader('Content-Disposition', `attachment; filename="${job.id}_forensic_audit.json"`);
  res.json(report);
});

function streamZipForJobs(rows: Record<string, unknown>[], res: express.Response): void {
  const validJobs = rows.map(rowToJob).filter((j) => j.outputPath && fs.existsSync(j.outputPath));

  if (validJobs.length === 0) {
    res.status(404).json({ error: 'No cleaned files available to archive.' });
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader(
    'Content-Disposition',
    `attachment; filename="metapurge_cleaned_batch_${Date.now()}.zip"`
  );

  const archive = archiver('zip', { zlib: { level: 6 } });
  archive.on('error', () => {
    if (!res.headersSent) res.status(500).end();
  });
  archive.pipe(res);

  const usedNames = new Set<string>();
  for (const job of validJobs) {
    let name = job.outputName || `cleaned_${job.originalName}`;
    if (usedNames.has(name)) {
      const parsed = path.parse(name);
      name = `${parsed.name}_${job.id.slice(-4)}${parsed.ext}`;
    }
    usedNames.add(name);
    archive.file(job.outputPath!, { name });
  }
  archive.finalize();
}

apiRouter.get('/files/download-zip', (req, res) => {
  const idsParam = String(req.query.ids || '').trim();
  const jobIds = idsParam
    .split(',')
    .map((s) => s.trim())
    .filter((s) => /^job_[a-f0-9]+$/i.test(s))
    .slice(0, 100);

  if (jobIds.length === 0) {
    res.status(400).json({ error: 'No valid file IDs provided.' });
    return;
  }

  const rows = db
    .prepare(
      `SELECT * FROM jobs WHERE status = 'cleaned' AND id IN (${jobIds.map(() => '?').join(',')})`
    )
    .all(...jobIds) as Record<string, unknown>[];

  streamZipForJobs(rows, res);
});

apiRouter.post('/files/download-zip', (req, res) => {
  const auth = req.auth!;
  const jobIds: string[] = Array.isArray(req.body?.jobIds) ? req.body.jobIds.map(String) : [];

  const rows = (
    jobIds.length > 0
      ? db
          .prepare(
            `SELECT * FROM jobs WHERE owner_id = ? AND status = 'cleaned' AND id IN (${jobIds
              .map(() => '?')
              .join(',')})`
          )
          .all(auth.ownerId, ...jobIds)
      : db
          .prepare(
            `SELECT * FROM jobs WHERE owner_id = ? AND status = 'cleaned' ORDER BY cleaned_at DESC LIMIT 100`
          )
          .all(auth.ownerId)
  ) as Record<string, unknown>[];

  streamZipForJobs(rows, res);
});

apiRouter.delete('/files/:id', (req, res) => {
  const auth = req.auth!;
  const row = db
    .prepare('SELECT * FROM jobs WHERE id = ? AND owner_id = ?')
    .get(req.params.id, auth.ownerId) as Record<string, unknown> | undefined;

  if (!row) {
    res.status(404).json({ error: 'File not found.' });
    return;
  }
  const job = rowToJob(row);
  if (fs.existsSync(job.inputPath)) fs.unlinkSync(job.inputPath);
  if (job.outputPath && fs.existsSync(job.outputPath)) fs.unlinkSync(job.outputPath);
  db.prepare('DELETE FROM jobs WHERE id = ?').run(job.id);
  res.json({ ok: true });
});

// ---------- BILLING & SUBSCRIPTIONS ----------

apiRouter.get('/billing/overview', (req, res) => {
  const auth = req.auth!;
  const invoices = auth.user
    ? (db
        .prepare('SELECT * FROM invoices WHERE user_id = ? ORDER BY created_at DESC LIMIT 20')
        .all(auth.user.id) as Record<string, unknown>[])
    : [];

  res.json({
    plans: PLAN_LIST,
    currentPlan: auth.plan,
    user: auth.user,
    usage: getUsageSummary(auth.ownerId, auth.plan, Boolean(auth.user), auth.user?.role === 'superadmin'),
    invoices: invoices.map((i) => ({
      id: String(i.id),
      plan: String(i.plan),
      billingCycle: String(i.billing_cycle),
      amountUsd: Number(i.amount_usd),
      status: String(i.status),
      cardLast4: String(i.card_last4),
      createdAt: String(i.created_at),
    })),
  });
});

apiRouter.post('/billing/subscribe', requireUser, (req, res) => {
  const auth = req.auth!;
  const planId = String(req.body?.planId || '') as PlanId;
  const billingCycle = req.body?.billingCycle === 'yearly' ? 'yearly' : 'monthly';
  const cardLast4 = String(req.body?.cardLast4 || '4242').replace(/\D/g, '').slice(-4) || '4242';

  const plan = PLANS[planId];
  if (!plan) {
    res.status(400).json({ error: 'Invalid subscription plan selected.' });
    return;
  }

  db.prepare(
    `UPDATE users SET plan = ?, billing_cycle = ?, subscription_status = 'active' WHERE id = ?`
  ).run(plan.id, billingCycle, auth.user!.id);

  const amountUsd = billingCycle === 'yearly' ? plan.annualTotalPrice : plan.monthlyPrice;
  const invoiceId = `inv_${crypto.randomBytes(6).toString('hex')}`;
  if (amountUsd > 0) {
    db.prepare(
      `INSERT INTO invoices (id, user_id, plan, billing_cycle, amount_usd, status, card_last4, created_at)
       VALUES (?, ?, ?, ?, ?, 'paid', ?, ?)`
    ).run(
      invoiceId,
      auth.user!.id,
      plan.id,
      billingCycle,
      amountUsd,
      cardLast4,
      new Date().toISOString()
    );
  }

  const updatedRow = db
    .prepare('SELECT * FROM users WHERE id = ?')
    .get(auth.user!.id) as Record<string, unknown>;
  const updatedUser = rowToUser(updatedRow);

  res.json({
    user: updatedUser,
    plan,
    invoiceId: amountUsd > 0 ? invoiceId : null,
    usage: getUsageSummary(updatedUser.id, plan, true),
  });
});

// ---------- SINGLE SUPER ADMIN CONSOLE ----------

apiRouter.get('/admin/overview', requireSuperAdmin, (_req, res) => {
  const allUsers = (
    db.prepare('SELECT * FROM users ORDER BY created_at DESC').all() as Record<string, unknown>[]
  ).map(rowToUser);

  const regularUsers = allUsers.filter((u) => u.role !== 'superadmin');

  let mrr = 0;
  const planBreakdown = { free: 0, proAnnual: 0, proMonthly: 0 };
  for (const u of regularUsers) {
    if (u.plan === 'free' || u.subscriptionStatus !== 'active') {
      planBreakdown.free += 1;
    } else if (u.billingCycle === 'yearly') {
      planBreakdown.proAnnual += 1;
      mrr += PLANS.pro.yearlyPrice;
    } else {
      planBreakdown.proMonthly += 1;
      mrr += PLANS.pro.monthlyPrice;
    }
  }
  mrr = Math.round(mrr * 100) / 100;

  const usageAgg = db
    .prepare(
      `SELECT COUNT(*) as totalCleans, COALESCE(SUM(markers_removed), 0) as totalMarkers, COALESCE(SUM(bytes_processed), 0) as totalBytes
       FROM usage_logs WHERE action = 'clean'`
    )
    .get() as { totalCleans: number; totalMarkers: number; totalBytes: number };

  const activeFiles = db.prepare('SELECT COUNT(*) as cnt FROM jobs').get() as { cnt: number };

  const recentInvoices = db
    .prepare(
      `SELECT i.*, u.email, u.name FROM invoices i LEFT JOIN users u ON u.id = i.user_id ORDER BY i.created_at DESC LIMIT 20`
    )
    .all() as Record<string, unknown>[];

  const settingsRows = db.prepare('SELECT key, value FROM saas_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const settings: Record<string, string> = {};
  for (const s of settingsRows) {
    if (s.key === 'serppalApiKey') continue; // Never return secret key in plaintext
    settings[s.key] = s.value;
  }
  settings.serppalMcpUrl = getSerpPalConfig().url;
  settings.serppalKeyPreview = getMaskedSerpPalKey();

  res.json({
    metrics: {
      mrr,
      arr: Math.round(mrr * 12 * 100) / 100,
      totalUsers: regularUsers.length,
      paidSubscribers: planBreakdown.proAnnual + planBreakdown.proMonthly,
      totalCleans: Number(usageAgg.totalCleans || 0),
      totalMarkersPurged: Number(usageAgg.totalMarkers || 0),
      totalBytesProcessed: Number(usageAgg.totalBytes || 0),
      activeTempFiles: Number(activeFiles.cnt || 0),
      planBreakdown,
    },
    users: regularUsers,
    recentInvoices: recentInvoices.map((i) => ({
      id: String(i.id),
      userEmail: String(i.email || ''),
      userName: String(i.name || ''),
      plan: String(i.plan),
      billingCycle: String(i.billing_cycle),
      amountUsd: Number(i.amount_usd),
      status: String(i.status),
      createdAt: String(i.created_at),
    })),
    settings,
  });
});

apiRouter.patch('/admin/users/:id/plan', requireSuperAdmin, (req, res) => {
  const target = db.prepare('SELECT role FROM users WHERE id = ?').get(req.params.id) as
    | { role: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.role === 'superadmin') {
    res.status(403).json({ error: 'Cannot modify Super Admin account via user table.' });
    return;
  }

  const planId = String(req.body?.planId || '') as PlanId;
  const billingCycle = req.body?.billingCycle === 'yearly' ? 'yearly' : 'monthly';
  if (!PLANS[planId]) {
    res.status(400).json({ error: 'Invalid plan.' });
    return;
  }
  db.prepare(`UPDATE users SET plan = ?, billing_cycle = ?, subscription_status = 'active' WHERE id = ?`).run(
    planId,
    billingCycle,
    req.params.id
  );
  res.json({ ok: true });
});

apiRouter.patch('/admin/users/:id/status', requireSuperAdmin, (req, res) => {
  const target = db.prepare('SELECT role FROM users WHERE id = ?').get(req.params.id) as
    | { role: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.role === 'superadmin') {
    res.status(403).json({ error: 'Super Admin cannot be paused.' });
    return;
  }
  const status = req.body?.status === 'paused' ? 'paused' : 'active';
  db.prepare('UPDATE users SET subscription_status = ? WHERE id = ?').run(status, req.params.id);
  res.json({ ok: true });
});

apiRouter.delete('/admin/users/:id', requireSuperAdmin, (req, res) => {
  const target = db.prepare('SELECT role FROM users WHERE id = ?').get(req.params.id) as
    | { role: string }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }
  if (target.role === 'superadmin') {
    res.status(403).json({ error: 'The Super Admin account cannot be deleted.' });
    return;
  }
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(req.params.id);
  db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

apiRouter.patch('/admin/settings', requireSuperAdmin, (req, res) => {
  const allowedKeys = new Set([
    'brandName',
    'stripeMode',
    'stripePublishableKey',
    'autoDeleteMinutes',
    'guestFreeEnabled',
    'sslCommerzReady',
    'serppalMcpUrl',
    'serppalApiKey',
  ]);
  const updates = req.body || {};
  for (const [k, v] of Object.entries(updates)) {
    if (allowedKeys.has(k)) {
      const strVal = String(v).trim();
      if (k === 'serppalApiKey' && !strVal) continue;
      db.prepare('INSERT OR REPLACE INTO saas_settings (key, value) VALUES (?, ?)').run(k, strVal);
    }
  }
  res.json({ ok: true });
});

// ---------- SERPPAL WRITING TOOLS (MCP SERVER BRIDGE) ----------

apiRouter.get('/writing/status', async (_req, res) => {
  const status = await getSerpPalStatus();
  res.json(status);
});

apiRouter.get('/writing/projects', async (_req, res) => {
  try {
    const data = await callSerpPalTool('list_projects');
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to list projects.' });
  }
});

apiRouter.get('/writing/articles', async (req, res) => {
  try {
    const args: Record<string, unknown> = {};
    if (req.query.project_id) args.project_id = String(req.query.project_id);
    if (req.query.search) args.search = String(req.query.search);
    if (req.query.status === 'todo' || req.query.status === 'published') {
      args.status = req.query.status;
    }
    if (req.query.limit) args.limit = Math.min(50, Math.max(1, Number(req.query.limit) || 25));
    if (req.query.page) args.page = Math.max(1, Number(req.query.page) || 1);

    const data = await callSerpPalTool('list_articles', args);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to list articles.' });
  }
});

apiRouter.get('/writing/articles/:id', async (req, res) => {
  try {
    const format = req.query.format === 'text' ? 'text' : 'html';
    const includeSeoGuide = req.query.include_seo_guide !== 'false';
    const data = await callSerpPalTool('get_article', {
      id: req.params.id,
      format,
      include_seo_guide: includeSeoGuide,
    });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load article.' });
  }
});

apiRouter.put('/writing/articles/:id', async (req, res) => {
  try {
    const { title, meta, content_html } = req.body || {};
    const args: Record<string, unknown> = { id: req.params.id };
    if (typeof title === 'string') args.title = title;
    if (typeof meta === 'string') args.meta = meta;
    if (typeof content_html === 'string') args.content_html = content_html;

    const data = await callSerpPalTool('update_article', args);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to save article.' });
  }
});

apiRouter.post('/writing/analyze', async (req, res) => {
  try {
    const { project_id, keyword, location, language } = req.body || {};
    if (!project_id || !keyword) {
      res.status(400).json({ error: 'Project and target keyword are required.' });
      return;
    }
    const args: Record<string, unknown> = {
      project_id: String(project_id),
      keyword: String(keyword).trim(),
    };
    if (location) args.location = Number(location);
    if (language) args.language = String(language).trim();

    const data = await callSerpPalTool('analyze_keyword', args);
    res.status(201).json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Keyword analysis failed.' });
  }
});

apiRouter.get('/writing/sites', async (req, res) => {
  try {
    const project_id = String(req.query.project_id || '');
    if (!project_id) {
      res.json({ sites: [] });
      return;
    }
    const data = await callSerpPalTool('list_sites', { project_id });
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load sites.' });
  }
});

apiRouter.get('/writing/media', async (req, res) => {
  try {
    const args: Record<string, unknown> = {};
    if (req.query.kind === 'image' || req.query.kind === 'video') args.kind = req.query.kind;
    if (req.query.page) args.page = Number(req.query.page) || 1;
    const data = await callSerpPalTool('list_media', args);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load media library.' });
  }
});

apiRouter.post('/writing/media/url', async (req, res) => {
  try {
    const { url, alt } = req.body || {};
    if (!url) {
      res.status(400).json({ error: 'Public https media URL is required.' });
      return;
    }
    const data = await callSerpPalTool('add_media_from_url', {
      url: String(url).trim(),
      alt: alt ? String(alt).trim() : undefined,
    });
    res.status(201).json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to add media URL.' });
  }
});

apiRouter.post('/writing/graphics', async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.kind || !body.title) {
      res.status(400).json({ error: 'Graphic kind and title are required.' });
      return;
    }
    const data = await callSerpPalTool('create_graphic', body);
    res.status(201).json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to generate graphic.' });
  }
});

apiRouter.get('/writing/posts', async (req, res) => {
  try {
    const args: Record<string, unknown> = {};
    if (req.query.project_id) args.project_id = String(req.query.project_id);
    if (req.query.status) args.status = String(req.query.status);
    if (req.query.article_id) args.article_id = String(req.query.article_id);
    const data = await callSerpPalTool('list_posts', args);
    res.json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Failed to load posts.' });
  }
});

apiRouter.post('/writing/publish', async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.article_id || !body.site_id) {
      res.status(400).json({ error: 'Article and connected site are required to publish.' });
      return;
    }
    const data = await callSerpPalTool('publish_article', body);
    res.status(201).json(data);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Publish failed.' });
  }
});

apiRouter.post('/writing/posts/:id/action', async (req, res) => {
  try {
    const action = String(req.body?.action || '');
    const id = req.params.id;
    if (action === 'cancel') {
      const data = await callSerpPalTool('cancel_post', { id });
      res.json(data);
      return;
    }
    if (action === 'retry') {
      const data = await callSerpPalTool('retry_post', { id });
      res.json(data);
      return;
    }
    if (action === 'reschedule') {
      const when = String(req.body?.when || 'now');
      const data = await callSerpPalTool('reschedule_post', { id, when });
      res.json(data);
      return;
    }
    res.status(400).json({ error: 'Unsupported post action.' });
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : 'Post action failed.' });
  }
});

export function startPrivacyCleanupCron(): void {
  const runPurge = () => {
    try {
      const now = new Date().toISOString();
      const expired = db
        .prepare('SELECT id, input_path, output_path FROM jobs WHERE expires_at < ?')
        .all(now) as Array<{ id: string; input_path: string; output_path: string | null }>;

      for (const row of expired) {
        if (row.input_path && fs.existsSync(row.input_path)) {
          fs.unlinkSync(row.input_path);
        }
        if (row.output_path && fs.existsSync(row.output_path)) {
          fs.unlinkSync(row.output_path);
        }
        db.prepare('DELETE FROM jobs WHERE id = ?').run(row.id);
      }
    } catch {
      // ignore cleanup error
    }
  };
  setInterval(runPurge, 5 * 60 * 1000);
}
