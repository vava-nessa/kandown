/**
 * @file Arbeitsordner (building block 5 of `kandown ki`, t107)
 * @description
 *  - In Progress: one git worktree per repo of the ticket (Q.2, Q.9 A, Q.16 A),
 *    branch = ticket id, rebased on the main branch before every run.
 *  - Other checked columns: one shared reading folder per repo on the main
 *    branch, reset before every run (Q.19 A).
 *  - The AI's memory of every folder is linked to the project's memory (Q.17 A).
 *  - Review (t127): the ticket's worktree as it was reviewed, without rebase;
 *    after the run the local main branch is moved forward to its upstream.
 *  - Done and merged: worktree and branch away (t123); Done but not merged: back to Todo (t159).
 *  - Archived: what is not merged goes to GitHub, then worktree and branch away (t159).
 *  - Back in Backlog: only the worktree (Q.9 A).
 * Writes nothing into tickets itself (TicketAccess).
 *
 * @exports TicketAccess, Folders
 */

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { Github } from './github.js';
import { BACKUP_PATHS, reposForElements, type KiRepo, type KiSettings } from './settings.js';
import { claudeProjectKey, type KiDeps, type KiFolder, type KiTask } from './types.js';

/** After a failure (offline, upload refused) the next try. */
const RETRY_MS = 10 * 60_000;

/** What the clean-up needs from the board (block 7, the only one that writes tickets). */
export interface TicketAccess {
  /** The ticket is still where it was when the pass began, and no run has it. */
  unchanged(task: KiTask): boolean;
  /** t159: Done without its code in the main branch: comment and back to Todo. */
  giveBack(id: string, missing: string[]): Promise<void>;
  comment(id: string, text: string): Promise<void>;
}

/** Folder and branch of a ticket in one repo. */
interface Place { repo: KiRepo; path: string; folder: boolean; branch: boolean }

export class Folders {
  private readonly logged = new Set<string>();
  private readonly retryAfter = new Map<string, number>();
  private readonly github: Github;
  private cleaning: Promise<void> = Promise.resolve();

  constructor(
    readonly projectRoot: string,
    readonly settings: KiSettings,
    readonly deps: Pick<KiDeps, 'git' | 'log' | 'gitRemote' | 'lastName'>,
  ) {
    this.github = new Github(deps, settings.backup?.tokenFile);
  }

  worktreePath(repo: KiRepo, id: string): string {
    return join(this.settings.worktreeRoot, `${repo.key}-${id}`);
  }

  private gitIdentity(): string[] {
    const args: string[] = [];
    if (this.settings.gitName) args.push('-c', `user.name=${this.settings.gitName}`);
    if (this.settings.gitEmail) args.push('-c', `user.email=${this.settings.gitEmail}`);
    return args;
  }

  /** t107 Q.17 A: the folder's memory points to the project's memory folder. */
  linkMemory(folder: string): void {
    const projects = this.settings.claudeProjectsDir;
    const target = join(projects, claudeProjectKey(this.projectRoot), 'memory');
    const link = join(projects, claudeProjectKey(folder), 'memory');
    if (!existsSync(target)) mkdirSync(target, { recursive: true });
    let stat: ReturnType<typeof lstatSync> | null = null;
    try { stat = lstatSync(link); } catch { stat = null; }
    if (stat?.isSymbolicLink()) return;
    if (stat?.isDirectory()) {
      if (readdirSync(link).length > 0) {
        this.deps.log(`Gedächtnis von ${folder} hat eigene Notizen; nicht verknüpft`);
        return;
      }
      rmdirSync(link);
    }
    mkdirSync(join(projects, claudeProjectKey(folder)), { recursive: true });
    symlinkSync(target, link);
  }

  /**
   * t137: ticket branches do not commit build output, so it lies changed in the
   * folder and would block rebase, merge and the clean-up. A repo that works
   * this way lists the files in `.githooks/generated-files`; only those are reset.
   */
  private dropGenerated(path: string): void {
    const list = join(path, '.githooks', 'generated-files');
    if (!existsSync(list)) return;
    const files = readFileSync(list, 'utf8').split('\n').map(l => l.trim()).filter(Boolean);
    if (!files.length) return;
    const tracked = this.deps.git(['ls-files', '--', ...files], path).stdout.split('\n').filter(Boolean);
    if (tracked.length) this.deps.git(['checkout', 'HEAD', '--', ...tracked], path);
  }

