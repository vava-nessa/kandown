/**
 * @file kandown ki — the script of t107
 * @description `kandown ki --modus vorsichtig|auto|alles [--ersetzen] [--path .kandown]`.
 * Runs until it is ended (Ctrl+C, t107 Q.6 B). Without a mode it does not
 * start, so no mode is ever on unnoticed (t107 Q.3). Only one script per
 * project (t107 Q.30): a second start shows what the running one does and
 * stops; `--ersetzen` ends the running one first. Settings: .kandown/ki.json
 * (src/cli/lib/ki/settings.ts). A newer version on this Mac: the script restarts
 * itself in the same terminal once its runs have ended (t173, upgrade.ts). Building blocks: src/cli/lib/ki/types.ts.
 * `kandown ki vermittler --ticket t1 --session <id> --path .kandown` is the
 * VM's go-between of one run (t107 Q.32 A); the script writes it into the
 * run's MCP config, nobody starts it by hand.
 * @exports cmdKi, realKiDeps, realVmDeps, tartRunArgs, spawnMcpClient
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { resolveBinPath } from '../lib/agents';
import { c, err, ensureKandownDir, info, parseArgs } from '../lib/cli-shared';
import { loadConfig } from '../lib/config';
import { StatusLine } from '../lib/ki/activity';
import { DailyBackup, realBackupDeps, userLastName } from '../lib/ki/backup';
import { rewriteTicketText } from '../lib/ki/board';
import { KiRunner } from '../lib/ki/control';
import { spawnGit } from '../lib/ki/github';
import { describeInstance, Instance, type InstanceDeps } from '../lib/ki/instance';
import { findClaudeBin } from '../lib/ki/run';
import { loadKiSettings } from '../lib/ki/settings';
import { PERMISSION_MODE, type KiDeps, type KiMode } from '../lib/ki/types';
import { getCurrentVersion } from '../lib/updater';
import { realUpgradeDeps, replaceProcess, Upgrade } from '../lib/ki/upgrade';
import { usableVms, VmBroker, type McpClient, type McpServerEntry, type VmDeps } from '../lib/ki/vm';

/** 📖 t107 Q.37 C: how often the status line in the terminal is renewed. */
const STATUS_LINE_MS = 5000;

/** Sleeps that end early when the script is asked to stop. */
const sleepers = new Set<() => void>();
function sleep(ms: number): Promise<void> {
  return new Promise(done => {
    const finish = () => { clearTimeout(timer); sleepers.delete(finish); done(); };
    const timer = setTimeout(finish, ms);
    sleepers.add(finish);
  });
}
function wakeAll(): void {
  for (const finish of [...sleepers]) finish();
}

/** `claude --version`, e.g. "2.1.335 (Claude Code)"; empty when it does not answer. */
function claudeVersion(bin: string): string {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 15_000 });
  return r.status === 0 ? (r.stdout ?? '').trim() : '';
}

