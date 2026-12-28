/**
 * @file Clean-up after the runs of `kandown ki` (t123)
 * @description Real git (worktrees, branches) and real board files. The VM is a
 * temp folder in place of its home folder: the script's shell commands really
 * run there, so the tests see what is deleted and what stays.
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { moveTaskToColumnDetailed } from '../board-reader';
import { KiRunner } from '../ki/control';
import type { KiSettings } from '../ki/settings';
import { claudeProjectKey, type KiDeps } from '../ki/types';
import { vmJunk, type VmDeps } from '../ki/vm';

const DONE = '## Questions\n\n- [x] Q.1: Frage?\n\n## Subtasks\n\n- [x] gebaut\n';
const OPEN = DONE.replace('- [x] gebaut', '- [ ] gebaut');

let root: string;
let board: string;
let kandownDir: string;
let logs: string[];
/** Runs before a git command; a result replaces the real one. */
let onGit: (args: string[]) => { status: number; stdout: string; stderr: string } | null;

function git(args: string[], cwd: string) {
  return spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
}
const folder = (id: string) => join(root, 'ki', `app-${id}`);
const hasBranch = (id: string) => git(['rev-parse', '--verify', '--quiet', `refs/heads/${id}`], board).status === 0;

function writeTask(id: string, status: string, body = DONE, extra = '') {
  writeFileSync(join(board, 'tasks', `${id}.md`), `---\nid: ${id}\ntitle: Ticket ${id}\nstatus: ${status}\n${extra}---\n\n${body}`);
}

/** Worktree with one commit; `merged` brings it into main. */
function worktree(id: string, merged: boolean) {
  git(['worktree', 'add', '-q', '-b', id, folder(id), 'main'], board);
  writeFileSync(join(folder(id), `${id}.txt`), id);
  git(['add', `${id}.txt`], folder(id));
  git(['commit', '-q', '-m', id], folder(id));
  if (merged) expect(git(['merge', '-q', '--no-ff', '--no-edit', id], board).status).toBe(0);
}

class FakeVm {
  home = join(root, 'vm');
  running = true;
  stops = 0;
  clock = new Date('2026-12-23T10:00:00').getTime();
  /** Files in the VM at the moment it was shut down. */
  atStop: string[] = [];
  put(...names: string[]) {
    for (const name of names) { mkdirSync(join(this.home, name), { recursive: true }); writeFileSync(join(this.home, name, 'x'), 'x'); }
  }
  has(name: string) { return existsSync(join(this.home, name)); }
  deps(): VmDeps {
    return {
      now: () => new Date(this.clock),
      log: m => { logs.push(m); },
      startVm: () => { this.running = true; },
      stopVm: () => { this.stops++; this.running = false; this.atStop = readdirSync(this.home); },
      isVmRunning: () => this.running,
      connect: async () => this.running ? {
        request: async (_method, params) => {
          const { command } = (params as { arguments: { command: string } }).arguments;
          const r = spawnSync('sh', ['-c', command], { encoding: 'utf8', env: { ...process.env, HOME: this.home } });
          return { content: [{ type: 'text', text: JSON.stringify({ stdout: r.stdout.trimEnd(), stderr: r.stderr }) }] };
        },
        notify: () => {}, close: () => {}, alive: () => true,
      } : null,
      isProcessAlive: () => true,
      sleep: async () => {},
    };
  }
}

const state = (name: string) => join(root, 'ki', '.laeufe', name);
function takeVm(ticket: string) {
  writeFileSync(state('vm-beatcut.json'), JSON.stringify({ ticket, sessionId: 's', project: claudeProjectKey(board), pid: 1, since: 'x', ready: true }));
}

