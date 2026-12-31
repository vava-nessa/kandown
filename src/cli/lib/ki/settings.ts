/**
 * @file Settings of the script `kandown ki` (t107)
 * @description Read from `.kandown/ki.json` next to kandown.json. Paths may
 * start with `~/` (the file is in the repo, and the home folder name must not
 * be written there). A relative repo path is relative to the project folder.
 *
 * Example:
 *   {
 *     "worktreeRoot": "~/Entwicklung/ki",
 *     "euroGrenze": 2,
 *     "modell": "claude-opus-5-6",
 *     "aufwand": "high",
 *     "max_parallel_sessions": 2,
 *     "vm": { "name": "beatcut", "server": "beatcut-vm" },
 *     "repos": [
 *       { "key": "beatcut", "path": ".", "mainBranch": "main", "elements": "*" },
 *       { "key": "kandown", "path": "~/Entwicklung/kandown", "mainBranch": "beatcut", "elements": ["Kandown"] }
 *     ]
 *   }
 *
 * "euroGrenze" (t121 Q.1, Q.4): € per ticket (sum of its sessions) for tickets
 * without an own limit; default 2. "modell" and "aufwand" can be set per ticket too.
 * "open" on a repo (t124): the project file the ticket's link opens, relative
 * to the repo folder, e.g. "App/App.xcodeproj"; without it no link.
 * "max_parallel_sessions" (t130 Q.1): how many runs at the same time, all
 * sources together; without it one. Which tickets may run together:
 * selection.ts (crossingRun).
 * "quellen" (t107 Q.31): which sources run, e.g. { "claude": 1 }; 0 turns one
 * off, without it Claude. Only "claude" can run today. Its numbers count only
 * while "max_parallel_sessions" is missing, so one entry is enough to change.
 * "backlogAb" (t143 Q.1): the Backlog check takes only tickets created on this
 * day or later, e.g. "2026-12-23" (also the default); older ones stay untouched.
 * "sicherung" (t152): the daily commit of the tickets (backup.ts), e.g.
 *   { "uhrzeit": "09:00", "name": "bot", "email": "bot@example.com",
 *     "tokenDatei": "~/token.txt", "auslassen": ["tasks/attachments/x.html"] }
 * "name", "email" and "tokenDatei" (the AI account) are required, without them no
 * backup; "auslassen" names files that are never committed.
 * "volltests" (t158): the full tests of the main branch in the VM (fulltest.ts), e.g.
 *   { "uhrzeit": "03:00", "repo": "app", "befehl": "tools/full-test.sh" }
 * "befehl" (the test script in the repo) is required, and "vm"; without them no
 * full tests. "repo" is the key of a repo, without it the one with elements "*".
 * "vm" (t107 Q.23 to Q.26, Q.32): the VM the AI gets on demand through the
 * script's go-between; without it the runs get no VM tools. Two VMs (t215): a
 * list, e.g. "vm": [{ "name": "app", "server": "app-vm" }, { "name": "app-2", "server": "app-2-vm" }].
 * Each needs its own entry in .mcp.json; the runs only ever see the first name.
 *
 * @exports KiRepo, KiVm, KiBackup, KiFullTests, KiSettings, SUPPORTED_SOURCES, DEFAULT_BACKLOG_SINCE, BACKUP_PATHS, expandHome, loadKiSettings, reposForElements
 */

import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { DEFAULT_EUR_LIMIT, parseEurLimit } from '../../../lib/ki-limit.js';

/** t143 Q.1 A: the first day whose new tickets the Backlog check takes. */
export const DEFAULT_BACKLOG_SINCE = '2026-12-23';

export interface KiRepo {
  /** Short name, used in folder names: `<worktreeRoot>/<key>-<ticket>`. */
  key: string;
  path: string;
  mainBranch: string;
  /** Elements of a ticket that belong to this repo; "*" = every other element (t107 Q.16 A). */
  elements: string[] | '*';
  /** t124: project file the ticket's link opens, relative to the repo folder. */
  open?: string;
}

/** t107 Q.31: sources the script can start today. */
export const SUPPORTED_SOURCES = ['claude'] as const;

export interface KiVm {
  /** Name of the VM for `tart` (start, stop, list). */
  name: string;
  /** Name of the VM's MCP server in the project's .mcp.json; the go-between takes its place in every run. */
  server: string;
  /** Folders the VM gets besides the project folder ("projekt") and the AI's folder ("ki"), as for `tart run --dir`. */
  dirs: string[];
  /** Q.26 A: shut down after this many minutes without an owner. */
  idleMinutes: number;
  /** Q.24 D: ask the VM this often whether it answers while a session owns it. */
  checkSeconds: number;
}

/** t152: what the daily commit takes along, relative to the project folder. */
export const BACKUP_PATHS = ['tasks', '.kandown'];

