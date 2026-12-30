import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { readAuthConfig, registerAuth } from './auth.js';
import { ExportJobs, deleteOldExports } from './exportJobs.js';
import { exportVideoProject, ensureAspect, projectSeconds, resolveQuality } from './videoExport.js';
import { clipdeskStatus, listClipdeskVideos, streamClipdeskFile } from './clipdeskBridge.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EXPORT_DIR = process.env.EXPORT_DIR || path.join(ROOT, 'exports');
const WEB_DIST = path.join(ROOT, 'web', 'dist');
const PORT = Number(process.env.PORT || 8787);

/** With accounts KeeFrame is a public service; without them, a program on your computer. */
const accounts = readAuthConfig(process.env);
const HOST = process.env.HOST || '127.0.0.1';
const MB = 1024 * 1024;
const LIMITS = {
  fileBytes: Number(process.env.MAX_VIDEO_BYTES || 800 * MB),
  exportBytes: accounts ? Number(process.env.MAX_EXPORT_BYTES || 1024 * MB) : Infinity,
  exportSeconds: accounts ? Number(process.env.MAX_EXPORT_SECONDS || 30 * 60) : Infinity,
  keepMs: 24 * 60 * 60 * 1000,
};
const TEMP_PREFIX = path.join(os.tmpdir(), 'keeaksha-video-');

fs.mkdirSync(EXPORT_DIR, { recursive: true });

const app = Fastify({
  logger: {
    // Without the query: it may carry sign-in codes.
    serializers: { req: ({ method, url, ip }) => ({ method, url: url.split('?')[0], ip }) },
  },
  // Only behind your own reverse proxy: otherwise visitors could fake their address.
  trustProxy: process.env.TRUST_PROXY === 'true' ? 1 : false,
});

await app.register(cookie);
await app.register(multipart, { limits: { fileSize: LIMITS.fileBytes, files: 500, fields: 1, fieldSize: 2 * MB } });

// Other websites must not be able to send requests in the name of the person.
app.addHook('onRequest', async (request, reply) => {
  if (request.method === 'GET' || request.method === 'HEAD') return;
  const { origin } = request.headers;
  const expected = accounts ? new URL(accounts.publicUrl).host : request.headers.host;
  const allowed = origin ? URL.canParse(origin) && new URL(origin).host === expected : !accounts;
  if (!allowed) return reply.code(403).send({ error: 'Request from another site' });
});

