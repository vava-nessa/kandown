/**
 * @file Betriebsmittel VM (building block 4 of `kandown ki`, t107 Q.23 to Q.26, Q.32)
 * @description The VMs the AI tests in, one or two (t215). Nobody knows before a run whether
 * a ticket needs it (Q.28), so it is handed out on demand (Q.32 A):
 *  - Every run gets, in place of the VM's own MCP server, the script's
 *    go-between (`kandown ki vermittler`, class VmBroker). Its first VM call
 *    makes the VM this session's until the end of the run. If the VM belongs
 *    to another session, it answers "VM belegt durch t98", notes that for the
 *    script and the AI ends the run; the script pauses the ticket ("pausiert:
 *    VM belegt (t98)") and resumes it once the VM is free (Q.25 D).
 *  - Which session the VM belongs to is a file in the AI's folder
 *    (`<stateDir>/vm-<name>.json`, Q.24 D), so all runs on this Mac see it and
 *    it survives a restart of the script. The script frees it at the end of
 *    the run (also after a crash).
 *  - The go-between starts the VM when it is off, with the project folder
 *    ("projekt") and the AI's folder ("ki") shared (Q.23 A, Q.26 A). The
 *    script shuts it down after a finished run (t123 Q.3) and otherwise after
 *    10 minutes without an owner (Q.26 A).
 *  - Files of finished tickets in the VM (t123): everything of a ticket carries
 *    its number (~/arbeit/t119, ~/DD-beatcut-t119, ~/wache-t119.log). The
 *    script deletes it when a run has the VM and before the shutdown. Tools
 *    and everything else without a ticket number are never touched.
 *  - Less than 10 GB free after that (t159, replaces t123 Q.3): the build
 *    folders of open tickets without a run go too; the next build takes a few
 *    minutes longer. Their scripts, photos and test results stay.
 *  - While a session owns it, the script asks the VM every minute whether it
 *    answers; if not, it stops that run ("pausiert: VM abgestürzt"), stops
 *    the VM, and the resumed session starts it again (Q.24 D).
 * Writes nothing into tickets (the control block hands the states to the board block).
 *
 *  - The full tests (fulltest.ts, t158) borrow it for the script itself, by the same lock.
 *  - Several VMs in ki.json (t215): each has its own lock and all of the above
 *    (VmResource), VmPool puts them together for the control block. A run gets
 *    the VM it had last time if that one is free (its files are in there), then
 *    one that is on, then one that is off. A VM started by hand is left out, and
 *    none is started while two are on, whoever started them (Apple's limit).
 *    Only when nothing is left does the ticket wait.
 *
 * @exports McpServerEntry, VmLock, VmDeps, McpClient, BorrowedVm, VmResource, VmPool, VmBroker, usableVms, MAX_RUNNING_VMS, readServerEntry, vmBash, vmFolder, vmJunk, buildFolders, MIN_FREE_GB, VM_SHARE_ROOT, BOOTSTRAP_TOOL
 */

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { KiSettings, KiVm } from './settings.js';
import type { VmEnd } from './states.js';
import { claudeProjectKey } from './types.js';

