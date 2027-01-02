/**
 * @file Prüfungen vor dem Start (building block 3 of `kandown ki`, t107)
 * @description Decides, without writing anything, whether a ticket may start
 * now. Today: the € limit (t121): start only while the used amount (all
 * sessions, all four token kinds at the price of their model) is below the
 * limit; during the run stop at twice the limit (t121 Q.3 A). A refusal is a
 * state of states.ts; the board block writes it.
 * Later checks for resources (the VM, t107 Q.23 to Q.26) come here too.
 *
 * @exports StartCheck, checkStart
 */

import { usedEur } from '../../../lib/ki-limit.js';
import { parseSessions } from '../../../lib/sessions.js';
import type { Outcome } from './states.js';
import { NOTES } from './states.js';
import type { KiTask } from './types.js';

export type StartCheck =
  | { ok: true; used: number; limit: number; stopAt: number }
  | { ok: false; outcome: Outcome; used: number; limit: number };

/** All amounts in €. The ticket's own limit counts, otherwise the general one (ki.json). */
export function checkStart(task: KiTask, generalLimit: number, eurPerUsd: number | undefined): StartCheck {
  const used = usedEur(parseSessions(task.sessions), eurPerUsd);
  const limit = task.eurLimit ?? generalLimit;
  if (used >= limit) return { ok: false, outcome: { kind: 'limit', note: NOTES.limit }, used, limit };
  return { ok: true, used, limit, stopAt: 2 * limit };
}
