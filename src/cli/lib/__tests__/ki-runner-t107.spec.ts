/**
 * @file The script `kandown ki` (t107) with a stand-in for Claude Code
 * @description Real board files, real git (worktrees in a temp folder); the
 * Claude Code run is replaced by a function that moves the ticket, writes a
 * session log and prints stream-json lines like the real program.
 */

import { parseComments } from '../../../lib/comments.js';
import { statSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { liveRun } from '../ki/live-run';
import { ProgressFile } from '../ki/progress';
import { normalizeKandownConfig } from '../../../lib/config';
import { runShare, usedEur } from '../../../lib/ki-limit';
import { parseSessions, sumSessions } from '../../../lib/sessions';
import { parseTaskFile } from '../../../lib/parser';
import { moveTaskToColumnDetailed } from '../board-reader';
import { formatDuration, StatusLine } from '../ki/activity';
import { KiRunner } from '../ki/control';
import { NOTES } from '../ki/states';
import { buildPrompt, parseLimitReset, RunRegistry } from '../ki/run';
import { pickNext } from '../ki/selection';
import { claudeProjectKey, type KiDeps, type KiTask } from '../ki/types';
import { loadKiSettings, reposForElements, type KiSettings } from '../ki/settings';

const COLUMNS = ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'];

let root: string;
let board: string;
let kandownDir: string;

function git(args: string[], cwd: string) {
  return spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
}

function writeConfig(meta: Record<string, unknown>) {
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: { columns: COLUMNS, columnMeta: meta } }));
}

function writeTask(id: string, fields: Record<string, string>) {
  const head = Object.entries({ id, title: `Ticket ${id}`, ...fields }).map(([k, v]) =>
    v.includes('\n') ? `${k}: |\n${v.split('\n').map(l => `  ${l}`).join('\n')}` : `${k}: ${v}`).join('\n');
  writeFileSync(join(board, 'tasks', `${id}.md`), `---\n${head}\n---\n\nText\n\n## Subtasks\n\n- [x] Tested\n`);
}

function readFm(id: string) {
  return parseTaskFile(readFileSync(join(board, 'tasks', `${id}.md`), 'utf8')).frontmatter;
}

const DEFAULT_META = {
  Backlog: { role: 'backlog' },
  Todo: { role: 'ready' },
  'In Progress': { role: 'active', instructions: 'Entwickeln.', aiWorks: true },
  Review: { role: 'review' },
  Done: { role: 'terminal' },
};

function settings(extra: Partial<KiSettings> = {}): KiSettings {
  return {
    worktreeRoot: join(root, 'ki'),
    stateDir: join(root, 'ki', '.laeufe'),
    repos: [{ key: 'beatcut', path: board, mainBranch: 'main', elements: '*' }],
    eurLimit: 2,
    pollSeconds: 60,
    claudeProjectsDir: join(root, 'claude-projects'),
    mcpServer: 'kandown',
    model: 'claude-opus-5-5',
    effort: 'high',
    ...extra,
  };
}

function logLine(output: number, model = 'claude-opus-5-5') {
  return JSON.stringify({
    type: 'assistant',
    timestamp: '2026-12-18T10:00:00.000Z',
    message: { id: `m${output}`, model, usage: { input_tokens: 10, cache_creation_input_tokens: 20, cache_read_input_tokens: 300, output_tokens: output } },
  });
}

interface FakeCall { args: string[]; cwd: string; env: NodeJS.ProcessEnv }
type Behaviour = (call: FakeCall, emit: (line: Record<string, unknown>) => void) => number;

const stops: number[] = [];

function fakeDeps(behaviour: Behaviour, calls: FakeCall[], alive = new Set<number>()): KiDeps {
  let pid = 1000;
  return {
    now: () => new Date('2026-12-18T10:00:00'),
    sleep: async () => {},
    spawnClaude(args, cwd, env, onLine) {
      const call = { args, cwd, env };
      calls.push(call);
      const code = behaviour(call, line => onLine(JSON.stringify(line)));
      const own = ++pid;
      return { pid: own, stop: () => { stops.push(own); }, done: Promise.resolve(code) };
    },
    git: (args, cwd) => {
      const r = git(args, cwd);
      return { status: r.status, stdout: r.stdout, stderr: r.stderr };
    },
    isClaudeAlive: p => alive.has(p),
    newSessionId: () => '11111111-2222-3333-4444-555555555555',
    log: () => {},
  };
}