  /**
   * The folders of a run: worktrees in the active column, reading folders elsewhere. Throws when one cannot be created.
   * `slot` is the number of the run among the runs at the same time (t107 Q.31); each has its own reading folder.
   */
  prepare(task: KiTask, active: boolean, slot = 1): KiFolder[] {
    return active ? this.prepareWorktrees(task) : this.prepareReadFolders(task, slot);
  }

  /**
   * t152: true when the main branch has only gone on by tickets and settings (the daily backup).
   * 📖 Then no rebase: it would rewrite commits that are already in an open PR, every day,
   * and the ticket branch does not need these files.
   */
  private onlyBackupsSince(repo: KiRepo, path: string): boolean {
    if (repo.path !== this.projectRoot) return false;
    const diff = this.deps.git(['diff', '--name-only', '--no-renames', '-z', `HEAD...${repo.mainBranch}`], path);
    const files = diff.stdout.split('\0').filter(Boolean);
    return diff.status === 0 && files.length > 0 && files.every(f => BACKUP_PATHS.some(p => f.startsWith(`${p}/`)));
  }

  /**
   * Worktree per repo, created on first use and rebased before every run.
   * 📖 `rebase` false for the merge run (t127): the reviewed and pushed commits stay
   * as they are; a rebase would need a force push onto the open PR.
   */
  prepareWorktrees(task: KiTask, rebase = true): KiFolder[] {
    const out: KiFolder[] = [];
    for (const repo of reposForElements(this.settings.repos, task.elements)) {
      const path = this.worktreePath(repo, task.id);
      if (existsSync(path) && !this.isWorktree(path)) {
        // 📖 t123: half deleted after Done, then the ticket came back (t129, 23.12.2026). Set aside, not deleted: nobody can ask git what is in it.
        const rest = `${path}-rest-${Date.now()}`;
        renameSync(path, rest);
        this.deps.log(`${task.id}: Ordner ${path} war nur noch ein Rest ohne Git, verschoben nach ${rest}`);
        this.deps.git(['worktree', 'prune'], repo.path);
      }
      if (!existsSync(path)) {
        mkdirSync(this.settings.worktreeRoot, { recursive: true });
        const branchExists = this.deps.git(['rev-parse', '--verify', '--quiet', `refs/heads/${task.id}`], repo.path).status === 0;
        // 📖 t159: back from the archive, its branch is only on GitHub.
        const start = branchExists ? null : this.github.openBranch(repo, task.id);
        if (start) this.deps.log(`${task.id}: Zweig ${task.id} in ${repo.key} vom gesicherten Stand auf GitHub geholt`);
        const add = this.deps.git(
          branchExists ? ['worktree', 'add', path, task.id] : ['worktree', 'add', '--no-track', '-b', task.id, path, start ?? repo.mainBranch],
          repo.path,
        );
        if (add.status !== 0) {
          throw new Error(`Ordner ${repo.key}-${task.id} nicht angelegt: ${(add.stderr || add.stdout).trim().split('\n')[0]}`);
        }
        this.deps.log(`${task.id}: Ordner ${path} angelegt (Zweig ${task.id})`);
      }
      this.dropGenerated(path);
      const conflict = rebase && !this.onlyBackupsSince(repo, path)
        && this.deps.git([...this.gitIdentity(), 'rebase', '--autostash', repo.mainBranch], path).status !== 0;
      this.linkMemory(path);
      out.push({ key: repo.key, path, mainBranch: repo.mainBranch, conflict });
    }
    return out;
  }

