import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns/promises';
import net from 'node:net';
import crypto from 'node:crypto';
import { UPLOAD_DIR } from './db.ts';

export interface ImportedUrlResult {
  filePath: string;
  originalName: string;
  mimeType: string;
  sourceType: 'gdrive' | 'url';
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts[0] === 10) return true;
    if (parts[0] === 127) return true;
    if (parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return (
      lower === '::1' ||
      lower.startsWith('fc') ||
      lower.startsWith('fd') ||
      lower.startsWith('fe80') ||
      lower.startsWith('::ffff:127.') ||
      lower.startsWith('::ffff:10.') ||
      lower.startsWith('::ffff:192.168.')
    );
  }
  return true;
}

async function assertSafeUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format. Please enter a valid https:// or Google Drive link.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS links are supported.');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) {
    throw new Error('Private/local network URLs are not allowed.');
  }
  if (net.isIP(hostname) && isPrivateIp(hostname)) {
    throw new Error('Private IP addresses are not allowed.');
  }
  try {
    const records = await dns.lookup(hostname, { all: true });
    for (const r of records) {
      if (isPrivateIp(r.address)) {
        throw new Error('URL resolves to a private network address.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('private')) throw err;
    throw new Error(`Could not resolve domain: ${hostname}`);
  }
  return parsed;
}

export function extractGoogleDriveFileId(rawUrl: string): string | null {
  try {
    const url = new URL(rawUrl.trim());
    const host = url.hostname.toLowerCase();
    if (!host.includes('drive.google.com') && !host.includes('docs.google.com') && !host.includes('drive.usercontent.google.com')) {
      return null;
    }
    const fileMatch = url.pathname.match(/\/(?:file\/d|d)\/([a-zA-Z0-9_-]{10,})/);
    if (fileMatch?.[1]) return fileMatch[1];

    const idParam = url.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) return idParam;
  } catch {
    return null;
  }
  return null;
}

function normalizeDownloadUrl(rawUrl: string): { fetchUrl: string; sourceType: 'gdrive' | 'url'; driveId: string | null } {
  const driveId = extractGoogleDriveFileId(rawUrl);
  if (driveId) {
    return {
      fetchUrl: `https://drive.usercontent.google.com/download?id=${encodeURIComponent(driveId)}&export=download&confirm=t`,
      sourceType: 'gdrive',
      driveId,
    };
  }

  // Normalize Dropbox share links
  try {
    const u = new URL(rawUrl.trim());
    if (u.hostname.includes('dropbox.com')) {
      u.searchParams.set('dl', '1');
      return { fetchUrl: u.toString(), sourceType: 'url', driveId: null };
    }
  } catch {
    // ignore
  }

  return { fetchUrl: rawUrl.trim(), sourceType: 'url', driveId: null };
}

function detectFileTypeFromMagic(buf: Buffer): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;
  // JPEG
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { ext: '.jpg', mime: 'image/jpeg' };
  }
  // PNG
  if (buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') {
    return { ext: '.png', mime: 'image/png' };
  }
  // WebP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: '.webp', mime: 'image/webp' };
  }
  // GIF
  if (buf.subarray(0, 4).toString('ascii') === 'GIF8') {
    return { ext: '.gif', mime: 'image/gif' };
  }
  // MP4 / MOV / AVIF (ISO BMFF)
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand === 'avif' || brand === 'avis') return { ext: '.avif', mime: 'image/avif' };
    if (brand === 'qt  ') return { ext: '.mov', mime: 'video/quicktime' };
    return { ext: '.mp4', mime: 'video/mp4' };
  }
  // WebM / MKV
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: '.webm', mime: 'video/webm' };
  }
  return null;
}

