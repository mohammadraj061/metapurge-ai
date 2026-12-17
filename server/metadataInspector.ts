import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import exifr from 'exifr';
import type { InspectionReport, MediaKind, MetadataFinding, RiskLevel } from './types.ts';

const execFileAsync = promisify(execFile);

const AI_TOOL_SIGNATURES: Array<{ pattern: RegExp; tool: string }> = [
  { pattern: /\bmidjourney\b/i, tool: 'Midjourney' },
  { pattern: /\bdall[\s-]?e\b/i, tool: 'DALL-E' },
  { pattern: /\bopenai\b|\bchatgpt\b/i, tool: 'OpenAI / ChatGPT' },
  { pattern: /\bfirefly\b|\badobe\s+generative\b|\bgenerative\s+fill\b/i, tool: 'Adobe Firefly / GenFill' },
  { pattern: /\bstable\s*diffusion\b|\bautomatic1111\b|\bforge\b/i, tool: 'Stable Diffusion' },
  { pattern: /\bcomfyui\b/i, tool: 'ComfyUI' },
  { pattern: /\bleonardo\.?ai\b/i, tool: 'Leonardo AI' },
  { pattern: /\bideogram\b/i, tool: 'Ideogram' },
  { pattern: /\bflux(\.\d)?\b/i, tool: 'Flux AI' },
  { pattern: /\brunway\b|\bgen-[234]\b/i, tool: 'Runway ML' },
  { pattern: /\bsora\b/i, tool: 'OpenAI Sora' },
  { pattern: /\bkling\b/i, tool: 'Kling AI' },
  { pattern: /\bluma\b|\bdream\s*machine\b/i, tool: 'Luma Dream Machine' },
  { pattern: /\bpika\b/i, tool: 'Pika Labs' },
  { pattern: /\bveo\b|\bimagen\b|\bsynthid\b|\bgoogle\s+deepmind\b/i, tool: 'Google Imagen / Veo' },
  { pattern: /\bmeta\s+ai\b|\bimagine\s+with\s+meta\b/i, tool: 'Meta AI' },
  { pattern: /\bcapcut\b/i, tool: 'CapCut' },
  { pattern: /\bcanva\b/i, tool: 'Canva AI' },
  { pattern: /\btrainedalgorithmicmedia\b|\bcompositewithtrainedalgorithmicmedia\b|\balgorithmicmedia\b/i, tool: 'IPTC AI Provenance' },
  { pattern: /\bc2pa\b|\bcontent\s+credentials\b|\bcontentauthenticity\b/i, tool: 'C2PA Content Credentials' },
];

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.webm', '.mkv', '.m4v', '.avi']);
const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.avif', '.tiff', '.tif', '.gif']);

export function detectMediaKind(filePath: string, mimeHint?: string): MediaKind {
  if (mimeHint?.startsWith('video/')) return 'video';
  if (mimeHint?.startsWith('image/')) return 'image';
  const ext = path.extname(filePath).toLowerCase();
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (IMAGE_EXTS.has(ext)) return 'image';

  // Fallback magic bytes
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(16);
  fs.readSync(fd, buf, 0, 16, 0);
  fs.closeSync(fd);

  const ftyp = buf.subarray(4, 8).toString('ascii');
  if (ftyp === 'ftyp') {
    const brand = buf.subarray(8, 12).toString('ascii').toLowerCase();
    if (brand === 'avif' || brand === 'heic' || brand === 'heif' || brand === 'mif1') {
      return 'image';
    }
    return 'video';
  }
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return 'video';
  }
  return 'image';
}

export async function computeSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
    stream.on('error', reject);
  });
}

function truncateValue(val: unknown, max = 260): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') {
    const cleaned = val.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, ' ').trim();
    return cleaned.length > max ? `${cleaned.slice(0, max)}…` : cleaned;
  }
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    try {
      const s = JSON.stringify(val);
      return s.length > max ? `${s.slice(0, max)}…` : s;
    } catch {
      return String(val);
    }
  }
  return String(val);
}

