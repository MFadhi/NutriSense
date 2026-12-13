import { getAccessToken, getRefreshToken, setAccessToken, clearTokens } from '../auth/tokenStore';

const BASE = import.meta.env.VITE_API_URL || 'http://localhost:5001/api/v1';
const TIMEOUT_MS = 8000;
let pendingRefresh;

// A refresh token identifies a single login, even if the same person logs back in.
// Never retry an old write with another session's credentials.
function assertSession(session) {
  if (session !== getRefreshToken()) {
    throw { code: 'session_changed', message: 'The signed-in account has changed.' };
  }
}

function expireSession(session) {
  assertSession(session);
  clearTokens();
  window.dispatchEvent(new CustomEvent('nutrilens:signout'));
  throw { code: 'unauthorized', message: 'Session expired. Please sign in again.' };
}

export async function refreshSession() {
  const session = getRefreshToken();
  if (!session) return;
  if (pendingRefresh?.session === session) return pendingRefresh.promise;
  const promise = (async () => {
    const res = await fetch(`${BASE}/auth/refresh`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${session}` },
      signal: AbortSignal.timeout(60000),
    });
    if ([401, 422].includes(res.status)) expireSession(session);
    if (!res.ok) throw new Error('Unable to refresh the session. Please try again.');
    const data = await res.json();
    assertSession(session);
    if (!data.access_token) expireSession(session);
    setAccessToken(data.access_token);
  })();
  pendingRefresh = { session, promise };
  try {
    await promise;
  } finally {
    if (pendingRefresh?.promise === promise) pendingRefresh = null;
  }
}

export async function request(path, opts = {}, retry = true) {
  const { timeoutMs = TIMEOUT_MS, ...fetchOptions } = opts;
  const session = getRefreshToken();
  const headers = new Headers(fetchOptions.headers);
  if (!(fetchOptions.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const token = getAccessToken();
  const isLogin = path === '/auth/login' || path === '/auth/register';
  if (token && !isLogin) headers.set('Authorization', `Bearer ${token}`);

  let res;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...fetchOptions,
      cache: 'no-store',
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    if (err.name === 'AbortError' || err.name === 'TimeoutError') {
      throw { code: 'timeout', message: 'Request timed out. Please try again.' };
    }
    throw { code: 'network_error', message: 'Network error — check your connection.' };
  }
  assertSession(session);
  if (res.status === 401 && session && !isLogin) {
    if (!retry) expireSession(session);
    if (token === getAccessToken()) await refreshSession();
    assertSession(session);
    return request(path, opts, false);
  }

  const data = await res.json().catch(() => ({}));
  assertSession(session);
  if (!res.ok) {
    const err = data?.error || {};
    throw {
      code: err.code || `http_${res.status}`,
      message: err.message || `Request failed (${res.status})`,
      details: err.details || null,
      status: res.status,
    };
  }
  return data;
}

export const get  = (path, opts) => request(path, { method: 'GET', ...opts });
export const post = (path, body, opts) => request(path, { method: 'POST', body: JSON.stringify(body), ...opts });
export const put  = (path, body, opts) => request(path, { method: 'PUT', body: JSON.stringify(body), ...opts });
export const patch = (path, body, opts) => request(path, { method: 'PATCH', body: JSON.stringify(body), ...opts });
export const del  = (path, opts) => request(path, { method: 'DELETE', ...opts });
