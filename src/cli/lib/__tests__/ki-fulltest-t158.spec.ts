/**
 * @file Full tests, release candidate and test rules of `kandown ki` (t158)
 * @description Real git with a bare repo as "GitHub" and real board files; the VM is a stand-in
 * that answers the shell commands of the block with the results the test asks for.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { moveTaskToColumnDetailed } from '../board-reader';
import { KiRunner } from '../ki/control';
import { lastSaturday, parseResults, RC_BRANCH, ticketsIn } from '../ki/fulltest';
import { buildPrompt } from '../ki/run';
import { loadKiSettings } from '../ki/settings';
import type { KiDeps } from '../ki/types';
import type { McpClient, VmDeps } from '../ki/vm';

let root: string;
let board: string;
let hub: string;
let now: Date;
let log: string[];
/** Red tests of the next calls of the test script; the last entry stays. */
let red: string[][];
/** What the test script was asked for: [] = all tests. */
let calls: string[][];
let vmOn: boolean;
/** The script never gets ready. */
let hangs: boolean;
let exitCode: string;
let killed: number;

const ALL = ['Kern/a', 'UI/testBlende', 'UI/testBlendenDauer'];
const git = (args: string[], cwd = board) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
};
const head = (ref = 'main') => git(['rev-parse', '-q', '--verify', ref], hub).stdout.trim();

function commit(file: string, text: string, message: string) {
  mkdirSync(join(board, file, '..'), { recursive: true });
  writeFileSync(join(board, file), text);
  git(['add', '-A', '--', file]);
  git(['commit', '-q', '-m', message]);
  git(['push', '-q', 'github', 'main']);
}

function vmDeps(): VmDeps {
  let result = '';
  return {
    now: () => now,
    log: m => log.push(m),
    startVm: () => { vmOn = true; },
    stopVm: () => { vmOn = false; },
    isVmRunning: () => vmOn, runningCount: () => vmOn ? 1 : 0,
    isProcessAlive: () => true,
    sleep: async () => {},
    connect: async () => {
      if (!vmOn) return null;
      const client: McpClient = {
        request: async (_method, params) => {
          const { command } = (params as { arguments: { command: string } }).arguments;
          let stdout = '';
          if (command.includes('pkill')) killed++;
          else if (command.includes('tar -xf')) {
            const name = command.match(/ki\/(volltest-\w+\.tar)/)![1];
            if (!existsSync(join(root, 'ki', name))) throw new Error('Archiv fehlt');
          } else if (command.includes('nohup')) {
            const names = [...command.split('ergebnis.txt"').pop()!.matchAll(/'([^']+)'/g)].map(m => m[1]);
            calls.push(names);
            const bad = red.length > 1 ? red.shift()! : red[0];
            // Like the real script: without a build no tests; "Bauen" alone brings them all.
            const run = bad.includes('Bauen') ? ['Kern/a', 'Bauen'] : names.includes('Bauen') ? ['Bauen', ...ALL.slice(1)] : names.length ? names : ALL;
            result = run.map(n => bad.includes(n) ? `rot\t${n}\tSoll 3, ist 4` : `ok\t${n}`).join('\n');
          } else if (command.includes('fertig')) stdout = hangs ? '' : `${exitCode}\n`;
          else if (command.includes('ergebnis.txt')) stdout = result;
          else if (command.includes('lauf.log')) stdout = 'kein Xcode\n';
          return { content: [{ type: 'text', text: JSON.stringify({ stdout }) }] };
        },
        notify: () => {}, close: () => {}, alive: () => true,
      };
      return client;
    },
  };
}

function runner(upgrade?: ConstructorParameters<typeof KiRunner>[6]): KiRunner {
  const deps: KiDeps = {
    now: () => now, sleep: async () => { now = new Date(now.getTime() + 20_000); await new Promise(r => setTimeout(r, 0)); },
    spawnClaude: () => { throw new Error('no run expected'); },
    git: (args, cwd) => git(args, cwd), isClaudeAlive: () => false, newSessionId: () => 's', log: m => log.push(m),
  };
  return new KiRunner(join(board, '.kandown'), 'auto', loadKiSettings(join(board, '.kandown'), root), deps, vmDeps(), undefined, upgrade);
}

async function pass(at?: Date, r = runner()): Promise<void> {
  if (at) now = at;
  r.fullTests!.tick();
  await r.fullTests!.idle();
}

