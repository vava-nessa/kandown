/**
 * @file Steuerung (building block 1 of `kandown ki`, t107): starts the runs and turns their ends into states
 * @description The only block that knows the others (picture t107-bausteine.png).
 * For every source (ki.json "quellen", t107 Q.31: e.g. two Claude runs at the
 * same time) it fills the free places, each with one ticket:
 *  1. notice crashed runs (PID file without process → "abgebrochen"),
 *     tidy up folders of finished tickets (5),
 *  2. pick a ticket (2) that has no run now and does not cross one that is on (t130),
 *  3. check before the start (3); a refusal is written as its state (7),
 *  4. prepare the folders (5); every run of the source has its own place number,
 *  5. start or resume the run (6) with the VM's go-between (4) and mark the
 *     ticket "läuft" (7),
 *  6. turn the end of the run into a state (states.ts) and write it (7).
 * A ticket in Review with something for the AI to do (t127, t150) gets a merge run: only one at a time, so
 * its trial merge is never outdated by another one; afterwards the local main
 * branch is moved forward (5). A run from In Progress whose ticket is complete at
 * its end merges by itself (t132) when the AI also works in the review column.
 * Before every pass the daily backup of the tickets runs when it is due (8, t152).
 * The full tests and the release candidate (9, t158) work in the background and hold the VM like a run.
 * Usage limit (t168): while a run waits for it, its source starts nothing else.
 * A run that still hangs after the reported time is ended and its session
 * resumed; without an answer in between the next try comes only after a longer wait.
 * A newer version of the script on this Mac (t173): no new ticket, the runs that are on end, then `run` returns it.
 * Between the passes the VM block checks the VM (4). What follows a state
 * (wait, retry, skip, wait for the VM) comes from the table in states.ts.
 *
 * @exports RunInfo, RunnerStatus, StepResult, KiRunner
 */

import { resolve } from 'node:path';
import { isChecklistComplete } from '../../../lib/checklist.js';
import { usedEur } from '../../../lib/ki-limit.js';
import { parseSessions } from '../../../lib/sessions.js';
import { runStatusLine } from './activity.js';
import type { DailyBackup } from './backup.js';
import { Board, type RunKey } from './board.js';
import { checkStart } from './checks.js';
import { Folders } from './folders.js';
import { FullTests } from './fulltest.js';
import { Github } from './github.js';
import { ProgressFile } from './progress.js';
import { readSessionRecord } from './session-log.js';
import { buildPrompt, RunRegistry, startRun, writeMcpConfig } from './run.js';
import { crossingRun, isMoney, pickNext, readyForBacklogCheck, readyInReview } from './selection.js';
import { DEFAULT_BACKLOG_SINCE, type KiSettings } from './settings.js';
import { endState, FALLBACK_PAUSE_MINUTES, isBacklogCheckNote, isVmWaitNote, NOTES, pausedNote, STATES, type Outcome, type OutcomeKind } from './states.js';
import { claudeProjectKey, hhmm, type KiDeps, type KiFolder, type KiMode, type KiTask, type SpawnedRun } from './types.js';
import type { Upgrade } from './upgrade.js';
import { VmPool, type VmDeps } from './vm.js';

/** One run that is on right now. */
export interface RunInfo {
  ticket: string;
  sessionId: string;
  since: string;
  source: string;
}

/** What the script is doing right now; shown when a second start is refused (t107 Q.30). */
export interface RunnerStatus {
  /** "läuft", "wartet: nichts zu tun", "wartet: Nutzungslimit bis 15:00" … */
  activity: string;
  runs?: RunInfo[];
  /** Written by 0.59.56 (one run); still read. */
  ticket?: string;
  sessionId?: string;
  since?: string;
}

export type StepResult = 'paused' | 'idle' | OutcomeKind;

/**
 * How long after the reported time a run may still wait before the script steps in (t168). Claude Code counts
 * the wait down in steps of 30 seconds, and that countdown stands still while the Mac sleeps: on 29.12.2026 the
 * limit ended at 19:40, the countdown of t164 would have ended at 21:32. The script therefore looks at the clock.
 */
const LIMIT_GRACE_MS = 2 * 60_000;

