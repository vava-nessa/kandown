/**
 * @file Several runs at the same time (t107 Q.31) and the VM on demand (building block 4, Q.23 to Q.26, Q.32 A)
 * @description Real board files and real git; Claude Code, tart and the VM's
 * MCP server are stand-ins.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseSessions } from '../../../lib/sessions';
import { parseTaskFile } from '../../../lib/parser';
import { moveTaskToColumnDetailed } from '../board-reader';
import { tartRunArgs } from '../../commands/ki';
import { KiRunner, type RunnerStatus } from '../ki/control';
import { describeInstance } from '../ki/instance';
import { loadKiSettings, type KiSettings, type KiVm } from '../ki/settings';
import { NOTES } from '../ki/states';
import { findClaudeBin } from '../ki/run';
import { claudeProjectKey, type KiDeps } from '../ki/types';
import { BOOTSTRAP_TOOL, VmBroker, type McpClient, type VmDeps, type VmLock } from '../ki/vm';

let root: string;
let board: string;
let kandownDir: string;

function git(args: string[], cwd: string) {
  return spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
}

function writeTask(id: string, fields: Record<string, string>) {
  const head = Object.entries({ id, title: `Ticket ${id}`, ...fields }).map(([k, v]) => `${k}: ${v}`).join('\n');
  writeFileSync(join(board, 'tasks', `${id}.md`), `---\n${head}\n---\n\nText\n`);
}

function readFm(id: string) {
  return parseTaskFile(readFileSync(join(board, 'tasks', `${id}.md`), 'utf8')).frontmatter;
}

const VM: KiVm = { name: 'beatcut', server: 'beatcut-vm', dirs: ['apps:/Applications:ro'], idleMinutes: 10, checkSeconds: 60 };

function settings(extra: Partial<KiSettings> = {}): KiSettings {
  return {
    worktreeRoot: join(root, 'ki'),
    stateDir: join(root, 'ki', '.laeufe'),
    repos: [{ key: 'beatcut', path: board, mainBranch: 'main', elements: '*' }],
    eurLimit: 2,
    pollSeconds: 60,
    claudeProjectsDir: join(root, 'cp'),
    mcpServer: 'kandown',
    model: 'claude-opus-5-5',
    effort: 'high',
    ...extra,
  };
}

/** A run that ends when the test says so (or when it is stopped: 143). */
interface Pending { ticket: string; cwd: string; args: string[]; finish(code: number): void; stopped: boolean }

function heldDeps(runs: Pending[]): KiDeps {
  let pid = 500;
  return {
    now: () => new Date('2026-12-18T10:00:00'),
    sleep: ms => new Promise(r => setTimeout(r, Math.min(ms, 5))),
    spawnClaude(args, cwd) {
      let finish: (code: number) => void = () => {};
      const done = new Promise<number | null>(r => { finish = r; });
      const prompt = args[args.indexOf('-p') + 1];
      const run: Pending = { ticket: prompt.match(/Ticket (t\d+)/)?.[1] ?? '?', cwd, args, finish, stopped: false };
      runs.push(run);
      return { pid: ++pid, stop: () => { run.stopped = true; finish(143); }, done };
    },
    git: (args, cwd) => {
      const r = git(args, cwd);
      return { status: r.status, stdout: r.stdout, stderr: r.stderr };
    },
    isClaudeAlive: () => false,
    newSessionId: () => `s-${Math.random().toString(36).slice(2, 10)}`,
    log: () => {},
  };
}

async function until(check: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('Zeit abgelaufen');
    await new Promise(r => setTimeout(r, 5));
  }
}

/** Stand-in for tart and the VM's server. */
class FakeVm {
  clock = new Date('2026-12-18T10:00:00').getTime();
  running = false;
  /** The VM's server answers only while the VM runs (and `answers` is on). */
  answers = true;
  starts: string[][] = [];
  stops = 0;
  connects = 0;
  calls: unknown[] = [];
  alive = new Set<number>();
  tools = [{ name: 'Bash', inputSchema: { type: 'object' } }, { name: 'Read', inputSchema: { type: 'object' } }];