export function realKiDeps(claudeBin: string, terminal = new StatusLine(process.stderr)): KiDeps {
  return {
    now: () => new Date(),
    sleep,
    spawnClaude(args, cwd, env, onLine) {
      // 📖 The VS Code extension's program moves to a new folder with every update: look again when it is gone.
      if (!existsSync(claudeBin)) claudeBin = findClaudeBin(resolveBinPath('claude'), undefined, claudeVersion) ?? claudeBin;
      const child = spawn(claudeBin, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
      createInterface({ input: child.stdout }).on('line', onLine);
      createInterface({ input: child.stderr }).on('line', line => terminal.print(() => console.error(line)));
      const done = new Promise<number | null>(resolveDone => {
        child.on('error', () => resolveDone(null));
        child.on('close', code => resolveDone(code));
      });
      return { pid: child.pid ?? -1, stop: () => { child.kill('SIGTERM'); }, done };
    },
    git(args, cwd) {
      const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
      return { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? String(r.error ?? '') };
    },
    gitRemote: spawnGit,
    lastName: userLastName(),
    isClaudeAlive(pid) {
      if (pid <= 0) return false;
      const r = spawnSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' });
      return r.status === 0 && /claude/i.test(r.stdout ?? '');
    },
    newSessionId: () => randomUUID(),
    log: (message, kind) => terminal.print(() => {
      if (!kind) {
        console.error(`${c.blue}ki${c.reset} ${new Date().toLocaleTimeString('de-DE')}  ${message}`);
        return;
      }
      // 📖 t128: messages of the AI stand out, the steps below them are quieter.
      const time = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
      console.error(kind === 'message' ? `${c.bold}${c.cyan}${time} ${message}${c.reset}` : `${c.dim}${time}   ${message}${c.reset}`);
    }),
  };
}

/** Starts an MCP server and talks newline-delimited JSON-RPC with it; null when it does not answer `initialize` in time. */
export async function spawnMcpClient(entry: McpServerEntry, timeoutMs: number): Promise<McpClient | null> {
  const child = spawn(entry.command, entry.args ?? [], { env: { ...process.env, ...(entry.env ?? {}) }, stdio: ['pipe', 'pipe', 'ignore'] });
  let ended = false;
  let nextId = 1;
  const pending = new Map<number, { ok: (v: unknown) => void; fail: (e: Error) => void }>();
  const failAll = (why: string) => {
    for (const p of pending.values()) p.fail(new Error(why));
    pending.clear();
  };
  child.on('error', () => { ended = true; failAll('Server nicht gestartet'); });
  child.on('close', () => { ended = true; failAll('Server beendet'); });
  child.stdin.on('error', () => { /* the server is gone; noticed by close */ });
  createInterface({ input: child.stdout }).on('line', line => {
    let message: { id?: number; result?: unknown; error?: { message?: string } };
    try { message = JSON.parse(line); } catch { return; }
    if (typeof message.id !== 'number') return;
    const waiting = pending.get(message.id);
    if (!waiting) return;
    pending.delete(message.id);
    if (message.error) waiting.fail(new Error(message.error.message ?? 'Fehler'));
    else waiting.ok(message.result);
  });
  const client: McpClient = {
    request(method, params, ms = 30_000) {
      if (ended) return Promise.reject(new Error('Server beendet'));
      const id = nextId++;
      return new Promise((ok, fail) => {
        const timer = setTimeout(() => { pending.delete(id); fail(new Error(`keine Antwort auf ${method}`)); }, ms);
        pending.set(id, { ok: v => { clearTimeout(timer); ok(v); }, fail: e => { clearTimeout(timer); fail(e); } });
        child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params: params ?? {} }) + '\n');
      });
    },
    notify(method, params) {
      if (!ended) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params: params ?? {} }) + '\n');
    },
    close() { if (!ended) child.kill('SIGTERM'); },
    alive: () => !ended,
  };
  try {
    await client.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'kandown-ki', version: '1' },
    }, timeoutMs);
    client.notify('notifications/initialized');
    return client;
  } catch {
    client.close();
    return null;
  }
}

/**
 * 📖 Arguments for `tart run`. The VM always starts with `--no-audio` (t122): clicks and
 * error sounds from the VM must never reach the user's speakers while the AI works in it.
 * And with `--no-graphics` (t160): no window opens on the Mac. To look inside anyway:
 * `open "vnc://admin@$(tart ip <name>)"` (screen sharing is on in the VM).
 */
export function tartRunArgs(name: string, dirs: string[]): string[] {
  return ['run', name, '--no-audio', '--no-graphics', ...dirs.map(d => `--dir=${d}`)];
}

export function realVmDeps(log: (message: string) => void): VmDeps {
  const tart = resolveBinPath('tart') ?? '/opt/homebrew/bin/tart';
  const runningVms = (): string[] => {
    const r = spawnSync(tart, ['list', '--format', 'json'], { encoding: 'utf8', timeout: 20_000 });
    try {
      const list = JSON.parse(r.stdout ?? '[]') as { Name?: string; State?: string }[];
      return list.filter(vm => String(vm.State).toLowerCase() === 'running').map(vm => String(vm.Name));
    } catch { return []; }
  };
  return {
    now: () => new Date(),
    log,
    startVm(name, dirs) {
      const child = spawn(tart, tartRunArgs(name, dirs), { detached: true, stdio: 'ignore' });
      child.on('error', e => log(`VM ${name} nicht gestartet: ${e.message}`));
      child.unref();
    },
    stopVm(name) {
      spawnSync(tart, ['stop', name], { encoding: 'utf8', timeout: 90_000 });
    },
    isVmRunning: name => runningVms().includes(name),
    runningCount: () => runningVms().length,
    connect: spawnMcpClient,
    isProcessAlive(pid) {
      if (pid <= 0) return false;
      try { process.kill(pid, 0); return true; } catch (e) { return (e as NodeJS.ErrnoException).code === 'EPERM'; }
    },
    sleep: ms => new Promise(done => setTimeout(done, ms)),
  };
}