  /**
   * t107 Q.19 A: one reading folder per repo on the main branch, e.g. ki/beatcut-main; changes are dropped before every run.
   * A second run at the same time reads in ki/beatcut-main-2 and so on (t107 Q.31), so one run never resets the folder of another.
   */
  prepareReadFolders(task: KiTask, slot = 1): KiFolder[] {
    const out: KiFolder[] = [];
    for (const repo of reposForElements(this.settings.repos, task.elements)) {
      const name = slot > 1 ? `${repo.key}-main-${slot}` : `${repo.key}-main`;
      const path = join(this.settings.worktreeRoot, name);
      if (!existsSync(path)) {
        mkdirSync(this.settings.worktreeRoot, { recursive: true });
        const add = this.deps.git(['worktree', 'add', '--detach', path, repo.mainBranch], repo.path);
        if (add.status !== 0) {
          throw new Error(`Lese-Ordner ${name} nicht angelegt: ${(add.stderr || add.stdout).trim().split('\n')[0]}`);
        }
      } else {
        this.deps.git(['reset', '--hard', '-q'], path);
        this.deps.git(['clean', '-fdq'], path);
        this.deps.git(['checkout', '--detach', '--force', '-q', repo.mainBranch], path);
      }
      this.linkMemory(path);
      out.push({ key: repo.key, path, mainBranch: repo.mainBranch, conflict: false, readOnly: true });
    }
    return out;
  }

  /**
   * t127: moves the local main branch of the ticket's repos forward to its
   * upstream, which the merge run has fetched (worktrees share the remote
   * branches, so no network and no token here). 📖 Only forward: own commits or
   * changed files of the user in the way stop git, nothing is overwritten.
   * Returns one line per repo that could not be moved.
   */
  updateMain(task: KiTask): string[] {
    const problems: string[] = [];
    for (const repo of reposForElements(this.settings.repos, task.elements)) {
      const upstream = this.deps.git(['rev-parse', '--abbrev-ref', `${repo.mainBranch}@{upstream}`], repo.path);
      if (upstream.status !== 0) {
        problems.push(`${repo.key}: ${repo.mainBranch} hat keinen Zweig auf GitHub zugeordnet`);
        continue;
      }
      const remote = upstream.stdout.trim();
      if (this.deps.git(['merge-base', '--is-ancestor', remote, repo.mainBranch], repo.path).status === 0) continue;
      const head = this.deps.git(['rev-parse', '--abbrev-ref', 'HEAD'], repo.path).stdout.trim();
      const moved = head === repo.mainBranch
        ? this.deps.git(['merge', '--ff-only', remote], repo.path)
        : this.deps.git(['fetch', '.', `${remote}:${repo.mainBranch}`], repo.path);
      if (moved.status === 0) this.deps.log(`${task.id}: ${repo.mainBranch} in ${repo.path} nachgezogen auf ${remote}`);
      else problems.push(`${repo.key}: ${repo.mainBranch} nicht auf ${remote} nachgezogen: ${(moved.stderr || moved.stdout).trim().split('\n')[0]}`);
    }
    return problems;
  }

  /**
   * Its files in the VM may go: the ticket is in Done or archived and the
   * clean-up on the Mac is through with it, or only waits (t123 Q.1, Q.2 D, t159).
   * 📖 Code is never only in the VM, but as long as it is not safe nothing goes (t159).
   */
  isFinished(task: KiTask, roleOf: (column: string) => string | undefined): boolean {
    const done = roleOf(task.status) === 'terminal' && !task.archived;
    if (!task.archived && (!done || (task.checklist?.open ?? 0) > 0)) return false;
    return this.settings.repos.every(repo => {
      const tip = this.branchTip(repo, task.id);
      if (!tip) return done || !existsSync(this.worktreePath(repo, task.id));
      return done && [repo.mainBranch, `${repo.mainBranch}@{upstream}`]
        .some(main => this.deps.git(['merge-base', '--is-ancestor', tip, main], repo.path).status === 0);
    });
  }

  private branchTip(repo: KiRepo, id: string): string | null {
    const ref = this.deps.git(['rev-parse', '--verify', '--quiet', `refs/heads/${id}`], repo.path);
    return ref.status === 0 ? ref.stdout.trim() : null;
  }

  /** The clean-up runs on every pass: the same message only once per start of the script (t123). */
  private logOnce(message: string): void {
    if (this.logged.has(message)) return;
    this.logged.add(message);
    this.deps.log(message);
  }

