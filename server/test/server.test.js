import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { safePath } from '../auth.js';
import { deleteOldExports } from '../exportJobs.js';

/** The real server, with accounts, against a simulated leviatan-auth. */
const SECRET = 'test-secret';
const ANA = 'a'.repeat(43);
const LUIS = 'b'.repeat(43);
const users = {
  [ANA]: { id: '11111111-1111-4111-8111-111111111111', name: 'Ana', role: 'user' },
  [LUIS]: { id: '22222222-2222-4222-8222-222222222222', name: 'Luis', role: 'user' },
};
const PORT = 8911;
const SITE = `http://127.0.0.1:${PORT}`;
const exportsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'keeaksha-test-'));
const outside = []; // requests that ffmpeg must never make
let auth;
let trap;
let server;
let exchange;

const listen = (handler) =>
  new Promise((resolve) => {
    const s = http.createServer(handler).listen(0, '127.0.0.1', () => resolve(s));
  });
const url = (s) => `http://127.0.0.1:${s.address().port}`;

before(async () => {
  trap = await listen((req, res) => {
    outside.push(req.url);
    res.end();
  });
  auth = await listen(async (req, res) => {
    const send = (status, body) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    if (req.headers.authorization !== `Basic ${Buffer.from(`keeaksha:${SECRET}`).toString('base64')}`) {
      return send(401, { error: 'invalid_client' });
    }
    if (req.url === '/api/token') {
      let body = '';
      for await (const chunk of req) body += chunk;
      exchange = JSON.parse(body);
      const user = users[ANA];
      return send(200, { token: ANA, user, expires_at: new Date(Date.now() + 3600_000).toISOString() });
    }
    const user = users[req.headers['x-session-token']];
    return user ? send(200, { user }) : send(401, { error: 'invalid_session' });
  });
  server = spawn(process.execPath, [fileURLToPath(new URL('../index.js', import.meta.url))], {
    env: {
      ...process.env,
      PORT,
      HOST: '127.0.0.1',
      EXPORT_DIR: exportsDir,
      KEEAKSHA_AUTH_SECRET: SECRET,
      LEVIATAN_AUTH_URL: url(auth),
      KEEAKSHA_URL: SITE,
      MAX_EXPORT_BYTES: String(1024 * 1024),
      MAX_EXPORT_SECONDS: '60',
    },
    stdio: 'ignore',
  });
  for (let i = 0; i < 50; i += 1) {
    if (await fetch(`${SITE}/api/health`).then((r) => r.ok, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('the server did not start');
});

after(() => {
  server.kill();
  auth.close();
  trap.close();
  fs.rmSync(exportsDir, { recursive: true, force: true });
});

const as = (token, headers = {}) => ({ origin: SITE, cookie: `keeaksha=${token}`, ...headers });
const colorPage = { kind: 'color', color: '#ff0000', trimOut: 0.5 };

function form(project, files = {}) {
  const data = new FormData();
  data.append('project', JSON.stringify({ aspect: '16:9', quality: 'low', ...project }));
  for (const [field, [content, name]] of Object.entries(files)) data.append(field, new Blob([content]), name);
  return data;
}
const post = (body, headers = as(ANA)) => fetch(`${SITE}/api/video/export`, { method: 'POST', headers, body });

async function finish(res, token = ANA) {
  assert.equal(res.status, 202);
  let job = await res.json();
  while (!['done', 'error'].includes(job.state)) {
    await new Promise((r) => setTimeout(r, 100));
    job = await (await fetch(`${SITE}/api/video/export/${job.id}`, { headers: as(token) })).json();
  }
  return job;
}

test('everything needs an account', async () => {
  for (const headers of [{}, { cookie: 'keeaksha=nonsense' }, { cookie: `keeaksha=${'z'.repeat(43)}` }]) {
    assert.equal((await fetch(`${SITE}/api/me`, { headers })).status, 401);
    assert.equal((await fetch(`${SITE}/exports/keeaksha-video-12345678.mp4`, { headers })).status, 401);
    assert.equal((await post(form({ pages: [colorPage] }), { ...headers, origin: SITE })).status, 401);
  }
  assert.equal((await fetch(`${SITE}/api/clipdesk/status`, { headers: as(ANA) })).status, 404);
});

test('other websites cannot send requests', async () => {
  for (const origin of ['https://evil.example', 'null', '']) {
    const headers = { cookie: `keeaksha=${ANA}`, ...(origin && { origin }) };
    assert.equal((await post(form({ pages: [colorPage] }), headers)).status, 403);
    assert.equal((await fetch(`${SITE}/api/logout`, { method: 'POST', headers })).status, 403);
  }
  const res = await fetch(`${SITE}/api/me`, { headers: as(ANA, { origin: 'https://evil.example' }) });
  assert.equal(res.headers.get('access-control-allow-origin'), null);
});

test('signs in with a state and a verifier, and hides the token from scripts', async () => {
  const start = await fetch(`${SITE}/auth/login?next=/project/1`, { redirect: 'manual' });
  const query = new URL(start.headers.get('location')).searchParams;
  const cookie = start.headers.getSetCookie()[0];
  assert.match(cookie, /HttpOnly/);
  const jar = { cookie: cookie.split(';')[0] };

  const go = (state, headers = jar) =>
    fetch(`${SITE}/auth/callback?code=c&state=${state}`, { headers, redirect: 'manual' });
  assert.equal((await go('forged')).headers.get('location'), '/?signin=failed');
  assert.equal((await go(query.get('state'), {})).headers.get('location'), '/?signin=failed');

  const end = await go(query.get('state'));
  assert.equal(end.headers.get('location'), '/project/1');
  const session = end.headers.getSetCookie().find((c) => c.startsWith('keeaksha='));
  assert.match(session, /HttpOnly/);
  assert.match(session, /SameSite=Lax/);
  assert.equal(createHash('sha256').update(exchange.code_verifier).digest('base64url'), query.get('code_challenge'));
});

test('the page to open after signing in is always on this site', () => {
  assert.equal(safePath('/project/1?a=b'), '/project/1?a=b');
  for (const bad of ['//evil.example', '/\\evil.example', 'https://evil.example', '/\t/evil.example', undefined, ['/x']]) {
    assert.ok(['/', '/evil.example'].includes(safePath(bad)), String(bad));
    assert.ok(!safePath(bad).startsWith('//'), String(bad));
  }
});

test('exports a video that only its owner can see', async () => {
  const res = await post(form({ pages: [colorPage] }));
  const job = await finish(res);
  assert.equal(job.state, 'done');
  assert.equal(job.width, 854);
  assert.equal((await fetch(SITE + job.url, { headers: as(ANA) })).headers.get('content-type'), 'video/mp4');
  assert.equal((await fetch(SITE + job.url, { headers: as(LUIS) })).status, 404);
  assert.equal((await fetch(`${SITE}/api/video/export/${job.id}`, { headers: as(LUIS) })).status, 404);
  const other = `${SITE}/exports/..%2F${users[ANA].id}%2F${job.name}`;
  assert.equal((await fetch(other, { headers: as(LUIS) })).status, 404);
});

test('files that point to other addresses are not followed', async () => {
  const list = `#EXTM3U\n#EXT-X-TARGETDURATION:3\n#EXTINF:3,\n${url(trap)}/secret.ts\n#EXT-X-ENDLIST\n`;
  const page = { kind: 'video', field: 'page_0', trimIn: 0, trimOut: 1 };
  for (const name of ['a.m3u8', 'a.mp4', '../../a.m3u8']) {
    const job = await finish(await post(form({ pages: [page] }, { page_0: [list, name] })));
    assert.equal(job.state, 'error');
    assert.equal(job.error, 'Could not read the video on page 1'); // no paths from the server
  }
  const music = { field: 'music', volume: 1, trimOut: 1 };
  assert.equal((await finish(await post(form({ pages: [colorPage], music }, { music: [list, 'm.m3u8'] })))).state, 'error');
  assert.deepEqual(outside, []);
});

test('limits size, length and simultaneous exports', async () => {
  const page = { kind: 'image', field: 'page_0', trimOut: 1 };
  const big = await post(form({ pages: [page] }, { page_0: [new Uint8Array(2 * 1024 * 1024), 'a.png'] }));
  assert.equal(big.status, 413);
  assert.match((await big.json()).error, /too large/);
  const endless = new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(10)) });
  const chunked = await fetch(`${SITE}/api/video/export`, {
    method: 'POST',
    headers: as(ANA, { 'content-type': 'multipart/form-data; boundary=x' }),
    body: endless,
    duplex: 'half',
  });
  assert.equal(chunked.status, 413);
  const long = await post(form({ pages: [{ ...colorPage, trimOut: 61 }] }));
  assert.match((await long.json()).error, /up to 1 minutes/);
  for (const project of [{ pages: [] }, { pages: 'x' }, { pages: [null] }, { pages: [page] }]) {
    assert.equal((await post(form(project))).status, 400);
  }

  const first = await post(form({ pages: [{ ...colorPage, trimOut: 20 }] }));
  assert.equal((await post(form({ pages: [colorPage] }))).status, 429);
  const luis = await post(form({ pages: [colorPage] }), as(LUIS));
  assert.equal((await finish(first)).state, 'done');
  assert.equal((await finish(luis, LUIS)).state, 'done');
  const left = fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith('keeaksha-video-'));
  assert.deepEqual(left, []);
});

test('deletes old exports', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'keeaksha-test-'));
  for (const [owner, name] of [['ana', 'old.mp4'], ['luis', 'old.mp4'], ['luis', 'new.mp4']]) {
    fs.mkdirSync(path.join(root, owner), { recursive: true });
    fs.writeFileSync(path.join(root, owner, name), '');
    if (name === 'old.mp4') fs.utimesSync(path.join(root, owner, name), 0, 0);
  }
  deleteOldExports(root, 1000);
  assert.deepEqual(fs.readdirSync(root), ['luis']);
  assert.deepEqual(fs.readdirSync(path.join(root, 'luis')), ['new.mp4']);
  fs.rmSync(root, { recursive: true });
});
