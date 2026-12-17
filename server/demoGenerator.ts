import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import sharp from 'sharp';
import { UPLOAD_DIR } from './db.ts';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const piexif = require('piexifjs') as {
  ImageIFD: Record<string, number>;
  ExifIFD: Record<string, number>;
  GPSIFD: Record<string, number>;
  dump: (exifObj: Record<string, unknown>) => string;
  insert: (exifBytes: string, jpegBinary: string) => string;
};

function buildJpegAppSegment(markerByte: number, payload: Buffer): Buffer {
  const len = payload.length + 2;
  const header = Buffer.alloc(4);
  header[0] = 0xff;
  header[1] = markerByte;
  header.writeUInt16BE(len, 2);
  return Buffer.concat([header, payload]);
}

export async function generateDemoAiImage(): Promise<{ filePath: string; originalName: string; mimeType: string }> {
  const svg = `
    <svg width="1080" height="720" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="#0f172a"/>
          <stop offset="50%" stop-color="#312e81"/>
          <stop offset="100%" stop-color="#0f766e"/>
        </linearGradient>
        <radialGradient id="glow" cx="65%" cy="35%" r="55%">
          <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.45"/>
          <stop offset="100%" stop-color="#0f172a" stop-opacity="0"/>
        </radialGradient>
      </defs>
      <rect width="1080" height="720" fill="url(#bg)"/>
      <rect width="1080" height="720" fill="url(#glow)"/>
      <circle cx="760" cy="240" r="140" fill="#818cf8" opacity="0.22"/>
      <circle cx="820" cy="310" r="95" fill="#2dd4bf" opacity="0.25"/>
      <rect x="72" y="84" width="310" height="44" rx="22" fill="#ef4444" opacity="0.92"/>
      <text x="227" y="112" font-family="Arial, sans-serif" font-size="18" font-weight="bold" fill="#ffffff" text-anchor="middle">EMBEDDED AI METADATA SAMPLE</text>
      <text x="72" y="230" font-family="Arial, sans-serif" font-size="56" font-weight="bold" fill="#ffffff">MetaPurge AI</text>
      <text x="72" y="294" font-family="Arial, sans-serif" font-size="30" fill="#cbd5e1">Facebook AI Label Forensic Test Photo</text>
      <rect x="72" y="352" width="560" height="236" rx="18" fill="#0f172a" fill-opacity="0.65" stroke="#475569" stroke-width="1.5"/>
      <text x="102" y="400" font-family="monospace" font-size="19" fill="#f87171">• C2PA / JUMBF Content Credentials Manifest</text>
      <text x="102" y="442" font-family="monospace" font-size="19" fill="#fbbf24">• IPTC DigitalSourceType: trainedAlgorithmicMedia</text>
      <text x="102" y="484" font-family="monospace" font-size="19" fill="#38bdf8">• XMP CreatorTool: Adobe Firefly / DALL-E 3</text>
      <text x="102" y="526" font-family="monospace" font-size="19" fill="#a78bfa">• EXIF Software: Midjourney v6.1 + GPS Location</text>
      <text x="102" y="564" font-family="Arial, sans-serif" font-size="16" fill="#94a3b8">Clean this sample to verify 100% metadata removal &amp; hash reset</text>
    </svg>
  `;

  let jpegBuf = await sharp(Buffer.from(svg)).jpeg({ quality: 92 }).toBuffer();

  // 1. Inject real EXIF + GPS + AI Software tags via piexifjs
  const zeroth: Record<number, unknown> = {};
  const exif: Record<number, unknown> = {};
  const gps: Record<number, unknown> = {};

  zeroth[piexif.ImageIFD.Software] = 'Midjourney v6.1 / Adobe Firefly';
  zeroth[piexif.ImageIFD.Artist] = 'AI Generator Studio';
  zeroth[piexif.ImageIFD.ImageDescription] = 'AI generated digital art created with DALL-E 3 prompt';
  zeroth[piexif.ImageIFD.DateTime] = '2026:12:15 10:15:00';
  exif[piexif.ExifIFD.UserComment] = 'Prompt: futuristic neon studio portrait, seed: 8492019, cfg: 7.5';
  gps[piexif.GPSIFD.GPSLatitudeRef] = 'N';
  gps[piexif.GPSIFD.GPSLatitude] = [
    [23, 1],
    [48, 1],
    [37, 1],
  ];
  gps[piexif.GPSIFD.GPSLongitudeRef] = 'E';
  gps[piexif.GPSIFD.GPSLongitude] = [
    [90, 1],
    [24, 1],
    [45, 1],
  ];

  const exifBytes = piexif.dump({ '0th': zeroth, Exif: exif, GPS: gps, '1st': {} });
  jpegBuf = Buffer.from(piexif.insert(exifBytes, jpegBuf.toString('binary')), 'binary');

  // 2. Inject real XMP APP1 packet with IPTC DigitalSourceType = trainedAlgorithmicMedia
  const xmpXml = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about=""
      xmlns:xmp="http://ns.adobe.com/xap/1.0/"
      xmlns:iptcExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/"
      xmlns:photoshop="http://ns.adobe.com/photoshop/1.0/"
      xmp:CreatorTool="Adobe Firefly / DALL-E 3"
      photoshop:Credit="Made with Google AI / OpenAI"
      iptcExt:DigitalSourceType="http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia"/>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

  const xmpPayload = Buffer.concat([
    Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'ascii'),
    Buffer.from(xmpXml, 'utf8'),
  ]);
  const xmpSegment = buildJpegAppSegment(0xe1, xmpPayload);

  // 3. Inject real APP11 JUMBF / C2PA marker segment
  const c2paPayload = Buffer.from(
    'JP\x00\x01\x00\x00\x00\x01jumbc2pa\x00urn:c2pa:contentauthenticity:c2pa.actions:c2pa.trainedAlgorithmicMedia:OpenAI-DALL-E-3',
    'latin1'
  );
  const c2paSegment = buildJpegAppSegment(0xeb, c2paPayload);

  // Splice APP1 XMP + APP11 C2PA right after JPEG SOI (0xFF 0xD8)
  const finalJpeg = Buffer.concat([jpegBuf.subarray(0, 2), xmpSegment, c2paSegment, jpegBuf.subarray(2)]);

  const filePath = path.join(UPLOAD_DIR, `demo_ai_${crypto.randomBytes(6).toString('hex')}.jpg`);
  fs.writeFileSync(filePath, finalJpeg);

  return {
    filePath,
    originalName: 'demo_midjourney_firefly_c2pa.jpg',
    mimeType: 'image/jpeg',
  };
}

export async function generateDemoAiVideo(): Promise<{ filePath: string; originalName: string; mimeType: string }> {
  const filePath = path.join(UPLOAD_DIR, `demo_ai_vid_${crypto.randomBytes(6).toString('hex')}.mp4`);

  await execFileAsync(
    'ffmpeg',
    [
      '-y',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=1280x720:rate=30:duration=2.5',
      '-f',
      'lavfi',
      '-i',
      'sine=frequency=440:duration=2.5',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-pix_fmt',
      'yuv420p',
      '-c:a',
      'aac',
      '-b:a',
      '128k',
      '-metadata',
      'title=AI Generated Reel Sample',
      '-metadata',
      'artist=OpenAI Sora / Runway Gen-3 Alpha',
      '-metadata',
      'comment=c2pa.trainedAlgorithmicMedia contentauthenticity manifest embedded',
      '-metadata',
      'encoder=Runway ML Studio AI Video Generator',
      '-metadata',
      'location=+23.8103+090.4125/',
      '-movflags',
      '+faststart',
      filePath,
    ],
    { timeout: 60_000 }
  );

  return {
    filePath,
    originalName: 'demo_sora_runway_reel.mp4',
    mimeType: 'video/mp4',
  };
}
