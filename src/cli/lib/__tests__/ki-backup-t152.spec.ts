/**
 * @file Daily backup of `kandown ki` (t152)
 * @description Real git with a bare repo as "GitHub": hour and catching up, only
 * `tasks` and `.kandown`, the user's staged files, last name, refused upload,
 * and what follows for ticket branches and the merge of PRs.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BACKUP_MESSAGE, backupDue, DailyBackup, realBackupDeps, shortenHome, type BackupDeps } from '../ki/backup';
import { rewriteTicketText } from '../ki/board';
import { KiRunner } from '../ki/control';
import { Folders } from '../ki/folders';
import { loadKiSettings } from '../ki/settings';
import type { KiTask } from '../ki/types';

const HOME = '/Users/evamustermann';
const SKIP = 'tasks/attachments/Settings · Ruleset · kandown.html';
let root: string;
let board: string;
let hub: string;
let now: Date;
let log: string[];

function git(args: string[], cwd = board) {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
  return { status: r.status, stdout: r.stdout, stderr: r.stderr };
}
const out = (args: string[], cwd = board) => git(args, cwd).stdout.trim();
const files = (ref = 'HEAD', cwd = board) => out(['-c', 'core.quotePath=false', 'show', '--format=', '--name-only', ref], cwd).split('\n').filter(Boolean).sort();
const backups = (cwd = board, ref = 'main') => Number(out(['rev-list', '--count', '--fixed-strings', `--grep=${BACKUP_MESSAGE}`, ref], cwd));
const write = (path: string, text: string) => writeFileSync(join(board, path), text);
const settings = () => loadKiSettings(join(board, '.kandown'), root);

function backup(extra: Partial<BackupDeps> = {}): DailyBackup {
  const s = settings();
  return new DailyBackup(board, s, s.backup!, {
    ...realBackupDeps(() => now, m => log.push(m), rewriteTicketText), home: HOME, lastName: 'Mustermann', ...extra,
  });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ki-t152-'));
  board = join(root, 'projekt');
  hub = join(root, 'github.git');
  log = [];
  now = new Date();
  now.setHours(10, 15, 0, 0);
  mkdirSync(join(board, 'tasks', 'attachments'), { recursive: true });
  mkdirSync(join(board, '.kandown'));
  writeFileSync(join(root, 'token.txt'), 'geheim\n');
  write('.kandown/ki.json', JSON.stringify({
    worktreeRoot: join(root, 'ki'),
    repos: [{ key: 'app', path: '.', mainBranch: 'main', elements: '*' }],
    sicherung: { uhrzeit: '09:00', name: 'bot', email: 'bot@example.com', tokenDatei: '~/token.txt', auslassen: [SKIP] },
  }));
  write('tasks/t1.md', 'eins\n');
  write('app.txt', 'eins\n');
  write('other.txt', 'eins\n');
  git(['init', '-q', '--bare', '-b', 'main', hub], root);
  git(['init', '-q', '-b', 'main']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'start']);
  git(['remote', 'add', 'github', hub]);
  git(['push', '-q', '-u', 'github', 'main']);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('when', () => {
  const at = (day: number, h: number, m = 0) => new Date(2026, 11, day, h, m);
  it('9:00 or the next start after it, at most once a day', () => {
    expect(backupDue(at(28, 10, 15), null, 9, 0)).toBe(true);
    expect(backupDue(at(28, 18), at(28, 10, 15), 9, 0)).toBe(false);
    expect(backupDue(at(29, 8, 59), at(28, 10, 15), 9, 0)).toBe(false);
    expect(backupDue(at(29, 9), at(28, 10, 15), 9, 0)).toBe(true);
    // Missed on the 28th, made up for on the 29th at 8:00: that is the one of the 29th.
    expect(backupDue(at(29, 8), at(27, 9), 9, 0)).toBe(true);
    expect(backupDue(at(29, 9), at(29, 8), 9, 0)).toBe(false);
    expect(backupDue(at(30, 9), at(29, 8), 9, 0)).toBe(true);
  });

  it('settings: hour, account and file; without an account no backup', () => {
    expect(settings().backup).toEqual({ hour: 9, minute: 0, name: 'bot', email: 'bot@example.com', tokenFile: join(root, 'token.txt'), skip: [SKIP] });
    write('.kandown/ki.json', JSON.stringify({ sicherung: { uhrzeit: '09:00' } }));
    expect(settings().backup).toBeUndefined();
  });

  it('one commit a day, also after a restart and without the state file; the next on the following day', async () => {
    write('tasks/t1.md', 'zwei\n');
    await backup().tick();
    expect(backups()).toBe(1);
    write('tasks/t1.md', 'drei\n');
    await backup().tick();
    rmSync(join(root, 'ki', '.laeufe'), { recursive: true });
    await backup().tick();
    expect(backups()).toBe(1);
    now = new Date(now.getTime() + 24 * 3600_000);
    now.setHours(9, 0, 0, 0);
    await backup().tick();
    expect(backups()).toBe(2);
    expect(out(['rev-parse', 'main'], hub)).toBe(out(['rev-parse', 'main']));
  });

  it('nothing changed: no commit, also not later on the same day', async () => {
    const before = out(['rev-parse', 'HEAD']);
    const b = backup();
    await b.tick();
    write('tasks/t1.md', 'zwei\n');
    await b.tick();
    expect(out(['rev-parse', 'HEAD'])).toBe(before);
    expect(log).toEqual(['Sicherung der Tickets: nichts geändert, kein Commit']);
  });
});

describe('what', () => {
  it('only tasks and .kandown, under the AI account; everything else stays as it is', async () => {
    write('tasks/t1.md', 'zwei\n');
    write('tasks/t2.md', 'neu\n');
    write('tasks/attachments/bild.png', 'png');
    write(SKIP, 'authenticity_token');
    write('.kandown/kandown.json', '{}');
    write('app.txt', 'geändert\n');
    write('other.txt', 'vorgemerkt\n');
    write('neu.txt', 'neu\n');
    git(['add', 'other.txt', 'tasks/t1.md']);
    await backup().tick();
    expect(files()).toEqual(['.kandown/kandown.json', 'tasks/attachments/bild.png', 'tasks/t1.md', 'tasks/t2.md']);
    expect(out(['log', '-1', '--format=%an|%ae|%cn|%s'])).toBe(`bot|bot@example.com|bot|${BACKUP_MESSAGE}`);
    expect(git(['-c', 'core.quotePath=false', 'status', '--short']).stdout).toBe(` M app.txt\nM  other.txt\n?? neu.txt\n?? "${SKIP}"\n`);
    expect(readFileSync(join(board, 'other.txt'), 'utf8')).toBe('vorgemerkt\n');
    expect(log.join()).not.toContain('geheim');
  });

  it('commits a deleted ticket and leaves out ignored files', async () => {
    write('.kandown/.gitignore', 'daemon.json\n');
    write('.kandown/daemon.json', '{}');
    rmSync(join(board, 'tasks/t1.md'));
    await backup().tick();
    expect(files()).toEqual(['.kandown/.gitignore', 'tasks/t1.md']);
  });

  it('last name (Q.3 A): the path is shortened, any other place leaves the file out', async () => {
    write('tasks/t2.md', `Meldung: ${HOME}/Entwicklung/ki und ${HOME}2/x\n`.replace(`${HOME}2/x`, '/Users/eva/x'));
    write('tasks/t3.md', `${HOME}/a, Projekt von MUSTERMANN\n`);
    write('tasks/attachments/a.pdf', '\0\x01Mustermann\0');
    await backup().tick();
    expect(files()).toEqual(['tasks/t2.md']);
    expect(readFileSync(join(board, 'tasks/t2.md'), 'utf8')).toBe('Meldung: ~/Entwicklung/ki und /Users/eva/x\n');
    expect(log[0]).toContain('ausgelassen');
    expect(log[0]).toContain('a.pdf, t3.md');
    expect(git(['status', '--short']).stdout).toBe('?? tasks/attachments/\n?? tasks/t3.md\n');
  });

  it('shortens only the home folder itself', () => {
    expect(shortenHome('/Users/eva/x /Users/eva. /Users/evamaria/x /Users/eva.old', '/Users/eva')).toBe('~/x ~. /Users/evamaria/x /Users/eva.old');
  });
});

describe('upload and what follows', () => {
  function mergeOnGitHub(file: string) {
    const other = join(root, 'other');
    git(['clone', '-q', hub, other], root);
    writeFileSync(join(other, file), 'von GitHub\n');
    git(['add', '-A'], other);
    git(['commit', '-q', '-m', 'PR'], other);
    git(['push', '-q', 'origin', 'HEAD:main'], other);
  }

  it('GitHub is ahead: first moves the main branch forward', async () => {
    mergeOnGitHub('pr.txt');
    write('tasks/t1.md', 'zwei\n');
    await backup().tick();
    expect(existsSync(join(board, 'pr.txt'))).toBe(true);
    expect(backups(hub)).toBe(1);
    expect(git(['status', '--short']).stdout).toBe('');
  });

  it('refused upload: no local commit, said once, later made up for', async () => {
    write('tasks/t1.md', 'zwei\n');
    const before = out(['rev-parse', 'HEAD']);
    const real = realBackupDeps(() => now, () => {}, rewriteTicketText);
    let offline = true;
    const b = backup({ git: async (args, cwd, env) => offline && args.includes('push') ? { status: 1, stdout: '', stderr: 'fatal: offline' } : real.git(args, cwd, env) });
    await b.tick();
    expect(out(['rev-parse', 'HEAD'])).toBe(before);
    expect(git(['status', '--short']).stdout).toBe(' M tasks/t1.md\n');
    now = new Date(now.getTime() + 11 * 60_000);
    await b.tick();
    expect(log).toHaveLength(1);
    expect(log[0]).toContain('git push: fatal: offline');
    offline = false;
    await b.tick();
    expect(backups()).toBe(0);
    now = new Date(now.getTime() + 11 * 60_000);
    await b.tick();
    expect(backups(hub)).toBe(1);
  });

  it('ended right after the upload: the next start only moves the local branch', async () => {
    write('tasks/t1.md', 'zwei\n');
    write('tasks/t2.md', 'neu\n');
    const real = realBackupDeps(() => now, () => {}, rewriteTicketText);
    await backup({ git: async (args, cwd, env) => args.includes('update-ref') ? { status: 1, stdout: '', stderr: 'aus' } : real.git(args, cwd, env) }).tick();
    expect(backups(hub)).toBe(1);
    expect(backups()).toBe(0);
    await backup().tick();
    expect(backups()).toBe(1);
    expect(backups(hub)).toBe(1);
    expect(git(['status', '--short']).stdout).toBe('');
  });

  it('another branch is checked out: nothing is committed', async () => {
    write('tasks/t1.md', 'zwei\n');
    git(['checkout', '-q', '-b', 'eigener']);
    await backup().tick();
    expect(backups(board, 'eigener')).toBe(0);
    expect(log[0]).toContain('nicht main ausgecheckt');
  });

  it('a ticket branch in a PR is not rewritten by a backup, but by code on main; the merged PR is moved forward', async () => {
    const s = settings();
    const folders = new Folders(board, s, { git: (args, cwd) => git(args, cwd), log: () => {} });
    const task: KiTask = { id: 't1', status: 'In Progress', archived: false, elements: [] };
    const [{ path }] = folders.prepareWorktrees(task);
    writeFileSync(join(path, 'neu.txt'), 'neu\n');
    git(['add', '-A'], path);
    git(['commit', '-q', '-m', 't1'], path);
    const pushed = out(['rev-parse', 'HEAD'], path);

    write('tasks/t1.md', 'zwei\n');
    await backup().tick();
    expect(folders.prepareWorktrees(task)[0].conflict).toBe(false);
    expect(out(['rev-parse', 'HEAD'], path)).toBe(pushed);

    // The merge run: trial merge, merge on GitHub, fetch; the user's board has gone on meanwhile.
    expect(git(['merge', '-q', '--no-edit', 'main'], path).status).toBe(0);
    expect(git(['push', '-q', 'github', 'HEAD:main'], path).status).toBe(0);
    write('tasks/t1.md', 'drei\n');
    expect(folders.updateMain(task)).toEqual([]);
    expect(existsSync(join(board, 'neu.txt'))).toBe(true);
    expect(readFileSync(join(board, 'tasks/t1.md'), 'utf8')).toBe('drei\n');

    const [second] = folders.prepareWorktrees({ ...task, id: 't2' });
    writeFileSync(join(second.path, 'zwei.txt'), 'zwei\n');
    git(['add', '-A'], second.path);
    git(['commit', '-q', '-m', 't2'], second.path);
    const old = out(['rev-parse', 'HEAD'], second.path);
    write('app.txt', 'zwei\n');
    git(['commit', '-q', '-m', 'code', 'app.txt']);
    folders.prepareWorktrees({ ...task, id: 't2' });
    expect(out(['rev-parse', 'HEAD'], second.path)).not.toBe(old);
  });

  it('the script runs it on its own while it waits for work', async () => {
    write('tasks/t1.md', 'zwei\n');
    let passes = 0;
    const runner = new KiRunner(join(board, '.kandown'), 'auto', settings(), {
      now: () => now, sleep: async () => { passes++; }, spawnClaude: () => { throw new Error('no run expected'); },
      git: (args, cwd) => git(args, cwd), isClaudeAlive: () => false, newSessionId: () => 's', log: () => {},
    }, undefined, backup());
    await runner.run(() => passes >= 3);
    expect(passes).toBe(3);
    expect(backups(hub)).toBe(1);
  });
});
