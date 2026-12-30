import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Accounts, through leviatan-auth. The browser never sees a token: it gets an
 * HttpOnly cookie, and this server asks leviatan-auth who it belongs to.
 *
 * Without KEEAKSHA_AUTH_SECRET KeeFrame runs in local mode: one person, no accounts.
 */
const LOGIN_SECONDS = 10 * 60;
const CACHE_MS = 30_000; // how long a blocked account may keep working
const TOKEN = /^[\w-]{43}$/;

const random = () => randomBytes(32).toString('base64url');

function sameText(a, b) {
  const [x, y] = [a, b].map((text) => createHash('sha256').update(String(text)).digest());
  return timingSafeEqual(x, y);
}

/** Only paths of this site, so that a sign-in link cannot send people elsewhere. */
export function safePath(value) {
  if (typeof value !== 'string' || !/^\/(?![/\\])/.test(value) || value.length > 500) return '/';
  const url = new URL(value, 'http://keeaksha.invalid');
  return url.host === 'keeaksha.invalid' ? url.pathname + url.search : '/';
}

export function readAuthConfig(env) {
  const secret = env.KEEAKSHA_AUTH_SECRET;
  if (!secret) return null;
  const authUrl = (env.LEVIATAN_AUTH_URL || 'http://127.0.0.1:8790').replace(/\/+$/, '');
  const publicUrl = (env.KEEAKSHA_URL || 'http://127.0.0.1:5173').replace(/\/+$/, '');
  if (env.NODE_ENV === 'production' && ![authUrl, publicUrl].every((url) => url.startsWith('https://'))) {
    throw new Error('LEVIATAN_AUTH_URL and KEEAKSHA_URL must start with https:// in production');
  }
  return { secret, authUrl, publicUrl };
}

export function registerAuth(app, { secret, authUrl, publicUrl }) {
  const secure = publicUrl.startsWith('https://');
  const redirectUri = `${publicUrl}/auth/callback`;
  // Browsers refuse __Host- cookies set by other subdomains or without HTTPS.
  const prefix = secure ? '__Host-' : '';
  const sessionCookie = `${prefix}keeaksha`;
  const loginCookie = `${prefix}keeaksha_login`;
  const cookieOptions = { path: '/', httpOnly: true, sameSite: 'lax', secure };
  const cache = new Map();

  const callAuth = (method, path, { token, body } = {}) =>
    fetch(`${authUrl}${path}`, {
      method,
      headers: {
        accept: 'application/json',
        authorization: `Basic ${Buffer.from(`keeaksha:${secret}`).toString('base64')}`,
        ...(token && { 'x-session-token': token }),
        ...(body && { 'content-type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    });

  /** The person behind a request, or null. Throws if leviatan-auth is down. */
  async function findUser(request) {
    const token = request.cookies[sessionCookie];
    if (!token || !TOKEN.test(token)) return null;
    const known = cache.get(token);
    if (known && known.until > Date.now()) return known.user;
    cache.delete(token);

    const response = await callAuth('GET', '/api/session', { token });
    if (response.status === 401) {
      // Our own secret being wrong is a setup error, not a signed-out person.
      const { error } = await response.json();
      if (error === 'invalid_session') return null;
      throw new Error('leviatan-auth rejected KEEAKSHA_AUTH_SECRET');
    }
    if (!response.ok) throw new Error(`leviatan-auth responded ${response.status}`);
    const { user } = await response.json();
    if (cache.size > 10_000) cache.clear();
    cache.set(token, { user, until: Date.now() + CACHE_MS });
    return user;
  }

  app.decorateRequest('user', null);

  async function requireUser(request, reply) {
    try {
      request.user = await findUser(request);
    } catch (err) {
      request.log.error(err);
      return reply.code(503).send({ error: 'Accounts are not available right now. Try again in a minute.' });
    }
    if (!request.user) return reply.code(401).send({ error: 'Sign in to continue.' });
  }

  app.get('/auth/login', async (request, reply) => {
    const login = { state: random(), verifier: random(), next: safePath(request.query.next) };
    reply.setCookie(loginCookie, Buffer.from(JSON.stringify(login)).toString('base64url'), {
      ...cookieOptions,
      maxAge: LOGIN_SECONDS,
    });
    const query = new URLSearchParams({
      app: 'keeaksha',
      redirect_uri: redirectUri,
      state: login.state,
      code_challenge: createHash('sha256').update(login.verifier).digest('base64url'),
      code_challenge_method: 'S256',
    });
    return reply.redirect(`${authUrl}/authorize?${query}`);
  });

  app.get('/auth/callback', async (request, reply) => {
    reply.header('referrer-policy', 'no-referrer');
    const fail = () => reply.redirect('/?signin=failed');
    let login;
    try {
      login = JSON.parse(Buffer.from(request.cookies[loginCookie] || '', 'base64url').toString());
    } catch {
      return fail(); // opened without starting here, or after too long
    }
    reply.clearCookie(loginCookie, cookieOptions);
    const { code, state } = request.query;
    if (typeof code !== 'string' || typeof state !== 'string' || !sameText(state, login.state)) return fail();

    try {
      const response = await callAuth('POST', '/api/token', {
        body: { code, code_verifier: login.verifier, redirect_uri: redirectUri },
      });
      if (!response.ok) {
        request.log.warn(`Sign-in rejected by leviatan-auth: ${response.status}`);
        return fail();
      }
      const { token, expires_at: expires } = await response.json();
      reply.setCookie(sessionCookie, token, { ...cookieOptions, expires: new Date(expires) });
      return reply.redirect(safePath(login.next));
    } catch (err) {
      request.log.error(err);
      return fail();
    }
  });

  app.get('/api/me', { preHandler: requireUser }, async (request) => {
    const { id, name, email, picture } = request.user;
    return { user: { id, name, email, picture }, accountUrl: `${authUrl}/account` };
  });

  app.post('/api/logout', async (request, reply) => {
    const token = request.cookies[sessionCookie];
    if (token && TOKEN.test(token)) {
      const response = await callAuth('DELETE', '/api/session', { token }).catch((err) => {
        request.log.error(err);
      });
      if (!response?.ok) return reply.code(503).send({ error: 'Could not sign out. Try again.' });
      cache.delete(token);
    }
    reply.clearCookie(sessionCookie, cookieOptions);
    return reply.code(204).send();
  });

  return { requireUser };
}