/** `kandown ki vermittler`: the VM's go-between of one run (stdin/stdout = MCP with Claude Code; messages to stderr). */
async function cmdBroker(rawArgs: string[]): Promise<void> {
  const args = parseArgs(rawArgs);
  const kandownDir = resolve(typeof args.flags.path === 'string' ? args.flags.path : '.kandown');
  const settings = loadKiSettings(kandownDir);
  const ticket = typeof args.flags.ticket === 'string' ? args.flags.ticket : '';
  const sessionId = typeof args.flags.session === 'string' ? args.flags.session : '';
  const projectRoot = resolve(kandownDir, '..');
  const names = typeof args.flags.vms === 'string' ? args.flags.vms.split(',') : null;
  // 📖 t215: without the names (started by an older script) only the first VM, the one that script knows.
  const vms = usableVms(settings, projectRoot).filter(vm => names ? names.includes(vm.name) : vm === settings.vm);
  if (!vms.length || !ticket) {
    process.stderr.write('kandown ki vermittler: keine VM in .kandown/ki.json oder kein Ticket\n');
    process.exit(1);
  }
  const log = (message: string): void => { process.stderr.write(`ki-vm ${message}\n`); };
  const send = (message: Record<string, unknown>): void => { process.stdout.write(JSON.stringify(message) + '\n'); };
  const broker = new VmBroker(vms, settings.stateDir, {
    ticket,
    sessionId,
    projectRoot,
    worktreeRoot: settings.worktreeRoot,
    pid: process.pid,
  }, realVmDeps(log), send);
  const lines = createInterface({ input: process.stdin });
  const open = new Set<Promise<void>>();
  lines.on('line', line => {
    let message: Record<string, unknown>;
    try { message = JSON.parse(line); } catch { return; }
    const job = broker.handle(message).then(reply => { if (reply) send(reply); }).catch(e => log(String(e)));
    open.add(job);
    void job.finally(() => open.delete(job));
  });
  await new Promise<void>(done => lines.on('close', () => done()));
  await Promise.all(open);
  broker.close();
}

function realInstanceDeps(): InstanceDeps {
  return {
    pid: process.pid,
    now: () => new Date(),
    isScriptAlive(pid) {
      if (pid <= 0) return false;
      const r = spawnSync('ps', ['-p', String(pid), '-o', 'command='], { encoding: 'utf8' });
      return r.status === 0 && /\bki\b/.test(r.stdout ?? '');
    },
    sendStop(pid) {
      try { process.kill(pid, 'SIGTERM'); } catch { /* already gone */ }
    },
    sleep: ms => new Promise(done => setTimeout(done, ms)),
  };
}

