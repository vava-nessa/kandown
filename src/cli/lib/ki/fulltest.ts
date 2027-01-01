/**
 * @file Volle Tests und Release-Candidate (building block 9 of `kandown ki`, t158)
 * @description A ticket only runs the fast tests and the slow ones that belong to it (rules: run.ts, testLines).
 * This block runs all tests of a repo's main branch in the VM, without the AI:
 *  - Once a day at the hour from ki.json ("volltests") or at the next start after it (Q.2, Q.5), and only
 *    when the code has changed since the last full tests. `tasks` and `.kandown` do not count (Q.7 A).
 *  - A red test is repeated once on its own. Still red: one ticket in In Progress for all of them (Q.4).
 *  - Saturday 9:00 the branch `release-candidate` moves forward to the last green state. While the full
 *    tests of the day are still to come, it waits.
 *
 * 📖 No endless loop (Q.4): a red test gets a ticket once, and the next one only after it was green in
 * between. A ticket that is through while its test is still red goes back to the user instead of a new one.
 *
 * The test script in the repo is called in the VM as `<script> <code folder> <result file> [test …]`, with
 * the code of exactly the tested commit and without git. It writes one line per test, `ok<TAB>name` or
 * `rot<TAB>name<TAB>message`, and ends with 0 when it got through, also with red tests. With names it runs
 * only these; the name of a step that failed as a whole (the build) brings all tests behind it. Everything
 * it creates belongs next to the code folder.
 *
 * @functions
 *  → parseResults: the lines of the result file
 *  → lastSaturday: the latest Saturday 9:00
 *  → ticketsIn: ticket numbers in the subjects of merges
 * @exports RC_BRANCH, FAILURE_TITLE, FullTestDeps, FailureTickets, FullTests, parseResults, lastSaturday, ticketsIn
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { backupDue } from './backup.js';
import type { Github } from './github.js';
import { BACKUP_PATHS, type KiFullTests, type KiSettings } from './settings.js';
import { claudeProjectKey, hhmm, type KiDeps } from './types.js';
import { VM_SHARE_ROOT, type BorrowedVm, type VmPool } from './vm.js';

export const RC_BRANCH = 'release-candidate';
/** Start of the title of every failure ticket; the prompt (run.ts) tells the AI the same. */
export const FAILURE_TITLE = 'Test rot:';
/** Holds the VM's lock in place of a ticket. */
const WHO = 'volle Tests';
/** After a failure (offline, VM not answering) the next try. */
const RETRY_MS = 10 * 60_000;
/** So often the VM part may fail before it waits for the next day. */
const MAX_TRIES = 2;
const POLL_MS = 20_000;
const TIME_LIMIT_MS = 60 * 60_000;
/** Everything in the VM: code, build folders of the test script, results. */
const VM_DIR = '$HOME/arbeit/volltest';
/** 📖 The brackets keep `pkill` from finding the shell that carries this very command. */
const KILL_COMMAND = "pkill -f 'arbeit/[v]olltest'; true";

export interface TestResult { name: string; ok: boolean; message: string }

/** What the block needs from the board (block 7, the only one that writes tickets). */
export interface FailureTickets {
  /** 'open': somebody works on it. 'finished': in the last column. 'gone': archived or deleted by the user. */
  state(id: string): 'open' | 'finished' | 'gone';
  /** An open failure ticket the AI made for this test during a run. */
  find(test: string): string | null;
  create(title: string, body: string, elements: string[]): Promise<string>;
  /** Back to the user, with a comment. */
  giveBack(id: string, text: string): Promise<void>;
}

export type FullTestDeps = Pick<KiDeps, 'now' | 'sleep' | 'log' | 'git'>;

interface State {
  /** Start of the last full tests, or of the pass that found nothing to test. */
  last?: string;
  /** Last state with all tests green; `at`: when it was tested. */
  green?: { commit: string; at: string; count: number };
  /** The last tested state, when it was red. */
  red?: { commit: string; at: string };
  /** Red tests with their ticket, until they are green again. */
  tickets?: Record<string, string>;
  /** Last time the release candidate was looked at. */
  rc?: string;
}

export function parseResults(text: string): TestResult[] {
  return text.split('\n').flatMap(line => {
    const [mark, name, ...message] = line.split('\t');
    return (mark === 'ok' || mark === 'rot') && name?.trim() ? [{ name: name.trim(), ok: mark === 'ok', message: message.join(' ').trim() }] : [];
  });
}

export function lastSaturday(now: Date): Date {
  const at = new Date(now);
  at.setHours(9, 0, 0, 0);
  at.setDate(at.getDate() - ((at.getDay() + 1) % 7));
  if (at > now) at.setDate(at.getDate() - 7);
  return at;
}

