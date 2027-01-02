/**
 * @file Card context menu actions (pure planning)
 * @description Decides what the right-click menu on a board card works on and
 * plans its moves, without touching the store or the disk (t91):
 *  → The menu acts on the whole selection when the right-clicked card is part
 *    of it, otherwise on that card alone (same rule as dragging).
 *  → "Rank top" moves the tasks of each column to the top of that column,
 *    keeping their order; "Rank bottom" to the bottom.
 *  → "Clone" places each copy directly below its original: a rank between the
 *    original and the task below it, a new id, title "clone - <old title>".
 *
 * @functions
 *  → contextTargets: ids the menu acts on (selection or the one card)
 *  → groupByColumn: target ids per column, in board order
 *  → rankTopBeforeId: first task of a column that is not moved (top drop spot)
 *  → cloneTitle: "clone - <title>"
 *  → planClones: new id and rank per cloned task
 *
 * @exports ClonePlan, contextTargets, groupByColumn, rankTopBeforeId, cloneTitle, planClones
 * @see src/components/CardContextMenu.tsx
 * @see src/lib/multi-select.ts
 */

import { rankAfterAll, rankForPosition } from './rank';

interface PlanTask { id: string; rank?: unknown }
interface PlanColumn { name: string; tasks: PlanTask[] }

/** 📖 Right-click on a selected card acts on the selection, else on the card. */
export function contextTargets(clickedId: string, selectedIds: string[]): string[] {
  return selectedIds.includes(clickedId) ? [...selectedIds] : [clickedId];
}

/** 📖 Target ids per column, top to bottom as shown on the board. */
export function groupByColumn(columns: PlanColumn[], ids: string[]): Array<{ column: string; ids: string[] }> {
  const wanted = new Set(ids);
  const groups: Array<{ column: string; ids: string[] }> = [];
  for (const column of columns) {
    const inColumn = column.tasks.filter(task => wanted.has(task.id)).map(task => task.id);
    if (inColumn.length) groups.push({ column: column.name, ids: inColumn });
  }
  return groups;
}

/** 📖 Drop spot for "rank top": the first task of the column that does not move. Null = nothing to do. */
export function rankTopBeforeId(column: PlanColumn, movingIds: string[]): string | null {
  const moving = new Set(movingIds);
  return column.tasks.find(task => !moving.has(task.id))?.id ?? null;
}

export function cloneTitle(title: string): string {
  return `clone - ${title}`;
}

export interface ClonePlan { sourceId: string; newId: string; rank: string; column: string }

/**
 * 📖 New ids continue after the highest `t<n>` on the board and in the archive.
 * Each clone sits between its original and the next task of the column; two
 * originals next to each other each get their clone directly below.
 */
export function planClones(columns: PlanColumn[], archived: PlanTask[], ids: string[]): ClonePlan[] {
  const allTasks = [...columns.flatMap(column => column.tasks), ...archived];
  let maxN = -1;
  for (const task of allTasks) {
    const m = task.id.match(/^t(\d+)$/);
    if (m) maxN = Math.max(maxN, parseInt(m[1], 10));
  }
  const allRanks = allTasks.map(task => task.rank);
  const plans: ClonePlan[] = [];
  for (const group of groupByColumn(columns, ids)) {
    const column = columns.find(c => c.name === group.column)!;
    for (const id of group.ids) {
      const index = column.tasks.findIndex(task => task.id === id);
      const original = column.tasks[index];
      const below = column.tasks[index + 1];
      maxN += 1;
      plans.push({
        sourceId: id,
        newId: `t${maxN}`,
        rank: rankForPosition(original.rank, below?.rank, allRanks) || rankAfterAll(allRanks),
        column: group.column,
      });
    }
  }
  return plans;
}
