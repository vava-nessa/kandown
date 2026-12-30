/**
 * @file The script goes on with a newer version of itself (part of `kandown ki`, t173)
 * @description After a merge the project folder of Kandown is moved forward, so
 * the new version lies on the Mac while the script still runs the old code. The
 * runner asks here before every pass. When the version on disk is newer, it takes
 * no new ticket, lets the runs that are on end, and the program replaces itself.
 *
 * 📖 The new program is first asked for its version. Only when it starts and
 * names exactly the version of package.json does it count. That covers a broken
 * build, a pull that is still writing files and a package.json without a new
 * build. It also rules out a restart loop: after the restart both are equal.
 *
 * 📖 Only the version on this Mac counts (t173 Q.2 A). Nothing is downloaded.
 *
 * @exports UpgradeDeps, Upgrade, restartArgs, realUpgradeDeps, canReplaceProcess, replaceProcess
 */

import { spawnSync } from 'node:child_process';
import { getCurrentVersion, getInstalledVersion, semverGt } from '../updater.js';

export interface UpgradeDeps {
  /** Version of the code that is running. */
  running: string;
  /** Version of package.json on disk, read again on every call. */
  installed(): string | null;
  /** Starts the program on disk and returns the version it names; null when it does not start. */
  probe(): string | null;
  /** False when this Node version cannot replace its own process. */
  canRestart: boolean;
  log(message: string): void;
}

export class Upgrade {
  /** Version whose program has started in the probe. */
  private tested: string | null = null;
  /** Version already reported as not startable; said once, tried again on every pass. */
  private refused: string | null = null;

  constructor(readonly deps: UpgradeDeps) {}

  /** The newer version to go on with, or null. `again` repeats the probe, for the moment right before the restart. */
  pending(again = false): string | null {
    const target = this.deps.installed();
    if (!target || semverGt(target, this.deps.running) <= 0) return null;
    if (!again && this.tested === target) return target;
    const problem = !this.deps.canRestart
      ? 'diese Node-Version kann das Skript nicht selbst neu starten, bitte von Hand neu starten'
      : this.deps.probe() !== target
        ? 'sie lässt sich nicht starten'
        : null;
    this.tested = problem ? null : target;
    if (problem && this.refused !== target) {
      this.refused = target;
      this.deps.log(`Neue Version ${target} liegt bereit, aber ${problem}. Das Skript arbeitet mit ${this.deps.running} weiter.`);
    }
    return this.tested;
  }
}

/** The arguments of the restart: as started, without `--ersetzen` (there is no other script to end). */
export function restartArgs(args: string[]): string[] {
  const kept = args.filter((arg, i) => !/^--ersetzen(=|$)/.test(arg) && !(arg === 'true' && args[i - 1] === '--ersetzen'));
  return kept.includes('--no-update-check') ? kept : ['--no-update-check', ...kept];
}

type Execve = (file: string, args: string[], env: NodeJS.ProcessEnv) => void;
const execve = (): Execve | undefined => (process as unknown as { execve?: Execve }).execve;

/** `process.execve` exists since Node 22.15. */
export function canReplaceProcess(): boolean {
  return typeof execve() === 'function' && process.platform !== 'win32';
}

/**
 * Replaces this process with the program on disk. 📖 Same process number and same
 * terminal: Ctrl+C, `--ersetzen` and the lock file keep working as before.
 */
export function replaceProcess(): void {
  execve()?.call(process, process.execPath, [process.execPath, ...process.execArgv, process.argv[1], ...restartArgs(process.argv.slice(2))], process.env);
}

export function realUpgradeDeps(log: (message: string) => void): UpgradeDeps {
  return {
    running: getCurrentVersion(),
    installed: getInstalledVersion,
    probe() {
      const r = spawnSync(process.execPath, [process.argv[1], '--version'], {
        encoding: 'utf8', timeout: 15_000, env: { ...process.env, KANDOWN_NO_UPDATE: '1' },
      });
      return r.status === 0 ? (r.stdout ?? '').trim() : null;
    },
    canRestart: canReplaceProcess(),
    log,
  };
}