export interface McpServerEntry {
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

/** Who the VM belongs to. */
export interface VmLock {
  ticket: string;
  sessionId: string;
  /** Project of the ticket (several projects may share the AI's folder). */
  project: string;
  /** Process of the go-between that holds it; gone = the session has ended. */
  pid: number;
  since: string;
  /** The go-between reached the VM's server (health checks only from then on). */
  ready: boolean;
}

/** A connection to an MCP server (newline-delimited JSON-RPC over stdio). */
export interface McpClient {
  request(method: string, params?: unknown, timeoutMs?: number): Promise<unknown>;
  notify(method: string, params?: unknown): void;
  close(): void;
  /** True until the server process has ended. */
  alive(): boolean;
}

export interface VmDeps {
  now(): Date;
  log(message: string): void;
  /** `tart run <name> --no-audio --no-graphics --dir=…` in the background (the VM keeps running when the caller ends). */
  startVm(name: string, dirs: string[]): void;
  stopVm(name: string): void;
  isVmRunning(name: string): boolean;
  /** How many VMs are on, also ones that are not in ki.json. */
  runningCount(): number;
  /** Starts the server of the entry; resolves when it answered `initialize`, otherwise null. */
  connect(entry: McpServerEntry, timeoutMs: number): Promise<McpClient | null>;
  /** True when this process exists. */
  isProcessAlive(pid: number): boolean;
  sleep(ms: number): Promise<void>;
}

/** Where the VM sees the AI's folder (`tart run --dir=ki:<worktreeRoot>`). */
export const VM_SHARE_ROOT = '/Volumes/My Shared Files/ki';

export function vmFolder(path: string): string {
  return `${VM_SHARE_ROOT}/${basename(path)}`;
}

/** The VM server's entry in the project's .mcp.json. */
export function readServerEntry(projectRoot: string, name: string): McpServerEntry | null {
  const file = join(projectRoot, '.mcp.json');
  if (!existsSync(file)) return null;
  try {
    const entry = (JSON.parse(readFileSync(file, 'utf8')).mcpServers ?? {})[name] as McpServerEntry | undefined;
    return entry && typeof entry.command === 'string' ? entry : null;
  } catch { return null; }
}

/** t215: the VMs of ki.json that have an entry in the project's .mcp.json. */
export function usableVms(settings: Pick<KiSettings, 'vm' | 'moreVms'>, projectRoot: string): KiVm[] {
  return [...(settings.vm ? [settings.vm] : []), ...(settings.moreVms ?? [])].filter(vm => readServerEntry(projectRoot, vm.server));
}

/** macOS lets at most two macOS VMs run at the same time. */
export const MAX_RUNNING_VMS = 2;

/**
 * t123: the entries that belong to finished tickets only. The whole number counts
 * ("t119" is not t11), letters may follow (the AI writes wache-t44a, t23einzel);
 * a name with a second, open ticket stays.
 */
export function vmJunk(entries: string[], isFinished: (ticket: string) => boolean): string[] {
  return entries.filter(entry => {
    const tickets = [...basename(entry).matchAll(/(?<![a-z0-9])t\d+/gi)].map(m => m[0].toLowerCase());
    return tickets.length > 0 && tickets.every(isFinished);
  });
}

/** Lists what carries a number like t119 in the VM's home folder, ~/arbeit and ~/R (hidden files are left out). */
const LIST_COMMAND = 'cd ~ && for d in . arbeit R; do [ -d "$d" ] && ls -1 "$d" | grep -E "[tT][0-9]" | sed "s|^|$d/|"; done; true';

/** t159: below this the build folders of open tickets go too. */
export const MIN_FREE_GB = 10;
const FREE_COMMAND = "df -k / | tail -1 | awk '{print $4}'";

/**
 * Lists marks of build folders below everything that carries a ticket number.
 * 📖 By content, not by name: the AI calls them DD, DD-beatcut-t54 or alt/DD, but
 * Xcode always puts a ModuleCache.noindex into them. `.build` is Swift's own.
 */
const BUILD_COMMAND = `cd ~ && find . arbeit R -mindepth 1 -maxdepth 1 -iname "*t[0-9]*" -exec find {} -maxdepth 5 -type d \\( -name ModuleCache.noindex -o -name .build \\) -prune -print \\; 2>/dev/null; true`;

/** The build folders behind these marks that belong only to tickets that may lose them. */
export function buildFolders(marks: string[], mayGo: (ticket: string) => boolean): string[] {
  const folders = new Set(marks.map(mark => mark.replace(/\/ModuleCache\.noindex$/, '')));
  return [...folders].filter(folder => {
    const parts = folder.replace(/^\.\//, '').split('/');
    const top = parts[0] === 'arbeit' || parts[0] === 'R' ? parts.slice(0, 2) : parts.slice(0, 1);
    // 📖 Built right into ~/arbeit/t12: the ticket's other files lie in there too.
    if (parts[0] === 'arbeit' && parts.length <= 2) return false;
    return vmJunk([top[top.length - 1]], mayGo).length > 0;
  });
}

/** Runs a shell command in the VM and returns its output; throws with the first line of an error. */
export async function vmBash(client: McpClient, command: string, description: string): Promise<string> {
  const result = await client.request('tools/call', { name: 'Bash', arguments: { command, description } }, 120_000) as { isError?: boolean; content?: { text?: string }[] };
  const text = result?.content?.[0]?.text ?? '';
  if (result?.isError) throw new Error(text.trim().split('\n')[0]);
  // 📖 `claude mcp serve` packs the output into JSON; a plain text is taken as it is.
  try { return String((JSON.parse(text) as { stdout?: unknown }).stdout ?? ''); } catch { return text; }
}

/** Connects to the VM's own server, starting the VM when it does not answer. Null: no answer in time. */
async function connectVm(files: VmFiles, deps: VmDeps, input: { projectRoot: string; worktreeRoot: string; who: string; startWaitSeconds?: number }): Promise<McpClient | null> {
  const { vm } = files;
  const entry = readServerEntry(input.projectRoot, vm.server);
  if (!entry) return null;
  let client = await deps.connect(entry, 20_000);
  if (client) return client;
  if (!deps.isVmRunning(vm.name)) {
    const dirs = [`projekt:${input.projectRoot}`, `ki:${input.worktreeRoot}`, ...vm.dirs];
    deps.log(`${input.who}: VM ${vm.name} wird gestartet`);
    deps.startVm(vm.name, dirs);
    files.markStartedByScript();
  }
  const until = deps.now().getTime() + (input.startWaitSeconds ?? 180) * 1000;
  while (!client && deps.now().getTime() < until) {
    await deps.sleep(5000);
    client = await deps.connect(entry, 20_000);
  }
  return client;
}

/** The VM in the hands of the script itself (t158), until `release`. */
export interface BorrowedVm {
  name: string;
  bash(command: string, description: string): Promise<string>;
  release(): void;
}

function writeJson(path: string, value: unknown): void {
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(value));
  renameSync(tmp, path);
}

function readJson<T>(path: string): T | null {
  try { return JSON.parse(readFileSync(path, 'utf8')) as T; } catch { return null; }
}

/** The files the script and the go-between share. */
class VmFiles {
  constructor(readonly stateDir: string, readonly vm: KiVm) {}

