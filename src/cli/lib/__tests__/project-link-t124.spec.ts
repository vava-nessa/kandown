/**
 * @file Link "Open in Xcode": daemon side (t124)
 * @description The daemon opens the project file of the ticket's worktree,
 * without a worktree the one in the main folder (Q.3 C). A repo without
 * "open" in ki.json gets no link; the browser never names a path.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const spawned = vi.hoisted(() => [] as { command: string; args: string[] }[]);
vi.mock('node:child_process', async original => ({
  ...await original<typeof import('node:child_process')>(),
  spawn: (command: string, args: string[]) => {
    spawned.push({ command, args });
    return { on() {}, unref() {} };
  },
}));

import { createServeServer } from '../server';
import { ticketProjects } from '../ki/workspace';

let root: string;
let kandownDir: string;
const PROJECT = 'App/App.xcodeproj';

function config(open: string | undefined = PROJECT) {
  writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({
    worktreeRoot: join(root, 'ki'),
    repos: [
      { key: 'app', path: '.', elements: '*', ...(open ? { open } : {}) },
      { key: 'tool', path: join(root, 'tool'), elements: ['Tool'] },
    ],
  }));
}

function ticket(id: string, element?: string) {
  writeFileSync(join(root, 'main', 'tasks', `${id}.md`), `---\nid: ${id}\ntitle: x\nstatus: Review\n${element ? `element: ${element}\n` : ''}---\n`);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kandown-t124-'));
  kandownDir = join(root, 'main', '.kandown');
  mkdirSync(kandownDir, { recursive: true });
  mkdirSync(join(root, 'main', 'tasks'), { recursive: true });
  mkdirSync(join(root, 'main', PROJECT), { recursive: true });
  mkdirSync(join(root, 'ki', 'app-t1', PROJECT), { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), '{}');
  config();
  ticket('t1');
  ticket('t2');
  ticket('t3', 'Tool');
  spawned.length = 0;
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('t124 which project a ticket opens', () => {
  it('takes the worktree of the ticket', () => {
    expect(ticketProjects(kandownDir, 't1')).toEqual([{ key: 'app', name: 'App.xcodeproj', file: join(root, 'ki', 'app-t1', PROJECT) }]);
  });

  it('takes the main folder without a worktree', () => {
    expect(ticketProjects(kandownDir, 't2')[0].file).toBe(join(root, 'main', PROJECT));
  });

  it('has no link for a repo without "open", an unknown ticket or a path outside the repo', () => {
    expect(ticketProjects(kandownDir, 't3')).toEqual([]);
    expect(ticketProjects(kandownDir, 't99')).toEqual([]);
    config('../../other.xcodeproj');
    expect(ticketProjects(kandownDir, 't1')).toEqual([]);
  });
});

describe('t124 daemon route', () => {
  async function withServer(run: (base: string) => Promise<void>) {
    const server = createServeServer(kandownDir);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('no address');
      await run(`http://127.0.0.1:${address.port}`);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }
  const click = (base: string, id: string, key: string) =>
    fetch(`${base}/api/tasks/${id}/projects`, { method: 'POST', body: JSON.stringify({ key }) });

  it('lists the link without the path and opens worktree or main folder', () => withServer(async base => {
    const list = await fetch(`${base}/api/tasks/t1/projects`);
    expect(await list.json()).toEqual({ projects: [{ key: 'app', name: 'App.xcodeproj' }] });
    expect(await (await click(base, 't1', 'app')).json()).toEqual({ ok: true });
    expect(await (await click(base, 't2', 'app')).json()).toEqual({ ok: true });
    expect(spawned.map(s => s.args)).toEqual([[join(root, 'ki', 'app-t1', PROJECT)], [join(root, 'main', PROJECT)]]);
    if (process.platform === 'darwin') expect(spawned[0].command).toBe('open');
  }));

  it('starts nothing for an unknown repo or a missing project file', () => withServer(async base => {
    expect((await click(base, 't1', '../x')).status).toBe(404);
    rmSync(join(root, 'ki', 'app-t1', PROJECT), { recursive: true });
    expect((await click(base, 't1', 'app')).status).toBe(500);
    expect(spawned).toEqual([]);
  }));
});
