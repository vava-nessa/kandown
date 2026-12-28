/**
 * @file The hourglass of a live run in the open ticket (t128)
 * @description
 *  → turns only in the row of the running session, a click shows the lines live
 *  → goes away when the run ends; without "läuft" the daemon is not asked
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LiveRun } from '../live-run';

const readLiveRun = vi.fn<(id: string) => Promise<LiveRun | null>>();
vi.mock('../filesystem', async original => ({ ...await original<typeof import('../filesystem')>(), readLiveRun: (id: string) => readLiveRun(id) }));

import { SessionsSection } from '../../components/SessionsSection';
import { initI18n } from '../i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const row = (id: string, note: string) => JSON.stringify({ id, last: '2026-12-22T10:00:00Z', input: 1, cacheWrite: 1, cacheRead: 1, output: 1, note });
const at = '2026-12-22T10:30:00Z';
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.useFakeTimers();
  readLiveRun.mockReset();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const show = (value: string) => act(async () => { root.render(h(SessionsSection, { taskId: 't1', value })); });
const button = () => host.querySelector<HTMLButtonElement>('[data-session-running]');
const live = () => host.querySelector('[data-session-live]');

it('turns in the running row, shows new lines by itself and goes away at the end', async () => {
  readLiveRun.mockResolvedValue({ since: at, lines: [{ at, kind: 'message', text: 'Jetzt Tests' }] });
  await show(`${row('alt', 'beendet')}\n${row('neu', 'läuft')}`);
  expect(button()?.closest('tr')?.getAttribute('data-session')).toBe('neu');
  expect(button()?.querySelector('.animate-spin')).not.toBeNull();
  expect(live()).toBeNull();
  await act(async () => button()!.click());
  expect(live()?.textContent).toContain('Jetzt Tests');

  readLiveRun.mockResolvedValue({ since: at, lines: [{ at, kind: 'message', text: 'Jetzt Tests' }, { at, kind: 'step', text: 'liest a.ts' }] });
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(live()?.textContent).toContain('liest a.ts');

  readLiveRun.mockResolvedValue(null);
  await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
  expect(button()).toBeNull();
  expect(live()).toBeNull();
});

it('is absent when the process is gone, and nobody asks when no run is noted', async () => {
  readLiveRun.mockResolvedValue(null);
  await show(row('neu', 'läuft'));
  expect(button()).toBeNull();
  readLiveRun.mockClear();
  await show(row('neu', 'beendet: fertig → Review'));
  await act(async () => { await vi.advanceTimersByTimeAsync(6000); });
  expect(readLiveRun).not.toHaveBeenCalled();
});
