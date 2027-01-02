/**
 * @file Done and archived tickets take no space, the VM does not fill up (t159)
 * @description Real git with a bare repo in place of GitHub (pull requests are
 * its refs/pull/<n>/head) and real board files. The VM is a temp folder in
 * place of its home folder; only its free space (`df`) is made up.
 */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KiRunner } from '../ki/control';
import type { KiSettings } from '../ki/settings';
import { claudeProjectKey, type KiDeps } from '../ki/types';
import { buildFolders, type VmDeps } from '../ki/vm';

const BODY = '## Subtasks\n\n- [x] gebaut\n';
let root: string;
let board: string;
let hub: string;
let logs: string[];
/** Commands to GitHub fail. */
let offline: boolean;

function git(args: string[], cwd = board) {
  return spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
}
const sha = (ref: string, cwd = board) => git(['rev-parse', '--verify', '--quiet', ref], cwd).stdout.trim();
const folder = (id: string) => join(root, 'ki', `app-${id}`);
const onMac = (id: string) => [existsSync(folder(id)), sha(`refs/heads/${id}`) !== ''];
const ticket = (id: string) => readFileSync(join(board, 'tasks', `${id}.md`), 'utf8');

function writeTask(id: string, status: string, extra = '', body = BODY) {
  writeFileSync(join(board, 'tasks', `${id}.md`), `---\nid: ${id}\ntitle: Ticket ${id}\nstatus: ${status}\n${extra}---\n\n${body}`);
}
function commit(cwd: string, file: string, text: string, message: string) {
  writeFileSync(join(cwd, file), text);
  git(['add', file], cwd);
  expect(git(['commit', '-q', '-m', message], cwd).status).toBe(0);
}
/** Ticket folder with one commit, not merged. */
function worktree(id: string) {
  git(['worktree', 'add', '-q', '-b', id, folder(id), 'main']);
  commit(folder(id), `${id}.txt`, 'x\n', `${id}: gebaut`);
}

class FakeVm {
  home = join(root, 'vm');
  stops = 0;
  constructor(readonly freeGb: number) {}
  build(...names: string[]) {
    for (const name of names) { mkdirSync(join(this.home, name, 'ModuleCache.noindex'), { recursive: true }); mkdirSync(join(this.home, name, 'Build')); }
  }
  put(...names: string[]) {
    for (const name of names) { mkdirSync(join(this.home, name, '..'), { recursive: true }); writeFileSync(join(this.home, name), 'x'); }
  }
  has(name: string) { return existsSync(join(this.home, name)); }
  deps(): VmDeps {
    const bin = join(root, 'bin');
    mkdirSync(bin, { recursive: true });
    writeFileSync(join(bin, 'df'), `#!/bin/sh\necho "/dev/disk 1 1 ${Math.round(this.freeGb * 1024 ** 2)} 1%"\n`);
    chmodSync(join(bin, 'df'), 0o755);
    let running = true;
    return {
      now: () => new Date('2026-12-29T10:00:00'),
      log: m => { logs.push(m); },
      startVm: () => {},
      stopVm: () => { this.stops++; running = false; },
      isVmRunning: () => running, runningCount: () => running ? 1 : 0,
      connect: async () => ({
        request: async (_method, params) => {
          const { command } = (params as { arguments: { command: string } }).arguments;
          const r = spawnSync('sh', ['-c', command], { encoding: 'utf8', env: { ...process.env, HOME: this.home, PATH: `${bin}${delimiter}${process.env.PATH}` } });
          return { content: [{ type: 'text', text: JSON.stringify({ stdout: r.stdout.trimEnd(), stderr: r.stderr }) }] };
        },
        notify: () => {}, close: () => {}, alive: () => true,
      }),
      isProcessAlive: () => true,
      sleep: async () => {},
    };
  }
}

