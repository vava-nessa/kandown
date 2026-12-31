/**
 * @file Zustände: every state of a ticket in the script, in one table (t107 Q.27, picture t107-zustaende.png)
 * @description Each end of a run (and each refusal before a start) is one
 * state. The table says, for every state: the note in the session row, who
 * the ticket belongs to afterwards, whether the script moves it to Todo, and
 * when the script takes it again. Green states give the ticket back to the
 * user ("Human", or "Money" when its € limit is used up, t125); yellow states keep "KI" and are taken again later.
 *
 * Decisions: Q.5 A and Q.22 (€ limit, t121 → Todo; t125 Q.1 A: Money), Q.21 (ended in In
 * Progress without moving → Todo), Q.29 A (limit stays as it is), usage
 * limit → all runs of the source wait until the time (Q.30), crash → resumed
 * after one poll, VM busy or in use → paused until the VM is free, without a
 * run in between (Q.25 D, Q.32 A, t171), VM
 * not answering → run stopped, resumed after one poll (Q.24 D).
 *
 * A run that still hangs after the reported time is ended by the script and
 * counts as "paused" too (t168), so the same session goes on.
 *
 * @exports NOTES, isBacklogCheckNote, isVmWaitNote, pausedNote, vmBusyNote, VmEnd, OutcomeKind, Outcome, StateRule, STATES, endState, FALLBACK_PAUSE_MINUTES
 */

import { LIMIT_NOTE } from '../../../lib/ki-limit.js';
import { SESSION_OFFLINE_NOTE, SESSION_PAUSED_PREFIX, SESSION_RUNNING_NOTE } from '../../../lib/sessions.js';
import { hhmm } from './types.js';

export const NOTES = {
  running: SESSION_RUNNING_NOTE,
  offline: SESSION_OFFLINE_NOTE,
  aborted: 'abgebrochen',
  questions: 'beendet: Rückfragen → Todo',
  review: 'beendet: fertig → Review',
  // 📖 t150 Q.1 A: the AI could not prove one of its DODs and handed it to the user.
  waitsForHuman: 'beendet: wartet auf Human → Review',
  notMerged: 'beendet: nicht zusammengeführt → Todo',
  // 📖 t143: both notes of a Backlog check start the same way, see isBacklogCheckNote.
  checked: 'beendet: geprüft',
  checkedQuestions: 'beendet: geprüft, Rückfragen → Todo',
  limit: LIMIT_NOTE,
  noMove: 'beendet: ohne Spaltenwechsel',
  vmCrashed: `${SESSION_PAUSED_PREFIX}: VM abgestürzt`,
  vmInUse: `${SESSION_PAUSED_PREFIX}: VM in Benutzung`,
} as const;

/** t143: the row belongs to a finished Backlog check, not to work on the ticket. */
export function isBacklogCheckNote(note: string | undefined): boolean {
  return (note ?? '').startsWith(NOTES.checked);
}

/** t107 Q.35: Claude Code did not take the mode the script asked for. */
export function modeMismatchNote(expected: string, actual: string): string {
  return `abgebrochen: Modus „${expected}“ nicht übernommen (Claude Code meldet „${actual}“)`;
}

/** t107 Q.25 D, Q.32 A: the VM belongs to the session of another ticket. */
export function vmBusyNote(holder: string): string {
  return `${SESSION_PAUSED_PREFIX}: VM belegt (${holder})`;
}

/**
 * t171: the last run of the ticket ended because the VM was taken. The note in the
 * ticket is the proof, so it also holds after a restart of the script.
 */
export function isVmWaitNote(note: string | undefined): boolean {
  return note === NOTES.vmInUse || (note ?? '').startsWith(`${SESSION_PAUSED_PREFIX}: VM belegt`);
}

/** Wait when Claude Code reports the usage limit without a time. */
export const FALLBACK_PAUSE_MINUTES = 30;

export function pausedNote(until: Date | null): string {
  return until ? `${SESSION_PAUSED_PREFIX}: Nutzungslimit bis ${hhmm(until)}` : `${SESSION_PAUSED_PREFIX}: Nutzungslimit`;
}

export type OutcomeKind = 'questions' | 'review' | 'moved' | 'noMove' | 'checked' | 'paused' | 'aborted' | 'limit' | 'limitReview' | 'error' | 'vmBusy' | 'vmCrashed' | 'vmInUse';

export interface Outcome {
  kind: OutcomeKind;
  note: string;
  /** Only for "paused": until when all runs wait. */
  waitUntil?: Date;
  /** Only for "vmBusy": the ticket whose session has the VM. */
  holder?: string;
}

export interface StateRule {
  /** Who the ticket belongs to afterwards; null = unchanged (stays "KI"). */
  assignee: 'KI' | 'Human' | 'Money' | null;
  /** The script moves the ticket to the ready column (Todo): always, only from the active column, or never. */
  toReady: 'always' | 'fromActive' | 'never';
  /** When the script takes the ticket again. */
  again: 'byChoice' | 'afterPoll' | 'afterWait' | 'afterRestart' | 'afterVmFree';
  /** Yellow (pause, comes back by itself) or green (back to the user). */
  colour: 'yellow' | 'green';
}

