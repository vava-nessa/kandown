/**
 * @file Cost bar of a ticket and its live numbers (t151)
 * @description The three points the user has set, the mixing in between, the
 * rounding on card and open ticket, and the row of a live run.
 *
 * @vitest-environment jsdom
 */
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionsSection } from '../../components/SessionsSection';
import { EurBar } from '../../components/TaskCounts';
import { costBar } from '../cost-bar';
import { useGeneralEurLimit } from '../general-eur-limit';
import { useKiLive, withLiveRow } from '../ki-live';
import { parseSessions, type SessionRecord } from '../sessions';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('costBar', () => {
  it('meets the three points', () => {
    expect(costBar(2)).toEqual({ percent: 20, color: 'rgb(250, 204, 21)' });
    expect(costBar(100)).toEqual({ percent: 85, color: 'rgb(124, 58, 237)' });
    expect(costBar(500)).toEqual({ percent: 100, color: 'rgb(220, 38, 38)' });
  });
  it('is logarithmic: ten times as much is always the same step below 100 €', () => {
    expect(costBar(30)!.percent - costBar(3)!.percent).toBeCloseTo(costBar(100)!.percent - costBar(10)!.percent);
    expect(costBar(Math.sqrt(200))!.percent).toBeCloseTo(52.5);
    expect(costBar(Math.sqrt(200))!.color).toBe('rgb(187, 131, 129)');
  });
  it('keeps the smallest and largest size outside; nothing used: no bar', () => {
    expect(costBar(0.01)!.percent).toBe(20);
    expect(costBar(9000)!.percent).toBe(100);
    expect(costBar(0)).toBeNull();
  });
});

const old = '{"id":"a","run":"1","last":"","input":1,"cacheWrite":0,"cacheRead":0,"output":1,"eur":3.4,"note":"beendet"}';
const running = '{"id":"a","run":"2","last":"","input":0,"cacheWrite":0,"cacheRead":0,"output":0,"note":"läuft"}';
const row = (eur: number, run = '2'): SessionRecord => ({ id: 'a', run, last: '', input: 5, cacheWrite: 0, cacheRead: 0, output: 7, eur, note: 'läuft' });
const live = (r: SessionRecord) => ({ script: true, tickets: ['t1'], rows: { t1: r } });

describe('withLiveRow', () => {
  const sessions = parseSessions(`${old}\n${running}`);
  it('replaces the row of the live run', () => {
    expect(withLiveRow(sessions, live(row(1.25)), 't1').map(s => s.eur)).toEqual([3.4, 1.25]);
  });
  it('leaves everything else alone: other run, other ticket, ended run, older daemon', () => {
    expect(withLiveRow(sessions, live(row(1.25, '1')), 't1')).toBe(sessions);
    expect(withLiveRow(sessions, live(row(1.25)), 't2')).toBe(sessions);
    expect(withLiveRow(sessions, { script: true, tickets: ['t1'] }, 't1')).toBe(sessions);
    const ended = parseSessions(`${old}\n${running.replace('läuft', 'beendet')}`);
    expect(withLiveRow(ended, live(row(1.25)), 't1')).toBe(ended);
  });
});

describe('EurBar', () => {
  let host: HTMLDivElement;
  let root: Root;
  beforeEach(() => {
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    useGeneralEurLimit.setState({ eur: 2 });
    host = document.createElement('div');
    root = createRoot(host);
  });
  afterEach(() => {
    act(() => root.unmount());
    act(() => useKiLive.setState({ live: null }));
    vi.unstubAllGlobals();
  });
  const text = () => host.querySelector('[data-task-eur]')!.textContent;
  const width = () => parseFloat((host.querySelector('[data-cost-fill]') as HTMLElement).style.width);
  const frontmatter = { sessions: `${old}\n${running}`, eur_limit: 25 };

  it('card: whole euros, and it counts while the run is on', () => {
    act(() => root.render(h(EurBar, { taskId: 't1', frontmatter, view: 'card' })));
    const before = width();
    expect(text()).toMatch(/€ 3 \/ 25$/);
    act(() => useKiLive.setState({ live: live(row(8.2)) }));
    expect(text()).toMatch(/€ 12 \/ 25$/);
    expect(width()).toBeGreaterThan(before);
  });
  it('open ticket: to the cent, bar and table count together', () => {
    act(() => root.render(h(SessionsSection, { taskId: 't1', value: frontmatter.sessions, limit: 25 })));
    act(() => useKiLive.setState({ live: live(row(8.25)) }));
    expect(text()).toMatch(/€ 11.65 \/ 25.00$/);
    expect(host.querySelectorAll('[data-session]')[1]!.textContent).toContain('8.25');
  });
  it('own limit but nothing used: only a hinted bar', () => {
    act(() => root.render(h(EurBar, { taskId: 't1', frontmatter: { eur_limit: 5 }, view: 'card' })));
    expect(host.querySelector('[data-cost-fill]')).toBeNull();
    expect(text()).toBe('€ 0 / 5');
  });
});