function extractFilenameFromHeader(disposition: string | null): string | null {
  if (!disposition) return null;
  const utf8Match = disposition.match(/filename\*=UTF-8''([^;\n]+)/i);
  if (utf8Match?.[1]) {
    try {
      return decodeURIComponent(utf8Match[1]).replace(/["']/g, '').trim();
    } catch {
      return utf8Match[1];
    }
  }
  const match = disposition.match(/filename="?([^";\n]+)"?/i);
  return match?.[1]?.trim() || null;
}

export async function importMediaFromUrl(
  rawUrl: string,
  maxBytes: number
): Promise<ImportedUrlResult> {
  await assertSafeUrl(rawUrl);
  const { fetchUrl, sourceType, driveId } = normalizeDownloadUrl(rawUrl);
  await assertSafeUrl(fetchUrl);

  const headers = {
    'User-Agent': 'Mozilla/5.0 (compatible; MetaPurgeAI/1.0)',
    Accept: 'image/*,video/*,*/*;q=0.8',
  };

  let response = await fetch(fetchUrl, { redirect: 'follow', headers });

  // Handle Google Drive HTML virus-scan warning page fallback
  const contentTypeInitial = response.headers.get('content-type') || '';
  if (sourceType === 'gdrive' && driveId && contentTypeInitial.includes('text/html')) {
    const html = await response.text();
    const confirmMatch = html.match(/name="confirm"\s+value="([^"]+)"/i) || html.match(/confirm=([0-9A-Za-z_-]+)/);
    const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
    if (confirmMatch?.[1]) {
      const retryUrl = new URL('https://drive.usercontent.google.com/download');
      retryUrl.searchParams.set('id', driveId);
      retryUrl.searchParams.set('export', 'download');
      retryUrl.searchParams.set('confirm', confirmMatch[1]);
      if (uuidMatch?.[1]) retryUrl.searchParams.set('uuid', uuidMatch[1]);
      response = await fetch(retryUrl.toString(), { redirect: 'follow', headers });
    } else {
      throw new Error(
        'Google Drive link is not publicly accessible. Please set sharing to "Anyone with the link → Viewer" and try again.'
      );
    }
  }

  if (!response.ok) {
    throw new Error(`Failed to fetch URL (HTTP ${response.status}). Make sure the link is public and direct.`);
  }

  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > maxBytes) {
    throw new Error(`Remote file exceeds your plan limit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
  }

  const reader = response.body?.getReader();
  if (!reader) {
    throw new Error('Unable to read remote file stream.');
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel();
        throw new Error(`Remote file exceeds your plan limit (${Math.round(maxBytes / (1024 * 1024))} MB).`);
      }
      chunks.push(Buffer.from(value));
    }
  }

  const fullBuffer = Buffer.concat(chunks);
  if (fullBuffer.length < 64) {
    throw new Error('Downloaded file is empty or too small to be a valid image/video.');
  }

  const detected = detectFileTypeFromMagic(fullBuffer);
  if (!detected) {
    throw new Error(
      'The link did not return a supported image or video file (JPG, PNG, WebP, AVIF, MP4, MOV, WebM). For Google Drive, ensure the file is shared publicly.'
    );
  }

  const headerName = extractFilenameFromHeader(response.headers.get('content-disposition'));
  let originalName = headerName || '';
  if (!originalName) {
    try {
      const pathBase = path.basename(new URL(rawUrl).pathname);
      if (pathBase && pathBase.includes('.') && !pathBase.includes('view')) {
        originalName = pathBase;
      }
    } catch {
      // ignore
    }
  }
  if (!originalName) {
    originalName = sourceType === 'gdrive' ? `gdrive_${driveId?.slice(0, 8) || 'media'}${detected.ext}` : `imported_media${detected.ext}`;
  }
  if (!path.extname(originalName)) {
    originalName += detected.ext;
  }

  const fileId = crypto.randomBytes(10).toString('hex');
  const filePath = path.join(UPLOAD_DIR, `${fileId}${detected.ext}`);
  fs.writeFileSync(filePath, fullBuffer);

  return {
    filePath,
    originalName,
    mimeType: detected.mime,
    sourceType,
  };
}