/** Writes the session log where Claude Code would, under the folder the run worked in. */
function writeLog(call: FakeCall, sessionId: string, output: number) {
  const dir = join(root, 'claude-projects', claudeProjectKey(call.cwd));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${sessionId}.jsonl`), logLine(output) + '\n');
}

function sessionIdOf(call: FakeCall): string {
  const at = call.args.indexOf('--session-id');
  return at >= 0 ? call.args[at + 1] : call.args[call.args.indexOf('--resume') + 1];
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ki-t107-'));
  board = join(root, 'projekt');
  kandownDir = join(board, '.kandown');
  mkdirSync(join(board, 'tasks'), { recursive: true });
  mkdirSync(kandownDir, { recursive: true });
  writeConfig(DEFAULT_META);
  git(['init', '-q', '-b', 'main'], board);
  git(['commit', '-q', '--allow-empty', '-m', 'start'], board);
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('choice of the next ticket (t107 Ablauf 1, Q.11, Q.12, Q.18)', () => {
  const config = normalizeKandownConfig({ board: { columns: COLUMNS, columnMeta: DEFAULT_META } });
  const task = (id: string, status: string, rank?: string, assignee?: string): KiTask =>
    ({ id, status, rank, assignee, archived: false, elements: [] });

  it('takes the highest rank of In Progress, also with assignee Human', () => {
    const pick = pickNext([task('t5', 'In Progress', 'b12'), task('t9', 'In Progress', 'b11', 'Human'), task('t1', 'Todo', 'a0')], config, () => false);
    expect(pick.task?.id).toBe('t9');
    expect(pick.column).toBe('In Progress');
  });

  it('takes nothing from a column without the checkbox (Q.18 B)', () => {
    const off = normalizeKandownConfig({ board: { columns: COLUMNS, columnMeta: { ...DEFAULT_META, 'In Progress': { role: 'active' } } } });
    expect(pickNext([task('t5', 'In Progress', 'b2')], off, () => false).task).toBeNull();
  });

  it('other checked columns: after In Progress, Human there is left alone (Q.11 A, Q.12 D)', () => {
    const both = normalizeKandownConfig({ board: { columns: COLUMNS, columnMeta: { ...DEFAULT_META, Backlog: { role: 'backlog', aiWorks: true } } } });
    expect(pickNext([task('t2', 'Backlog', 'b11'), task('t7', 'In Progress', 'b12')], both, () => false).task?.id).toBe('t7');
    expect(pickNext([task('t2', 'Backlog', 'b11')], both, () => false).task?.id).toBe('t2');
    expect(pickNext([task('t2', 'Backlog', 'b11', 'Human')], both, () => false).task).toBeNull();
  });

  it('Money has no meaning of its own: the same as Human in every column (t125)', () => {
    const both = normalizeKandownConfig({ board: { columns: COLUMNS, columnMeta: { ...DEFAULT_META, Backlog: { role: 'backlog', aiWorks: true } } } });
    expect(pickNext([task('t2', 'Backlog', 'b11', 'Money')], both, () => false).task).toBeNull();
    expect(pickNext([task('t2', 'In Progress', 'b11', 'Money')], both, () => false).task?.id).toBe('t2');
    expect(pickNext([task('t2', 'Review', 'b11', 'Money')], both, () => false).task).toBeNull();
  });

  it('skips tickets the caller excludes (live run, ended without moving)', () => {
    const pick = pickNext([task('t5', 'In Progress', 'b1'), task('t6', 'In Progress', 'b2')], config, id => id === 't5');
    expect(pick.task?.id).toBe('t6');
  });
});

describe('a run of the script', () => {
  it('new session: folder and branch, lock KI, ends in Review with note and numbers from the log', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const calls: FakeCall[] = [];
    let duringRun: Record<string, unknown> = {};
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps((call, emit) => {
      duringRun = readFm('t1') as Record<string, unknown>;
      emit({ type: 'system', subtype: 'init', session_id: sessionIdOf(call) });
      writeLog(call, sessionIdOf(call), 400);
      moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
      emit({ type: 'result', subtype: 'success', is_error: false, result: 'fertig' });
      return 0;
    }, calls));

    expect(await runner.step()).toBe('review');

    const call = calls[0];
    const wt = join(root, 'ki', 'beatcut-t1');
    expect(call.cwd).toBe(wt);
    expect(git(['rev-parse', '--abbrev-ref', 'HEAD'], wt).stdout.trim()).toBe('t1');
    expect(call.args).toContain('--session-id');
    expect(call.args.join(' ')).toContain('--permission-mode auto');
    expect(call.env.CLAUDE_CODE_RETRY_WATCHDOG).toBe('1');
    const mcp = JSON.parse(readFileSync(call.args[call.args.indexOf('--mcp-config') + 1], 'utf8'));
    expect(mcp.mcpServers.kandown.args.slice(-2)).toEqual(['--path', kandownDir]);
    expect(call.args[call.args.indexOf('-p') + 1]).toContain('Arbeitsauftrag der Spalte „In Progress“: Entwickeln.');

    expect(duringRun.assignee).toBe('KI');
    expect(parseSessions(duringRun.sessions)[0].note).toBe(NOTES.running);

    const fm = readFm('t1');
    expect(fm.assignee).toBe('Human');
    const rows = parseSessions(fm.sessions);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: '11111111-2222-3333-4444-555555555555', output: 400, model: 'claude-opus-5-5', note: NOTES.review });
    expect(existsSync(join(root, 'ki', '.laeufe'))).toBe(true);
    expect(readdirSync(join(root, 'ki', '.laeufe')).filter((f: string) => !f.startsWith('mcp-'))).toEqual([`protokoll-${claudeProjectKey(board)}-t1.log`]);

    // Q.17 A: the worktree's memory points to the project's memory.
    const link = join(root, 'claude-projects', claudeProjectKey(wt), 'memory');
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readlinkSync(link)).toBe(join(root, 'claude-projects', claudeProjectKey(board), 'memory'));
  });

  it('resumes the newest session; questions → Todo', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1', sessions: '{"id":"aaa","last":"2026-12-17T09:00:00Z","input":1,"cacheWrite":1,"cacheRead":1,"output":100,"note":"beendet: Rückfragen → Todo"}' });
    const calls: FakeCall[] = [];
    const runner = new KiRunner(kandownDir, 'vorsichtig', settings(), fakeDeps((call, emit) => {
      writeLog(call, 'aaa', 900);
      moveTaskToColumnDetailed(kandownDir, 't1', 'Todo');
      emit({ type: 'result', is_error: false, result: '' });
      return 0;
    }, calls));
    expect(await runner.step()).toBe('questions');
    expect(calls[0].args.slice(calls[0].args.indexOf('--resume'), calls[0].args.indexOf('--resume') + 2)).toEqual(['--resume', 'aaa']);
    expect(calls[0].args.join(' ')).toContain('--permission-mode acceptEdits');
    expect(calls[0].args[1]).toContain('Weiter mit Ticket t1');
    const rows = parseSessions(readFm('t1').sessions);
    expect(rows).toHaveLength(2);
    // Q.38 B: the row of the run before stays, the two add up to the session's 900.
    expect(rows[0]).toMatchObject({ id: 'aaa', output: 100, note: 'beendet: Rückfragen → Todo' });
    expect(rows[1]).toMatchObject({ id: 'aaa', output: 800, note: NOTES.questions });
    expect(readFm('t1').assignee).toBe('Human');
  });

  it('ended without moving the ticket: note, Human, script moves it to Todo (Q.21)', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const calls: FakeCall[] = [];
    const runner = new KiRunner(kandownDir, 'alles', settings(), fakeDeps(() => 0, calls));
    expect(await runner.step()).toBe('noMove');
    expect(calls[0].args.join(' ')).toContain('--permission-mode bypassPermissions');
    expect(parseSessions(readFm('t1').sessions)[0].note).toBe(NOTES.noMove);
    expect(readFm('t1').status).toBe('Todo');
    expect(readFm('t1').assignee).toBe('Human');
    expect(await runner.step()).toBe('idle');
    expect(calls).toHaveLength(1);
  });

  it('usage limit at the end: note with time, KI stays, the script waits', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const reset = Math.floor(new Date('2026-12-18T15:00:00').getTime() / 1000);
    const calls: FakeCall[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps((_c, emit) => {
      emit({ type: 'result', is_error: true, result: `Claude AI usage limit reached|${reset}` });
      return 1;
    }, calls));
    expect(await runner.step()).toBe('paused');
    const fm = readFm('t1');
    expect(fm.assignee).toBe('KI');
    expect(parseSessions(fm.sessions)[0].note).toBe('pausiert: Nutzungslimit bis 15:00');
    expect(await runner.step()).toBe('paused');
    expect(calls).toHaveLength(1);
  });

  it('usage limit while Claude Code waits itself (api_retry): note during the run, then running again', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const reset = Math.floor(new Date('2026-12-18T15:30:00').getTime() / 1000);
    const notes: string[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps((_c, emit) => {
      emit({ type: 'system', subtype: 'api_retry', usage_limit: { resets_at: reset } });
      notes.push(...parseSessions(readFm('t1').sessions).map(r => r.note ?? ''));
      emit({ type: 'assistant', message: { content: [] } });
      notes.push(...parseSessions(readFm('t1').sessions).map(r => r.note ?? ''));
      moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
      emit({ type: 'result', is_error: false, result: '' });
      return 0;
    }, []));
    expect(await runner.step()).toBe('review');
    expect(notes).toEqual(['pausiert: Nutzungslimit bis 15:30', NOTES.running]);
  });

  it('no connection (t218): note from the third try without a reply, running again with the first real answer', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const notes: string[] = [];
    const note = () => notes.push(parseSessions(readFm('t1').sessions).at(-1)?.note ?? '');
    const retry = (attempt: number, error_status: number | null) => ({ type: 'system', subtype: 'api_retry', attempt, max_retries: 300, retry_delay_ms: 515, error_status, error: 'unknown' });
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps((_c, emit) => {
      emit(retry(5, 529)); note();
      emit(retry(1, null)); emit(retry(2, null)); note();
      emit(retry(3, null)); note();
      emit({ type: 'assistant', message: { model: '<synthetic>', content: [] } }); note();
      emit({ type: 'assistant', message: { model: 'claude-opus-5-6', content: [] } }); note();
      emit(retry(3, null)); note();
      moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
      emit({ type: 'result', is_error: false, result: '' });
      return 0;
    }, []));
    expect(await runner.step()).toBe('review');
    expect(notes).toEqual([NOTES.running, NOTES.running, NOTES.offline, NOTES.offline, NOTES.running, NOTES.offline]);
    expect(parseSessions(readFm('t1').sessions).at(-1)?.note).toBe(NOTES.review);
  });

  it('crash: PID file without live process → "abgebrochen" and resumed; a live run is not started twice', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1', assignee: 'KI', sessions: '{"id":"bbb","last":"2026-12-18T09:00:00Z","input":0,"cacheWrite":0,"cacheRead":0,"output":10,"note":"läuft"}' });
    const s = settings();
    mkdirSync(s.stateDir, { recursive: true });
    const pidFile = join(s.stateDir, `${claudeProjectKey(board)}-t1.json`);
    writeFileSync(pidFile, JSON.stringify({ pid: 4242, ticket: 't1', sessionId: 'bbb', kandownDir, started: '' }));

    const liveCalls: FakeCall[] = [];
    const live = new KiRunner(kandownDir, 'auto', s, fakeDeps(() => 0, liveCalls, new Set([4242])));
    expect(await live.step()).toBe('idle');
    expect(liveCalls).toHaveLength(0);

    const notesSeen: string[] = [];
    const calls: FakeCall[] = [];
    const runner = new KiRunner(kandownDir, 'auto', s, fakeDeps(() => {
      notesSeen.push(...parseSessions(readFm('t1').sessions).map(r => r.note ?? ''));
      return 0;
    }, calls));
    await runner.step();
    expect(calls[0].args).toContain('bbb');
    expect(existsSync(pidFile)).toBe(false);
    // The crashed run keeps "abgebrochen", the resumed run has its own row "läuft" (Q.38 B).
    expect(notesSeen).toEqual([NOTES.aborted, NOTES.running]);
  });

  it('crash recovery writes "abgebrochen" into the ticket', async () => {
    writeTask('t1', { status: 'Review', rank: 'b1', assignee: 'KI', sessions: '{"id":"bbb","last":"2026-12-18T09:00:00Z","input":0,"cacheWrite":0,"cacheRead":0,"output":10,"note":"läuft"}' });
    const s = settings();
    mkdirSync(s.stateDir, { recursive: true });
    writeFileSync(join(s.stateDir, `${claudeProjectKey(board)}-t1.json`), JSON.stringify({ pid: 4242, ticket: 't1', sessionId: 'bbb', kandownDir, started: '' }));
    const runner = new KiRunner(kandownDir, 'auto', s, fakeDeps(() => 0, []));
    await runner.recoverAborted();
    expect(parseSessions(readFm('t1').sessions)[0].note).toBe(NOTES.aborted);
  });

  it('Backlog with checkbox: reads in the shared folder on the main branch, changes there are dropped (Q.19 A)', async () => {
    writeConfig({ ...DEFAULT_META, Backlog: { role: 'backlog', instructions: 'Prüfen.', aiWorks: true } });
    writeTask('t2', { status: 'Backlog', rank: 'b1' });
    writeTask('t3', { status: 'Backlog', rank: 'b2' });
    // t143: nobody has changed them for a while.
    for (const id of ['t2', 't3']) utimesSync(join(board, 'tasks', `${id}.md`), 0, 0);
    const calls: FakeCall[] = [];
    const foundBefore: boolean[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps((call) => {
      foundBefore.push(existsSync(join(call.cwd, 'kritzel.txt')));
      writeFileSync(join(call.cwd, 'kritzel.txt'), 'x');
      return 0;
    }, calls));
    expect(await runner.step()).toBe('checked');
    const readDir = join(root, 'ki', 'beatcut-main');
    expect(calls[0].cwd).toBe(readDir);
    expect(calls[0].args[1]).toContain('Lese-Ordner');
    expect(git(['rev-parse', '--abbrev-ref', 'HEAD'], readDir).stdout.trim()).toBe('HEAD');
    expect(existsSync(join(root, 'ki', 'beatcut-t2'))).toBe(false);
    // Backlog: Human, stays in Backlog (no move to Todo outside In Progress).
    expect(readFm('t2').status).toBe('Backlog');
    expect(readFm('t2').assignee).toBe('Human');
    expect(await runner.step()).toBe('checked');
    expect(calls[1].cwd).toBe(readDir);
    expect(foundBefore).toEqual([false, false]);
    // t2 is Human now, t3 was the second; a third look finds nothing.
    expect(await runner.step()).toBe('idle');
  });

  it('Done → folder and merged branch removed; Backlog → folder removed, branch kept (Q.9 A)', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    writeTask('t2', { status: 'In Progress', rank: 'b2' });
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps(() => 0, []));
    await runner.step();
    await runner.step();
    expect(existsSync(join(root, 'ki', 'beatcut-t1'))).toBe(true);
    expect(existsSync(join(root, 'ki', 'beatcut-t2'))).toBe(true);
    moveTaskToColumnDetailed(kandownDir, 't1', 'Done');
    moveTaskToColumnDetailed(kandownDir, 't2', 'Backlog');
    await runner.step();
    expect(existsSync(join(root, 'ki', 'beatcut-t1'))).toBe(false);
    expect(existsSync(join(root, 'ki', 'beatcut-t2'))).toBe(false);
    expect(git(['branch', '--list', 't1'], board).stdout.trim()).toBe('');
    expect(git(['branch', '--list', 't2'], board).stdout.trim()).toBe('t2');
  });

  it('ticket of two repos: two folders, the second as --add-dir (Q.16 A)', async () => {
    const fork = join(root, 'fork');
    mkdirSync(fork);
    git(['init', '-q', '-b', 'beatcut'], fork);
    git(['commit', '-q', '--allow-empty', '-m', 'start'], fork);
    writeTask('t1', { status: 'In Progress', rank: 'b1', element: '[Kandown, Player]' });
    const calls: FakeCall[] = [];
    const s = settings({ repos: [
      { key: 'beatcut', path: board, mainBranch: 'main', elements: '*' },
      { key: 'kandown', path: fork, mainBranch: 'beatcut', elements: ['Kandown'] },
    ] });
    const runner = new KiRunner(kandownDir, 'auto', s, fakeDeps(() => 0, calls));
    await runner.step();
    expect(calls[0].cwd).toBe(join(root, 'ki', 'beatcut-t1'));
    expect(calls[0].args.slice(-2)).toEqual(['--add-dir', join(root, 'ki', 'kandown-t1')]);
    expect(git(['rev-parse', '--abbrev-ref', 'HEAD'], join(root, 'ki', 'kandown-t1')).stdout.trim()).toBe('t1');
  });

  it('passes model and effort from the settings (Q.36 A)', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const calls: FakeCall[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings({ model: 'claude-opus-5-5', effort: 'high' }), fakeDeps((_c, emit) => {
      moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
      emit({ type: 'result', is_error: false, result: '' });
      return 0;
    }, calls));
    await runner.step();
    const at = calls[0].args.indexOf('--model');
    expect(at).toBeGreaterThanOrEqual(0);
    expect(calls[0].args[at + 1]).toBe('claude-opus-5-5');
    expect(calls[0].args[calls[0].args.indexOf('--effort') + 1]).toBe('high');
  });

  it('Claude Code reports another permission mode: run ends with error, ticket stays in its column (Q.35 A)', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const calls: FakeCall[] = [];
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps((call, emit) => {
      emit({ type: 'system', subtype: 'init', session_id: sessionIdOf(call), permissionMode: 'default' });
      return 0;
    }, calls));
    expect(await runner.step()).toBe('error');
    expect(parseSessions(readFm('t1').sessions)[0].note).toContain('„auto“ nicht übernommen');
    expect(readFm('t1').status).toBe('In Progress');
    expect(readFm('t1').assignee).toBe('Human');
  });

  it('writes the last assistant text as a comment when the run ends without moving (Q.34)', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps((_c, emit) => {
      emit({ type: 'assistant', message: { id: 'm1', content: [{ type: 'text', text: 'Ich kann das Ticket nicht lesen.' }], usage: { output_tokens: 10, input_tokens: 0, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 } } });
      emit({ type: 'result', is_error: false, result: '' });
      return 0;
    }, []));
    await runner.step();
    expect(parseComments(readFm('t1').comments)).toHaveLength(1);
    expect(parseComments(readFm('t1').comments)[0]!.author).toBe('KI');
    expect(String(readFm('t1').comments)).toContain('Letzte Meldung der KI: Ich kann das Ticket nicht lesen.');
  });

  it('logs every tool the AI uses (Q.37 part 1)', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    const logs: string[] = [];
    const deps = fakeDeps((_c, emit) => {
      emit({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', name: 'get_task', input: {} }] } });
      moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
      emit({ type: 'result', is_error: false, result: '' });
      return 0;
    }, []);
    deps.log = m => logs.push(m);
    const runner = new KiRunner(kandownDir, 'auto', settings(), deps);
    await runner.step();
    expect(logs.some(l => l === 't1 liest Ticket')).toBe(true);
  });
});

describe('live progress of a run (t128)', () => {
  const say = (text: string) => ({ type: 'assistant', message: { id: text, content: [{ type: 'text', text }] } });
  const doing = { type: 'assistant', message: { id: 'x', content: [{ type: 'tool_use', name: 'Bash', input: { description: 'Logik-Tests ausführen TOKEN=geheim123', command: 'TOKEN=geheim123 npx vitest run' } }] } };

  it('is readable during the run; at the end it is gone, the ticket stays free of it, the log keeps prompt and commands (t149 Q.4)', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1' });
    writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({ stateDir: settings().stateDir }));
    const progress = new ProgressFile(settings().stateDir, claudeProjectKey(board));
    let during: unknown;
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps((_c, emit) => {
      emit(say('Sperre eingebaut, jetzt Tests.'));
      emit(doing);
      new RunRegistry(settings().stateDir, claudeProjectKey(board)).write({ pid: process.pid, ticket: 't1', sessionId: 'x', kandownDir, started: '2026-12-18T09:00:00.000Z' });
      during = liveRun(kandownDir, 't1');
      expect(liveRun(kandownDir, 't2')).toBeNull();
      moveTaskToColumnDetailed(kandownDir, 't1', 'Review');
      return 0;
    }, []));
    await runner.step();
    expect(during).toMatchObject({ since: '2026-12-18T09:00:00.000Z', lines: [
      { kind: 'message', text: 'Sperre eingebaut, jetzt Tests.' },
      { kind: 'step', text: 'Logik-Tests ausführen TOKEN=•••' },
    ] });
    expect(JSON.stringify(during)).not.toContain('npx vitest');
    expect(readFm('t1').report).toBeUndefined();
    expect(readFm('t1').comments).toBeUndefined();
    const log = readFileSync(progress.logPath('t1'), 'utf8');
    expect(log).toContain('Auftrag:\nDu arbeitest an Ticket t1');
    expect(log).toContain('KI: Sperre eingebaut, jetzt Tests.');
    expect(log).toContain('$ TOKEN=••• npx vitest run');
    expect(log).not.toContain('geheim123');
    expect(statSync(progress.logPath('t1')).mode & 0o077).toBe(0);
    expect(liveRun(kandownDir, 't1')).toBeNull();
    expect(progress.read('t1')).toEqual([]);
  });

  it('a killed run is not shown as live; its last message becomes a comment at the next start', async () => {
    writeTask('t1', { status: 'Backlog', sessions: '{"id":"aaa","last":"2026-12-17T09:00:00Z","note":"läuft"}' });
    writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({ stateDir: settings().stateDir }));
    const registry = new RunRegistry(settings().stateDir, claudeProjectKey(board));
    registry.write({ pid: 2 ** 30, ticket: 't1', sessionId: 'aaa', kandownDir, started: '2026-12-18T09:00:00.000Z' });
    const progress = new ProgressFile(settings().stateDir, claudeProjectKey(board));
    progress.add('t1', { at: '2026-12-18T09:00:00.000Z', kind: 'message', text: 'Mitten in der Arbeit.' });
    expect(liveRun(kandownDir, 't1')).toBeNull();
    await new KiRunner(kandownDir, 'auto', settings(), fakeDeps(() => 0, [])).recoverAborted();
    expect(String(readFm('t1').comments)).toContain('Lauf abgebrochen, wird fortgesetzt. Letzte Meldung der KI: Mitten in der Arbeit.');
    expect(progress.read('t1')).toEqual([]);
  });
});

describe('a row per run (Q.38 B)', () => {
  const row = (output: number, extra = '') => `{"id":"aaa","last":"2026-12-17T10:00:00Z","kb":5,"input":4,"cacheWrite":5,"cacheRead":100,"output":${output}${extra}}`;
  const moved: Behaviour = () => { moveTaskToColumnDetailed(kandownDir, 't1', 'Review'); return 0; };

  it('a resumed session gets a second row with only the share of the new run', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1', eur_limit: '50', sessions: row(5986, ',"eur":0.1,"note":"beendet: fertig → Review"') });
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps((call, emit) => {
      writeLog(call, 'aaa', 8158);
      return moved(call, emit);
    }, []));
    expect(await runner.step()).toBe('review');
    const rows = parseSessions(readFm('t1').sessions);
    expect(rows.map(r => r.output)).toEqual([5986, 2172]);
    expect(rows.map(r => r.cacheRead)).toEqual([100, 200]);
    expect(rows[0].note).toBe('beendet: fertig → Review');
    expect(rows[1].run).toBe(new Date('2026-12-18T10:00:00').toISOString());
  });

  it('Claude Code goes on under another id: old rows follow it, nothing counts twice', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1', eur_limit: '50', sessions: row(5986) });
    const runner = new KiRunner(kandownDir, 'auto', settings(), fakeDeps((call, emit) => {
      emit({ type: 'system', subtype: 'init', session_id: 'neu' });
      writeLog(call, 'neu', 8158);
      return moved(call, emit);
    }, []));
    await runner.step();
    const rows = parseSessions(readFm('t1').sessions);
    expect(rows.map(r => [r.id, r.output])).toEqual([['neu', 5986], ['neu', 2172]]);
  });

  it('a crashed run keeps its own row; the resumed run gets a new one', async () => {
    const started = '2026-12-18T07:00:00.000Z';
    writeTask('t1', { status: 'Review', rank: 'b1', assignee: 'KI', sessions: `${row(10)}\n${row(0, `,"run":"${started}","note":"läuft"`)}` });
    const s = settings();
    mkdirSync(s.stateDir, { recursive: true });
    writeFileSync(join(s.stateDir, `${claudeProjectKey(board)}-t1.json`), JSON.stringify({ pid: 4242, ticket: 't1', sessionId: 'aaa', kandownDir, started }));
    writeLog({ args: [], cwd: board, env: {} }, 'aaa', 25);
    await new KiRunner(kandownDir, 'auto', s, fakeDeps(() => 0, [])).recoverAborted();
    const rows = parseSessions(readFm('t1').sessions);
    expect(rows.map(r => [r.output, r.note])).toEqual([[10, undefined], [15, NOTES.aborted]]);
  });

  it('shares add up to the whole session, also when an old row has no amounts', () => {
    const base = { id: 'a', last: '', input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
    const whole = { ...base, output: 100, usd: 3, eur: 2.7 };
    const first = { ...base, output: 40, usd: 1, eur: 0.9 };
    const second = runShare(whole, [first], 0.9);
    expect(second).toMatchObject({ output: 60, usd: 2, eur: 1.8 });
    expect(usedEur([first, second], 0.9)).toBeCloseTo(2.7);
    const old = { ...base, output: 40_000, model: 'claude-opus-5-5' };
    expect(usedEur([old, runShare(whole, [old], 0.9)], 0.9)).toBeCloseTo(2.7);
    expect(runShare(first, [whole], 0.9)).toMatchObject({ output: 0, usd: 0, eur: 0 });
  });

  it('a model without price (t102 Q.15) stays with the run that used it', () => {
    const base = { id: 'a', last: '', input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
    const priced = { ...base, usd: 1, eur: 0.9 };
    const mixed = { ...base, usd: 4, knownUsd: 2, eur: 1.8 };
    const second = runShare(mixed, [priced], 0.9);
    expect(second).toMatchObject({ usd: 3, knownUsd: 1, eur: 0.9 });
    expect(usedEur([priced, second], 0.9)).toBeCloseTo(3.6);
    const third = runShare({ ...base, usd: 5, knownUsd: 3, eur: 2.7 }, [priced, second], 0.9);
    expect(third).toMatchObject({ usd: 1, eur: 0.9 });
    expect(third.knownUsd).toBeUndefined();
    expect(usedEur([priced, second, third], 0.9)).toBeCloseTo(4.5);
  });

  it('the history of a session counts once in the sum row', () => {
    expect(sumSessions(parseSessions(`${row(1)}\n${row(2, ',"run":"x"').replace('"kb":5', '"kb":9')}`)).kb).toBe(9);
  });
});

describe('status line (Q.37 C)', () => {
  it('names ticket, duration, output tokens of this run and the last tool', async () => {
    writeTask('t1', { status: 'In Progress', rank: 'b1', eur_limit: '50', sessions: '{"id":"aaa","last":"","input":0,"cacheWrite":0,"cacheRead":0,"output":5986}' });
    let finish = (_code: number) => {};
    let emitLate = (_line: Record<string, unknown>) => {};
    const deps = fakeDeps(() => 0, []);
    let now = new Date('2026-12-18T10:00:00');
    deps.now = () => now;
    deps.spawnClaude = (args, cwd, env, onLine) => {
      writeLog({ args, cwd, env }, 'aaa', 8158);
      emitLate = line => onLine(JSON.stringify(line));
      return { pid: 7, stop: () => {}, done: new Promise(ok => { finish = ok; }) };
    };
    const runner = new KiRunner(kandownDir, 'auto', settings(), deps);
    const step = runner.step();
    while (!runner.runs().length) await new Promise(ok => setTimeout(ok, 5));
    emitLate({ type: 'assistant', message: { id: 'm', content: [{ type: 'tool_use', name: 'mcp__kandown__add_report', input: { id: 't1', report: 'x' } }] } });
    now = new Date('2026-12-18T10:00:48');
    expect(runner.statusLines()).toEqual(['⏳ t1 läuft seit 0:48, 2.172 Output-Tokens, zuletzt: schreibt einen Kommentar in Ticket t1']);
    finish(0);
    await step;
    expect(runner.statusLines()).toEqual([]);
  });

  it('formats the duration', () => {
    expect([48_000, 725_000, 3_725_000].map(formatDuration)).toEqual(['0:48', '12:05', '1:02:05']);
  });

  it('other output clears the lines and draws them again; without a terminal nothing is drawn', () => {
    const run = (isTTY: boolean) => {
      let text = '';
      const out = { isTTY, columns: 20, write: (t: string) => { text += t; } };
      const line = new StatusLine(out);
      line.update(['eins', 'x'.repeat(30)]);
      line.print(() => out.write('Meldung\n'));
      line.update([]);
      return text;
    };
    const lines = `eins\n${'x'.repeat(17)}…`;
    const clear = '\r\x1b[2K\x1b[1A\x1b[2K';
    expect(run(true)).toBe(`${lines}${clear}Meldung\n${lines}${clear}`);
    expect(run(false)).toBe('Meldung\n');
  });
});

describe('pieces', () => {
  it('repo by element (Q.16 A)', () => {
    const repos = [
      { key: 'beatcut', path: '/a', mainBranch: 'main', elements: '*' as const },
      { key: 'kandown', path: '/b', mainBranch: 'beatcut', elements: ['Kandown'] },
    ];
    expect(reposForElements(repos, ['Kandown']).map(r => r.key)).toEqual(['kandown']);
    expect(reposForElements(repos, ['Player']).map(r => r.key)).toEqual(['beatcut']);
    expect(reposForElements(repos, ['kandown', 'Player']).map(r => r.key)).toEqual(['beatcut', 'kandown']);
    expect(reposForElements(repos, []).map(r => r.key)).toEqual(['beatcut']);
  });

  it('ki.json with ~ paths', () => {
    writeFileSync(join(kandownDir, 'ki.json'), JSON.stringify({
      worktreeRoot: '~/Entwicklung/ki',
      repos: [{ key: 'beatcut', path: '.', mainBranch: 'main', elements: '*' }, { key: 'kandown', path: '~/Entwicklung/kandown', mainBranch: 'beatcut', elements: ['Kandown'] }],
    }));
    const s = loadKiSettings(kandownDir, '/home/x');
    expect(s.worktreeRoot).toBe('/home/x/Entwicklung/ki');
    expect(s.stateDir).toBe('/home/x/Entwicklung/ki/.laeufe');
    expect(s.repos[0].path).toBe(board);
    expect(s.repos[1].path).toBe('/home/x/Entwicklung/kandown');
    expect(s.eurLimit).toBe(2);
  });

  it('reset time of the usage limit', () => {
    const now = new Date('2026-12-18T10:00:00');
    expect(parseLimitReset('Claude AI usage limit reached|1797600000', now)?.getTime()).toBe(1797600000 * 1000);
    expect(parseLimitReset("5-hour limit reached ∙ resets 3pm", now)?.getHours()).toBe(15);
    expect(parseLimitReset('limit reached, resets at 9:30', now)?.getDate()).toBe(19);
    expect(parseLimitReset('nothing', now)).toBeNull();
  });

  it('checkbox survives the config normalisation (Q.13 A)', () => {
    const c = normalizeKandownConfig({ board: { columns: COLUMNS, columnMeta: { 'In Progress': { role: 'active', aiWorks: true }, Todo: { role: 'ready', aiWorks: 'yes' } } } });
    expect(c.board.columnMeta['In Progress'].aiWorks).toBe(true);
    expect(c.board.columnMeta.Todo.aiWorks).toBeUndefined();
  });

  it('t149: the prompt says whose DOD it is (assignee, older marks still count); the merge run does not need it', () => {
    const input = { id: 't3', column: 'In Progress', folders: [] };
    for (const resume of [false, true]) {
      const p = buildPrompt({ ...input, resume });
      for (const part of ['„human“: macht, prüft', '„ki“ oder kein assignee', '„HUMAN:“', '„[Human]“']) expect(p).toContain(part);
      expect(p).toContain('Solche DODs hakst du nie ab');
      expect(p).toContain('mit add_subtask einen DOD mit assignee „human“ an');
    }
    expect(buildPrompt({ ...input, resume: false, merge: true })).not.toContain('Zuständigkeit der DODs');
  });

  it('prompt names the rebase conflict', () => {
    const p = buildPrompt({ id: 't3', column: 'In Progress', resume: false, folders: [{ key: 'beatcut', path: '/k/beatcut-t3', mainBranch: 'main', conflict: true }] });
    expect(p).toContain('Konflikte');
    expect(p).toContain('/k/beatcut-t3 (Zweig t3, Hauptzweig main)');
  });

  describe('working rules in the prompt (t99 Q.19 A)', () => {
    const folder = { key: 'kandown', path: '/k/kandown-t3', mainBranch: 'main', conflict: false };

    it('every repo gets the question workflow, new and resumed', () => {
      for (const resume of [false, true]) {
        for (const key of ['kandown', 'beatcut']) {
          const p = buildPrompt({ id: 't3', column: 'In Progress', resume, folders: [{ ...folder, key }], projectRoot: '/p' });
          for (const part of ['add_question', 'auf einmal', 'Liste „options“', 'follow_up_to', 'add_comment', 'add_attachment', 'Rückfragen → „Todo“', 'Im Chat nur eine Zeile', '/p/CLAUDE.md']) {
            expect(p).toContain(part);
          }
          expect(p.match(/Regeln für die Arbeit am Ticket/g)).toHaveLength(1);
        }
      }
    });

    it('a reading run gets the question workflow, but nothing about commits', () => {
      const p = buildPrompt({ id: 't3', column: 'Backlog', resume: false, folders: [{ ...folder, readOnly: true }], projectRoot: '/p' });
      expect(p).toContain('add_question');
      expect(p).not.toContain('committen');
    });

    it('the merge run keeps its own steps', () => {
      const p = buildPrompt({ id: 't3', column: 'Review', resume: true, folders: [folder], merge: true, projectRoot: '/p' });
      expect(p).not.toContain('Regeln für die Arbeit am Ticket');
      expect(p).toContain('ohne Rückfrage');
    });
  });
});