/** The usage limit a run waits for: until when, and since when this script knows of it. */
interface LimitWait { until: number; since: number }

interface ActiveRun {
  info: RunInfo;
  slot: number;
  /** t127: this run merges its ticket. */
  merge: boolean;
  handle: SpawnedRun | null;
  /** t168: `wait` while Claude Code waits for the usage limit; `hang` once the script has ended the run because of it. */
  limit: { wait: LimitWait | null; hang?: Date };
  /** Last step of the AI in words, e.g. "liest run.ts" (status line, t107 Q.37 C, t128). */
  lastStep?: string;
  done: Promise<Outcome>;
}

type Start =
  | { kind: 'paused' }
  | { kind: 'idle' }
  | { kind: 'done'; outcome: Outcome }
  | { kind: 'started'; ticket: string; done: Promise<Outcome> };

export class KiRunner {
  readonly projectRoot: string;
  readonly board: Board;
  readonly folders: Folders;
  readonly registry: RunRegistry;
  readonly progress: ProgressFile;
  /** The VMs of ki.json, one or two (t215). */
  readonly vm: VmPool | null;
  /** t158: null = off (no "volltests" in ki.json or no VM). */
  readonly fullTests: FullTests | null;
  /** Runs at the same time per source (t107 Q.31). */
  readonly sources: Record<string, number>;
  /** Runs at the same time over all sources (t130 Q.1). */
  readonly maxParallel: number;
  /** Tickets not to take again in this run of the script (state "error"). */
  private readonly skipped = new Set<string>();
  /** Tickets to take again only after this time (states "aborted", "vmCrashed"). */
  private readonly retryAfter = new Map<string, number>();
  /** Tickets this script paused because the VM was taken; the VM is not shut down while they wait (t123 Q.3). */
  private readonly waitingForVm = new Set<string>();
  /** Runs of a source wait until this time (state "paused", usage limit; t107 Q.30: per source). */
  private readonly pausedUntil = new Map<string, number>();
  /** Tickets resumed after a usage limit that have not answered since (t168): no second try right away. */
  private readonly limitTried = new Set<string>();
  /** Tickets that wait because they cross a run, with that run's ticket (t130); said once in the terminal. */
  private readonly crossing = new Map<string, string>();
  private readonly active = new Map<string, ActiveRun>();
  /** Runs including what follows their end (the VM is tidied up); longer than `active` (t173). */
  private readonly unfinished = new Set<Promise<unknown>>();
  onStatus: (status: RunnerStatus) => void = () => {};

  constructor(
    readonly kandownDir: string,
    readonly mode: KiMode,
    readonly settings: KiSettings,
    readonly deps: KiDeps,
    vmDeps?: VmDeps,
    readonly backup?: DailyBackup,
    readonly upgrade?: Pick<Upgrade, 'pending'>,
  ) {
    this.projectRoot = resolve(kandownDir, '..');
    this.board = new Board(kandownDir, settings.claudeProjectsDir, deps);
    this.folders = new Folders(this.projectRoot, settings, deps);
    this.registry = new RunRegistry(settings.stateDir, claudeProjectKey(this.projectRoot));
    this.progress = new ProgressFile(settings.stateDir, claudeProjectKey(this.projectRoot));
    this.vm = settings.vm && vmDeps ? new VmPool([settings.vm, ...(settings.moreVms ?? [])], settings.stateDir, this.projectRoot, vmDeps) : null;
    this.fullTests = settings.fullTests && this.vm
      ? new FullTests(this.projectRoot, settings, settings.fullTests, deps, new Github(deps, settings.backup?.tokenFile), this.vm, this.board.failureTickets(), name => this.closeVm(name))
      : null;
    this.sources = settings.sources ?? { claude: 1 };
    this.maxParallel = settings.maxParallelSessions ?? Object.values(this.sources).reduce((sum, n) => sum + n, 0);
  }

  /** The runs that are on right now. */
  runs(): RunInfo[] {
    return [...this.active.values()].map(a => a.info);
  }

