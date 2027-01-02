/**
 * @file € limit, model and effort per ticket in the script `kandown ki` (t121)
 * @description Real board files and real git in a temp folder; Claude Code is
 * replaced by a function that prints stream-json lines and writes a session log.
 *  → start below the limit, no start at or above it, stop at twice the limit
 *  → all four token kinds count, with the numbers of the t107 session of 2026-12-21
 *  → model and effort of the ticket win over ki.json
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { usedEur } from '../../../lib/ki-limit';
import { parseTaskFile } from '../../../lib/parser';
import { parseSessions } from '../../../lib/sessions';
import { checkStart } from '../ki/checks';
import { KiRunner } from '../ki/control';
import { loadKiSettings } from '../ki/settings';
import { NOTES } from '../ki/states';
import type { KiDeps, KiTask } from '../ki/types';

/** The session row of t107 as it is in the ticket (21.12.2026, 13:00). */
const T107 = { id: 's107', last: '2026-12-21T13:00:52.957Z', input: 165, cacheWrite: 500974, cacheRead: 28972863, output: 72324, model: 'claude-opus-4-7', effort: 'xhigh' };
/** 1 € of cache reads with Opus 5.6 (0.20 $ per million, 1 $ = 1 €). */
const READ_1_EUR = 5_000_000;

let root: string;
let kandownDir: string;
const git = (args: string[], cwd: string) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kd-t121-'));
  const board = join(root, 'board');
  kandownDir = join(board, '.kandown');
  mkdirSync(kandownDir, { recursive: true });
  mkdirSync(join(board, 'tasks'));
  setConfig({});
  setKi({});
  git(['init', '-b', 'main'], board);
  git(['add', '-A'], board);
  git(['commit', '-m', 'x'], board);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function setConfig(agent: Record<string, unknown>) {
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ agent, board: {
    columns: ['Todo', 'In Progress', 'Review', 'Done'],
    columnMeta: { Todo: { role: 'ready' }, 'In Progress': { role: 'active', aiWorks: true }, Review: { role: 'review' }, Done: { role: 'terminal' } },
  } }));
}
function setKi(extra: Record<string, unknown>) {
  writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({
    worktreeRoot: join(root, 'ki'), claudeProjectsDir: join(root, 'logs'), modell: 'claude-opus-5-6', aufwand: 'medium', ...extra,
  }));
}
function writeTask(fields: Record<string, string>, session?: Record<string, unknown>) {
  const head = Object.entries({ id: 't1', title: 'x', status: 'In Progress', rank: 'b1', ...fields }).map(([k, v]) => `${k}: ${v}`);
  if (session) head.push('sessions: |', `  ${JSON.stringify(session)}`);
  writeFileSync(join(root, 'board', 'tasks', 't1.md'), `---\n${head.join('\n')}\n---\n\nText\n`);
}
const fm = () => parseTaskFile(readFileSync(join(root, 'board', 'tasks', 't1.md'), 'utf8')).frontmatter;
const row = (cacheRead: number, extra: Record<string, unknown> = {}) => ({ id: 'old', last: '2026-12-21T09:00:00Z', input: 0, cacheWrite: 0, cacheRead, output: 0, model: 'claude-opus-5-6', ...extra });
const task = (session: Record<string, unknown>, extra: Partial<KiTask> = {}): KiTask => ({ id: 't1', status: 'In Progress', archived: false, elements: [], sessions: JSON.stringify(session), ...extra });

const usage = (cacheRead: number, output = 0) => ({ input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: cacheRead, output_tokens: output });
type Emit = (id: string, usage: Record<string, unknown>, model?: string) => void;

function setup(behaviour: (emit: Emit, sessionId: string) => void) {
  const calls: string[][] = [];
  const seen = { stops: 0 };
  const deps: KiDeps = {
    now: () => new Date('2026-12-21T10:00:00'),
    sleep: async () => {},
    spawnClaude(args, _cwd, _env, onLine) {
      calls.push(args);
      const at = Math.max(args.indexOf('--resume'), args.indexOf('--session-id'));
      const emit: Emit = (id, u, model = 'claude-opus-5-6') => onLine(JSON.stringify({ type: 'assistant', message: { id, model, usage: u } }));
      // 📖 The answers come after the start, as in reality, so a stop is seen at once.
      const done = Promise.resolve().then(() => { behaviour(emit, args[at + 1]!); return 0; });
      return { pid: 1, stop: () => { seen.stops++; }, done };
    },
    git: (args, cwd) => { const r = git(args, cwd); return { status: r.status, stdout: r.stdout, stderr: r.stderr }; },
    isClaudeAlive: () => false,
    newSessionId: () => 'new-session',
    log: () => {},
  };
  return { runner: new KiRunner(kandownDir, 'auto', loadKiSettings(kandownDir, root), deps), calls, seen };
}