function runner(vm?: FakeVm, extra: Partial<KiDeps> = {}): KiRunner {
  const settings: KiSettings = {
    worktreeRoot: join(root, 'ki'), stateDir: join(root, 'ki', '.laeufe'),
    repos: [{ key: 'app', path: board, mainBranch: 'main', elements: '*' }],
    eurLimit: 2, pollSeconds: 60, claudeProjectsDir: join(root, 'claude'), mcpServer: 'kandown',
    model: 'claude-opus-5-6', effort: 'high', sources: { claude: 1 },
    ...(vm ? { vm: { name: 'beatcut', server: 'beatcut-vm', dirs: [], idleMinutes: 10, checkSeconds: 60 } } : {}),
  };
  if (vm) writeFileSync(join(root, 'ki', '.laeufe', 'vm-beatcut-gestartet-von-skript.json'), '{}');
  return new KiRunner(join(board, '.kandown'), 'auto', settings, {
    now: () => new Date('2026-12-29T10:00:00'),
    sleep: async () => {},
    spawnClaude: () => ({ pid: 1000, stop: () => {}, done: Promise.resolve(0) }),
    git,
    gitRemote: async (args, cwd) => offline ? { status: 128, stdout: '', stderr: 'fatal: offline' } : git(args, cwd),
    isClaudeAlive: () => false,
    newSessionId: () => 's1',
    log: m => { logs.push(m); },
    ...extra,
  }, vm?.deps());
}

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'ki-t159-')));
  board = join(root, 'projekt');
  hub = join(root, 'hub.git');
  logs = [];
  offline = false;
  mkdirSync(join(board, 'tasks', 'archive'), { recursive: true });
  mkdirSync(join(board, '.kandown'), { recursive: true });
  mkdirSync(join(root, 'ki', '.laeufe'), { recursive: true });
  writeFileSync(join(board, '.mcp.json'), JSON.stringify({ mcpServers: { 'beatcut-vm': { command: 'sh' } } }));
  writeFileSync(join(board, '.kandown', 'kandown.json'), JSON.stringify({ board: {
    columns: ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'],
    columnMeta: { Backlog: { role: 'backlog' }, Todo: { role: 'ready' }, 'In Progress': { role: 'active', aiWorks: true }, Review: { role: 'review' }, Done: { role: 'terminal' } },
  } }));
  git(['init', '-q', '-b', 'main']);
  git(['commit', '-q', '--allow-empty', '-m', 'start']);
  git(['init', '-q', '--bare', '-b', 'main', hub]);
  git(['remote', 'add', 'origin', hub]);
  git(['push', '-q', '-u', 'origin', 'main']);
});

afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe('archived with code that is not merged (like t155)', () => {
  it('commits and uploads it, then folder, branch and files in the VM are gone', async () => {
    worktree('t1');
    writeFileSync(join(folder('t1'), 'offen.txt'), 'neu\n');
    writeFileSync(join(folder('t1'), '.DS_Store'), 'x');
    writeTask('t1', 'Todo', 'archived: true\n');
    renameSync(join(board, 'tasks', 't1.md'), join(board, 'tasks', 'archive', 't1.md'));
    const vm = new FakeVm(50);
    vm.put('arbeit/t1/1.png', 'lauf.sh');
    await runner(vm).closeVm('beatcut');
    expect(onMac('t1')).toEqual([false, false]);
    expect(git(['ls-tree', '--name-only', 't1'], hub).stdout.split('\n').filter(Boolean)).toEqual(['offen.txt', 't1.txt']);
    expect(vm.has('arbeit/t1')).toBe(false);
    expect(vm.has('lauf.sh')).toBe(true);
  });

  it('upload not possible: nothing is deleted, on the Mac and in the VM', async () => {
    worktree('t1');
    writeTask('t1', 'Done', 'archived: true\n');
    offline = true;
    const vm = new FakeVm(50);
    vm.put('arbeit/t1/1.png');
    const r = runner(vm);
    await r.step();
    await r.closeVm('beatcut');
    expect(onMac('t1')).toEqual([true, true]);
    expect(vm.has('arbeit/t1/1.png')).toBe(true);
    expect(logs.filter(l => l.includes('nichts gelöscht'))).toHaveLength(1);
  });

  it('the branch on GitHub has another history: own branch instead of force, noted in the ticket', async () => {
    worktree('t1');
    git(['push', '-q', 'origin', 't1']);
    const before = sha('t1', hub);
    git(['commit', '-q', '--amend', '-m', 't1: umgeschrieben'], folder('t1'));
    const tip = sha('t1');
    writeTask('t1', 'Done', 'archived: true\n');
    await runner().step();
    expect(sha('t1', hub)).toBe(before);
    expect(sha(`t1-sicherung-${tip.slice(0, 7)}`, hub)).toBe(tip);
    expect(ticket('t1')).toContain(`t1-sicherung-${tip.slice(0, 7)}`);
    expect(onMac('t1')).toEqual([false, false]);
  });

  it('a file with the last name of the user is not uploaded, everything stays', async () => {
    worktree('t1');
    writeFileSync(join(folder('t1'), 'log.md'), 'von Max Mustermann\n');
    writeTask('t1', 'Done', 'archived: true\n');
    await runner(undefined, { lastName: 'Mustermann' }).step();
    expect(onMac('t1')).toEqual([true, true]);
    expect(sha('t1', hub)).toBe('');
    expect(logs.some(l => l.includes('Nachname steht in log.md'))).toBe(true);
  });

  it('stopped in the middle of a rebase: both states are on GitHub', async () => {
    worktree('t1');
    commit(board, 't1.txt', 'anders\n', 'main');
    expect(git(['rebase', 'main'], folder('t1')).status).not.toBe(0);
    const tip = sha('t1');
    writeTask('t1', 'Done', 'archived: true\n');
    await runner().step();
    expect(sha('t1', hub)).toBe(tip);
    expect(git(['for-each-ref', '--format=%(refname:short)'], hub).stdout).toContain('t1-sicherung-');
    expect(onMac('t1')).toEqual([false, false]);
  });

  it('taken out of the archive again: the work continues from the state on GitHub', async () => {
    worktree('t1');
    writeTask('t1', 'Done', 'archived: true\n');
    await runner().step();
    expect(onMac('t1')).toEqual([false, false]);
    writeTask('t1', 'In Progress', '', '## Subtasks\n\n- [ ] gebaut\n');
    await runner().step();
    expect(existsSync(join(folder('t1'), 't1.txt'))).toBe(true);
  });
});

describe('Done without its code in the main branch (like t141)', () => {
  it('comment and back to Todo, to the user; nothing deleted, said once', async () => {
    worktree('t1');
    git(['push', '-q', 'origin', 't1']);
    writeTask('t1', 'Done');
    const r = runner();
    await r.step();
    await r.step();
    expect(ticket('t1')).toMatch(/^status: Todo$/m);
    expect(ticket('t1')).toMatch(/^assignee: Human$/m);
    expect(ticket('t1')).toContain(`Commit ${sha('t1').slice(0, 7)}`);
    expect(ticket('t1').match(/Zurück nach/g)).toHaveLength(1);
    expect(onMac('t1')).toEqual([true, true]);
  });

  it('merged, but files not committed: the same, the files are named', async () => {
    worktree('t1');
    git(['merge', '-q', '--no-ff', '--no-edit', 't1']);
    writeFileSync(join(folder('t1'), 'idee.md'), 'x');
    writeTask('t1', 'Done');
    await runner().step();
    expect(ticket('t1')).toMatch(/^status: Todo$/m);
    expect(ticket('t1')).toContain('idee.md');
    expect(onMac('t1')).toEqual([true, true]);
  });

  it('GitHub does not answer: the ticket stays in Done, nothing is deleted', async () => {
    worktree('t1');
    writeTask('t1', 'Done');
    offline = true;
    await runner().step();
    expect(ticket('t1')).toMatch(/^status: Done$/m);
    expect(onMac('t1')).toEqual([true, true]);
  });

  it('merged on GitHub, this Mac does not know it yet: finished', async () => {
    worktree('t1');
    git(['push', '-q', 'origin', 't1', 't1:main']);
    git(['update-ref', 'refs/remotes/origin/main', 'main']);
    writeTask('t1', 'Done');
    await runner().step();
    expect(ticket('t1')).toMatch(/^status: Done$/m);
    expect(onMac('t1')).toEqual([false, false]);
  });
});