  deps(): VmDeps {
    return {
      now: () => new Date(this.clock),
      log: () => {},
      startVm: (_name, dirs) => { this.starts.push(dirs); this.running = true; },
      stopVm: () => { this.stops++; this.running = false; },
      isVmRunning: () => this.running, runningCount: () => this.running ? 1 : 0,
      connect: async () => {
        this.connects++;
        if (!this.running || !this.answers) return null;
        let open = true;
        const client: McpClient = {
          request: async (method, params) => {
            if (method === 'tools/list') return { tools: this.tools };
            if (method === 'tools/call') { this.calls.push(params); return { content: [{ type: 'text', text: `ok ${(params as { name: string }).name}` }] }; }
            return {};
          },
          notify: () => {},
          close: () => { open = false; },
          alive: () => open,
        };
        return client;
      },
      isProcessAlive: pid => this.alive.has(pid),
      sleep: async ms => { this.clock += ms; },
    };
  }
}

function writeMcpJson() {
  writeFileSync(join(board, '.mcp.json'), JSON.stringify({ mcpServers: {
    'beatcut-vm': { command: 'sh', args: ['-c', 'ssh admin@vm claude mcp serve'] },
    kandown: { command: 'node', args: ['kandown.js', 'mcp'] },
  } }));
}

function lockPath() { return join(root, 'ki', '.laeufe', 'vm-beatcut.json'); }
function readLock(): VmLock | null { return existsSync(lockPath()) ? JSON.parse(readFileSync(lockPath(), 'utf8')) : null; }
function writeLock(lock: Partial<VmLock>) {
  mkdirSync(join(root, 'ki', '.laeufe'), { recursive: true });
  writeFileSync(lockPath(), JSON.stringify({ sessionId: 'x', project: claudeProjectKey(board), pid: 1, since: '', ready: true, ...lock }));
}
/** t107 Q.39: marks the VM as "started by the script", so it may be shut down on idle. */
function markStartedByScript() {
  mkdirSync(join(root, 'ki', '.laeufe'), { recursive: true });
  writeFileSync(join(root, 'ki', '.laeufe', 'vm-beatcut-gestartet-von-skript.json'), JSON.stringify({ since: '' }));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ki-vm-'));
  board = join(root, 'projekt');
  kandownDir = join(board, '.kandown');
  mkdirSync(join(board, 'tasks'), { recursive: true });
  mkdirSync(kandownDir, { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: {
    columns: ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'],
    columnMeta: {
      Backlog: { role: 'backlog', aiWorks: true },
      Todo: { role: 'ready' },
      'In Progress': { role: 'active', aiWorks: true },
      Review: { role: 'review' },
      Done: { role: 'terminal' },
    },
  } }));
  git(['init', '-q', '-b', 'main'], board);
  git(['commit', '-q', '--allow-empty', '-m', 'start'], board);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('settings (Q.31, Q.26)', () => {
  it('runs per source; default one Claude run; unknown sources are listed, not run', () => {
    expect(loadKiSettings(kandownDir, root).sources).toEqual({ claude: 1 });
    writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({ quellen: { claude: 2, lokal: 1 } }));
    const s = loadKiSettings(kandownDir, root);
    expect(s.sources).toEqual({ claude: 2 });
    expect(s.unknownSources).toEqual(['lokal']);
    expect(s.vm).toBeUndefined();
  });

  it('vm section with defaults (10 minutes idle, check every 60 s)', () => {
    writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({ vm: { name: 'beatcut' } }));
    expect(loadKiSettings(kandownDir, root).vm).toEqual(VM);
  });
});

