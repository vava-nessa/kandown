/**
 * @file After the usage limit the script goes on by itself (t168)
 * @description Replays the evening of 29.12.2026 with a clock the test sets:
 * the limit ends at 19:40, Claude Code still reports the same limit at 19:47
 * and does nothing. Real board files and git, a stand-in for Claude Code.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseTaskFile } from '../../../lib/parser';
import { parseSessions } from '../../../lib/sessions';
import { moveTaskToColumnDetailed } from '../board-reader';
import { KiRunner } from '../ki/control';
import { loadKiSettings } from '../ki/settings';
import type { KiDeps } from '../ki/types';

const BOARD = {
  columns: ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'],
  columnMeta: {
    Backlog: { role: 'backlog' }, Todo: { role: 'ready' }, 'In Progress': { role: 'active', aiWorks: true },
    Review: { role: 'review' }, Done: { role: 'terminal' },
  },
};

interface FakeRun {
  ticket: string;
  session: string;
  resumed: boolean;
  stopped: boolean;
  emit(event: Record<string, unknown>): void;
  finish(code: number): void;
}

let root: string;
let kandownDir: string;
let clock: Date;
let runs: FakeRun[];
let logs: string[];

const git = (args: string[], cwd: string) =>
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
const at = (time: string) => new Date(`2026-12-29T${time}:00`);
const retry = (reset: string) =>
  ({ type: 'system', subtype: 'api_retry', usage_limit: { resets_at: at(reset).getTime() / 1000, rate_limit_type: 'five_hour' } });
const answer = { type: 'assistant', message: { model: 'claude-opus-5-5', content: [] } };

function writeTask(id: string, rank: string) {
  writeFileSync(join(root, 'projekt', 'tasks', `${id}.md`), `---\nid: ${id}\ntitle: T\nstatus: In Progress\nrank: ${rank}\n---\n\nText\n`);
}

function ticket(id: string) {
  const fm = parseTaskFile(readFileSync(join(root, 'projekt', 'tasks', `${id}.md`), 'utf8')).frontmatter;
  const rows = parseSessions(fm.sessions);
  return { status: fm.status, assignee: fm.assignee, note: rows[rows.length - 1]?.note };
}

function deps(): KiDeps {
  let id = 0;
  return {
    now: () => new Date(clock),
    sleep: ms => new Promise(r => setTimeout(r, Math.min(ms, 5))),
    spawnClaude(args, _cwd, _env, onLine) {
      let finish: (code: number) => void = () => {};
      const done = new Promise<number | null>(r => { finish = r; });
      const resumed = args.includes('--resume');
      const run: FakeRun = {
        ticket: args[args.indexOf('-p') + 1].match(/Ticket (t\d+)/)?.[1] ?? '?',
        session: args[args.indexOf(resumed ? '--resume' : '--session-id') + 1],
        resumed,
        stopped: false,
        emit: event => onLine(JSON.stringify(event)),
        finish,
      };
      runs.push(run);
      return { pid: 500 + runs.length, stop: () => { run.stopped = true; finish(143); }, done };
    },
    git: (args, cwd) => {
      const r = git(args, cwd);
      return { status: r.status, stdout: r.stdout, stderr: r.stderr };
    },
    isClaudeAlive: () => false,
    newSessionId: () => `s-${++id}`,
    log: m => logs.push(m),
  };
}

/** Many passes of the script (one takes about 5 ms), to show that nothing happens. */
const passes = () => new Promise(r => setTimeout(r, 150));
async function until(check: () => boolean) {
  const end = Date.now() + 4000;
  while (!check()) {
    if (Date.now() > end) throw new Error(`Zeit abgelaufen\n${logs.join('\n')}`);
    await new Promise(r => setTimeout(r, 5));
  }
}

async function withRunner(body: () => Promise<void>) {
  const runner = new KiRunner(kandownDir, 'auto', loadKiSettings(kandownDir, root), deps());
  let stop = false;
  const loop = runner.run(() => stop);
  try { await body(); } finally {
    stop = true;
    runner.stopRuns();
    await loop;
  }
}

function parallel(n: number) {
  writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({
    worktreeRoot: join(root, 'ki'), claudeProjectsDir: join(root, 'cp'), quellen: { claude: n }, max_parallel_sessions: n,
    repos: [{ key: 'kandown', path: '.', mainBranch: 'main', elements: '*' }],
  }));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ki-t168-'));
  kandownDir = join(root, 'projekt', '.kandown');
  mkdirSync(join(root, 'projekt', 'tasks'), { recursive: true });
  mkdirSync(kandownDir, { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: BOARD }));
  git(['init', '-q', '-b', 'main'], join(root, 'projekt'));
  git(['commit', '-q', '--allow-empty', '-m', 'start'], join(root, 'projekt'));
  runs = [];
  logs = [];
  clock = at('17:00');
});

afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe('29.12.2026: the limit ends at 19:40, the runs hang on', () => {
  it('both runs are ended and their own sessions go on', async () => {
    parallel(2);
    writeTask('t164', 'b1');
    writeTask('t14', 'b2');
    await withRunner(async () => {
      await until(() => runs.length === 2);
      for (const run of runs) run.emit(retry('19:40'));
      await until(() => ticket('t14').note === 'pausiert: Nutzungslimit bis 19:40');
      clock = at('19:39');
      await passes();
      // 📖 A moment for Claude Code to go on by itself.
      clock = at('19:41');
      await passes();
      expect(runs.map(r => r.stopped)).toEqual([false, false]);

      clock = at('19:47');
      for (const run of runs.slice(0, 2)) run.emit(retry('19:40'));
      await until(() => runs.length === 4);
      expect(runs.slice(0, 2).every(r => r.stopped)).toBe(true);
      const sessions = (list: FakeRun[]) => list.map(r => `${r.ticket} ${r.session}`).sort();
      expect(sessions(runs.slice(2))).toEqual(sessions(runs.slice(0, 2)));
      expect(runs.slice(2).every(r => r.resumed)).toBe(true);
      expect(ticket('t164')).toMatchObject({ status: 'In Progress', assignee: 'KI', note: 'läuft' });
      expect(logs.some(l => l.startsWith('t164: Nutzungslimit war bis 19:40'))).toBe(true);
    });
  });

  it('a run that goes on by itself in time is left alone', async () => {
    parallel(1);
    writeTask('t164', 'b1');
    await withRunner(async () => {
      await until(() => runs.length === 1);
      runs[0].emit(retry('19:40'));
      clock = at('19:40');
      runs[0].emit(answer);
      clock = at('20:30');
      await passes();
      expect(runs).toHaveLength(1);
      expect(runs[0].stopped).toBe(false);
    });
  });

  it('the ticket had already been moved: the move counts, no second run', async () => {
    parallel(1);
    writeTask('t164', 'b1');
    await withRunner(async () => {
      await until(() => runs.length === 1);
      moveTaskToColumnDetailed(kandownDir, 't164', 'Review');
      runs[0].emit(retry('19:40'));
      clock = at('19:47');
      await until(() => ticket('t164').assignee === 'Human');
      await passes();
      expect(ticket('t164')).toMatchObject({ status: 'Review', note: 'beendet: fertig → Review' });
      expect(runs).toHaveLength(1);
    });
  });
});

describe('no other ticket starts in the middle of the limit', () => {
  it('t14 waits while t164 is in the limit, and starts by itself once t164 goes on', async () => {
    parallel(2);
    writeTask('t164', 'b1');
    await withRunner(async () => {
      await until(() => runs.length === 1);
      runs[0].emit(retry('19:40'));
      clock = at('18:38');
      writeTask('t14', 'b2');
      await passes();
      expect(runs).toHaveLength(1);

      clock = at('19:40');
      runs[0].emit(answer);
      await until(() => runs.length === 2);
      expect(runs[1]).toMatchObject({ ticket: 't14', resumed: false });
      expect(runs[0].stopped).toBe(false);
    });
  });
});

describe('the limit comes again after going on', () => {
  it('with a new time: waits until then, then goes on again', async () => {
    parallel(1);
    writeTask('t164', 'b1');
    await withRunner(async () => {
      await until(() => runs.length === 1);
      runs[0].emit(retry('19:40'));
      clock = at('19:47');
      await until(() => runs.length === 2);
      runs[1].emit(retry('22:00'));
      clock = at('21:59');
      await passes();
      expect(runs).toHaveLength(2);
      clock = at('22:03');
      await until(() => runs.length === 3);
      expect(runs[2].session).toBe(runs[0].session);
    });
  });

  it('with the old time: one try at once, then only every 30 minutes', async () => {
    parallel(1);
    writeTask('t164', 'b1');
    await withRunner(async () => {
      await until(() => runs.length === 1);
      runs[0].emit(retry('19:40'));
      clock = at('19:47');
      await until(() => runs.length === 2);
      runs[1].emit(retry('19:40'));
      clock = at('19:50');
      await until(() => ticket('t164').note === 'pausiert: Nutzungslimit bis 20:20');
      clock = at('20:19');
      await passes();
      expect(runs).toHaveLength(2);
      clock = at('20:20');
      await until(() => runs.length === 3);

      // 📖 After a real answer the next limit is a new one: one try at once again.
      runs[2].emit(answer);
      runs[2].emit(retry('19:40'));
      clock = at('20:23');
      await until(() => runs.length === 4);
    });
  });

  it('Claude Code ends with a time that is over: no restarts in a row', async () => {
    parallel(1);
    writeTask('t164', 'b1');
    clock = at('19:47');
    const text = `Claude AI usage limit reached|${at('19:40').getTime() / 1000}`;
    const end = (run: FakeRun) => {
      run.emit({ type: 'assistant', message: { model: '<synthetic>', content: [{ type: 'text', text }] } });
      run.emit({ type: 'result', is_error: true, result: text });
      run.finish(1);
    };
    await withRunner(async () => {
      await until(() => runs.length === 1);
      end(runs[0]);
      await until(() => runs.length === 2);
      end(runs[1]);
      await until(() => ticket('t164').note === 'pausiert: Nutzungslimit bis 20:17');
      await passes();
      expect(runs).toHaveLength(2);
      clock = at('20:17');
      await until(() => runs.length === 3);
    });
  });
});
