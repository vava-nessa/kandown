/**
 * @file KI sessions of a task: file format, log reading, € amount, table (t102)
 * @description
 *  → `sessions: |` in the task file, one JSON line per session, survives read and write
 *  → the Claude Code log is read once per answer, subagent logs count, model and effort of the last answer
 *  → prices per model (5-minute / 1-hour cache writes, Haiku above 100K), € with the rate from Settings
 *  → the Sessions table shows all 12 columns, a sum row, a paused session tinted, nothing without sessions
 *
 * @vitest-environment jsdom
 */

import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { initI18n } from '../i18n';
import { parseTaskFile } from '../parser';
import { serializeTaskFile } from '../serializer';
import { normalizeEurPerUsd, normalizeKandownConfig } from '../config';
import { sessionEur, shownEur } from '../ki-limit';
import { messageCostUsd, priceFor } from '../pricing';
import {
  formatModelName, formatTokenCount, parseSessions, parseTokenLimit, serializeSessions, sumSessions, upsertSession,
  type SessionRecord,
} from '../sessions';
import { readSessionRecord, summarizeSessionLog } from '../../cli/lib/ki/session-log';
import { SessionsSection } from '../../components/SessionsSection';
import { SettingRow } from '../../components/settings/SettingRow';
import type { SettingDef } from '../../components/settings/schema';
import type { TaskFrontmatter } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const A: SessionRecord = {
  id: '3f2a9c41-0000-4000-8000-000000000001', last: '2026-12-16T14:10:00Z', kb: 820,
  input: 1200, cacheWrite: 50_000, cacheRead: 940_000, output: 5300,
  model: 'claude-opus-5-5', effort: 'high', source: 'claude-code', eur: 0.62,
};
const B: SessionRecord = {
  id: 'b7d00000-0000-4000-8000-000000000002', last: '2026-12-17T11:45:00Z', kb: 95,
  input: 300, cacheWrite: 10_000, cacheRead: 100_000, output: 900,
  model: 'claude-opus-5-5', effort: 'high', source: 'claude-code', eur: 0.11,
  note: 'pausiert: Nutzungslimit bis 15:00',
};

/** One log line of an answer, as Claude Code writes it. */
function answer(id: string, usage: Record<string, unknown>, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: 'assistant', timestamp: extra.timestamp ?? '2026-12-18T08:00:00Z', effort: extra.effort,
    message: { id, model: extra.model ?? 'claude-opus-5-5', role: 'assistant', usage },
  });
}

