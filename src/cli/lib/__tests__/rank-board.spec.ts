/**
 * @file Global rank on a real board
 * @description Jira-style "Rank" by position (src/lib/rank.ts) on task
 * files: columns show tasks in rank order, new tasks go to the bottom, the
 * one-time switch ranks existing tasks by ticket number, and a column change
 * without a drop position (MCP, CLI) keeps the rank.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { assignMissingRanks, createTaskInBoard, moveTaskToColumnDetailed, readBoard, readTask } from '../board-reader';
import { compareRanks, isValidRank, rankAfterAll, rankForPosition } from '../../../lib/rank';
import { serializeTaskFile } from '../../../lib/serializer';

let projectDir: string;
let kandownDir: string;

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'kandown-rank-'));
  kandownDir = join(projectDir, '.kandown');
  mkdirSync(kandownDir, { recursive: true });
  mkdirSync(join(projectDir, 'tasks'), { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: { columns: ['Backlog', 'Todo', 'Done'] } }));
});

afterEach(() => {
  rmSync(projectDir, { recursive: true, force: true });
});

function writeTask(id: string, frontmatter: Record<string, unknown>): void {
  writeFileSync(join(projectDir, 'tasks', `${id}.md`), serializeTaskFile({ id, title: id, status: 'Backlog', ...frontmatter }, ''));
}

function columnIds(name: string): string[] {
  return readBoard(kandownDir).columns.find(column => column.name === name)?.tasks.map(task => task.id) ?? [];
}

describe('columns in rank order', () => {
  it('sorts by rank, not by the old order field', () => {
    writeTask('t1', { rank: 'a2', order: 0 });
    writeTask('t2', { rank: 'a0', order: 1 });
    writeTask('t3', { rank: 'a1', order: 2 });
    expect(columnIds('Backlog')).toEqual(['t2', 't3', 't1']);
  });

  it('puts unranked tasks after ranked ones', () => {
    writeTask('t1', { order: 0 });
    writeTask('t2', { rank: 'a0' });
    expect(columnIds('Backlog')).toEqual(['t2', 't1']);
  });
});

describe('new tasks', () => {
  it('go to the bottom: after every existing rank, in any column', () => {
    writeTask('t1', { rank: 'a0' });
    writeTask('t2', { status: 'Done', rank: 'a5' });
    const id = createTaskInBoard(kandownDir, 'New task');
    const rank = readTask(kandownDir, id).frontmatter.rank as string;
    expect(isValidRank(rank)).toBe(true);
    expect(compareRanks('a5', rank)).toBe(-1);
    expect(columnIds('Backlog')).toEqual(['t1', id]);
  });
});

describe('assignMissingRanks (kandown rank init)', () => {
  it('ranks unranked tasks by ticket number (t0 first) and leaves ranked tasks alone', () => {
    writeTask('t10', {});
    writeTask('t2', { status: 'Todo' });
    writeTask('t0', {});
    writeTask('t5', { rank: 'a0' });
    const before5 = readFileSync(join(projectDir, 'tasks', 't5.md'), 'utf8');
    expect(assignMissingRanks(kandownDir)).toEqual(['t0', 't2', 't10']);
    const ranks = ['t0', 't2', 't10'].map(id => readTask(kandownDir, id).frontmatter.rank as string);
    expect([...ranks].sort(compareRanks)).toEqual(ranks);
    expect(compareRanks('a0', ranks[0])).toBe(-1);
    expect(readFileSync(join(projectDir, 'tasks', 't5.md'), 'utf8')).toBe(before5);
    expect(assignMissingRanks(kandownDir)).toEqual([]);
  });
});

describe('column change without a drop position (MCP, CLI)', () => {
  it('keeps the rank, so the task keeps its place against all others', () => {
    writeTask('t1', { rank: 'a0' });
    writeTask('t2', { rank: 'a1' });
    writeTask('t3', { status: 'Todo', rank: 'a2' });
    expect(moveTaskToColumnDetailed(kandownDir, 't1', 'Todo').ok).toBe(true);
    expect(readTask(kandownDir, 't1').frontmatter.rank).toBe('a0');
    expect(columnIds('Todo')).toEqual(['t1', 't3']);
  });
});

describe('rankAfterAll / rankForPosition', () => {
  it('ignores invalid ranks', () => {
    expect(compareRanks('a1', rankAfterAll(['a0', 'a1', 'P4', null, 3]))).toBe(-1);
  });

  it('ranks between neighbours, or next to the one usable neighbour', () => {
    const mid = rankForPosition('a0', 'a1');
    expect(compareRanks('a0', mid)).toBe(-1);
    expect(compareRanks(mid, 'a1')).toBe(-1);
    expect(compareRanks(rankForPosition(null, 'a1'), 'a1')).toBe(-1);
    expect(compareRanks('a0', rankForPosition('a0', undefined))).toBe(-1);
    expect(compareRanks('a9', rankForPosition(null, null, ['a3', 'a9']))).toBe(-1);
  });

  it('keeps the own rank when it already fits (empty column, or the same spot)', () => {
    expect(rankForPosition(null, null, ['a0', 'a9'], 'a3')).toBe('a3');
    expect(rankForPosition('a2', 'a4', [], 'a3')).toBe('a3');
    expect(rankForPosition('a4', 'a6', [], 'a3')).not.toBe('a3');
  });
});