  get lockPath(): string { return join(this.stateDir, `vm-${this.vm.name}.json`); }
  get toolsPath(): string { return join(this.stateDir, `vm-${this.vm.name}-werkzeuge.json`); }
  /** t107 Q.39: a marker file the broker writes when it started the VM; without it the VM is treated as externally used. */
  get startedByScriptPath(): string { return join(this.stateDir, `vm-${this.vm.name}-gestartet-von-skript.json`); }
  reportPath(project: string, ticket: string): string { return join(this.stateDir, `vm-meldung-${project}-${ticket}.json`); }

  lock(): VmLock | null {
    const lock = readJson<VmLock>(this.lockPath);
    return lock && typeof lock.ticket === 'string' ? lock : null;
  }

  /** Takes the VM in one step; fails when the file exists. */
  tryCreate(lock: VmLock): boolean {
    mkdirSync(this.stateDir, { recursive: true });
    try {
      writeFileSync(this.lockPath, JSON.stringify(lock), { flag: 'wx' });
      return true;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'EEXIST') return false;
      throw e;
    }
  }

  update(lock: VmLock): void { writeJson(this.lockPath, lock); }
  free(): void { rmSync(this.lockPath, { force: true }); }

  markStartedByScript(): void { mkdirSync(this.stateDir, { recursive: true }); writeJson(this.startedByScriptPath, { since: new Date().toISOString() }); }
  forgetStartedByScript(): void { rmSync(this.startedByScriptPath, { force: true }); }
  startedByScript(): boolean { return existsSync(this.startedByScriptPath); }

  /** t107 Q.39: the VM is on, but neither the script started it nor does a session have it. */
  usedByOthers(deps: Pick<VmDeps, 'isVmRunning'>): boolean {
    return !this.lock() && !this.startedByScript() && deps.isVmRunning(this.vm.name);
  }

  /** t215: the VM each ticket had last; its files are in there. */
  private lastPath(project: string): string { return join(this.stateDir, `vm-zuletzt-${project}.json`); }
  lastVm(project: string, ticket: string): string | undefined {
    return readJson<Record<string, string>>(this.lastPath(project))?.[ticket];
  }
  noteLastVm(project: string, ticket: string): void {
    const all = readJson<Record<string, string>>(this.lastPath(project)) ?? {};
    if (all[ticket] !== this.vm.name) writeJson(this.lastPath(project), { ...all, [ticket]: this.vm.name });
  }
}

/**
 * t215: the VMs worth trying, best first: the one the ticket had last, then
 * those that are on, then those that are off. Left out: started by hand, and off
 * while no further VM may start. One with a lock stays in, `take` decides about it.
 */
function inOrder(all: VmFiles[], deps: Pick<VmDeps, 'isVmRunning' | 'runningCount'>, last?: string): VmFiles[] {
  const ranked = all.flatMap(files => {
    if (files.usedByOthers(deps)) return [];
    const on = deps.isVmRunning(files.vm.name);
    if (!on && !files.lock() && deps.runningCount() >= MAX_RUNNING_VMS) return [];
    return [{ files, rank: files.vm.name === last ? 0 : on ? 1 : 2 }];
  });
  return ranked.sort((a, b) => a.rank - b.rank).map(r => r.files);
}

/** One VM, as the script sees it; VmPool puts them together. */
export class VmResource {
  readonly files: VmFiles;
  readonly project: string;
  /** Tickets whose run the script stopped because the VM did not answer. */
  private readonly crashed = new Set<string>();
  private idleSince: number | null = null;
  private lastCheck = 0;
  /** The run whose VM was already tidied up (t123). */
  private tidiedFor = '';