describe('t102 file format', () => {
  it('writes the sessions as a block with one JSON line each and reads them back unchanged', () => {
    const sessions = serializeSessions([A, B]);
    const fm = { id: 't1', title: 'x', status: 'Todo', sessions } as TaskFrontmatter;
    const file = serializeTaskFile(fm, 'Body');
    expect(file).toContain('sessions: |\n  {"id":"3f2a9c41');
    const back = parseTaskFile(file);
    expect(parseSessions(back.frontmatter.sessions)).toEqual([A, B]);
    expect(serializeTaskFile(back.frontmatter, back.body)).toBe(file);
  });

  it('a single session is still written as a block', () => {
    const file = serializeTaskFile({ id: 't1', title: 'x', sessions: serializeSessions([A]) } as TaskFrontmatter, '');
    expect(file).toMatch(/sessions: \|\n {2}\{"id"/);
    expect(parseSessions(parseTaskFile(file).frontmatter.sessions)).toEqual([A]);
  });

  it('skips a damaged line and keeps the others', () => {
    const value = `${JSON.stringify(A)}\nnot json\n${JSON.stringify(B)}`;
    expect(parseSessions(value).map(s => s.id)).toEqual([A.id, B.id]);
  });

  it('upsert replaces the same session and appends a new one (oldest first)', () => {
    let value = upsertSession('', A);
    value = upsertSession(value, B);
    value = upsertSession(value, { ...A, output: 6000 });
    const list = parseSessions(value);
    expect(list.map(s => s.id)).toEqual([A.id, B.id]);
    expect(list[0]!.output).toBe(6000);
  });

  it('sums all sessions; € only from sessions that have one', () => {
    expect(sumSessions([A, B])).toEqual({ kb: 915, input: 1500, cacheWrite: 60_000, cacheRead: 1_040_000, output: 6200, eur: 0.73 });
    expect(sumSessions([{ ...A, eur: undefined }]).eur).toBeUndefined();
  });
});

describe('t102 prices and log', () => {
  it('Opus 5.5: 4 $ input, 20 $ output, 0.20 $ cache read, cache write 1.25× (5 min) or 2× (1 h)', () => {
    const usd = messageCostUsd({ input: 1_000_000, cacheWrite5m: 1_000_000, cacheWrite1h: 1_000_000, cacheRead: 1_000_000, output: 1_000_000 }, 'claude-opus-5-5');
    expect(usd).toBeCloseTo(4 + 5 + 8 + 0.2 + 20, 6);
  });

  it('the longest model name wins; unknown models have no price', () => {
    expect(priceFor('claude-opus-5-5')!.input).toBe(4);
    expect(priceFor('claude-opus-5')!.input).toBe(5);
    expect(priceFor('claude-opus-5-5[1m]')!.input).toBe(4);
    expect(priceFor('claude-haiku-4-5-20251001')!.input).toBe(1);
    expect(priceFor('claude-future-9')).toBeNull();
    expect(priceFor(undefined)).toBeNull();
  });

  it('Haiku 5.5 costs more above 100K prompt tokens', () => {
    const small = messageCostUsd({ input: 100_000, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 }, 'claude-haiku-5-5');
    const large = messageCostUsd({ input: 200_000, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0, output: 0 }, 'claude-haiku-5-5');
    expect(small).toBeCloseTo(0.01, 6);
    expect(large).toBeCloseTo(0.1, 6);
  });

  it('counts each answer once, adds subagent logs, takes model and effort of the last answer', () => {
    const usage = { input_tokens: 4, cache_creation_input_tokens: 1345, cache_read_input_tokens: 47225, output_tokens: 56,
      cache_creation: { ephemeral_1h_input_tokens: 1345, ephemeral_5m_input_tokens: 0 } };
    const main = [
      JSON.stringify({ type: 'user', message: { role: 'user', content: 'hi' } }),
      answer('msg_1', usage, { timestamp: '2026-12-18T08:00:00Z', effort: 'medium' }),
      answer('msg_1', usage, { timestamp: '2026-12-18T08:00:00Z', effort: 'medium' }),
      answer('msg_2', { input_tokens: 1, cache_read_input_tokens: 48000, output_tokens: 100 }, { timestamp: '2026-12-18T08:05:00Z', effort: 'high' }),
      answer('msg_3', { input_tokens: 0, output_tokens: 0 }, { timestamp: '2026-12-18T08:06:00Z', model: '<synthetic>' }),
    ].join('\n');
    const sub = answer('msg_sub', { input_tokens: 10, output_tokens: 20 }, { timestamp: '2026-12-18T08:03:00Z', model: 'claude-haiku-5-5' });
    const s = summarizeSessionLog([main, sub]);
    expect(s).toMatchObject({ input: 15, cacheWrite: 1345, cacheRead: 95225, output: 176, model: 'claude-opus-5-5', effort: 'high', last: '2026-12-18T08:06:00Z' });
    const expected = (4 * 4 + 1345 * 8 + 47225 * 0.2 + 56 * 20 + 1 * 4 + 48000 * 0.2 + 100 * 20 + 10 * 0.1 + 20 * 0.5) / 1_000_000;
    expect(s.usd).toBeCloseTo(expected, 9);
  });

  it('an answer with an unknown model does not count for the $ amount and is named', () => {
    const s = summarizeSessionLog([[
      answer('m', { input_tokens: 5, output_tokens: 5 }, { model: 'claude-future-9' }),
      answer('n', { input_tokens: 1_000_000, output_tokens: 0 }),
    ].join('\n')]);
    expect(s.usd).toBeCloseTo(4, 9);
    expect(s.unpricedModels).toEqual(['claude-future-9']);
  });
});

describe('t102 reading the log files of a session', () => {
  let dir = '';
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = ''; });

  function setup(): string {
    dir = mkdtempSync(join(tmpdir(), 'kd-t102-'));
    const project = join(dir, '-Users-x-Projekt');
    mkdirSync(join(project, 'sess-1', 'subagents'), { recursive: true });
    writeFileSync(join(project, 'sess-1.jsonl'), answer('m1', { input_tokens: 1_000_000, output_tokens: 0 }));
    writeFileSync(join(project, 'sess-1', 'subagents', 'agent-a.jsonl'), answer('m2', { input_tokens: 0, output_tokens: 1_000_000 }, { timestamp: '2026-12-18T09:00:00Z' }));
    return dir;
  }

  it('finds the session in any project folder and writes € with the rate from Settings', () => {
    const record = readSessionRecord(setup(), 'sess-1', { eurPerUsd: 0.9 });
    expect(record).toMatchObject({ id: 'sess-1', input: 1_000_000, output: 1_000_000, source: 'claude-code', last: '2026-12-18T09:00:00Z', eur: 21.6 });
    expect(record!.kb).toBe(0);
  });

  it('Q.15: a model without price: known part as minimum, the limit still counts the highest price', () => {
    const root = setup();
    writeFileSync(join(root, '-Users-x-Projekt', 'sess-1', 'subagents', 'agent-b.jsonl'), answer('m3', { input_tokens: 1_000_000, output_tokens: 0 }, { model: 'claude-future-9' }));
    const record = readSessionRecord(root, 'sess-1', { eurPerUsd: 0.9 })!;
    expect(record).toMatchObject({ eur: 21.6, knownUsd: 24, usd: 34 });
    const [read] = parseSessions(serializeSessions([record]));
    expect(shownEur([read!], 0.9)).toEqual({ eur: 21.6, mark: '≥' });
    expect(sessionEur(read!, 0.9)).toBeCloseTo(30.6, 6);
  });

  it('Q.15: a change between priced models gives the full € amount', () => {
    const root = setup();
    writeFileSync(join(root, '-Users-x-Projekt', 'sess-1', 'subagents', 'agent-b.jsonl'), answer('m3', { input_tokens: 1_000_000, output_tokens: 0 }, { model: 'claude-opus-4-7' }));
    const record = readSessionRecord(root, 'sess-1', { eurPerUsd: 1 })!;
    expect(record.eur).toBe(29);
    expect(record.knownUsd).toBeUndefined();
  });

  it('without a rate there is no € amount; an unknown session gives null', () => {
    const root = setup();
    expect(readSessionRecord(root, 'sess-1')!.eur).toBeUndefined();
    expect(readSessionRecord(root, 'nope')).toBeNull();
  });

  it('the rate in Settings may be typed as 0,92 or 0.92', () => {
    expect(normalizeEurPerUsd('0,92')).toBe(0.92);
    expect(normalizeEurPerUsd('0.92')).toBe(0.92);
    expect(normalizeEurPerUsd('abc')).toBeUndefined();
    expect(normalizeEurPerUsd('')).toBeUndefined();
    expect(normalizeKandownConfig({ agent: { eurPerUsd: '0,92' } }).agent.eurPerUsd).toBe(0.92);
    expect(normalizeKandownConfig({}).agent.eurPerUsd).toBeUndefined();
  });
});