  /** The status line of the terminal: one line per run that is on (t107 Q.37 C). */
  statusLines(): string[] {
    const now = this.deps.now();
    return [...this.active.values()].map(({ info, lastStep }) => runStatusLine({
      ticket: info.ticket,
      since: info.since,
      // 📖 The same number the run's row gets at the end.
      output: this.board.sessionRecord(info.ticket, { id: info.sessionId, run: info.since }, NOTES.running).output,
      lastStep,
    }, now));
  }

  /** Ends every run that is on (the sessions stay; state "abgebrochen", resumed later). */
  stopRuns(): void {
    for (const run of this.active.values()) run.handle?.stop();
  }

  /** t168: ends runs that still wait although the time of the usage limit is over; their sessions are resumed. */
  private endHungRuns(): void {
    const now = this.deps.now().getTime();
    for (const { info, limit, handle } of this.active.values()) {
      if (!limit.wait || limit.hang || now < Math.max(limit.wait.until, limit.wait.since) + LIMIT_GRACE_MS) continue;
      limit.hang = new Date(limit.wait.until);
      this.deps.log(`${info.ticket}: Nutzungslimit war bis ${hhmm(limit.hang)}, Claude Code wartet immer noch: Lauf wird beendet und die Session fortgesetzt`);
      handle?.stop();
    }
  }

  /** t168: until when the source is held by the usage limit, by an ended run or by one that is waiting now. Null: free. */
  private limitOf(source: string): number | null {
    const now = this.deps.now().getTime();
    const waiting = [...this.active.values()].flatMap(a => a.info.source === source && a.limit.wait ? [a.limit.wait.until] : []);
    const ended = this.pausedUntil.get(source);
    if (ended !== undefined && now < ended) waiting.push(ended);
    return waiting.length ? Math.max(...waiting) : null;
  }

  /**
   * t168: a time that is already over allows one try at once. When that try gets no answer either, the reported
   * time is worth nothing and the next one comes after FALLBACK_PAUSE_MINUTES, not in an endless loop of restarts.
   */
  private planLimitWait(id: string, outcome: Outcome): void {
    const now = this.deps.now().getTime();
    if (!outcome.waitUntil) return;
    if (outcome.waitUntil.getTime() > now) { this.limitTried.delete(id); return; }
    if (this.limitTried.has(id)) {
      outcome.waitUntil = new Date(now + FALLBACK_PAUSE_MINUTES * 60_000);
      outcome.note = pausedNote(outcome.waitUntil);
    }
    this.limitTried.add(id);
  }

  private runningOf(source: string): number {
    return [...this.active.values()].filter(a => a.info.source === source).length;
  }

  private freeSlot(source: string): number {
    const used = new Set([...this.active.values()].filter(a => a.info.source === source).map(a => a.slot));
    let slot = 1;
    while (used.has(slot)) slot++;
    return slot;
  }

  /** PID file without a live process → "abgebrochen"; the ticket is resumed later. Returns tickets with a live run. */
  async recoverAborted(): Promise<Set<string>> {
    const live = new Set<string>(this.active.keys());
    for (const file of this.registry.all()) {
      if (this.active.has(file.ticket)) continue;
      if (this.deps.isClaudeAlive(file.pid)) {
        live.add(file.ticket);
        continue;
      }
      // 📖 A run started by a script before Q.38 B has a row without `run`: that row is the run's.
      const rows = parseSessions(this.board.readTask(file.ticket)?.sessions).filter(r => r.id === file.sessionId);
      const latest = rows[rows.length - 1];
      const key: RunKey = { id: file.sessionId, run: latest && !latest.run ? undefined : file.started };
      await this.board.noteSession(file.ticket, key, NOTES.aborted);
      const lastMessage = this.progress.read(file.ticket).filter(line => line.kind === 'message').pop()?.text;
      await this.board.addComment(file.ticket, `Lauf ${NOTES.aborted}, wird fortgesetzt.${lastMessage ? ` Letzte Meldung der KI: ${lastMessage}` : ''}`);
      this.progress.remove(file.ticket);
      this.registry.remove(file.ticket);
      this.vm?.endOfRun(file.ticket);
      this.deps.log(`${file.ticket}: letzter Lauf wurde abgebrochen (Prozess ${file.pid} läuft nicht mehr), wird fortgesetzt`);
    }
    return live;
  }