describe('several runs at the same time (Q.31)', () => {
  it('two Claude places: two tickets run together, each in its own folder; the status shows both', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    writeTask('t2', { status: 'In Progress', rank: 'b2' });
    writeTask('t3', { status: 'In Progress', rank: 'b3' });
    const runs: Pending[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings({ sources: { claude: 2 } }), heldDeps(runs));
    const statuses: RunnerStatus[] = [];
    runner.onStatus = s => statuses.push(s);
    let stop = false;
    const loop = runner.run(() => stop);
    await until(() => runs.length === 2);
    expect(runs.map(r => r.ticket)).toEqual(['t1', 't2']);
    expect(runs.map(r => r.cwd)).toEqual([join(root, 'ki', 'beatcut-t1'), join(root, 'ki', 'beatcut-t2')]);
    expect(statuses.at(-1)?.runs?.map(r => r.ticket)).toEqual(['t1', 't2']);
    expect(readFm('t1').assignee).toBe('KI');
    expect(readFm('t2').assignee).toBe('KI');

    // t1 ends → its place goes to t3 while t2 still runs.
    moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
    runs[0].finish(0);
    await until(() => runs.length === 3);
    expect(runs[2].ticket).toBe('t3');
    expect(runner.runs().map(r => r.ticket).sort()).toEqual(['t2', 't3']);

    stop = true;
    runner.stopRuns();
    await loop;
    expect(parseSessions(readFm('t2').sessions)[0].note).toBe(NOTES.aborted);
    expect(readFm('t1').assignee).toBe('Human');
  });

  it('one place: the second ticket waits until the first has ended', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    writeTask('t2', { status: 'In Progress', rank: 'b2' });
    const runs: Pending[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings(), heldDeps(runs));
    let stop = false;
    const loop = runner.run(() => stop);
    await until(() => runs.length === 1);
    await new Promise(r => setTimeout(r, 40));
    expect(runs).toHaveLength(1);
    moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
    runs[0].finish(0);
    await until(() => runs.length === 2);
    expect(runs[1].ticket).toBe('t2');
    stop = true;
    runner.stopRuns();
    await loop;
  });

  it('reading runs at the same time read in their own folders (beatcut-main, beatcut-main-2)', async () => {
    writeTask('t1', { status: 'Backlog', rank: 'b1' });
    writeTask('t2', { status: 'Backlog', rank: 'b2' });
    // t143: nobody has changed them for a while.
    for (const id of ['t1', 't2']) utimesSync(join(board, 'tasks', `${id}.md`), 0, 0);
    const runs: Pending[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings({ sources: { claude: 2 } }), heldDeps(runs));
    let stop = false;
    const loop = runner.run(() => stop);
    await until(() => runs.length === 2);
    expect(runs.map(r => r.cwd)).toEqual([join(root, 'ki', 'beatcut-main'), join(root, 'ki', 'beatcut-main-2')]);
    stop = true;
    runner.stopRuns();
    await loop;
  });

  it('the notice for a second start lists every run', () => {
    const text = describeInstance({
      pid: 100, started: '2026-12-18T14:05:00', mode: 'auto', updated: '2026-12-18T14:21:00',
      status: { activity: 'läuft', runs: [
        { ticket: 't98', sessionId: 'aaaaaaaa-1', since: '2026-12-18T14:10:00', source: 'claude' },
        { ticket: 't102', sessionId: 'bbbbbbbb-2', since: '2026-12-18T14:20:00', source: 'claude' },
      ] },
    }).join('\n');
    expect(text).toContain('Jetzt: 2 Läufe');
    expect(text).toContain('t98 (Session aaaaaaaa…, seit 18.12. 14:10)');
    expect(text).toContain('t102 (Session bbbbbbbb…, seit 18.12. 14:20)');
  });
});

