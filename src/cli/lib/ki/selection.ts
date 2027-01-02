/**
 * @file Auswahl (building block 2 of `kandown ki`, t107): which ticket next
 * @description Columns with the checkbox "AI works in this column" (t107
 * Q.13 A), from right to left (Q.11 A), inside a column by rank. A ticket
 * with assignee "Human" or "Money" (t125) is left alone, except in the active column (In
 * Progress), which the AI always takes (Q.12 D, Q.18 B). In the review
 * column (t127, t150) the DODs and questions decide instead of the ticket's
 * assignee: a ticket is taken while something open is the AI's or nobody's,
 * also next to open items of the user, and when nothing is open at all (to be
 * merged). When everything open is the user's, it waits (no run, no cost). The caller passes the tickets that are excluded right
 * now (live run, pause, error, € limit used up in Review).
 *
 * Next to a run that is on, only a ticket that does not cross it may start
 * (t130): `crossingRun` compares the two tickets with all their dependencies,
 * over every level.
 *
 * In the Backlog (t143) only new tickets are taken, each one once, and only
 * when nobody has changed them for a while (`readyForBacklogCheck`).
 *
 * @exports PickResult, readyInReview, pickNext, BACKLOG_QUIET_MINUTES, readyForBacklogCheck, crossingRun, isMoney, isUsersTicket
 */

import { isChecklistComplete } from '../../../lib/checklist.js';
import { resolveColumnRole } from '../../../lib/config.js';
import { resolveDependencyStatus } from '../../../lib/dependencies.js';
import { compareRanks, isValidRank } from '../../../lib/rank.js';
import type { KandownConfig } from '../../../lib/types.js';
import { ASSIGNEE_HUMAN, ASSIGNEE_MONEY, type KiTask } from './types.js';

function taskNumber(id: string): number {
  const n = Number(id.replace(/^\D+/, ''));
  return Number.isFinite(n) ? n : Number.MAX_SAFE_INTEGER;
}

function byRank(a: KiTask, b: KiTask): number {
  const ra = isValidRank(a.rank) ? a.rank : null;
  const rb = isValidRank(b.rank) ? b.rank : null;
  if (ra && rb && ra !== rb) return compareRanks(ra, rb);
  if (ra && !rb) return -1;
  if (!ra && rb) return 1;
  return taskNumber(a.id) - taskNumber(b.id);
}

/** The ticket is with the user: "Human", or "Money" (t125), which has no other meaning of its own. */
/** t125: the € limit of the ticket was used up. */
export function isMoney(assignee: string | undefined): boolean {
  return (assignee ?? '').trim().toLowerCase() === ASSIGNEE_MONEY.toLowerCase();
}

export function isUsersTicket(assignee: string | undefined): boolean {
  const name = (assignee ?? '').trim().toLowerCase();
  return name === ASSIGNEE_HUMAN.toLowerCase() || isMoney(assignee);
}

/** t143 Q.3 A: a new ticket is checked once it has not been changed for this long; the user may still be writing. */
export const BACKLOG_QUIET_MINUTES = 10;

/**
 * t143: may the Backlog check take this ticket now? Created on `since` or later,
 * never checked, unchanged for BACKLOG_QUIET_MINUTES. A ticket without a
 * creation day counts as new, so it is not left out silently.
 */
export function readyForBacklogCheck(task: KiTask, since: string, now: number): boolean {
  if (task.backlogChecked) return false;
  if (task.created && task.created.slice(0, 10) < since) return false;
  return now - (task.changedAt ?? 0) >= BACKLOG_QUIET_MINUTES * 60_000;
}

export interface PickResult {
  task: KiTask | null;
  column?: string;
}

/** t150: the AI has something to do in Review: an open item that is not the user's, or a complete ticket to merge. */
export function readyInReview(task: KiTask): boolean {
  const list = task.checklist;
  return !!list && (list.open > (task.openForHuman ?? 0) || isChecklistComplete(list));
}

/** Picks the next ticket: checked columns from right to left, inside a column by rank. */
export function pickNext(
  tasks: KiTask[],
  config: Pick<KandownConfig, 'board'>,
  skip: (id: string) => boolean,
): PickResult {
  const columns = [...config.board.columns].reverse();
  for (const column of columns) {
    const meta = config.board.columnMeta?.[column];
    if (!meta?.aiWorks) continue;
    const role = resolveColumnRole(config, column);
    const candidates = tasks
      .filter(t => !t.archived && t.status.toLowerCase() === column.toLowerCase())
      .filter(t => !skip(t.id))
      .sort(byRank);
    for (const task of candidates) {
      if (role === 'review') {
        if (!readyInReview(task)) continue;
      } else if (isUsersTicket(task.assignee) && role !== 'active') continue;
      return { task, column };
    }
  }
  return { task: null };
}

/** The ticket and everything it depends on, over every level (a circle ends by itself). */
function withDependencies(id: string, byId: Map<string, KiTask>): Set<string> {
  const seen = new Set<string>([id]);
  // 📖 A Set also visits what is added while it is walked.
  for (const current of seen) for (const dep of byId.get(current)?.dependsOn ?? []) seen.add(dep);
  return seen;
}

/**
 * t130: the running ticket that crosses `id`, or null when `id` may run next
 * to all of them. Two tickets cross when one depends on the other or both
 * depend on the same unfinished ticket.
 * 📖 A shared dependency in Done, archived or unknown does not count: nobody
 * works on it any more. The dependencies behind it are still followed, and a
 * running ticket always counts, whatever its column (a merge run ends in Done).
 */
export function crossingRun(
  id: string,
  running: Iterable<string>,
  tasks: KiTask[],
  config: Pick<KandownConfig, 'board'>,
): string | null {
  const byId = new Map(tasks.map(t => [t.id, t]));
  const status = resolveDependencyStatus(tasks.map(t => ({ id: t.id, status: t.status, archived: t.archived, depends_on: t.dependsOn })), config);
  const own = withDependencies(id, byId);
  for (const other of running) {
    for (const shared of withDependencies(other, byId)) {
      if (own.has(shared) && (shared === other || shared === id || status.get(shared)?.resolved === false)) return other;
    }
  }
  return null;
}
