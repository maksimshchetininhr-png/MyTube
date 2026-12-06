const googleTokenUrl = 'https://oauth2.googleapis.com/token';
const googleUserInfoUrl = 'https://openidconnect.googleapis.com/v1/userinfo';
const youtubeScope = 'https://www.googleapis.com/auth/youtube.readonly';
const flowDuration = 10 * 60_000;
const grantDuration = 10 * 60_000;
const sessionDuration = 90 * 24 * 60 * 60_000;
const keyPattern = /^[\w-]{43}$/;
const apiPaths = new Set(['/auth/complete', '/auth/token', '/auth/logout']);

function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function newKey() {
  return base64Url(crypto.getRandomValues(new Uint8Array(32)));
}

async function hashKey(key) {
  return base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))));
}

function appRedirect(app, route, value) {
  const target = new URL(app);
  target.hash = `${route}/${value}`;
  return new Response(null, {
    status: 303,
    headers: { Location: target.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

function apiHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    Vary: 'Origin',
  };
}

function apiResponse(origin, body, status = 200) {
  return Response.json(body, { status, headers: apiHeaders(origin) });
}

async function googleToken(env, grant) {
  const response = await fetch(googleTokenUrl, {
    method: 'POST',
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      ...grant,
    }),
  });
  const result = await response.json();
  if (!response.ok && result.error !== 'invalid_grant') throw new Error('Google token service failed.');
  if (!response.ok) return null;
  const seconds = Number(result.expires_in);
  if (!result.access_token || !Number.isFinite(seconds) || seconds <= 0) {
    throw new Error('Google returned an invalid token response.');
  }
  return {
    accessToken: result.access_token,
    refreshToken: result.refresh_token,
    accessExpiresAt: Date.now() + seconds * 1000,
    scopes: (result.scope ?? '').split(/\s+/),
  };
}