app.addHook('onRequest', async (request, reply) => {
  reply.headers({
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    'content-security-policy': [
      "default-src 'self'",
      // The background removal runs WebAssembly and loads its parts as blobs.
      "script-src 'self' 'wasm-unsafe-eval' blob:",
      "worker-src 'self' blob:",
      "connect-src 'self' blob: data: https://staticimgly.com https://fonts.googleapis.com https://fonts.gstatic.com",
      "img-src 'self' blob: data: https:",
      "media-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      "object-src 'none'",
      "base-uri 'none'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; '),
    ...(accounts?.publicUrl.startsWith('https://') && {
      'strict-transport-security': 'max-age=63072000; includeSubDomains',
    }),
  });
  if (/^\/(api|auth|exports)\//.test(request.url)) reply.header('cache-control', 'no-store');
});

app.get('/api/health', async () => ({ ok: true, name: 'keeaksha' }));

let requireUser = async () => {};
if (accounts) {
  await app.register(rateLimit, { max: 600, timeWindow: '1 minute' });
  ({ requireUser } = registerAuth(app, accounts));
} else {
  app.get('/api/me', async () => ({ local: true }));
  registerClipdesk();
}

/** Clipdesk runs on the person's computer, so it only makes sense in local mode. */
function registerClipdesk() {
  app.get('/api/clipdesk/status', async () => clipdeskStatus());

  app.get('/api/clipdesk/files', async (request, reply) => {
    try {
      return await listClipdeskVideos(request.query.output || '');
    } catch (err) {
      return reply.code(err.status || 502).send({ error: err.message || 'Clipdesk unreachable' });
    }
  });

  app.get('/api/clipdesk/file', async (request, reply) => {
    try {
      const name = String(request.query.name || '');
      const { contentType, body, filename } = await streamClipdeskFile(name, request.query.output || '');
      reply.header('content-type', contentType);
      reply.header('content-disposition', `inline; filename*=UTF-8''${encodeURIComponent(filename)}`);
      return reply.send(body);
    } catch (err) {
      return reply.code(err.status || 502).send({ error: err.message || 'Clipdesk file failed' });
    }
  });
}

/** Each account has its own folder; local mode uses exports/ directly. */
const ownerOf = (request) => request.user?.id || 'local';
const exportDirOf = (request) => (accounts ? path.join(EXPORT_DIR, request.user.id) : EXPORT_DIR);

app.get('/exports/:name', { preHandler: requireUser }, async (request, reply) => {
  const { name } = request.params;
  const file = path.join(exportDirOf(request), name);
  if (!/^(?:keeframe|keeaksha|pixdesk)-video-[\w-]+\.mp4$/.test(name) || !fs.existsSync(file)) {
    return reply.code(404).send({ error: 'This video no longer exists. Export it again.' });
  }
  reply.type('video/mp4').header('content-length', fs.statSync(file).size);
  return reply.send(fs.createReadStream(file));
});

const jobs = new ExportJobs({
  concurrency: Number(process.env.EXPORT_CONCURRENCY || 1),
  maxWaiting: 20,
});

class UserError extends Error {}

/**
 * Write the uploaded files to `workDir` as they arrive, without keeping them in
 * memory. Problems are reported once everything was read: answering in the
 * middle of an upload leaves the connection hanging.
 */
async function receiveProject(request, workDir) {
  const files = new Map();
  let project = null;
  let problem = null;
  for await (const part of request.parts()) {
    if (part.type === 'file') {
      // Our own names: the ones people send could mislead ffmpeg or the disk.
      const file = path.join(workDir, `upload-${randomUUID()}`);
      await pipeline(part.file, fs.createWriteStream(file));
      if (part.file.truncated) problem = 'One of the files is too large';
      files.set(part.fieldname, file);
    } else if (part.fieldname === 'project') {
      try {
        project = JSON.parse(String(part.value));
      } catch {
        problem = 'Invalid project';
      }
    }
  }
  if (problem) throw new UserError(problem);
  return { project, files };
}

/** Check the project and point it to the files received. */
function readProject({ project, files }) {
  const list = (value) => (Array.isArray(value) ? value : []);
  if (!list(project?.pages).length) throw new UserError('Project needs at least one page');
  if (project.pages.length > 200) throw new UserError('This video has too many pages');

  const pages = project.pages.map((page, index) => {
    const kind = ['image', 'color'].includes(page?.kind) ? page.kind : 'video';
    const file = files.get(page?.field);
    if (!file && kind !== 'color') throw new UserError(`Missing media for page ${index + 1}`);
    return {
      path: file,
      kind,
      color: page.color,
      fit: page.fit,
      trimIn: page.trimIn,
      trimOut: page.trimOut,
      volume: page.volume,
      overlays: list(page.overlays).map((overlay) => {
        const overlayPath = files.get(overlay?.field);
        if (!overlayPath) throw new UserError(`Missing image on top of page ${index + 1}`);
        const { x, y, w, rotation, start, end } = overlay;
        return { path: overlayPath, x, y, w, rotation, start, end };
      }),
    };
  });
  if (projectSeconds(pages) > LIMITS.exportSeconds) {
    throw new UserError(`Videos can last up to ${Math.floor(LIMITS.exportSeconds / 60)} minutes`);
  }

  let music = null;
  if (project.music?.field) {
    const file = files.get(project.music.field);
    if (!file) throw new UserError('Missing music file');
    const { volume, trimIn, trimOut, offset, volumeKeyframes } = project.music;
    if (list(volumeKeyframes).length > 100) throw new UserError('The music has too many volume points');
    music = { path: file, volume, trimIn, trimOut, offset, volumeKeyframes };
  }
  return { aspect: ensureAspect(project.aspect), quality: String(project.quality || 'high'), pages, music };
}

/** Upload a project. It is exported in the background: ask for its state with the id. */
app.post('/api/video/export', { preHandler: requireUser }, async (request, reply) => {
  // Browsers always declare the size. Without it there would be no limit.
  const size = Number(request.headers['content-length']);
  if (LIMITS.exportBytes !== Infinity && !(size <= LIMITS.exportBytes)) {
    return reply.code(413).send({ error: 'The files of this video are too large' });
  }
  const { job, error } = jobs.reserve(ownerOf(request));
  if (error === 'busy') return reply.code(429).send({ error: 'You already have an export in progress.' });
  if (error) return reply.code(503).send({ error: 'Many people are exporting. Try again in a few minutes.' });

  const workDir = fs.mkdtempSync(TEMP_PREFIX);
  const cleanUp = () => fs.rmSync(workDir, { recursive: true, force: true });
  const dir = exportDirOf(request);
  let project;
  try {
    project = readProject(await receiveProject(request, workDir));
  } catch (err) {
    jobs.cancel(job);
    cleanUp();
    if (err instanceof UserError) return reply.code(400).send({ error: err.message });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
    request.log.error(err);
    return reply.code(500).send({ error: 'Could not receive the project' });
  }

  jobs.start(job, async () => {
    try {
      const result = await exportVideoProject({ workDir, ...project });
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, result.name);
      await fs.promises.copyFile(result.path, file);
      const { width, height } = resolveQuality(project.quality, project.aspect);
      return { name: result.name, size: fs.statSync(file).size, url: `/exports/${result.name}`, width, height };
    } catch (err) {
      app.log.error({ err, cause: err.cause?.message }, 'Export failed');
      throw err;
    } finally {
      cleanUp();
    }
  });
  return reply.code(202).send(jobs.view(job.id, job.owner));
});

app.get('/api/video/export/:id', { preHandler: requireUser }, async (request, reply) => {
  const job = jobs.view(request.params.id, ownerOf(request));
  return job || reply.code(404).send({ error: 'The export was interrupted. Try again.' });
});

if (accounts) {
  const clean = () => {
    try {
      deleteOldExports(EXPORT_DIR, LIMITS.keepMs);
    } catch (err) {
      app.log.error(err);
    }
  };
  clean();
  setInterval(clean, 15 * 60 * 1000).unref();
}

if (fs.existsSync(WEB_DIST)) {
  await app.register(fastifyStatic, {
    root: WEB_DIST,
    wildcard: false,
  });
  app.setNotFoundHandler((request, reply) => {
    if (/^\/(api|auth|exports)\//.test(request.url)) {
      return reply.code(404).send({ error: 'Not found' });
    }
    return reply.sendFile('index.html');
  });
} else {
  app.get('/', async () => ({
    message: 'KeeFrame API is running. Start the Vite app in development, or build web/ for production.',
    health: '/api/health',
  }));
}

try {
  await app.listen({ port: PORT, host: HOST });
  console.log(`KeeFrame server on http://${HOST}:${PORT} (${accounts ? 'with accounts' : 'local mode'})`);
  console.log('UI based on Mosaic Lite — https://github.com/cruip/tailwind-dashboard-template');
} catch (err) {
  app.log.error(err);
  process.exit(1);
}