function broker(vm: FakeVm, ticket: string, pid: number, sent: Record<string, unknown>[] = []) {
  return new VmBroker(VM, join(root, 'ki', '.laeufe'), {
    ticket, sessionId: `sess-${ticket}`, projectRoot: board, worktreeRoot: join(root, 'ki'), pid, startWaitSeconds: 60,
  }, vm.deps(), m => sent.push(m));
}

describe('the go-between (Q.32 A)', () => {
  beforeEach(writeMcpJson);

  it('session start: answers initialize and tools/list itself, the VM is not touched', async () => {
    const vm = new FakeVm();
    const b = broker(vm, 't96', 10);
    const init = await b.handle({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } });
    expect(init).toMatchObject({ id: 1, result: { capabilities: { tools: { listChanged: true } } } });
    const list = await b.handle({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map(t => t.name)).toEqual([BOOTSTRAP_TOOL.name]);
    expect(vm.connects).toBe(0);
    expect(vm.starts).toHaveLength(0);
    expect(readLock()).toBeNull();
  });

  it('first call: takes the VM, starts it with both folders, forwards the call, remembers the tools', async () => {
    const vm = new FakeVm();
    const sent: Record<string, unknown>[] = [];
    const b = broker(vm, 't96', 10, sent);
    await b.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    const reply = await b.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'Bash', arguments: { command: 'ls' } } });
    expect(vm.starts).toEqual([[`projekt:${board}`, `ki:${join(root, 'ki')}`, 'apps:/Applications:ro']]);
    expect(reply).toMatchObject({ id: 2, result: { content: [{ text: 'ok Bash' }] } });
    expect(readLock()).toMatchObject({ ticket: 't96', sessionId: 'sess-t96', pid: 10, ready: true });
    expect(sent).toEqual([{ jsonrpc: '2.0', method: 'notifications/tools/list_changed' }]);
    // The next session sees the VM's own tools at once.
    const list = await broker(vm, 't97', 11).handle({ jsonrpc: '2.0', id: 3, method: 'tools/list' }) as { result: { tools: { name: string }[] } };
    expect(list.result.tools.map(t => t.name)).toEqual(['Bash', 'Read']);
  });

  it('VM of another live session: "VM belegt durch t98", noted for the script, nothing forwarded', async () => {
    const vm = new FakeVm();
    vm.running = true;
    vm.alive.add(20);
    writeLock({ ticket: 't98', pid: 20 });
    const reply = await broker(vm, 't96', 10).handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'Bash', arguments: {} } }) as { result: { isError: boolean; content: { text: string }[] } };
    expect(reply.result.isError).toBe(true);
    expect(reply.result.content[0].text).toContain('VM belegt durch t98');
    expect(vm.calls).toHaveLength(0);
    expect(readLock()?.ticket).toBe('t98');
    const report = join(root, 'ki', '.laeufe', `vm-meldung-${claudeProjectKey(board)}-t96.json`);
    expect(JSON.parse(readFileSync(report, 'utf8'))).toEqual({ kind: 'busy', holder: 't98' });
  });

  it('the go-between that held the VM is gone: the VM is taken over', async () => {
    const vm = new FakeVm();
    vm.running = true;
    writeLock({ ticket: 't98', pid: 20 });
    await broker(vm, 't96', 10).handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'Bash', arguments: {} } });
    expect(readLock()?.ticket).toBe('t96');
    expect(vm.calls).toHaveLength(1);
  });

  it('the VM does not come up: "VM antwortet nicht", noted as crashed', async () => {
    const vm = new FakeVm();
    vm.answers = false;
    const reply = await broker(vm, 't96', 10).handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'Bash', arguments: {} } }) as { result: { content: { text: string }[] } };
    expect(reply.result.content[0].text).toContain('VM antwortet nicht');
    const report = join(root, 'ki', '.laeufe', `vm-meldung-${claudeProjectKey(board)}-t96.json`);
    expect(JSON.parse(readFileSync(report, 'utf8'))).toEqual({ kind: 'crashed' });
  });
});