  constructor(
    readonly vm: KiVm,
    readonly stateDir: string,
    readonly projectRoot: string,
    readonly deps: VmDeps,
  ) {
    this.files = new VmFiles(stateDir, vm);
    this.project = claudeProjectKey(projectRoot);
  }

  owner(): VmLock | null {
    return this.files.lock();
  }

  /** True when the VM belongs to this ticket's run. */
  owns(ticket: string): boolean {
    const lock = this.owner();
    return !!lock && lock.ticket === ticket && lock.project === this.project;
  }

  /** The run has ended: frees the VM if the run had it. */
  release(ticket: string): void {
    if (!this.owns(ticket)) return;
    this.files.free();
    this.idleSince = this.deps.now().getTime();
    this.deps.log(`VM ${this.vm.name} wieder frei (Lauf von ${ticket} beendet)`);
  }

  /** Did the script stop this ticket's run because the VM did not answer? Asked once per run. */
  hasCrashed(ticket: string): boolean {
    return this.crashed.delete(ticket);
  }

  /** 📖 Q.24 D: stopped now, started fresh by the resumed session's first VM call. Q.39: only a VM the script started. */
  stopCrashed(): void {
    if (!this.files.startedByScript()) return;
    this.deps.stopVm(this.vm.name);
    this.files.forgetStartedByScript();
    this.idleSince = null;
  }

  /**
   * Once per pass of the control block: frees a VM whose session of this
   * project no longer runs, checks the owner's VM (Q.24 D) and shuts an
   * unowned VM down after the idle time (Q.26 A). `stopRun` ends a run of this script.
   */
  async tick(liveTickets: Set<string>, stopRun: (ticket: string) => void, isFinished: (ticket: string) => boolean = () => false, isPaused: (ticket: string) => boolean = () => false): Promise<void> {
    const now = this.deps.now().getTime();
    let lock = this.owner();
    if (lock && lock.project === this.project && !liveTickets.has(lock.ticket) && !this.deps.isProcessAlive(lock.pid)) {
      this.files.free();
      this.deps.log(`VM ${this.vm.name} freigegeben (Session von ${lock.ticket} läuft nicht mehr)`);
      lock = null;
      this.idleSince = now;
    }
    if (lock) {
      this.idleSince = null;
      const mine = lock.project === this.project && liveTickets.has(lock.ticket);
      if (mine && lock.ready && !this.crashed.has(lock.ticket) && now - this.lastCheck >= this.vm.checkSeconds * 1000) {
        this.lastCheck = now;
        if (!(await this.answers())) {
          this.deps.log(`${lock.ticket}: VM ${this.vm.name} antwortet nicht, Lauf wird angehalten und später fortgesetzt`);
          this.crashed.add(lock.ticket);
          stopRun(lock.ticket);
        } else if (this.files.startedByScript() && this.tidiedFor !== `${lock.sessionId} ${lock.since}`) {
          // 📖 t123: room for this run; what finished while the VM was off is still there.
          this.tidiedFor = `${lock.sessionId} ${lock.since}`;
          await this.tidy(isFinished, isPaused);
        }
      }
      return;
    }
    if (!this.deps.isVmRunning(this.vm.name)) {
      this.idleSince = null;
      // 📖 Q.39: a marker left over from a crash of the script is no longer true once the VM is off.
      this.files.forgetStartedByScript();
      return;
    }
    // 📖 Q.39: a VM the script did not start itself must not be shut down, so the idle timer never runs.
    if (!this.files.startedByScript()) {
      this.idleSince = null;
      return;
    }
    if (this.idleSince === null) {
      this.idleSince = now;
      return;
    }
    if (now - this.idleSince >= this.vm.idleMinutes * 60_000) {
      this.deps.log(`VM ${this.vm.name} seit ${this.vm.idleMinutes} Minuten ohne Lauf, wird heruntergefahren`);
      this.deps.stopVm(this.vm.name);
      this.files.forgetStartedByScript();
      this.idleSince = null;
    }
  }

