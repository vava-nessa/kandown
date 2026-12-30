/**
 * @file GitHub access of the script `kandown ki` (t152, t159)
 * @description Two questions the clean-up asks before it deletes a ticket's
 * code (folders.ts): is it in the main branch, and if not, is it on GitHub?
 *  - `merged`: also knows code that was merged as one collecting commit
 *    ("squash", t137, t128) or by hand under the number of its pull request
 *    (t132); git alone calls such a branch not merged.
 *  - `upload`: puts a commit on GitHub, never forced.
 * And for the full tests (fulltest.ts, t158): `fetchMain` and `advance` (release candidate).
 * The daily backup (backup.ts) uses the same way to the AI account.
 *
 * 📖 No answer (offline) is its own result: nothing is deleted and no ticket
 * is moved because of a missing connection.
 *
 * @functions
 *  → spawnGit: git as its own process, does not block the script
 *  → withToken: arguments and environment for a git command as the AI account
 * @exports GitResult, AsyncGit, MergeState, Github, spawnGit, withToken
 */

import { spawn } from 'node:child_process';
import type { KiRepo } from './settings.js';
import type { KiDeps } from './types.js';

export interface GitResult { status: number | null; stdout: string; stderr: string }
export type AsyncGit = (args: string[], cwd: string, env: Record<string, string>) => Promise<GitResult>;
/** `unclear` = GitHub did not answer. */
export type MergeState = 'merged' | 'open' | 'unclear';

const GIT_TIMEOUT_MS = 10 * 60_000;

export const spawnGit: AsyncGit = (args, cwd, env) => new Promise(done => {
  const child = spawn('git', args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], timeout: GIT_TIMEOUT_MS });
  let stdout = '';
  let stderr = '';
  child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk; });
  child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk; });
  child.on('error', e => done({ status: null, stdout, stderr: String(e) }));
  child.on('close', status => done({ status, stdout, stderr }));
});

/**
 * 📖 Git asks this helper for the AI account's token; only the path of the file is in the
 * environment, the token never in an argument, address or message. The empty first
 * entry switches off the user's own helpers (keychain), so nothing goes under their account.
 */
export function withToken(args: string[], tokenFile: string): { args: string[]; env: Record<string, string> } {
  const helper = '!f() { [ "$1" = get ] || exit 0; echo username=x-access-token; printf "password=%s\\n" "$(tr -d "[:space:]" < "$KANDOWN_TOKEN_FILE")"; }; f';
  return {
    args: ['-c', 'credential.helper=', '-c', `credential.helper=${helper}`, '-c', 'http.postBuffer=157286400', ...args],
    env: { KANDOWN_TOKEN_FILE: tokenFile },
  };
}

function firstError(r: GitResult): string {
  const lines = (r.stderr || r.stdout).trim().split('\n');
  return lines.find(l => /^(error|fatal|remote: error)|rejected/.test(l.trim())) ?? lines[0];
}

export class Github {
  constructor(
    readonly deps: Pick<KiDeps, 'git' | 'gitRemote'>,
    /** File with the AI account's token (ki.json "sicherung"); without it git uses the user's own access. */
    readonly tokenFile?: string,
  ) {}

  private remote(args: string[], repo: KiRepo): Promise<GitResult> {
    const call = this.tokenFile ? withToken(args, this.tokenFile) : { args, env: {} };
    if (!this.deps.gitRemote) return Promise.resolve(this.deps.git(args, repo.path));
    return this.deps.gitRemote(call.args, repo.path, { GIT_TERMINAL_PROMPT: '0', ...call.env });
  }

