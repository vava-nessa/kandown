/**
 * @file Board (building block 7 of `kandown ki`, t107): the only place of the script that writes into a ticket
 * @description Reads the tickets and writes what the script itself is
 * responsible for: the assignee ("KI"/"Human"/"Money"), the session row with its note
 * (numbers from the Claude Code log, t102) and the column, only in the
 * script's own cases (table in states.ts). Everything else in a ticket
 * (questions, comments, checks, attachments, the AI's own moves) the AI writes
 * itself during the run, through the board's MCP tools (t107 Q.27 note).
 *
 * @exports RunKey, rowOfRun, Board, rewriteTicketText
 */

import { readFileSync, statSync } from 'node:fs';
import { COMMENT_KI, newComment, parseComments, serializeComments } from '../../../lib/comments.js';
import { resolveColumnNameByRole, resolveColumnRole } from '../../../lib/config.js';
import { checklistState, openForHuman } from '../../../lib/checklist.js';
import { withDoneDate } from '../../../lib/done-date.js';
import { normalizeDeps } from '../../../lib/dependencies.js';
import { elementsValue, taskElements } from '../../../lib/elements.js';
import { parseEffort, parseEurLimit, runShare } from '../../../lib/ki-limit.js';
import { isSameRun, parseSessions, serializeSessions, upsertSession, type SessionRecord } from '../../../lib/sessions.js';
import { serializeTaskFile } from '../../../lib/serializer.js';
import { stampUpdated, taskTimestamp } from '../../../lib/task-meta.js';
import type { KandownConfig, TaskFrontmatter } from '../../../lib/types.js';
import { atomicWriteFileSync } from '../atomic-write.js';
import { createTaskInBoard, findTaskPath, listTaskIds, moveTaskToColumnDetailed, readTask } from '../board-reader.js';
import { readTaskFile } from '../cli-shared.js';
import { loadConfig } from '../config.js';
import { FAILURE_TITLE, type FailureTickets } from './fulltest.js';
import { readSessionRecord } from './session-log.js';
import { STATES, NOTES, type Outcome } from './states.js';
import { ASSIGNEE_HUMAN, ASSIGNEE_KI, ASSIGNEE_MONEY, type KiDeps, type KiTask } from './types.js';

/** One run of a session: its row in the ticket (t107 Q.38 B). */
export type RunKey = Pick<SessionRecord, 'id' | 'run'>;

/**
 * The row of one run out of the numbers of its whole session: minus the rows of
 * the session's earlier runs (Q.38 B). The daemon uses it too, while the run is on (t151).
 */
export function rowOfRun(whole: SessionRecord, rows: SessionRecord[], key: RunKey, eurPerUsd: number | undefined): SessionRecord {
  const share = runShare(whole, rows.filter(r => r.id === key.id && !isSameRun(r, key)), eurPerUsd);
  if (!key.run) return share;
  // 📖 A run that ended before its first answer: its start, not the last answer of the run before.
  return { ...share, run: key.run, last: share.last > key.run ? share.last : key.run };
}

/**
 * t152 Q.3: changes the text of a ticket file as it is, without a new `updated`.
 * 📖 Read and written in one go, so nothing the board writes in between is lost.
 */
export function rewriteTicketText(path: string, change: (text: string) => string): boolean {
  const text = readFileSync(path, 'utf8');
  const next = change(text);
  if (next === text) return false;
  atomicWriteFileSync(path, next);
  return true;
}

export class Board {
  constructor(
    readonly kandownDir: string,
    readonly claudeProjectsDir: string,
    readonly deps: Pick<KiDeps, 'now' | 'sleep' | 'log'>,
  ) {}

  config(): KandownConfig {
    return loadConfig(this.kandownDir);
  }

  roleOf(column: string): string | undefined {
    return resolveColumnRole(this.config(), column);
  }