  /** What follows a state, from the table: skip, retry later, the source waits, wait for the VM. */
  private follow(id: string, outcome: Outcome, source: string): void {
    const again = STATES[outcome.kind].again;
    this.waitingForVm.delete(id);
    if (again === 'afterRestart') this.skipped.add(id);
    if (again === 'afterPoll') this.retryAfter.set(id, this.deps.now().getTime() + this.settings.pollSeconds * 1000);
    if (again === 'afterWait' && outcome.waitUntil) this.pausedUntil.set(source, Math.max(outcome.waitUntil.getTime(), this.pausedUntil.get(source) ?? 0));
    if (again === 'afterVmFree') this.waitingForVm.add(id);
  }

  /** Block 4 between the passes: frees a VM left over, checks the owner's VM, shuts an unused VM down. */
  async vmTick(): Promise<void> {
    await this.vm?.tick(new Set(this.active.keys()), ticket => this.active.get(ticket)?.handle?.stop(), this.finishedCheck(), this.pausedCheck());
  }

  /** t123, t159: folders and branches of tickets in Done and archived ones. True when a ticket was moved meanwhile. */
  private async cleanFolders(tasks: KiTask[]): Promise<boolean> {
    let moved = false;
    await this.folders.cleanup(tasks.filter(t => !this.active.has(t.id)), c => this.board.roleOf(c), {
      unchanged: task => {
        const now = this.board.readTask(task.id);
        return !!now && !this.active.has(task.id) && now.status === task.status && now.archived === task.archived;
      },
      giveBack: async (id, missing) => { moved = true; await this.board.giveBack(id, missing); },
      comment: (id, text) => this.board.addComment(id, text),
    });
    return moved;
  }

  /** Tickets with a run on, also one a crashed script left behind: their files in the VM stay. */
  private isRunning(ticket: string): boolean {
    return this.active.has(ticket) || this.registry.all().some(file => file.ticket === ticket && this.deps.isClaudeAlive(file.pid));
  }

  /** t159: the tickets whose build folders may go when the VM is short of space: known on the board, no run on. */
  private pausedCheck(): (ticket: string) => boolean {
    const known = new Set(this.board.readTasks().map(t => t.id));
    return id => known.has(id) && !this.isRunning(id);
  }

  /** t123: is this ticket through? The board is read once, at the first question. */
  private finishedCheck(): (ticket: string) => boolean {
    let tasks: Map<string, KiTask> | null = null;
    return id => {
      tasks ??= new Map(this.board.readTasks().map(t => [t.id, t]));
      const task = tasks.get(id);
      return !!task && !this.active.has(id) && this.folders.isFinished(task, c => this.board.roleOf(c));
    };
  }

  /** t123 Q.3: the script ends; no ticket gets the VM any more, so nobody is waited for. */
  async stopVmAtExit(): Promise<void> {
    if (!this.vm) return;
    await this.cleanFolders(this.board.readTasks());
    await this.vm.tidyAndClose(this.finishedCheck(), this.pausedCheck());
  }

  /** t123 Q.3: tidies the VM of this name up and shuts it down, unless a ticket waits for one. */
  async closeVm(name: string): Promise<void> {
    if (!this.vm || this.waitingForVm.size > 0) return;
    // 📖 t159: first the Mac, the VM's files go only once the code is safe.
    await this.cleanFolders(this.board.readTasks());
    await this.vm.tidyAndClose(this.finishedCheck(), this.pausedCheck(), name);
  }

