/**
 * @file Numbers of a live run for the board (t151)
 * @description While a run is on, the daemon reads its share from the session
 * log; the ticket file stays untouched.
 */
import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readKiLive } from '../ki/live';
import { claudeProjectKey } from '../ki/types';

let dir: string;
let kandownDir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'kd-live-cost-'));
  kandownDir = join(dir, 'board', '.kandown');
  mkdirSync(join(dir, 'board', 'tasks'), { recursive: true });
  mkdirSync(join(dir, 'claude', 'p'), { recursive: true });
  mkdirSync(kandownDir, { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), '{}');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const STARTED = '2026-12-28T10:00:00.000Z';
/** 1 $ of cache reads with Opus 5.6 (0.20 $ per million) is 5 million tokens. */
const answer = (id: string, minute: number) => `${JSON.stringify({
  type: 'assistant', timestamp: `2026-12-28T10:0${minute}:00.000Z`,
  message: { id, model: 'claude-opus-5-6', usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 5_000_000 } },
})}\n`;

it('counts with every answer, only the share of this run, without writing the ticket', () => {
  const log = join(dir, 'claude', 'p', 's1.jsonl');
  const ticket = join(dir, 'board', 'tasks', 't1.md');
  const text = `---\nid: t1\ntitle: x\nstatus: In Progress\nsessions: |\n  {"id":"s1","run":"alt","last":"2026-12-27T10:00:00.000Z","input":0,"cacheWrite":0,"cacheRead":5000000,"output":0,"usd":1,"note":"beendet"}\n  {"id":"s1","run":"${STARTED}","last":"${STARTED}","input":0,"cacheWrite":0,"cacheRead":0,"output":0,"note":"läuft"}\n---\n`;
  writeFileSync(ticket, text);
  writeFileSync(join(dir, `${claudeProjectKey(join(dir, 'board'))}-t1.json`), JSON.stringify({ pid: 11, ticket: 't1', sessionId: 's1', kandownDir, started: STARTED }));
  const read = (command = '/x/claude -p') =>
    readKiLive(kandownDir, () => new Map([[11, command]]), { stateDir: dir, claudeProjectsDir: join(dir, 'claude') });

  expect(read().rows).toEqual({});
  writeFileSync(log, answer('m1', 0) + answer('m2', 1));
  expect(read().rows.t1).toMatchObject({ id: 's1', run: STARTED, cacheRead: 5_000_000, usd: 1, note: 'läuft' });
  appendFileSync(log, answer('m3', 2));
  expect(read().rows.t1).toMatchObject({ usd: 2, last: '2026-12-28T10:02:00.000Z' });
  expect(read('/usr/bin/vim').rows).toEqual({});
  expect(readFileSync(ticket, 'utf8')).toBe(text);
});
