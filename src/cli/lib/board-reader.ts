/**
 * @file Node.js task reader and mutator
 * @description Provides filesystem-based reading and writing of Kandown task
 * files for the CLI. The board is derived from tasks/*.md plus the configured
 * columns in kandown.json; there is no separate board index.
 *
 * 📖 Tasks live at the project root in `./tasks/`, not inside `.kandown/tasks/`.
 * The CLI's `kandown init` creates them at the project root, and a one-time
 * silent migration moves any legacy `.kandown/tasks/*.md` to the new location
 * on first access. See `bin/kandown.js → migrateTasksToTopLevel`.
 *
 * 📖 The parser in src/lib/parser.ts works on plain strings with zero browser
 * dependencies, so the CLI only adds a thin Node fs layer here. Moving a task
 * updates the task frontmatter status directly, which keeps task files as the
 * single source of truth.
 *
 * @functions
 *  → getProjectRoot      — returns the project root (parent of .kandown/)
 *  → getTasksDir         — returns the project-root ./tasks/ absolute path
 *  → listTaskIds         — scans ./tasks/*.md and ./tasks/archive/*.md
 *  → listTaskFilenames    — the raw task filenames in one directory
 *  → findTaskPath        — resolves an active or archived task file
 *  → newTaskFilePath     — the path a task about to be created should be written to
 *  → readBoard           — scans ./tasks/*.md and returns a ParsedBoard shape
 *  → readTask            — reads a task file by ID and returns a ParsedTask
 *  → moveTaskToColumn    — updates a task frontmatter status (boolean)
 *  → moveTaskToColumnDetailed — same move, returning the gate verdict
 *  → assignTaskToAgent   — writes a canonical agent id into `assignee:`
 *
 * @exports getProjectRoot, getTasksDir, listTaskIds, listTaskFilenames, findTaskPath, newTaskFilePath, readBoard, readTask, moveTaskToColumn, moveTaskToColumnDetailed, writeReturnedTask, MoveOutcome, MoveRefusal, assignTaskToAgent, undoLastAction, undoLastActionDetailed, UndoOutcome, UndoRefusal
 * @see src/lib/parser.ts — pure string parsers reused here
 * @see src/lib/task-filename.ts — the shared id ↔ filename policy, including slugs
 */

import { existsSync, readdirSync, readFileSync, mkdirSync, renameSync, unlinkSync } from 'node:fs';
import { dirname, join, sep, basename } from 'node:path';
import { resolveDependencyStatus, resolveTransition, terminalStatus } from '../../lib/dependencies.js';
import { withDoneDate } from '../../lib/done-date.js';
import { resolveDodGate, returnedFrontmatter } from '../../lib/dod-gate.js';
import { atomicWriteFileSync } from './atomic-write.js';
import { buildColumnsFromTasks, isArchived, parseTaskFile, taskToBoardTask } from '../../lib/parser.js';
import { serializeTaskFile } from '../../lib/serializer.js';
import { stampUpdated } from '../../lib/task-meta.js';
import {
  buildTaskFilename,
  categorySegmentFromFrontmatter,
  isTaskFilename,
  parseTaskFilename,
  resolveTaskFilename,
  taskIdFromFilename,
} from '../../lib/task-filename.js';
import { parseTaskTitle } from '../../lib/task-title-category.js';
import type { ParsedBoard, ParsedTask, TaskFrontmatter } from '../../lib/types.js';
import { loadConfig } from './config.js';
import { generateKeyBetween, isValidRank, rankAfterAll } from '../../lib/rank';

/**
 * 📖 Returns the project root directory (one level above .kandown/).
 * e.g. /home/user/myproject/.kandown → /home/user/myproject
 */
export function getProjectRoot(kandownDir: string): string {
  return dirname(kandownDir);
}

/**
 * 📖 Returns the absolute path of the tasks directory at the project root.
 * Mirrors the web layout: `./tasks/` is a sibling of `.kandown/`.
 * e.g. /home/user/myproject/.kandown → /home/user/myproject/tasks
 */
export function getTasksDir(kandownDir: string): string {
  return join(getProjectRoot(kandownDir), 'tasks');
}

