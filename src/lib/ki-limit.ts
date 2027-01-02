/**
 * @file € limit of a ticket for the KI script (t121)
 * @description One calculation for three places: the € column of the Sessions
 * table, the check before a run and the stop during a run. A session counts
 * with the € amount it was written with; without one (no exchange rate in
 * Settings, or a model without price) with its $ amount, and rows older than
 * that field with their four token kinds at the price of their model. Answers
 * of a model without price count for the limit at the highest price, but the
 * table shows only the known part as a minimum ("≥", t102 Q.15).
 *
 * The ticket stores only the € amount (`eur_limit`). The token number next to
 * it is computed for display: all four token kinds together, in the mix this
 * ticket's sessions really had (before the first run: the mix of the runs of
 * 2026-12-21), at the price of the model.
 *
 * @functions
 *  → parseEurLimit: reads "2", "2,50", "2.5 €"
 *  → sessionEur, usedEur: € of one session, of all sessions of a ticket
 *  → runShare: the row of one run of a session (t107 Q.38 B)
 *  → shownEur: amount and mark ("≥", "≈") for the Sessions table
 *  → eurPerToken, eurToTokens, tokensToEur: conversion for the two fields
 *  → formatEuro: "1,93 €" in the language of the UI
 *
 * @exports DEFAULT_EUR_LIMIT, FALLBACK_EUR_PER_USD, LIMIT_NOTE, formatEuro, EFFORT_LEVELS, parseEffort, parseEurLimit, sessionEur, runShare, usedEur, shownEur, eurPerToken, eurToTokens, tokensToEur
 */

import { costAt, priceOrHighest } from './pricing.js';
import type { SessionRecord } from './sessions.js';

/** t121 Q.1: limit of a ticket without an own one; ki.json "euroGrenze" changes it. */
export const DEFAULT_EUR_LIMIT = 2;

/** 📖 Without "Euro per US dollar" in Settings 1 $ counts as 1 €, so the limit works anyway. */
export const FALLBACK_EUR_PER_USD = 1;

/** Values of Claude Code's `--effort`. */
export const EFFORT_LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;

/** Note of a session that ended at the ticket's € limit (states.ts); the gate in front of Done reads it (t126). */
export const LIMIT_NOTE = 'own-token-limit-for-this-ticket-exceeded';

export function formatEuro(value: number, language: string): string {
  return new Intl.NumberFormat(language, { style: 'currency', currency: 'EUR', minimumFractionDigits: 2 }).format(value);
}

export function parseEffort(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return (EFFORT_LEVELS as readonly string[]).includes(text) ? text : undefined;
}

