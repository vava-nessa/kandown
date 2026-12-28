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
 *  - Done, everything checked and merged: worktree and branch away (t123); archived or back in Backlog: only the worktree (Q.9 A).
 * Writes nothing into tickets.
 *
 * @exports Folders
 */

import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { BACKUP_PATHS, reposForElements, type KiRepo, type KiSettings } from './settings.js';
import { claudeProjectKey, type KiDeps, type KiFolder, type KiTask } from './types.js';

export class Folders {
  private readonly logged = new Set<string>();

  constructor(
    readonly projectRoot: string,
    readonly settings: KiSettings,
    readonly deps: Pick<KiDeps, 'git' | 'log'>,
  ) {}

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
        const add = this.deps.git(
          branchExists ? ['worktree', 'add', path, task.id] : ['worktree', 'add', '-b', task.id, path, repo.mainBranch],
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
   * t123 Q.1, Q.2 D: the ticket is through. In the terminal column, every DOD and
   * question checked, and its branch (where there is one) is in the main branch.
   * Only then its folders, its branch and its files in the VM may go.
   */
  isFinished(task: KiTask, roleOf: (column: string) => string | undefined): boolean {
    if (roleOf(task.status) !== 'terminal' || (task.checklist?.open ?? 0) > 0) return false;
    return this.settings.repos.every(repo => this.branchState(repo, task.id) !== 'open');
  }

  private branchState(repo: KiRepo, id: string): 'none' | 'merged' | 'open' {
    const ref = `refs/heads/${id}`;
    if (this.deps.git(['rev-parse', '--verify', '--quiet', ref], repo.path).status !== 0) return 'none';
    // 📖 The upstream counts too: the local main branch may wait behind changed files of the user.
    return [repo.mainBranch, `${repo.mainBranch}@{upstream}`]
      .some(main => this.deps.git(['merge-base', '--is-ancestor', ref, main], repo.path).status === 0) ? 'merged' : 'open';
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
    const ignore = this.deps.git(['show', `${repo.mainBranch}:.gitignore`], repo.path);
    const file = join(this.settings.stateDir, `ignoriert-${repo.key}`);
    mkdirSync(this.settings.stateDir, { recursive: true });
    writeFileSync(file, `${ignore.status === 0 ? ignore.stdout : ''}\n.DS_Store\n.vm-austausch/\n`);
    const status = this.deps.git(['-c', `core.excludesFile=${file}`, 'status', '--porcelain', '--untracked-files=all'], path);
    // 📖 Fail closed: without an answer from git nothing is deleted.
    if (status.status !== 0) return ['(git status antwortet nicht)'];
    return status.stdout.split('\n').filter(Boolean).map(line => line.slice(3));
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
   * t123: a finished ticket (isFinished) loses folder and branch; archived (Q.9 A)
   * or back in Backlog only the folder, and only when git finds nothing in it.
   */
  cleanup(tasks: KiTask[], roleOf: (column: string) => string | undefined): void {
    for (const repo of this.settings.repos) {
      const listed = this.deps.git(['for-each-ref', '--format=%(refname:short)', 'refs/heads/'], repo.path);
      const branches = new Set(listed.stdout.split('\n'));
      for (const task of tasks) {
        const path = this.worktreePath(repo, task.id);
        const folder = existsSync(path);
        if (!folder && !branches.has(task.id)) continue;
        const role = roleOf(task.status);
        if (role !== 'terminal' && role !== 'backlog' && !task.archived) continue;
        const finished = this.isFinished(task, roleOf);
        if (!finished && role === 'terminal' && !task.archived) {
          this.logOnce(`${task.id}: ${folder ? `Ordner ${path}` : `Zweig ${task.id} in ${repo.key}`} bleibt (${(task.checklist?.open ?? 0) > 0 ? 'DODs oder Fragen offen' : 'Zweig noch nicht im Hauptzweig'})`);
          continue;
        }
        if (folder) {
          if (this.holdsScript(path)) {
            this.logOnce(`${task.id}: Ordner ${path} bleibt, das Skript läuft gerade aus diesem Ordner (nach einem Neustart aus dem Hauptordner wird er gelöscht)`);
            continue;
          }
          if (this.isWorktree(path)) this.dropGenerated(path);
          const lost = finished && this.isWorktree(path) ? this.uncommitted(repo, path) : [];
          if (lost.length) {
            this.logOnce(`${task.id}: Ordner ${path} bleibt, nicht committet: ${lost.slice(0, 3).join(', ')}${lost.length > 3 ? ` und ${lost.length - 3} weitere` : ''}`);
            continue;
          }
          if (!this.removeFolder(repo, path, finished)) {
            this.logOnce(`${task.id}: Ordner ${path} nicht gelöscht (nicht committete Änderungen?)`);
            continue;
          }
          this.deps.log(`${task.id}: Ordner ${path} gelöscht`);
        }
        if (finished && branches.has(task.id)) {
          // 📖 -D: `-d` compares with the branch's own upstream or HEAD, not with the main branch; branchState did.
          const branch = this.deps.git(['branch', '-D', task.id], repo.path);
          if (branch.status === 0) this.deps.log(`${task.id}: Zweig ${task.id} in ${repo.key} gelöscht`);
          else this.logOnce(`${task.id}: Zweig ${task.id} in ${repo.key} nicht gelöscht: ${(branch.stderr || branch.stdout).trim().split('\n')[0]}`);
        }
      }
    }
  }
}
