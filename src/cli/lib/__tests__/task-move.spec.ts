/**
 * @file Managed backend task move integration tests
 * @description Exercises the Node move coordinator against real task files and
 * a real jiti-loaded extension. The suite proves dependency and extension gate
 * refusals happen before writes, then verifies successful moves preserve order.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadExtensionHost } from '../extensions-cli';
import { createServeServer } from '../server';
import { moveTaskWithGates } from '../task-move';
import { blockBeforeId, blockMoveSteps, orderByRank } from '../../../lib/multi-select';
import { readBoard } from '../board-reader';
import { isValidRank } from '../../../lib/rank';
import { parseTaskFile } from '../../../lib/parser';
import { serializeTaskFile } from '../../../lib/serializer';
import type { TaskFrontmatter } from '../../../lib/types';
import { extensionStateDir } from '../../../lib/extensions/state';

let projectDir: string;
let kandownDir: string;

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'kandown-web-move-'));
  kandownDir = join(projectDir, '.kandown');
  mkdirSync(join(kandownDir, 'extensions', 'burndown'), { recursive: true });
  mkdirSync(join(projectDir, 'tasks'), { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({
    board: { columns: ['Backlog', 'In Progress', 'Done'] },
    extensions: { restricted: true },
  }));
  writeFileSync(join(kandownDir, 'extensions', 'burndown', 'manifest.json'), JSON.stringify({
    id: 'burndown',
    name: 'Burndown',
    version: '1.0.0',
    apiVersion: 1,
    permissions: ['read:tasks', 'write:field:plugins.burndown.*'],
  }));
  writeFileSync(join(kandownDir, 'extensions', 'burndown', 'index.ts'), `
    export default function (kd) {
      kd.contributeField({ key: 'points', label: 'Story points', type: 'number', badge: (value) => value ? 'P' + value : null });
      kd.contributeWebPanel({ id: 'chart', title: 'Burndown', entry: './web.js' });
      kd.contributeGate({
        on: 'task:beforeMove',
        to: 'Done',
        handler: async (event) => {
          await new Promise(resolve => setTimeout(resolve, 20));
          if (!event.task.plugins?.burndown?.points) {
            return { block: true, reason: 'Story points are required.' };
          }
        },
      });
    }
  `);
  writeFileSync(join(kandownDir, 'extensions', 'burndown', 'web.js'), `export const panels = { chart: () => null };`);
});

afterEach(() => {
  rmSync(join(extensionStateDir(projectDir), '..'), { recursive: true, force: true });
  if (existsSync(projectDir)) rmSync(projectDir, { recursive: true, force: true });
});

function writeTask(id: string, frontmatter: Partial<TaskFrontmatter>): void {
  writeFileSync(join(projectDir, 'tasks', `${id}.md`), serializeTaskFile({
    id,
    title: id,
    status: 'In Progress',
    ...frontmatter,
  }, `# ${id}\n\n## Subtasks\n\n- [x] Tested\n`));
}

function columnIds(name: string): string[] {
  return readBoard(kandownDir).columns.find(column => column.name === name)?.tasks.map(task => task.id) ?? [];
}

function readFrontmatter(id: string): TaskFrontmatter {
  return parseTaskFile(readFileSync(join(projectDir, 'tasks', `${id}.md`), 'utf8')).frontmatter;
}

async function enabledHost() {
  const host = await loadExtensionHost(kandownDir);
  expect(await host.enable('burndown')).toBe(true);
  return host;
}

async function withServer(run: (baseUrl: string) => Promise<void>): Promise<void> {
  const server = createServeServer(kandownDir);
  await new Promise<void>((resolveListen, rejectListen) => {
    server.once('error', rejectListen);
    server.listen(0, '127.0.0.1', resolveListen);
  });
  try {
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Expected a TCP server address');
    await run(`http://127.0.0.1:${address.port}`);
  } finally {
    await new Promise<void>((resolveClose, rejectClose) => {
      server.close((error) => error ? rejectClose(error) : resolveClose());
    });
  }
}

describe('moveTaskWithGates', () => {
  it('returns a dependency reason and leaves the task unchanged', async () => {
    writeTask('t1', { depends_on: ['t2'] });
    writeTask('t2', { status: 'Backlog' });
    const result = await moveTaskWithGates(await enabledHost(), kandownDir, 't1', 'Done');

    expect(result).toMatchObject({
      ok: false,
      kind: 'dependency',
      blockedBy: ['t2'],
    });
    expect(result.ok ? '' : result.reason).toMatch(/blocked by t2/);
    expect(readFrontmatter('t1').status).toBe('In Progress');
  });

  it('returns the extension reason and leaves the task unchanged', async () => {
    writeTask('t1', {});
    const result = await moveTaskWithGates(await enabledHost(), kandownDir, 't1', 'Done');

    expect(result).toMatchObject({ ok: false, kind: 'extension' });
    expect(result.ok ? '' : result.reason).toMatch(/Story points are required/);
    expect(readFrontmatter('t1').status).toBe('In Progress');
  });

  it('moves a valid task, ranks it between its new neighbours and writes only the moved task', async () => {
    // 📖 Global rank (src/lib/rank.ts): Jira-style priority by position. The
    // neighbours keep their files untouched (no renumbering on a move).
    writeTask('t1', { order: 0, plugins: { burndown: { points: 3 } } });
    writeTask('t2', { order: 1 });
    writeTask('t3', { status: 'Done', order: 0, plugins: { burndown: { points: 1 } } });
    const before2 = readFileSync(join(projectDir, 'tasks', 't2.md'), 'utf8');
    const before3 = readFileSync(join(projectDir, 'tasks', 't3.md'), 'utf8');
    const result = await moveTaskWithGates(await enabledHost(), kandownDir, 't1', 'Done', 0);

    expect(result).toEqual({ ok: true, from: 'In Progress', to: 'Done', failedIds: [] });
    expect(readFrontmatter('t1')).toMatchObject({ status: 'Done' });
    expect(isValidRank(readFrontmatter('t1').rank)).toBe(true);
    expect(columnIds('Done')).toEqual(['t1', 't3']);
    expect(columnIds('In Progress')).toEqual(['t2']);
    expect(readFileSync(join(projectDir, 'tasks', 't2.md'), 'utf8')).toBe(before2);
    expect(readFileSync(join(projectDir, 'tasks', 't3.md'), 'utf8')).toBe(before3);
  });

  it('keeps the rank when a task is dropped into an empty column (priority stays)', async () => {
    writeTask('t1', { rank: 'a0', plugins: { burndown: { points: 1 } } });
    writeTask('t2', { rank: 'a1', plugins: { burndown: { points: 1 } } });
    await moveTaskWithGates(await enabledHost(), kandownDir, 't2', 'Done', 0);
    expect(readFrontmatter('t2')).toMatchObject({ status: 'Done', rank: 'a1' });
  });

  it('drops a task between two ranked tasks and keeps their ranks', async () => {
    writeTask('t1', { status: 'Backlog', rank: 'a0', plugins: { burndown: { points: 1 } } });
    writeTask('t2', { status: 'Backlog', rank: 'a1', plugins: { burndown: { points: 1 } } });
    writeTask('t3', { plugins: { burndown: { points: 1 } } });
    await moveTaskWithGates(await enabledHost(), kandownDir, 't3', 'Backlog', 1);
    expect(columnIds('Backlog')).toEqual(['t1', 't3', 't2']);
    expect(readFrontmatter('t1').rank).toBe('a0');
    expect(readFrontmatter('t2').rank).toBe('a1');
  });

  it('a drop position in Done does not change the rank: that column is sorted by date (t135)', async () => {
    writeTask('t1', { status: 'Done', rank: 'a0', plugins: { burndown: { points: 1 } } });
    writeTask('t2', { status: 'Done', rank: 'a1', plugins: { burndown: { points: 1 } } });
    writeTask('t3', { rank: 'a5', plugins: { burndown: { points: 1 } } });
    await moveTaskWithGates(await enabledHost(), kandownDir, 't3', 'Done', 1);
    expect(columnIds('Done')).toEqual(['t3', 't1', 't2']);
    expect(readFrontmatter('t3').rank).toBe('a5');
  });

  it('serializes concurrent moves so stale layouts cannot overwrite each other', async () => {
    writeTask('t1', { order: 0, plugins: { burndown: { points: 1 } } });
    writeTask('t2', { order: 1, plugins: { burndown: { points: 2 } } });
    const host = await enabledHost();
    const [first, second] = await Promise.all([
      moveTaskWithGates(host, kandownDir, 't1', 'Done', 0),
      moveTaskWithGates(host, kandownDir, 't2', 'Done', 0),
    ]);
    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    // 📖 Serialized: t1 lands first, then t2 is dropped above it.
    expect(columnIds('Done')).toEqual(['t2', 't1']);
  });

  it('surfaces an extension refusal through the daemon move route', async () => {
    writeTask('t1', {});
    await enabledHost();
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/tasks/t1/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: 'Done' }),
      });
      const result = await response.json() as { ok: boolean; kind?: string; reason?: string };
      expect(response.status).toBe(409);
      expect(result).toMatchObject({ ok: false, kind: 'extension' });
      expect(result.reason).toMatch(/Story points are required/);
      expect(readFrontmatter('t1').status).toBe('In Progress');
    });
  });

  it('reloads the cached host when restricted mode changes in either direction', async () => {
    const host = await enabledHost();
    expect(host.disable('burndown')).toBe(true);
    writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({
      board: { columns: ['Backlog', 'In Progress', 'Done'] },
      extensions: { restricted: false },
    }));

    await withServer(async (baseUrl) => {
      const listExtension = async () => {
        const response = await fetch(`${baseUrl}/api/extensions`);
        const payload = await response.json() as { extensions: Array<{ id: string; health: string; error?: string }> };
        return payload.extensions.find((extension) => extension.id === 'burndown');
      };
      const initial = await listExtension();
      expect(initial?.health, JSON.stringify(initial)).toBe('enabled');

      const setRestricted = async (restricted: boolean) => {
        const response = await fetch(`${baseUrl}/api/config`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            board: { columns: ['Backlog', 'In Progress', 'Done'] },
            extensions: { restricted },
          }),
        });
        expect(response.status).toBe(200);
      };
      await setRestricted(true);
      expect((await listExtension())?.health).toBe('disabled');
      await setRestricted(false);
      expect((await listExtension())?.health).toBe('enabled');
    });
  });

  it('returns serializable field and panel definitions plus grouped badges', async () => {
    writeTask('t1', { plugins: { burndown: { points: 5 } } });
    await enabledHost();
    await withServer(async (baseUrl) => {
      const response = await fetch(`${baseUrl}/api/extensions`);
      const payload = await response.json() as {
        extensions: Array<{ id: string; fields: unknown[]; panels: unknown[] }>;
        badges: Record<string, unknown[]>;
      };
      expect(response.status).toBe(200);
      expect(payload.extensions.find((extension) => extension.id === 'burndown')).toMatchObject({
        fields: [{ extId: 'burndown', key: 'points', label: 'Story points', type: 'number', hasBadge: true }],
        panels: [{ extId: 'burndown', id: 'chart', title: 'Burndown', entry: './web.js' }],
      });
      expect(payload.badges.t1).toEqual([{ extId: 'burndown', fieldKey: 'points', text: 'P5' }]);
      expect(JSON.stringify(payload.extensions)).not.toContain('badge:');
    });
  });

  it('validates field ownership and returns the authoritative plugins namespace', async () => {
    writeTask('t1', {});
    await enabledHost();
    await withServer(async (baseUrl) => {
      const valid = await fetch(`${baseUrl}/api/tasks/t1/field`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ extId: 'burndown', key: 'points', value: 8 }),
      });
      expect(valid.status).toBe(200);
      expect(await valid.json()).toMatchObject({ plugins: { burndown: { points: '8' } } });
      expect(readFrontmatter('t1').plugins).toEqual({ burndown: { points: '8' } });

      const unknown = await fetch(`${baseUrl}/api/tasks/t1/field`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ extId: 'burndown', key: 'other', value: 'nope' }),
      });
      expect(unknown.status).toBe(400);
      expect(await unknown.json()).toMatchObject({ error: expect.stringMatching(/unknown field/) });
    });
  });

  it('persistently quarantines an extension after three browser panel failures', async () => {
    writeTask('t1', {});
    await enabledHost();
    await withServer(async (baseUrl) => {
      for (let failure = 1; failure <= 3; failure++) {
        const response = await fetch(`${baseUrl}/api/extensions/burndown/health`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ outcome: 'failure', message: `panel crash ${failure}` }),
        });
        expect(response.status).toBe(200);
        const health = await response.json() as { health: string; failures: number };
        expect(health.failures).toBe(failure);
        expect(health.health).toBe(failure === 3 ? 'quarantined' : 'enabled');
      }
    });

    const freshHost = await loadExtensionHost(kandownDir);
    expect(freshHost.get('burndown')?.health).toBe('quarantined');
  });
});

describe('multi-drag on real task files (src/lib/multi-select.ts)', () => {
  // 📖 The browser places a block by single moves (moveTaskBlock): the steps
  // from blockMoveSteps, recomputed on the current board before each move.
  async function moveBlock(ids: string[], toCol: string, beforeId: string | null): Promise<void> {
    const host = await loadExtensionHost(kandownDir);
    for (const id of orderByRank(ids, readBoard(kandownDir).columns)) {
      const [step] = blockMoveSteps(readBoard(kandownDir).columns, [id], toCol, beforeId);
      expect((await moveTaskWithGates(host, kandownDir, step.taskId, step.toCol, step.toIndex)).ok).toBe(true);
    }
  }

  it('A, C, E dragged behind D land as a block in rank order: B D A C E', async () => {
    ['A', 'B', 'C', 'D', 'E'].forEach((id, i) => writeTask(id, { status: 'Backlog', rank: `a${i}` }));
    const ids = ['E', 'A', 'C'];
    await moveBlock(ids, 'Backlog', blockBeforeId(columnIds('Backlog'), 'E', ids));
    expect(columnIds('Backlog')).toEqual(['B', 'D', 'A', 'C', 'E']);
    expect(['B', 'D', 'A', 'C', 'E'].every(id => isValidRank(readFrontmatter(id).rank))).toBe(true);
  });

  it('tasks from two columns move together in front of the drop spot of the target column', async () => {
    writeTask('A', { status: 'Backlog', rank: 'a0' });
    writeTask('B', { status: 'Backlog', rank: 'a1' });
    writeTask('X', { status: 'In Progress', rank: 'a2' });
    writeTask('Y', { status: 'In Progress', rank: 'a3' });
    writeTask('Z', { status: 'Done', rank: 'a4' });
    await moveBlock(['Z', 'B'], 'In Progress', 'Y');
    expect(columnIds('In Progress')).toEqual(['X', 'B', 'Z', 'Y']);
    expect(columnIds('Backlog')).toEqual(['A']);
    expect(columnIds('Done')).toEqual([]);
  });
});

