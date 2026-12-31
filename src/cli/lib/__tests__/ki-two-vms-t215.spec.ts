/**
 * @file Two VMs for the script `kandown ki` (t215)
 * @description Who gets which VM, what happens with VMs started by hand, and
 * Apple's limit of two running VMs. Real lock files; tart and the VMs' MCP
 * servers are stand-ins.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadKiSettings } from '../ki/settings';
import { writeMcpConfig } from '../ki/run';
import { usableVms, VmBroker, VmPool, type McpClient, type VmDeps } from '../ki/vm';

let root: string;
let board: string;
let state: string;
let clock: number;
/** Names of the VMs that are on. */
let on: Set<string>;
let starts: string[];
let stops: string[];
/** VMs whose server does not answer. */
let dead: Set<string>;
/** Which VM got which call. */
let calls: string[];

const kandownDir = () => join(board, '.kandown');
const ki = (vm: unknown) => writeFileSync(join(kandownDir(), 'ki.json'), JSON.stringify({ worktreeRoot: join(root, 'ki'), vm }));
const TWO = [{ name: 'app' }, { name: 'app-2' }];

const deps: VmDeps = {
  now: () => new Date(clock),
  log: () => {},
  startVm: name => { starts.push(name); if (on.size < 2) on.add(name); },
  stopVm: name => { stops.push(name); on.delete(name); },
  isVmRunning: name => on.has(name),
  runningCount: () => on.size,
  isProcessAlive: () => true,
  sleep: async ms => { clock += ms; },
  connect: async entry => {
    const name = entry.command;
    if (!on.has(name) || dead.has(name)) return null;
    let open = true;
    return {
      request: async (method: string) => {
        if (method === 'tools/list') return { tools: [{ name: 'Bash' }] };
        calls.push(name);
        return { content: [{ type: 'text', text: JSON.stringify({ stdout: '' }) }] };
      },
      notify: () => {}, close: () => { open = false; }, alive: () => open,
    } as McpClient;
  },
};

const settings = () => loadKiSettings(kandownDir(), root);
const pool = () => new VmPool(usableVms(settings(), board), state, board, deps);
let pid = 0;
const broker = (ticket: string) => new VmBroker(usableVms(settings(), board), state,
  { ticket, sessionId: ticket, projectRoot: board, worktreeRoot: join(root, 'ki'), pid: ++pid, startWaitSeconds: 20 }, deps, () => {});
