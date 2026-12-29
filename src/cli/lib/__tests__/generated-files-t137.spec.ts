/**
 * @file Generated files and version number only on the main branch (t137)
 * @description Real git, the real pre-commit hook and the real
 * scripts/generated-files.mjs in a small repo; only tsc, vite and tsup are
 * replaced. Plus the ticket folder of `kandown ki` and the text of its runs.
 */

import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Folders } from '../ki/folders';
import { buildPrompt } from '../ki/run';
import type { KiSettings } from '../ki/settings';
import type { KiTask } from '../ki/types';

const BUILT = ['bin/kandown.js', 'bin/tui.js', 'src/lib/version.ts', 'CODEMAP.md', 'CODEMAP.json', 'CHANGELOG.md'];

let root: string;
let repo: string;

function sh(command: string, args: string[], cwd = repo) {
  return spawnSync(command, args, { cwd, encoding: 'utf8' });
}
function git(...args: string[]): string {
  const r = sh('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args]);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}${r.stdout}`);
  return r.stdout.trim();
}
/** `take` commits by itself, so the identity comes from the environment. */
function script(...args: string[]) {
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  return spawnSync(process.execPath, ['scripts/generated-files.mjs', ...args], { cwd: repo, encoding: 'utf8', env });
}
function put(file: string, text: string) {
  mkdirSync(join(repo, file, '..'), { recursive: true });
  writeFileSync(join(repo, file), text);
}
function read(file: string): string {
  return readFileSync(join(repo, file), 'utf8');
}
function pkg(version: string, extra = ''): string {
  return `{\n  "name": "k",\n  "type": "module",\n  "version": "${version}"${extra}\n}\n`;
}
function lock(version: string): string {
  return `{\n  "version": "${version}",\n  "packages": {\n    "": {\n      "version": "${version}"\n    },\n    "node_modules/x": {\n      "version": "0.3.2"\n    }\n  }\n}\n`;
}
/** What a build leaves behind. */
function build(mark: string, version: string) {
  for (const file of BUILT) put(file, `${mark}\n`);
  put('package.json', pkg(version));
  put('package-lock.json', lock(version));
}
function changed(range: string): string[] {
  return git('diff', '--name-only', range).split('\n').filter(Boolean);
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'gen-t137-'));
  repo = join(root, 'repo');
  mkdirSync(repo);
  git('init', '-q', '-b', 'main');
  for (const file of ['.githooks/pre-commit', '.githooks/generated-files', 'scripts/generated-files.mjs', 'scripts/build-codemap.js', 'scripts/build-changelog.js', 'scripts/inject-version.js']) {
    cpSync(join(process.cwd(), file), join(repo, file));
  }
  chmodSync(join(repo, '.githooks/pre-commit'), 0o755);
  put('.gitignore', 'node_modules\n');
  put('changelogs/v0.1.0.md', '# 0.1.0 - 2026-01-01 - "Start"\n\n- x\n');
  put('src/a.ts', '/**\n * @file A\n * @description The file a.\n */\n');
  build('alt', '0.1.0');
  git('add', '.');
  git('commit', '-q', '-m', 'start');
  git('config', 'core.hooksPath', '.githooks');
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('pre-commit hook', () => {
  it('ticket branch: only real code gets into the commit, the build stays usable', () => {
    git('checkout', '-q', '-b', 't5');
    build('gebaut', '0.1.1');
    put('package.json', pkg('0.1.1', ',\n  "license": "MIT"'));
    put('src/a.ts', '// neu\n');
    git('add', '-A');
    git('commit', '-q', '-m', 't5');
    expect(changed('main...t5')).toEqual(['package.json', 'src/a.ts']);
    expect(git('show', 'HEAD:package.json')).toBe(pkg('0.1.0', ',\n  "license": "MIT"').trim());
    expect(read('bin/kandown.js')).toBe('gebaut\n');
  });

  it('ticket branch: also with commit -a', () => {
    git('checkout', '-q', '-b', 't5');
    build('gebaut', '0.1.1');
    put('src/a.ts', '// neu\n');
    git('commit', '-q', '-a', '-m', 't5');
    expect(changed('main...t5')).toEqual(['src/a.ts']);
  });

  it('merge of main with a conflict: the newer generated files of main come along', () => {
    git('checkout', '-q', '-b', 't5');
    put('src/a.ts', '// t5\n');
    git('commit', '-q', '-a', '-m', 't5');
    git('checkout', '-q', 'main');
    build('main', '0.1.1');
    put('src/a.ts', '// main\n');
    git('commit', '-q', '--no-verify', '-a', '-m', 'main');
    git('checkout', '-q', 't5');
    expect(() => git('merge', 'main')).toThrow();
    put('src/a.ts', '// beide\n');
    git('add', 'src/a.ts');
    git('commit', '-q', '-m', 'merge');
    expect(changed('main...t5')).toEqual(['src/a.ts']);
    expect(git('show', 'HEAD:bin/tui.js')).toBe('main');
    expect(git('show', 'HEAD:package.json')).toContain('0.1.1');
  });

  it('main branch: indexes are regenerated as before', () => {
    put('src/b.ts', '/**\n * @file B\n * @description The file b.\n */\n');
    git('add', 'src/b.ts');
    git('commit', '-q', '-m', 'b');
    expect(git('show', 'HEAD:CODEMAP.md')).toContain('b.ts');
  });
});

