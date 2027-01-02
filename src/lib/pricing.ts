/**
 * @file API price table for the € amount of a KI session (t102 Q.12 A)
 * @description Fixed list prices in US dollars per million tokens, as on
 * Anthropic's price list on 2026-12-21. Cache writes cost 1.25 × input for the
 * 5-minute cache and 2 × input for the 1-hour cache. Prices change only when
 * this file is updated; a session keeps the € amount it was written with.
 *
 * @functions
 *  → priceFor — the price row of a model id (null when unknown)
 *  → priceOrHighest — the same, but the highest price for an unknown model (for the limit, t121)
 *  → messageCostUsd — cost of one answer from its usage numbers
 *
 * @exports ModelPrice, MessageUsage, PRICE_TABLE_DATE, SELECTABLE_MODELS, priceFor, priceOrHighest, messageCostUsd, costAt
 */

export const PRICE_TABLE_DATE = '2026-12-21';

export interface ModelPrice {
  /** $ per million input tokens. */
  input: number;
  /** $ per million output tokens. */
  output: number;
  /** $ per million cache-read tokens. */
  cacheRead: number;
  /** 📖 Haiku 5.5 only: prices for prompts above 100K tokens. */
  above100k?: { input: number; output: number; cacheRead: number };
}

/** 📖 Longest prefix wins, so "claude-opus-5-5" is not priced as "claude-opus-5". */
const PRICES: Array<[prefix: string, price: ModelPrice]> = [
  ['claude-fable-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
  ['claude-mythos-5-2', { input: 8, output: 40, cacheRead: 0.2 }],
  ['claude-fable-5-1', { input: 10, output: 50, cacheRead: 0.25 }],
  ['claude-mythos-5-1', { input: 10, output: 50, cacheRead: 0.25 }],
  ['claude-fable-5', { input: 10, output: 50, cacheRead: 1 }],
  ['claude-mythos-5', { input: 10, output: 50, cacheRead: 1 }],
  ['claude-opus-5-6', { input: 4, output: 20, cacheRead: 0.2 }],
  ['claude-opus-5-5', { input: 4, output: 20, cacheRead: 0.2 }],
  ['claude-opus-5', { input: 5, output: 25, cacheRead: 0.5 }],
  ['claude-opus-4-8', { input: 5, output: 25, cacheRead: 0.5 }],
  ['claude-opus-4-7', { input: 5, output: 25, cacheRead: 0.5 }],
  ['claude-opus-4-6', { input: 5, output: 25, cacheRead: 0.5 }],
  ['claude-opus-4-5', { input: 5, output: 25, cacheRead: 0.5 }],
  ['claude-sonnet-5-6', { input: 2, output: 10, cacheRead: 0.1 }],
  ['claude-sonnet-5-5', { input: 2, output: 10, cacheRead: 0.1 }],
  ['claude-sonnet-5', { input: 2, output: 10, cacheRead: 0.2 }],
  ['claude-sonnet-4-6', { input: 3, output: 15, cacheRead: 0.3 }],
  ['claude-sonnet-4-5', { input: 3, output: 15, cacheRead: 0.3 }],
  ['claude-haiku-4-5', { input: 1, output: 5, cacheRead: 0.1 }],
  ['claude-haiku-5-5', {
    input: 0.1, output: 0.5, cacheRead: 0.01,
    above100k: { input: 0.5, output: 2.5, cacheRead: 0.05 },
  }],
];

/** 📖 t121 Q.5: models offered in the ticket's Model field (the price list has more, for old sessions). */
export const SELECTABLE_MODELS = [
  'claude-fable-5-2', 'claude-opus-5-6', 'claude-opus-5-5', 'claude-opus-4-8', 'claude-opus-4-7',
  'claude-sonnet-5-6', 'claude-sonnet-5-5', 'claude-haiku-5-5',
] as const;

export function priceFor(model: string | undefined): ModelPrice | null {
  if (!model) return null;
  let best: ModelPrice | null = null;
  let bestLength = 0;
  for (const [prefix, price] of PRICES) {
    if ((model === prefix || model.startsWith(`${prefix}-`) || model.startsWith(`${prefix}[`))
      && prefix.length > bestLength) {
      best = price;
      bestLength = prefix.length;
    }
  }
  return best;
}

/** 📖 t121: a model missing from the table must not run without a limit, so it counts at the highest price. */
export function priceOrHighest(model: string | undefined): ModelPrice {
  return priceFor(model) ?? PRICES.reduce((best, [, p]) => (p.output > best.output || (p.output === best.output && p.cacheRead > best.cacheRead) ? p : best), PRICES[0]![1]);
}

export interface MessageUsage {
  input: number;
  cacheWrite5m: number;
  cacheWrite1h: number;
  cacheRead: number;
  output: number;
}

/** Returns null when the model is not in the table. */
export function messageCostUsd(usage: MessageUsage, model: string | undefined): number | null {
  const base = priceFor(model);
  return base ? costAt(usage, base) : null;
}

/** 📖 Cost at a given price row. */
export function costAt(usage: MessageUsage, base: ModelPrice): number {
  const prompt = usage.input + usage.cacheWrite5m + usage.cacheWrite1h + usage.cacheRead;
  const p = base.above100k && prompt > 100_000 ? base.above100k : base;
  return (
    usage.input * p.input
    + usage.cacheWrite5m * p.input * 1.25
    + usage.cacheWrite1h * p.input * 2
    + usage.cacheRead * p.cacheRead
    + usage.output * p.output
  ) / 1_000_000;
}