function runner(behaviour: () => void = () => {}, vm?: FakeVm): KiRunner {
  const settings: KiSettings = {
    worktreeRoot: join(root, 'ki'), stateDir: join(root, 'ki', '.laeufe'),
    repos: [{ key: 'app', path: board, mainBranch: 'main', elements: '*' }],
    eurLimit: 2, pollSeconds: 60, claudeProjectsDir: join(root, 'claude'), mcpServer: 'kandown',
    model: 'claude-opus-5-6', effort: 'high', sources: { claude: 1 },
    ...(vm ? { vm: { name: 'beatcut', server: 'beatcut-vm', dirs: [], idleMinutes: 10, checkSeconds: 60 } } : {}),
  };
  const deps: KiDeps = {
    now: () => new Date('2026-12-23T10:00:00'),
    sleep: async () => {},
    spawnClaude() { behaviour(); return { pid: 1000, stop: () => {}, done: Promise.resolve(0) }; },
    git: (args, cwd) => onGit(args) ?? git(args, cwd),
    isClaudeAlive: () => false,
    newSessionId: () => 's1',
    log: m => { logs.push(m); },
  };
  return new KiRunner(kandownDir, 'auto', settings, deps, vm?.deps());
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ki-t123-')));
  board = join(root, 'projekt');
  kandownDir = join(board, '.kandown');
  logs = [];
  onGit = () => null;
  mkdirSync(join(board, 'tasks'), { recursive: true });
  mkdirSync(kandownDir, { recursive: true });
  mkdirSync(join(root, 'ki', '.laeufe'), { recursive: true });
  writeFileSync(join(board, '.mcp.json'), JSON.stringify({ mcpServers: { 'beatcut-vm': { command: 'sh' } } }));
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: {
    columns: ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'],
    columnMeta: { Backlog: { role: 'backlog' }, Todo: { role: 'ready' }, 'In Progress': { role: 'active', aiWorks: true }, Review: { role: 'review', aiWorks: true }, Done: { role: 'terminal' } },
  } }));
  git(['init', '-q', '-b', 'main'], board);
  git(['commit', '-q', '--allow-empty', '-m', 'start'], board);
});

afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe('folder and branch of a finished ticket', () => {
  it('Finder and Xcode leftovers do not keep the folder, even when the ticket branch has no .gitignore', async () => {
    worktree('t1', true);
    writeFileSync(join(board, '.gitignore'), 'xcuserdata/\nlog.txt\n');
    git(['add', '.gitignore'], board);
    git(['commit', '-q', '-m', 'ignore'], board);
    writeFileSync(join(folder('t1'), '.DS_Store'), 'x');
    writeFileSync(join(folder('t1'), 'log.txt'), 'x');
    mkdirSync(join(folder('t1'), '.vm-austausch'));
    writeFileSync(join(folder('t1'), '.vm-austausch', 'foto.jpg'), 'x');
    mkdirSync(join(folder('t1'), 'App', 'xcuserdata'), { recursive: true });
    writeFileSync(join(folder('t1'), 'App', 'xcuserdata', 'a'), 'x');
    writeTask('t1', 'Done');
    await runner().step();
    expect(existsSync(folder('t1'))).toBe(false);
    expect(hasBranch('t1')).toBe(false);
  });

  it('git stops half way (new .DS_Store): the rest goes too, also one left by an earlier version', async () => {
    worktree('t1', true);
    worktree('t2', true);
    // t2: as found on 23.12.2026, git has forgotten the worktree, the files are still there.
    rmSync(join(board, '.git', 'worktrees', 'app-t2'), { recursive: true });
    onGit = args => {
      if (args[0] !== 'worktree' || args[1] !== 'remove') return null;
      rmSync(join(board, '.git', 'worktrees', 'app-t1'), { recursive: true });
      return { status: 255, stdout: '', stderr: "failed to delete: Directory not empty" };
    };
    writeTask('t1', 'Done');
    writeTask('t2', 'Done');
    await runner().step();
    for (const id of ['t1', 't2']) {
      expect(existsSync(folder(id))).toBe(false);
      expect(hasBranch(id)).toBe(false);
    }
  });

  it('a ticket that comes back gets a working folder; the half deleted one is set aside', async () => {
    worktree('t1', true);
    rmSync(join(board, '.git', 'worktrees', 'app-t1'), { recursive: true });
    writeTask('t1', 'In Progress', OPEN);
    expect(await runner(() => {
      expect(git(['rev-parse', '--abbrev-ref', 'HEAD'], folder('t1')).stdout.trim()).toBe('t1');
      moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
    }).step()).toBe('review');
    expect(readdirSync(join(root, 'ki')).some(name => name.startsWith('app-t1-rest-'))).toBe(true);
  });

  it('the folder the script itself runs from stays; it goes once the script runs from elsewhere', async () => {
    worktree('t1', true);
    writeTask('t1', 'Done');
    const before = process.argv[1];
    try {
      process.argv[1] = join(folder('t1'), 't1.txt');
      const r = runner();
      await r.step();
      await r.step();
      expect(existsSync(join(folder('t1'), 't1.txt')) && hasBranch('t1')).toBe(true);
      expect(logs.filter(l => l.includes('das Skript läuft gerade aus diesem Ordner'))).toHaveLength(1);
      // Half deleted by an older version: the program file is gone already.
      process.argv[1] = join(folder('t1'), 'bin', 'weg.js');
      await runner().step();
      expect(existsSync(folder('t1'))).toBe(true);
    } finally { process.argv[1] = before; }
    await runner().step();
    expect(existsSync(folder('t1'))).toBe(false);
  });

  it('real changes keep folder and branch; the message names the file and comes once', async () => {
    worktree('t1', true);
    writeFileSync(join(folder('t1'), 'idee.md'), 'x');
    worktree('t2', true);
    writeFileSync(join(folder('t2'), 't2.txt'), 'geändert');
    writeTask('t1', 'Done');
    writeTask('t2', 'Done');
    const r = runner();
    await r.step();
    await r.step();
    expect(logs.filter(l => l.startsWith('t1:'))).toEqual([`t1: Ordner ${folder('t1')} bleibt, nicht committet: idee.md`]);
    expect(logs.filter(l => l.startsWith('t2:'))).toEqual([`t2: Ordner ${folder('t2')} bleibt, nicht committet: t2.txt`]);
    expect(existsSync(folder('t1')) && existsSync(folder('t2')) && hasBranch('t1') && hasBranch('t2')).toBe(true);
  });

  it('not merged, or a DOD open, or not in Done: everything stays', async () => {
    worktree('t1', false);
    worktree('t2', true);
    worktree('t3', true);
    writeTask('t1', 'Done');
    writeTask('t2', 'Done', OPEN);
    writeTask('t3', 'Todo');
    const r = runner();
    await r.step();
    await r.step();
    for (const id of ['t1', 't2', 't3']) expect(existsSync(folder(id)) && hasBranch(id)).toBe(true);
    expect(logs.filter(l => l.includes('noch nicht im Hauptzweig'))).toHaveLength(1);
    expect(logs.filter(l => l.includes('DODs oder Fragen offen'))).toHaveLength(1);
  });

  it('a merged branch without a folder goes too; archived and Backlog lose only the folder', async () => {
    git(['branch', 't1'], board);
    worktree('t2', false);
    worktree('t3', false);
    writeTask('t1', 'Done');
    writeTask('t2', 'Done', DONE, 'archived: true\n');
    writeTask('t3', 'Backlog');
    await runner().step();
    expect(hasBranch('t1')).toBe(false);
    for (const id of ['t2', 't3']) {
      expect(existsSync(folder(id))).toBe(false);
      expect(hasBranch(id)).toBe(true);
    }
  });
});

