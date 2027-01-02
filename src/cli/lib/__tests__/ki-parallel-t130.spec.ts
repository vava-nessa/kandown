/**
 * @file Runs at the same time only when the tickets do not cross (t130)
 * @description The rule itself (crossingRun), the entry "max_parallel_sessions"
 * of ki.json (Q.1), the same repo in two worktrees (Q.3) and the VM for only
 * one run (Q.2), with real board files, real git and a stand-in for Claude Code.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { normalizeKandownConfig } from '../../../lib/config';
import { moveTaskToColumnDetailed } from '../board-reader';
import { KiRunner } from '../ki/control';
import { RunRegistry } from '../ki/run';
import { crossingRun } from '../ki/selection';
import { loadKiSettings } from '../ki/settings';
import { claudeProjectKey, type KiDeps, type KiTask } from '../ki/types';
import { VmBroker, type McpClient, type VmDeps } from '../ki/vm';

const BOARD = {
  columns: ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'],
  columnMeta: {
    Backlog: { role: 'backlog' }, Todo: { role: 'ready' }, 'In Progress': { role: 'active', aiWorks: true },
    Review: { role: 'review' }, Done: { role: 'terminal' },
  },
};

describe('do two tickets cross?', () => {
  const config = normalizeKandownConfig({ board: BOARD });
  const task = (id: string, dependsOn: string[] = [], status = 'In Progress', archived = false): KiTask =>
    ({ id, status, archived, elements: [], dependsOn });

  it('example of the ticket: t102 depends on t107 → waits; t129 is independent → may start', () => {
    const tasks = [task('t107'), task('t102', ['t107']), task('t129')];
    expect(crossingRun('t102', ['t107'], tasks, config)).toBe('t107');
    expect(crossingRun('t129', ['t107'], tasks, config)).toBeNull();
  });

  it('also the other way round: the running ticket depends on this one', () => {
    expect(crossingRun('t107', ['t102'], [task('t107'), task('t102', ['t107'])], config)).toBe('t102');
  });

  it('over several levels, also through a ticket in Done', () => {
    const tasks = [task('t1'), task('t2', ['t1'], 'Done'), task('t3', ['t2'], 'Todo'), task('t4', ['t3'])];
    expect(crossingRun('t4', ['t1'], tasks, config)).toBe('t1');
    expect(crossingRun('t1', ['t4'], tasks, config)).toBe('t4');
  });

  it('a shared dependency counts while it is unfinished, not in Done, archived or unknown', () => {
    const both = (dep?: KiTask) => [task('t1', ['t9']), task('t2', ['t9']), ...(dep ? [dep] : [])];
    expect(crossingRun('t2', ['t1'], both(task('t9', [], 'Todo')), config)).toBe('t1');
    expect(crossingRun('t2', ['t1'], both(task('t9', [], 'Done')), config)).toBeNull();
    expect(crossingRun('t2', ['t1'], both(task('t9', [], 'Todo', true)), config)).toBeNull();
    expect(crossingRun('t2', ['t1'], both(), config)).toBeNull();
  });

  it('a merge run that has just moved its ticket to Done still counts', () => {
    expect(crossingRun('t2', ['t1'], [task('t1', [], 'Done'), task('t2', ['t1'])], config)).toBe('t1');
  });

  it('checks every running ticket and ends in a circle of dependencies', () => {
    const tasks = [task('t1'), task('t2', ['t3']), task('t3', ['t2']), task('t4', ['t2'])];
    expect(crossingRun('t4', ['t1', 't3'], tasks, config)).toBe('t3');
    expect(crossingRun('t1', ['t2'], tasks, config)).toBeNull();
  });
});

let root: string;
let board: string;
let kandownDir: string;

const git = (args: string[], cwd: string) =>
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });

function writeKi(value: Record<string, unknown>) {
  writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({
    worktreeRoot: join(root, 'ki'), claudeProjectsDir: join(root, 'cp'),
    repos: [{ key: 'kandown', path: '.', mainBranch: 'main', elements: '*' }], ...value,
  }));
}

function writeTask(id: string, rank: string, dependsOn: string[] = [], status = 'In Progress') {
  const deps = dependsOn.length ? `depends_on: [${dependsOn.join(', ')}]\n` : '';
  writeFileSync(join(board, 'tasks', `${id}.md`), `---\nid: ${id}\ntitle: T\nstatus: ${status}\nrank: ${rank}\n${deps}---\n\nText\n`);
}

interface Held { ticket: string; cwd: string; finish(code: number): void }

function heldDeps(runs: Held[], logs: string[], alive: number[] = []): KiDeps {
  let pid = 500;
  return {
    now: () => new Date('2026-12-23T10:00:00'),
    sleep: ms => new Promise(r => setTimeout(r, Math.min(ms, 5))),
    spawnClaude(args, cwd) {
      let finish: (code: number) => void = () => {};
      const done = new Promise<number | null>(r => { finish = r; });
      runs.push({ ticket: args[args.indexOf('-p') + 1].match(/Ticket (t\d+)/)?.[1] ?? '?', cwd, finish });
      return { pid: ++pid, stop: () => finish(143), done };
    },
    git: (args, cwd) => {
      const r = git(args, cwd);
      return { status: r.status, stdout: r.stdout, stderr: r.stderr };
    },
    isClaudeAlive: p => alive.includes(p),
    newSessionId: () => `s-${runs.length}`,
    log: m => logs.push(m),
  };
}

const pause = () => new Promise(r => setTimeout(r, 60));
async function until(check: () => boolean) {
  const end = Date.now() + 3000;
  while (!check()) {
    if (Date.now() > end) throw new Error('Zeit abgelaufen');
    await new Promise(r => setTimeout(r, 5));
  }
}

/** Runs the script while `body` checks it, then ends it. */
async function withRunner(deps: KiDeps, body: (runner: KiRunner) => Promise<void>, vm?: VmDeps) {
  const runner = new KiRunner(kandownDir, 'auto', loadKiSettings(kandownDir, root), deps, vm);
  let stop = false;
  const loop = runner.run(() => stop);
  try { await body(runner); } finally {
    stop = true;
    runner.stopRuns();
    await loop;
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ki-t130-'));
  board = join(root, 'projekt');
  kandownDir = join(board, '.kandown');
  mkdirSync(join(board, 'tasks'), { recursive: true });
  mkdirSync(kandownDir, { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: BOARD }));
  git(['init', '-q', '-b', 'main'], board);
  git(['commit', '-q', '--allow-empty', '-m', 'start'], board);
});

afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe('"max_parallel_sessions" in ki.json (Q.1)', () => {
  it('missing or not a whole number from 1: one run; it wins over the number in "quellen"', () => {
    const load = (value: Record<string, unknown>) => {
      writeKi(value);
      return new KiRunner(kandownDir, 'auto', loadKiSettings(kandownDir, root), heldDeps([], []));
    };
    expect(load({}).maxParallel).toBe(1);
    for (const bad of [0, -1, 1.5, '2', null]) expect(load({ max_parallel_sessions: bad }).maxParallel, String(bad)).toBe(1);
    const two = load({ max_parallel_sessions: 2, quellen: { claude: 1 } });
    expect(two.maxParallel).toBe(2);
    expect(two.sources).toEqual({ claude: 2 });
    expect(load({ max_parallel_sessions: 2, quellen: { claude: 0 } }).sources).toEqual({ claude: 0 });
  });
});

describe('the script', () => {
  it('t107 runs: t129 starts next to it in the same repo (Q.3), t102 waits until t107 has ended', async () => {
    writeKi({ max_parallel_sessions: 2 });
    writeTask('t107', 'a1');
    writeTask('t102', 'a2', ['t107']);
    writeTask('t129', 'a3');
    const runs: Held[] = [];
    const logs: string[] = [];
    await withRunner(heldDeps(runs, logs), async () => {
      await until(() => runs.length === 2);
      expect(runs.map(r => r.ticket)).toEqual(['t107', 't129']);
      expect(runs.map(r => r.cwd)).toEqual([join(root, 'ki', 'kandown-t107'), join(root, 'ki', 'kandown-t129')]);
      expect(runs.map(r => git(['branch', '--show-current'], r.cwd).stdout.trim())).toEqual(['t107', 't129']);

      // The place of t129 is free again, t107 still runs: t102 goes on waiting, said only once.
      moveTaskToColumnDetailed(kandownDir, 't129', 'Review');
      runs[1].finish(0);
      await pause();
      expect(runs).toHaveLength(2);
      expect(logs.filter(l => l.startsWith('t102: wartet'))).toEqual([
        't102: wartet, bis der Lauf von t107 fertig ist (die Tickets oder ihre Abhängigkeiten kreuzen sich)',
      ]);

      moveTaskToColumnDetailed(kandownDir, 't107', 'Review');
      runs[0].finish(0);
      await until(() => runs.length === 3);
      expect(runs[2].ticket).toBe('t102');
    });
  });

  it('never more runs than allowed, without the entry one', async () => {
    for (const [value, count] of [[{}, 1], [{ max_parallel_sessions: 2 }, 2]] as const) {
      writeKi(value);
      for (const n of [1, 2, 3]) writeTask(`t${n}`, `a${n}`);
      const runs: Held[] = [];
      await withRunner(heldDeps(runs, []), async () => {
        await until(() => runs.length === count);
        await pause();
        expect(runs).toHaveLength(count);
      });
    }
  });

  it('a run left over from a crashed script counts: for the number and for the crossing', async () => {
    writeKi({ max_parallel_sessions: 2 });
    writeTask('t1', 'a1');
    writeTask('t2', 'a2', ['t1']);
    writeTask('t3', 'a3');
    writeTask('t4', 'a4');
    new RunRegistry(loadKiSettings(kandownDir, root).stateDir, claudeProjectKey(board))
      .write({ pid: 99, ticket: 't1', sessionId: 'alt', kandownDir, started: '2026-12-23T09:00:00.000Z' });
    const runs: Held[] = [];
    await withRunner(heldDeps(runs, [], [99]), async () => {
      await until(() => runs.length === 1);
      await pause();
      expect(runs.map(r => r.ticket)).toEqual(['t3']);
    });
  });

  it('only one run has the VM (Q.2): the second one is refused, waits, and goes on once the VM is free', async () => {
    writeKi({ max_parallel_sessions: 2, vm: { name: 'beatcut' } });
    writeFileSync(join(board, '.mcp.json'), JSON.stringify({ mcpServers: { 'beatcut-vm': { command: 'sh' } } }));
    writeTask('t1', 'a1');
    writeTask('t2', 'a2');
    let vmOn = false;
    const vmDeps: VmDeps = {
      now: () => new Date('2026-12-23T10:00:00'), log: () => {},
      startVm: () => { vmOn = true; }, stopVm: () => { vmOn = false; }, isVmRunning: () => vmOn, runningCount: () => vmOn ? 1 : 0,
      connect: async () => vmOn
        ? { request: async (m: string) => m === 'tools/list' ? { tools: [{ name: 'Bash' }] } : { content: [] }, notify: () => {}, close: () => {}, alive: () => true } as McpClient
        : null,
      isProcessAlive: () => true, sleep: async () => {},
    };
    const runs: Held[] = [];
    await withRunner(heldDeps(runs, []), async runner => {
      await until(() => runs.length === 2);
      const call = async (ticket: string, pid: number) => {
        const broker = new VmBroker(runner.settings.vm!, runner.settings.stateDir,
          { ticket, sessionId: ticket, projectRoot: board, worktreeRoot: join(root, 'ki'), pid }, vmDeps, () => {});
        return JSON.stringify(await broker.handle({ id: 1, method: 'tools/call', params: { name: 'Bash' } }));
      };
      expect(await call('t1', 11)).not.toContain('VM belegt');
      expect(await call('t2', 12)).toContain('VM belegt durch t1');
      runs[1].finish(0);
      await pause();
      expect(runs).toHaveLength(2);
      expect(runner.runs().map(r => r.ticket)).toEqual(['t1']);

      moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
      runs[0].finish(0);
      await until(() => runs.length === 3);
      expect(runs[2].ticket).toBe('t2');
      expect(await call('t2', 13)).not.toContain('VM belegt');
    }, vmDeps);
  });
});