/** "Merge pull request #9 from owner/t54" and "t54: …" → t54, each once. */
export function ticketsIn(subjects: string): string[] {
  return [...new Set([...subjects.matchAll(/^(?:Merge pull request #\d+ from \S+\/)?(t\d+)\b/gm)].map(m => m[1]))];
}

const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

/** Ended by `stop`, not a failure. */
class Stopped extends Error {}

export class FullTests {
  private readonly stateFile: string;
  private work: Promise<void> | null = null;
  private stopping = false;
  private notBefore = 0;
  private tries = 0;
  private lastProblem = '';
  private saidBusy = false;

  constructor(
    readonly projectRoot: string,
    readonly settings: Pick<KiSettings, 'stateDir' | 'worktreeRoot'>,
    readonly tests: KiFullTests,
    readonly deps: FullTestDeps,
    readonly github: Pick<Github, 'fetchMain' | 'advance'>,
    readonly vm: Pick<VmPool, 'borrow'>,
    readonly tickets: FailureTickets,
    /** The VM of this name is free again. */
    readonly onVmFree: (name: string) => Promise<void> = async () => {},
  ) {
    this.stateFile = join(settings.stateDir, `${claudeProjectKey(projectRoot)}.volltests.json`);
  }

  private read(): State {
    try { return JSON.parse(readFileSync(this.stateFile, 'utf8')) as State; } catch { return {}; }
  }

  private write(change: Partial<State>): void {
    mkdirSync(this.settings.stateDir, { recursive: true });
    writeFileSync(this.stateFile, JSON.stringify({ ...this.read(), ...change }));
  }

  /** Called on every pass; works in the background, so the runs of the tickets go on meanwhile. */
  tick(): void {
    if (this.work || this.stopping || this.deps.now().getTime() < this.notBefore) return;
    this.work = this.pass().finally(() => { this.work = null; });
  }

  /** Something is on right now; a restart of the script (t173) waits for it. */
  get running(): boolean {
    return this.work !== null;
  }

  /** The end of what is on right now (for the tests). */
  async idle(): Promise<void> {
    await this.work;
  }

  /** The script ends: gives the VM back; the full tests start again next time. */
  async stop(): Promise<void> {
    this.stopping = true;
    await this.work;
  }

  private async pass(): Promise<void> {
    try {
      const { last } = this.read();
      if (backupDue(this.deps.now(), last ? new Date(last) : null, this.tests.hour, this.tests.minute) && !(await this.daily())) return;
      await this.candidate();
      this.lastProblem = '';
    } catch (e) {
      if (e instanceof Stopped) return;
      this.notBefore = this.deps.now().getTime() + RETRY_MS;
      const problem = (e as Error).message;
      if (problem !== this.lastProblem) this.deps.log(`Volle Tests: ${problem}, neuer Versuch in 10 Minuten`);
      this.lastProblem = problem;
    }
  }

  private git(args: string[]): { status: number | null; stdout: string; stderr: string } {
    return this.deps.git(args, this.tests.repo.path);
  }

  /** Every file in git is the same; tickets and settings of the board do not count (Q.7 A). */
  private sameCode(a: string, b: string): boolean {
    const without = this.tests.repo.path === this.projectRoot ? BACKUP_PATHS.map(p => `:(exclude,top)${p}`) : [];
    return a === b || this.git(['diff', '--quiet', a, b, '--', ':/', ...without]).status === 0;
  }

  /** The full tests of the day; false while they wait for the VM. */
  private async daily(): Promise<boolean> {
    const start = this.deps.now();
    const commit = await this.github.fetchMain(this.tests.repo);
    const { green, red } = this.read();
    const main = this.tests.repo.mainBranch;
    if (green && this.sameCode(green.commit, commit)) {
      this.write({ last: start.toISOString(), green: { ...green, commit } });
      this.deps.log(`Volle Tests nicht wiederholt: ${main} hat denselben Stand wie beim grünen Lauf vom ${this.when(green.at)}`);
      return true;
    }
    if (red && this.sameCode(red.commit, commit)) {
      this.write({ last: start.toISOString() });
      this.deps.log(`Volle Tests nicht wiederholt: ${main} ist unverändert seit dem roten Lauf vom ${this.when(red.at)}`);
      return true;
    }
    let vm: BorrowedVm | 'busy';
    let results: TestResult[];
    try {
      vm = await this.vm.borrow(WHO, this.settings.worktreeRoot);
      if (vm === 'busy') {
        if (!this.saidBusy) this.deps.log('Volle Tests warten, bis die VM frei ist');
        this.saidBusy = true;
        return false;
      }
      this.saidBusy = false;
      this.deps.log(`Volle Tests von ${main} (${commit.slice(0, 7)}) laufen in der VM ${vm.name}`);
      try {
        results = await this.runAll(vm, commit);
      } finally {
        vm.release();
        await this.onVmFree(vm.name);
      }
      this.tries = 0;
    } catch (e) {
      if (e instanceof Stopped || ++this.tries < MAX_TRIES) throw e;
      this.tries = 0;
      this.write({ last: start.toISOString() });
      this.deps.log(`Volle Tests heute nicht möglich, weiter am nächsten Tag: ${(e as Error).message}`);
      return true;
    }
    await this.finish(commit, start, results);
    return true;
  }

  private when(iso: string): string {
    const at = new Date(iso);
    return `${String(at.getDate()).padStart(2, '0')}.${String(at.getMonth() + 1).padStart(2, '0')}. ${hhmm(at)} Uhr`;
  }

  private async runAll(vm: BorrowedVm, commit: string): Promise<TestResult[]> {
    // 📖 A new name for every commit: the VM may still show an old state of a file it has already read.
    const archive = join(this.settings.worktreeRoot, `volltest-${commit}.tar`);
    try {
      const made = this.git(['archive', '--format=tar', '-o', archive, commit]);
      if (made.status !== 0 || !existsSync(archive)) throw new Error(`git archive: ${made.stderr.trim().split('\n')[0]}`);
      await vm.bash(KILL_COMMAND, 'Reste eines früheren Laufs beenden');
      await vm.bash(`mkdir -p "${VM_DIR}" && cd "${VM_DIR}" && rm -rf code && mkdir code && tar -xf ${quote(`${VM_SHARE_ROOT}/${basename(archive)}`)} -C code`, 'Stand des Hauptzweigs entpacken');
    } finally {
      rmSync(archive, { force: true });
    }
    const results = new Map((await this.runOnce(vm, [])).map(r => [r.name, r]));
    if (!results.size) throw new Error('das Testskript hat kein Ergebnis geliefert');
    // 📖 A repeat can bring tests that did not get their turn before (the build failed first): they count too.
    const repeated = new Set<string>();
    for (;;) {
      const red = [...results.values()].filter(r => !r.ok && !repeated.has(r.name)).map(r => r.name);
      if (!red.length) return [...results.values()];
      this.deps.log(`Volle Tests: ${red.length} rot, werden einmal einzeln wiederholt: ${red.join(', ')}`);
      for (const name of red) repeated.add(name);
      for (const r of await this.runOnce(vm, red)) results.set(r.name, r);
    }
  }

  /** Starts the test script in the background and asks for its end; one long call would lose the connection. */
  private async runOnce(vm: BorrowedVm, names: string[]): Promise<TestResult[]> {
    const args = [`"${VM_DIR}/code"`, `"${VM_DIR}/ergebnis.txt"`, ...names.map(quote)].join(' ');
    const script = `"${VM_DIR}/code/"${quote(this.tests.command)}`;
    await vm.bash(`cd "${VM_DIR}" && rm -f fertig ergebnis.txt && (nohup sh -c '"$@" > lauf.log 2>&1; echo $? > fertig' sh ${script} ${args} > /dev/null 2>&1 &)`, 'Volle Tests starten');
    const until = this.deps.now().getTime() + TIME_LIMIT_MS;
    for (;;) {
      await this.deps.sleep(POLL_MS);
      if (this.stopping) {
        await vm.bash(KILL_COMMAND, 'Volle Tests beenden').catch(() => '');
        throw new Stopped();
      }
      const code = (await vm.bash(`cat "${VM_DIR}/fertig" 2>/dev/null; true`, 'Sind die vollen Tests fertig?')).trim();
      if (code === '0') return parseResults(await vm.bash(`cat "${VM_DIR}/ergebnis.txt"`, 'Ergebnis lesen'));
      if (code) {
        const tail = (await vm.bash(`tail -n 3 "${VM_DIR}/lauf.log"`, 'Fehler lesen')).trim().replace(/\s*\n\s*/g, ' | ');
        throw new Error(`das Testskript ist abgebrochen (${code}): ${tail}`);
      }
      if (this.deps.now().getTime() >= until) {
        await vm.bash(KILL_COMMAND, 'Volle Tests beenden');
        throw new Error('nach 60 Minuten nicht fertig, beendet');
      }
    }
  }

  private async finish(commit: string, start: Date, results: TestResult[]): Promise<void> {
    const { green, tickets = {} } = this.read();
    const at = start.toISOString();
    const red = results.filter(r => !r.ok);
    if (!red.length) {
      this.write({ last: at, green: { commit, at, count: results.length }, red: undefined, tickets: {} });
      this.deps.log(`Volle Tests grün: ${results.length} Tests, ${this.tests.repo.mainBranch} (${commit.slice(0, 7)})`);
      return;
    }
    // 📖 Only what was green now is forgotten; a test that did not run this time (build failed) keeps its ticket.
    const passed = new Set(results.filter(r => r.ok).map(r => r.name));
    const known = Object.fromEntries(Object.entries(tickets).filter(([name]) => !passed.has(name)));
    this.write({ last: at, red: { commit, at }, tickets: known });
    this.deps.log(`Volle Tests: ${red.length} von ${results.length} zweimal rot: ${red.map(r => r.name).join(', ')}`);

    const fresh: TestResult[] = [];
    const back = new Map<string, string[]>();
    for (const test of red) {
      const id = known[test.name] ?? this.tickets.find(test.name);
      if (!id) { fresh.push(test); continue; }
      known[test.name] = id;
      const state = this.tickets.state(id);
      if (state === 'finished') back.set(id, [...(back.get(id) ?? []), test.name]);
      else this.deps.log(`${test.name}: ${state === 'open' ? `Fehler-Ticket ${id} ist noch offen` : `Fehler-Ticket ${id} hast du archiviert`}, kein neues`);
    }
    for (const [id, names] of back) {
      await this.tickets.giveBack(id, `Nach dem Zusammenführen ist der Test im vollen Lauf auf ${this.tests.repo.mainBranch} (${commit.slice(0, 7)}) wieder zweimal rot: ${names.join(', ')}. Damit keine Endlosschleife entsteht, legt das Skript kein neues Ticket an. Soll die KI es noch einmal versuchen, schieb das Ticket nach „In Progress“.`);
      this.deps.log(`${id}: Test nach der Behebung wieder rot, zurück an dich`);
    }
    if (fresh.length) {
      const id = await this.tickets.create(this.title(fresh), this.body(fresh, commit, green?.commit), this.tests.repo.elements === '*' ? [] : this.tests.repo.elements.slice(0, 1));
      for (const test of fresh) known[test.name] = id;
      this.deps.log(`${id}: Fehler-Ticket für ${fresh.length === 1 ? 'einen roten Test' : `${fresh.length} rote Tests`} angelegt`);
    }
    this.write({ tickets: known });
  }

  private title(red: TestResult[]): string {
    return `${FAILURE_TITLE} ${red[0].name}${red.length > 1 ? ` und ${red.length - 1} weitere` : ''}`;
  }

  private body(red: TestResult[], commit: string, green: string | undefined): string {
    const main = this.tests.repo.mainBranch;
    const subjects = green ? this.git(['log', '--format=%s', `${green}..${commit}`]).stdout : '';
    const suspects = ticketsIn(subjects);
    return [
      `Im vollen Testlauf auf ${main} (${commit.slice(0, 7)}) zweimal rot, beim zweiten Mal einzeln:`,
      '',
      ...red.map(r => `- ${r.name}${r.message ? `: ${r.message.slice(0, 500)}` : ''}`),
      '',
      green
        ? `Letzter grüner Stand: ${green.slice(0, 7)}. Seitdem auf ${main}: ${suspects.length ? suspects.join(', ') : 'keine Tickets, nur andere Commits'}.`
        : 'Einen früheren grünen vollen Lauf gibt es nicht.',
      '',
      'Dies ist ein Fehler-Ticket: Lege dafür kein weiteres Fehler-Ticket an. Gelingt die Behebung nicht, Kommentar und nach „Todo“.',
      '',
      '## Subtasks',
      '',
      `- [ ] ${red.length === 1 ? 'Der Test ist' : 'Die Tests sind'} wieder grün, die Ursache ist behoben (nicht der Test abgeschwächt)`,
      '  [ASSIGNEE] ki',
    ].join('\n');
  }

  /** Saturday 9:00, or later when the full tests of the day are not through before. */
  private async candidate(): Promise<void> {
    const now = this.deps.now();
    const { rc, green } = this.read();
    // 📖 The very first pass only notes the day: a candidate comes on a Saturday, not on the day this was switched on.
    if (!rc) { this.write({ rc: now.toISOString() }); return; }
    if (new Date(rc) >= lastSaturday(now)) return;
    if (!green) {
      this.write({ rc: now.toISOString() });
      this.deps.log(`Kein ${RC_BRANCH}: Es gibt noch keinen Stand, auf dem alle Tests grün waren`);
      return;
    }
    const moved = await this.github.advance(this.tests.repo, RC_BRANCH, green.commit);
    this.write({ rc: now.toISOString() });
    this.deps.log(moved
      ? `${RC_BRANCH} steht jetzt auf ${green.commit.slice(0, 7)}, alle ${green.count} Tests grün am ${this.when(green.at)}`
      : `${RC_BRANCH} bleibt auf ${green.commit.slice(0, 7)}: seitdem kein neuer grüner Stand`);
  }
}