  /** False when git no longer knows the folder: its entry under .git/worktrees is gone. */
  private isWorktree(path: string): boolean {
    return existsSync(join(path, '.git')) && this.deps.git(['rev-parse', '--git-dir'], path).status === 0;
  }

  /**
   * t123: the script was started from this ticket folder (28.12.2026: kandown-t152).
   * 📖 Every run starts the VM's go-between from the same program file; with the
   * folder gone, no run gets the VM any more.
   */
  private holdsScript(path: string): boolean {
    try {
      return realpathSync(process.argv[1]).startsWith(realpathSync(path) + sep);
    } catch {
      // 📖 The file is already gone (half deleted folder): the path as it was given still tells.
      return (process.argv[1] ?? '').startsWith(path + sep);
    }
  }

  /**
   * Files that would be lost with the folder. 📖 The main branch's .gitignore
   * decides what is junk (.DS_Store, xcuserdata, log.txt): an old ticket
   * branch may not have one yet, and then git calls all of that a change.
   * .vm-austausch only hands photos from the VM to the Mac; what is to stay is
   * attached to the ticket (Q.1).
   */
  private uncommitted(repo: KiRepo, path: string): string[] {
    const status = this.deps.git([...this.ignoring(repo), 'status', '--porcelain', '--untracked-files=all'], path);
    // 📖 Fail closed: without an answer from git nothing is deleted.
    if (status.status !== 0) throw new Error('git status antwortet nicht');
    return status.stdout.split('\n').filter(Boolean).map(line => line.slice(3));
  }

  private ignoring(repo: KiRepo): string[] {
    const ignore = this.deps.git(['show', `${repo.mainBranch}:.gitignore`], repo.path);
    const file = join(this.settings.stateDir, `ignoriert-${repo.key}`);
    mkdirSync(this.settings.stateDir, { recursive: true });
    writeFileSync(file, `${ignore.status === 0 ? ignore.stdout : ''}\n.DS_Store\n.vm-austausch/\n`);
    return ['-c', `core.excludesFile=${file}`];
  }

  /** t159: the work lying in an archived ticket's folder becomes a commit, so it can be uploaded. */
  private commitRest(repo: KiRepo, path: string, id: string): void {
    const run = (args: string[]): string => {
      const r = this.deps.git(args, path);
      if (r.status !== 0) throw new Error((r.stderr || r.stdout).trim().split('\n')[0]);
      return r.stdout;
    };
    run([...this.ignoring(repo), 'add', '-A']);
    const name = this.deps.lastName;
    if (name) {
      // 📖 As in the daily backup (t152 Q.3): the user's last name never gets into the repo. Exit 1 = no hit.
      const changed = run(['diff', '--cached', '--name-only', '--no-renames', '-z', 'HEAD']).split('\0').filter(Boolean);
      const grep = this.deps.git(['grep', '--cached', '--full-name', '-l', '-z', '-i', '-a', '-F', '-e', name], path);
      const hits = new Set(grep.stdout.split('\0').filter(Boolean));
      const named = changed.filter(file => hits.has(file) || file.toLowerCase().includes(name.toLowerCase()));
      if (named.length || (grep.status !== 0 && grep.status !== 1)) {
        run(['reset', '-q']);
        throw new Error(named.length ? `dein Nachname steht in ${named.slice(0, 3).join(', ')}` : 'Suche nach dem Nachnamen fehlgeschlagen');
      }
    }
    const { backup } = this.settings;
    const identity = backup ? ['-c', `user.name=${backup.name}`, '-c', `user.email=${backup.email}`] : this.gitIdentity();
    // 📖 No hooks: they are for finished work, and a failing one must not keep the folder forever.
    run([...identity, '-c', 'core.hooksPath=/dev/null', 'commit', '-q', '-m', `${id}: Stand beim Archivieren gesichert`]);
  }

