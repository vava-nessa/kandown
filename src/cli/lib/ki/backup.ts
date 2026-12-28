/**
 * @file Tägliche Sicherung (building block 8 of `kandown ki`, t152)
 * @description Once a day the script commits `tasks` and `.kandown` of the
 * project to its main branch and uploads the commit (Q.1 A). Runs between the
 * passes of control.ts, at the hour from ki.json ("sicherung") or at the next
 * start after it. Without the entry in ki.json nothing happens.
 *
 * 📖 Order: the commit is built in an index of its own, uploaded, and only then
 * the local branch moves onto it. So the user's staged and changed files stay as
 * they are, and a refused upload leaves nothing behind that GitHub does not
 * know (that would block the move of the main branch after a merge, t127).
 *
 * 📖 The user's last name must not get into the repo (Q.3 A): paths of the home
 * folder in ticket files become `~`; a file that still has the name is left
 * out and reported. The name comes from macOS and is never written down here.
 *
 * @functions
 *  → backupDue: is a backup due now?
 *  → shortenHome: home folder paths in a text become `~`
 *  → realBackupDeps: git as its own process, name from macOS
 * @exports BACKUP_MESSAGE, BackupDeps, DailyBackup, backupDue, shortenHome, realBackupDeps
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { BACKUP_PATHS, type KiBackup, type KiSettings } from './settings.js';
import { claudeProjectKey } from './types.js';

export const BACKUP_MESSAGE = 'updating organisational tickets and todos by ki-kandown-skript';
/** After a failure (offline, main branch not checked out) the next try. */
const RETRY_MS = 10 * 60_000;
const GIT_TIMEOUT_MS = 10 * 60_000;

interface GitResult { status: number | null; stdout: string; stderr: string }

export interface BackupDeps {
  now(): Date;
  log(message: string): void;
  /** Not blocking: an upload may take a minute while runs are on. */
  git(args: string[], cwd: string, env: Record<string, string>): Promise<GitResult>;
  /** Changes the text of a ticket file (block 7, the only one that writes tickets); true when it was changed. */
  rewriteTicket(path: string, change: (text: string) => string): boolean;
  home: string;
  /** The user's last name; a file with it is not committed. */
  lastName: string;
}

export function realBackupDeps(now: () => Date, log: (message: string) => void, rewriteTicket: BackupDeps['rewriteTicket']): BackupDeps {
  const home = homedir();
  const words = (spawnSync('id', ['-F'], { encoding: 'utf8' }).stdout ?? '').trim().split(/\s+/).filter(Boolean);
  return {
    now,
    log,
    rewriteTicket,
    home,
    lastName: words.length > 1 ? words[words.length - 1] : basename(home),
    git: (args, cwd, env) => new Promise(done => {
      const child = spawn('git', args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], timeout: GIT_TIMEOUT_MS });
      let stdout = '';
      let stderr = '';
      child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
      child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
      child.on('error', e => done({ status: null, stdout, stderr: String(e) }));
      child.on('close', status => done({ status, stdout, stderr }));
    }),
  };
}