describe('take: older ticket branch with generated files', () => {
  beforeEach(() => {
    git('checkout', '-q', '-b', 't5');
    build('t5', '0.1.7');
    put('src/a.ts', '// t5\n');
    git('commit', '-q', '--no-verify', '-a', '-m', 't5');
    git('checkout', '-q', 'main');
    build('main', '0.1.1');
    git('commit', '-q', '--no-verify', '-a', '-m', 'main');
    git('checkout', '-q', 't5');
  });

  it('solves the conflicts of a merge', () => {
    expect(() => git('merge', 'main')).toThrow();
    expect(script('take', 'main').status).toBe(0);
    expect(git('ls-files', '-u')).toBe('');
    git('commit', '-q', '-m', 'merge');
    expect(changed('main...t5')).toEqual(['src/a.ts']);
    expect(read('bin/kandown.js')).toBe('main\n');
  });

  it('without a merge: commits the state of main, the hook does not undo it', () => {
    expect(script('take', 'main')).toMatchObject({ status: 0, stderr: '' });
    expect(changed('main..t5')).toEqual(['src/a.ts']);
    expect(git('status', '--porcelain')).toBe('');
  });
});

describe('release on the main branch', () => {
  function tools(viteExit = 0) {
    for (const [name, body] of [['tsc', ''], ['vite', `exit ${viteExit}`], ['tsup', 'echo neu > bin/kandown.js; echo neu > bin/tui.js']]) {
      put(`node_modules/.bin/${name}`, `#!/bin/sh\n${body}\n`);
      chmodSync(join(repo, 'node_modules/.bin', name), 0o755);
    }
  }

  it('counts the version up, builds and stages all of it, also detached', () => {
    tools();
    git('checkout', '-q', '--detach', 'main');
    expect(script('release')).toMatchObject({ status: 0, stderr: '' });
    expect(git('diff', '--name-only').trim()).toBe('');
    git('commit', '-q', '-m', '0.1.1: t5');
    expect(changed('main..HEAD').sort()).toEqual([...BUILT, 'package.json', 'package-lock.json'].sort());
    expect(read('package.json')).toBe(pkg('0.1.1'));
    expect(read('package-lock.json')).toBe(lock('0.1.1'));
    expect(read('src/lib/version.ts')).toContain('"0.1.1"');
  });

  it('refuses on a ticket branch and with open changes, and reports a broken build', () => {
    tools(1);
    expect(script('release').stderr).toContain('vite build failed');
    expect(script('release').stderr).toContain('uncommitted changes');
    git('checkout', '-q', '-f', '-b', 't5');
    expect(script('release').stderr).toContain('not on a ticket branch');
  });
});

describe('kandown ki', () => {
  const task = (status: string) => ({ id: 't5', status, archived: false, elements: [] }) as unknown as KiTask;
  function folders(): Folders {
    const settings = { worktreeRoot: join(root, 'ki'), stateDir: join(root, 'state'), repos: [{ key: 'k', path: repo, mainBranch: 'main', elements: '*' }], claudeProjectsDir: join(root, 'claude') } as unknown as KiSettings;
    return new Folders(repo, settings, {
      git: (args, cwd) => sh('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], cwd),
      log: () => {},
    } as ConstructorParameters<typeof Folders>[2]);
  }

  it('build output in the ticket folder blocks neither rebase nor clean-up; other changes stay', async () => {
    const f = folders();
    const path = f.prepareWorktrees(task('In Progress'))[0].path;
    writeFileSync(join(path, 'bin/kandown.js'), 'gebaut\n');
    writeFileSync(join(path, 'src/a.ts'), '// offen\n');
    build('main', '0.1.1');
    git('commit', '-q', '--no-verify', '-a', '-m', 'main');
    expect(f.prepareWorktrees(task('In Progress'))[0].conflict).toBe(false);
    expect(readFileSync(join(path, 'bin/kandown.js'), 'utf8')).toBe('main\n');
    expect(readFileSync(join(path, 'src/a.ts'), 'utf8')).toBe('// offen\n');
    expect(git('stash', 'list')).toBe('');

    writeFileSync(join(path, 'bin/kandown.js'), 'gebaut\n');
    await f.cleanup([task('Done')], () => 'terminal', { unchanged: () => true, giveBack: async () => {}, comment: async () => {} });
    expect(existsSync(path)).toBe(true);
    sh('git', ['checkout', '--', 'src/a.ts'], path);
    writeFileSync(join(path, 'bin/kandown.js'), 'gebaut\n');
    await f.cleanup([task('Done')], () => 'terminal', { unchanged: () => true, giveBack: async () => {}, comment: async () => {} });
    expect(existsSync(path)).toBe(false);
  });

  it('the runs know the rule: no generated files on the ticket, release in the merge run', () => {
    const input = { id: 't5', column: 'x', resume: false, folders: [{ key: 'k', path: '/k/k-t5', mainBranch: 'main', conflict: false }] };
    expect(buildPrompt(input)).toContain('nur echten Code committen');
    expect(buildPrompt(input)).not.toContain('generated-files.mjs release');
    const merge = buildPrompt({ ...input, merge: true });
    expect(merge).toContain('generated-files.mjs release');
    expect(merge).toContain('generated-files.mjs take');
    expect(buildPrompt({ ...input, folders: [{ ...input.folders[0], readOnly: true }] })).not.toContain('generated-files');
  });
});
