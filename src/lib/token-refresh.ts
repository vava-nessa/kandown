/**
 * @file Daemon token refresh after a daemon restart
 * @description The board page holds the daemon token it was served with. When
 * the daemon restarts (e.g. its self-upgrade after a new version is
 * installed), it gets a new token and every call from an open tab failed with
 * 401 "Token missing or invalid": moves and saves were refused until a manual
 * reload. Now a 401 fetches the current token from the page itself (served
 * without a token) and retries the call once.
 *
 * @functions
 *  → extractDaemonToken   — read the injected token from the served HTML
 *  → refreshDaemonToken   — fetch the page, store the fresh token, notify listeners
 *  → fetchWithTokenRetry  — send, and on 401 retry once with a fresh token
 * @exports TOKEN_REFRESHED_EVENT, extractDaemonToken, refreshDaemonToken, fetchWithTokenRetry
 */

/** Window event fired after a new token was stored (the SSE stream reconnects on it). */
export const TOKEN_REFRESHED_EVENT = 'kandown:token-refreshed';

/** 📖 The daemon injects `window.__KANDOWN_TOKEN__ = "<token>";` (a JSON string literal). */
export function extractDaemonToken(html: string): string | null {
  const match = html.match(/window\.__KANDOWN_TOKEN__\s*=\s*("(?:[^"\\]|\\.)*")/);
  if (!match) return null;
  try {
    const token = JSON.parse(match[1]) as unknown;
    return typeof token === 'string' && token ? token : null;
  } catch {
    return null;
  }
}

let inFlight: Promise<string | null> | null = null;

/** 📖 One refresh at a time: parallel 401s share the same page fetch. */
export function refreshDaemonToken(fetchPage: () => Promise<string> = () => fetch('/', { cache: 'no-store' }).then(r => r.text())): Promise<string | null> {
  if (inFlight) return inFlight;
  inFlight = (async () => {
    try {
      const token = extractDaemonToken(await fetchPage());
      if (token && typeof window !== 'undefined') {
        window.__KANDOWN_TOKEN__ = token;
        window.dispatchEvent(new Event(TOKEN_REFRESHED_EVENT));
      }
      return token;
    } catch {
      return null;
    } finally {
      inFlight = null;
    }
  })();
  return inFlight;
}

/**
 * 📖 `send` performs the request with the given token. On a 401 while a token
 * was used, ask `refresh` for the current one and send once more if it changed.
 */
export async function fetchWithTokenRetry(
  send: (token: string | null) => Promise<Response>,
  getToken: () => string | null,
  refresh: () => Promise<string | null>,
): Promise<Response> {
  const token = getToken();
  const response = await send(token);
  if (response.status !== 401 || token === null) return response;
  const fresh = await refresh();
  if (!fresh || fresh === token) return response;
  return send(fresh);
}