  /** t123: deletes the files of finished tickets in the VM; short of space also build folders of tickets without a run (t159). Never throws: tidying up must not disturb a run. */
  async tidy(isFinished: (ticket: string) => boolean, isPaused: (ticket: string) => boolean = () => false): Promise<void> {
    const entry = readServerEntry(this.projectRoot, this.vm.server);
    const client = entry ? await this.deps.connect(entry, 20_000) : null;
    if (!client) return;
    const bash = (command: string) => vmBash(client, command, 'Aufräumen');
    try {
      const lines = async (command: string) => (await bash(command)).split('\n').filter(Boolean);
      const inGb = (kb: number) => `${(kb / 1024 ** 2).toFixed(1).replace('.', ',')} GB frei`;
      /** Returns the free space in KB; 0 = unknown. */
      const remove = async (entries: string[], what: string): Promise<number> => {
        const names = entries.map(name => `'${name.replace(/'/g, `'\\''`)}'`).join(' ');
        // 📖 sync: `tart stop` follows at once; without it the deleted files were back after the next start (28.12.2026).
        const kb = Number((await bash(`cd ~ && rm -rf -- ${names} && sync && sleep 2 && ${FREE_COMMAND}`)).trim());
        this.deps.log(`VM ${this.vm.name} aufgeräumt: ${what}${entries.map(name => name.replace(/^\.\//, '')).join(', ')} gelöscht${kb ? `, ${inGb(kb)}` : ''}`);
        return kb;
      };
      const junk = vmJunk(await lines(LIST_COMMAND), isFinished);
      const free = junk.length ? await remove(junk, '') : Number((await bash(FREE_COMMAND)).trim());
      if (!free || free >= MIN_FREE_GB * 1024 ** 2) return;
      const builds = buildFolders(await lines(BUILD_COMMAND), isPaused);
      const after = builds.length ? await remove(builds, `nur ${inGb(free)}, Bauordner offener Tickets: `) : free;
      if (after && after < MIN_FREE_GB * 1024 ** 2) this.deps.log(`VM ${this.vm.name}: weiter nur ${inGb(after)}, mehr löscht das Skript nicht`);
    } catch (e) {
      this.deps.log(`VM ${this.vm.name} nicht aufgeräumt: ${(e as Error).message}`);
    } finally {
      client.close();
    }
  }

  /**
   * t123 Q.3: tidies up and shuts the VM down, after a finished run or when the
   * script ends. Only a VM the script started (Q.39) and nobody has. The lock is
   * held meanwhile, so no other run gets a VM that is going down.
   */
  async tidyAndClose(isFinished: (ticket: string) => boolean, isPaused: (ticket: string) => boolean = () => false): Promise<void> {
    if (!this.files.startedByScript() || this.owner() || !this.deps.isVmRunning(this.vm.name)) return;
    const since = this.deps.now().toISOString();
    if (!this.files.tryCreate({ ticket: 'Aufräumen', sessionId: '', project: this.project, pid: process.pid, since, ready: false })) return;
    try {
      await this.tidy(isFinished, isPaused);
      this.deps.log(`VM ${this.vm.name} wird heruntergefahren`);
      this.deps.stopVm(this.vm.name);
      this.files.forgetStartedByScript();
      this.idleSince = null;
    } finally {
      this.files.free();
    }
  }

  /**
   * t158: the script takes this VM for itself, as a run would. 'busy': a ticket or somebody else has it.
   * `who` stands in for the ticket in the lock, so a run that wants the VM meanwhile reads "VM belegt durch …".
   */
  async borrow(who: string, worktreeRoot: string): Promise<BorrowedVm | 'busy'> {
    if (this.files.usedByOthers(this.deps)) return 'busy';
    const since = this.deps.now().toISOString();
    if (!this.files.tryCreate({ ticket: who, sessionId: '', project: this.project, pid: process.pid, since, ready: false })) return 'busy';
    const free = () => {
      this.files.free();
      this.idleSince = this.deps.now().getTime();
    };
    let client: McpClient | null = null;
    try {
      client = await connectVm(this.files, this.deps, { projectRoot: this.projectRoot, worktreeRoot, who });
    } catch (e) {
      free();
      throw e;
    }
    if (!client) {
      free();
      throw new Error(`VM ${this.vm.name} antwortet nicht`);
    }
    const connected = client;
    return {
      name: this.vm.name,
      bash: (command, description) => vmBash(connected, command, description),
      release: () => { connected.close(); free(); },
    };
  }

  /** One `initialize` to the VM's own server. */
  async answers(): Promise<boolean> {
    const entry = readServerEntry(this.projectRoot, this.vm.server);
    if (!entry) return false;
    const client = await this.deps.connect(entry, 20_000);
    if (!client) return false;
    client.close();
    return true;
  }
}

/** The part of block 4 the control block uses: all VMs of ki.json together (t215). */
export class VmPool {
  readonly vms: VmResource[];
  private readonly project: string;

  constructor(vms: KiVm[], readonly stateDir: string, readonly projectRoot: string, readonly deps: VmDeps) {
    this.vms = vms.map(vm => new VmResource(vm, stateDir, projectRoot, deps));
    this.project = claudeProjectKey(projectRoot);
  }

  /** The name under which every run sees its VM, whichever it gets. */
  get server(): string { return this.vms[0].vm.server; }
  get checkSeconds(): number { return Math.min(...this.vms.map(v => v.vm.checkSeconds)); }

  /** The VM this ticket's run has right now. */
  nameFor(ticket: string): string | null {
    return this.vms.find(v => v.owns(ticket))?.vm.name ?? null;
  }

  /**
   * Q.25 D, t171 Q.1 A: a ticket paused with "VM belegt" or "VM in Benutzung" waits while
   * every VM belongs to another ticket, was started by hand or may not be started now.
   */
  busyFor(ticket: string): boolean {
    if (this.nameFor(ticket)) return false;
    return !inOrder(this.vms.map(v => v.files), this.deps).some(files => !files.lock());
  }

  /** The go-between as the run's VM server (same name, so the AI sees the same tools). */
  brokerEntry(input: { ticket: string; sessionId: string; kandownDir: string }): McpServerEntry {
    return {
      command: process.execPath,
      // 📖 The names go along: with a VM added to ki.json meanwhile, the go-between would take one this script never frees.
      args: [process.argv[1] ?? 'kandown', 'ki', 'vermittler', '--vms', this.vms.map(v => v.vm.name).join(','), '--ticket', input.ticket, '--session', input.sessionId, '--path', input.kandownDir],
      env: { KANDOWN_NO_UPDATE: '1' },
    };
  }

  /** Lines for the prompt: where the run's folders are in the VM and what to do when the VM is busy. */
  promptLines(folders: { path: string; readOnly?: boolean }[], ticket: string): string[] {
    const working = folders.filter(f => !f.readOnly);
    const shown = (working.length ? working : folders).map(f => vmFolder(f.path));
    return [
      `VM (Werkzeuge des Servers „${this.server}“): ${shown.length ? `deine Ordner in der VM: ${shown.join('; ')}. ` : ''}`
      + 'Beim ersten Aufruf gehört die VM dir bis zum Ende dieses Laufs; ist sie aus, wird sie gestartet (das dauert etwa eine Minute). '
      + 'Antwortet ein VM-Werkzeug „VM belegt“, „VM in Benutzung“ oder „VM antwortet nicht“, beende den Lauf sofort, ohne das Ticket zu verschieben; das Skript setzt ihn später fort.',
      ...(this.vms.length > 1 ? [
        `Es gibt ${this.vms.length} VMs, das Skript gibt dir eine freie; die Werkzeuge heißen immer gleich. Nach einer Pause kann es die andere sein: `
        + `Prüf dann zuerst, ob deine Dateien unter ~/arbeit/${ticket}/ da und aktuell sind, und leg sie sonst neu an.`,
      ] : []),
      // 📖 t123: the script deletes by ticket number, so everything the AI creates there has to carry it.
      `Alles, was du in der VM anlegst (Testergebnisse, Bauordner, Kopien, Videos, Skripte), kommt nach ~/arbeit/${ticket}/; Aufträge der Wache heißen „${ticket}-…“. `
      + 'Ist das Ticket in „Done“ und zusammengeführt, löscht das Skript in der VM alles mit dieser Ticketnummer. '
      + 'Fotos und Videos, die bleiben sollen, hängst du vorher mit add_attachment ans Ticket.',
    ];
  }

  /** At the end of a run: what the VM block noted for it; frees the VM if the run had one. */
  endOfRun(ticket: string): VmEnd | null {
    const reportPath = this.vms[0].files.reportPath(this.project, ticket);
    const report = readJson<VmEnd>(reportPath);
    rmSync(reportPath, { force: true });
    let end: VmEnd | null = report && (report.kind === 'busy' || report.kind === 'crashed' || report.kind === 'inUse') ? report : null;
    const had = this.vms.find(v => v.owns(ticket)) ?? (this.vms.length === 1 ? this.vms[0] : undefined);
    if (this.vms.filter(v => v.hasCrashed(ticket)).length) end = { kind: 'crashed' };
    had?.release(ticket);
    if (end?.kind === 'crashed') had?.stopCrashed();
    return end;
  }

  async tick(...args: Parameters<VmResource['tick']>): Promise<void> {
    for (const vm of this.vms) await vm.tick(...args);
  }

  /** Without a name: all of them (the script ends). */
  async tidyAndClose(isFinished: (ticket: string) => boolean, isPaused?: (ticket: string) => boolean, name?: string): Promise<void> {
    for (const vm of this.vms) if (!name || vm.vm.name === name) await vm.tidyAndClose(isFinished, isPaused);
  }

  /** t158: a free VM for the script itself; 'busy' when there is none. */
  async borrow(who: string, worktreeRoot: string): Promise<BorrowedVm | 'busy'> {
    for (const files of inOrder(this.vms.map(v => v.files), this.deps)) {
      const borrowed = await this.vms.find(v => v.files === files)!.borrow(who, worktreeRoot);
      if (borrowed !== 'busy') return borrowed;
    }
    return 'busy';
  }
}

/** Shown when the go-between has never seen the VM's tools (first use). */
export const BOOTSTRAP_TOOL = {
  name: 'vm_belegen',
  description: 'Belegt die VM für dieses Ticket (startet sie, falls sie aus ist). Danach stehen die Werkzeuge der VM bereit.',
  inputSchema: { type: 'object', properties: {} },
};

type JsonRpc = { jsonrpc?: string; id?: number | string | null; method?: string; params?: Record<string, unknown>; result?: unknown; error?: unknown };

function textResult(text: string, isError = true): Record<string, unknown> {
  return { content: [{ type: 'text', text }], isError };
}

/**
 * The go-between of one session (t107 Q.32 A). It answers `initialize` and
 * `tools/list` itself (from the tools it saw last time), so a session start
 * never starts the VM. The first tool call takes the VM, starts it if needed,
 * connects to the VM's own server and forwards the call.
 */
export class VmBroker {
  private readonly all: VmFiles[];
  /** The VM this session has; before the first call the first one. */
  private files: VmFiles;
  /** t215: for the AI, when it got another VM than last time; goes out with the next answer. */
  private hint = '';
  private client: McpClient | null = null;
  /** One connection attempt at a time (Claude Code may call two VM tools at once). */
  private connecting: Promise<boolean> | null = null;
  private clientProtocol = '2025-06-18';
  private offered: string[] = [];

  constructor(
    vms: KiVm | KiVm[],
    readonly stateDir: string,
    readonly input: { ticket: string; sessionId: string; projectRoot: string; worktreeRoot: string; pid: number; startWaitSeconds?: number },
    readonly deps: VmDeps,
    /** Sends a message to Claude Code (a notification). */
    readonly send: (message: Record<string, unknown>) => void,
  ) {
    this.all = [vms].flat().map(vm => new VmFiles(stateDir, vm));
    this.files = this.all[0];
  }

  private get project(): string { return claudeProjectKey(this.input.projectRoot); }

  private cachedTools(): Record<string, unknown>[] | null {
    // 📖 The VMs are copies of each other, so the tools of any of them will do.
    for (const files of this.all) {
      const tools = readJson<Record<string, unknown>[]>(files.toolsPath);
      if (Array.isArray(tools) && tools.length) return tools;
    }
    return null;
  }

  private report(end: VmEnd): void {
    mkdirSync(this.stateDir, { recursive: true });
    writeJson(this.files.reportPath(this.project, this.input.ticket), end);
  }

  /** Takes this VM for this session. Returns the ticket that has it when that is another one. */
  private take(files: VmFiles): string | null {
    const mine: VmLock = {
      ticket: this.input.ticket,
      sessionId: this.input.sessionId,
      project: this.project,
      pid: this.input.pid,
      since: this.deps.now().toISOString(),
      ready: false,
    };
    for (let attempt = 0; attempt < 2; attempt++) {
      if (files.tryCreate(mine)) return null;
      const lock = files.lock();
      if (!lock) continue;
      if (lock.ticket === this.input.ticket && lock.project === this.project) {
        // 📖 Same ticket (resumed session, or a go-between of this run started again): it stays this ticket's.
        if (lock.pid !== this.input.pid) files.update({ ...lock, pid: this.input.pid, sessionId: this.input.sessionId });
        return null;
      }
      if (this.deps.isProcessAlive(lock.pid)) return lock.ticket;
      // 📖 The go-between that held it is gone, so its session has ended: take over.
      files.free();
    }
    return files.lock()?.ticket ?? '?';
  }

  /** Takes the VM this session has already, otherwise the best free one (t215). Null: it has one now. */
  private choose(): VmEnd | null {
    const { ticket } = this.input;
    const own = this.all.find(files => { const lock = files.lock(); return lock?.ticket === ticket && lock.project === this.project; });
    const last = this.files.lastVm(this.project, ticket);
    const holders: string[] = [];
    for (const files of own ? [own] : inOrder(this.all, this.deps, last)) {
      const holder = this.take(files);
      if (holder) { holders.push(holder); continue; }
      if (files !== this.files) {
        this.client?.close();
        this.client = null;
        this.files = files;
      }
      if (last && last !== files.vm.name) {
        this.hint = `Hinweis des Skripts: Du hast jetzt die VM „${files.vm.name}“, beim letzten Mal war es „${last}“. Was dort unter ~/arbeit/${ticket}/ lag, fehlt hier oder ist veraltet; leg es neu an.`;
      }
      files.noteLastVm(this.project, ticket);
      return null;
    }
    return holders.length ? { kind: 'busy', holder: holders.join(', ') } : { kind: 'inUse' };
  }

  private ensureClient(): Promise<boolean> {
    if (this.client?.alive()) return Promise.resolve(true);
    this.connecting ??= this.connect().finally(() => { this.connecting = null; });
    return this.connecting;
  }

  /** Connects to the VM's own server, starting the VM when it does not answer. */
  private async connect(): Promise<boolean> {
    this.client = null;
    const { projectRoot, worktreeRoot, ticket, startWaitSeconds } = this.input;
    const client = await connectVm(this.files, this.deps, { projectRoot, worktreeRoot, who: ticket, startWaitSeconds });
    if (!client) return false;
    this.client = client;
    const lock = this.files.lock();
    if (lock && lock.ticket === this.input.ticket) this.files.update({ ...lock, ready: true });
    try {
      const listed = await client.request('tools/list', {}, 20_000) as { tools?: Record<string, unknown>[] };
      const tools = Array.isArray(listed?.tools) ? listed.tools : [];
      if (tools.length) {
        writeJson(this.files.toolsPath, tools);
        const names = tools.map(t => String(t.name)).sort();
        if (names.join('\n') !== [...this.offered].sort().join('\n')) {
          this.offered = names;
          this.send({ jsonrpc: '2.0', method: 'notifications/tools/list_changed' });
        }
      }
    } catch { /* the tools stay as offered */ }
    return true;
  }

  /** Answers one message from Claude Code; null for notifications. */
  async handle(message: JsonRpc): Promise<Record<string, unknown> | null> {
    const id = message.id;
    if (id === undefined || id === null) return null;
    const reply = (result: unknown) => ({ jsonrpc: '2.0', id, result });
    switch (message.method) {
      case 'initialize': {
        const asked = message.params?.protocolVersion;
        if (typeof asked === 'string') this.clientProtocol = asked;
        return reply({
          protocolVersion: this.clientProtocol,
          capabilities: { tools: { listChanged: true } },
          serverInfo: { name: `kandown-vm-vermittler (${this.all[0].vm.server})`, version: '1' },
        });
      }
      case 'ping':
        return reply({});
      case 'tools/list': {
        const tools = this.cachedTools() ?? [BOOTSTRAP_TOOL];
        this.offered = tools.map(t => String(t.name));
        return reply({ tools });
      }
      case 'resources/list':
        return reply({ resources: [] });
      case 'prompts/list':
        return reply({ prompts: [] });
      case 'tools/call':
        return reply(await this.call(message.params ?? {}));
      default:
        return { jsonrpc: '2.0', id, error: { code: -32601, message: `Unbekannt: ${message.method}` } };
    }
  }

  private async call(params: Record<string, unknown>): Promise<Record<string, unknown>> {
    // 📖 t107 Q.39: a VM the script did not start itself (no marker and no lock from another session) is externally used; when no other is left, the ticket is paused.
    const refused = this.choose();
    if (refused) this.report(refused);
    if (refused?.kind === 'inUse') {
      return textResult('VM in Benutzung (von Hand oder einem anderen Skript gestartet). Beende diesen Lauf jetzt, ohne das Ticket zu verschieben; das Skript setzt ihn fort, sobald die VM wieder frei ist.');
    }
    if (refused?.kind === 'busy') {
      return textResult(`VM belegt durch ${refused.holder}. Beende diesen Lauf jetzt, ohne das Ticket zu verschieben; das Skript setzt ihn fort, sobald die VM frei ist.`);
    }
    if (!(await this.ensureClient())) {
      this.report({ kind: 'crashed' });
      return textResult('VM antwortet nicht. Beende diesen Lauf jetzt, ohne das Ticket zu verschieben; das Skript startet die VM neu und setzt den Lauf fort.');
    }
    if (params.name === BOOTSTRAP_TOOL.name) {
      return this.withHint(textResult(`Die VM gehört jetzt ${this.input.ticket}. Ihre Werkzeuge: ${this.offered.join(', ')}.`, false));
    }
    try {
      return this.withHint(await this.client!.request('tools/call', params, 24 * 3600_000) as Record<string, unknown>);
    } catch (e) {
      if (this.client?.alive()) return textResult(`Fehler der VM: ${(e as Error).message}`);
      this.report({ kind: 'crashed' });
      return textResult('VM antwortet nicht. Beende diesen Lauf jetzt, ohne das Ticket zu verschieben; das Skript startet die VM neu und setzt den Lauf fort.');
    }
  }

  private withHint(result: Record<string, unknown>): Record<string, unknown> {
    const { hint } = this;
    if (!hint) return result;
    this.hint = '';
    return { ...result, content: [{ type: 'text', text: hint }, ...(Array.isArray(result.content) ? result.content : [])] };
  }

  close(): void {
    this.client?.close();
    this.client = null;
  }
}
