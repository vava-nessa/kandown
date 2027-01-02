#!/usr/bin/env node
/**
 * @file Generated files and version number: only on the main branch (t137)
 * @description Keeps build output and the version number out of ticket branches
 * and creates both on the main branch after a merge. Ticket branches that each
 * carried their own `bin/*.js` and version conflicted in every pull request.
 *
 * 📖 The list of files is `.githooks/generated-files` (one path per line). The
 * script `kandown ki` reads the same list to drop build output in a ticket folder.
 * The version number is a line inside `package.json` and `package-lock.json`,
 * so only that line is handled; dependencies and scripts there are real code.
 *
 * 📖 `.mjs`, because node refuses to start a `.js` file while `package.json`
 * holds conflict markers, and `take` is needed exactly then.
 *
 * Usage:
 *   node scripts/generated-files.mjs unstage      pre-commit hook on ticket branches
 *   node scripts/generated-files.mjs take <ref>   ticket branch: use the state of <ref> (the main branch)
 *   node scripts/generated-files.mjs release      main branch after a merge: version + 1, build, stage
 *
 * @functions
 *  → isTicketBranch: true on `t<number>`, also while that branch is being rebased
 *  → setIndex: put generated files and version lines of a commit into the index
 *  → unstage: setIndex from the commit this one builds on
 *  → mergeVersions: solve version conflicts in package.json and the lockfile
 *  → take: setIndex from a ref, also in the working folder, committed outside a merge
 *  → release: next patch version, build, indexes, everything staged
 *
 * @exports (none, CLI entrypoint)
 * @see .githooks/pre-commit
 * @see AGENTS.md, "Ticket branches carry no generated files"
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** 📖 How many `"version"` lines from the top are kandown's own; the lockfile names it twice. */
const VERSION_FILES = { 'package.json': 1, 'package-lock.json': 2 };

function run(command, args, options = {}) {
  return spawnSync(command, args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, ...options });
}
function git(args, options) {
  const result = run('git', args, options);
  if (result.status !== 0) throw new Error(`git ${args[0]}: ${(result.stderr || result.stdout || '').trim()}`);
  return result.stdout;
}
function tryGit(args) {
  const result = run('git', args);
  return result.status === 0 ? result.stdout : null;
}

process.chdir(git(['rev-parse', '--show-toplevel']).trim());
const FILES = readFileSync('.githooks/generated-files', 'utf8').split('\n').map(l => l.trim()).filter(Boolean);