  /** Prepares and starts the run of a ticket; the promise resolves with its state at the end. */
  private async launch(task: KiTask, column: string, stopAt: number, usedBefore: number, source: string, slot: number): Promise<Start> {
    const config = this.board.config();
    // 📖 t121 Q.5: the ticket's own model and effort win over ki.json.
    const model = task.model ?? this.settings.model;
    const effort = task.effort ?? this.settings.effort;
    const eurPerUsd = config.agent?.eurPerUsd;
    const merge = this.board.roleOf(column) === 'review';
    // 📖 t127: a merge run is a working run too; ended without a move, the ticket goes to Todo
    // (as from In Progress, Q.21). In Review it would be picked again at once, forever.
    const active = merge || this.board.roleOf(column) === 'active';
    // 📖 t132: the checkbox "AI works in this column" of Review allows merging, here as for the merge run (t127).
    const mergeWhenComplete = !merge && active
      && config.board.columns.some(c => this.board.roleOf(c) === 'review' && config.board.columnMeta?.[c]?.aiWorks === true);
    const sessions = parseSessions(task.sessions);
    const latest = sessions[sessions.length - 1];
    const check = this.board.roleOf(column) === 'backlog';
    // 📖 t143: work does not continue the session of the Backlog check: that one carries the whole
    // ticket list along (paid again with every answer) and was told not to build anything.
    const resume = !!latest && (check || !isBacklogCheckNote(latest.note));
    const sessionId = resume ? latest.id : this.deps.newSessionId();

    let folders: KiFolder[];
    try {
      folders = merge ? this.folders.prepareWorktrees(task, false) : this.folders.prepare(task, active, slot);
    } catch (e) {
      const outcome: Outcome = { kind: 'error', note: `abgebrochen: ${(e as Error).message}` };
      await this.board.applyState(task.id, outcome, latest ?? null, active);
      this.follow(task.id, outcome, source);
      this.deps.log(`${task.id}: ${outcome.note}`);
      return { kind: 'done', outcome };
    }

    const since = this.deps.now().toISOString();
    await this.board.markRunning(task.id, { id: sessionId, run: since });
    const prompt = buildPrompt({
      id: task.id,
      column,
      instructions: config.board.columnMeta?.[column]?.instructions,
      resume,
      folders,
      extra: check ? undefined : this.vm?.promptLines(folders, task.id),
      merge,
      openItems: merge && !isChecklistComplete(task.checklist),
      mergeWhenComplete,
      backlogCheck: check,
      afterBacklogCheck: active && !merge && !resume && task.backlogChecked,
      projectRoot: this.projectRoot,
    });
    const mcpConfig = writeMcpConfig({
      projectRoot: this.projectRoot,
      kandownDir: this.kandownDir,
      stateDir: this.settings.stateDir,
      serverName: this.settings.mcpServer,
      fileKey: `${claudeProjectKey(this.projectRoot)}-${task.id}`,
      replace: this.vm
        ? { [this.vm.server]: { ...this.vm.brokerEntry({ ticket: task.id, sessionId, kandownDir: this.kandownDir }) } }
        : undefined,
      remove: this.vm?.vms.map(v => v.vm.server),
    });
    const cwdLabel = folders[0]?.path ?? this.settings.worktreeRoot;
    this.deps.log(`${task.id}: ${resume ? 'setze Session fort' : 'starte neue Session'} ${sessionId.slice(0, 8)}… in ${cwdLabel} (Modus ${this.mode}, ${model}, ${effort}, bisher ${usedBefore.toFixed(2)} € von ${(stopAt / 2).toFixed(2)} €)`);
    this.progress.start(task.id, prompt, this.deps.now());
    this.deps.log(`${task.id}: Protokoll mit Auftrag und Befehlen: ${this.progress.logPath(task.id)}`);

    const limit: ActiveRun['limit'] = { wait: null };
    const started = startRun({
      ticket: task.id,
      prompt,
      mode: this.mode,
      resume,
      sessionId,
      folders,
      fallbackCwd: this.settings.worktreeRoot,
      mcpConfig,
      usedBefore,
      stopAt,
      eurPerUsd,
      spentFromLog: id => {
        const row = readSessionRecord(this.settings.claudeProjectsDir, id, { eurPerUsd });
        return row ? usedEur([...sessions.filter(s => s.id !== id), row], eurPerUsd) : null;
      },
      model,
      effort,
    }, {
      onUsagePause: (current, until) => {
        if (limit.wait?.until !== until.getTime()) limit.wait = { until: until.getTime(), since: this.deps.now().getTime() };
        // 📖 A new time still to come: waiting for it is real, so one try at once is right again afterwards.
        if (until.getTime() > this.deps.now().getTime()) this.limitTried.delete(task.id);
        this.deps.log(`${task.id}: Nutzungslimit, Claude Code wartet bis ${hhmm(until)}`);
        return this.board.noteSession(task.id, { id: current, run: since }, pausedNote(until));
      },
      onUsageResume: current => this.board.noteSession(task.id, { id: current, run: since }, NOTES.running),
      onOffline: current => {
        this.deps.log(`${task.id}: keine Verbindung zum API-Server, Claude Code versucht es weiter`);
        return this.board.noteSession(task.id, { id: current, run: since }, NOTES.offline);
      },
      onOnline: current => {
        this.deps.log(`${task.id}: Verbindung wieder da`);
        return this.board.noteSession(task.id, { id: current, run: since }, NOTES.running);
      },
      onAnswer: () => {
        limit.wait = null;
        this.limitTried.delete(task.id);
      },
      onProgress: line => {
        this.progress.add(task.id, { ...line, at: this.deps.now().toISOString() });
        const entry = this.active.get(task.id);
        if (entry && line.kind === 'step') entry.lastStep = line.text;
      },
    }, this.deps);
    this.registry.write({ pid: started.handle.pid, ticket: task.id, sessionId, kandownDir: this.kandownDir, started: since });

    const entry: ActiveRun = {
      info: { ticket: task.id, sessionId, since, source },
      slot,
      merge,
      handle: started.handle,
      limit,
      done: Promise.resolve(null as unknown as Outcome),
    };
    this.active.set(task.id, entry);
    entry.done = (async (): Promise<Outcome> => {
      let hadVm: string | null = null;
      let ended: Outcome | null = null;
      try {
        const end = await started.end;
        hadVm = this.vm?.nameFor(task.id) ?? null;
        const vmEnd = this.vm?.endOfRun(task.id) ?? null;
        const after = this.board.readTask(task.id);
        const statusAfter = after?.status ?? task.status;
        const outcome = endState({ ...end, vm: vmEnd, limitHang: limit.hang }, task.status, statusAfter, c => this.board.roleOf(c), this.deps.now());
        if (outcome.kind === 'paused') this.planLimitWait(task.id, outcome);
        if (merge && outcome.kind === 'questions') outcome.note = NOTES.notMerged;
        // 📖 t150 Q.1 A: staying in Review is right when only items of the user are left. Otherwise it is
        // a run without a result and goes to Todo, so the same ticket is not taken again and again.
        if (merge && outcome.kind === 'noMove' && after?.openForHuman && !readyInReview(after)) Object.assign(outcome, { kind: 'review', note: NOTES.waitsForHuman });
        // 📖 t143: staying in the Backlog is the normal end of a check without a finding.
        if (check && outcome.kind === 'noMove') Object.assign(outcome, { kind: 'checked', note: NOTES.checked });
        if (check && outcome.kind === 'questions') outcome.note = NOTES.checkedQuestions;
        const finished = this.board.roleOf(statusAfter) === 'terminal';
        // 📖 t132: a ticket the run has already merged and moved to Done is not pulled back to Todo by the € limit.
        if ((merge || finished) && outcome.kind === 'limit') outcome.kind = 'limitReview';
        if (end.sessionId !== sessionId) await this.board.renameSession(task.id, sessionId, end.sessionId);
        await this.board.applyState(task.id, outcome, this.board.sessionRecord(task.id, { id: end.sessionId, run: since }, outcome.note), active);
        if (check && ['checked', 'questions', 'review', 'moved'].includes(outcome.kind)) await this.board.markBacklogChecked(task.id);
        // 📖 t149 Q.4: the steps of the run stay in the log file, the ticket only gets the AI's own summary.
        this.progress.remove(task.id);
        // 📖 t107 Q.34: when the AI ends a run without moving the ticket, its last text becomes a comment so the user sees why.
        if (end.lastAssistantText && (outcome.kind === 'noMove' || outcome.kind === 'aborted' || outcome.kind === 'error')) {
          await this.board.addComment(task.id, `${outcome.note}. Letzte Meldung der KI: ${end.lastAssistantText}`);
        }
        // 📖 Not after a pause or crash (yellow): that run goes on later and would report the same again.
        if ((merge || finished) && STATES[outcome.kind].colour === 'green') {
          const problems = this.folders.updateMain(task);
          for (const problem of problems) this.deps.log(`${task.id}: ${problem}`);
          if (problems.length) await this.board.addComment(task.id, problems.join('\n'));
        }
        this.registry.remove(task.id);
        this.follow(task.id, outcome, source);
        this.deps.log(`${task.id}: ${outcome.note}`);
        ended = outcome;
        return outcome;
      } finally {
        this.active.delete(task.id);
        this.emitStatus();
        // 📖 t123 Q.3: a paused run (yellow) comes back soon, there the 10 minutes of the VM block count.
        if (hadVm && ended && STATES[ended.kind].colour === 'green') await this.closeVm(hadVm);
      }
    })();
    const settled: Promise<unknown> = entry.done.catch(() => undefined).then(() => this.unfinished.delete(settled));
    this.unfinished.add(settled);
    this.emitStatus();
    return { kind: 'started', ticket: task.id, done: entry.done };
  }

