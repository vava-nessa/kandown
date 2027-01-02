/**
 * @file The Backlog check of `kandown ki` (t143)
 * @description Which tickets it takes (new, unchecked, quiet for ten minutes),
 * how each end is written into the ticket, and how the answers are carried out
 * from In Progress. Real board files, real git, the real MCP path with the
 * shipped gate for Done; Claude Code is replaced by a function.
 */

import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extensionStateDir } from '../../../lib/extensions/state';
import { parseTaskFile } from '../../../lib/parser';
import { parseSessions } from '../../../lib/sessions';
import { moveTaskToColumnDetailed } from '../board-reader';
import { loadExtensionHost } from '../extensions-cli';
import { KiRunner } from '../ki/control';
import { readyForBacklogCheck } from '../ki/selection';
import { DEFAULT_BACKLOG_SINCE, loadKiSettings } from '../ki/settings';
import type { KiDeps, KiTask } from '../ki/types';
import { handleJsonRpc } from '../mcp';

const NOW = new Date('2026-12-25T18:00:00Z');
const minutesAgo = (n: number) => new Date(NOW.getTime() - n * 60_000);

let root: string;
let board: string;
let kandownDir: string;
let calls: { prompt: string; args: string[] }[];

const git = (args: string[], cwd: string) =>
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });

function writeTask(id: string, extra: Record<string, string> = {}, body = 'Text\n') {
  const file = join(board, 'tasks', `${id}.md`);
  const fields = { id, title: `Ticket ${id}`, status: 'Backlog', created: '2026-12-24', updated: '2026-12-24T21:00:00Z', ...extra };
  writeFileSync(file, `---\n${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n\n${body}`);
  utimesSync(file, minutesAgo(60), minutesAgo(60));
}
const read = (id: string) => parseTaskFile(readFileSync(join(board, 'tasks', `${id}.md`), 'utf8'));
const fm = (id: string) => read(id).frontmatter;

function runner(behaviour: (ticket: string) => number | Promise<number>, ki: Record<string, unknown> = {}): KiRunner {
  writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({
    worktreeRoot: join(root, 'ki'), claudeProjectsDir: join(root, 'cp'),
    repos: [{ key: 'app', path: '.', mainBranch: 'main', elements: '*' }], ...ki,
  }));
  const deps: KiDeps = {
    now: () => NOW,
    sleep: async () => {},
    spawnClaude(args) {
      const prompt = args[args.indexOf('-p') + 1];
      calls.push({ prompt, args });
      return { pid: 1000 + calls.length, stop: () => {}, done: Promise.resolve(behaviour(prompt.match(/Ticket (t\d+)/)![1])) };
    },
    git: (args, cwd) => git(args, cwd),
    isClaudeAlive: () => false,
    newSessionId: () => `s${calls.length}`,
    log: () => {},
  };
  return new KiRunner(kandownDir, 'auto', loadKiSettings(kandownDir, root), deps);
}

async function mcp(name: string, args: Record<string, unknown>): Promise<{ error?: { message: string } }> {
  const lines: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array) => { lines.push(String(chunk)); return true; }) as typeof process.stdout.write);
  await handleJsonRpc(kandownDir, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  await vi.waitFor(() => expect(lines.length).toBeGreaterThan(0));
  spy.mockRestore();
  return JSON.parse(lines.join(''));
}

