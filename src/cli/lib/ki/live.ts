/**
 * @file Live KI runs of a project (t129)
 * @description Answers the board's question "is the session marked „läuft“
 * really running?". The note stays in the ticket when `kandown ki` is killed,
 * so the board checks the processes before it lets a card glow.
 *
 * 📖 `script` true = the script itself runs. Then every „läuft“ is right: the
 * script corrects the note of a dead run by itself (recoverAborted), and there
 * is no gap between writing the note and writing the PID file. Without the
 * script only tickets whose own Claude process still lives count.
 *
 * 📖 t151: the ticket itself gets the numbers of a run only at its end. While
 * it is on, `rows` carries them for the board: read from Claude Code's session
 * log, computed like the row the script writes at the end. Nothing is written
 * into the ticket, so the board and the AI are never in each other's way.
 *
 * @functions
 *  → processCommands: command lines of the given PIDs, one `ps` call
 *  → readKiLive: script and tickets with a living process, and the numbers of their runs
 *
 * @exports KiLive, processCommands, readKiLive
 * @see src/lib/ki-live.ts: the browser side
 */

import { spawnSync } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseSessions, type SessionRecord } from '../../../lib/sessions.js';
import { readTaskFile } from '../cli-shared.js';
import { loadConfig } from '../config.js';
import { rowOfRun } from './board.js';
import { Instance } from './instance.js';
import { RunRegistry } from './run.js';
import { findSessionLogFiles, readSessionRecord } from './session-log.js';
import { loadKiSettings } from './settings.js';
import { NOTES } from './states.js';
import { claudeProjectKey } from './types.js';

export interface KiLive {
  script: boolean;
  tickets: string[];
  /** t151: ticket → row of its live run as of now; absent while the run has no log yet. */
  rows: Record<string, SessionRecord>;
}

/** 📖 The board asks every few seconds and a log can have several MB: read again only when a file has grown. */
const logs = new Map<string, { stamp: string; record: SessionRecord | null }>();

function sessionNumbers(claudeProjectsDir: string, sessionId: string, eurPerUsd: number | undefined): SessionRecord | null {
  const { main, subagents } = findSessionLogFiles(claudeProjectsDir, sessionId);
  if (!main) return null;
  const stamp = [String(eurPerUsd), ...[main, ...subagents].map(file => `${file} ${statSync(file).size}`)].join('\n');
  const known = logs.get(sessionId);
  if (known?.stamp === stamp) return known.record;
  const record = readSessionRecord(claudeProjectsDir, sessionId, { eurPerUsd, source: 'claude-code', note: NOTES.running });
  logs.set(sessionId, { stamp, record });
  return record;
}

export function processCommands(pids: number[]): Map<number, string> {
  const commands = new Map<number, string>();
  const valid = pids.filter(pid => Number.isInteger(pid) && pid > 0);
  if (!valid.length) return commands;
  const r = spawnSync('ps', ['-p', valid.join(','), '-o', 'pid=,command='], { encoding: 'utf8' });
  for (const line of (r.stdout ?? '').split('\n')) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/);
    if (m) commands.set(Number(m[1]), m[2] ?? '');
  }
  return commands;
}

export function readKiLive(
  kandownDir: string,
  commandsOf: (pids: number[]) => Map<number, string> = processCommands,
  settings: { stateDir: string; claudeProjectsDir: string } = loadKiSettings(kandownDir),
): KiLive {
  const projectRoot = resolve(kandownDir, '..');
  const runs = new RunRegistry(settings.stateDir, claudeProjectKey(projectRoot)).all();
  const script = new Instance(settings.stateDir, projectRoot, {
    pid: -1,
    now: () => new Date(),
    isScriptAlive: () => false,
    sendStop: () => undefined,
    sleep: () => Promise.resolve(),
  }).read();
  const commands = commandsOf([...runs.map(r => r.pid), ...(script ? [script.pid] : [])]);
  const alive = runs.filter(r => /claude/i.test(commands.get(r.pid) ?? ''));
  const rows: Record<string, SessionRecord> = {};
  if (alive.length) {
    const eurPerUsd = loadConfig(kandownDir).agent?.eurPerUsd;
    for (const id of logs.keys()) if (!alive.some(r => r.sessionId === id)) logs.delete(id);
    for (const r of alive) {
      // 📖 A log or ticket that cannot be read right now only leaves the numbers out, never the glow.
      try {
        const whole = sessionNumbers(settings.claudeProjectsDir, r.sessionId, eurPerUsd);
        if (!whole) continue;
        const written = parseSessions(readTaskFile(kandownDir, r.ticket)?.frontmatter.sessions);
        rows[r.ticket] = rowOfRun(whole, written, { id: r.sessionId, run: r.started }, eurPerUsd);
      } catch { /* next time */ }
    }
  }
  // 📖 The command is checked too: after a restart of the Mac a PID can belong to another program.
  return {
    script: !!script && /\bki\b/.test(commands.get(script.pid) ?? ''),
    tickets: alive.map(r => r.ticket),
    rows,
  };
}
