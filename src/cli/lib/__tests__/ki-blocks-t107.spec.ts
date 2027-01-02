/**
 * @file Building blocks of `kandown ki` (t107 Q.27, Q.30)
 * @description The state table, "only the board block writes into tickets",
 * stopping the current run, and only one script per project.
 */

import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseSessions } from '../../../lib/sessions';
import { parseTaskFile } from '../../../lib/parser';
import { KiRunner } from '../ki/control';
import { describeInstance, Instance, type InstanceDeps } from '../ki/instance';
import { endState, NOTES, STATES, type OutcomeKind, type RunEnd } from '../ki/states';
import type { KiDeps } from '../ki/types';

const KI_DIR = join(__dirname, '..', 'ki');

describe('state table (Q.27, picture t107-zustaende.png)', () => {
  it('green states give the ticket back (Human, at the limit Money, t125), yellow ones keep KI', () => {
    for (const [kind, rule] of Object.entries(STATES)) {
      if (rule.colour === 'green') expect(rule.assignee, kind).toBe(kind.startsWith('limit') ? 'Money' : 'Human');
      else expect(rule.assignee, kind).toBeNull();
    }
    const yellow = Object.entries(STATES).filter(([, r]) => r.colour === 'yellow').map(([k]) => k).sort();
    expect(yellow).toEqual(['aborted', 'paused', 'vmBusy', 'vmCrashed', 'vmInUse']);
  });

  it('the script moves to Todo only at the token limit and, from In Progress, without move (Q.5 A, Q.21, Q.29 A)', () => {
    const moves = Object.entries(STATES).filter(([, r]) => r.toReady !== 'never').map(([k, r]) => `${k}:${r.toReady}`).sort();
    expect(moves).toEqual(['limit:always', 'noMove:fromActive']);
  });

  it('end of a run → state', () => {
    const roles: Record<string, string> = { Todo: 'ready', Review: 'review', Done: 'terminal' };
    const roleOf = (c: string) => roles[c];
    const now = new Date('2026-12-18T10:00:00');
    const end: RunEnd = { code: 0, resultError: false, usageLimit: null, limitStop: false };
    const kind = (e: Partial<RunEnd>, after = 'In Progress'): OutcomeKind =>
      endState({ ...end, ...e }, 'In Progress', after, roleOf, now).kind;
    expect(kind({}, 'Todo')).toBe('questions');
    expect(kind({}, 'Review')).toBe('review');
    expect(kind({}, 'Done')).toBe('moved');
    expect(kind({})).toBe('noMove');
    expect(kind({ code: 143 })).toBe('aborted');
    expect(kind({ code: 1, usageLimit: { until: null } })).toBe('paused');
    expect(kind({ code: 143, limitStop: true })).toBe('limit');
    const paused = endState({ ...end, code: 1, usageLimit: { until: null } }, 'In Progress', 'In Progress', roleOf, now);
    expect(paused.note).toBe('pausiert: Nutzungslimit');
    expect(paused.waitUntil?.getTime()).toBe(now.getTime() + 30 * 60_000);
  });
});

describe('only the board block writes into tickets (Q.27, block 7)', () => {
  it('no other block imports the functions that write ticket files', () => {
    const writers = /\b(atomicWriteFileSync|moveTaskToColumnDetailed|serializeTaskFile|upsertSession)\b/;
    const offenders = readdirSync(KI_DIR)
      .filter(f => f.endsWith('.ts') && f !== 'board.ts')
      // instance.ts writes its own lock file, not a ticket
      .filter(f => f !== 'instance.ts')
      .filter(f => writers.test(readFileSync(join(KI_DIR, f), 'utf8')));
    expect(offenders).toEqual([]);
  });

  it('only the control block knows the other blocks', () => {
    const blocks = ['selection', 'checks', 'vm', 'folders', 'run', 'board', 'backup'];
    for (const block of blocks) {
      const text = readFileSync(join(KI_DIR, `${block}.ts`), 'utf8');
      const imported = blocks.filter(other => other !== block && new RegExp(`['"]\\./${other}(\\.js)?['"]`).test(text));
      expect(imported, block).toEqual([]);
    }
  });
});