/**
 * 📖 The task Markdown files inside one directory, ignoring `README.md`-style
 * siblings, hidden files and anything unreadable. Returned unsorted: the shared
 * resolver does its own deterministic ordering.
 */
export function listTaskFilenames(directory: string): string[] {
  if (!existsSync(directory)) return [];
  try {
    return readdirSync(directory).filter(isTaskFilename);
  } catch {
    return [];
  }
}

/**
 * 📖 Every task id in the project, active and archived, whether the file is named
 * `t232.md` or `t232_remove_dead_code.md`.
 *
 * When two files claim the same id the first one wins (active before archived,
 * then code-unit order) and the duplicate is reported on stderr instead of
 * silently shadowing a task, because the file the user is editing might be the
 * one being dropped.
 */
export function listTaskIds(kandownDir: string): string[] {
  const tasksDir = getTasksDir(kandownDir);
  const owners = new Map<string, string>();
  for (const directory of [tasksDir, join(tasksDir, 'archive')]) {
    for (const name of listTaskFilenames(directory).sort()) {
      const id = taskIdFromFilename(name);
      if (!id) continue;
      const owner = owners.get(id);
      if (owner) {
        if (owner !== name) {
          console.error(`[kandown] Two files claim task ${id}: using ${owner}, ignoring ${name}`);
        }
        continue;
      }
      owners.set(id, name);
    }
  }
  return [...owners.keys()].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/**
 * 📖 Resolves a task id in the active directory first, then the archive, over
 * both the bare `t232.md` and the descriptive `t232_remove_dead_code.md` form.
 * IDs are restricted to file-safe task identifiers so API routes cannot escape
 * the project task directory through path traversal.
 */
export function findTaskPath(kandownDir: string, taskId: string): string | null {
  if (!/^[a-zA-Z0-9_-]+$/.test(taskId)) return null;
  const tasksDir = getTasksDir(kandownDir);
  for (const directory of [tasksDir, join(tasksDir, 'archive')]) {
    const match = resolveTaskFilename(taskId, listTaskFilenames(directory));
    if (!match) continue;
    if (match.ambiguousWith.length) {
      console.error(`[kandown] Task ${taskId} is claimed by several files, using ${match.filename} (also: ${match.ambiguousWith.join(', ')})`);
    }
    return join(directory, match.filename);
  }
  return null;
}

/**
 * 📖 Where a brand-new task file goes: `tasks/<id>_<three_words>.md`, or the bare
 * `tasks/<id>.md` when the title yields no ASCII slug. Existing filenames are
 * passed through so a collision can never overwrite another task.
 */
export function newTaskFilePath(
  kandownDir: string,
  id: string,
  title?: string | null,
  category?: string | null,
): string {
  const tasksDir = getTasksDir(kandownDir);
  const mode = loadConfig(kandownDir).board.taskFilenames;
  return join(tasksDir, buildTaskFilename(id, title, category, listTaskFilenames(tasksDir), mode));
}

/**
 * 📖 One-place write for an existing task: writes the content where the task
 * already lives, and renames the file when the category in the new
 * content's frontmatter differs from the category currently in the filename. The slug
 * part stays frozen; only the category segment follows the category, which is why
 * this helper only ever renames on a category change, never on a prose change.
 *
 * The rename uses `git mv` when the file is tracked, so history follows and a
 * follow-up commit records a rename rather than a delete plus an add. Falls
 * back to a plain rename otherwise.
 *
 * Pass `useGit: false` to skip the `git mv` step (for example when the
 * repository has staged work that should not be touched). Pass `useGit: false`
 * explicitly, the default `true` is what every existing call site wants.
 *
 * Returns the path the content was written to, plus the previous path when a
 * rename happened, so undo can reverse both halves in one entry.
 */
export function writeTaskContent(
  kandownDir: string,
  id: string,
  content: string,
  options: { useGit?: boolean } = {},
): { path: string; previousPath: string | null } {
  const useGit = options.useGit !== false;
  const tasksDir = getTasksDir(kandownDir);
  const previousPath = findTaskPath(kandownDir, id);
  const previousDir = previousPath ? dirname(previousPath) : tasksDir;
  const previousName = previousPath ? basename(previousPath) : null;
  const parsed = parseTaskFile(content);
  const fm = parsed.frontmatter;
  const parsedTitle = fm.title;
  // 📖 Project setting `board.taskFilenames: 'id'`: a new file is `<id>.md` and
  // an existing file is never renamed, whatever its current name.
  const mode = loadConfig(kandownDir).board.taskFilenames;
  const expectedName = buildTaskFilename(
    id,
    parsedTitle,
    categorySegmentFromFrontmatter(fm),
    listTaskFilenames(previousDir),
    mode,
  );

  let writeDir = previousDir;
  let writeName = previousName ?? expectedName;

  if (mode !== 'id' && previousName && previousName !== expectedName) {
    // 📖 Only rename when the category segment actually changed. A
    // bracket-stripped slug rename is the user's job (`kandown reslug
    // --force`), not this helper's: silently renaming `t232_remove_dead_code.md`
    // because someone rephrased the title would be surprising and noisy in
    // git history.
    const previousParsed = parseTaskFilename(previousName);
    const nextCategory = categorySegmentFromFrontmatter(fm);
    const previousCategory = previousParsed?.category ?? null;
    if (previousCategory !== nextCategory) {
      if (existsSync(join(writeDir, expectedName))) {
        // 📖 A race: another file already claims the expected name. We could
        // collide-suffix here, but doing so silently is exactly the kind of
        // "write landed in a file the user is not looking at" bug the resolver
        // exists to prevent. Bail with the previous path and let the caller
        // surface the error.
        throw new Error(`Cannot rename ${id}: ${expectedName} already exists in ${writeDir}`);
      }
      const from = join(writeDir, previousName);
      const to = join(writeDir, expectedName);
      if (useGit && isTrackedByGit(from)) {
        renameFileViaGit(from, to);
      } else {
        renameSync(from, to);
      }
      writeName = expectedName;
    }
  } else if (!previousName) {
    writeName = expectedName;
    if (!existsSync(writeDir)) mkdirSync(writeDir, { recursive: true });
  }

  const finalPath = join(writeDir, writeName);
  atomicWriteFileSync(finalPath, content);
  return { path: finalPath, previousPath };
}

/**
 * 📖 True when `path` sits inside a git worktree and is tracked by it. Same
 * definition `kandown reslug` uses, copied here rather than imported so this
 * module stays self-contained: `board-reader.ts` is the path for the CLI, the
 * `reslug` command is an end-user affordance that does not need to be loaded
 * by every read.
 */
function isTrackedByGit(path: string): boolean {
  // `git ls-files --error-unmatch` prints to stdout and exits 0 only when the
  // path is tracked. Redirecting stdout to ignore keeps the helper quiet on
  // hits and the exit code carries the answer.
  const res = require('node:child_process').spawnSync(
    'git', ['ls-files', '--error-unmatch', '--', basename(path)],
    { cwd: dirname(path), encoding: 'utf8', stdio: ['ignore', 'ignore', 'ignore'] },
  );
  return res.status === 0;
}

/**
 * 📖 `git mv` that ignores failure and returns silently: a tracked-but-renamed
 * elsewhere situation should not block a write, and the fallback path was
 * already tried by `renameSync` if `git mv` rejected the move.
 */
function renameFileViaGit(from: string, to: string): void {
  const res = require('node:child_process').spawnSync(
    'git', ['mv', '--', basename(from), basename(to)],
    { cwd: dirname(from), encoding: 'utf8', stdio: ['ignore', 'ignore', 'pipe'] },
  );
  if (res.status !== 0) {
    // 📖 Git refused: the worktree might be dirty, the file may be on a
    // different filesystem, anything. Fall back to a plain rename so the
    // write still completes; the next `git status` will show a delete plus
    // an add instead of a rename, which is annoying but not broken.
    renameSync(from, to);
  }
}

/**
 * 📖 Scans task files and derives board columns from task frontmatter.
 * Missing task status values use the project's first configured column.
 * Tolerates individual unreadable task files — they are skipped with a stderr
 * warning instead of crashing the whole board render (t112).
 */
export function readBoard(kandownDir: string): ParsedBoard {
  const config = loadConfig(kandownDir);
  const ids = listTaskIds(kandownDir);
  const tasks: ParsedTask[] = [];
  for (const id of ids) {
    try {
      const task = readTask(kandownDir, id, config.board.columns[0]);
      tasks.push({
        ...task,
        frontmatter: {
          ...task.frontmatter,
          id: task.frontmatter.id || id,
          status: task.frontmatter.status || config.board.columns[0] || 'Backlog',
        },
      });
    } catch (e) {
      // 📖 Skip the broken file but keep the rest of the board readable (t112).
      console.error(`[kandown] Failed to read task ${id}:`, (e as Error).message);
    }
  }

  return {
    frontmatter: null,
    title: 'Project Kanban',
    columns: buildColumnsFromTasks(tasks, config.board.columns, terminalStatus(config)),
  };
}

/**
 * 📖 Reads and parses a task file by its ID (e.g. 't-019').
 * Returns a minimal ParsedTask with just the id if the file doesn't exist.
 */
export function readTask(kandownDir: string, taskId: string, defaultStatus?: string): ParsedTask {
  const fallback = defaultStatus || loadConfig(kandownDir).board.columns[0] || 'Backlog';
  const taskPath = findTaskPath(kandownDir, taskId);
  if (!taskPath) {
    return {
      frontmatter: { id: taskId, title: `Task ${taskId}`, status: fallback },
      body: '',
    };
  }
  const content = readFileSync(taskPath, 'utf8');
  const parsed = parseTaskFile(content);
  // 📖 Path is the single source of truth for "archived". A file under
  // tasks/archive/ is archived even when its frontmatter flag is missing —
  // the typical case after a plain `git mv` from cleanup scripts, which was
  // the bug behind the `kandown list` duplicate rows. The frontmatter flag
  // is preserved as a cache for callers that read the file directly without
  // going through this helper (mostly the web filesystem layer, which has
  // its own path check below).
  const tasksDir = getTasksDir(kandownDir);
  const inArchive = taskPath.startsWith(join(tasksDir, 'archive') + sep);
  const archived = inArchive || isArchived(parsed);
  return {
    ...parsed,
    frontmatter: {
      ...parsed.frontmatter,
      id: parsed.frontmatter.id || taskId,
      status: parsed.frontmatter.status || fallback,
      // Normalize to a real boolean so JSON serializers and `=== true`
      // checks both behave consistently downstream.
      archived: archived ? true : parsed.frontmatter.archived,
    },
  };
}

/**
 * 📖 Why a move was refused.
 *  - `not-found`    : no task file carries that id (typo, or already deleted).
 *  - `blocked`      : the shared dependency gate said no; `blockedBy` lists the
 *                     unresolved dependency ids.
 *  - `open-dods`    : target is Done and DODs are open (src/lib/dod-gate.ts, t126).
 *  - `no-dods`      : target is Done and there are no DODs; the ticket was put
 *                     back into the ready column and given to the user.
 *  - `write-failed` : the task exists and the gate allowed it, but the read or
 *                     the atomic rewrite threw (locked file, full disk, EACCES).
 */
export type MoveRefusal = 'not-found' | 'blocked' | 'open-dods' | 'no-dods' | 'write-failed';

/**
 * 📖 The verdict of one `moveTaskToColumn` attempt. `message` is a complete,
 * user-facing sentence ready to be printed by a CLI, returned as an MCP error
 * or shown in a TUI toast, so no caller has to reconstruct the reason from a
 * bare `false` (the reason used to reach the user only as a stray
 * `console.error` from deep inside this module, which in Ink lands on top of
 * the rendered board).
 */
export interface MoveOutcome {
  ok: boolean;
  /** Set only when `ok` is false. */
  reason?: MoveRefusal;
  /** Unresolved dependency ids. Non-empty only when `reason === 'blocked'`. */
  blockedBy: string[];
  /** Ready-to-print sentence. Empty string when the move succeeded. */
  message: string;
}

/** t126: writes a ticket without DODs back into the ready column, with its assignee; `kandown undo` sees it. */
export function writeReturnedTask(
  kandownDir: string,
  taskId: string,
  path: string,
  verdict: { returnTo: string; assignee: string },
): void {
  const previousContent = readFileSync(path, 'utf8');
  const { frontmatter, body } = readTask(kandownDir, taskId);
  const newContent = serializeTaskFile(stampUpdated(returnedFrontmatter(frontmatter, taskId, verdict)), body);
  atomicWriteFileSync(path, newContent);
  pushUndo(kandownDir, { type: 'move', taskId, path, previousContent, newContent, timestamp: Date.now() });
}

/**
 * 📖 Moves a task between board columns and reports *why* when it cannot.
 * Same write path as `moveTaskToColumn` (the boolean version below is a thin
 * wrapper over this one), but it returns the gate verdict instead of swallowing
 * it, which is what lets `kandown move`, the MCP server and the TUI each phrase
 * the refusal in their own idiom from one shared decision.
 *
 * Never throws: a locked or unwritable file comes back as
 * `{ ok: false, reason: 'write-failed' }` rather than crashing the launcher
 * pipeline (t112).
 */
export function moveTaskToColumnDetailed(
  kandownDir: string,
  taskId: string,
  targetColumn: string,
): MoveOutcome {
  const taskPath = findTaskPath(kandownDir, taskId);
  if (!taskPath) {
    return { ok: false, reason: 'not-found', blockedBy: [], message: `Task not found: ${taskId}` };
  }

  try {
    const parsed = readTask(kandownDir, taskId);
    // 📖 Funnel through the canonical dependency gate. The board snapshot is
    // the full task list (active + archived) so an archived dep counts as
    // resolved — matching the rule every other interface now honors.
    const cfg = loadConfig(kandownDir);
    const ids = listTaskIds(kandownDir);
    const allTasks = ids.map((id) => {
      try { return readTask(kandownDir, id); } catch { return null; }
    }).filter((t): t is NonNullable<typeof t> => t !== null);
    const snap = resolveDependencyStatus(allTasks, cfg);
    const verdict = resolveTransition(parsed, targetColumn, snap, cfg);
    if (!verdict.allowed) {
      return {
        ok: false,
        reason: 'blocked',
        blockedBy: [...verdict.blockedBy],
        message: `Cannot move ${taskId} to ${targetColumn}: blocked by ${verdict.blockedBy.join(', ')}`,
      };
    }

    // 📖 t126: only tested tickets reach Done; without DODs the ticket goes back to Todo.
    const dodVerdict = resolveDodGate({
      id: taskId,
      status: parsed.frontmatter.status || cfg.board.columns[0] || 'Backlog',
      progress: taskToBoardTask(parsed).progress,
      sessions: parsed.frontmatter.sessions,
    }, targetColumn, cfg);
    if (!dodVerdict.allowed) {
      if (dodVerdict.kind === 'no-dods') writeReturnedTask(kandownDir, taskId, taskPath, dodVerdict);
      return { ok: false, reason: dodVerdict.kind, blockedBy: [], message: dodVerdict.message };
    }

    const prevContent = readFileSync(taskPath, 'utf8');
    const newContent = serializeTaskFile(stampUpdated(withDoneDate({
      ...parsed.frontmatter,
      id: taskId,
      status: targetColumn,
    }, parsed.frontmatter.status, cfg)), parsed.body);
    atomicWriteFileSync(taskPath, newContent);
    pushUndo(kandownDir, {
      type: 'move',
      taskId,
      path: taskPath,
      previousContent: prevContent,
      newContent,
      timestamp: Date.now(),
    });
    return { ok: true, blockedBy: [], message: '' };
  } catch (e) {
    return {
      ok: false,
      reason: 'write-failed',
      blockedBy: [],
      message: `Failed to move task ${taskId} to ${targetColumn}: ${(e as Error).message}`,
    };
  }
}

/**
 * 📖 Updates the task frontmatter status to move it between board columns.
 * @returns true when the task file exists, the gate allowed it and it was
 * written, false otherwise.
 *
 * 📖 Kept as the compatibility surface for the callers that only branch on
 * success (the TUI, which pre-checks the gate itself, and the launcher). It
 * logs the refusal on stderr so nothing that used to be reported goes silent;
 * callers that want to *render* the reason should use
 * `moveTaskToColumnDetailed` instead of parsing this log line.
 */
export function moveTaskToColumn(
  kandownDir: string,
  taskId: string,
  targetColumn: string,
): boolean {
  const outcome = moveTaskToColumnDetailed(kandownDir, taskId, targetColumn);
  if (!outcome.ok && outcome.reason !== 'not-found') {
    console.error(`[kandown] ${outcome.message}`);
  }
  return outcome.ok;
}

/**
 * 📖 Writes `assignee: <agentId>` into a task's frontmatter. Called by the
 * launcher just before an agent is spawned, so "start this task on Codex" and
 * "this task belongs to Codex" are one action instead of two: the board, the
 * web view and the task file all agree the moment the agent opens.
 *
 * 📖 The value stored is the *canonical catalog id* (`claude`, not
 * `claude-code`), which is exactly what `resolveAgentEntry` reads back on the
 * next `a` press to skip the picker, and what the web avatar resolver matches
 * against. Writing an alias here would work for one side and not the other.
 *
 * 📖 No-ops (returns true) when the task is already assigned to that agent, so
 * relaunching a task does not churn `updated:` or the git diff. Returns false
 * when the task file is missing or unwritable; the caller decides whether that
 * is fatal (it is not: an unassigned launch still beats no launch).
 */
export function assignTaskToAgent(kandownDir: string, taskId: string, agentId: string): boolean {
  const taskPath = findTaskPath(kandownDir, taskId);
  if (!taskPath) return false;
  try {
    const parsed = readTask(kandownDir, taskId);
    if (parsed.frontmatter.assignee === agentId) return true;
    const prevContent = readFileSync(taskPath, 'utf8');
    const newContent = serializeTaskFile(stampUpdated({
      ...parsed.frontmatter,
      id: taskId,
      assignee: agentId,
    }), parsed.body);
    atomicWriteFileSync(taskPath, newContent);
    pushUndo(kandownDir, {
      type: 'move',
      taskId,
      path: taskPath,
      previousContent: prevContent,
      newContent,
      timestamp: Date.now(),
    });
    return true;
  } catch (e) {
    console.error(`[kandown] Failed to assign task ${taskId} to ${agentId}:`, (e as Error).message);
    return false;
  }
}

interface UndoRecord {
  type: 'move' | 'create' | 'delete' | 'archive';
  taskId: string;
  path: string;
  previousContent: string | null;
  newContent: string | null;
  timestamp: number;
}

/** 📖 Exported for the one sibling writer that predates the journal:
 *  task-move.ts (the gated multi-file move used by the web and the daemon).
 *  Everything else journals here and only here (rule 6). */
export function pushUndo(kandownDir: string, record: UndoRecord): void {
  try {
    const undoDir = join(kandownDir, '.undo');
    if (!existsSync(undoDir)) mkdirSync(undoDir, { recursive: true });
    const logPath = join(undoDir, 'log.json');
    let list: UndoRecord[] = [];
    if (existsSync(logPath)) {
      try { list = JSON.parse(readFileSync(logPath, 'utf8')); } catch { list = []; }
    }
    list.unshift(record);
    if (list.length > 50) list = list.slice(0, 50);
    atomicWriteFileSync(logPath, JSON.stringify(list, null, 2));
  } catch {
    // Non-fatal
  }
}

/**
 * 📖 Why an undo refused to run.
 *  - `empty`      — the journal has no entry (or is unreadable).
 *  - `drifted`    — the target file changed after the journalized mutation:
 *                   reverting would silently destroy those newer edits, so
 *                   the entry is kept and the human decides.
 *  - `write-failed` — the revert itself could not be written.
 */
export type UndoRefusal = 'empty' | 'drifted' | 'write-failed';

/**
 * 📖 The verdict of one undo attempt, mirroring the MoveOutcome pattern: the
 * caller learns WHAT would be reverted and WHY it refused, instead of a bare
 * boolean that turns "the file moved on since" into "nothing to undo".
 */
export interface UndoOutcome {
  ok: boolean;
  /** Set only when `ok` is false. */
  reason?: UndoRefusal;
  /** The entry the undo would have reverted (the newest one). */
  record?: UndoRecord;
}

/**
 * 📖 Reverts the newest journalized mutation and reports *why* when it does
 * not. Safety contract (learned the hard way): the revert only runs when the
 * target file is EXACTLY where the mutation left it. Any edit that landed
 * after the mutation (a subtask checked, a report written) makes the blind
 * restore a silent data loss, so a drifted entry refuses and STAYS in the
 * journal for the human. Never throws.
 */
export function undoLastActionDetailed(kandownDir: string): UndoOutcome {
  let list: UndoRecord[] = [];
  let record: UndoRecord | undefined;
  try {
    const logPath = join(kandownDir, '.undo', 'log.json');
    if (!existsSync(logPath)) return { ok: false, reason: 'empty' };
    list = JSON.parse(readFileSync(logPath, 'utf8'));
    if (!list || list.length === 0) return { ok: false, reason: 'empty' };
    record = list[0];

    // 📖 Drift gate: the file must still hold exactly what the mutation
    // produced. For a `create` undo (previousContent null) the file must not
    // have been edited since creation either.
    const currentContent = existsSync(record.path) ? readFileSync(record.path, 'utf8') : null;
    const drifted = currentContent === null
      ? record.newContent !== null
      : record.newContent === null || currentContent !== record.newContent;
    if (drifted) return { ok: false, reason: 'drifted', record };

    list.shift();
    atomicWriteFileSync(logPath, JSON.stringify(list, null, 2));

    if (record.previousContent === null) {
      if (existsSync(record.path)) unlinkSync(record.path);
    } else {
      const dir = dirname(record.path);
      if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
      atomicWriteFileSync(record.path, record.previousContent);
      if (record.newContent !== null && record.path.includes('/archive/')) {
        const activePath = record.path.replace('/archive/', '/');
        if (existsSync(activePath)) unlinkSync(activePath);
      }
    }
    return { ok: true, record };
  } catch {
    return { ok: false, reason: record ? 'write-failed' : 'empty', record };
  }
}

/**
 * 📖 Boolean wrapper for callers that only need success (the TUI `u` key).
 * Drifted entries surface as false there; the detailed verdict lives in
 * {@link undoLastActionDetailed}.
 */
export function undoLastAction(kandownDir: string): boolean {
  return undoLastActionDetailed(kandownDir).ok;
}

export function createTaskInBoard(kandownDir: string, rawInput: string, status?: string): string {
  const tasksDir = getTasksDir(kandownDir);
  if (!existsSync(tasksDir)) mkdirSync(tasksDir, { recursive: true });
  const ids = listTaskIds(kandownDir);
  let maxN = 0;
  for (const id of ids) {
    const m = id.match(/^t(\d+)$/i);
    if (m) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxN) maxN = n;
    }
  }
  const newId = `t${maxN + 1}`;
  const config = loadConfig(kandownDir);
  const targetStatus = status || (config.board.columns[0] ?? 'Backlog');

  let text = rawInput.trim();
  let priority: string | undefined;
  const tags: string[] = [];
  let assignee: string | undefined;
  let due: string | undefined;
  const depends_on: string[] = [];

  text = text.replace(/(?:^|\s)p([1-4])(?:\s|$)/i, (_, level) => { priority = `P${level}`; return ' '; });
  text = text.replace(/(?:^|\s)#([a-zA-Z0-9_-]+)/g, (_, tag) => { tags.push(tag.toLowerCase()); return ' '; });
  text = text.replace(/(?:^|\s)@([a-zA-Z0-9_-]+)/g, (_, user) => { assignee = user; return ' '; });
  text = text.replace(/(?:^|\s)due:([^\s]+)/i, (_, d) => { due = d; return ' '; });
  text = text.replace(/(?:^|\s)\+([a-zA-Z0-9_-]+)/g, (_, depId) => { depends_on.push(depId); return ' '; });
  const title = text.replace(/\s+/g, ' ').trim() || rawInput;

  // 📖 A leading `[CATEGORY]` bracket in the title is normalized into the
  // first-class `category:` field and stripped from the prose, so the drawer
  // and the filename share one structured source of truth.
  const { category, cleanTitle } = parseTaskTitle(title);

  // 📖 A brand-new task is "updated" at creation time too, so the Age column
  // reads its real age from second one instead of falling back to the
  // day-precision `created` date.
  // 📖 New tasks go to the bottom of the global rank (src/lib/rank.ts), across
  // active and archived tasks, like Jira.
  const rank = rankAfterAll(ids.map((id) => {
    try { return readTask(kandownDir, id).frontmatter.rank; } catch { return null; }
  }));
  const fm: TaskFrontmatter = stampUpdated(withDoneDate<TaskFrontmatter>({
    id: newId,
    rank,
    title: category ? cleanTitle : title,
    status: targetStatus,
    created: new Date().toISOString().slice(0, 10),
  }, undefined, loadConfig(kandownDir)));
  if (category) fm.category = category;
  if (priority) fm.priority = priority;
  if (assignee) fm.assignee = assignee;
  if (tags.length > 0) fm.tags = tags;
  if (due) fm.due = due;
  if (depends_on.length > 0) fm.depends_on = depends_on;

  const content = serializeTaskFile(fm, '');
  const taskPath = newTaskFilePath(kandownDir, newId, title);
  atomicWriteFileSync(taskPath, content);
  pushUndo(kandownDir, {
    type: 'create',
    taskId: newId,
    path: taskPath,
    previousContent: null,
    newContent: content,
    timestamp: Date.now(),
  });
  return newId;
}

