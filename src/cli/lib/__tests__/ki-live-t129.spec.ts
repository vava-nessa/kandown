/**
 * @file Live KI runs of a project (t129)
 * @description Script and runs count only while their process lives and is
 * really the script or Claude (a PID can be given to another program).
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { processCommands, readKiLive } from '../ki/live';
import { claudeProjectKey } from '../ki/types';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'kd-live-')); });
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const kandownDir = '/p/board/.kandown';
const key = claudeProjectKey('/p/board');
const run = (ticket: string, pid: number) =>
  writeFileSync(join(dir, `${key}-${ticket}.json`), JSON.stringify({ pid, ticket, sessionId: 's', kandownDir, started: '' }));
const live = (commands: Array<[number, string]>) => readKiLive(kandownDir, () => new Map(commands), { stateDir: dir, claudeProjectsDir: join(dir, 'claude') });

describe('readKiLive', () => {
  it('lists the tickets whose Claude process lives', () => {
    run('t1', 11); run('t2', 12); run('t3', 13);
    expect(live([[11, '/x/claude -p …'], [13, '/usr/bin/vim']])).toEqual({ script: false, tickets: ['t1'], rows: {} });
  });

  it('says whether the script runs', () => {
    writeFileSync(join(dir, `instanz-${key}.json`), JSON.stringify({ pid: 5, started: '', mode: 'auto', status: { activity: 'läuft' }, updated: '' }));
    expect(live([[5, 'node /opt/homebrew/bin/kandown ki --modus auto']]).script).toBe(true);
    expect(live([[5, 'node other.js']]).script).toBe(false);
    expect(live([]).script).toBe(false);
  });

  it('answers empty without any run', () => {
    expect(live([])).toEqual({ script: false, tickets: [], rows: {} });
  });

  it('reads real processes', () => {
    expect(processCommands([process.pid, -1]).get(process.pid)).toMatch(/node/);
    expect(processCommands([]).size).toBe(0);
  });
});