function detectToolsInText(text: string, foundTools: Set<string>): void {
  for (const sig of AI_TOOL_SIGNATURES) {
    if (sig.pattern.test(text)) {
      foundTools.add(sig.tool);
    }
  }
}

function computeRiskLevel(score: number): RiskLevel {
  if (score === 0) return 'NONE';
  if (score < 25) return 'LOW';
  if (score < 55) return 'MEDIUM';
  if (score < 80) return 'HIGH';
  return 'CRITICAL';
}

function extractPngTextChunks(buf: Buffer): Array<{ type: string; key: string; value: string }> {
  const chunks: Array<{ type: string; key: string; value: string }> = [];
  if (buf.length < 8 || buf.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') {
    return chunks;
  }
  let offset = 8;
  while (offset + 8 <= buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString('ascii');
    const dataStart = offset + 8;
    const dataEnd = dataStart + length;
    if (dataEnd > buf.length) break;

    if (type === 'tEXt' || type === 'iTXt' || type === 'zTXt' || type === 'eXIf') {
      const data = buf.subarray(dataStart, dataEnd);
      if (type === 'eXIf') {
        chunks.push({ type, key: 'PNG eXIf Chunk', value: `${length} bytes embedded EXIF` });
      } else {
        const nullIdx = data.indexOf(0);
        const key = nullIdx > 0 ? data.subarray(0, nullIdx).toString('latin1') : type;
        const valRaw =
          nullIdx > 0 ? data.subarray(nullIdx + 1, Math.min(data.length, nullIdx + 500)).toString('utf8') : '';
        chunks.push({ type, key, value: truncateValue(valRaw, 260) });
      }
    }
    offset = dataEnd + 4;
    if (type === 'IEND') break;
  }
  return chunks;
}

function scanBinaryForProvenance(buf: Buffer): {
  hasC2PA: boolean;
  c2paDetails: string[];
  xmpPackets: string[];
  iptcDigitalSourceTypes: string[];
} {
  const ascii = buf.toString('latin1');
  const c2paDetails: string[] = [];

  // Look for C2PA / JUMBF boxes (c2pa, jumb, c2ma, c2cl, urn:c2pa)
  const hasJumb = buf.includes(Buffer.from('jumb', 'ascii'));
  const hasC2paBox = buf.includes(Buffer.from('c2pa', 'ascii'));
  const hasCai = /contentauthenticity|c2pa\.actions|c2pa\.assertions|urn:c2pa|c2pa\.trainedAlgorithmicMedia/i.test(ascii);

  if (hasJumb) c2paDetails.push('JUMBF Provenance Box (jumb)');
  if (hasC2paBox) c2paDetails.push('C2PA Manifest Store (c2pa)');
  if (hasCai) c2paDetails.push('CAI Content Credentials Assertion');

  const xmpPackets: string[] = [];
  const xmpRegex = /<x:xmpmeta[\s\S]{0,65000}?<\/x:xmpmeta>/gi;
  let match: RegExpExecArray | null;
  while ((match = xmpRegex.exec(ascii)) !== null) {
    xmpPackets.push(match[0]);
    if (xmpPackets.length >= 3) break;
  }

  const iptcDigitalSourceTypes: string[] = [];
  const dstRegex = /DigitalSourceType[^>="']*?[=>"']\s*([^<"'\s]+)/gi;
  while ((match = dstRegex.exec(ascii)) !== null) {
    if (match[1]) iptcDigitalSourceTypes.push(match[1]);
  }
  const algoRegex = /(trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia|algorithmicMedia|compositeSynthetic)/gi;
  while ((match = algoRegex.exec(ascii)) !== null) {
    if (match[1] && !iptcDigitalSourceTypes.includes(match[1])) {
      iptcDigitalSourceTypes.push(match[1]);
    }
  }

  return {
    hasC2PA: hasJumb || hasC2paBox || hasCai,
    c2paDetails,
    xmpPackets,
    iptcDigitalSourceTypes,
  };
}

