/**
 * @file Does the KI session of a card really run? (t129)
 * @description Browser side of GET /api/agent/ki-live. While at least one
 * visible card carries the note „läuft“, the daemon is asked every 3 s which
 * runs have a living process and what they have used so far (t151); without such a card nothing is asked.
 *
 * 📖 Until the first answer, and when the daemon cannot answer (older daemon,
 * demo, file mode), the note in the ticket counts: `live` stays null.
 *
 * @functions
 *  → isKiLivePayload: narrows the response body (pure)
 *  → isRunAlive: note „läuft“ confirmed by the answer (pure)
 *  → withLiveRow: sessions of a ticket with the numbers of its live run (pure)
 *  → useLiveSessions: the same as a hook, for card, list row and open ticket
 *  → watchKiLive: registers a card, starts and stops the polling
 *  → useKiLive: small zustand store with the last answer
 *
 * @exports KiLiveState, isKiLivePayload, isRunAlive, withLiveRow, useLiveSessions, watchKiLive, useKiLive, KI_LIVE_POLL_MS
 * @see src/cli/lib/ki/live.ts
 * @see src/components/agent/TaskGlow.tsx
 */

import { useEffect, useMemo } from 'react';
import { create } from 'zustand';
import { isDemoMode, isServerMode } from './filesystem';
import { isSameRun, parseSessions, SESSION_RUNNING_NOTE, type SessionRecord } from './sessions';

export const KI_LIVE_POLL_MS = 3_000;

export interface KiLiveState {
  script: boolean;
  tickets: string[];
  /** t151: ticket → numbers of its live run; missing from an older daemon. */
  rows?: Record<string, SessionRecord>;
}

export const useKiLive = create<{ live: KiLiveState | null }>(() => ({ live: null }));

export function isKiLivePayload(value: unknown): value is KiLiveState {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return typeof v.script === 'boolean' && Array.isArray(v.tickets) && v.tickets.every(t => typeof t === 'string');
}

export function isRunAlive(live: KiLiveState | null, taskId: string): boolean {
  return live === null || live.script || live.tickets.includes(taskId);
}

/**
 * 📖 Only the row noted „läuft“ is replaced, and only by the same run: as soon
 * as the script has written the end into the ticket, the ticket counts again.
 */
export function withLiveRow(sessions: SessionRecord[], live: KiLiveState | null, taskId: string): SessionRecord[] {
  const newest = sessions.at(-1);
  const row = live?.rows?.[taskId];
  if (!newest || !row || newest.note !== SESSION_RUNNING_NOTE || !isSameRun(newest, row)) return sessions;
  return [...sessions.slice(0, -1), { ...row, note: newest.note }];
}

export function useLiveSessions(taskId: string, value: unknown): SessionRecord[] {
  const sessions = useMemo(() => parseSessions(value), [value]);
  const running = sessions.at(-1)?.note === SESSION_RUNNING_NOTE;
  useEffect(() => (running ? watchKiLive() : undefined), [running]);
  const live = useKiLive(s => (running ? s.live : null));
  return useMemo(() => withLiveRow(sessions, live, taskId), [sessions, live, taskId]);
}

async function ask(): Promise<void> {
  let live: KiLiveState | null = null;
  try {
    const token = typeof window.__KANDOWN_TOKEN__ === 'string' ? window.__KANDOWN_TOKEN__ : null;
    const res = await fetch('/api/agent/ki-live', { headers: token ? { 'X-Kandown-Token': token } : undefined });
    const body: unknown = res.ok ? await res.json() : null;
    if (isKiLivePayload(body)) live = body;
  } catch {
    // 📖 Daemon not reachable: the note in the ticket counts.
  }
  // 📖 An answer that arrives after the last card left would be stale for the next one.
  if (watchers > 0) useKiLive.setState({ live });
}

let watchers = 0;
let timer: ReturnType<typeof setInterval> | null = null;

export function watchKiLive(): () => void {
  if (!isServerMode() || isDemoMode()) return () => undefined;
  watchers += 1;
  if (!timer) {
    void ask();
    timer = setInterval(() => { void ask(); }, KI_LIVE_POLL_MS);
  }
  return () => {
    watchers -= 1;
    if (watchers > 0 || !timer) return;
    clearInterval(timer);
    timer = null;
    useKiLive.setState({ live: null });
  };
}
