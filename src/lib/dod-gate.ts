/**
 * @file Gate in front of the Done column: only tested tickets pass (t126)
 * @description One rule for every way a ticket moves (web, daemon, MCP, CLI,
 * TUI, demo), next to the dependency gate (dependencies.ts):
 *  - open DODs: the move is refused, the ticket stays in its column;
 *  - no DODs at all: there is nothing to test against, so the ticket goes back
 *    to the ready column (Todo) and to the user: "Money" when its last KI run
 *    ended at the € limit (t125), otherwise "Human".
 * Questions do not count, they have their own number. Archiving is not
 * "Done" and is not checked; neither is a move inside the Done column.
 *
 * 📖 Pure: the callers write the file and show the message.
 *
 * @functions
 *  → resolveDodGate: verdict for one move
 *  → returnedFrontmatter: frontmatter of a ticket that goes back
 *  → returnAssignee: "Money" or "Human"
 * @exports DodGateVerdict, DodGateTask, resolveDodGate, returnedFrontmatter, returnAssignee
 * @see src/lib/dependencies.ts
 */

import { resolveColumnNameByRole } from './config';
import { isArchivedStatus, isTerminalStatus } from './dependencies';
import { LIMIT_NOTE } from './ki-limit';
import { parseSessions } from './sessions';
import type { KandownConfig, TaskFrontmatter, TaskProgress } from './types';

export interface DodGateTask {
  id: string;
  /** Column the ticket is in now. */
  status: string;
  /** DOD count without questions; null = no DODs. */
  progress: TaskProgress | null;
  /** The `sessions` frontmatter value. */
  sessions?: unknown;
}

export type DodGateVerdict =
  | { allowed: true }
  | { allowed: false; kind: 'open-dods'; message: string }
  | { allowed: false; kind: 'no-dods'; message: string; returnTo: string; assignee: 'Human' | 'Money' };

/** What happened last decides: the last KI run ended at the € limit, or anything else. */
export function returnAssignee(sessions: unknown): 'Human' | 'Money' {
  const list = parseSessions(sessions);
  return list[list.length - 1]?.note === LIMIT_NOTE ? 'Money' : 'Human';
}

export function resolveDodGate(task: DodGateTask, target: string, config: Pick<KandownConfig, 'board'>): DodGateVerdict {
  if (isArchivedStatus(target) || !isTerminalStatus(target, config) || isTerminalStatus(task.status, config)) {
    return { allowed: true };
  }
  if (task.progress && task.progress.total > 0) {
    const { done, total } = task.progress;
    if (done >= total) return { allowed: true };
    return {
      allowed: false,
      kind: 'open-dods',
      message: `Cannot move ${task.id} to ${target}: ${total - done} of ${total} DODs open. It stays in ${task.status}.`,
    };
  }
  const returnTo = resolveColumnNameByRole(config, 'ready') ?? config.board.columns[0] ?? task.status;
  const assignee = returnAssignee(task.sessions);
  return {
    allowed: false,
    kind: 'no-dods',
    returnTo,
    assignee,
    message: `Cannot move ${task.id} to ${target}: it has no DODs. It is now in ${returnTo}, assignee ${assignee}.`,
  };
}

export function returnedFrontmatter(
  frontmatter: TaskFrontmatter,
  id: string,
  verdict: { returnTo: string; assignee: string },
): TaskFrontmatter {
  return { ...frontmatter, id, status: verdict.returnTo, assignee: verdict.assignee };
}
