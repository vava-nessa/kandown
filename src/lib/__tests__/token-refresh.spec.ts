/**
 * @file Daemon token refresh tests
 * @description After a daemon restart (new token), an open board tab must not
 * keep failing with 401: it fetches the current token and retries once.
 */

import { describe, expect, it, vi } from 'vitest';
import { extractDaemonToken, fetchWithTokenRetry, refreshDaemonToken } from '../token-refresh';

const page = (token: string) => `<html><head><script>window.__KANDOWN_ROOT__ = "/p/.kandown";\nwindow.__KANDOWN_TOKEN__ = ${JSON.stringify(token)};</script></head></html>`;

describe('extractDaemonToken', () => {
  it('reads the injected token', () => {
    expect(extractDaemonToken(page('c525abc'))).toBe('c525abc');
  });

  it('returns null without a token (dev mode injects null)', () => {
    expect(extractDaemonToken('<script>window.__KANDOWN_TOKEN__ = null;</script>')).toBeNull();
    expect(extractDaemonToken('<html></html>')).toBeNull();
  });
});

describe('fetchWithTokenRetry', () => {
  it('retries once with the fresh token after a 401', async () => {
    const send = vi.fn(async (token: string | null) => new Response('', { status: token === 'new' ? 200 : 401 }));
    const response = await fetchWithTokenRetry(send, () => 'old', async () => 'new');
    expect(response.status).toBe(200);
    expect(send.mock.calls.map(call => call[0])).toEqual(['old', 'new']);
  });

  it('does not retry on success, without a token, or when the token did not change', async () => {
    const ok = vi.fn(async () => new Response('', { status: 200 }));
    await fetchWithTokenRetry(ok, () => 'old', async () => 'new');
    expect(ok).toHaveBeenCalledTimes(1);

    const denied = vi.fn(async () => new Response('', { status: 401 }));
    expect((await fetchWithTokenRetry(denied, () => null, async () => 'new')).status).toBe(401);
    expect(denied).toHaveBeenCalledTimes(1);

    const same = vi.fn(async () => new Response('', { status: 401 }));
    expect((await fetchWithTokenRetry(same, () => 'old', async () => 'old')).status).toBe(401);
    expect(same).toHaveBeenCalledTimes(1);
  });
});

describe('refreshDaemonToken', () => {
  it('shares one page fetch between parallel 401s', async () => {
    const fetchPage = vi.fn(async () => page('fresh'));
    const [a, b] = await Promise.all([refreshDaemonToken(fetchPage), refreshDaemonToken(fetchPage)]);
    expect([a, b]).toEqual(['fresh', 'fresh']);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });
});