beforeEach(() => {
  calls = [];
  root = mkdtempSync(join(tmpdir(), 'ki-t143-'));
  board = join(root, 'projekt');
  kandownDir = join(board, '.kandown');
  mkdirSync(join(board, 'tasks'), { recursive: true });
  mkdirSync(kandownDir, { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: {
    taskFilenames: 'id',
    columns: ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'],
    columnMeta: {
      Backlog: { role: 'backlog', instructions: 'Eigener Auftrag.', aiWorks: true }, Todo: { role: 'ready' },
      'In Progress': { role: 'active', aiWorks: true }, Review: { role: 'review', aiWorks: true }, Done: { role: 'terminal' },
    },
  } }));
  git(['init', '-q', '-b', 'main'], board);
  writeFileSync(join(board, 'a.txt'), 'eins\n');
  git(['add', 'a.txt'], board);
  git(['commit', '-q', '-m', 'start'], board);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(join(extensionStateDir(board), '..'), { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

describe('which tickets are taken', () => {
  const task = (extra: Partial<KiTask> = {}): KiTask =>
    ({ id: 't1', status: 'Backlog', archived: false, elements: [], created: '2026-12-23', changedAt: minutesAgo(10).getTime(), ...extra });
  const ready = (extra: Partial<KiTask> = {}) => readyForBacklogCheck(task(extra), DEFAULT_BACKLOG_SINCE, NOW.getTime());

  it('created from 23.12. on, never checked, unchanged for ten minutes', () => {
    expect(ready()).toBe(true);
    expect(ready({ created: '2026-12-22' })).toBe(false);
    expect(ready({ backlogChecked: true })).toBe(false);
    expect(ready({ changedAt: minutesAgo(9).getTime() })).toBe(false);
    expect(ready({ created: undefined })).toBe(true);
  });

  it('on the board: old, Human, checked and just edited tickets stay untouched', async () => {
    writeTask('t1', { created: '2026-12-05' });
    writeTask('t2', { assignee: 'Human' });
    writeTask('t3', { backlog_checked: '2026-12-24T22:00:00Z' });
    writeTask('t4', { updated: '2026-12-25T17:55:00Z' });
    writeTask('t5');
    utimesSync(join(board, 'tasks', 't5.md'), minutesAgo(2), minutesAgo(2)); // edited outside the board
    expect(await runner(() => 0).step()).toBe('idle');
    expect(calls).toHaveLength(0);
  });

  it('"backlogAb" in ki.json moves the first day; a wrong value keeps the default', async () => {
    writeTask('t1', { created: '2026-12-05' });
    expect(await runner(() => 0, { backlogAb: 'gestern' }).step()).toBe('idle');
    expect(await runner(() => 0, { backlogAb: '2026-12-01' }).step()).toBe('checked');
  });
});

describe('ends of a check', () => {
  it('no finding: stays in the Backlog, Human, checked once', async () => {
    writeTask('t1');
    const r = runner(() => 0);
    expect(await r.step()).toBe('checked');
    expect(fm('t1')).toMatchObject({ status: 'Backlog', assignee: 'Human', backlog_checked: NOW.toISOString() });
    expect(parseSessions(fm('t1').sessions)[0].note).toBe('beendet: geprüft');
    // Also without the assignee it is not taken a second time.
    writeTask('t1', { backlog_checked: String(fm('t1').backlog_checked) });
    expect(await runner(() => 0).step()).toBe('idle');
  });

  it('questions: Todo, Human, checked', async () => {
    writeTask('t1');
    expect(await runner(id => { moveTaskToColumnDetailed(kandownDir, id, 'Todo'); return 0; }).step()).toBe('questions');
    expect(fm('t1')).toMatchObject({ status: 'Todo', assignee: 'Human' });
    expect(fm('t1').backlog_checked).toBeTruthy();
  });

  it('a crashed check does not count as checked', async () => {
    writeTask('t1');
    expect(await runner(() => 1).step()).toBe('aborted');
    expect(fm('t1').backlog_checked).toBeUndefined();
    expect(fm('t1').status).toBe('Backlog');
  });

  it('the prompt only checks: no building, no commits, with the text of the column', async () => {
    writeTask('t1');
    await runner(() => 0).step();
    const { prompt } = calls[0];
    for (const part of ['Eigener Auftrag.', 'Baue nichts', 'Dubletten', 'add_question', 'add_dependencies', 'nach „Todo“']) expect(prompt).toContain(part);
    for (const part of ['PR erstellen', 'Zuständigkeit der DODs', 'fertig → „Review“']) expect(prompt).not.toContain(part);
  });
});

describe('answers are carried out from In Progress', () => {
  it('starts an own session and gets the steps; without a check it does not', async () => {
    writeTask('t1');
    await runner(id => { moveTaskToColumnDetailed(kandownDir, id, 'Todo'); return 0; }).step();
    moveTaskToColumnDetailed(kandownDir, 't1', 'In Progress');
    const r = runner(id => { moveTaskToColumnDetailed(kandownDir, id, 'Todo'); return 0; });
    await r.step();
    expect(calls[1].args).toContain('--session-id');
    expect(calls[1].prompt).toContain('kommt aus der Backlog-Prüfung');
    expect(calls[1].prompt).toContain('Regeln für die Arbeit am Ticket');
    // The next round goes on with the session of the work.
    moveTaskToColumnDetailed(kandownDir, 't1', 'In Progress');
    await r.step();
    expect(calls[2].args).toContain('--resume');
    writeTask('t2', { status: 'In Progress' });
    await r.step();
    expect(calls[3].prompt).not.toContain('Backlog-Prüfung');
  });

  it('split as the prompt says: two new tickets in the Backlog, the old one in Done with both dependencies', async () => {
    cpSync(join(process.cwd(), 'examples/extensions/nur-mensch-erledigt'), join(kandownDir, 'extensions/nur-mensch-erledigt'), { recursive: true });
    expect(await (await loadExtensionHost(kandownDir)).enable('nur-mensch-erledigt')).toBe(true);
    writeTask('t138', { status: 'In Progress', backlog_checked: '2026-12-25T10:00:00Z' }, '## Questions\n\n- [x] Q.1: Auftrennen?\n');
    const failed: string[] = [];
    const call = async (name: string, args: Record<string, unknown>) => {
      const { error } = await mcp(name, args);
      if (error) failed.push(`${name}: ${error.message}`);
    };
    const kind = await runner(async id => {
      await call('create_task', { title: 'Thumbnails schneller', status: 'Backlog', body: 'Text' });
      await call('create_task', { title: 'Einsteck-Logo', status: 'Backlog', body: 'Text' });
      await call('add_subtask', { id, text: 'In t139 und t140 aufgetrennt', done: true });
      await call('move_task', { id, status: 'Done' });
      await call('add_dependencies', { id, depends_on: ['t139', 't140'] });
      return 0;
    }).step();
    expect(failed).toEqual([]);
    expect(kind).toBe('moved');
    expect(fm('t138')).toMatchObject({ status: 'Done', depends_on: ['t139', 't140'] });
    for (const id of ['t139', 't140']) {
      expect(fm(id).status).toBe('Backlog');
      expect(fm(id).backlog_checked).toBeUndefined();
    }
  });
});