describe('the VM in the script (Q.24 D, Q.25 D, Q.26 A)', () => {
  beforeEach(writeMcpJson);

  it('every run gets the go-between in place of the VM server, and its folder in the VM in the prompt', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const runs: Pending[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings({ vm: VM }), heldDeps(runs), new FakeVm().deps());
    const step = runner.step();
    await until(() => runs.length === 1);
    const mcp = JSON.parse(readFileSync(runs[0].args[runs[0].args.indexOf('--mcp-config') + 1], 'utf8'));
    expect(mcp.mcpServers['beatcut-vm'].args.slice(-10)).toEqual(['ki', 'vermittler', '--vms', 'beatcut', '--ticket', 't1', '--session', expect.any(String), '--path', kandownDir]);
    expect(mcp.mcpServers.kandown.args.slice(-2)).toEqual(['--path', kandownDir]);
    expect(runs[0].args[runs[0].args.indexOf('-p') + 1]).toContain('/Volumes/My Shared Files/ki/beatcut-t1');
    moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
    runs[0].finish(0);
    expect(await step).toBe('review');
  });

  it('VM belegt: paused with note, KI stays, column stays; taken again only once the VM is free', async () => {
    writeTask('t96', { status: 'In Progress', rank: 'b1' });
    const vm = new FakeVm();
    vm.running = true;
    markStartedByScript();
    vm.alive.add(20);
    writeLock({ ticket: 't98', pid: 20 });
    const runs: Pending[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings({ vm: VM }), heldDeps(runs), vm.deps());
    let step = runner.step();
    await until(() => runs.length === 1);
    // The AI calls a VM tool, the go-between refuses, the AI ends the run.
    await broker(vm, 't96', 10).handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'Bash', arguments: {} } });
    runs[0].finish(0);
    expect(await step).toBe('vmBusy');
    const fm = readFm('t96');
    expect(fm.assignee).toBe('KI');
    expect(fm.status).toBe('In Progress');
    expect(parseSessions(fm.sessions)[0].note).toBe('pausiert: VM belegt (t98)');

    expect(await runner.step()).toBe('idle');
    expect(runs).toHaveLength(1);

    rmSync(lockPath());
    step = runner.step();
    await until(() => runs.length === 2);
    expect(runs[1].ticket).toBe('t96');
    expect(runs[1].args).toContain('--resume');
    moveTaskToColumnDetailed(kandownDir, 't96', 'Review');
    runs[1].finish(0);
    expect(await step).toBe('review');
  });

  it('the VM does not answer during a run: run stopped, "pausiert: VM abgestürzt", VM stopped, VM free', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const vm = new FakeVm();
    vm.running = true;
    markStartedByScript();
    const runs: Pending[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings({ vm: VM }), heldDeps(runs), vm.deps());
    const step = runner.step();
    await until(() => runs.length === 1);
    writeLock({ ticket: 't1', pid: 30, ready: true });

    await runner.vmTick();
    expect(runs[0].stopped).toBe(false);

    vm.answers = false;
    vm.clock += 60_000;
    await runner.vmTick();
    expect(runs[0].stopped).toBe(true);
    expect(await step).toBe('vmCrashed');
    const fm = readFm('t1');
    expect(fm.assignee).toBe('KI');
    expect(parseSessions(fm.sessions)[0].note).toBe(NOTES.vmCrashed);
    expect(vm.stops).toBe(1);
    expect(readLock()).toBeNull();
  });

  it('the VM is freed at the end of the run that had it', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const vm = new FakeVm();
    const runs: Pending[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings({ vm: VM }), heldDeps(runs), vm.deps());
    const step = runner.step();
    await until(() => runs.length === 1);
    await broker(vm, 't1', 10).handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'Bash', arguments: {} } });
    expect(readLock()?.ticket).toBe('t1');
    moveTaskToColumnDetailed(kandownDir, 't1', 'Todo');
    runs[0].finish(0);
    expect(await step).toBe('questions');
    expect(readLock()).toBeNull();
  });

  it('a VM without owner the script started itself is shut down after 10 minutes, not before (Q.26 A)', async () => {
    const vm = new FakeVm();
    vm.running = true;
    markStartedByScript();
    const runner = new KiRunner(kandownDir, 'auto', settings({ vm: VM }), heldDeps([]), vm.deps());
    await runner.vmTick();
    vm.clock += 9 * 60_000;
    await runner.vmTick();
    expect(vm.stops).toBe(0);
    vm.clock += 60_000;
    await runner.vmTick();
    expect(vm.stops).toBe(1);
  });

  it('a VM the script did not start itself is left alone (Q.39 A)', async () => {
    const vm = new FakeVm();
    vm.running = true;
    // 📖 No markStartedByScript(): the user or another script started it.
    const runner = new KiRunner(kandownDir, 'auto', settings({ vm: VM }), heldDeps([]), vm.deps());
    await runner.vmTick();
    vm.clock += 60 * 60_000;
    await runner.vmTick();
    expect(vm.stops).toBe(0);
  });

  it('a ticket that calls the VM while it is externally used is paused with "VM in Benutzung" (Q.39 A)', async () => {
    const vm = new FakeVm();
    vm.running = true;
    // No lock, no marker: the VM is up but neither this session nor another session of the script owns it.
    const reply = await broker(vm, 't96', 10).handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'Bash', arguments: {} } }) as { result: { isError: boolean; content: { text: string }[] } };
    expect(reply.result.isError).toBe(true);
    expect(reply.result.content[0].text).toContain('VM in Benutzung');
    expect(vm.calls).toHaveLength(0);
    expect(vm.stops).toBe(0);
    expect(readLock()).toBeNull();
    const report = join(root, 'ki', '.laeufe', `vm-meldung-${claudeProjectKey(board)}-t96.json`);
    expect(JSON.parse(readFileSync(report, 'utf8'))).toEqual({ kind: 'inUse' });
  });

  it('a ticket paused with "VM in Benutzung" gets no further run until the VM is off, also after a restart of the script (t171)', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const vm = new FakeVm();
    vm.running = true;
    const runs: Pending[] = [];
    let clock = new Date('2026-12-18T10:00:00').getTime();
    const deps = { ...heldDeps(runs), now: () => new Date(clock) };
    const start = () => new KiRunner(kandownDir, 'auto', settings({ vm: VM }), deps, vm.deps());
    const runner = start();
    const step = runner.step();
    await until(() => runs.length === 1);
    await broker(vm, 't1', 10).handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'Bash', arguments: {} } });
    runs[0].finish(0);
    expect(await step).toBe('vmInUse');
    expect(parseSessions(readFm('t1').sessions).pop()?.note).toBe(NOTES.vmInUse);

    for (let minute = 0; minute < 10; minute++) {
      clock += 60_000;
      expect(await runner.step()).toBe('idle');
    }
    const restarted = start();
    expect(await restarted.step()).toBe('idle');
    expect(runs).toHaveLength(1);

    vm.running = false;
    const next = restarted.step();
    await until(() => runs.length === 2);
    expect(runs[1].args).toContain('--resume');
    moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
    runs[1].finish(0);
    expect(await next).toBe('review');
  });

  it('a ticket paused with "VM belegt" still waits after a restart of the script; one without that note starts (t171)', async () => {
    const row = (note: string) => `'${JSON.stringify({ id: 's-alt', run: '2026-12-18T09:00:00.000Z', last: '2026-12-18T09:01:00.000Z', input: 0, cacheWrite: 0, cacheRead: 0, output: 0, note })}'`;
    writeTask('t1', { status: 'In Progress', rank: 'b1', sessions: row('pausiert: VM belegt (t9)') });
    const vm = new FakeVm();
    vm.running = true;
    vm.alive.add(40);
    writeLock({ ticket: 't9', pid: 40 });
    const runs: Pending[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings({ vm: VM }), heldDeps(runs), vm.deps());
    expect(await runner.step()).toBe('idle');

    writeTask('t2', { status: 'In Progress', rank: 'b2', sessions: row(NOTES.questions) });
    const step = runner.step();
    await until(() => runs.length === 1);
    expect(runs[0].ticket).toBe('t2');
    moveTaskToColumnDetailed(kandownDir, 't2', 'Review');
    runs[0].finish(0);
    expect(await step).toBe('review');
  });

  it('a VM left to a session of this project that no longer runs is freed', async () => {
    const vm = new FakeVm();
    vm.running = true;
    writeLock({ ticket: 't5', pid: 40 });
    const runner = new KiRunner(kandownDir, 'auto', settings({ vm: VM }), heldDeps([]), vm.deps());
    await runner.vmTick();
    expect(readLock()).toBeNull();
  });
});

