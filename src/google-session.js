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
  return sessionFromRecord(saved);
}

function sessionFromRecord(saved) {
  return saved?.backend === backend && validKey(saved.session) ? saved.session : '';
}

function readPendingLogin() {
  const saved = readStorage('localStorage', pendingKey);
  return saved?.backend === backend && validKey(saved.verifier) && saved.expiresAt > Date.now() ? saved : null;
}

function sessionArchive(mode, operation) {
  return new Promise((resolve, reject) => {
    const opening = indexedDB.open('mytube-auth', 1);
    opening.onupgradeneeded = () => opening.result.createObjectStore('session');
    opening.onerror = () => reject(opening.error);
    opening.onblocked = () => reject(new Error('Browser session storage is blocked.'));
    opening.onsuccess = () => {
      const database = opening.result;
      try {
        const transaction = database.transaction('session', mode);
        const request = operation(transaction.objectStore('session'));
        transaction.oncomplete = () => { database.close(); resolve(request.result); };
        transaction.onabort = () => { database.close(); reject(transaction.error); };
      } catch (error) {
        database.close();
        reject(error);
      }
    };
  });
}

function base64Url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

async function startBackendLogin(onPending) {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = base64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const pending = { backend, verifier, expiresAt: Date.now() + 10 * 60_000, returnTo: location.hash };
  if (!writeStorage('localStorage', pendingKey, pending)) {
    throw new Error('Enable browser storage for MyTube, then try signing in again.');
  }
  onPending(pending);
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
  if (path === '/auth/complete' && data?.code === undefined && response.status === 400) {
    return { resumeUnsupported: true };
  }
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
  const [restoring, setRestoring] = useState(() => automaticRenewal && !readBrowserSession());
  const [pendingLogin, setPendingLogin] = useState(() => automaticRenewal ? readPendingLogin() : null);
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
    if (automaticRenewal) void sessionArchive('readwrite', (store) => store.delete(sessionKey)).catch(() => {});
    setSession('');
    setAccess(null);
  }, []);

  const cancelLogin = useCallback(() => {
    writeStorage('localStorage', pendingKey, null);
    setPendingLogin(null);
  }, []);

  const saveSession = useCallback(async (next, signal, returnTo) => {
    if (signal.aborted) return;
    if (!validKey(next)) throw new Error('Google connection did not return an app session.');
    const record = { backend, session: next };
    const localSaved = writeStorage('localStorage', sessionKey, record);
    const archived = await sessionArchive('readwrite', (store) => store.put(record, sessionKey))
      .then(() => true, () => false);
    if (signal.aborted) return;
    if (!localSaved && !archived) throw new Error('Enable browser storage so MyTube can remember your sign-in.');
    void navigator.storage?.persist?.().catch(() => {});
    setSession(next);
    cancelLogin();
    setError('');
    if (/^#watch\/[\w-]{11}$/.test(returnTo ?? '') && ['', '#home'].includes(location.hash)) {
      location.hash = returnTo;
    }
  }, [cancelLogin]);

  useEffect(() => {
    if (!restoring) return;
    let active = true;
    sessionArchive('readonly', (store) => store.get(sessionKey)).then((record) => {
      if (!active) return;
      const saved = sessionFromRecord(record);
      if (saved) setSession((current) => current || saved);
    }).catch(() => {}).finally(() => {
      if (active) setRestoring(false);
    });
    return () => { active = false; };
  }, [restoring]);

  useEffect(() => {
    if (!automaticRenewal) {
      return loadGoogle(
        () => setReady(true),
        () => setError('Google sign-in is unavailable on this network.'),
      );
    }
    if (!callback) return;
    history.replaceState(null, '', `${location.pathname}${location.search}#home`);
    const pending = readPendingLogin();
    if (callback.route === 'google-error') {
      cancelLogin();
      setError(callback.value === 'account'
        ? 'This Google account is outside the MyTube account allowlist.'
        : 'Google did not complete the connection. Try signing in again.');
      setFinishing(false);
      return;
    }
    if (!pending || !validKey(callback.value)) {
      setError('Google sign-in finished. Return to MyTube where you started it. On iPhone, use its home-screen icon.');
      setFinishing(false);
      return;
    }
    const controller = new AbortController();
    callBackend('/auth/complete', {
      data: { code: callback.value, verifier: pending.verifier },
      signal: controller.signal,
    }).then(({ session: next }) => saveSession(next, controller.signal, pending.returnTo)).catch((failure) => {
      if (!controller.signal.aborted) setError(failure.message);
    }).finally(() => {
      if (!controller.signal.aborted) setFinishing(false);
    });
    return () => controller.abort();
  }, [callback, cancelLogin, saveSession]);

  useEffect(() => {
    if (!pendingLogin || session || finishing || restoring) return;
    const controller = new AbortController();
    let inFlight = false;
    let supported = true;
    async function resume() {
      if (document.hidden || inFlight || controller.signal.aborted) return;
      if (pendingLogin.expiresAt <= Date.now()) {
        cancelLogin();
        setError('This sign-in attempt expired. Start a new sign-in from MyTube.');
        return;
      }
      if (!supported) return;
      const saved = readBrowserSession();
      if (saved) {
        setSession(saved);
        cancelLogin();
        return;
      }
      inFlight = true;
      try {
        const result = await callBackend('/auth/complete', {
          data: { verifier: pendingLogin.verifier }, signal: controller.signal,
        });
        if (result.resumeUnsupported) supported = false;
        if (result.session) await saveSession(result.session, controller.signal, pendingLogin.returnTo);
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure.message);
      } finally {
        inFlight = false;
      }
    }
    const timer = setInterval(resume, 2500);
    document.addEventListener('visibilitychange', resume);
    void resume();
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [cancelLogin, finishing, pendingLogin, restoring, saveSession, session]);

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
    if (session) {
      if (Date.now() - lastForcedRefresh.current < 30_000) return false;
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
      startBackendLogin(setPendingLogin).catch((failure) => setError(failure.message));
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
    pending: restoring || finishing || Boolean(pendingLogin) || Boolean(session && !access && !error),
    signingIn: Boolean(pendingLogin),
    error, ready, connect, disconnect, handleExpired, cancelLogin,
  };
}