const call = async (b: VmBroker) => JSON.stringify(await b.handle({ id: 1, method: 'tools/call', params: { name: 'Bash' } }));

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ki-t215-'));
  board = join(root, 'projekt');
  state = join(root, 'ki', '.laeufe');
  mkdirSync(join(board, '.kandown'), { recursive: true });
  // The command carries the VM's name, so the stand-in knows which one is asked.
  writeFileSync(join(board, '.mcp.json'), JSON.stringify({ mcpServers: { 'app-vm': { command: 'app' }, 'app-2-vm': { command: 'app-2' } } }));
  ki(TWO);
  clock = new Date('2026-12-31T10:00:00').getTime();
  on = new Set(); starts = []; stops = []; dead = new Set(); calls = [];
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('two VMs', () => {
  it('two runs get one each, the third waits until one is free', async () => {
    const p = pool();
    expect(await call(broker('t1'))).not.toContain('VM belegt');
    expect(p.busyFor('t2')).toBe(false);
    expect(await call(broker('t2'))).not.toContain('VM belegt');
    expect(calls).toEqual(['app', 'app-2']);
    expect(await call(broker('t3'))).toContain('VM belegt durch t1, t2');
    expect(p.endOfRun('t3')).toEqual({ kind: 'busy', holder: 't1, t2' });
    expect(p.busyFor('t3')).toBe(true);
    p.endOfRun('t1');
    expect(p.busyFor('t3')).toBe(false);
    expect(await call(broker('t3'))).not.toContain('VM belegt');
    expect(p.nameFor('t3')).toBe('app');
  });

  it('two calls at once and later calls stay in the same VM', async () => {
    const b = broker('t1');
    await Promise.all([call(b), call(b)]);
    await call(b);
    expect(calls).toEqual(['app', 'app', 'app']);
    expect(starts).toEqual(['app']);
  });

  it('the full tests have one, a ticket gets the other', async () => {
    const p = pool();
    const full = await p.borrow('volle Tests', join(root, 'ki'));
    expect(full).toMatchObject({ name: 'app' });
    expect(await call(broker('t1'))).not.toContain('VM belegt');
    expect(p.nameFor('t1')).toBe('app-2');
    expect(await p.borrow('mehr', join(root, 'ki'))).toBe('busy');
  });

  it('started by hand: left alone, the other one is used; once closed, the script can start it too', async () => {
    on.add('app');
    const p = pool();
    expect(await call(broker('t1'))).not.toContain('VM in Benutzung');
    expect(p.nameFor('t1')).toBe('app-2');
    expect(await call(broker('t2'))).toContain('VM belegt durch t1');
    expect(p.busyFor('t2')).toBe(true);
    clock += 3600_000;
    await p.tick(new Set(['t1']), () => {});
    await p.tidyAndClose(() => false);
    expect(stops).toEqual([]);

    on.delete('app');
    expect(p.busyFor('t2')).toBe(false);
    expect(await call(broker('t2'))).not.toContain('VM belegt');
    expect(p.nameFor('t2')).toBe('app');
    expect(starts).toEqual(['app-2', 'app']);
  });

  it('Apple allows two at once: with one of another name on, only one is started', async () => {
    on.add('fremd');
    const p = pool();
    await call(broker('t1'));
    expect(await call(broker('t2'))).toContain('Beende diesen Lauf');
    expect(starts).toEqual(['app']);
    expect(p.busyFor('t2')).toBe(true);
    on.delete('fremd');
    expect(p.busyFor('t2')).toBe(false);
  });

  it('both started by hand: "VM in Benutzung"', async () => {
    on = new Set(['app', 'app-2']);
    expect(await call(broker('t1'))).toContain('VM in Benutzung');
    expect(pool().endOfRun('t1')).toEqual({ kind: 'inUse' });
  });

  it('a resumed ticket gets its VM back; when that is taken, the other one with a hint, once', async () => {
    const p = pool();
    await call(broker('t1'));
    await call(broker('t2'));
    p.endOfRun('t1');
    p.endOfRun('t2');
    await call(broker('t2'));
    expect(p.nameFor('t2')).toBe('app-2');
    p.endOfRun('t2');
    await call(broker('t3'));
    const b = broker('t1');
    expect(await call(b)).toContain('beim letzten Mal war es „app“');
    expect(await call(b)).not.toContain('beim letzten Mal');
  });

  it('after a run only its own VM is shut down; at the end of the script both', async () => {
    const p = pool();
    await call(broker('t1'));
    await call(broker('t2'));
    p.endOfRun('t2');
    await p.tidyAndClose(() => false, undefined, 'app-2');
    expect(stops).toEqual(['app-2']);
    expect(p.nameFor('t1')).toBe('app');
    p.endOfRun('t1');
    await p.tidyAndClose(() => false);
    expect(stops).toEqual(['app-2', 'app']);
  });

  it('one stops answering: only its run is stopped and only this VM', async () => {
    const p = pool();
    await call(broker('t1'));
    await call(broker('t2'));
    dead.add('app-2');
    clock += 61_000;
    const stopped: string[] = [];
    await p.tick(new Set(['t1', 't2']), t => stopped.push(t));
    expect(stopped).toEqual(['t2']);
    expect(p.endOfRun('t2')).toEqual({ kind: 'crashed' });
    expect(stops).toEqual(['app-2']);
    expect(p.nameFor('t1')).toBe('app');
  });
});

describe('settings and what a run sees', () => {
  it('"vm" as one entry or as a list; without an entry in .mcp.json a VM is left out', () => {
    expect(settings().moreVms?.map(v => v.server)).toEqual(['app-2-vm']);
    ki({ name: 'app' });
    expect(settings().vm?.name).toBe('app');
    expect(settings().moreVms).toBeUndefined();
    ki([{ name: 'app' }, { name: 'app' }, { name: 'fehlt' }]);
    expect(usableVms(settings(), board).map(v => v.name)).toEqual(['app']);
  });

  it('the run gets one go-between and no direct way into the second VM', () => {
    const p = pool();
    const file = writeMcpConfig({
      projectRoot: board, kandownDir: kandownDir(), stateDir: state, serverName: 'kandown', fileKey: 'x',
      replace: { [p.server]: { ...p.brokerEntry({ ticket: 't1', sessionId: 's', kandownDir: kandownDir() }) } },
      remove: p.vms.map(v => v.vm.server),
    });
    const servers = JSON.parse(readFileSync(file, 'utf8')).mcpServers;
    expect(Object.keys(servers).sort()).toEqual(['app-vm', 'kandown']);
    expect(servers['app-vm'].args).toContain('app,app-2');
    expect(p.promptLines([], 't1').join(' ')).toContain('Es gibt 2 VMs');
    ki({ name: 'app' });
    expect(pool().promptLines([], 't1').join(' ')).not.toContain('Es gibt');
  });
});
