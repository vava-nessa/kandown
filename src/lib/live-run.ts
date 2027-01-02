/**
 * @file Shape of a live run of `kandown ki` (t128)
 * @description Shared by the daemon (src/cli/lib/ki/live-run.ts) and the open
 * ticket (src/components/SessionsSection.tsx).
 * @exports LiveRunLine, LiveRun
 */

export interface LiveRunLine {
  /** ISO time. */
  at: string;
  /** "message": the AI wrote this; "step": one command or file. */
  kind: 'message' | 'step';
  text: string;
}

export interface LiveRun {
  /** ISO time of the start. */
  since: string;
  lines: LiveRunLine[];
}
