import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import worker from './index.js';

const workerOrigin = 'https://mytube-auth.example.test';
const appOrigin = 'https://mytube.example.test';
const allowed = 'owner@example.test';
const verifier = Buffer.alloc(32, 7).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const scope = 'https://www.googleapis.com/auth/youtube.readonly';

function fixture(t, email = allowed) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
  t.after(() => sqlite.close());
  const env = {
    APP_URL: `${appOrigin}/MyTube/`,
    GOOGLE_CLIENT_ID: 'test-client-id',
    GOOGLE_CLIENT_SECRET: 'test-secret',
    GOOGLE_ALLOWED_EMAIL: allowed,
    DB: {
      prepare(sql) {
        const statement = sqlite.prepare(sql);
        const bind = (...args) => ({
          first: async () => statement.get(...args) ?? null,
          run: async () => statement.columns().length
            ? { results: statement.all(...args), meta: { changes: 0 } }
            : { results: [], meta: { changes: Number(statement.run(...args).changes) } },
        });
        return { ...bind(), bind };
      },
      batch: (statements) => Promise.all(statements.map((statement) => statement.run())),
    },
  };
  const requests = [];
  t.mock.method(globalThis, 'fetch', async (input, options) => {
    const path = new URL(input).pathname;
    const grant = options.body?.get('grant_type');
    requests.push(grant ?? path);
    if (path === '/v1/userinfo') {
      assert.equal(options.headers.Authorization, 'Bearer first-access');
      return Response.json({ email, email_verified: true });
    }
    if (path === '/revoke') {
      assert.equal(options.body.get('token'), 'server-only-refresh');
      return new Response(null);
    }
    assert.equal(path, '/token');
    assert.equal(options.body.get('client_secret'), env.GOOGLE_CLIENT_SECRET);
    if (grant === 'refresh_token') {
      assert.equal(options.body.get('refresh_token'), 'server-only-refresh');
      return Response.json({ access_token: 'renewed-access', expires_in: 3600 });
    }
    assert.equal(grant, 'authorization_code');
    assert.equal(options.body.get('redirect_uri'), `${workerOrigin}/auth/callback`);
    return Response.json({
      access_token: 'first-access', refresh_token: 'server-only-refresh', expires_in: 3600, scope,
    });
  });
  const call = (path, options) => worker.fetch(new Request(workerOrigin + path, options), env);
  const post = (path, data, session, origin = appOrigin) => call(path, {
    method: 'POST',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      ...(session && { Authorization: `Bearer ${session}` }),
    },
    body: JSON.stringify(data ?? {}),
  });
  async function callback() {
    const start = await call(`/auth/start?challenge=${challenge}`);
    const url = new URL(start.headers.get('Location'));
    assert.equal(url.origin, 'https://accounts.google.com');
    assert.equal(url.searchParams.get('access_type'), 'offline');
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(url.searchParams.has('login_hint'), false);
    return call(`/auth/callback?state=${url.searchParams.get('state')}&code=provider-code`);
  }
  return { callback, call, post, sqlite, requests };
}

test('remembers a verified owner, renews access, and revokes a disconnected session', async (t) => {
  const { callback, call, post, requests, sqlite } = fixture(t);
  assert.equal((await call('/health')).status, 200);
  const returned = await callback();
  const url = new URL(returned.headers.get('Location'));
  assert.equal(url.pathname, '/MyTube/');
  assert.match(url.hash, /^#google-complete\//);
  const code = url.hash.split('/')[1];
  assert.equal((await post('/auth/complete', { code, verifier }, null, 'https://other.example.test')).status, 403);
  const wrong = Buffer.alloc(32, 8).toString('base64url');
  assert.equal((await post('/auth/complete', { code, verifier: wrong })).status, 401);
  const result = await (await post('/auth/complete', { code, verifier })).json();
  assert.deepEqual(Object.keys(result), ['session']);
  assert.equal((await post('/auth/complete', { code, verifier })).status, 401);
  const firstAccess = await (await post('/auth/token', {}, result.session)).json();
  assert.equal(firstAccess.accessToken, 'first-access');
  assert.deepEqual(Object.keys(firstAccess), ['accessToken', 'expiresIn']);
  sqlite.exec('UPDATE sessions SET access_expires_at = 0');
  assert.equal((await (await post('/auth/token', {}, result.session)).json()).accessToken, 'renewed-access');
  assert.equal((await post('/auth/logout', {}, result.session)).status, 200);
  assert.equal((await post('/auth/token', {}, result.session)).status, 401);
  assert.deepEqual(requests, ['authorization_code', '/v1/userinfo', 'refresh_token', '/revoke']);
});

test('rejects a Google account outside the owner allowlist', async (t) => {
  const { callback, sqlite } = fixture(t, 'other@example.test');
  const response = await callback();
  assert.equal(new URL(response.headers.get('Location')).hash, '#google-error/account');
  assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM login_grants').get().count, 0);
});

test('the installed app can finish sign-in with its original verifier after a browser handoff', async (t) => {
  const { callback, post } = fixture(t);
  const waiting = await post('/auth/complete', { verifier });
  assert.equal(waiting.status, 202);
  assert.deepEqual(await waiting.json(), { pending: true });

  const response = await callback();
  assert.match(new URL(response.headers.get('Location')).hash, /^#google-complete\//);
  const otherVerifier = Buffer.alloc(32, 9).toString('base64url');
  assert.equal((await post('/auth/complete', { verifier: otherVerifier })).status, 202);

  const finished = await post('/auth/complete', { verifier });
  assert.equal(finished.status, 200);
  const { session } = await finished.json();
  assert.equal((await post('/auth/token', {}, session)).status, 200);
  assert.deepEqual(await (await post('/auth/complete', { verifier })).json(), { session });
  assert.equal((await post('/auth/logout', {}, session)).status, 200);
  assert.equal((await post('/auth/complete', { verifier })).status, 202);
});