describe('the VM is silent (t122) and has no window (t160)', () => {
  it('tart run always gets --no-audio and --no-graphics, and the folders stay', () => {
    expect(tartRunArgs('beatcut', ['ki:/x/ki', 'apps:/Applications:ro']))
      .toEqual(['run', 'beatcut', '--no-audio', '--no-graphics', '--dir=ki:/x/ki', '--dir=apps:/Applications:ro']);
  });
});

describe('the go-between, two calls at once', () => {
  beforeEach(writeMcpJson);

  it('the VM is started and connected once', async () => {
    const vm = new FakeVm();
    const b = broker(vm, 't96', 10);
    const [r1, r2] = await Promise.all([
      b.handle({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'Bash', arguments: {} } }),
      b.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'Read', arguments: {} } }),
    ]);
    expect(vm.starts).toHaveLength(1);
    expect(vm.connects).toBe(2);
    expect(r1).toMatchObject({ result: { content: [{ text: 'ok Bash' }] } });
    expect(r2).toMatchObject({ result: { content: [{ text: 'ok Read' }] } });
  });
});

describe('where Claude Code is (t107 DOD 3: "claude" not found)', () => {
  function bin(path: string) {
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, '');
  }

  it('finds the newest VS Code extension when nothing else is installed', () => {
    const home = join(root, 'home');
    const ext = (v: string) => join(home, '.vscode', 'extensions', `anthropic.claude-code-${v}-darwin-arm64`, 'resources', 'native-binary', 'claude');
    expect(findClaudeBin(null, home)).toBeNull();
    bin(ext('2.1.99'));
    bin(ext('2.1.335'));
    mkdirSync(join(home, '.vscode', 'extensions', 'anthropic.claude-code-2.2.0-darwin-arm64'), { recursive: true });
    expect(findClaudeBin(null, home)).toBe(ext('2.1.335'));
  });

  it('several installed: the newest version wins, an old one in ~/.local/bin does not (2.1.114 ran in "default")', () => {
    const home = join(root, 'home');
    const ext = join(home, '.vscode', 'extensions', 'anthropic.claude-code-2.1.335-darwin-arm64', 'resources', 'native-binary', 'claude');
    const local = join(home, '.local', 'bin', 'claude');
    bin(ext);
    bin(local);
    const versions: Record<string, string> = { [ext]: '2.1.335 (Claude Code)', [local]: '2.1.114 (Claude Code)', '/opt/homebrew/bin/claude': '2.1.340 (Claude Code)' };
    const ask = (b: string) => versions[b] ?? '';
    expect(findClaudeBin(null, home, ask)).toBe(ext);
    expect(findClaudeBin('/opt/homebrew/bin/claude', home, ask)).toBe('/opt/homebrew/bin/claude');
    versions[local] = '2.1.335 (Claude Code)';
    expect(findClaudeBin(null, home, ask)).toBe(local);
  });
});
