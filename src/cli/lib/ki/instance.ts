/**
 * @file Only one script per project (part of building block 1 of `kandown ki`, t107 Q.30)
 * @description One script reads the board and gives the tickets to the AI.
 * A second start for the same project is refused with a notice in the
 * terminal that says whether and how the running one works (ticket, session,
 * since when, waiting for what). With `--ersetzen` the running one is ended
 * first (its run is stopped, the session stays: state "abgebrochen", the new
 * script resumes it) and the new one becomes the only one.
 *
 * The lock is a file `<stateDir>/instanz-<project>.json`, created in one step
 * (fails when it exists). A file whose process is gone is taken over.
 *
 * @exports InstanceRecord, InstanceDeps, Instance, describeInstance
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWriteFileSync } from '../atomic-write.js';
import type { RunnerStatus } from './control.js';
import { claudeProjectKey, hhmm } from './types.js';

export interface InstanceRecord {
  pid: number;
  started: string;
  mode: string;
  status: RunnerStatus;
  /** Time of the last status change. */
  updated: string;
}

export interface InstanceDeps {
  pid: number;
  now(): Date;
  /** True when a `kandown ki` process with this PID is running. */
  isScriptAlive(pid: number): boolean;
  /** Asks that process to end (SIGTERM). */
  sendStop(pid: number): void;
  sleep(ms: number): Promise<void>;
}

export type Acquire = { ok: true } | { ok: false; other: InstanceRecord };

export class Instance {
  readonly path: string;

  constructor(stateDir: string, projectRoot: string, readonly deps: InstanceDeps) {
    this.path = join(stateDir, `instanz-${claudeProjectKey(projectRoot)}.json`);
  }

  read(): InstanceRecord | null {
    try {
      const parsed = JSON.parse(readFileSync(this.path, 'utf8')) as InstanceRecord;
      return typeof parsed.pid === 'number' ? parsed : null;
    } catch { return null; }
  }

  private record(mode: string, status: RunnerStatus): InstanceRecord {
    const now = this.deps.now().toISOString();
    return { pid: this.deps.pid, started: now, mode, status, updated: now };
  }

  acquire(mode: string): Acquire {
    mkdirSync(join(this.path, '..'), { recursive: true });
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        writeFileSync(this.path, JSON.stringify(this.record(mode, { activity: 'startet' })), { flag: 'wx' });
        return { ok: true };
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e;
      }
      const other = this.read();
      if (other && other.pid !== this.deps.pid && this.deps.isScriptAlive(other.pid)) return { ok: false, other };
      // 📖 The process of the file is gone (crash, Mac restarted): take it over.
      rmSync(this.path, { force: true });
    }
    const other = this.read();
    return other ? { ok: false, other } : { ok: false, other: this.record(mode, { activity: 'unbekannt' }) };
  }

  /** Ends the running script and takes its place. Fails when it has not ended within `timeoutMs`. */
  async replace(mode: string, timeoutMs = 120_000): Promise<Acquire> {
    const first = this.acquire(mode);
    if (first.ok) return first;
    this.deps.sendStop(first.other.pid);
    // 📖 Counted in steps of 500 ms (not by the clock), so it always ends.
    for (let waited = 0; waited < timeoutMs; waited += 500) {
      await this.deps.sleep(500);
      if (!existsSync(this.path) || !this.deps.isScriptAlive(first.other.pid)) {
        const next = this.acquire(mode);
        if (next.ok) return next;
      }
    }
    return this.acquire(mode);
  }

  update(status: RunnerStatus): void {
    const current = this.read();
    if (!current || current.pid !== this.deps.pid) return;
    atomicWriteFileSync(this.path, JSON.stringify({ ...current, status, updated: this.deps.now().toISOString() }));
  }

  release(): void {
    const current = this.read();
    if (current && current.pid === this.deps.pid) rmSync(this.path, { force: true });
  }
}

function dayTime(iso: string | undefined): string {
  if (!iso) return '?';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '?';
  return `${d.getDate()}.${d.getMonth() + 1}. ${hhmm(d)}`;
}

/** The notice for a refused second start. */
export function describeInstance(other: InstanceRecord, requestedMode = other.mode): string[] {
  const s = other.status ?? { activity: '?' };
  const one = (ticket: string, sessionId?: string, since?: string) =>
    `${ticket}${sessionId ? ` (Session ${sessionId.slice(0, 8)}…, seit ${dayTime(since)})` : ''}`;
  // 📖 t107 Q.31: several runs at the same time; 0.59.56 wrote one run as ticket/sessionId/since.
  const runs = s.runs?.length ? s.runs : s.ticket ? [{ ticket: s.ticket, sessionId: s.sessionId, since: s.since }] : [];
  const now = runs.length === 0
    ? [`  Jetzt: ${s.activity}`]
    : runs.length === 1
      ? [`  Jetzt: ${s.activity} ${one(runs[0].ticket, runs[0].sessionId, runs[0].since)}`]
      : [`  Jetzt: ${runs.length} Läufe`, ...runs.map(r => `    ${one(r.ticket, r.sessionId, r.since)}`)];
  return [
    `kandown ki läuft schon für dieses Projekt (Prozess ${other.pid}, seit ${dayTime(other.started)}, Modus „${other.mode}“).`,
    ...now,
    `  Stand von ${dayTime(other.updated)}`,
    `Die laufende Instanz beenden und neu starten: kandown ki --modus ${requestedMode} --ersetzen`,
  ];
}