/** The one table. `byChoice` = only when the selection picks it again (Human, Money: not outside In Progress). */
export const STATES: Record<OutcomeKind, StateRule> = {
  questions: { assignee: 'Human', toReady: 'never', again: 'byChoice', colour: 'green' },
  review: { assignee: 'Human', toReady: 'never', again: 'byChoice', colour: 'green' },
  moved: { assignee: 'Human', toReady: 'never', again: 'byChoice', colour: 'green' },
  noMove: { assignee: 'Human', toReady: 'fromActive', again: 'byChoice', colour: 'green' },
  // 📖 t143 Q.4 B: checked without a finding, it stays in the Backlog.
  checked: { assignee: 'Human', toReady: 'never', again: 'byChoice', colour: 'green' },
  limit: { assignee: 'Money', toReady: 'always', again: 'byChoice', colour: 'green' },
  // 📖 t127 Q.2: a finished ticket stays in Review; the selection takes it again once its limit is raised.
  limitReview: { assignee: 'Money', toReady: 'never', again: 'byChoice', colour: 'green' },
  error: { assignee: 'Human', toReady: 'never', again: 'afterRestart', colour: 'green' },
  paused: { assignee: null, toReady: 'never', again: 'afterWait', colour: 'yellow' },
  aborted: { assignee: null, toReady: 'never', again: 'afterPoll', colour: 'yellow' },
  vmBusy: { assignee: null, toReady: 'never', again: 'afterVmFree', colour: 'yellow' },
  vmCrashed: { assignee: null, toReady: 'never', again: 'afterPoll', colour: 'yellow' },
  vmInUse: { assignee: null, toReady: 'never', again: 'afterVmFree', colour: 'yellow' },
};

/** What the VM block knows about the end of a run (t107 Q.24 D, Q.32 A, Q.39). */
export type VmEnd = { kind: 'busy'; holder: string } | { kind: 'crashed' } | { kind: 'inUse' };

export interface RunEnd {
  code: number | null;
  resultError: boolean;
  /** Set by the run when Claude Code ended because of the usage limit; `until` null = no time given. */
  usageLimit: { until: Date | null } | null;
  /** t168: the script ended the run because it still hung after this time of the usage limit. */
  limitHang?: Date;
  /** The run was ended at twice the € limit (t121 Q.3 A). */
  limitStop: boolean;
  /** Set by the control block from the VM block: VM busy (go-between refused) or VM not answering (script stopped the run). */
  vm?: VmEnd | null;
  /** t107 Q.35: Claude Code did not take the mode the script asked for. */
  modeMismatch?: { expected: string; actual: string };
}

/**
 * Which state a run ended in. `statusAfter` is the ticket's column after the
 * run, `roleOf` the role of a column (ready, review, ...).
 */
export function endState(
  end: RunEnd,
  statusBefore: string,
  statusAfter: string,
  roleOf: (column: string) => string | undefined,
  now: Date,
): Outcome {
  if (end.modeMismatch) return { kind: 'error', note: modeMismatchNote(end.modeMismatch.expected, end.modeMismatch.actual) };
  if (end.limitStop) return { kind: 'limit', note: NOTES.limit };
  if (end.vm?.kind === 'crashed') return { kind: 'vmCrashed', note: NOTES.vmCrashed };
  const sameColumn = statusAfter.toLowerCase() === statusBefore.toLowerCase();
  // 📖 t168: when the AI had already moved the ticket, only its last words were missing: the move counts.
  if (end.limitHang && sameColumn) return { kind: 'paused', note: pausedNote(end.limitHang), waitUntil: end.limitHang };
  const failed = !end.limitHang && (end.resultError || end.code !== 0);
  if (failed && end.usageLimit) {
    const until = end.usageLimit.until;
    const waitUntil = until ?? new Date(now.getTime() + FALLBACK_PAUSE_MINUTES * 60_000);
    return { kind: 'paused', note: pausedNote(until), waitUntil };
  }
  // 📖 The AI was told to end the run when the VM is busy; if it moved the ticket anyway, its move counts.
  if (end.vm?.kind === 'busy' && sameColumn) return { kind: 'vmBusy', note: vmBusyNote(end.vm.holder), holder: end.vm.holder };
  // 📖 t107 Q.39: VM is up but not started by this script → treat as externally used, pause until it is off (t171 Q.1 A).
  if (end.vm?.kind === 'inUse' && sameColumn) return { kind: 'vmInUse', note: NOTES.vmInUse };
  if (failed) return { kind: 'aborted', note: NOTES.aborted };
  if (sameColumn) return { kind: 'noMove', note: NOTES.noMove };
  const role = roleOf(statusAfter);
  if (role === 'ready') return { kind: 'questions', note: NOTES.questions };
  if (role === 'review') return { kind: 'review', note: NOTES.review };
  return { kind: 'moved', note: `beendet: → ${statusAfter}` };
}