function dayOf(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

/**
 * Due when the hour of today (or, before it, of yesterday) has passed without a
 * backup, but never twice on one day: a backup made up for at 8:00 is also the one of 9:00.
 */
export function backupDue(now: Date, last: Date | null, hour: number, minute: number): boolean {
  if (!last) return true;
  if (dayOf(last) === dayOf(now)) return false;
  const slot = new Date(now);
  slot.setHours(hour, minute, 0, 0);
  if (now < slot) slot.setDate(slot.getDate() - 1);
  return last < slot;
}

export function shortenHome(text: string, home: string): string {
  const escaped = home.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 📖 Only the folder itself: /Users/ben must not shorten /Users/benjamin or /Users/ben.old.
  return text.replace(new RegExp(`${escaped}(?![\\w-]|\\.\\w)`, 'g'), '~');
}

export class DailyBackup {
  private readonly stateFile: string;
  private readonly branch: string;
  private notBefore = 0;
  private lastProblem = '';

  constructor(
    readonly projectRoot: string,
    readonly settings: Pick<KiSettings, 'stateDir' | 'repos'>,
    readonly backup: KiBackup,
    readonly deps: BackupDeps,
  ) {
    this.stateFile = join(settings.stateDir, `${claudeProjectKey(projectRoot)}.sicherung.json`);
    this.branch = settings.repos.find(r => r.path === projectRoot)?.mainBranch ?? 'main';
  }

  private last(): Date | null {
    try {
      const at = new Date(JSON.parse(readFileSync(this.stateFile, 'utf8')).last);
      return Number.isNaN(at.getTime()) ? null : at;
    } catch { return null; }
  }

  private markDone(at: Date): void {
    mkdirSync(this.settings.stateDir, { recursive: true });
    writeFileSync(this.stateFile, JSON.stringify({ last: at.toISOString() }));
  }

  /** Called on every pass; does something only when a backup is due. Never throws. */
  async tick(): Promise<void> {
    const now = this.deps.now();
    if (now.getTime() < this.notBefore || !backupDue(now, this.last(), this.backup.hour, this.backup.minute)) return;
    try {
      await this.run(now);
      this.markDone(now);
      this.lastProblem = '';
    } catch (e) {
      this.notBefore = now.getTime() + RETRY_MS;
      const problem = (e as Error).message;
      if (problem !== this.lastProblem) this.deps.log(`Sicherung der Tickets nicht möglich, neuer Versuch alle 10 Minuten: ${problem}`);
      this.lastProblem = problem;
    }
  }

  private raw(args: string[], env: Record<string, string> = {}): Promise<GitResult> {
    return this.deps.git(args, this.projectRoot, { GIT_TERMINAL_PROMPT: '0', ...env });
  }

  private async git(args: string[], env?: Record<string, string>): Promise<string> {
    const r = await this.raw(args, env);
    if (r.status !== 0) {
      const lines = (r.stderr || r.stdout).trim().split('\n');
      const why = lines.find(l => /^(error|fatal|remote: error)|rejected/.test(l.trim())) ?? lines[0];
      throw new Error(`git ${args.find(a => /^[a-z]+(-[a-z]+)*$/.test(a)) ?? ''}: ${why}`);
    }
    return r.stdout;
  }

  /**
   * 📖 Git asks this helper for the AI account's token; only the path of the file is in the
   * environment, the token never in an argument, address or message. The empty first
   * entry switches off the user's own helpers (keychain), so nothing goes under their account.
   */
  private remoteGit(args: string[]): Promise<string> {
    const helper = '!f() { [ "$1" = get ] || exit 0; echo username=x-access-token; printf "password=%s\\n" "$(tr -d "[:space:]" < "$KANDOWN_TOKEN_FILE")"; }; f';
    return this.git(
      ['-c', 'credential.helper=', '-c', `credential.helper=${helper}`, '-c', 'http.postBuffer=157286400', ...args],
      { KANDOWN_TOKEN_FILE: this.backup.tokenFile },
    );
  }

  /** Moves the local main branch onto a pushed backup; the files in the folder stay, only their index entries follow. */
  private async adopt(commit: string, head: string): Promise<void> {
    const paths = (await this.git(['diff', '--name-only', '--no-renames', '-z', head, commit])).split('\0').filter(Boolean);
    await this.git(['update-ref', '-m', 'kandown ki: Sicherung', `refs/heads/${this.branch}`, commit, head]);
    const dir = mkdtempSync(join(tmpdir(), 'ki-sicherung-'));
    try {
      const list = join(dir, 'pfade');
      writeFileSync(list, paths.join('\0'));
      await this.git(['--literal-pathspecs', 'reset', '-q', `--pathspec-from-file=${list}`, '--pathspec-file-nul', commit]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  /** Brings the local main branch to the state of GitHub, only forward. Returns its commit. */
  private async syncWithRemote(remote: string, remoteBranch: string): Promise<string> {
    await this.remoteGit(['fetch', '-q', remote, `+refs/heads/${remoteBranch}:refs/remotes/${remote}/${remoteBranch}`]);
    const upstream = (await this.git(['rev-parse', `refs/remotes/${remote}/${remoteBranch}`])).trim();
    const head = (await this.git(['rev-parse', 'HEAD'])).trim();
    if ((await this.raw(['merge-base', '--is-ancestor', upstream, head])).status === 0) return head;
    // 📖 The script was ended between the upload and moving the local branch: finish that.
    const [parent, subject] = (await this.git(['log', '-1', '--format=%P%n%s', upstream])).trim().split('\n');
    if (parent === head && subject === BACKUP_MESSAGE) await this.adopt(upstream, head);
    else await this.git(['merge', '-q', '--ff-only', upstream]);
    return upstream;
  }

  /** Files of `tasks` and `.kandown` that differ from `head` in the backup's own index. */
  private async changed(head: string, env: Record<string, string>): Promise<string[]> {
    return (await this.git(['diff', '--cached', '--name-only', '--no-renames', '-z', head, '--', ...BACKUP_PATHS], env)).split('\0').filter(Boolean);
  }

  private async run(now: Date): Promise<void> {
    if (!existsSync(this.backup.tokenFile)) throw new Error('Datei mit dem Token des KI-Kontos nicht gefunden (ki.json "sicherung", "tokenDatei")');
    if ((await this.git(['rev-parse', '--show-prefix'])).trim()) throw new Error('der Projektordner ist nicht der oberste Ordner des Repos');
    const current = (await this.raw(['symbolic-ref', '--short', '-q', 'HEAD'])).stdout.trim();
    if (current !== this.branch) throw new Error(`im Projektordner ist nicht ${this.branch} ausgecheckt`);
    if ((await this.raw(['rev-parse', '-q', '--verify', 'MERGE_HEAD'])).status === 0) throw new Error('im Projektordner ist ein Zusammenführen nicht abgeschlossen');
    const remote = (await this.raw(['config', `branch.${this.branch}.remote`])).stdout.trim();
    const remoteBranch = (await this.raw(['config', `branch.${this.branch}.merge`])).stdout.trim().replace(/^refs\/heads\//, '');
    if (!remote || !remoteBranch) throw new Error(`${this.branch} hat keinen Zweig auf GitHub zugeordnet`);
    const head = await this.syncWithRemote(remote, remoteBranch);

    // 📖 Without the state file (or ended right after the upload) the history still knows today's backup.
    const latest = (await this.git(['log', '-1', '--format=%cI', '--fixed-strings', `--grep=${BACKUP_MESSAGE}`, head])).trim();
    if (latest && !backupDue(now, new Date(latest), this.backup.hour, this.backup.minute)) return;

    const dir = mkdtempSync(join(tmpdir(), 'ki-sicherung-'));
    try {
      const env = { GIT_INDEX_FILE: join(dir, 'index') };
      const skip = this.backup.skip.map(path => `:(exclude,literal)${path}`);
      const addAll = () => this.git(['add', '-A', '--', ...BACKUP_PATHS, ...skip], env);
      await this.git(['read-tree', head], env);
      await addAll();
      let shortened = 0;
      for (const path of await this.changed(head, env)) {
        const file = join(this.projectRoot, path);
        if (!path.startsWith('tasks/') || !path.endsWith('.md') || !existsSync(file)) continue;
        if (this.deps.rewriteTicket(file, text => shortenHome(text, this.deps.home))) shortened++;
      }
      if (shortened) await addAll();

      const changed = await this.changed(head, env);
      const needle = this.deps.lastName.toLowerCase();
      // 📖 `-a`: the name can also be inside a picture's or PDF's data. Exit 1 = no hit.
      const grep = await this.raw(['grep', '--cached', '-l', '-z', '-i', '-a', '-F', '-e', this.deps.lastName, '--', ...BACKUP_PATHS], { ...env, LC_ALL: 'C' });
      if (grep.status !== 0 && grep.status !== 1) throw new Error('Suche nach dem Nachnamen fehlgeschlagen');
      const hits = new Set(grep.stdout.split('\0').filter(Boolean));
      const left = changed.filter(path => hits.has(path) || path.toLowerCase().includes(needle));
      if (left.length) {
        const list = join(dir, 'pfade');
        writeFileSync(list, left.join('\0'));
        await this.git(['--literal-pathspecs', 'reset', '-q', `--pathspec-from-file=${list}`, '--pathspec-file-nul', head], env);
        this.deps.log(`Sicherung: ausgelassen, weil dein Nachname darin steht: ${left.map(path => basename(path)).join(', ')}`);
      }

      const count = changed.length - left.length;
      if (count === 0) {
        this.deps.log('Sicherung der Tickets: nichts geändert, kein Commit');
        return;
      }
      const tree = (await this.git(['write-tree'], env)).trim();
      const { name, email } = this.backup;
      const commit = (await this.git(['commit-tree', tree, '-p', head, '-m', BACKUP_MESSAGE], {
        GIT_AUTHOR_NAME: name, GIT_AUTHOR_EMAIL: email, GIT_COMMITTER_NAME: name, GIT_COMMITTER_EMAIL: email,
      })).trim();
      await this.remoteGit(['push', '-q', remote, `${commit}:refs/heads/${remoteBranch}`]);
      await this.adopt(commit, head);
      this.deps.log(`Tickets gesichert: ${count} ${count === 1 ? 'Datei' : 'Dateien'}, Commit ${commit.slice(0, 7)} auf ${this.branch}, hochgeladen`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
}
