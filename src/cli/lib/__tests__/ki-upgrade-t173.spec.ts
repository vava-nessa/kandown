/**
 * @file The script goes on with a newer version of itself (t173)
 * @description The runner with real board files and git and a stand-in for
 * Claude Code; the version on disk is set by the test. The restart itself
 * (same terminal, same process number) needs the built program.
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
import { restartArgs, Upgrade } from '../ki/upgrade';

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

let onDisk: string;
let starts: boolean;
let probes: number;
const upgrade = () => new Upgrade({
  running: '0.59.99',
  installed: () => onDisk,
  probe: () => { probes++; return starts ? onDisk : null; },
  canRestart: true,
  log: m => logs.push(m),
});

function start() {
  const runner = new KiRunner(kandownDir, 'auto', loadKiSettings(kandownDir, root), deps(), undefined, undefined, upgrade());
  let stop = false;
  const state = { result: undefined as string | null | undefined };
  const loop = runner.run(() => stop).then(r => { state.result = r; });
  return { state, end: async () => { stop = true; runner.stopRuns(); await loop; } };
}

function parallel(n: number) {
  writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({
    worktreeRoot: join(root, 'ki'), claudeProjectsDir: join(root, 'cp'), quellen: { claude: n }, max_parallel_sessions: n,
    repos: [{ key: 'kandown', path: '.', mainBranch: 'main', elements: '*' }],
  }));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ki-t173-'));
  kandownDir = join(root, 'projekt', '.kandown');
  mkdirSync(join(root, 'projekt', 'tasks'), { recursive: true });
  mkdirSync(kandownDir, { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: BOARD }));
  git(['init', '-q', '-b', 'main'], join(root, 'projekt'));
  git(['commit', '-q', '--allow-empty', '-m', 'start'], join(root, 'projekt'));
  runs = [];
  logs = [];
  onDisk = '0.59.99';
  starts = true;
  probes = 0;
  clock = at('17:00');
});

afterEach(() => { rmSync(root, { recursive: true, force: true }); });

/** The AI of a run is through: ticket to Review, run ends. */
function complete(run: FakeRun) {
  moveTaskToColumnDetailed(kandownDir, run.ticket, 'Review');
  run.finish(0);
}

describe('a newer version lies on the Mac (Q.1 A)', () => {
  it('no new ticket, both runs end by themselves, then it hands over', async () => {
    parallel(2);
    writeTask('t1', 'b1');
    writeTask('t2', 'b2');
    writeTask('t3', 'b3');
    const script = start();
    try {
      await until(() => runs.length === 2);
      onDisk = '0.59.100';
      await until(() => logs.some(l => l.includes('Neustart nach t1 und t2')));
      complete(runs[0]);
      await passes();
      expect(runs).toHaveLength(2);
      expect(script.state.result).toBeUndefined();
      expect(runs[1].stopped).toBe(false);
      complete(runs[1]);
      await until(() => script.state.result !== undefined);
      expect(script.state.result).toBe('0.59.100');
      expect(ticket('t2').status).toBe('Review');
      expect(ticket('t3').status).toBe('In Progress');
      expect(logs.filter(l => l.includes('liegt bereit'))).toHaveLength(1);
    } finally { await script.end(); }
  });

  it('with nothing to do it hands over at once', async () => {
    parallel(1);
    onDisk = '0.60.0';
    const script = start();
    await until(() => script.state.result === '0.60.0');
    await script.end();
  });

  it('waits for the end of the usage limit, which only this process knows', async () => {
    parallel(1);
    writeTask('t1', 'b1');
    const script = start();
    try {
      await until(() => runs.length === 1);
      runs[0].emit(retry('19:40'));
      runs[0].emit({ type: 'result', is_error: true, result: "You've hit your limit" });
      runs[0].finish(1);
      await until(() => /Nutzungslimit/.test(ticket('t1').note ?? ''));
      onDisk = '0.59.100';
      await passes();
      expect(script.state.result).toBeUndefined();
      clock = at('19:45');
      await until(() => script.state.result === '0.59.100');
      expect(runs).toHaveLength(1);
    } finally { await script.end(); }
  });

  it('the same or an older version changes nothing', async () => {
    parallel(1);
    onDisk = '0.59.98';
    const script = start();
    await passes();
    expect(script.state.result).toBeUndefined();
    expect(probes).toBe(0);
    await script.end();
    expect(script.state.result).toBeNull();
  });
});

describe('the new version does not start', () => {
  it('goes on with the old one, says it once, and hands over when it is repaired', async () => {
    parallel(1);
    starts = false;
    onDisk = '0.59.100';
    writeTask('t1', 'b1');
    const script = start();
    try {
      await until(() => runs.length === 1);
      complete(runs[0]);
      await passes();
      expect(script.state.result).toBeUndefined();
      expect(logs.filter(l => l.includes('lässt sich nicht starten'))).toHaveLength(1);
      starts = true;
      await until(() => script.state.result === '0.59.100');
    } finally { await script.end(); }
  });

  it('a program that still names the old version does not count (package.json without a build)', () => {
    const u = new Upgrade({ running: '1.0.0', installed: () => '1.0.1', probe: () => '1.0.0', canRestart: true, log: m => logs.push(m) });
    expect(u.pending()).toBeNull();
  });

  it('a Node version without the restart asks for one by hand', () => {
    const u = new Upgrade({ running: '1.0.0', installed: () => '1.0.1', probe: () => '1.0.1', canRestart: false, log: m => logs.push(m) });
    expect(u.pending()).toBeNull();
    expect(logs[0]).toContain('von Hand');
  });
});

describe('arguments of the restart', () => {
  it('keeps mode and folder, drops --ersetzen', () => {
    expect(restartArgs(['ki', '--modus', 'auto', '--ersetzen', '--path', 'x'])).toEqual(['--no-update-check', 'ki', '--modus', 'auto', '--path', 'x']);
    expect(restartArgs(['--no-update-check', 'ki', '--ersetzen', 'true', '--modus', 'alles'])).toEqual(['--no-update-check', 'ki', '--modus', 'alles']);
    expect(restartArgs(['ki', '--ersetzen=true', '--modus=auto'])).toEqual(['--no-update-check', 'ki', '--modus=auto']);
  });
});