export async function cmdKi(rawArgs: string[]): Promise<void> {
  if (rawArgs[0] === 'vermittler') return cmdBroker(rawArgs.slice(1));
  const { kandownDir } = ensureKandownDir(rawArgs);
  const args = parseArgs(rawArgs);
  const mode = typeof args.flags.modus === 'string' ? args.flags.modus : '';
  if (!(mode in PERMISSION_MODE)) {
    err('Bitte den Modus angeben: kandown ki --modus vorsichtig | auto | alles');
    err('  vorsichtig: Dateien ändern ohne Rückfrage, andere Befehle nur, wenn in den Einstellungen erlaubt');
    err('  auto:       eine Prüfung lässt gewöhnliche Befehle durch, ungewöhnliche nicht');
    err('  alles:      alles ohne Rückfrage (innerhalb der Sandbox)');
    process.exit(1);
  }
  const claudeBin = findClaudeBin(resolveBinPath('claude'), undefined, claudeVersion);
  if (!claudeBin) {
    err('Claude Code nicht gefunden: weder der Befehl „claude“ noch ~/.local/bin/claude, ~/.claude/local/claude oder die VS-Code-Erweiterung (~/.vscode/extensions/anthropic.claude-code-…).');
    process.exit(1);
  }
  const settings = loadKiSettings(kandownDir);

  // 📖 t107 Q.30: only one script per project.
  const instance = new Instance(settings.stateDir, resolve(kandownDir, '..'), realInstanceDeps());
  const replace = args.flags.ersetzen === true || args.flags.ersetzen === 'true';
  if (replace) info('Beende die laufende Instanz (ihr Lauf wird angehalten und später fortgesetzt) …');
  const lock = replace ? await instance.replace(mode) : instance.acquire(mode);
  if (!lock.ok) {
    for (const line of describeInstance(lock.other, mode)) err(line);
    if (replace) err('Die laufende Instanz hat sich nicht beendet.');
    process.exit(1);
  }

  for (const name of settings.unknownSources ?? []) {
    err(`Quelle „${name}“ aus ki.json kann das Skript noch nicht starten; sie wird übergangen.`);
  }
  const vms = usableVms(settings, resolve(kandownDir, '..'));
  for (const vm of [...(settings.vm ? [settings.vm] : []), ...(settings.moreVms ?? [])]) {
    if (!vms.includes(vm)) err(`VM: Server „${vm.server}“ steht nicht in der .mcp.json des Projekts; ${vms.length ? `die VM ${vm.name} wird nicht genutzt` : 'die Läufe bekommen keine VM'}.`);
  }
  if (vms.length) info(`VMs: ${vms.map(vm => vm.name).join(', ')} (ki.json "vm")`);
  settings.vm = vms[0];
  settings.moreVms = vms.slice(1);
  info(`€-Grenze je Ticket: ${settings.eurLimit.toFixed(2)} € (ki.json "euroGrenze"), Modell ${settings.model}, Aufwand ${settings.effort}; ein Ticket kann eigene Werte haben.`);
  if (loadConfig(kandownDir).agent?.eurPerUsd === undefined) {
    info('„Euro per US dollar“ fehlt in den Settings: 1 $ zählt als 1 €.');
  }
  const terminal = new StatusLine(process.stderr);
  const kiDeps = realKiDeps(claudeBin, terminal);
  const backup = settings.backup
    ? new DailyBackup(resolve(kandownDir, '..'), settings, settings.backup, realBackupDeps(kiDeps.now, kiDeps.log, rewriteTicketText))
    : undefined;
  info(settings.backup
    ? `Tägliche Sicherung der Tickets: ${String(settings.backup.hour).padStart(2, '0')}:${String(settings.backup.minute).padStart(2, '0')} Uhr oder beim nächsten Start danach.`
    : 'Tägliche Sicherung der Tickets: aus („sicherung“ mit name, email und tokenDatei fehlt in ki.json).');
  info(settings.fullTests
    ? `Volle Tests von ${settings.fullTests.repo.key}: ${String(settings.fullTests.hour).padStart(2, '0')}:${String(settings.fullTests.minute).padStart(2, '0')} Uhr oder beim nächsten Start danach, nur bei geändertem Code; release-candidate samstags 09:00 Uhr.`
    : 'Volle Tests: aus („volltests“ mit befehl oder die VM fehlt in ki.json).');
  const runner = new KiRunner(kandownDir, mode as KiMode, settings, kiDeps, vms.length ? realVmDeps(kiDeps.log) : undefined, backup, new Upgrade(realUpgradeDeps(kiDeps.log)));
  const showStatus = (): void => {
    if (!process.stderr.isTTY) return;
    // 📖 Only for the eye: a ticket or log that is being written right now is read again next time.
    try { terminal.update(runner.statusLines()); } catch { /* next time */ }
  };
  runner.onStatus = status => { instance.update(status); showStatus(); };
  const places = Object.entries(runner.sources).map(([name, count]) => `${count} × ${name}`).join(', ') || 'keine';
  info(`kandown ki läuft im Modus „${mode}“ (Läufe gleichzeitig: höchstens ${runner.maxParallel}, ki.json "max_parallel_sessions"; Quellen: ${places}). Beenden mit Ctrl+C. Ordner der KI: ${settings.worktreeRoot}`);
  info(`Claude Code: ${claudeBin} (${claudeVersion(claudeBin) || 'Version unbekannt'})`);
  let stop = false;
  let replaced = false;
  process.on('SIGINT', () => {
    if (stop) { terminal.update([]); instance.release(); process.exit(130); }
    stop = true;
    wakeAll();
    terminal.print(() => info('Wird beendet, sobald die laufenden Läufe fertig sind (nochmal Ctrl+C: sofort).'));
  });
  process.on('SIGTERM', () => {
    // 📖 Ended by `--ersetzen`: stop the run now; the session stays and the new script resumes it.
    stop = true;
    replaced = true;
    runner.stopRuns();
    wakeAll();
    terminal.print(() => info('Wird von einer neuen Instanz ersetzt.'));
  });
  const statusTimer = setInterval(showStatus, STATUS_LINE_MS);
  try {
    const newer = await runner.run(() => stop);
    if (newer && !stop) {
      clearInterval(statusTimer);
      terminal.update([]);
      kiDeps.log(`Neue Version ${newer} (bisher ${getCurrentVersion()}): Das Skript startet sich neu.`);
      // 📖 t173: does not return. The lock file stays, the process number is the same; the VM stays on.
      replaceProcess();
    }
    // 📖 t123 Q.3: nobody else would shut the VM down; a new instance does it itself.
    if (!replaced) await runner.stopVmAtExit();
  } finally {
    clearInterval(statusTimer);
    terminal.update([]);
    instance.release();
  }
}
