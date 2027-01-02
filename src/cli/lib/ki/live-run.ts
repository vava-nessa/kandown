/**
 * @file The live run of a ticket, for the board (t128)
 * @description Answers `GET /api/tasks/<id>/run`: is a run of `kandown ki` on
 * for this ticket, and what has it done so far.
 *
 * 📖 The note "läuft" in the ticket is not enough: it stays when the script
 * is killed, until the next start. Only the PID file together with a living
 * process says that the run is really on.
 *
 * @functions
 *  → liveRun: the run of a ticket, or null
 * @exports liveRun
 */

import { homedir } from 'node:os';
import { resolve } from 'node:path';
import type { LiveRun } from '../../../lib/live-run.js';
import { ProgressFile } from './progress.js';
import { RunRegistry } from './run.js';
import { loadKiSettings } from './settings.js';
import { claudeProjectKey } from './types.js';

function isAlive(pid: number): boolean {
  if (pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
}

export function liveRun(kandownDir: string, id: string, home = homedir()): LiveRun | null {
  const { stateDir } = loadKiSettings(kandownDir, home);
  const key = claudeProjectKey(resolve(kandownDir, '..'));
  const file = new RunRegistry(stateDir, key).all().find(f => f.ticket === id);
  if (!file || !isAlive(file.pid)) return null;
  return { since: file.started, lines: new ProgressFile(stateDir, key).read(id) };
}
