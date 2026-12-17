import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import cors from 'cors';
import { apiRouter, startPrivacyCleanupCron } from './routes.ts';

const app = express();
const PORT = Number(process.env.PORT || 10000);
const DIST_DIR = path.join(process.cwd(), 'dist');

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));

const sendSourceZip = (_req: express.Request, res: express.Response) => {
  console.log('SENDING SOURCE ZIP CALLED!');
  const zipPath = path.resolve(process.cwd(), 'metapurge-ai-source.zip');
  if (!fs.existsSync(zipPath)) {
    res.status(404).json({ error: 'Source ZIP not found.' });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="metapurge-ai-source.zip"');
  fs.createReadStream(zipPath).pipe(res);
};

app.get('/metapurge-ai-source.zip', sendSourceZip);
app.get('/api/source-zip', sendSourceZip);

app.use('/api', apiRouter);

if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) {
      next();
      return;
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

startPrivacyCleanupCron();

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`MetaPurge AI server listening on http://0.0.0.0:${PORT} (ENV PORT = ${process.env.PORT})`);
});

server.on('error', (err) => {
  console.error('SERVER LISTEN ERROR:', err);
});