describe('t121 check before the start', () => {
  it('general limit is 2 €: 1.99 € starts, 2 € does not', () => {
    expect(loadKiSettings(kandownDir, root).eurLimit).toBe(2);
    expect(checkStart(task(row(READ_1_EUR * 1.99)), 2, undefined)).toMatchObject({ ok: true, stopAt: 4 });
    expect(checkStart(task(row(READ_1_EUR * 2)), 2, undefined).ok).toBe(false);
  });

  it('ki.json "euroGrenze" changes the general limit, a wrong value does not', () => {
    setKi({ euroGrenze: 5 });
    expect(loadKiSettings(kandownDir, root).eurLimit).toBe(5);
    setKi({ euroGrenze: '2,5' });
    expect(loadKiSettings(kandownDir, root).eurLimit).toBe(2.5);
    setKi({ euroGrenze: 'viel' });
    expect(loadKiSettings(kandownDir, root).eurLimit).toBe(2);
  });

  it('the own limit of the ticket wins, and the rate from Settings counts', () => {
    expect(checkStart(task(row(READ_1_EUR * 3), { eurLimit: 5 }), 2, undefined).ok).toBe(true);
    expect(checkStart(task(row(READ_1_EUR), { eurLimit: 0.5 }), 2, undefined).ok).toBe(false);
    expect(checkStart(task(row(READ_1_EUR * 2)), 2, 0.9).ok).toBe(true);
  });

  it('t107 of 21.12.2026: about 21.31 $, no start, although its output alone would be cheap', () => {
    // 28,972,863 × 0.50 + 500,974 × 10 (1-hour cache) + 72,324 × 25 + 165 × 5, per million
    expect(usedEur(parseSessions(JSON.stringify(T107)), undefined)).toBeCloseTo(21.305, 2);
    expect(checkStart(task(T107), 2, undefined).ok).toBe(false);
    expect(checkStart(task({ ...T107, input: 0, cacheWrite: 0, cacheRead: 0 }), 2, undefined).ok).toBe(true);
  });

  it('a model without price counts at the highest price instead of nothing', () => {
    expect(usedEur(parseSessions(JSON.stringify(row(1_000_000, { model: 'claude-future-9' }))), undefined)).toBe(1);
  });

  it('refused start: Todo, Money (t125), note, no run', async () => {
    writeTask({}, T107);
    const { runner, calls } = setup(() => {});
    expect(await runner.step()).toBe('limit');
    expect(calls).toHaveLength(0);
    expect(fm()).toMatchObject({ status: 'Todo', assignee: 'Money' });
    expect(parseSessions(fm().sessions)[0]!.note).toBe(NOTES.limit);
  });
});

describe('t125 a ticket with assignee Money', () => {
  it('back in In Progress with a higher limit it runs like any other, afterwards it is with Human', async () => {
    writeTask({ assignee: 'Money', eur_limit: '5' }, row(READ_1_EUR * 3));
    let during: unknown;
    const { runner, calls } = setup(() => { during = fm().assignee; });
    expect(await runner.step()).toBe('noMove');
    expect(calls).toHaveLength(1);
    expect(during).toBe('KI');
    expect(fm().assignee).toBe('Human');
  });

  it('back in In Progress with the limit still used up it goes to Todo and Money again', async () => {
    writeTask({ assignee: 'Money' }, row(READ_1_EUR * 3));
    const { runner, calls } = setup(() => {});
    expect(await runner.step()).toBe('limit');
    expect(calls).toHaveLength(0);
    expect(fm()).toMatchObject({ status: 'Todo', assignee: 'Money' });
  });
});

describe('t121 during the run', () => {
  it('works on past the limit and is stopped at twice the limit; the session stays', async () => {
    writeTask({}, row(READ_1_EUR));
    const { runner, calls, seen } = setup(emit => {
      emit('a1', usage(READ_1_EUR * 2.9));
      emit('a1', usage(READ_1_EUR * 2.9));
      expect(seen.stops).toBe(0);
      emit('a2', usage(READ_1_EUR * 0.1));
    });
    expect(await runner.step()).toBe('limit');
    expect(seen.stops).toBe(1);
    expect(calls[0]).toContain('--resume');
    expect(fm()).toMatchObject({ status: 'Todo', assignee: 'Money' });
    expect(parseSessions(fm().sessions).at(-1)).toMatchObject({ id: 'old', note: NOTES.limit });
  });

  it('a run like t107 (almost only cache reads) is stopped early', async () => {
    writeTask({});
    let answers = 0;
    const { runner, seen } = setup(emit => {
      while (seen.stops === 0 && answers < 200) {
        answers++;
        emit(`a${answers}`, { input_tokens: 1, cache_creation_input_tokens: 2505, cache_creation: { ephemeral_1h_input_tokens: 2505 }, cache_read_input_tokens: 144864, output_tokens: 362 }, 'claude-opus-4-7');
      }
    });
    expect(await runner.step()).toBe('limit');
    // t107 split into 200 answers: 4 € of 21.31 € are reached at answer 38.
    expect(answers).toBe(38);
  });

  it('the final output numbers of the session log count, not the unfinished ones of the stream', async () => {
    writeTask({});
    const { runner, seen } = setup((emit, sessionId) => {
      mkdirSync(join(root, 'logs', 'p'), { recursive: true });
      writeFileSync(join(root, 'logs', 'p', `${sessionId}.jsonl`), `${JSON.stringify({ type: 'assistant', timestamp: '2026-12-21T10:00:00Z', message: { id: 'a1', model: 'claude-opus-5-6', usage: usage(0, 200_000) } })}\n`);
      emit('a1', usage(0, 2));
    });
    expect(await runner.step()).toBe('limit');
    expect(seen.stops).toBe(1);
    expect(parseSessions(fm().sessions)[0]!.usd).toBe(4);
  });
});

describe('t121 model and effort per ticket (Q.5)', () => {
  const valueOf = (args: string[], name: string) => args[args.indexOf(name) + 1];

  it('the ticket wins over ki.json', async () => {
    writeTask({ model: 'claude-haiku-5-5', effort: 'low' });
    const { runner, calls } = setup(() => {});
    await runner.step();
    expect(valueOf(calls[0]!, '--model')).toBe('claude-haiku-5-5');
    expect(valueOf(calls[0]!, '--effort')).toBe('low');
  });

  it('empty or unknown effort: ki.json', async () => {
    writeTask({ effort: 'riesig' });
    const { runner, calls } = setup(() => {});
    await runner.step();
    expect(valueOf(calls[0]!, '--model')).toBe('claude-opus-5-6');
    expect(valueOf(calls[0]!, '--effort')).toBe('medium');
  });
});