/** Accepts 2, "2", "2,50", "2.5 €"; anything else (empty, 0, text) = no own limit. */
export function parseEurLimit(value: unknown): number | undefined {
  const n = typeof value === 'number'
    ? value
    : typeof value === 'string' && /^\d+([.,]\d+)?\s*€?$/.test(value.trim())
      ? Number(value.replace('€', '').trim().replace(',', '.'))
      : NaN;
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

type Tokens = Pick<SessionRecord, 'input' | 'cacheWrite' | 'cacheRead' | 'output'>;

/** 📖 A record keeps no split of the cache writes; Claude Code writes the 1-hour cache (all runs of 2026-12-21). */
function tokensUsd(t: Tokens, model: string | undefined): number {
  const usage = { input: t.input, cacheWrite5m: 0, cacheWrite1h: t.cacheWrite, cacheRead: t.cacheRead, output: t.output };
  return costAt(usage, priceOrHighest(model));
}

function sessionUsd(record: SessionRecord): number {
  return record.usd ?? tokensUsd(record, record.model);
}

export function sessionEur(record: SessionRecord, eurPerUsd: number | undefined): number {
  const written = record.knownUsd === undefined ? record.eur : undefined;
  return written ?? sessionUsd(record) * (eurPerUsd ?? FALLBACK_EUR_PER_USD);
}

/**
 * 📖 t107 Q.38 B: the row of one run. `whole` holds the numbers of the whole
 * session (Claude Code's log), `earlier` the rows of the same session written
 * by its earlier runs; the rest is this run's share. So the rows always add up
 * to the session, and the € limit counts nothing twice and misses nothing.
 */
export function runShare(whole: SessionRecord, earlier: SessionRecord[], eurPerUsd: number | undefined): SessionRecord {
  const rest = (total: number, of: (r: SessionRecord) => number, digits: number) =>
    Math.max(0, Number((total - earlier.reduce((sum, r) => sum + of(r), 0)).toFixed(digits)));
  const share: SessionRecord = {
    ...whole,
    input: rest(whole.input, r => r.input, 0),
    cacheWrite: rest(whole.cacheWrite, r => r.cacheWrite, 0),
    cacheRead: rest(whole.cacheRead, r => r.cacheRead, 0),
    output: rest(whole.output, r => r.output, 0),
  };
  if (whole.usd !== undefined) share.usd = rest(whole.usd, sessionUsd, 4);
  if (whole.knownUsd !== undefined) {
    share.knownUsd = rest(whole.knownUsd, r => r.knownUsd ?? sessionUsd(r), 4);
    // 📖 Only earlier runs used a model without price: this run's amount is exact, no "≥" (t102 Q.15).
    if (share.usd !== undefined && share.usd - share.knownUsd < 0.0002) delete share.knownUsd;
  }
  if (whole.eur !== undefined) {
    share.eur = rest(whole.eur, r => whole.knownUsd === undefined ? sessionEur(r, eurPerUsd) : shownEur([r], eurPerUsd).eur, 2);
  }
  return share;
}

export function usedEur(sessions: SessionRecord[], eurPerUsd: number | undefined): number {
  return sessions.reduce((sum, s) => sum + sessionEur(s, eurPerUsd), 0);
}

/** 📖 "≥": a model without price is involved, only the known part is shown. "≈": no € amount was written. */
export function shownEur(sessions: SessionRecord[], eurPerUsd: number | undefined): { eur: number; mark: '' | '≈' | '≥' } {
  const eur = sessions.reduce((sum, s) => sum + (s.knownUsd === undefined
    ? sessionEur(s, eurPerUsd)
    : s.eur ?? s.knownUsd * (eurPerUsd ?? FALLBACK_EUR_PER_USD)), 0);
  const mark = sessions.some(s => s.knownUsd !== undefined) ? '≥' : sessions.some(s => s.eur === undefined) ? '≈' : '';
  return { eur, mark };
}

/** 📖 Token mix of the six ordinary runs of 2026-12-21 (t117, t89, t99, t102, t119, t100). */
const TYPICAL_MIX: Tokens = { input: 337, cacheWrite: 1_373_596, cacheRead: 14_225_547, output: 116_972 };

/** Average € per token (all four kinds) for this ticket's mix at the price of `model`. */
export function eurPerToken(sessions: SessionRecord[], model: string | undefined, eurPerUsd: number | undefined): number {
  const mix: Tokens = { input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  for (const s of sessions) {
    mix.input += s.input;
    mix.cacheWrite += s.cacheWrite;
    mix.cacheRead += s.cacheRead;
    mix.output += s.output;
  }
  const count = (t: Tokens) => t.input + t.cacheWrite + t.cacheRead + t.output;
  const used = count(mix) > 0 ? mix : TYPICAL_MIX;
  return tokensUsd(used, model) * (eurPerUsd ?? FALLBACK_EUR_PER_USD) / count(used);
}

export function eurToTokens(eur: number, perToken: number): number {
  return Math.round(eur / perToken);
}

/** Rounded to cents, at least one cent. */
export function tokensToEur(tokens: number, perToken: number): number {
  return Math.max(0.01, Math.round(tokens * perToken * 100) / 100);
}