  /** Fills one free place of a source: pick, check, start. */
  private async startNext(source: string): Promise<Start> {
    const now = this.deps.now().getTime();
    if (this.limitOf(source) !== null) return { kind: 'paused' };
    this.pausedUntil.delete(source);
    const live = await this.recoverAborted();
    // 📖 t130: also counts runs a crashed script left behind.
    if (live.size >= this.maxParallel) return { kind: 'idle' };
    let tasks = this.board.readTasks();
    if (await this.cleanFolders(tasks)) tasks = this.board.readTasks();
    const merging = [...this.active.values()].some(a => a.merge);
    const inReview = new Set(tasks.filter(t => this.board.roleOf(t.status) === 'review').map(t => t.id));
    // 📖 t127 Q.2: "Money" in Review only blocks while the € limit is really used up; raising it is enough,
    // the assignee may stay. Already marked tickets are left out here, so they are not written on every pass.
    const eurPerUsd = this.board.config().agent?.eurPerUsd;
    const blocked = new Set(tasks.filter(t => inReview.has(t.id) && isMoney(t.assignee)
      && !checkStart(t, this.settings.eurLimit, eurPerUsd).ok).map(t => t.id));
    const config = this.board.config();
    // 📖 t143: from the Backlog only new, unchecked tickets nobody is writing on.
    const since = this.settings.backlogSince ?? DEFAULT_BACKLOG_SINCE;
    const notForCheck = new Set(tasks.filter(t => this.board.roleOf(t.status) === 'backlog'
      && !readyForBacklogCheck(t, since, now)).map(t => t.id));
    // 📖 t171: the note in the ticket decides, no run only to find out again that the VM is taken.
    const forVm = new Set(tasks.filter(t => isVmWaitNote(parseSessions(t.sessions).pop()?.note)).map(t => t.id));
    /** Tickets left out in this pass because they cross a run (t130), with that run's ticket. */
    const crossed = new Map<string, string>();
    const next = () => pickNext(tasks, config, id =>
      live.has(id)
      || crossed.has(id)
      || (merging && inReview.has(id))
      || blocked.has(id)
      || notForCheck.has(id)
      || this.skipped.has(id)
      || (this.retryAfter.get(id) ?? 0) > now
      || (forVm.has(id) && !!this.vm?.busyFor(id)));
    // 📖 t130: the highest ticket that crosses no run; the ones above it wait until that run has ended.
    let pick = next();
    while (pick.task) {
      const other = crossingRun(pick.task.id, live, tasks, config);
      if (!other) break;
      crossed.set(pick.task.id, other);
      if (this.crossing.get(pick.task.id) !== other) this.deps.log(`${pick.task.id}: wartet, bis der Lauf von ${other} fertig ist (die Tickets oder ihre Abhängigkeiten kreuzen sich)`);
      pick = next();
    }
    this.crossing.clear();
    for (const [id, other] of crossed) this.crossing.set(id, other);
    if (!pick.task || !pick.column) return { kind: 'idle' };
    const task = pick.task;

    const check = checkStart(task, this.settings.eurLimit, eurPerUsd);
    if (!check.ok) {
      const review = inReview.has(task.id);
      if (review) check.outcome.kind = 'limitReview';
      const sessions = parseSessions(task.sessions);
      await this.board.applyState(task.id, check.outcome, sessions[sessions.length - 1] ?? null, true);
      this.follow(task.id, check.outcome, source);
      this.deps.log(`${task.id}: €-Grenze überschritten (${check.used.toFixed(2)} € von ${check.limit.toFixed(2)} €) → ${review ? 'bleibt in Review, Money' : 'Todo'}`);
      return { kind: 'done', outcome: check.outcome };
    }
    return this.launch(task, pick.column, check.stopAt, check.used, source, this.freeSlot(source));
  }

