/**
 * @file Test board of a ticket's branch (t134)
 * @description Lets the user try a change to Kandown before it is merged, like
 * "Open in Xcode" does for an app: the ticket's worktree is started as a board
 * of its own, on this computer, next to the user's real board.
 *
 * 📖 The board is a copy of `examples/test-board` (dummy tickets kept in the
 * repo), made anew on every click, so every branch and every test starts from
 * the same tickets and nothing done there reaches the real ones. It has no
 * ki.json: no run of `kandown ki` ever works on it.
 *
 * 📖 The program is the worktree's own `bin/kandown.js`, in its own process.
 * This daemon only prepares the folder and calls it.
 *
 * @functions
 *  → isKandownCheckout: is the folder a checkout of Kandown itself
 *  → testBoardFolder  : where a ticket's test board lives
 *  → prepareTestBoard : stop the old one, copy the dummy tickets
 *  → openTestBoard    : prepare, start and show in the browser
 * @exports isKandownCheckout, testBoardFolder, prepareTestBoard, openTestBoard
 */

import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { openBrowser } from '../browser.js';
import { readDaemonMetadata, stopProjectDaemon } from '../daemon.js';
import { PKG_ROOT } from '../updater.js';

const run = promisify(execFile);

/** 📖 Boards look for a port from 2050 up; test boards start higher so they never take the real board's address. */
const FIRST_PORT = 2080;

/** Names the worktree a test board was started from, so boards of deleted worktrees can be stopped. */
const SOURCE_FILE = 'worktree.txt';

const DUMMY_BOARD = join('examples', 'test-board');

export function isKandownCheckout(folder: string): boolean {
  try {
    const pkg = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { name?: unknown };
    return pkg.name === 'kandown' && existsSync(join(folder, 'bin', 'kandown.js'));
  } catch {
    return false;
  }
}

/** 📖 The folder name is the project name the board shows, so the tab says which ticket it is. */
export function testBoardFolder(stateDir: string, id: string): string {
  return join(stateDir, 'testboards', `Testboard-${id}`);
}

/** Boards whose worktree is gone (ticket done) would run until the next restart of the computer. */
async function removeOrphans(root: string): Promise<void> {
  if (!existsSync(root)) return;
  for (const name of readdirSync(root)) {
    const folder = join(root, name);
    const source = join(folder, '.kandown', SOURCE_FILE);
    if (!existsSync(source) || existsSync(readFileSync(source, 'utf8').trim())) continue;
    await stopProjectDaemon(join(folder, '.kandown'));
    rmSync(folder, { recursive: true, force: true });
  }
}

/** Returns the port the board had, so an open tab stays valid after a second click. */
export async function prepareTestBoard(worktree: string, folder: string, fallback = PKG_ROOT): Promise<number> {
  if (!existsSync(join(worktree, 'dist', 'index.html'))) {
    throw new Error(`${basename(worktree)} is not built yet (dist/index.html is missing). Run "npm ci && npx vite build" there.`);
  }
  // 📖 A branch may bring its own dummy tickets; branches from before t134 have none and get those of the running version.
  const dummies = [worktree, fallback].map(root => join(root, DUMMY_BOARD)).find(existsSync);
  if (!dummies) throw new Error(`No dummy tickets found (${DUMMY_BOARD})`);

  await removeOrphans(dirname(folder));
  const kandownDir = join(folder, '.kandown');
  const port = readDaemonMetadata(kandownDir)?.port ?? FIRST_PORT;
  await stopProjectDaemon(kandownDir);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  cpSync(dummies, folder, { recursive: true });
  writeFileSync(join(kandownDir, SOURCE_FILE), `${worktree}\n`);
  return port;
}

/** 📖 Clicks on the same ticket run one after the other: a second one must not delete the folder under the first. */
const running = new Map<string, Promise<void>>();

export function openTestBoard(worktree: string, folder: string): Promise<void> {
  const active = running.get(folder);
  if (active) return active;
  const started = start(worktree, folder).finally(() => running.delete(folder));
  running.set(folder, started);
  return started;
}

async function start(worktree: string, folder: string): Promise<void> {
  const port = await prepareTestBoard(worktree, folder);
  const kandownDir = join(folder, '.kandown');
  await run(process.execPath, [
    join(worktree, 'bin', 'kandown.js'), '--no-update-check', 'daemon', 'start', '--path', kandownDir, '--port', String(port),
  ], { cwd: folder, env: { ...process.env, KANDOWN_NO_UPDATE: '1' }, timeout: 20_000 });
  const url = readDaemonMetadata(kandownDir)?.url;
  if (!url) throw new Error('The test board did not start');
  if (process.env.KANDOWN_NO_OPEN !== '1') openBrowser(url);
}