describe('t102 Sessions table (Q.11 B)', () => {
  let root: Root | null = null;
  let host: HTMLDivElement | null = null;
  afterEach(() => { act(() => root?.unmount()); host?.remove(); root = null; host = null; });

  function render(value: unknown): HTMLDivElement {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root!.render(h(SessionsSection, { taskId: 't1', value })));
    return host;
  }

  it('shows all 12 columns side by side, one row per session and the sum row', () => {
    const el = render(serializeSessions([A, B]));
    const heads = [...el.querySelectorAll('thead th')].map(th => th.textContent);
    expect(heads).toEqual(['Session', 'Last worked', 'History', 'Input', 'Cache write', 'Cache read', 'Output', 'Model', 'Effort', 'Source', '€', 'Note']);
    expect(el.querySelector('[data-sessions-scroll]')!.className).toContain('overflow-x-auto');
    const first = [...el.querySelectorAll(`[data-session="${A.id}"] td`)].map(td => td.textContent);
    expect(first).toEqual(['3f2a…', expect.any(String), '820 kB', '1.2k', '50k', '940k', '5.3k', 'Opus 5.5', 'high', 'claude-code', '€0.62', '']);
    const total = [...el.querySelectorAll('[data-sessions-total] td')].map(td => td.textContent);
    expect(total).toEqual(['Total', '', '915 kB', '1.5k', '60k', '1,040k', '6.2k', '', '', '', '€0.73', '']);
  });

  it('Q.15: row and sum show the known part with ≥', () => {
    const el = render(serializeSessions([A, { ...B, eur: 0.11, usd: 5, knownUsd: 0.12 }]));
    expect(el.querySelectorAll(`[data-session="${A.id}"] td`)[10]!.textContent).toBe('€0.62');
    expect(el.querySelectorAll(`[data-session="${B.id}"] td`)[10]!.textContent).toBe('≥ €0.11');
    expect(el.querySelectorAll('[data-sessions-total] td')[10]!.textContent).toBe('≥ €0.73');
  });

  it('typing "0,92" as rate keeps "0" and "0,", which are no valid rate yet', () => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const sent: unknown[] = [];
    const setting = { key: 'agent.eurPerUsd', label: 'Rate', section: 'agent', type: 'text', description: '' } as unknown as SettingDef;
    const show = (value: unknown) => act(() => root!.render(h(SettingRow, {
      setting, value, showSection: false, isLast: true, nested: false, notificationPermission: 'default',
      onRequestNotificationPermission: () => {}, onChange: (v: unknown) => { sent.push(v); },
    })));
    show(undefined);
    const input = host.querySelector('input')!;
    for (const ch of '0,92') {
      act(() => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, input.value + ch);
        input.dispatchEvent(new Event('input', { bubbles: true }));
      });
      show(normalizeEurPerUsd(sent.at(-1)));
    }
    expect(sent.at(-1)).toBe('0,92');
  });

  it('typed token number: accepted spellings', () => {
    expect(parseTokenLimit(30000)).toBe(30000);
    expect(parseTokenLimit('30.000')).toBe(30000);
    expect(parseTokenLimit('30,000')).toBe(30000);
    expect(parseTokenLimit('30k')).toBe(30000);
    expect(parseTokenLimit('2,5M')).toBe(2_500_000);
    expect(parseTokenLimit('')).toBeUndefined();
    expect(parseTokenLimit('0')).toBeUndefined();
    expect(parseTokenLimit('viel')).toBeUndefined();
  });

  it('a session paused by the usage limit is tinted and shows its note', () => {
    const el = render(serializeSessions([A, B]));
    const row = el.querySelector(`[data-session="${B.id}"]`)!;
    expect(row.getAttribute('data-session-paused')).toBe('true');
    expect(row.textContent).toContain('pausiert: Nutzungslimit bis 15:00');
    expect(el.querySelector(`[data-session="${A.id}"]`)!.hasAttribute('data-session-paused')).toBe(false);
  });

  it('a resumed session has one row per run (t107 Q.38 B); only the latest row can be paused', () => {
    const runs = [{ ...B, output: 5986 }, { ...B, run: '2026-12-18T10:00:00.000Z', output: 2172, note: 'läuft' }];
    const el = render(runs.reduce((value, r) => upsertSession(value, r), ''));
    const rows = [...el.querySelectorAll(`[data-session="${B.id}"]`)];
    expect(rows.map(r => r.querySelectorAll('td')[6]!.textContent)).toEqual(['6k', '2.2k']);
    expect(rows.some(r => r.hasAttribute('data-session-paused'))).toBe(false);
    expect(el.querySelectorAll('[data-sessions-total] td')[6]!.textContent).toBe('8.2k');
  });

  it('shows nothing when the task has no sessions', () => {
    expect(render('').innerHTML).toBe('');
    expect(render(undefined).innerHTML).toBe('');
  });

  it('number and model formats', () => {
    // t102 Q.14: always in k, never M, Mio or without unit.
    expect(formatTokenCount(940, 'en')).toBe('0.9k');
    expect(formatTokenCount(5300, 'de')).toBe('5,3k');
    expect(formatTokenCount(1_200_000, 'de')).toBe('1.200k');
    expect(formatTokenCount(1_200_000, 'en')).toBe('1,200k');
    expect(formatModelName('claude-haiku-4-5-20251001')).toBe('Haiku 4.5');
    expect(formatModelName('claude-sonnet-5-5')).toBe('Sonnet 5.5');
  });
});