let root: string;
let board: string;
let kandownDir: string;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ki-blocks-'));
  board = join(root, 'projekt');
  kandownDir = join(board, '.kandown');
  mkdirSync(join(board, 'tasks'), { recursive: true });
  mkdirSync(kandownDir, { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: {
    columns: ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'],
    columnMeta: { Todo: { role: 'ready' }, 'In Progress': { role: 'active', aiWorks: true }, Review: { role: 'review' }, Done: { role: 'terminal' } },
  } }));
  spawnSync('git', ['init', '-q', '-b', 'main'], { cwd: board });
  spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--allow-empty', '-m', 'start'], { cwd: board });
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('stopping the runs (--ersetzen, Q.30)', () => {
  it('the run is ended, the session stays: "abgebrochen", KI stays, resumed later', async () => {
    writeFileSync(join(board, 'tasks', 't1.md'), '---\nid: t1\ntitle: T\nstatus: In Progress\nrank: b1\n---\n\nText\n');
    let release: (code: number | null) => void = () => {};
    let stopped = 0;
    const deps: KiDeps = {
      now: () => new Date('2026-12-18T10:00:00'),
      sleep: async () => {},
      spawnClaude: () => ({ pid: 77, stop: () => { stopped++; release(143); }, done: new Promise(r => { release = r; }) }),
      git: (args, cwd) => {
        const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
        return { status: r.status, stdout: r.stdout, stderr: r.stderr };
      },
      isClaudeAlive: () => false,
      newSessionId: () => 'sss',
      log: () => {},
    };
    const runner = new KiRunner(kandownDir, 'auto', {
      worktreeRoot: join(root, 'ki'), stateDir: join(root, 'ki', '.laeufe'),
      repos: [{ key: 'beatcut', path: board, mainBranch: 'main', elements: '*' }],
      eurLimit: 2, pollSeconds: 60, claudeProjectsDir: join(root, 'cp'), mcpServer: 'kandown',
      model: 'claude-opus-5-5', effort: 'high',
    }, deps);
    const statuses: string[] = [];
    runner.onStatus = s => statuses.push(`${s.activity}${s.runs?.length ? ` ${s.runs.map(r => r.ticket).join(',')}` : ''}`);
    const step = runner.step();
    await new Promise(r => setTimeout(r, 50));
    runner.stopRuns();
    expect(await step).toBe('aborted');
    expect(stopped).toBe(1);
    const fm = parseTaskFile(readFileSync(join(board, 'tasks', 't1.md'), 'utf8')).frontmatter;
    expect(fm.assignee).toBe('KI');
    expect(parseSessions(fm.sessions)[0].note).toBe(NOTES.aborted);
    expect(statuses).toEqual(['läuft t1', 'wartet: nichts zu tun']);
  });
});

describe('only one script per project (Q.30)', () => {
  function deps(pid: number, alive: Set<number>, stops: number[] = []): InstanceDeps {
    return {
      pid,
      now: () => new Date('2026-12-18T14:05:00'),
      isScriptAlive: p => alive.has(p),
      sendStop: p => { stops.push(p); alive.delete(p); },
      sleep: async () => {},
    };
  }

  it('second start is refused and shows what the running one does', () => {
    const alive = new Set([100, 200]);
    const first = new Instance(join(root, 'state'), board, deps(100, alive));
    expect(first.acquire('auto').ok).toBe(true);
    first.update({ activity: 'läuft', ticket: 't102', sessionId: '1a2b3c4d-0000', since: new Date('2026-12-18T14:20:00').toISOString() });
    const second = new Instance(join(root, 'state'), board, deps(200, alive));
    const result = second.acquire('alles');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    const text = describeInstance(result.other, 'alles').join('\n');
    expect(text).toContain('läuft schon für dieses Projekt (Prozess 100, seit 18.12. 14:05, Modus „auto“)');
    expect(text).toContain('Jetzt: läuft t102 (Session 1a2b3c4d…, seit 18.12. 14:20)');
    expect(text).toContain('kandown ki --modus alles --ersetzen');
  });

  it('a lock whose process is gone is taken over', () => {
    const alive = new Set([200]);
    new Instance(join(root, 'state'), board, deps(100, new Set([100]))).acquire('auto');
    const next = new Instance(join(root, 'state'), board, deps(200, alive));
    expect(next.acquire('auto').ok).toBe(true);
    expect(next.read()?.pid).toBe(200);
  });

  it('--ersetzen ends the running one and takes its place; release removes the lock', async () => {
    const alive = new Set([100, 200]);
    const stops: number[] = [];
    const first = new Instance(join(root, 'state'), board, deps(100, alive));
    first.acquire('auto');
    const second = new Instance(join(root, 'state'), board, deps(200, alive, stops));
    expect((await second.replace('vorsichtig')).ok).toBe(true);
    expect(stops).toEqual([100]);
    expect(second.read()).toMatchObject({ pid: 200, mode: 'vorsichtig' });
    first.release();
    expect(existsSync(second.path)).toBe(true);
    second.release();
    expect(existsSync(second.path)).toBe(false);
  });

  it('another project has its own lock', () => {
    const alive = new Set([100, 200]);
    expect(new Instance(join(root, 'state'), board, deps(100, alive)).acquire('auto').ok).toBe(true);
    expect(new Instance(join(root, 'state'), join(root, 'anderes'), deps(200, alive)).acquire('auto').ok).toBe(true);
  });
});
