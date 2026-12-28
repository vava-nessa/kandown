/**
 * @file Done column sorted by date (t135)
 * @description On real task files: the last finished task is on top of Done
 * whatever its rank, a task that leaves Done and comes back gets a new date,
 * later edits do not move it, other columns stay in rank order.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createTaskInBoard, moveTaskToColumnDetailed, readBoard, readTask } from '../board-reader';
import { loadExtensionHost } from '../extensions-cli';
import { handleJsonRpc } from '../mcp';
import { moveTaskWithGates } from '../task-move';
import { serializeTaskFile } from '../../../lib/serializer';

let projectDir: string;
let kandownDir: string;

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'kandown-done-'));
  kandownDir = join(projectDir, '.kandown');
  mkdirSync(kandownDir, { recursive: true });
  mkdirSync(join(projectDir, 'tasks'), { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: { columns: ['Todo', 'Review', 'Done'] } }));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime('2026-12-23T10:00:00Z');
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(projectDir, { recursive: true, force: true });
});

function writeTask(id: string, frontmatter: Record<string, unknown>): void {
  writeFileSync(join(projectDir, 'tasks', `${id}.md`), serializeTaskFile({ id, title: id, status: 'Todo', ...frontmatter }, '## Subtasks\n\n- [x] Tested\n'));
}
const ids = (name: string) => readBoard(kandownDir).columns.find(c => c.name === name)?.tasks.map(t => t.id) ?? [];
const fm = (id: string) => readTask(kandownDir, id).frontmatter;
const later = () => vi.setSystemTime(Date.now() + 60_000);

/** The web's move (with drop index) and the CLI / MCP / KI script move. */
const movers: Array<[string, (id: string, to: string) => Promise<boolean>]> = [
  ['web', async (id, to) => (await moveTaskWithGates(await loadExtensionHost(kandownDir), kandownDir, id, to, 1)).ok],
  ['cli/mcp', async (id, to) => moveTaskToColumnDetailed(kandownDir, id, to).ok],
];

describe.each(movers)('Done column by date, moved by %s', (_name, move) => {
  it('puts the last finished task on top, whatever its rank', async () => {
    ['t1', 't2', 't3', 't4'].forEach((id, i) => writeTask(id, { rank: `a${i}` }));
    writeTask('t77', { rank: 'a9' });
    for (const id of ['t3', 't1', 't4', 't2', 't77']) {
      later();
      expect(await move(id, 'Done')).toBe(true);
    }
    expect(ids('Done')).toEqual(['t77', 't2', 't4', 't1', 't3']);
    expect(fm('t77').rank).toBe('a9');
    expect(fm('t2').rank).toBe('a1');
  });

  it('gives a new date when a task leaves Done and comes back', async () => {
    writeTask('t1', { rank: 'a0' });
    writeTask('t2', { rank: 'a1' });
    await move('t1', 'Done');
    const first = fm('t1').done_at;
    later();
    await move('t2', 'Done');
    expect(ids('Done')).toEqual(['t2', 't1']);
    later();
    await move('t1', 'Todo');
    expect(fm('t1').done_at).toBeUndefined();
    later();
    await move('t1', 'Done');
    expect(ids('Done')).toEqual(['t1', 't2']);
    expect(fm('t1').done_at).not.toBe(first);
  });
});

describe('tasks finished before the field existed', () => {
  it('are sorted by updated, below newly finished ones; an edit does not lift them', () => {
    writeTask('t1', { status: 'Done', rank: 'a0', updated: '2026-12-01T10:00:00Z' });
    writeTask('t2', { status: 'Done', rank: 'a1', updated: '2026-12-10T10:00:00Z' });
    writeTask('t3', { rank: 'a2' });
    moveTaskToColumnDetailed(kandownDir, 't3', 'Done');
    expect(ids('Done')).toEqual(['t3', 't2', 't1']);
    later();
    vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    handleJsonRpc(kandownDir, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'add_report', arguments: { id: 't1', report: 'Nachtrag' } } });
    expect(fm('t1').comments).toContain('Nachtrag');
    expect(fm('t1').updated).toBe('2026-12-23T10:01:00Z');
    expect(fm('t1').done_at).toBe('2026-12-01T10:00:00Z');
    expect(ids('Done')).toEqual(['t3', 't2', 't1']);
  });
});

describe('around it', () => {
  it('keeps every other column in rank order', () => {
    writeTask('t1', { status: 'Review', rank: 'a1', updated: '2026-12-20T10:00:00Z' });
    writeTask('t2', { status: 'Review', rank: 'a0', updated: '2026-12-01T10:00:00Z' });
    expect(ids('Review')).toEqual(['t2', 't1']);
  });

  it('dates a task created in Done and hides the field from the card metadata', () => {
    const id = createTaskInBoard(kandownDir, 'Fertig', 'Done');
    expect(fm(id).done_at).toBe('2026-12-23T10:00:00.000Z');
    const card = readBoard(kandownDir).columns.find(c => c.name === 'Done')!.tasks[0]!;
    expect(card.frontmatter).not.toHaveProperty('done_at');
  });
});