describe('merged as one collecting commit (like t137, t128, t132)', () => {
  /** Two commits on the branch, one on main; `text` differs when it was adapted by hand (t132). */
  function squash(text: string, pull: string, head = 't1') {
    worktree('t1');
    commit(folder('t1'), 'zwei.txt', '2\n', 't1: zwei');
    git(['push', '-q', 'origin', `${head}:${pull}`]);
    writeFileSync(join(board, 't1.txt'), text);
    writeFileSync(join(board, 'zwei.txt'), '2\n');
    git(['add', 't1.txt', 'zwei.txt']);
    git(['commit', '-q', '-m', 't1: fertig (#7)']);
    git(['push', '-q', 'origin', 'main']);
    writeTask('t1', 'Done');
  }

  it('recognised by its pull request, also when adapted by hand: cleaned up', async () => {
    squash('angepasst\n', 'refs/pull/7/head');
    await runner().step();
    expect(ticket('t1')).toMatch(/^status: Done$/m);
    expect(onMac('t1')).toEqual([false, false]);
  });

  it('a commit made after the pull request is missing: back to Todo', async () => {
    squash('x\n', 'refs/pull/7/head', 't1~1');
    await runner().step();
    expect(ticket('t1')).toMatch(/^status: Todo$/m);
    expect(onMac('t1')).toEqual([true, true]);
  });

  it('the same change taken over under another commit needs no number', async () => {
    worktree('t1');
    commit(board, 'anderes.txt', 'x', 'main');
    git(['cherry-pick', 't1']);
    writeTask('t1', 'Done');
    await runner().step();
    expect(onMac('t1')).toEqual([false, false]);
  });
});

describe('less than 10 GB free in the VM', () => {
  function fill(vm: FakeVm) {
    vm.build('arbeit/t1/DD-app-t1', 'arbeit/t2/alt/DD', 'DD-app-t2', 'arbeit/t3/DD', 'arbeit/t99/DD', 'DD', 'probe/DD', 'kd/DD');
    vm.put('arbeit/t2/a.sh', 'arbeit/t2/R/x.xcresult/a', 'arbeit/t2/src/.build/x', 'lauf.sh', 'wache.sh');
    writeTask('t1', 'In Progress');
    writeTask('t2', 'Todo');
    writeTask('t3', 'Review');
  }
  const KEPT = ['arbeit/t2/a.sh', 'arbeit/t2/R/x.xcresult/a', 'arbeit/t2/src', 'arbeit/t99/DD', 'DD', 'probe/DD', 'kd/DD', 'lauf.sh', 'wache.sh'];

  it('build folders of open tickets go, the running ticket and the tools stay', async () => {
    const vm = new FakeVm(6.6);
    fill(vm);
    const r = runner(vm, { isClaudeAlive: () => true });
    writeFileSync(join(root, 'ki', '.laeufe', `${claudeProjectKey(board)}-t1.json`), JSON.stringify({ pid: 5, ticket: 't1', sessionId: 's', kandownDir: join(board, '.kandown'), started: 'x' }));
    await r.closeVm('beatcut');
    for (const name of ['arbeit/t2/alt/DD', 'DD-app-t2', 'arbeit/t2/src/.build', 'arbeit/t3/DD']) expect([name, vm.has(name)]).toEqual([name, false]);
    for (const name of ['arbeit/t1/DD-app-t1', ...KEPT]) expect([name, vm.has(name)]).toEqual([name, true]);
    expect(logs.some(l => l.includes('nur 6,6 GB frei, Bauordner offener Tickets:'))).toBe(true);
  });

  it('enough space: they stay', async () => {
    const vm = new FakeVm(10.1);
    fill(vm);
    await runner(vm).closeVm('beatcut');
    for (const name of ['arbeit/t1/DD-app-t1', 'arbeit/t2/alt/DD', 'arbeit/t3/DD', ...KEPT]) expect(vm.has(name)).toBe(true);
    expect(vm.stops).toBe(1);
  });

  it('built right into the folder of the ticket: that folder stays', () => {
    expect(buildFolders(['arbeit/t1/ModuleCache.noindex', './DD-t1/ModuleCache.noindex', 'arbeit/t1/DD/ModuleCache.noindex'], () => true))
      .toEqual(['./DD-t1', 'arbeit/t1/DD']);
  });
});