async function inspectImage(filePath: string, mimeHint?: string): Promise<InspectionReport> {
  const stat = fs.statSync(filePath);
  const sha256 = await computeSha256(filePath);
  const ext = path.extname(filePath).toLowerCase() || '.jpg';

  const findings: MetadataFinding[] = [];
  const rawTags: Record<string, string> = {};
  const detectedTools = new Set<string>();

  let width: number | undefined;
  let height: number | undefined;
  let format = ext.replace('.', '');

  try {
    const meta = await sharp(filePath).metadata();
    width = meta.width;
    height = meta.height;
    if (meta.format) format = meta.format;
    if (meta.exif) rawTags['Container:EXIF_Bytes'] = `${meta.exif.length} bytes`;
    if (meta.xmp) rawTags['Container:XMP_Bytes'] = `${meta.xmp.length} bytes`;
    if (meta.iptc) rawTags['Container:IPTC_Bytes'] = `${meta.iptc.length} bytes`;
  } catch {
    // Non-fatal
  }

  // Read up to 4MB for binary forensic scan (headers & trailers where metadata lives)
  const fileBuf = fs.readFileSync(filePath);
  const binScan = scanBinaryForProvenance(fileBuf);

  let hasC2PA = binScan.hasC2PA;
  let hasIPTCAI = false;
  let hasXMPAI = false;
  let hasEXIF = false;
  let hasGPS = false;
  let hasPNGChunks = false;

  if (binScan.hasC2PA) {
    detectedTools.add('C2PA Content Credentials');
    findings.push({
      category: 'C2PA',
      severity: 'critical',
      label: 'C2PA / JUMBF Content Credentials',
      key: 'c2pa.manifest',
      value: binScan.c2paDetails.join(' · '),
      facebookImpact: 'Primary signal Meta & Facebook scan to attach the "AI Info" label.',
    });
    rawTags['C2PA:Manifest'] = binScan.c2paDetails.join(', ');
  }

  if (binScan.iptcDigitalSourceTypes.length > 0) {
    hasIPTCAI = true;
    detectedTools.add('IPTC AI Provenance');
    const val = binScan.iptcDigitalSourceTypes.join(', ');
    findings.push({
      category: 'IPTC_AI',
      severity: 'critical',
      label: 'IPTC DigitalSourceType AI Marker',
      key: 'iptcExt:DigitalSourceType',
      value: val,
      facebookImpact: 'Directly triggers Facebook & Instagram automated "AI Info" disclosure.',
    });
    rawTags['IPTC:DigitalSourceType'] = val;
  }

  // Inspect XMP XML packets
  for (const xmp of binScan.xmpPackets) {
    detectToolsInText(xmp, detectedTools);
    const creatorMatch = xmp.match(/CreatorTool[=>"']+\s*([^<"']+)/i);
    const creditMatch = xmp.match(/credit[=>"']+\s*([^<"']+)/i);
    const descMatch = xmp.match(/description[^>]*>[\s\S]*?<rdf:li[^>]*>([^<]+)<\/rdf:li>/i);

    if (creatorMatch?.[1]) {
      rawTags['XMP:CreatorTool'] = truncateValue(creatorMatch[1]);
    }
    if (creditMatch?.[1]) {
      rawTags['XMP:Credit'] = truncateValue(creditMatch[1]);
    }
    if (descMatch?.[1]) {
      rawTags['XMP:Description'] = truncateValue(descMatch[1]);
    }

    const aiHit = AI_TOOL_SIGNATURES.some((s) => s.pattern.test(xmp));
    if (aiHit) {
      hasXMPAI = true;
      findings.push({
        category: 'XMP_AI',
        severity: 'critical',
        label: 'XMP AI Generation Metadata',
        key: 'xmp:packet',
        value: creatorMatch?.[1] || creditMatch?.[1] || descMatch?.[1] || 'AI creator/provenance attributes in XMP XML',
        facebookImpact: 'Read by Meta ingestion pipeline to classify synthetic media.',
      });
    } else {
      rawTags['XMP:Packet'] = `${xmp.length} bytes XML metadata`;
    }
  }

  // Inspect PNG text chunks (Stable Diffusion, ComfyUI, Automatic1111)
  const pngChunks = extractPngTextChunks(fileBuf);
  if (pngChunks.length > 0) {
    hasPNGChunks = true;
    for (const chunk of pngChunks) {
      rawTags[`PNG:${chunk.type}:${chunk.key}`] = chunk.value;
      detectToolsInText(`${chunk.key} ${chunk.value}`, detectedTools);
      const isAiChunk =
        /parameters|prompt|workflow|dream|generation|software|comment|c2pa|xml:com\.adobe\.xmp/i.test(chunk.key) ||
        AI_TOOL_SIGNATURES.some((s) => s.pattern.test(chunk.value));
      findings.push({
        category: 'PNG_CHUNK',
        severity: isAiChunk ? 'high' : 'low',
        label: isAiChunk ? `PNG AI Prompt/Workflow Chunk (${chunk.key})` : `PNG Metadata Chunk (${chunk.key})`,
        key: `PNG.${chunk.type}.${chunk.key}`,
        value: chunk.value || `${chunk.type} chunk present`,
        facebookImpact: isAiChunk
          ? 'Exposes AI prompts, seeds, ComfyUI workflow, or generator tags.'
          : 'Unnecessary embedded text chunk inside PNG container.',
      });
    }
  }

  // Parse EXIF / IPTC / XMP via exifr
  try {
    const parsed = await exifr.parse(fileBuf, {
      tiff: true,
      exif: true,
      gps: true,
      iptc: true,
      xmp: true,
      jfif: false,
      ihdr: false,
    });

    if (parsed && typeof parsed === 'object') {
      const entries = Object.entries(parsed);
      for (const [key, val] of entries) {
        if (val === undefined || val === null) continue;
        if (Buffer.isBuffer(val) || val instanceof Uint8Array) continue;
        const strVal = truncateValue(val);
        if (!strVal) continue;
        rawTags[`EXIF:${key}`] = strVal;

        if (/latitude|longitude|gps/i.test(key)) {
          hasGPS = true;
        }
        if (/make|model|software|datetime|lens|artist|copyright|hostcomputer|creatortool|usercomment|imagedescription/i.test(key)) {
          hasEXIF = true;
        }

        const combined = `${key} ${strVal}`;
        const matchesAI = AI_TOOL_SIGNATURES.some((s) => s.pattern.test(combined));
        if (matchesAI) {
          detectToolsInText(combined, detectedTools);
          if (/digitalsourcetype/i.test(key)) {
            hasIPTCAI = true;
          } else {
            findings.push({
              category: 'EXIF_AI',
              severity: 'high',
              label: `AI Generator Signature in ${key}`,
              key,
              value: strVal,
              facebookImpact: 'Identifies the AI generator or editing software inside EXIF headers.',
            });
          }
        }
      }

      if (hasGPS) {
        const lat = parsed.latitude !== undefined ? Number(parsed.latitude).toFixed(5) : 'present';
        const lon = parsed.longitude !== undefined ? Number(parsed.longitude).toFixed(5) : 'present';
        findings.push({
          category: 'PRIVACY_GPS',
          severity: 'medium',
          label: 'Embedded GPS Location Coordinates',
          key: 'GPSLatitude/Longitude',
          value: `${lat}, ${lon}`,
          facebookImpact: 'Privacy risk: reveals exact physical location & device history.',
        });
      }

      if (hasEXIF) {
        const summaryParts = [parsed.Make, parsed.Model, parsed.Software]
          .filter(Boolean)
          .map((x) => truncateValue(x, 60));
        if (summaryParts.length > 0) {
          findings.push({
            category: 'DEVICE_EXIF',
            severity: 'low',
            label: 'Camera / Software EXIF Headers',
            key: 'EXIF.Header',
            value: summaryParts.join(' · '),
            facebookImpact: 'Carries device model, software name, and original timestamps.',
          });
        }
      }
    }
  } catch {
    // Some WebP/PNG/corrupt EXIF segments may throw in exifr; binary scan already covered provenance
  }

  // Deduplicate findings by key+category
  const uniqueFindings: MetadataFinding[] = [];
  const seen = new Set<string>();
  for (const f of findings) {
    const sig = `${f.category}:${f.key}:${f.value}`;
    if (!seen.has(sig)) {
      seen.add(sig);
      uniqueFindings.push(f);
    }
  }

  // Calculate Risk Score (0-100)
  let riskScore = 0;
  if (hasC2PA) riskScore += 45;
  if (hasIPTCAI) riskScore += 40;
  if (hasXMPAI) riskScore += 30;
  if (uniqueFindings.some((f) => f.category === 'EXIF_AI')) riskScore += 25;
  if (uniqueFindings.some((f) => f.category === 'PNG_CHUNK' && f.severity === 'high')) riskScore += 25;
  if (hasGPS) riskScore += 12;
  if (hasEXIF && riskScore === 0) riskScore += 8;
  riskScore = Math.min(100, riskScore);

  const mimeType =
    mimeHint && mimeHint.startsWith('image/')
      ? mimeHint
      : format === 'jpeg' || format === 'jpg'
      ? 'image/jpeg'
      : `image/${format}`;

  return {
    kind: 'image',
    mimeType,
    extension: ext,
    fileSize: stat.size,
    sha256,
    width,
    height,
    hasC2PA,
    hasIPTCAI,
    hasXMPAI,
    hasEXIF,
    hasGPS,
    hasPNGChunks,
    detectedTools: Array.from(detectedTools),
    riskScore,
    riskLevel: computeRiskLevel(riskScore),
    totalTagsFound: Object.keys(rawTags).length,
    findings: uniqueFindings,
    rawTags,
  };
}

async function inspectVideo(filePath: string, mimeHint?: string): Promise<InspectionReport> {
  const stat = fs.statSync(filePath);
  const sha256 = await computeSha256(filePath);
  const ext = path.extname(filePath).toLowerCase() || '.mp4';

  const findings: MetadataFinding[] = [];
  const rawTags: Record<string, string> = {};
  const detectedTools = new Set<string>();

  let width: number | undefined;
  let height: number | undefined;
  let durationSec: number | undefined;
  let videoCodec: string | undefined;
  let audioCodec: string | undefined;

  let hasC2PA = false;
  let hasIPTCAI = false;
  let hasXMPAI = false;
  let hasEXIF = false;
  let hasGPS = false;

  // 1. Run ffprobe for container, streams, chapters, and tags
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v',
      'quiet',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      '-show_chapters',
      filePath,
    ]);
    const probe = JSON.parse(stdout);
    const fmt = probe.format || {};
    if (fmt.duration) durationSec = Math.round(Number(fmt.duration) * 10) / 10;

    const formatTags: Record<string, string> = fmt.tags || {};
    for (const [k, v] of Object.entries(formatTags)) {
      const val = truncateValue(v);
      if (!val) continue;
      rawTags[`Format:${k}`] = val;

      const combined = `${k} ${val}`;
      if (/location|gps|iso6709/i.test(k)) {
        hasGPS = true;
        findings.push({
          category: 'PRIVACY_GPS',
          severity: 'medium',
          label: `Video GPS Location (${k})`,
          key: `format.${k}`,
          value: val,
          facebookImpact: 'Exposes recording coordinates inside MP4/MOV container.',
        });
      }

      const isAI = AI_TOOL_SIGNATURES.some((s) => s.pattern.test(combined));
      if (isAI) {
        detectToolsInText(combined, detectedTools);
        if (/c2pa/i.test(combined)) hasC2PA = true;
        if (/trainedalgorithmicmedia|algorithmicmedia/i.test(combined)) hasIPTCAI = true;
        hasXMPAI = true;
        findings.push({
          category: 'VIDEO_ATOM',
          severity: 'critical',
          label: `AI Video Tag (${k})`,
          key: `format.tags.${k}`,
          value: val,
          facebookImpact: 'Triggers Facebook Reels & Feed AI-generated content labels.',
        });
      } else if (/encoder|software|creation_time|comment|description|artist|copyright|make|model/i.test(k)) {
        if (!/^Lavf|^VideoHandler|^SoundHandler$/i.test(val)) {
          hasEXIF = true;
          findings.push({
            category: 'CONTAINER',
            severity: 'low',
            label: `Container Metadata (${k})`,
            key: `format.tags.${k}`,
            value: val,
            facebookImpact: 'Reveals encoding software, creation timestamp, or editing tool.',
          });
        }
      }
    }

    const streams: Array<Record<string, unknown>> = probe.streams || [];
    for (const st of streams) {
      const ctype = String(st.codec_type || '');
      if (ctype === 'video' && !videoCodec) {
        videoCodec = String(st.codec_name || '');
        width = Number(st.width) || undefined;
        height = Number(st.height) || undefined;
      } else if (ctype === 'audio' && !audioCodec) {
        audioCodec = String(st.codec_name || '');
      } else if (ctype === 'data' || ctype === 'subtitle') {
        rawTags[`Stream:${st.index}:${ctype}`] = String(st.codec_tag_string || st.codec_name || ctype);
        findings.push({
          category: 'VIDEO_ATOM',
          severity: 'medium',
          label: `Embedded ${ctype.toUpperCase()} Track (Stream #${st.index})`,
          key: `stream.${st.index}`,
          value: String(st.codec_tag_string || st.codec_name || 'Auxiliary data track'),
          facebookImpact: 'Auxiliary MP4/MOV data tracks often carry C2PA manifests or timecodes.',
        });
      }

      const stTags = (st.tags as Record<string, string>) || {};
      for (const [k, v] of Object.entries(stTags)) {
        const val = truncateValue(v);
        if (!val) continue;
        // Skip neutral standard defaults after cleaning
        if ((k === 'language' && val === 'und') || (k === 'handler_name' && /^(VideoHandler|SoundHandler)$/.test(val))) {
          continue;
        }
        if (k === 'vendor_id' && val === '[0][0][0][0]') continue;

        rawTags[`Stream${st.index}:${k}`] = val;
        if (AI_TOOL_SIGNATURES.some((s) => s.pattern.test(`${k} ${val}`))) {
          detectToolsInText(`${k} ${val}`, detectedTools);
          hasXMPAI = true;
          findings.push({
            category: 'VIDEO_ATOM',
            severity: 'critical',
            label: `AI Stream Tag (${k})`,
            key: `stream.${st.index}.${k}`,
            value: val,
            facebookImpact: 'Stream-level AI generator attribution read by social platforms.',
          });
        }
      }
    }

    const chapters: unknown[] = probe.chapters || [];
    if (chapters.length > 0) {
      rawTags['Container:Chapters'] = `${chapters.length} chapter markers`;
      findings.push({
        category: 'CONTAINER',
        severity: 'low',
        label: 'Embedded Chapter Markers',
        key: 'format.chapters',
        value: `${chapters.length} chapter entries`,
        facebookImpact: 'Carries timeline metadata from video editors.',
      });
    }
  } catch {
    // Non-fatal
  }

  // 2. Binary scan of head (512KB) and tail (512KB) of video for C2PA/JUMBF/XMP UUID boxes
  try {
    const chunkSize = Math.min(stat.size, 512 * 1024);
    const fd = fs.openSync(filePath, 'r');
    const headBuf = Buffer.alloc(chunkSize);
    fs.readSync(fd, headBuf, 0, chunkSize, 0);

    let tailBuf = Buffer.alloc(0);
    if (stat.size > chunkSize) {
      const tailLen = Math.min(stat.size - chunkSize, 512 * 1024);
      tailBuf = Buffer.alloc(tailLen);
      fs.readSync(fd, tailBuf, 0, tailLen, stat.size - tailLen);
    }
    fs.closeSync(fd);

    const combinedBuf = Buffer.concat([headBuf, tailBuf]);
    const binScan = scanBinaryForProvenance(combinedBuf);

    if (binScan.hasC2PA) {
      hasC2PA = true;
      detectedTools.add('C2PA Content Credentials');
      findings.push({
        category: 'C2PA',
        severity: 'critical',
        label: 'Video C2PA / JUMBF Provenance Box',
        key: 'mp4.uuid.c2pa',
        value: binScan.c2paDetails.join(' · '),
        facebookImpact: 'Direct MP4 C2PA manifest detected by Meta & TikTok AI labeling.',
      });
      rawTags['Container:C2PA_Box'] = binScan.c2paDetails.join(', ');
    }

    if (binScan.iptcDigitalSourceTypes.length > 0) {
      hasIPTCAI = true;
      detectedTools.add('IPTC AI Provenance');
      findings.push({
        category: 'IPTC_AI',
        severity: 'critical',
        label: 'Video IPTC DigitalSourceType Marker',
        key: 'video.xmp.DigitalSourceType',
        value: binScan.iptcDigitalSourceTypes.join(', '),
        facebookImpact: 'Declares algorithmic/AI-generated video origin.',
      });
    }

    if (binScan.xmpPackets.length > 0) {
      hasXMPAI = true;
      for (const p of binScan.xmpPackets) detectToolsInText(p, detectedTools);
      findings.push({
        category: 'XMP_AI',
        severity: 'high',
        label: 'Embedded Video XMP Metadata Box',
        key: 'mp4.uuid.xmp',
        value: `${binScan.xmpPackets[0].length} bytes XMP XML packet`,
        facebookImpact: 'Carries Adobe/Runway/AI creation history inside MP4 UUID box.',
      });
      rawTags['Container:XMP_Packet'] = `${binScan.xmpPackets[0].length} bytes`;
    }
  } catch {
    // Non-fatal
  }

  // Deduplicate findings
  const uniqueFindings: MetadataFinding[] = [];
  const seen = new Set<string>();
  for (const f of findings) {
    const sig = `${f.category}:${f.key}:${f.value}`;
    if (!seen.has(sig)) {
      seen.add(sig);
      uniqueFindings.push(f);
    }
  }

  let riskScore = 0;
  if (hasC2PA) riskScore += 45;
  if (hasIPTCAI) riskScore += 40;
  if (hasXMPAI) riskScore += 30;
  if (uniqueFindings.some((f) => f.category === 'VIDEO_ATOM' && f.severity === 'critical')) riskScore += 25;
  if (hasGPS) riskScore += 15;
  if (hasEXIF && riskScore === 0) riskScore += 10;
  riskScore = Math.min(100, riskScore);

  const mimeType =
    mimeHint && mimeHint.startsWith('video/')
      ? mimeHint
      : ext === '.mov'
      ? 'video/quicktime'
      : ext === '.webm'
      ? 'video/webm'
      : 'video/mp4';

  return {
    kind: 'video',
    mimeType,
    extension: ext,
    fileSize: stat.size,
    sha256,
    width,
    height,
    durationSec,
    videoCodec,
    audioCodec,
    hasC2PA,
    hasIPTCAI,
    hasXMPAI,
    hasEXIF,
    hasGPS,
    hasPNGChunks: false,
    detectedTools: Array.from(detectedTools),
    riskScore,
    riskLevel: computeRiskLevel(riskScore),
    totalTagsFound: Object.keys(rawTags).length,
    findings: uniqueFindings,
    rawTags,
  };
}

export async function inspectMedia(filePath: string, mimeHint?: string): Promise<InspectionReport> {
  const kind = detectMediaKind(filePath, mimeHint);
  if (kind === 'video') {
    return inspectVideo(filePath, mimeHint);
  }
  return inspectImage(filePath, mimeHint);
}
