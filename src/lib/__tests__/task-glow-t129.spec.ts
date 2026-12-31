/**
 * @file Glow of a task with an AI session (t129)
 * @description Which sessions let a card and a list row glow red, when they
 * are plain yellow, and that a „läuft“ without a living process does not glow.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { useStore } from '../store';
import { Card } from '../../components/Card';
import { ListRow } from '../../components/ListRow';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import { fireflies, sessionGlow } from '../../components/agent/TaskGlow';
import { isKiLivePayload, isRunAlive, useKiLive } from '../ki-live';
import type { BoardTask } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const row = (id: string, note?: string) => JSON.stringify({ id, last: '', input: 0, cacheWrite: 0, cacheRead: 0, output: 0, note });
const task = (sessions?: string): BoardTask => ({
  id: 't1', title: 'Task t1', checked: false, category: null, element: null, tags: [], assignee: null,
  priority: null, rank: null, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [],
  frontmatter: { sessions },
} as unknown as BoardTask);

describe('sessionGlow', () => {
  it('reads the note of the newest session', () => {
    expect(sessionGlow(row('a', 'läuft'))).toBe('running');
    expect(sessionGlow(row('a', 'pausiert: Nutzungslimit bis 15:00'))).toBe('paused');
    expect(sessionGlow(row('a', 'pausiert: VM belegt (t125)'))).toBe('paused');
    expect(sessionGlow(row('a', 'pausiert: keine Verbindung'))).toBe('frozen');
    expect(sessionGlow(row('a', 'beendet: fertig → Review'))).toBeNull();
    expect(sessionGlow(`${row('a', 'läuft')}\n${row('b', 'beendet: fertig → Review')}`)).toBeNull();
    expect(sessionGlow(undefined)).toBeNull();
  });
});

describe('isRunAlive', () => {
  it('trusts the note without an answer, else needs the script or the own process', () => {
    expect(isRunAlive(null, 't1')).toBe(true);
    expect(isRunAlive({ script: true, tickets: [] }, 't1')).toBe(true);
    expect(isRunAlive({ script: false, tickets: ['t1'] }, 't1')).toBe(true);
    expect(isRunAlive({ script: false, tickets: ['t2'] }, 't1')).toBe(false);
  });

  it('refuses a malformed answer', () => {
    expect(isKiLivePayload({ script: true, tickets: ['t1'] })).toBe(true);
    expect(isKiLivePayload({ tickets: ['t1'] })).toBe(false);
    expect(isKiLivePayload(null)).toBe(false);
  });
});

describe('card and list row', () => {
  let root: Root;
  let host: HTMLElement;
  const before = useStore.getState();

  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    host = document.body.appendChild(document.createElement('div'));
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    useKiLive.setState({ live: null });
    useStore.setState({ agentEdits: before.agentEdits, autopilot: before.autopilot, agentRuns: before.agentRuns });
    vi.unstubAllGlobals();
  });

  const show = (sessions?: string) => act(async () => root.render(h(ExtensionRuntimeProvider, null,
    h(Card, { task: task(sessions), density: 'comfortable', columnName: 'Todo' }),
    h(ListRow, { task: task(sessions), columnName: 'Todo' }))));
  const glows = () => [...host.querySelectorAll('[data-glow]')].map(e => e.getAttribute('data-glow'));

  it('running: red with fireflies in both', async () => {
    await show(row('a', 'läuft'));
    expect(glows()).toEqual(['running', 'running']);
    expect(host.querySelectorAll('.kd-glow-fly')).toHaveLength(32);
  });

  it('paused: yellow, no fireflies, nothing animated', async () => {
    await show(row('a', 'pausiert: VM abgestürzt'));
    expect(glows()).toEqual(['paused', 'paused']);
    expect(host.querySelectorAll('.kd-glow-fly, .kd-glow-pulse')).toHaveLength(0);
  });

  it('no connection (t218): ice blue, the same fireflies without a pulse', async () => {
    await show(row('a', 'pausiert: keine Verbindung'));
    expect(glows()).toEqual(['frozen', 'frozen']);
    expect(host.querySelectorAll('.kd-glow-frozen .kd-glow-fly')).toHaveLength(32);
    expect(host.querySelectorAll('.kd-glow-pulse')).toHaveLength(0);
  });

  it('no session, or a crashed one: no glow', async () => {
    await show();
    expect(glows()).toEqual([]);
    useKiLive.setState({ live: { script: false, tickets: [] } });
    await show(row('a', 'läuft'));
    expect(glows()).toEqual([]);
  });

  it('chat edit, autopilot and a started agent glow too, also over a pause', async () => {
    useStore.setState({ agentEdits: { ...before.agentEdits, edits: { t1: { sessionId: 's', harnessId: 'claude', since: '' } } } });
    await show(row('a', 'pausiert: VM abgestürzt'));
    expect(host.querySelectorAll('[data-glow="running"]')).toHaveLength(2);
    await act(async () => useStore.setState({
      agentEdits: before.agentEdits,
      autopilot: { ...before.autopilot, snapshot: { state: 'running', active: [{ taskId: 't1', sessionId: 's' }], queue: [], orphans: [], totals: { tokens: 0, costUsd: 0 }, at: '' } as never },
    }));
    expect(host.querySelectorAll('[data-glow="running"]')).toHaveLength(2);
    await act(async () => useStore.setState({
      autopilot: before.autopilot,
      agentRuns: { ...before.agentRuns, runs: [{ runId: 'r', taskId: 'T1', state: 'working' }] as never },
    }));
    expect(host.querySelectorAll('[data-glow="running"]')).toHaveLength(2);
  });

  it('keeps the swarm of a task on re-render', () => {
    expect(fireflies('t1')).toEqual(fireflies('t1'));
    expect(fireflies('t1')).not.toEqual(fireflies('t2'));
  });
});