  /** Remote and branch the main branch belongs to; null when it has none. */
  private upstream(repo: KiRepo): { name: string; branch: string } | null {
    const read = (key: string) => this.deps.git(['config', `branch.${repo.mainBranch}.${key}`], repo.path).stdout.trim();
    const [name, branch] = [read('remote'), read('merge').replace(/^refs\/heads\//, '')];
    return name && branch ? { name, branch } : null;
  }

  private isAncestor(repo: KiRepo, commit: string, of: string): boolean {
    return this.deps.git(['merge-base', '--is-ancestor', commit, of], repo.path).status === 0;
  }

  /** The commit itself, or every one of its changes, is in the main branch as this Mac knows it. */
  private inMain(repo: KiRepo, commit: string): boolean {
    // 📖 The upstream counts too: the local main branch may wait behind changed files of the user.
    return [repo.mainBranch, `${repo.mainBranch}@{upstream}`].some(main => {
      if (this.isAncestor(repo, commit, main)) return true;
      // 📖 `git cherry` leaves merge commits out, and one may hold changes of its own.
      const merges = this.deps.git(['rev-list', '--merges', '--count', `${main}..${commit}`], repo.path);
      if (merges.status !== 0 || merges.stdout.trim() !== '0') return false;
      const cherry = this.deps.git(['cherry', main, commit], repo.path);
      const lines = cherry.stdout.split('\n').filter(Boolean);
      return cherry.status === 0 && lines.length > 0 && lines.every(line => line.startsWith('- '));
    });
  }

  /** t158: the main branch as GitHub has it now. Throws when GitHub does not answer. */
  async fetchMain(repo: KiRepo): Promise<string> {
    const upstream = this.upstream(repo);
    if (!upstream) throw new Error(`${repo.mainBranch} hat keinen Zweig auf GitHub zugeordnet`);
    const ref = `refs/remotes/${upstream.name}/${upstream.branch}`;
    const fetched = await this.remote(['fetch', '-q', upstream.name, `+refs/heads/${upstream.branch}:${ref}`], repo);
    if (fetched.status !== 0) throw new Error(`git fetch: ${firstError(fetched)}`);
    return this.deps.git(['rev-parse', ref], repo.path).stdout.trim();
  }

  /** t158: moves a branch on GitHub forward to this commit, never forced; true when it moved. */
  async advance(repo: KiRepo, branch: string, commit: string): Promise<boolean> {
    const upstream = this.upstream(repo);
    if (!upstream) throw new Error(`${repo.mainBranch} hat keinen Zweig auf GitHub zugeordnet`);
    const heads = await this.remote(['ls-remote', upstream.name, `refs/heads/${branch}`], repo);
    if (heads.status !== 0) throw new Error(firstError(heads));
    if (heads.stdout.split('\t')[0] === commit) return false;
    const push = await this.remote(['push', '-q', upstream.name, `${commit}:refs/heads/${branch}`], repo);
    if (push.status !== 0) throw new Error(firstError(push));
    return true;
  }

  /** Is this commit in the main branch? Asks GitHub before it says no. */
  async merged(repo: KiRepo, commit: string): Promise<MergeState> {
    if (this.inMain(repo, commit)) return 'merged';
    const upstream = this.upstream(repo);
    if (!upstream) return 'open';
    if ((await this.remote(['fetch', '-q', upstream.name, upstream.branch], repo)).status !== 0) return 'unclear';
    if (this.inMain(repo, commit)) return 'merged';
    // 📖 A collecting commit carries its pull request's number at the end, "t132: … (#7)", and
    // GitHub keeps the state of that pull request: exactly this commit means merged.
    const main = `${repo.mainBranch}@{upstream}`;
    const log = this.deps.git(['log', '--format=%s', `${commit}..${main}`], repo.path);
    if (log.status !== 0) return 'unclear';
    const numbers = new Set([...log.stdout.matchAll(/\(#(\d+)\)$/gm)].map(m => m[1]));
    if (!numbers.size) return 'open';
    const heads = await this.remote(['ls-remote', upstream.name, ...[...numbers].map(n => `refs/pull/${n}/head`)], repo);
    if (heads.status !== 0) return 'unclear';
    return this.holds(repo, heads.stdout, commit) ? 'merged' : 'open';
  }

  /** One of the listed branches (output of ls-remote) contains the commit. */
  private holds(repo: KiRepo, listed: string, commit: string): boolean {
    return listed.split('\n').map(line => line.split('\t')[0]).filter(Boolean)
      .some(head => head === commit || this.isAncestor(repo, commit, head));
  }

  /**
   * The commit is on GitHub afterwards: in a branch there already, or uploaded
   * to the ticket's branch. 📖 After a rebase that branch has another history;
   * forcing would throw commits away, so it gets a branch of its own then.
   * Returns the branch it was uploaded to, or null when it was there.
   */
  async upload(repo: KiRepo, commit: string, branch: string): Promise<string | null> {
    const upstream = this.upstream(repo);
    if (!upstream) throw new Error(`${repo.mainBranch} hat keinen Zweig auf GitHub zugeordnet`);
    const heads = await this.remote(['ls-remote', '--heads', upstream.name], repo);
    if (heads.status !== 0) throw new Error(firstError(heads));
    if (this.holds(repo, heads.stdout, commit)) return null;
    const push = (to: string) => this.remote(['push', '-q', upstream.name, `${commit}:refs/heads/${to}`], repo);
    const first = await push(branch);
    if (first.status === 0) return branch;
    if (!/rejected/.test(first.stderr)) throw new Error(firstError(first));
    const own = `${branch}-sicherung-${commit.slice(0, 7)}`;
    const second = await push(own);
    if (second.status !== 0) throw new Error(firstError(second));
    return own;
  }

  /**
   * The ticket's branch on GitHub, as this Mac last saw it, when it holds work
   * that is not in the main branch. For a ticket that comes back from the archive.
   */
  openBranch(repo: KiRepo, id: string): string | null {
    const upstream = this.upstream(repo);
    if (!upstream) return null;
    const ref = `refs/remotes/${upstream.name}/${id}`;
    if (this.deps.git(['rev-parse', '--verify', '--quiet', ref], repo.path).status !== 0 || this.inMain(repo, ref)) return null;
    const log = this.deps.git(['log', '--format=%s', `${ref}..${repo.mainBranch}`], repo.path);
    return new RegExp(`^${id}\\b.*\\(#\\d+\\)$`, 'm').test(log.stdout) ? null : ref;
  }
}