  /**
   * Removes a folder. 📖 The Finder writes a new .DS_Store while git deletes; git
   * then stops half way ("Directory not empty") but has already forgotten the
   * worktree, and no later `worktree remove` works. The rest is deleted here.
   */
  private removeFolder(repo: KiRepo, path: string, force: boolean): boolean {
    if (this.isWorktree(path)) {
      const removed = this.deps.git(['worktree', 'remove', ...(force ? ['--force'] : []), path], repo.path);
      if (removed.status === 0) return true;
      if (this.isWorktree(path)) return false;
    } else if (!force) return false;
    try {
      rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      return true;
    } catch { return false; }
  }

  /**
   * t123, t159: tickets in Done and archived ones lose folder and branch on the Mac.
   *  - Done: only with everything in the main branch. Otherwise the ticket goes
   *    back to Todo with a comment, and nothing is deleted.
   *  - Archived: what is not merged is committed and uploaded first. When that
   *    does not work, nothing is deleted.
   *  - Back in Backlog: only the folder, and only when git finds nothing in it (t107 Q.9 A).
   * 📖 One pass at a time: the end of a run and the next pass may ask at the same moment.
   */
  cleanup(tasks: KiTask[], roleOf: (column: string) => string | undefined, tickets: TicketAccess): Promise<void> {
    const pass = this.cleaning.then(() => this.cleanupPass(tasks, roleOf, tickets));
    this.cleaning = pass.catch(() => undefined);
    return pass;
  }