export function deleteTaskInBoard(kandownDir: string, taskId: string): boolean {
  const taskPath = findTaskPath(kandownDir, taskId);
  if (!taskPath) return false;
  try {
    const prevContent = readFileSync(taskPath, 'utf8');
    unlinkSync(taskPath);
    pushUndo(kandownDir, {
      type: 'delete',
      taskId,
      path: taskPath,
      previousContent: prevContent,
      newContent: null,
      timestamp: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

export function archiveTaskInBoard(kandownDir: string, taskId: string): boolean {
  const tasksDir = getTasksDir(kandownDir);
  const match = resolveTaskFilename(taskId, listTaskFilenames(tasksDir));
  if (!match) return false;
  const taskPath = join(tasksDir, match.filename);
  if (!existsSync(taskPath)) return false;
  try {
    const prevContent = readFileSync(taskPath, 'utf8');
    const archiveDir = join(tasksDir, 'archive');
    if (!existsSync(archiveDir)) mkdirSync(archiveDir, { recursive: true });
    const parsed = readTask(kandownDir, taskId);
    const newContent = serializeTaskFile(stampUpdated({
      ...parsed.frontmatter,
      id: taskId,
      archived: true,
    }), parsed.body);
    // 📖 Archiving keeps the filename it had, slug included, so the archive stays
    // as readable as the board and a later restore is a plain move back.
    const destPath = join(archiveDir, match.filename);
    atomicWriteFileSync(destPath, newContent);
    unlinkSync(taskPath);
    pushUndo(kandownDir, {
      type: 'archive',
      taskId,
      path: destPath,
      previousContent: prevContent,
      newContent,
      timestamp: Date.now(),
    });
    return true;
  } catch {
    return false;
  }
}

export function listTemplates(kandownDir: string): string[] {
  const tplDir = join(kandownDir, 'templates');
  if (!existsSync(tplDir)) return [];
  return readdirSync(tplDir).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3));
}

export function getTemplateContent(kandownDir: string, name: string): string | null {
  const tplPath = join(kandownDir, 'templates', `${name}.md`);
  if (!existsSync(tplPath)) return null;
  try {
    return readFileSync(tplPath, 'utf8');
  } catch {
    return null;
  }
}

/**
 * 📖 One-time switch to the global rank (src/lib/rank.ts): every task without
 * a valid rank gets one, in ticket-number order (t0 most important), after
 * the tasks that already have a rank. Tasks with a rank are left untouched.
 * Active and archived tasks. Returns the ids that were written.
 */
export function assignMissingRanks(kandownDir: string): string[] {
  const tasks = listTaskIds(kandownDir).flatMap((id) => {
    try { return [{ id, task: readTask(kandownDir, id) }]; } catch { return []; }
  });
  const unranked = tasks
    .filter(({ task }) => !isValidRank(task.frontmatter.rank))
    .sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  let last: string | null = rankAfterAll(tasks.map(({ task }) => task.frontmatter.rank));
  const written: string[] = [];
  for (const [index, { id, task }] of unranked.entries()) {
    const path = findTaskPath(kandownDir, id);
    if (!path) continue;
    const rank: string = index === 0 ? last : generateKeyBetween(last, null);
    last = rank;
    atomicWriteFileSync(path, serializeTaskFile({ ...task.frontmatter, id, rank }, task.body));
    written.push(id);
  }
  return written;
}
