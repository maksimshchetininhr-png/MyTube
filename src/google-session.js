import { useCallback, useEffect, useRef, useState } from 'react';
import { authorizeGoogle, GoogleSessionExpired, loadGoogle, revokeGoogle } from './youtube.js';

const backend = import.meta.env?.VITE_GOOGLE_AUTH_URL?.trim().replace(/\/+$/, '');
const sessionKey = 'mytube-account-session';
const pendingKey = 'mytube-account-verifier';
const accessKey = 'mytube-tab-access';
const validKey = (value) => typeof value === 'string' && /^[\w-]{43}$/.test(value);
export const automaticRenewal = Boolean(backend);

function readStorage(type, key) {
  try { return JSON.parse(window[type].getItem(key) ?? 'null'); }
  catch { return null; }
}

function writeStorage(type, key, value) {
  try {
    if (value === null) window[type].removeItem(key);
    else window[type].setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

function fromToken({ accessToken, expiresIn }) {
  return typeof accessToken === 'string' && accessToken
    ? { accessToken, expiresAt: Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : null }
    : null;
}

function readTabAccess() {
  const saved = readStorage('sessionStorage', accessKey);
  const client = import.meta.env?.VITE_GOOGLE_CLIENT_ID?.trim();
  if (client && saved?.client === client && typeof saved.accessToken === 'string' && saved.expiresAt > Date.now()) {
    return saved;
  }
  writeStorage('sessionStorage', accessKey, null);
  return null;
}

function readBrowserSession() {
  const saved = readStorage('localStorage', sessionKey);
  return saved?.backend === backend && validKey(saved.session) ? saved.session : '';
}

function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function startBackendLogin() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  if (!writeStorage('localStorage', pendingKey, { backend, verifier, expiresAt: Date.now() + 10 * 60_000 })) {
    throw new Error('Enable browser storage for MyTube, then try signing in again.');
  }
  location.assign(`${backend}/auth/start?challenge=${challenge}`);
}

async function callBackend(path, { session, data, signal } = {}) {
  const response = await fetch(`${backend}${path}`, {
    method: 'POST',
    headers: {
      ...(session && { Authorization: `Bearer ${session}` }),
      ...(data && { 'Content-Type': 'application/json' }),
    },
    ...(data && { body: JSON.stringify(data) }),
    signal,
  });
  if (response.status === 401) throw new GoogleSessionExpired();
  if (!response.ok) throw new Error('Google connection is temporarily unavailable. Try again in a moment.');
  return response.json();
}

function callbackResult() {
  const [route, value] = location.hash.slice(1).split('/', 2);
  if (route === 'google-complete' || route === 'google-error') return { route, value };
  return null;
}

export function useGoogleSession() {
  const [session, setSession] = useState(() => automaticRenewal ? readBrowserSession() : '');
  const [access, setAccess] = useState(() => automaticRenewal ? null : readTabAccess());
  const [callback] = useState(() => automaticRenewal ? callbackResult() : null);
  const [finishing, setFinishing] = useState(Boolean(callback));
  const [ready, setReady] = useState(automaticRenewal);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState({ force: false });
  const lastForcedRefresh = useRef(0);

  const clearSession = useCallback(() => {
    writeStorage('localStorage', sessionKey, null);
    writeStorage('sessionStorage', accessKey, null);
    setSession('');
    setAccess(null);
  }, []);

  useEffect(() => {
    if (!automaticRenewal) {
      return loadGoogle(
        () => setReady(true),
        () => setError('Google sign-in is unavailable on this network.'),
      );
    }
    if (!callback) return;
    history.replaceState(null, '', `${location.pathname}${location.search}#home`);
    const pending = readStorage('localStorage', pendingKey);
    writeStorage('localStorage', pendingKey, null);
    if (callback.route === 'google-error') {
      setError(callback.value === 'account'
        ? 'This Google account is outside the MyTube account allowlist.'
        : 'Google did not complete the connection. Try signing in again.');
      setFinishing(false);
      return;
    }
    if (pending?.backend !== backend || !validKey(pending.verifier) || pending.expiresAt <= Date.now() ||
        !validKey(callback.value)) {
      setError('This sign-in attempt expired. Start a new sign-in from MyTube.');
      setFinishing(false);
      return;
    }
    const controller = new AbortController();
    callBackend('/auth/complete', {
      data: { code: callback.value, verifier: pending.verifier },
      signal: controller.signal,
    }).then(({ session: next }) => {
      if (controller.signal.aborted) return;
      if (!validKey(next)) throw new Error('Google connection did not return an app session.');
      writeStorage('localStorage', sessionKey, { backend, session: next });
      setSession(next);
    }).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    }).finally(() => {
      if (!controller.signal.aborted) setFinishing(false);
    });
    return () => controller.abort();
  }, [callback]);

  useEffect(() => {
    if (!session) return;
    const controller = new AbortController();
    callBackend('/auth/token', { session, data: refresh, signal: controller.signal }).then((result) => {
      if (controller.signal.aborted) return;
      const next = fromToken(result);
      if (!next) throw new Error('The Google connection did not return an access token.');
      setAccess(next);
      setError('');
    }).catch((failure) => {
      if (controller.signal.aborted) return;
      if (failure instanceof GoogleSessionExpired) clearSession();
      setError(failure.message);
    });
    return () => controller.abort();
  }, [clearSession, session, refresh]);

  useEffect(() => {
    if (!session || !error) return;
    const reconnect = () => setRefresh({ force: false });
    window.addEventListener('online', reconnect);
    return () => window.removeEventListener('online', reconnect);
  }, [session, error]);

  useEffect(() => {
    if (!access?.expiresAt) return;
    const delay = Math.max(0, access.expiresAt - Date.now() - (session ? 30_000 : 0));
    const timeout = setTimeout(() => {
      if (session) setRefresh({ force: false });
      else clearSession();
    }, delay);
    return () => clearTimeout(timeout);
  }, [access, clearSession, session]);

  const handleExpired = useCallback((failure) => {
    if (!(failure instanceof GoogleSessionExpired)) return false;
    if (session && Date.now() - lastForcedRefresh.current >= 30_000) {
      lastForcedRefresh.current = Date.now();
      setAccess(null);
      setRefresh({ force: true });
    } else {
      clearSession();
      setError(failure.message);
    }
    return true;
  }, [clearSession, session]);

  function connect(onConnected) {
    setError('');
    if (session) {
      setRefresh({ force: false });
      return;
    }
    if (automaticRenewal) {
      startBackendLogin().catch((failure) => setError(failure.message));
      return;
    }
    authorizeGoogle((response) => {
      const next = fromToken(response);
      if (!next) return;
      setAccess(next);
      if (next.expiresAt) writeStorage('sessionStorage', accessKey, {
        ...next, client: import.meta.env?.VITE_GOOGLE_CLIENT_ID?.trim(),
      });
      onConnected();
    }, setError);
  }

  function disconnect() {
    if (session) {
      callBackend('/auth/logout', { session }).catch(() => {
        setError('MyTube signed out on this device. The server could not revoke the Google connection.');
      });
    } else if (access) {
      revokeGoogle(access.accessToken);
    }
    clearSession();
    setError('');
  }

  return {
    token: access?.accessToken ?? '',
    connected: Boolean(session || access),
    pending: finishing || Boolean(session && !access && !error),
    error, ready, connect, disconnect, handleExpired,
  };
}