  /** One ticket from start to end (the first source with a free place). Returns what it did, for the tests. */
  async step(): Promise<StepResult> {
    await this.vmTick();
    const source = Object.entries(this.sources).find(([name, count]) => this.runningOf(name) < count)?.[0];
    if (!source) return 'idle';
    const start = await this.startNext(source);
    if (start.kind === 'started') return (await start.done).kind;
    if (start.kind === 'done') return start.outcome.kind;
    return start.kind;
  }

  private emitStatus(waiting?: string): void {
    const runs = this.runs();
    this.onStatus(runs.length ? { activity: 'läuft', runs } : { activity: waiting ?? 'wartet: nichts zu tun' });
  }

  /**
   * Fills the free places of every source until stopped; on stop the runs on are awaited.
   * Returns the newer version to go on with (t173), or null when it was stopped.
   */
  async run(shouldStop: () => boolean = () => false): Promise<string | null> {
    let loggedPause: number | null = null;
    let announced: string | null = null;
    while (!shouldStop()) {
      await this.backup?.tick();
      if (shouldStop()) break;
      await this.vmTick();
      this.endHungRuns();
      let newer = this.upgrade?.pending() ?? null;
      if (!newer) this.fullTests?.tick();
      // 📖 The end of the usage limit is only known to this process: the new one would try a ticket at once.
      const limited = Object.keys(this.sources).some(source => (this.pausedUntil.get(source) ?? 0) > this.deps.now().getTime());
      // 📖 t158: full tests that are on hold the VM under this process number; a restart would leave it locked.
      if (newer && this.unfinished.size === 0 && !this.fullTests?.running && !limited) {
        newer = this.upgrade?.pending(true) ?? null;
        if (newer) return newer;
      }
      if (newer && this.active.size > 0 && announced !== newer) {
        announced = newer;
        this.deps.log(`Neue Version ${newer} liegt bereit: kein neues Ticket mehr, Neustart nach ${[...this.active.keys()].join(' und ')}`);
      }
      let pausedTill: number | null = null;
      for (const [source, count] of Object.entries(this.sources)) {
        // 📖 A source held by the usage limit goes on below: nothing starts there, only the time to wait is read.
        if (newer && this.limitOf(source) === null) continue;
        while (!shouldStop() && this.runningOf(source) < count) {
          const start = await this.startNext(source);
          if (start.kind === 'started' || start.kind === 'done') continue;
          if (start.kind === 'paused') {
            const till = this.limitOf(source) ?? this.deps.now().getTime();
            pausedTill = pausedTill === null ? till : Math.min(pausedTill, till);
          }
          break;
        }
      }
      if (shouldStop()) break;
      const now = this.deps.now().getTime();
      let wait = this.settings.pollSeconds * 1000;
      if (pausedTill !== null) {
        if (loggedPause !== pausedTill) this.deps.log(`Nutzungslimit: warte bis ${hhmm(new Date(pausedTill))}`);
        loggedPause = pausedTill;
        this.emitStatus(`wartet: Nutzungslimit bis ${hhmm(new Date(pausedTill))}`);
        // 📖 t168: over already means a run still hangs; then the usual pass is enough.
        if (pausedTill > now) wait = Math.min(wait, Math.max(1000, pausedTill - now));
      } else {
        this.emitStatus();
      }
      if (this.vm) wait = Math.min(wait, this.vm.checkSeconds * 1000);
      await Promise.race([...[...this.active.values()].map(a => a.done.catch(e => this.deps.log(`${a.info.ticket}: Fehler am Ende des Laufs: ${(e as Error).message}`))), this.deps.sleep(wait)]);
    }
    await this.fullTests?.stop();
    await Promise.all([...this.active.values()].map(a => a.done.catch(() => undefined)));
    return null;
  }
}