  private async cleanupPass(tasks: KiTask[], roleOf: (column: string) => string | undefined, tickets: TicketAccess): Promise<void> {
    const branches = this.settings.repos.map(repo =>
      new Set(this.deps.git(['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], repo.path).stdout.split('\n')));
    for (const task of tasks) {
      const places = this.settings.repos
        .map((repo, i) => ({ repo, path: this.worktreePath(repo, task.id), branch: branches[i].has(task.id) }))
        .map(p => ({ ...p, folder: existsSync(p.path) }))
        .filter(p => p.folder || p.branch);
      if (!places.length) continue;
      const terminal = roleOf(task.status) === 'terminal';
      if (!task.archived && !terminal) {
        if (roleOf(task.status) === 'backlog') for (const { repo, path, folder } of places) if (folder) this.dropCleanFolder(repo, path, task.id);
        continue;
      }
      if ((this.retryAfter.get(task.id) ?? 0) > Date.now()) continue;
      try {
        if (task.archived) for (const place of places) await this.secure(place, task.id, tickets);
        else {
          const missing: string[] = [];
          for (const place of places) missing.push(...await this.missingInMain(place, task.id));
          if (missing.length) {
            if (tickets.unchanged(task)) await tickets.giveBack(task.id, missing);
            continue;
          }
          if ((task.checklist?.open ?? 0) > 0) {
            this.logOnce(`${task.id}: ${places[0].folder ? `Ordner ${places[0].path}` : `Zweig ${task.id} in ${places[0].repo.key}`} bleibt (DODs oder Fragen offen)`);
            continue;
          }
        }
      } catch (e) {
        this.retryAfter.set(task.id, Date.now() + RETRY_MS);
        this.logOnce(`${task.id}: nichts gelöscht, neuer Versuch alle 10 Minuten: ${(e as Error).message}`);
        continue;
      }
      // 📖 An upload takes a moment: the user may have taken the ticket back meanwhile.
      if (!tickets.unchanged(task)) continue;
      for (const { repo, path, folder, branch } of places) {
        if (folder) {
          if (this.holdsScript(path)) {
            this.logOnce(`${task.id}: Ordner ${path} bleibt, das Skript läuft gerade aus diesem Ordner (nach einem Neustart aus dem Hauptordner wird er gelöscht)`);
            continue;
          }
          if (!this.removeFolder(repo, path, true)) {
            this.logOnce(`${task.id}: Ordner ${path} nicht gelöscht`);
            continue;
          }
          this.deps.log(`${task.id}: Ordner ${path} gelöscht`);
        }
        if (branch) {
          // 📖 -D: `-d` compares with the branch's own upstream or HEAD, not with the main branch; that was checked above.
          const gone = this.deps.git(['branch', '-D', task.id], repo.path);
          if (gone.status === 0) this.deps.log(`${task.id}: Zweig ${task.id} in ${repo.key} gelöscht`);
          else this.logOnce(`${task.id}: Zweig ${task.id} in ${repo.key} nicht gelöscht: ${(gone.stderr || gone.stdout).trim().split('\n')[0]}`);
        }
      }
    }
  }

  /** Backlog: the branch stays, the folder goes when git finds nothing in it. */
  private dropCleanFolder(repo: KiRepo, path: string, id: string): void {
    if (this.holdsScript(path)) {
      this.logOnce(`${id}: Ordner ${path} bleibt, das Skript läuft gerade aus diesem Ordner (nach einem Neustart aus dem Hauptordner wird er gelöscht)`);
      return;
    }
    if (this.isWorktree(path)) this.dropGenerated(path);
    if (this.removeFolder(repo, path, false)) this.deps.log(`${id}: Ordner ${path} gelöscht`);
    else this.logOnce(`${id}: Ordner ${path} nicht gelöscht (nicht committete Änderungen?)`);
  }

  /** The commits a ticket has in a repo: its branch and what its folder is on (differs in a stopped rebase). */
  private tips({ repo, path, folder }: Place, id: string): string[] {
    const tips = [this.branchTip(repo, id)];
    if (folder && this.isWorktree(path)) {
      const head = this.deps.git(['rev-parse', '--verify', 'HEAD'], path);
      if (head.status !== 0) throw new Error(`${path}: Stand nicht lesbar`);
      tips.push(head.stdout.trim());
    }
    return [...new Set(tips.filter((tip): tip is string => !!tip))];
  }

  private uncommittedIn({ repo, path, folder }: Place): string[] {
    // 📖 A folder git no longer knows is one the clean-up deleted half way (t123): it was checked before.
    if (!folder || !this.isWorktree(path)) return [];
    this.dropGenerated(path);
    return this.uncommitted(repo, path);
  }

  /** t159: what a ticket in Done has that the main branch does not, one line each. Throws when GitHub does not answer. */
  private async missingInMain(place: Place, id: string): Promise<string[]> {
    const { repo } = place;
    const missing: string[] = [];
    for (const tip of this.tips(place, id)) {
      const state = await this.github.merged(repo, tip);
      if (state === 'unclear') throw new Error(`GitHub antwortet nicht, unklar, ob der Zweig in ${repo.key} zusammengeführt ist`);
      if (state === 'open') missing.push(`${repo.key}: ${this.deps.git(['log', '-1', '--format=Commit %h „%s“', tip], repo.path).stdout.trim()} fehlt in ${repo.mainBranch}`);
    }
    const files = this.uncommittedIn(place);
    if (files.length) missing.push(`${repo.key}: nicht committet in ${place.path}: ${files.slice(0, 5).join(', ')}${files.length > 5 ? ` und ${files.length - 5} weitere` : ''}`);
    return missing;
  }

  /** t159: afterwards everything an archived ticket has in a repo is in the main branch or on GitHub; otherwise throws. */
  private async secure(place: Place, id: string, tickets: TicketAccess): Promise<void> {
    const { repo, path, folder } = place;
    // 📖 Nobody can ask git what is in such a rest, so it is not deleted unseen.
    if (folder && !this.isWorktree(path)) throw new Error(`Ordner ${path} ist nur noch ein Rest ohne Git, bitte ansehen und selbst löschen`);
    if (this.uncommittedIn(place).length) this.commitRest(repo, path, id);
    for (const tip of this.tips(place, id)) {
      if (await this.github.merged(repo, tip) === 'merged') continue;
      const branch = await this.github.upload(repo, tip, id);
      if (!branch) continue;
      this.deps.log(`${id}: Code in ${repo.key} auf GitHub gesichert (Zweig ${branch})`);
      if (branch !== id) await tickets.comment(id, `Beim Archivieren gesichert: Der letzte Stand liegt auf GitHub im Zweig ${branch} (${repo.key}). Der Zweig ${id} dort hat einen anderen Verlauf und ist unverändert.`);
    }
    // 📖 Changed while uploading: the next pass takes it along.
    if (this.uncommittedIn(place).length) throw new Error(`${path} wird gerade geändert`);
  }
}
