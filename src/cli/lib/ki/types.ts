/**
 * @file Shared types of the script `kandown ki` (t107)
 * @description Used by every building block (t107 Q.27, picture t107-bausteine.png):
 *  1 control.ts    Steuerung: one pass after the other, the only block that knows the others
 *  2 selection.ts  Auswahl: which ticket next
 *  3 checks.ts     Prüfungen vor dem Start: € limit (later: resources such as the VM)
 *  4 (resources)   Betriebsmittel: not built yet (t107 Q.28, Q.31)
 *  5 folders.ts    Arbeitsordner: worktrees, reading folders, memory link, main branch after a merge, clean-up of finished tickets (t123)
 *  6 run.ts        Lauf: start or resume Claude Code, count tokens, detect limit and end
 *  7 board.ts      Board: the only place of the script that writes into a ticket
 *  github.ts      part of 5 and 8: is a ticket's code merged, is it on GitHub (t159)
 *  8 backup.ts     Sicherung: once a day a commit of tickets and attachments (t152)
 *  9 fulltest.ts   Volle Tests: all tests of the main branch once a day, release candidate on Saturday (t158)
 *  states.ts       Zustände: one table, every state with its note and what follows
 *  instance.ts     part of 1: only one script per project (t107 Q.30)
 *
 * Every side effect goes through `KiDeps`, so the blocks are tested without
 * Claude Code and without real time.
 *
 * @exports KiMode, PERMISSION_MODE, ASSIGNEE_KI, ASSIGNEE_HUMAN, ASSIGNEE_MONEY, SpawnedRun, KiDeps, KiTask, KiFolder, claudeProjectKey, hhmm
 */

import type { ChecklistState } from '../../../lib/checklist.js';

export type KiMode = 'vorsichtig' | 'auto' | 'alles';

/** t107 Q.3: the three modes the user starts the script with. */
export const PERMISSION_MODE: Record<KiMode, string> = {
  vorsichtig: 'acceptEdits',
  auto: 'auto',
  alles: 'bypassPermissions',
};

export const ASSIGNEE_KI = 'KI';
export const ASSIGNEE_HUMAN = 'Human';
/** t125: the ticket's own € limit is used up; for the selection the same as "Human". */
export const ASSIGNEE_MONEY = 'Money';

export interface SpawnedRun {
  pid: number;
  /** Ends the run (the session stays and can be resumed). */
  stop(): void;
  /** Resolves with the exit code once the run has ended. */
  done: Promise<number | null>;
}

export interface KiDeps {
  now(): Date;
  sleep(ms: number): Promise<void>;
  /** Starts Claude Code with these arguments (without the program itself); `onLine` gets every stdout line. */
  spawnClaude(args: string[], cwd: string, env: NodeJS.ProcessEnv, onLine: (line: string) => void): SpawnedRun;
  git(args: string[], cwd: string): { status: number | null; stdout: string; stderr: string };
  /** The same for commands that talk to GitHub: does not block, takes extra environment. Missing (tests): `git`. */
  gitRemote?(args: string[], cwd: string, env: Record<string, string>): Promise<{ status: number | null; stdout: string; stderr: string }>;
  /** The user's last name; the script commits no file with it (t152 Q.3, t159). */
  lastName?: string;
  /** True when a Claude Code process with this PID is still running. */
  isClaudeAlive(pid: number): boolean;
  newSessionId(): string;
  /** `kind` marks the progress of a run (t128): a message of the AI or one step; without it, the script itself speaks. */
  log(message: string, kind?: 'message' | 'step'): void;
}

export interface KiTask {
  id: string;
  status: string;
  rank?: string;
  assignee?: string;
  archived: boolean;
  elements: string[];
  /** Tickets this one depends on (depends_on, only the direct ones); decides which runs may be on together (t130). */
  dependsOn?: string[];
  sessions?: string;
  /** Own € limit of the ticket (t121). */
  eurLimit?: number;
  /** Own model and effort of the ticket (t121 Q.5); otherwise ki.json. */
  model?: string;
  effort?: string;
  /** Day the ticket was created (t143). */
  created?: string;
  /** Last change of the ticket in ms: `updated` or the file, whichever is later (t143). */
  changedAt?: number;
  /** The Backlog check has looked at this ticket (t143). */
  backlogChecked?: boolean;
  /** DODs and questions (t127). */
  checklist?: ChecklistState;
  /** Open DODs and questions of the user (t150): in Review the ticket waits when nothing else is open. */
  openForHuman?: number;
}

export interface KiFolder {
  key: string;
  path: string;
  mainBranch: string;
  conflict: boolean;
  /** t107 Q.19 A: shared reading folder on the main branch (columns other than In Progress). */
  readOnly?: boolean;
}

/** Claude Code's folder name for a working folder: every other character becomes "-". */
export function claudeProjectKey(path: string): string {
  return path.replace(/[^a-zA-Z0-9]/g, '-');
}

export function hhmm(date: Date): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}
