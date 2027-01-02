/**
 * @file Done date of a task (t135)
 * @description Owns the `done_at:` frontmatter field: the moment a task was
 * last moved into the Done column (the terminal column of the board). That
 * column is sorted by it, newest on top, instead of by the global rank.
 *
 * 📖 Why not `updated:`? That field changes with every edit, so a typo fix in
 * an old finished task would lift it to the top of Done. `done_at` changes
 * only when the task enters Done; leaving Done removes it, so coming back
 * gives a new date (user decision, t135).
 *
 * 📖 Tasks finished before this field existed have no `done_at`. They are
 * sorted by `updated`, then `created`; the next edit through an interface
 * freezes that value into `done_at`, so the edit itself does not move them.
 *
 * @functions
 *  → isDoneColumn    — is this status the terminal column of the board?
 *  → doneDateOnWrite — frontmatter with `done_at` set, kept or removed
 *  → withDoneDate    — the same, with the columns read from the board config
 *  → doneTime        — epoch ms the Done column is sorted by
 * @exports isDoneColumn, doneDateOnWrite, withDoneDate, doneTime
 * @see src/lib/parser.ts — buildColumnsFromTasks sorts the column
 * @see src/lib/task-meta.ts — the `updated:` field
 */

import { terminalStatus } from './dependencies';
import { taskTimestamp } from './task-meta';
import type { KandownConfig, TaskFrontmatter } from './types';

export function isDoneColumn(status: unknown, config: Pick<KandownConfig, 'board'>): boolean {
  return typeof status === 'string' && status.trim().toLowerCase() === terminalStatus(config).toLowerCase();
}

/**
 * 📖 Call it before `stampUpdated`: a task without a date takes over the old
 * `updated`. Milliseconds are kept, so tasks moved together right after each
 * other still have a clear order.
 */
export function doneDateOnWrite<T extends Partial<TaskFrontmatter>>(frontmatter: T, wasDone: boolean, isDone: boolean): T {
  const next = { ...frontmatter };
  if (!isDone) delete next.done_at;
  else if (!wasDone) next.done_at = new Date().toISOString();
  else if (!next.done_at) next.done_at = next.updated || next.created || new Date().toISOString();
  return next;
}

/** @param from Status before the write; undefined for a new task. */
export function withDoneDate<T extends Partial<TaskFrontmatter>>(frontmatter: T, from: unknown, config: Pick<KandownConfig, 'board'>): T {
  return doneDateOnWrite(frontmatter, isDoneColumn(from, config), isDoneColumn(frontmatter.status, config));
}

export function doneTime(frontmatter: Partial<TaskFrontmatter>): number {
  const parsed = typeof frontmatter.done_at === 'string' ? Date.parse(frontmatter.done_at.trim()) : NaN;
  return Number.isFinite(parsed) ? parsed : taskTimestamp(frontmatter) ?? 0;
}