async function start(url, env, app) {
  const challenge = url.searchParams.get('challenge');
  if (!keyPattern.test(challenge ?? '')) return appRedirect(app, 'google-error', 'invalid');
  const state = newKey();
  const verifier = newKey();
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare('DELETE FROM oauth_flows WHERE expires_at <= ?').bind(now),
    env.DB.prepare('DELETE FROM login_grants WHERE expires_at <= ?').bind(now),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
    env.DB.prepare('INSERT INTO oauth_flows VALUES (?, ?, ?, ?)').bind(state, verifier, challenge, now + flowDuration),
  ]);
  const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  google.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: `${url.origin}/auth/callback`,
    response_type: 'code',
    scope: `openid email ${youtubeScope}`,
    state,
    code_challenge: await hashKey(verifier),
    code_challenge_method: 'S256',
    access_type: 'offline',
    prompt: 'consent',
  });
  return new Response(null, {
    status: 303,
    headers: { Location: google.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

async function callback(url, env, app) {
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (!code || !keyPattern.test(state ?? '')) return appRedirect(app, 'google-error', 'invalid');
  const flow = await env.DB.prepare(
    'DELETE FROM oauth_flows WHERE id = ? AND expires_at > ? RETURNING verifier, challenge',
  ).bind(state, Date.now()).first();
  if (!flow) return appRedirect(app, 'google-error', 'invalid');
  const token = await googleToken(env, {
    grant_type: 'authorization_code',
    code,
    code_verifier: flow.verifier,
    redirect_uri: `${url.origin}/auth/callback`,
  });
  if (!token?.refreshToken || !token.scopes.includes(youtubeScope)) {
    return appRedirect(app, 'google-error', 'access');
  }
  const userInfo = await fetch(googleUserInfoUrl, { headers: { Authorization: `Bearer ${token.accessToken}` } });
  if (!userInfo.ok) return appRedirect(app, 'google-error', 'access');
  const user = await userInfo.json();
  if (user.email_verified !== true || user.email?.toLowerCase() !== env.GOOGLE_ALLOWED_EMAIL.trim().toLowerCase()) {
    return appRedirect(app, 'google-error', 'account');
  }

  const grant = newKey();
  await env.DB.prepare('INSERT INTO login_grants VALUES (?, ?, ?, ?, ?, ?)').bind(
    await hashKey(grant), flow.challenge, token.accessToken, token.refreshToken, token.accessExpiresAt,
    Date.now() + grantDuration,
  ).run();
  return appRedirect(app, 'google-complete', grant);
}

async function complete(request, env, origin) {
  const data = await request.json().catch(() => null);
  const resume = data?.code === undefined;
  if (!keyPattern.test(data?.verifier ?? '') || (!resume && !keyPattern.test(data.code))) {
    return apiResponse(origin, { error: 'invalid_grant' }, 400);
  }
  const now = Date.now();
  const challenge = await hashKey(data.verifier);
  const session = await hashKey(`mytube-session:${data.verifier}`);
  const sessionHash = await hashKey(session);
  const codeHash = resume ? null : await hashKey(data.code);
  const grantMatch = 'challenge = ? AND expires_at > ? AND (? IS NULL OR code_hash = ?)';
  const grantArgs = [challenge, now, codeHash, codeHash];
  const [created, , existing] = await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO sessions
      SELECT ?, access_token, refresh_token, access_expires_at, ? FROM login_grants WHERE ${grantMatch}`)
      .bind(sessionHash, now + sessionDuration, ...grantArgs),
    env.DB.prepare(`DELETE FROM login_grants WHERE ${grantMatch}`).bind(...grantArgs),
    env.DB.prepare('SELECT token_hash FROM sessions WHERE token_hash = ? AND expires_at > ?').bind(sessionHash, now),
  ]);
  if (created.meta.changes || (resume && existing.results.length)) return apiResponse(origin, { session });
  return resume
    ? apiResponse(origin, { pending: true }, 202)
    : apiResponse(origin, { error: 'invalid_grant' }, 401);
}

function activeAccess(origin, session) {
  const expiresIn = session ? (session.access_expires_at - Date.now()) / 1000 : 0;
  if (expiresIn <= 0) {
    return apiResponse(origin, { error: 'session_expired' }, 401);
  }
  return apiResponse(origin, {
    accessToken: session.access_token,
    expiresIn,
  });
}

async function sessionAccess(request, env, origin, sessionHash) {
  const now = Date.now();
  const getSession = () => env.DB.prepare(
    'SELECT * FROM sessions WHERE token_hash = ? AND expires_at > ?',
  ).bind(sessionHash, Date.now()).first();
  const session = await getSession();
  if (!session) return apiResponse(origin, { error: 'session_expired' }, 401);
  const data = await request.json().catch(() => null);
  if (data?.force !== true && session.access_expires_at - now > 60_000) return activeAccess(origin, session);

  const updated = await googleToken(env, { grant_type: 'refresh_token', refresh_token: session.refresh_token });
  if (!updated) {
    const current = await getSession();
    if (current?.access_token !== session.access_token) return activeAccess(origin, current);
    return apiResponse(origin, { error: 'session_expired' }, 401);
  }
  const saved = await env.DB.prepare(
    'UPDATE sessions SET access_token = ?, refresh_token = ?, access_expires_at = ?, expires_at = ? WHERE token_hash = ? AND access_token = ? AND expires_at > ? RETURNING access_token, access_expires_at',
  ).bind(updated.accessToken, updated.refreshToken ?? session.refresh_token, updated.accessExpiresAt,
    Date.now() + sessionDuration, sessionHash, session.access_token, Date.now()).first();
  return activeAccess(origin, saved ?? await getSession());
}

async function logout(env, origin, sessionHash) {
  const session = await env.DB.prepare(
    'DELETE FROM sessions WHERE token_hash = ? RETURNING refresh_token',
  ).bind(sessionHash).first();
  if (session) {
    const response = await fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST', body: new URLSearchParams({ token: session.refresh_token }),
    });
    if (!response.ok && response.status !== 400) return apiResponse(origin, { error: 'revocation_failed' }, 502);
  }
  return apiResponse(origin, { disconnected: true });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/health' && request.method === 'GET') {
      try {
        if (!env.APP_URL || !env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_ALLOWED_EMAIL) {
          return new Response('MyTube backend needs configuration', { status: 503 });
        }
        await env.DB.prepare('SELECT token_hash FROM sessions LIMIT 0').first();
        return new Response('MyTube Google connection ready');
      } catch {
        return new Response('MyTube session database unavailable', { status: 503 });
      }
    }
    const app = new URL(env.APP_URL);
    if (request.method === 'GET') {
      try {
        if (url.pathname === '/auth/start') return await start(url, env, app);
        if (url.pathname === '/auth/callback') return await callback(url, env, app);
      } catch {
        return appRedirect(app, 'google-error', 'unavailable');
      }
    }
    if (!apiPaths.has(url.pathname)) return new Response('Not found', { status: 404 });
    if (request.headers.get('Origin') !== app.origin) return new Response('Forbidden', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: apiHeaders(app.origin) });
    if (request.method !== 'POST') return apiResponse(app.origin, { error: 'method_not_allowed' }, 405);
    try {
      if (url.pathname === '/auth/complete') return await complete(request, env, app.origin);
      const session = request.headers.get('Authorization')?.match(/^Bearer ([\w-]{43})$/)?.[1];
      if (!session) return apiResponse(app.origin, { error: 'session_expired' }, 401);
      const sessionHash = await hashKey(session);
      if (url.pathname === '/auth/logout') return await logout(env, app.origin, sessionHash);
      return await sessionAccess(request, env, app.origin, sessionHash);
    } catch {
      return apiResponse(app.origin, { error: 'connection_unavailable' }, 502);
    }
  },
};
