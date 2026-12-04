/**
 * @file Multi-select and multi-drag of tasks
 * @description Selecting several tasks without checkboxes, and moving them
 * together:
 *  → Cmd/Ctrl+click toggles one task (a selected one is deselected).
 *  → Shift+click adds every task between the last clicked one (the anchor)
 *    and the clicked one, inside the same column only. When the anchor is in
 *    another column (or there is none), Shift+click acts like Cmd+click.
 *  → A plain click opens the task and clears the selection (done by the UI).
 *  → Dragging a selected task drags the whole selection. The tasks land as
 *    one block at the drop spot, in their previous rank order (global rank,
 *    src/lib/rank.ts), all in the target column. Dragging a task that is not
 *    selected drags only that task.
 *
 * @functions
 *  → rangeInColumn   — ids between anchor and clicked task (same column) or null
 *  → dragGroup       — the tasks a drag moves
 *  → orderByRank     — ids in rank order (board order for equal / missing ranks)
 *  → blockBeforeId   — first task the block lands in front of (skips moved ones)
 *  → blockMoveSteps  — single moves (task, from, index) that place the block
 * @exports BlockMoveStep, rangeInColumn, dragGroup, orderByRank, blockBeforeId, blockMoveSteps
 */

import { compareRanks, isValidRank } from './rank';

/** 📖 `columnIds` = the visible tasks of one column, top to bottom. */
export function rangeInColumn(columnIds: string[], anchorId: string | null, clickedId: string): string[] | null {
  if (!anchorId) return null;
  const a = columnIds.indexOf(anchorId);
  const b = columnIds.indexOf(clickedId);
  if (a === -1 || b === -1) return null;
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return columnIds.slice(lo, hi + 1);
}

export function dragGroup(draggedId: string, selectedIds: string[]): string[] {
  return selectedIds.length > 1 && selectedIds.includes(draggedId) ? [...selectedIds] : [draggedId];
}

interface RankedColumn {
  name: string;
  tasks: Array<{ id: string; rank?: unknown }>;
}

/** 📖 Board order (columns left to right, top to bottom) breaks ties and places unranked tasks. */
export function orderByRank(ids: string[], columns: RankedColumn[]): string[] {
  const position = new Map<string, number>();
  const rank = new Map<string, unknown>();
  let index = 0;
  for (const column of columns) {
    for (const task of column.tasks) {
      position.set(task.id, index++);
      rank.set(task.id, task.rank);
    }
  }
  return [...ids].sort((a, b) => {
    const ra = rank.get(a);
    const rb = rank.get(b);
    const va = isValidRank(ra);
    const vb = isValidRank(rb);
    if (va && vb) {
      const byRank = compareRanks(ra as string, rb as string);
      if (byRank !== 0) return byRank;
    } else if (va !== vb) {
      return va ? -1 : 1;
    }
    return (position.get(a) ?? Infinity) - (position.get(b) ?? Infinity);
  });
}

/**
 * 📖 The drop spot names the task the dragged card goes in front of. When
 * that task is itself part of the block, the block lands in front of the next
 * task that stays. null = at the end of the column.
 */
export function blockBeforeId(columnIds: string[], beforeId: string | null, movingIds: string[]): string | null {
  if (!beforeId) return null;
  const start = columnIds.indexOf(beforeId);
  if (start === -1) return null;
  const moving = new Set(movingIds);
  return columnIds.slice(start).find(id => !moving.has(id)) ?? null;
}

export interface BlockMoveStep {
  taskId: string;
  fromCol: string;
  toCol: string;
  /** Position in the target column without the moved task (the move API's index). */
  toIndex: number;
}

/**
 * 📖 The block is placed by single moves, one task after the other in rank
 * order, each right in front of `beforeId` (or at the end). The steps are
 * computed on a copy of the board, so each index matches the board as it is
 * after the previous step.
 */
export function blockMoveSteps(
  columns: RankedColumn[],
  ids: string[],
  toCol: string,
  beforeId: string | null,
): BlockMoveStep[] {
  const board = new Map(columns.map(column => [column.name, column.tasks.map(task => task.id)]));
  if (!board.has(toCol)) return [];
  const steps: BlockMoveStep[] = [];
  for (const taskId of orderByRank(ids, columns)) {
    const fromCol = [...board.keys()].find(name => board.get(name)!.includes(taskId));
    if (!fromCol) continue;
    const from = board.get(fromCol)!;
    from.splice(from.indexOf(taskId), 1);
    const target = board.get(toCol)!;
    const at = beforeId ? target.indexOf(beforeId) : -1;
    const toIndex = at === -1 ? target.length : at;
    target.splice(toIndex, 0, taskId);
    steps.push({ taskId, fromCol, toCol, toIndex });
  }
  return steps;
}