/** t152: daily commit of the tickets and attachments. */
export interface KiBackup {
  hour: number;
  minute: number;
  /** Account of the commits. */
  name: string;
  email: string;
  /** File with the account's GitHub token; only its path is ever passed on. */
  tokenFile: string;
  /** Files never committed, relative to the project folder. */
  skip: string[];
}

/** t158: full tests of a repo's main branch, once a day when its code has changed. */
export interface KiFullTests {
  hour: number;
  minute: number;
  repo: KiRepo;
  /** Test script, relative to the repo; what it has to do: fulltest.ts. */
  command: string;
}

export interface KiSettings {
  worktreeRoot: string;
  /** PID files and generated MCP configs, outside every repo. */
  stateDir: string;
  repos: KiRepo[];
  /** € per ticket (sum of its sessions) for tickets without an own limit (t121 Q.1). */
  eurLimit: number;
  /** Seconds between two looks at the board when nothing is to do. */
  pollSeconds: number;
  /** Claude Code's own folder with the session logs and memories. */
  claudeProjectsDir: string;
  /** Name of the board's server in the project's .mcp.json. */
  mcpServer: string;
  /** Name and e-mail for the commits git writes itself while rebasing (t99: never in the repo config). */
  gitName?: string;
  gitEmail?: string;
  /** t107 Q.31: runs at the same time per source, e.g. { claude: 2 }; default one Claude run. */
  sources?: Record<string, number>;
  /** t130 Q.1: runs at the same time over all sources; unset = the sum of `sources`. */
  maxParallelSessions?: number;
  /** Unknown sources from ki.json (reported at the start, not run). */
  unknownSources?: string[];
  /** t143 Q.1: first creation day (YYYY-MM-DD) for the Backlog check; unset = DEFAULT_BACKLOG_SINCE. */
  backlogSince?: string;
  vm?: KiVm;
  /** t215: the VMs after the first one, when "vm" is a list. */
  moreVms?: KiVm[];
  /** t152: unset = no daily commit. */
  backup?: KiBackup;
  /** t158: unset = no full tests and no release candidate. */
  fullTests?: KiFullTests;
  /** t107 Q.36 A: model the script passes to every run; default "claude-opus-5-5". */
  model: string;
  /** t107 Q.36 A: reasoning effort the script passes to every run; default "high". */
  effort: string;
}

export function expandHome(path: string, home = homedir()): string {
  if (path === '~') return home;
  if (path.startsWith('~/')) return join(home, path.slice(2));
  return path;
}