function versionOf(text) {
  return text.match(/^\s*"version": "([^"]*)"/m)?.[1] ?? null;
}
function withVersion(text, version, count) {
  let left = count;
  return text.replace(/^(\s*"version": ")[^"]*(")/gm, (line, a, b) => (left-- > 0 ? a + version + b : line));
}

function isTicketBranch() {
  let name = tryGit(['symbolic-ref', '--short', '-q', 'HEAD'])?.trim();
  if (!name) {
    // 📖 During a rebase HEAD is detached; git keeps the branch name here.
    for (const dir of ['rebase-merge', 'rebase-apply']) {
      const file = git(['rev-parse', '--git-path', `${dir}/head-name`]).trim();
      if (existsSync(file)) name = readFileSync(file, 'utf8').trim().replace('refs/heads/', '');
    }
  }
  return /^t\d+$/.test(name ?? '');
}

function setIndex(ref) {
  for (const file of FILES) {
    const entry = git(['ls-tree', ref, '--', file]).trim().match(/^(\d+) blob ([0-9a-f]+)\t/);
    if (entry) git(['update-index', '--add', '--cacheinfo', `${entry[1]},${entry[2]},${file}`]);
    else git(['update-index', '--force-remove', '--', file]);
  }
  for (const [file, count] of Object.entries(VERSION_FILES)) {
    const base = tryGit(['show', `${ref}:${file}`]);
    const staged = tryGit(['show', `:0:${file}`]);
    const version = base && versionOf(base);
    if (!staged || !version) continue;
    const next = withVersion(staged, version, count);
    if (next === staged) continue;
    const mode = git(['ls-files', '-s', '--', file]).split(' ')[0];
    const blob = git(['hash-object', '-w', '--stdin'], { input: next }).trim();
    git(['update-index', '--cacheinfo', `${mode},${blob},${file}`]);
  }
}

function unstage() {
  // 📖 Merging the main branch into the ticket: its newer generated files belong into the merge commit.
  const merging = tryGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD']);
  const base = merging ? 'MERGE_HEAD' : 'HEAD';
  if (tryGit(['rev-parse', '-q', '--verify', base])) setIndex(base);
}

/**
 * Merges a conflicting package file again with the same version on all sides, so
 * only real conflicts (dependencies, scripts) stay for whoever merges.
 */
function mergeVersions(version) {
  for (const [file, count] of Object.entries(VERSION_FILES)) {
    if (!git(['ls-files', '-u', '--', file])) continue;
    const sides = [2, 1, 3].map(stage => tryGit(['show', `:${stage}:${file}`]));
    if (sides.includes(null)) continue;
    const dir = mkdtempSync(join(tmpdir(), 'kandown-merge-'));
    try {
      const paths = sides.map((text, i) => {
        const path = join(dir, String(i));
        writeFileSync(path, withVersion(text, version, count));
        return path;
      });
      const merged = run('git', ['merge-file', '-p', '-L', 'ticket', '-L', 'base', '-L', 'main', ...paths]);
      // 📖 merge-file exits with the number of conflicts, above 127 with an error.
      if (merged.status === null || merged.status > 127) throw new Error(`git merge-file ${file}: ${merged.stderr}`);
      writeFileSync(file, merged.stdout);
      if (merged.status === 0) git(['add', '--', file]);
      else console.log(`${file}: conflicts left besides the version, solve them by hand.`);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }
}

function take(ref) {
  if (!ref) throw new Error('take needs the main branch, e.g. "take fork/main"');
  if (!isTicketBranch()) throw new Error('take is for ticket branches (t<number>)');
  const merging = tryGit(['rev-parse', '-q', '--verify', 'MERGE_HEAD']);
  if (!merging && run('git', ['diff', '--cached', '--quiet']).status !== 0) {
    throw new Error('there are staged changes, commit them first');
  }
  setIndex(ref);
  const tracked = FILES.filter(file => tryGit(['ls-files', '--error-unmatch', '--', file]) !== null);
  git(['checkout-index', '-f', '--', ...tracked]);
  const version = versionOf(git(['show', `${ref}:package.json`]));
  mergeVersions(version);
  for (const [file, count] of Object.entries(VERSION_FILES)) {
    if (!git(['ls-files', '-u', '--', file]) && existsSync(file)) writeFileSync(file, withVersion(readFileSync(file, 'utf8'), version, count));
  }
  if (merging) console.log(`Generated files of ${ref} staged; they go into the merge commit.`);
  else if (run('git', ['diff', '--cached', '--quiet']).status === 0) console.log(`Generated files are already those of ${ref}.`);
  else {
    // 📖 Without the hook: it would put the files of HEAD back.
    git(['commit', '--no-verify', '-q', '-m', `Generated files and version of ${ref}`]);
    console.log(`Generated files and version of ${ref} committed.`);
  }
}

function release() {
  if (isTicketBranch()) throw new Error('release belongs on the main branch, not on a ticket branch');
  if (git(['status', '--porcelain', '--untracked-files=no']).trim()) throw new Error('uncommitted changes, release needs a clean folder');
  const parts = versionOf(readFileSync('package.json', 'utf8')).match(/^(\d+)\.(\d+)\.(\d+)$/);
  if (!parts) throw new Error('version in package.json is not x.y.z');
  const version = `${parts[1]}.${parts[2]}.${Number(parts[3]) + 1}`;
  for (const [file, count] of Object.entries(VERSION_FILES)) {
    if (existsSync(file)) writeFileSync(file, withVersion(readFileSync(file, 'utf8'), version, count));
  }
  const bin = name => join('node_modules', '.bin', name);
  const steps = [
    [process.execPath, ['scripts/inject-version.js']],
    [bin('tsc'), ['-b']],
    [bin('vite'), ['build']],
    [bin('tsup'), []],
    [process.execPath, ['scripts/build-codemap.js']],
    [process.execPath, ['scripts/build-changelog.js']],
  ];
  for (const [command, args] of steps) {
    const result = run(command, args, { stdio: 'inherit' });
    if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed${result.error ? `: ${result.error.message}` : ''}`);
  }
  git(['add', '--', ...FILES, ...Object.keys(VERSION_FILES).filter(existsSync)]);
  console.log(`Version ${version} built and staged. Run the tests, then commit and push.`);
}

const [command, ref] = process.argv.slice(2);
try {
  if (command === 'unstage') { if (isTicketBranch()) unstage(); else process.exitCode = 3; }
  else if (command === 'take') take(ref);
  else if (command === 'release') release();
  else throw new Error('usage: generated-files.mjs unstage | take <ref> | release');
} catch (error) {
  console.error(`generated-files: ${error.message}`);
  process.exitCode = 1;
}
