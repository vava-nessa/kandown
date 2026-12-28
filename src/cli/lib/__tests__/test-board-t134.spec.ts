/**
 * @file Test board of a ticket's branch (t134)
 * @description A Kandown ticket gets a link that starts its worktree as a
 * board with dummy tickets. Runs the committed bin/kandown.js for real: every
 * click starts from the same tickets, and the real board stays untouched.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServeServer } from '../server';
import { readDaemonMetadata, stopProjectDaemon } from '../daemon';
import { buildPrompt } from '../ki/run';
import { openTestBoard, prepareTestBoard, testBoardFolder } from '../ki/test-board';
import { ticketProjects } from '../ki/workspace';

const REPO = resolve(__dirname, '../../../..');
let root: string;
let kandownDir: string;
let stateDir: string;

/** A folder that looks like a built worktree of Kandown. */
function worktree(id: string, options: { built?: boolean; dummies?: boolean } = {}): string {
  const folder = join(root, 'ki', `kandown-${id}`);
  mkdirSync(folder, { recursive: true });
  cpSync(join(REPO, 'package.json'), join(folder, 'package.json'));
  cpSync(join(REPO, 'bin'), join(folder, 'bin'), { recursive: true });
  symlinkSync(join(REPO, 'node_modules'), join(folder, 'node_modules'));
  if (options.built !== false) {
    mkdirSync(join(folder, 'dist'));
    writeFileSync(join(folder, 'dist', 'index.html'), `<html><head></head><body>branch ${id}</body></html>`);
  }
  if (options.dummies !== false) cpSync(join(REPO, 'examples', 'test-board'), join(folder, 'examples', 'test-board'), { recursive: true });
  return folder;
}

const boardDir = (id: string) => join(testBoardFolder(stateDir, id), '.kandown');

beforeEach(() => {
  process.env.KANDOWN_NO_OPEN = '1';
  root = realpathSync(mkdtempSync(join(tmpdir(), 'kandown-t134-')));
  stateDir = join(root, 'ki', '.laeufe');
  kandownDir = join(root, 'main', '.kandown');
  mkdirSync(kandownDir, { recursive: true });
  mkdirSync(join(root, 'main', 'tasks'), { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), '{}');
  writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({
    worktreeRoot: join(root, 'ki'),
    repos: [{ key: 'kandown', path: join(root, 'fork'), elements: '*' }],
  }));
  for (const id of ['t1', 't2']) writeFileSync(join(root, 'main', 'tasks', `${id}.md`), `---\nid: ${id}\ntitle: real ${id}\nstatus: Review\n---\n`);
});

afterEach(async () => {
  delete process.env.KANDOWN_NO_OPEN;
  const boards = join(stateDir, 'testboards');
  if (existsSync(boards)) for (const name of readdirSync(boards)) await stopProjectDaemon(join(boards, name, '.kandown'));
  rmSync(root, { recursive: true, force: true });
});

describe('t134 which ticket has a test board', () => {
  it('a ticket with a worktree of Kandown, no other one', () => {
    worktree('t1');
    expect(ticketProjects(kandownDir, 't1')).toMatchObject([{ key: 'kandown', testBoard: true }]);
    expect(ticketProjects(kandownDir, 't2')).toEqual([]);
    writeFileSync(join(root, 'ki', 'kandown-t1', 'package.json'), '{"name":"app"}');
    expect(ticketProjects(kandownDir, 't1')).toEqual([]);
  });
});

describe('t134 starting it', () => {
  it('the click in the ticket serves the page of the branch with the dummy tickets', async () => {
    worktree('t1');
    const server = createServeServer(kandownDir);
    await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
    try {
      const url = `http://127.0.0.1:${(server.address() as { port: number }).port}/api/tasks/t1/projects`;
      expect(await (await fetch(url)).json()).toEqual({ projects: [{ key: 'kandown', name: 'Kandown', testBoard: true }] });
      const click = await fetch(url, { method: 'POST', body: JSON.stringify({ key: 'kandown' }) });
      expect(await click.json()).toEqual({ ok: true });
    } finally {
      await new Promise<void>(done => server.close(() => done()));
    }
    const board = readDaemonMetadata(boardDir('t1'))!;
    expect(board.port).toBeGreaterThanOrEqual(2080);
    expect(await (await fetch(board.url)).text()).toContain('branch t1');
    expect(readFileSync(join(root, 'main', 'tasks', 't1.md'), 'utf8')).toContain('real t1');
  }, 40_000);

  it('a second click brings the original tickets back at the same address', async () => {
    const folder = worktree('t1');
    await openTestBoard(folder, testBoardFolder(stateDir, 't1'));
    const first = readDaemonMetadata(boardDir('t1'))!;
    const ticket = join(testBoardFolder(stateDir, 't1'), 'tasks', 't3.md');
    writeFileSync(ticket, 'changed');
    await openTestBoard(folder, testBoardFolder(stateDir, 't1'));
    const second = readDaemonMetadata(boardDir('t1'))!;
    expect(second.port).toBe(first.port);
    expect(second.pid).not.toBe(first.pid);
    expect(readFileSync(ticket, 'utf8')).toContain('offene Rückfragen');
  }, 40_000);

  it('stops and removes the board of a worktree that is gone', async () => {
    const old = worktree('t1');
    await openTestBoard(old, testBoardFolder(stateDir, 't1'));
    const { url } = readDaemonMetadata(boardDir('t1'))!;
    rmSync(old, { recursive: true });
    await prepareTestBoard(worktree('t2'), testBoardFolder(stateDir, 't2'));
    expect(existsSync(testBoardFolder(stateDir, 't1'))).toBe(false);
    await expect(fetch(url)).rejects.toThrow();
  }, 40_000);

  it('says so when the branch is not built, and takes the dummy tickets of the running version for older branches', async () => {
    await expect(prepareTestBoard(worktree('t1', { built: false }), testBoardFolder(stateDir, 't1'))).rejects.toThrow('not built');
    await prepareTestBoard(worktree('t2', { dummies: false }), testBoardFolder(stateDir, 't2'), REPO);
    expect(existsSync(join(testBoardFolder(stateDir, 't2'), 'tasks', 't1.md'))).toBe(true);
  });
});

describe('t134 the AI knows about it', () => {
  const prompt = (path: string, merge = false) => buildPrompt({
    id: 't1', column: 'In Progress', resume: false, merge, folders: [{ key: 'kandown', path, mainBranch: 'main', conflict: false }],
  });
  it('only in a run that works on Kandown', () => {
    const folder = worktree('t1');
    expect(prompt(folder)).toContain('Testboard öffnen');
    expect(prompt(folder, true)).not.toContain('Testboard öffnen');
    expect(prompt(join(root, 'fork'))).not.toContain('Testboard öffnen');
  });
});