/** "9:00" → [9, 0]; anything else: the fallback. */
function parseTime(value: unknown, fallback: [number, number]): [number, number] {
  const time = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(asString(value) ?? '');
  return time ? [Number(time[1]), Number(time[2])] : fallback;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

/** One entry of "vm"; without a name there is none. */
function parseVm(raw: unknown): KiVm[] {
  if (!raw || typeof raw !== 'object') return [];
  const { name: rawName, server, dirs, idleMinutes, checkSeconds } = raw as Record<string, unknown>;
  const name = asString(rawName);
  if (!name) return [];
  return [{
    name,
    server: asString(server) ?? `${name}-vm`,
    dirs: Array.isArray(dirs) ? dirs.filter((d): d is string => typeof d === 'string') : ['apps:/Applications:ro'],
    idleMinutes: typeof idleMinutes === 'number' && idleMinutes > 0 ? idleMinutes : 10,
    checkSeconds: typeof checkSeconds === 'number' && checkSeconds > 0 ? checkSeconds : 60,
  }];
}

export function loadKiSettings(kandownDir: string, home = homedir()): KiSettings {
  const projectRoot = resolve(kandownDir, '..');
  const file = join(kandownDir, 'ki.json');
  const raw: Record<string, unknown> = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : {};
  const toPath = (value: string) => {
    const expanded = expandHome(value, home);
    return isAbsolute(expanded) ? expanded : resolve(projectRoot, expanded);
  };
  const worktreeRoot = toPath(asString(raw.worktreeRoot) ?? '~/Entwicklung/ki');
  const repos: KiRepo[] = Array.isArray(raw.repos)
    ? raw.repos.flatMap((entry): KiRepo[] => {
      if (!entry || typeof entry !== 'object') return [];
      const r = entry as Record<string, unknown>;
      const key = asString(r.key);
      const path = asString(r.path);
      if (!key || !path) return [];
      const elements = Array.isArray(r.elements)
        ? r.elements.filter((e): e is string => typeof e === 'string')
        : '*';
      const open = asString(r.open);
      return [{ key, path: toPath(path), mainBranch: asString(r.mainBranch) ?? 'main', elements, ...(open ? { open } : {}) }];
    })
    : [{ key: 'repo', path: projectRoot, mainBranch: 'main', elements: '*' }];
  const poll = typeof raw.pollSeconds === 'number' && raw.pollSeconds > 0 ? raw.pollSeconds : 60;
  const sources: Record<string, number> = {};
  const unknownSources: string[] = [];
  if (raw.quellen && typeof raw.quellen === 'object') {
    for (const [name, count] of Object.entries(raw.quellen as Record<string, unknown>)) {
      if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) continue;
      if ((SUPPORTED_SOURCES as readonly string[]).includes(name)) sources[name] = count;
      else unknownSources.push(name);
    }
  }
  if (!Object.keys(sources).length && !unknownSources.length) sources.claude = 1;
  const max = raw.max_parallel_sessions;
  const maxParallelSessions = typeof max === 'number' && Number.isInteger(max) && max >= 1 ? max : undefined;
  if (maxParallelSessions !== undefined) {
    for (const name of Object.keys(sources)) if (sources[name] > 0) sources[name] = maxParallelSessions;
  }
  const since = asString(raw.backlogAb);
  const backlogSince = since && /^\d{4}-\d{2}-\d{2}$/.test(since) ? since : DEFAULT_BACKLOG_SINCE;
  const vms = (Array.isArray(raw.vm) ? raw.vm as unknown[] : [raw.vm]).flatMap(parseVm);
  const [vm, ...moreVms] = vms.filter((v, i) => vms.findIndex(other => other.name === v.name) === i);
  const rawBackup = raw.sicherung && typeof raw.sicherung === 'object' ? raw.sicherung as Record<string, unknown> : {};
  const [backupName, backupEmail, tokenFile] = [asString(rawBackup.name), asString(rawBackup.email), asString(rawBackup.tokenDatei)];
  const [hour, minute] = parseTime(rawBackup.uhrzeit, [9, 0]);
  const backup: KiBackup | undefined = backupName && backupEmail && tokenFile ? {
    hour,
    minute,
    name: backupName,
    email: backupEmail,
    tokenFile: toPath(tokenFile),
    skip: Array.isArray(rawBackup.auslassen) ? rawBackup.auslassen.filter((p): p is string => typeof p === 'string' && p.trim() !== '') : [],
  } : undefined;
  const rawFull = raw.volltests && typeof raw.volltests === 'object' ? raw.volltests as Record<string, unknown> : {};
  const command = asString(rawFull.befehl);
  const fullRepo = asString(rawFull.repo) ? repos.find(r => r.key === asString(rawFull.repo)) : repos.find(r => r.elements === '*');
  const [fullHour, fullMinute] = parseTime(rawFull.uhrzeit, [3, 0]);
  const fullTests: KiFullTests | undefined = command && fullRepo && vm ? { hour: fullHour, minute: fullMinute, repo: fullRepo, command } : undefined;
  return {
    worktreeRoot,
    stateDir: toPath(asString(raw.stateDir) ?? join(worktreeRoot, '.laeufe')),
    repos,
    eurLimit: parseEurLimit(raw.euroGrenze) ?? DEFAULT_EUR_LIMIT,
    pollSeconds: poll,
    claudeProjectsDir: toPath(asString(raw.claudeProjectsDir) ?? '~/.claude/projects'),
    mcpServer: asString(raw.mcpServer) ?? 'kandown',
    ...(asString(raw.gitName) ? { gitName: asString(raw.gitName) } : {}),
    ...(asString(raw.gitEmail) ? { gitEmail: asString(raw.gitEmail) } : {}),
    sources,
    ...(maxParallelSessions !== undefined ? { maxParallelSessions } : {}),
    ...(unknownSources.length ? { unknownSources } : {}),
    backlogSince,
    ...(vm ? { vm } : {}),
    ...(moreVms.length ? { moreVms } : {}),
    ...(backup ? { backup } : {}),
    ...(fullTests ? { fullTests } : {}),
    model: asString(raw.modell) ?? asString(raw.model) ?? 'claude-opus-5-5',
    effort: asString(raw.aufwand) ?? asString(raw.effort) ?? 'high',
  };
}

/**
 * t107 Q.16 A: "Kandown" → the fork, every other element → the app, several
 * elements → both. A ticket without element belongs to the "*" repo.
 */
export function reposForElements(repos: KiRepo[], elements: string[]): KiRepo[] {
  const fallback = repos.find(r => r.elements === '*');
  const picked = new Set<KiRepo>();
  const list = elements.length ? elements : [''];
  for (const element of list) {
    const lower = element.toLowerCase();
    const match = repos.find(r => r.elements !== '*' && r.elements.some(e => e.toLowerCase() === lower));
    const repo = match ?? fallback;
    if (repo) picked.add(repo);
  }
  return repos.filter(r => picked.has(r));
}