  readTasks(): KiTask[] {
    const config = this.config();
    const out: KiTask[] = [];
    for (const id of listTaskIds(this.kandownDir)) {
      try {
        const t = readTask(this.kandownDir, id, config.board.columns[0]);
        const fm = t.frontmatter as TaskFrontmatter & { elements?: unknown };
        out.push({
          id,
          status: fm.status || config.board.columns[0] || 'Backlog',
          rank: typeof fm.rank === 'string' ? fm.rank : undefined,
          assignee: typeof fm.assignee === 'string' ? fm.assignee : undefined,
          archived: fm.archived === true,
          elements: taskElements(fm.element),
          dependsOn: normalizeDeps({ id, depends_on: fm.depends_on }, id),
          sessions: typeof fm.sessions === 'string' ? fm.sessions : undefined,
          eurLimit: parseEurLimit(fm.eur_limit),
          model: typeof fm.model === 'string' && fm.model.trim() ? fm.model.trim() : undefined,
          effort: parseEffort(fm.effort),
          checklist: checklistState(t.body),
          openForHuman: openForHuman(t.body),
          created: typeof fm.created === 'string' ? fm.created.trim() : undefined,
          changedAt: this.changedAt(id, fm),
          backlogChecked: typeof fm.backlog_checked === 'string' && fm.backlog_checked.trim() !== '',
        });
      } catch { /* a broken file is skipped, as everywhere on the board */ }
    }
    return out;
  }

  /** 📖 t143: the file's own time counts too, an editor outside the board does not write `updated`. */
  private changedAt(id: string, fm: TaskFrontmatter): number {
    const path = findTaskPath(this.kandownDir, id);
    return Math.max(taskTimestamp(fm) ?? 0, path ? statSync(path).mtimeMs : 0);
  }

  /** t143: the Backlog check has looked at the ticket; it is not taken for a check again. */
  async markBacklogChecked(id: string): Promise<void> {
    await this.changeTask(id, fm => { fm.backlog_checked = this.deps.now().toISOString(); });
  }

  readTask(id: string): KiTask | undefined {
    return this.readTasks().find(t => t.id === id);
  }