const day = (d: number, h = 3, m = 0) => new Date(2026, 11, d, h, m); // 26.12.2026 is a Saturday
const tickets = () => readdirSync(join(board, 'tasks')).filter(f => f.endsWith('.md'));
const ticket = (file = tickets()[0]) => readFileSync(join(board, 'tasks', file), 'utf8');
const stateDir = () => join(root, 'ki', '.laeufe');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ki-t158-'));
  board = join(root, 'projekt');
  hub = join(root, 'github.git');
  log = []; red = [[]]; calls = []; vmOn = false; hangs = false; exitCode = '0'; killed = 0;
  mkdirSync(join(board, 'tasks'), { recursive: true });
  mkdirSync(join(board, '.kandown'));
  mkdirSync(join(root, 'ki'));
  writeFileSync(join(board, '.mcp.json'), JSON.stringify({ mcpServers: { 'app-vm': { command: 'x' } } }));
  writeFileSync(join(board, '.kandown/kandown.json'), JSON.stringify({ board: { columns: ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'] } }));
  writeFileSync(join(board, '.kandown/ki.json'), JSON.stringify({
    worktreeRoot: join(root, 'ki'),
    vm: { name: 'app' },
    repos: [{ key: 'app', path: '.', mainBranch: 'main', elements: '*' }],
    volltests: { befehl: 'tools/full.sh' },
  }));
  git(['init', '-q', '--bare', '-b', 'main', hub], root);
  git(['init', '-q', '-b', 'main']);
  git(['remote', 'add', 'github', hub]);
  writeFileSync(join(board, 'app.txt'), 'eins\n');
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'start']);
  git(['push', '-q', '-u', 'github', 'main']);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('settings', () => {
  it('3:00 and the "*" repo by default; without a script or a VM: off', () => {
    const file = join(board, '.kandown/ki.json');
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    const load = (change: object) => { writeFileSync(file, JSON.stringify({ ...raw, ...change })); return loadKiSettings(join(board, '.kandown'), root).fullTests; };
    expect(load({})).toMatchObject({ hour: 3, minute: 0, command: 'tools/full.sh', repo: { key: 'app' } });
    expect(load({ volltests: { befehl: 'x', uhrzeit: '4:30' } })).toMatchObject({ hour: 4, minute: 30 });
    expect(load({ volltests: {} })).toBeUndefined();
    expect(load({ volltests: { befehl: 'x', repo: 'fehlt' } })).toBeUndefined();
    expect(load({ vm: undefined })).toBeUndefined();
  });
});

describe('daily, only when the code has changed', () => {
  it('same code: not again, also after a restart and when only tickets changed; any other change: again', async () => {
    await pass(day(28));
    expect(calls).toEqual([[]]);
    expect(log.join('\n')).toContain('Volle Tests grün: 3 Tests');
    expect(readdirSync(join(root, 'ki')).filter(f => f.endsWith('.tar'))).toEqual([]);

    await pass(day(28, 18));
    await pass(day(29));
    expect(calls).toHaveLength(1);
    expect(log.at(-1)).toBe('Volle Tests nicht wiederholt: main hat denselben Stand wie beim grünen Lauf vom 28.12. 03:00 Uhr');

    commit('tasks/notiz.txt', 'x', 'updating tickets');
    commit('.kandown/x.json', '{}', 'updating settings');
    await pass(day(30));
    expect(calls).toHaveLength(1);

    commit('app.txt', 'zwei\n', 't5: neu');
    await pass(day(30, 12));
    expect(calls).toHaveLength(1);
    await pass(day(31));
    expect(calls).toHaveLength(2);
  });

  it('missed at 3:00: made up for at the next start', async () => {
    await pass(day(28));
    commit('app.txt', 'zwei\n', 't5: neu');
    await pass(day(29, 2, 59));
    expect(calls).toHaveLength(1);
    await pass(day(29, 10, 15));
    expect(calls).toHaveLength(2);
  });

  it('the VM belongs to a ticket: waits, said once, and does not count as done', async () => {
    const lock = join(stateDir(), 'vm-app.json');
    mkdirSync(stateDir());
    writeFileSync(lock, JSON.stringify({ ticket: 't9', project: 'p', pid: 1, since: '', sessionId: '', ready: true }));
    const r = runner();
    await pass(day(28), r);
    await pass(day(28, 3, 1), r);
    expect(calls).toEqual([]);
    expect(log).toEqual(['Volle Tests warten, bis die VM frei ist']);
    rmSync(lock);
    await pass(day(28, 3, 2), r);
    expect(calls).toHaveLength(1);
    expect(existsSync(lock)).toBe(false);
    expect(vmOn).toBe(false);
  });

  it('the test script breaks off: no ticket, second try after 10 minutes, then the next day', async () => {
    exitCode = '65';
    const r = runner();
    await pass(day(28), r);
    await pass(day(28, 3, 5), r);
    expect(calls).toHaveLength(1);
    expect(log.at(-1)).toContain('das Testskript ist abgebrochen (65): kein Xcode');
    await pass(day(28, 3, 11), r);
    expect(calls).toHaveLength(2);
    expect(log.at(-1)).toContain('heute nicht möglich');
    await pass(day(28, 12), r);
    expect(calls).toHaveLength(2);
    expect(tickets()).toEqual([]);
    expect(existsSync(join(stateDir(), 'vm-app.json'))).toBe(false);
  });

  it('runs next to the passes of the script and gives the VM back when the script ends', async () => {
    now = day(28);
    hangs = true;
    let passes = 0;
    await runner().run(() => ++passes > 40);
    expect(calls).toEqual([[]]);
    expect(killed).toBe(2);
    expect(existsSync(join(stateDir(), 'vm-app.json'))).toBe(false);
  });

  it('a newer version of the script (t173): the restart waits for the full tests, new ones do not start', async () => {
    const upgrade = (from: () => boolean) => ({ pending: () => from() ? '9.9.9' : null });
    now = day(28);
    expect(await runner(upgrade(() => calls.length > 0)).run()).toBe('9.9.9');
    expect(log.some(l => l.includes('Volle Tests grün'))).toBe(true);
    expect(existsSync(join(stateDir(), 'vm-app.json'))).toBe(false);

    commit('app.txt', 'zwei\n', 't5: neu');
    now = day(29);
    expect(await runner(upgrade(() => true)).run()).toBe('9.9.9');
    expect(calls).toHaveLength(1);
  });
});

describe('red tests', () => {
  it('red once, green alone: counts as green', async () => {
    red = [['UI/testBlende'], []];
    await pass(day(28));
    expect(calls).toEqual([[], ['UI/testBlende']]);
    expect(tickets()).toEqual([]);
    expect(log.at(-1)).toContain('Volle Tests grün');
  });

  it('the build fails once: the tests behind it still count, and their red ones are repeated too', async () => {
    red = [['Bauen'], ['UI/testBlende'], []];
    await pass(day(28));
    expect(calls).toEqual([[], ['Bauen'], ['UI/testBlende']]);
    expect(log.at(-1)).toContain('Volle Tests grün: 4 Tests');

    commit('app.txt', 'zwei\n', 't5: neu');
    red = [['Bauen'], ['UI/testBlende'], ['UI/testBlende']];
    await pass(day(29));
    expect(tickets()).toHaveLength(1);
    expect(ticket()).toContain('Test rot: UI/testBlende');
  });

  it('red twice: one ticket in In Progress with message and suspects', async () => {
    await pass(day(28));
    commit('app.txt', 'zwei\n', 'Merge pull request #9 from owner/t54');
    commit('app.txt', 'drei\n', 't157: Karte');
    red = [['UI/testBlende', 'Kern/a']];
    await pass(day(29));
    expect(tickets()).toHaveLength(1);
    const text = ticket();
    expect(text).toMatch(/^status: In Progress$/m);
    expect(text).toMatch(/^category: BUG$/m);
    expect(text).toContain('Test rot: Kern/a und 1 weitere');
    expect(text).toContain('- UI/testBlende: Soll 3, ist 4');
    expect(text).toContain('Seitdem auf main: t157, t54.');
    expect(text).toContain('[ASSIGNEE] ki');
  });

  it('no endless loop: never a second ticket for a test until it was green again', async () => {
    red = [['UI/testBlende']];
    await pass(day(27));
    const [file] = tickets();
    const id = file.match(/^t\d+/)![0];
    // Unchanged code: not even tested again.
    await pass(day(28));
    expect(calls).toHaveLength(2);
    // Still open while other tickets go on.
    commit('app.txt', 'zwei\n', 't5: neu');
    await pass(day(29));
    expect(tickets()).toHaveLength(1);
    expect(ticket(file)).toMatch(/^status: In Progress$/m);
    // "Fixed", but red again: back to the user.
    writeFileSync(join(board, 'tasks', file), ticket(file).replace('- [ ]', '- [x]'));
    expect(moveTaskToColumnDetailed(join(board, '.kandown'), id, 'Done').ok).toBe(true);
    commit('app.txt', 'drei\n', `${id}: behoben`);
    await pass(day(30));
    expect(tickets()).toHaveLength(1);
    expect(ticket(file)).toMatch(/^status: Todo$/m);
    expect(ticket(file)).toMatch(/^assignee: Human$/m);
    expect(ticket(file)).toContain('kein neues Ticket');
    // Green, and red later: that is a new failure.
    red = [[]];
    commit('app.txt', 'vier\n', 't6: neu');
    await pass(day(31));
    writeFileSync(join(board, 'tasks', file), ticket(file).replace(/^status: .*$/m, 'status: Done'));
    red = [['UI/testBlende']];
    commit('app.txt', 'fünf\n', 't7: neu');
    await pass(new Date(2027, 0, 1, 3));
    expect(tickets()).toHaveLength(2);
  });

  it('takes the ticket the AI made during a run, by the whole name of the test', async () => {
    const write = (id: string, test: string) => writeFileSync(join(board, 'tasks', `${id}.md`), `---\nid: ${id}\ntitle: "Test rot: ${test}"\nstatus: In Progress\n---\n\nText\n`);
    write('t1', 'UI/testBlendenDauer');
    red = [['UI/testBlende']];
    await pass(day(28));
    expect(tickets()).toHaveLength(2);
    rmSync(join(stateDir()), { recursive: true });
    await pass(day(28));
    expect(tickets()).toHaveLength(2);
  });
});

describe('release candidate', () => {
  it('Saturday 9:00: the last green state, after the full tests of the day', async () => {
    await pass(day(24));
    expect(head(RC_BRANCH)).toBe('');
    const green = head();
    commit('app.txt', 'zwei\n', 't5: neu');
    red = [['Kern/a']];
    await pass(day(25));
    await pass(day(26, 8, 59));
    expect(head(RC_BRANCH)).toBe('');
    await pass(day(26, 9));
    expect(head(RC_BRANCH)).toBe(green);
    expect(log.at(-1)).toContain('alle 3 Tests grün am 24.12. 03:00 Uhr');

    red = [[]];
    commit('app.txt', 'drei\n', 't6: neu');
    await pass(day(29));
    expect(head(RC_BRANCH)).toBe(green);
    // Off on Saturday: made up for on Sunday; the full tests come first.
    commit('app.txt', 'vier\n', 't7: neu');
    await pass(new Date(2027, 0, 3, 11));
    expect(calls.length).toBe(5);
    expect(head(RC_BRANCH)).toBe(head());
  });

  it('waits while the full tests wait for the VM', async () => {
    await pass(day(24));
    commit('app.txt', 'zwei\n', 't5: neu');
    vmOn = true; // started by hand
    await pass(day(26, 9, 30));
    expect(head(RC_BRANCH)).toBe('');
    vmOn = false;
    await pass(day(26, 10));
    expect(head(RC_BRANCH)).toBe(head());
  });

  it('was never green: no branch, asked again next Saturday', async () => {
    red = [['Kern/a']];
    await pass(day(24));
    await pass(day(26, 9));
    expect(head(RC_BRANCH)).toBe('');
    expect(log.at(-1)).toContain('noch keinen Stand');
  });

  it('dates and names', () => {
    expect(lastSaturday(day(26, 9))).toEqual(day(26, 9));
    expect(lastSaturday(day(26, 8))).toEqual(day(19, 9));
    expect(lastSaturday(day(25, 12))).toEqual(day(19, 9));
    expect(lastSaturday(day(27, 1))).toEqual(day(26, 9));
    expect(ticketsIn('Merge pull request #9 from o/t54\nt54: x\nupdating t3\nt5b\n0.59.1: t7')).toEqual(['t54']);
    expect(parseResults('ok\ta\nLärm\nrot\tb\tx\ty\n')).toEqual([{ name: 'a', ok: true, message: '' }, { name: 'b', ok: false, message: 'x y' }]);
  });
});

describe('what a run is told', () => {
  const folders = [{ key: 'app', path: '/x/app-t1', mainBranch: 'main', conflict: false }];
  it.each([{ merge: true }, { mergeWhenComplete: true }, { merge: true, openItems: true }])('test rules in every run that merges: %o', extra => {
    const prompt = buildPrompt({ id: 't1', column: 'Review', resume: false, folders, ...extra });
    expect(prompt.match(/Kein Test zweimal für denselben Stand/g)).toHaveLength(1);
    expect(prompt).toContain('nur die, die zum Ticket passen');
    expect(prompt).toContain("-- . ':!tasks' ':!.kandown'");
    expect(prompt).toContain('Ist er derselbe Stand, der gerade grün war: nicht noch einmal testen');
    expect(prompt).toContain('legst du nie ein weiteres Fehler-Ticket an');
    expect(prompt).not.toMatch(/genau diesen Stand testen|dann alle Tests/);
  });
  it('not in a Backlog check', () => {
    expect(buildPrompt({ id: 't1', column: 'Backlog', resume: false, folders: [], backlogCheck: true })).not.toContain('Welche Tests wann');
  });
});
