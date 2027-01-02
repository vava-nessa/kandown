/**
 * @file Moving the open task to another column (t98)
 * @description In the open task, a click on the column name under the title
 * ("· Backlog") lists all columns; a click on one moves the task there.
 *
 * 📖 Place in the new column (user, t98 R2 C): the task keeps its rank, so it
 * lands where its rank puts it among the tasks there (as an MCP move does).
 * The move goes through the board's normal move (dependency and plugin rules
 * apply); the server keeps a rank that already fits the spot
 * (rankForPosition), so the index below only has to name that spot.
 *
 * 📖 Undo (t98 R4 A, R5 A): the move is a step in the same Cmd/Ctrl+Z history
 * as the text of the open task, and only while it is open (store.moveOpenTask).
 *
 * @functions
 *  → rankInsertIndex — index in the target column that fits the task's rank
 * @exports rankInsertIndex
 */

import { compareRanks, isValidRank } from './rank';

/** 📖 Number of target tasks ranked before the task; undefined (= bottom) without a rank. */
export function rankInsertIndex(targetTasks: Array<{ rank?: unknown }>, ownRank: unknown): number | undefined {
  if (!isValidRank(ownRank)) return undefined;
  return targetTasks.filter(task => isValidRank(task.rank) && compareRanks(task.rank, ownRank) < 0).length;
}
