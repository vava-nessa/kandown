/**
 * @file Reads one Claude Code session log into a session record (t102 Q.2)
 * @description Claude Code writes every session to
 * `~/.claude/projects/<project>/<session-id>.jsonl`; subagents write their own
 * logs to `<project>/<session-id>/subagents/*.jsonl` and count for the same
 * session. Each answer of the model is one or more `type: "assistant"` lines
 * carrying the same `message.id` and the same `message.usage`, so every answer
 * is counted once. The script from t107 calls this after each run and writes
 * the record into the task (src/lib/sessions.ts).
 *
 * @functions
 *  → summarizeSessionLog — totals, model, effort, last time and $ from log texts
 *  → findSessionLogFiles — main log and subagent logs of a session id
 *  → readSessionRecord — reads the files and builds the SessionRecord (€ with the given rate)
 *
 * @exports SessionLogSummary, messageUsage, summarizeSessionLog, findSessionLogFiles, readSessionRecord
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { costAt, messageCostUsd, priceOrHighest, type MessageUsage } from '../../../lib/pricing.js';
import type { SessionRecord } from '../../../lib/sessions.js';

export interface SessionLogSummary {
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
  /** Model of the last answer that has a real model. */
  model?: string;
  /** Effort of the last answer that names one. */
  effort?: string;
  /** ISO time of the last answer. */
  last?: string;
  /** API-equivalent cost in $ of all answers whose model has a price. */
  usd: number;
  /** The same, with the highest price for models without one (t121: the limit must not miss them). */
  limitUsd: number;
  /** Models without a price in src/lib/pricing.ts. */
  unpricedModels: string[];
}

interface Answer extends MessageUsage {
  model?: string;
  effort?: string;
  time?: string;
}

function n(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
}

/** The token numbers of one answer (log line or stream-json event), cache writes split by duration. */
export function messageUsage(usage: Record<string, unknown>): MessageUsage {
  const write = n(usage.cache_creation_input_tokens);
  const split = usage.cache_creation as Record<string, unknown> | undefined;
  const write1h = split && typeof split === 'object' ? n(split.ephemeral_1h_input_tokens) : 0;
  return {
    input: n(usage.input_tokens),
    cacheWrite5m: Math.max(0, write - write1h),
    cacheWrite1h: write1h,
    cacheRead: n(usage.cache_read_input_tokens),
    output: n(usage.output_tokens),
  };
}

function answerOf(entry: Record<string, unknown>): { key: string; answer: Answer } | null {
  if (entry.type !== 'assistant') return null;
  const message = entry.message as Record<string, unknown> | undefined;
  if (!message || typeof message !== 'object') return null;
  const usage = message.usage as Record<string, unknown> | undefined;
  if (!usage || typeof usage !== 'object') return null;
  const key = typeof message.id === 'string' && message.id
    ? message.id
    : typeof entry.uuid === 'string' ? entry.uuid : '';
  if (!key) return null;
  const model = typeof message.model === 'string' && message.model && !message.model.startsWith('<')
    ? message.model
    : undefined;
  return {
    key,
    answer: {
      model,
      effort: typeof entry.effort === 'string' && entry.effort ? entry.effort : undefined,
      time: typeof entry.timestamp === 'string' ? entry.timestamp : undefined,
      ...messageUsage(usage),
    },
  };
}

/** 📖 Each text is the content of one log file (main log first, then subagents). */
export function summarizeSessionLog(texts: string[]): SessionLogSummary {
  const answers = new Map<string, Answer>();
  for (const text of texts) {
    for (const line of text.split('\n')) {
      if (!line.includes('"assistant"')) continue;
      let entry: unknown;
      try { entry = JSON.parse(line); } catch { continue; }
      if (!entry || typeof entry !== 'object') continue;
      const found = answerOf(entry as Record<string, unknown>);
      // 📖 Later lines of the same answer carry the same usage; the last one wins.
      if (found) answers.set(found.key, found.answer);
    }
  }
  const summary: SessionLogSummary = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0, usd: 0, limitUsd: 0, unpricedModels: [] };
  let lastModelTime = '';
  let lastEffortTime = '';
  for (const a of answers.values()) {
    summary.input += a.input;
    summary.cacheWrite += a.cacheWrite5m + a.cacheWrite1h;
    summary.cacheRead += a.cacheRead;
    summary.output += a.output;
    const time = a.time ?? '';
    if (time && (!summary.last || time > summary.last)) summary.last = time;
    if (a.model && time >= lastModelTime) { summary.model = a.model; lastModelTime = time; }
    if (a.effort && time >= lastEffortTime) { summary.effort = a.effort; lastEffortTime = time; }
    const tokens = a.input + a.cacheWrite5m + a.cacheWrite1h + a.cacheRead + a.output;
    if (tokens === 0) continue;
    summary.limitUsd += costAt(a, priceOrHighest(a.model));
    const cost = messageCostUsd(a, a.model);
    if (cost === null) {
      const name = a.model ?? '(unknown)';
      if (!summary.unpricedModels.includes(name)) summary.unpricedModels.push(name);
    } else {
      summary.usd += cost;
    }
  }
  return summary;
}

/** 📖 `projectsDir` is `~/.claude/projects`; the session may sit in any project folder. */
export function findSessionLogFiles(projectsDir: string, sessionId: string): { main: string | null; subagents: string[] } {
  if (!existsSync(projectsDir)) return { main: null, subagents: [] };
  for (const project of readdirSync(projectsDir)) {
    const main = join(projectsDir, project, `${sessionId}.jsonl`);
    if (!existsSync(main)) continue;
    const subDir = join(projectsDir, project, sessionId, 'subagents');
    const subagents = existsSync(subDir)
      ? readdirSync(subDir).filter(f => f.endsWith('.jsonl')).sort().map(f => join(subDir, f))
      : [];
    return { main, subagents };
  }
  return { main: null, subagents: [] };
}

/**
 * Builds the task's session record from the log files. `eurPerUsd` comes from
 * Settings (agent.eurPerUsd); without it `eur` stays empty.
 * With an unpriced model `eur` covers only the priced answers and `knownUsd`
 * marks it as a minimum (t102 Q.15). Returns null when the log is not found.
 */
export function readSessionRecord(
  projectsDir: string,
  sessionId: string,
  options: { eurPerUsd?: number; source?: string; note?: string } = {},
): SessionRecord | null {
  const { main, subagents } = findSessionLogFiles(projectsDir, sessionId);
  if (!main) return null;
  const texts = [main, ...subagents].map(file => readFileSync(file, 'utf8'));
  const summary = summarizeSessionLog(texts);
  const record: SessionRecord = {
    id: sessionId,
    last: summary.last ?? '',
    kb: Math.round(statSync(main).size / 1024),
    input: summary.input,
    cacheWrite: summary.cacheWrite,
    cacheRead: summary.cacheRead,
    output: summary.output,
    source: options.source ?? 'claude-code',
  };
  if (summary.model) record.model = summary.model;
  if (summary.effort) record.effort = summary.effort;
  if (summary.limitUsd > 0) record.usd = Math.round(summary.limitUsd * 10_000) / 10_000;
  if (summary.unpricedModels.length > 0) record.knownUsd = Math.round(summary.usd * 10_000) / 10_000;
  if (options.eurPerUsd && options.eurPerUsd > 0) {
    record.eur = Math.round(summary.usd * options.eurPerUsd * 100) / 100;
  }
  if (options.note) record.note = options.note;
  return record;
}
