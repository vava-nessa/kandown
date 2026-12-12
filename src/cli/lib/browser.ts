/**
 * @file Cross-platform browser launcher
 * @description Resolves and spawns the platform default browser for the given
 * URL. Shared by the CLI main entry point and the TUI's "create project"
 * prompt so the same command is used everywhere.
 *
 * @functions
 *  → browserLaunch — builds the platform {command, args, options} (pure, no spawn)
 *  → openBrowser — spawns that command and swallows spawn failures
 *
 * 📖 Wrapped in a try/catch because some sandboxed environments refuse to
 * spawn detached processes; failure to open the browser is non-fatal because
 * the user can always copy the URL from the daemon log.
 *
 * Two Windows rules live in `browserLaunch`:
 *  - `start` is a cmd.exe builtin, not an executable. Spawning `start`
 *    directly fails with ENOENT (the command line is `start`, not a file on
 *    disk), so Windows goes through `cmd /d /c start`.
 *  - `start` reads its first quoted argument as the window *title*, so the URL
 *    needs an empty title slot (`""`) in front of it, and the URL stays quoted
 *    so an `&` in a query string is not read as a command separator.
 *    `windowsVerbatimArguments` keeps Node from re-quoting: what is written
 *    here is exactly what cmd.exe receives.
 *
 * The spawn `error` event fires asynchronously, so the try/catch around
 * `spawn()` never sees it. Without the listener below an ENOENT becomes an
 * unhandled `error` event and takes the whole CLI down (exit 1, stack trace)
 * *after* everything else already succeeded. The listener is what keeps a
 * missing browser a courtesy instead of a crash.
 */

import { spawn, type SpawnOptions } from 'node:child_process';

export interface BrowserLaunch {
  command: string;
  args: string[];
  options: SpawnOptions;
}

/**
 * Pure on purpose: the Windows quoting rules are the part that broke, and a
 * unit test must be able to assert them without opening a browser window on
 * the machine running the tests.
 *
 * @param target — the URL to open
 * @param platform — injectable so the three platforms are all testable anywhere
 */
export function browserLaunch(target: string, platform: NodeJS.Platform = process.platform): BrowserLaunch {
  if (platform === 'win32') {
    return {
      command: 'cmd',
      args: ['/d', '/c', 'start', '""', `"${target}"`],
      options: { windowsVerbatimArguments: true, windowsHide: true, detached: true, stdio: 'ignore' },
    };
  }
  return {
    command: platform === 'darwin' ? 'open' : 'xdg-open',
    args: [target],
    options: { detached: true, stdio: 'ignore' },
  };
}

export function openBrowser(target: string): void {
  try {
    const { command, args, options } = browserLaunch(target);
    const child = spawn(command, args, options);
    // Async failure path: ENOENT, EPERM, sandbox refusals. Swallowed on
    // purpose, mirroring the try/catch below for synchronous throws.
    child.on('error', () => { /* best-effort */ });
    child.unref();
  } catch {
    /* best-effort: opening a browser is a courtesy, not a hard dependency */
  }
}