  /** Read, change and write the frontmatter of one ticket; retried, the board may write at the same moment. */
  async changeTask(id: string, change: (fm: TaskFrontmatter) => void): Promise<boolean> {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const file = readTaskFile(this.kandownDir, id);
        if (!file) return false;
        const fm: TaskFrontmatter = { ...file.frontmatter, id };
        change(fm);
        atomicWriteFileSync(file.path, serializeTaskFile(stampUpdated(withDoneDate(fm, fm.status, this.config())), file.body));
        return true;
      } catch (e) {
        this.deps.log(`${id}: Schreiben ins Ticket fehlgeschlagen (${(e as Error).message}), neuer Versuch`);
        await this.deps.sleep(1000);
      }
    }
    return false;
  }

  async writeSession(id: string, record: SessionRecord, assignee?: string): Promise<void> {
    await this.changeTask(id, fm => {
      fm.sessions = upsertSession(fm.sessions, record);
      if (assignee) fm.assignee = assignee;
    });
  }

  /**
   * The row of a run with fresh numbers: the session's log minus the rows of its
   * earlier runs (Q.38 B). Without a log the old row, or an empty one.
   */
  sessionRecord(ticket: string, key: RunKey, note: string): SessionRecord {
    const rows = parseSessions(this.readTask(ticket)?.sessions);
    const eurPerUsd = this.config().agent?.eurPerUsd;
    const whole = readSessionRecord(this.claudeProjectsDir, key.id, { eurPerUsd, source: 'claude-code', note });
    if (!whole) return { ...(rows.find(r => isSameRun(r, key)) ?? this.emptyRow(key)), note };
    return rowOfRun(whole, rows, key, eurPerUsd);
  }

  emptyRow(key: RunKey): SessionRecord {
    return { ...key, last: this.deps.now().toISOString(), input: 0, cacheWrite: 0, cacheRead: 0, output: 0, source: 'claude-code' };
  }

  /** State "läuft": assignee KI, a new row for this run with the note. */
  async markRunning(id: string, key: RunKey): Promise<void> {
    await this.writeSession(id, { ...this.emptyRow(key), note: NOTES.running }, ASSIGNEE_KI);
  }

  /** Only the note of a run's row changes (usage-limit pause during a run); numbers from the log. */
  async noteSession(id: string, key: RunKey, note: string): Promise<void> {
    await this.writeSession(id, this.sessionRecord(id, key, note));
  }

  /**
   * Claude Code goes on under its own session id: the rows of the planned id
   * belong to the new one. A row the new id already has for the same run stays.
   */
  async renameSession(id: string, from: string, to: string): Promise<void> {
    await this.changeTask(id, fm => {
      const rows = parseSessions(fm.sessions);
      fm.sessions = serializeSessions(rows
        .filter(r => r.id !== from || !rows.some(other => isSameRun(other, { id: to, run: r.run })))
        .map(r => r.id === from ? { ...r, id: to } : r));
    });
  }

  /**
   * t107 Q.34: a comment on the ticket (t149: before, a line in its report).
   * Used when the AI stopped without moving the ticket, so the user sees why.
   */
  async addComment(id: string, text: string): Promise<void> {
    await this.changeTask(id, fm => {
      fm.comments = serializeComments([...parseComments(fm.comments), newComment(COMMENT_KI, text, this.deps.now())]);
    });
  }

  /**
   * t159: a ticket in Done whose code is not in the main branch goes back to Todo, to the user.
   * 📖 First the move: refused, it would otherwise get the same comment on every pass.
   */
  async giveBack(id: string, missing: string[]): Promise<void> {
    const ready = resolveColumnNameByRole(this.config(), 'ready');
    const moved = ready ? moveTaskToColumnDetailed(this.kandownDir, id, ready) : null;
    if (!moved?.ok) return;
    await this.changeTask(id, fm => { fm.assignee = ASSIGNEE_HUMAN; });
    await this.addComment(id, `Zurück nach „${ready}“: Das Ticket stand auf „Done“, aber sein Code ist nicht im Hauptzweig. Gelöscht wurde nichts.\n\n${missing.map(line => `- ${line}`).join('\n')}\n\nZum Zusammenführen nach „In Progress“ schieben. Wird der Code nicht mehr gebraucht: Ticket archivieren, dann sichert das Skript ihn auf GitHub und räumt auf.`);
    this.deps.log(`${id}: in Done, aber nicht zusammengeführt, zurück nach ${ready}`);
  }

  /** t158: the failure tickets of the full tests (block 9). */
  failureTickets(): FailureTickets {
    const isLast = (task: KiTask) => this.roleOf(task.status) === 'terminal';
    return {
      state: id => {
        const task = this.readTask(id);
        return !task || task.archived ? 'gone' : isLast(task) ? 'finished' : 'open';
      },
      find: test => this.readTasks().find(task => {
        if (task.archived || isLast(task)) return false;
        const { frontmatter, body } = readTask(this.kandownDir, task.id);
        // 📖 The whole name: testBlende must not find the ticket of testBlendenDauer.
        const name = new RegExp(`(?<![\\w])${test.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w])`);
        return String(frontmatter.title ?? '').startsWith(FAILURE_TITLE) && name.test(`${frontmatter.title}\n${body}`);
      })?.id ?? null,
      create: async (title, text, elements) => {
        const id = createTaskInBoard(this.kandownDir, title, resolveColumnNameByRole(this.config(), 'active'));
        const file = readTaskFile(this.kandownDir, id);
        if (!file) throw new Error(`Fehler-Ticket ${id} nicht lesbar`);
        const element = elementsValue(elements);
        const fm: TaskFrontmatter = { ...file.frontmatter, id, category: 'BUG', ...(element === undefined ? {} : { element }) };
        atomicWriteFileSync(file.path, serializeTaskFile(fm, text));
        return id;
      },
      giveBack: async (id, text) => {
        const ready = resolveColumnNameByRole(this.config(), 'ready');
        if (ready) moveTaskToColumnDetailed(this.kandownDir, id, ready);
        await this.changeTask(id, fm => { fm.assignee = ASSIGNEE_HUMAN; });
        await this.addComment(id, text);
      },
    };
  }

  /**
   * Writes a state of the table (states.ts): the session row with the note,
   * the assignee and, in the script's own cases, the move to Todo.
   * `row` null = no session row (the ticket has none yet): only the assignee.
   */
  async applyState(id: string, outcome: Outcome, row: SessionRecord | null, fromActiveColumn: boolean): Promise<void> {
    const rule = STATES[outcome.kind];
    const names = { KI: ASSIGNEE_KI, Human: ASSIGNEE_HUMAN, Money: ASSIGNEE_MONEY };
    const assignee = rule.assignee ? names[rule.assignee] : undefined;
    if (row) await this.writeSession(id, { ...row, note: outcome.note }, assignee);
    else if (assignee) await this.changeTask(id, fm => { fm.assignee = assignee; });
    const move = rule.toReady === 'always' || (rule.toReady === 'fromActive' && fromActiveColumn);
    if (move) {
      const ready = resolveColumnNameByRole(this.config(), 'ready');
      if (ready) moveTaskToColumnDetailed(this.kandownDir, id, ready);
    }
  }
}
