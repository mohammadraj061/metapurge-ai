---
title: MetaPurge AI - Facebook AI Label & Metadata Sanitizer
emoji: 🛡️
colorFrom: indigo
colorTo: emerald
sdk: docker
app_port: 7860
pinned: false
license: mit
---

# MetaPurge AI — Facebook AI Label & Metadata Sanitizer SaaS

MetaPurge AI is a systematic AI metadata cleaner & Facebook label remover web app for images and videos.

## Features
- **C2PA / JUMBF Content Credentials Stripper**: Removes signed provenance manifests from OpenAI, DALL-E 3, Adobe Firefly, Meta AI, and Google Imagen.
- **IPTC & XMP AI Tag Purger**: Cleans `trainedAlgorithmicMedia`, `compositeSynthetic`, `CreatorTool`, and Photoshop Generative Fill edit history.
- **MP4 / MOV / WebM Video Atom Sanitizer**: Cleans video container tags, auxiliary data tracks, chapters, and Sora/Runway/Kling encoder strings.
- **PNG Prompt & Workflow Chunk Removal**: Deletes embedded `tEXt`, `iTXt`, `zTXt`, and `eXIf` chunks containing Stable Diffusion prompts & ComfyUI workflows.
- **EXIF, GPS & Camera Injection**: Wipes GPS coordinates and offers realistic synthetic camera EXIF profiles (iPhone 16 Pro, Sony A7 IV, Canon EOS R5, Samsung S24 Ultra).
- **SHA-256 & Micro-Fingerprint Reset**: Fresh re-encode with imperceptible sub-pixel naturalization resets perceptual file hashes.
- **SerpPal SEO Writing Studio**: Connected via SerpPal MCP (`https://serppal.com/mcp`) for SEO keyword analysis, competitor content guides, and publishing.
- **Single Super Admin Console**: Owner dashboard for user management, recurring revenue metrics, and SaaS config.

## Running Locally

```bash
# 1. Install dependencies
npm install

# 2. Build frontend
npm run build

# 3. Start server
npm start
```

## Environment Variables

Configure in your Hugging Face Space **Settings → Variables and Secrets**:
- `SERPPAL_MCP_URL`: `https://serppal.com/mcp`
- `SERPPAL_API_KEY`: `sp_live_MvX2v7DUpk1ijofHAFZuyyeKzkp-iy_S`