describe('files of a ticket in the VM', () => {
  it('finds a ticket by its whole number, also with letters behind it', () => {
    const done = (id: string) => id === 't11' || id === 't5';
    expect(vmJunk(['./t11.sh', './DD-beatcut-t11', 'arbeit/t11', 'R/t11-ui.xcresult', './wache-t11-bau.puls', './t119', './xt11', './t5-t11', './t5-t119', './kd', './lauf.sh', './takt2.txt', './wache-t11a.log', './wache-t119a.log'], done))
      .toEqual(['./t11.sh', './DD-beatcut-t11', 'arbeit/t11', 'R/t11-ui.xcresult', './wache-t11-bau.puls', './t5-t11', './wache-t11a.log']);
  });

  const TOOLS = ['lauf.sh', 'wache.sh', 'probe', 'kd', 'nodejs', '.local', 'R/alt.xcresult'];

  it('merge run to Done: junk of the ticket away, tools and open tickets stay, VM shut down', async () => {
    const vm = new FakeVm();
    vm.put(...TOOLS, 'arbeit/t1/DD', 'R/t1.xcresult', "t1 it's.png", 'arbeit/t2', 'wache-t2.log');
    writeFileSync(state('vm-beatcut-gestartet-von-skript.json'), '{}');
    writeTask('t1', 'Review');
    writeTask('t2', 'Todo', OPEN);
    const r = runner(() => { takeVm('t1'); moveTaskToColumnDetailed(kandownDir, 't1', 'Done'); }, vm);
    expect(await r.step()).toBe('moved');
    for (const name of ['arbeit/t1', 'R/t1.xcresult', "t1 it's.png"]) expect(vm.has(name)).toBe(false);
    for (const name of [...TOOLS, 'arbeit/t2', 'wache-t2.log']) expect(vm.has(name)).toBe(true);
    expect(vm.stops).toBe(1);
    expect(vm.atStop).toContain('lauf.sh');
    expect(existsSync(state('vm-beatcut.json'))).toBe(false);
    expect(logs.some(l => /aufgeräumt: .*arbeit\/t1.* GB frei/.test(l))).toBe(true);
  });

  it('run ends in Review: its files stay for the next round, the VM is shut down', async () => {
    const vm = new FakeVm();
    vm.put('arbeit/t1');
    writeFileSync(state('vm-beatcut-gestartet-von-skript.json'), '{}');
    writeTask('t1', 'In Progress', OPEN);
    const r = runner(() => { takeVm('t1'); moveTaskToColumnDetailed(kandownDir, 't1', 'Review'); }, vm);
    expect(await r.step()).toBe('review');
    expect(vm.has('arbeit/t1')).toBe(true);
    expect(vm.stops).toBe(1);
  });

  it('a VM the user started, or one of another run, is neither tidied nor shut down', async () => {
    const vm = new FakeVm();
    vm.put('arbeit/t1');
    writeTask('t1', 'Done');
    const r = runner(() => {}, vm);
    await r.closeVm();
    writeFileSync(state('vm-beatcut-gestartet-von-skript.json'), '{}');
    takeVm('t9');
    await r.stopVmAtExit();
    expect(vm.has('arbeit/t1')).toBe(true);
    expect(vm.stops).toBe(0);
  });

  it('a run that has the VM: leftovers of finished tickets go at its start, its own stay', async () => {
    const vm = new FakeVm();
    vm.put('arbeit/t1', 'arbeit/t2');
    writeFileSync(state('vm-beatcut-gestartet-von-skript.json'), '{}');
    writeTask('t1', 'Done');
    writeTask('t2', 'In Progress', OPEN);
    let release = () => {};
    const held = new Promise<number>(done => { release = () => done(0); });
    const r = runner(() => {}, vm);
    r.deps.spawnClaude = () => { takeVm('t2'); return { pid: 1, stop: () => {}, done: held }; };
    const step = r.step();
    await new Promise(done => setTimeout(done, 200));
    await r.vmTick();
    expect(vm.has('arbeit/t1')).toBe(false);
    expect(vm.has('arbeit/t2')).toBe(true);
    expect(vm.stops).toBe(0);
    release();
    await step;
  });

  it('the script ends: the VM it started is shut down', async () => {
    const vm = new FakeVm();
    vm.put('kd');
    writeFileSync(state('vm-beatcut-gestartet-von-skript.json'), '{}');
    await runner(() => {}, vm).stopVmAtExit();
    expect(vm.stops).toBe(1);
  });
});
