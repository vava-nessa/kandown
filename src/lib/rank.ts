/**
 * @file Global task rank (Jira-style "Rank": order by position)
 * @description Every task carries a `rank` string. Tasks are ordered by rank
 * across ALL columns: higher in the list = more important, no two tasks share
 * a rank. Moving a task gives it a rank between its new neighbours, so only
 * the moved task's file changes (no renumbering of the others).
 *
 * 📖 Algorithm: fractional indexing, as in Jira's LexoRank. Keys compare as
 * plain strings (code units); between any two keys there is always another.
 * The implementation of `generateKeyBetween` follows rocicorp's
 * fractional-indexing (CC0, public domain, github.com/rocicorp/fractional-indexing),
 * itself based on https://observablehq.com/@dgreensp/implementing-fractional-indexing.
 * Keys are an "integer" head (variable length, so appending stays short)
 * plus a fractional tail in base 62.
 *
 * @functions
 *  → generateKeyBetween — a key strictly between a and b (null = open end)
 *  → isValidRank        — can this string be used as a rank?
 *  → compareRanks       — string order of two ranks
 *  → rankAfterAll       — rank for a new task: after every existing rank (bottom)
 *  → rankForPosition    — rank for a task dropped between two neighbours
 * @exports generateKeyBetween, isValidRank, compareRanks, rankAfterAll, rankForPosition, RANK_DIGITS
 */

export const RANK_DIGITS = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const ZERO = RANK_DIGITS[0];
const SMALLEST_INTEGER = 'A' + ZERO.repeat(26);

function midpoint(a: string, b: string | null): string {
  if (b !== null && a >= b) throw new Error(`${a} >= ${b}`);
  if (a.slice(-1) === ZERO || (b && b.slice(-1) === ZERO)) throw new Error('trailing zero');
  if (b) {
    let n = 0;
    while ((a[n] || ZERO) === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const digitA = a ? RANK_DIGITS.indexOf(a[0]) : 0;
  const digitB = b !== null ? RANK_DIGITS.indexOf(b[0]) : RANK_DIGITS.length;
  if (digitB - digitA > 1) return RANK_DIGITS[Math.round(0.5 * (digitA + digitB))];
  if (b && b.length > 1) return b.slice(0, 1);
  return RANK_DIGITS[digitA] + midpoint(a.slice(1), null);
}

function integerLength(head: string): number {
  if (head >= 'a' && head <= 'z') return head.charCodeAt(0) - 'a'.charCodeAt(0) + 2;
  if (head >= 'A' && head <= 'Z') return 'Z'.charCodeAt(0) - head.charCodeAt(0) + 2;
  throw new Error(`invalid rank head: ${head}`);
}

function integerPart(key: string): string {
  const length = integerLength(key[0]);
  if (length > key.length) throw new Error(`invalid rank: ${key}`);
  return key.slice(0, length);
}

function validate(key: string): void {
  if (key === SMALLEST_INTEGER) throw new Error(`invalid rank: ${key}`);
  const integer = integerPart(key);
  for (const ch of key) if (!RANK_DIGITS.includes(ch)) throw new Error(`invalid rank: ${key}`);
  if (key.slice(integer.length).slice(-1) === ZERO) throw new Error(`invalid rank: ${key}`);
}

function incrementInteger(x: string): string | null {
  const [head, ...digits] = x.split('');
  let carry = true;
  for (let i = digits.length - 1; carry && i >= 0; i--) {
    const d = RANK_DIGITS.indexOf(digits[i]) + 1;
    if (d === RANK_DIGITS.length) digits[i] = ZERO;
    else { digits[i] = RANK_DIGITS[d]; carry = false; }
  }
  if (carry) {
    if (head === 'Z') return 'a' + ZERO;
    if (head === 'z') return null;
    const h = String.fromCharCode(head.charCodeAt(0) + 1);
    if (h > 'a') digits.push(ZERO);
    else digits.pop();
    return h + digits.join('');
  }
  return head + digits.join('');
}

function decrementInteger(x: string): string | null {
  const [head, ...digits] = x.split('');
  let borrow = true;
  for (let i = digits.length - 1; borrow && i >= 0; i--) {
    const d = RANK_DIGITS.indexOf(digits[i]) - 1;
    if (d === -1) digits[i] = RANK_DIGITS.slice(-1);
    else { digits[i] = RANK_DIGITS[d]; borrow = false; }
  }
  if (borrow) {
    if (head === 'a') return 'Z' + RANK_DIGITS.slice(-1);
    if (head === 'A') return null;
    const h = String.fromCharCode(head.charCodeAt(0) - 1);
    if (h < 'Z') digits.push(RANK_DIGITS.slice(-1));
    else digits.pop();
    return h + digits.join('');
  }
  return head + digits.join('');
}

/**
 * 📖 A rank strictly between `a` and `b`. `a = null`: before `b` (top);
 * `b = null`: after `a` (bottom); both null: the first rank of a board.
 */
export function generateKeyBetween(a: string | null, b: string | null): string {
  if (a !== null) validate(a);
  if (b !== null) validate(b);
  if (a !== null && b !== null && a >= b) throw new Error(`${a} >= ${b}`);
  if (a === null) {
    if (b === null) return 'a' + ZERO;
    const ib = integerPart(b);
    const fb = b.slice(ib.length);
    if (ib === SMALLEST_INTEGER) return ib + midpoint('', fb);
    if (ib < b) return ib;
    const decremented = decrementInteger(ib);
    if (decremented === null) throw new Error('cannot rank before this');
    return decremented;
  }
  if (b === null) {
    const ia = integerPart(a);
    const fa = a.slice(ia.length);
    const incremented = incrementInteger(ia);
    return incremented === null ? ia + midpoint(fa, null) : incremented;
  }
  const ia = integerPart(a);
  const fa = a.slice(ia.length);
  const ib = integerPart(b);
  const fb = b.slice(ib.length);
  if (ia === ib) return ia + midpoint(fa, fb);
  const incremented = incrementInteger(ia);
  if (incremented === null) throw new Error('cannot rank after this');
  if (incremented < b) return incremented;
  return ia + midpoint(fa, null);
}

export function isValidRank(value: unknown): value is string {
  if (typeof value !== 'string' || value === '') return false;
  try {
    validate(value);
    return true;
  } catch {
    return false;
  }
}

/** String order (code units, not locale): the order ranks are generated in. */
export function compareRanks(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * 📖 New tasks go to the bottom (least important, like Jira): a rank after
 * the highest valid rank among `ranks`. Invalid or missing ranks are ignored.
 */
export function rankAfterAll(ranks: Iterable<unknown>): string {
  let highest: string | null = null;
  for (const rank of ranks) {
    if (isValidRank(rank) && (highest === null || rank > highest)) highest = rank;
  }
  return generateKeyBetween(highest, null);
}

/**
 * 📖 Rank for a task dropped between `before` (the task above it) and `after`
 * (the task below it) in a column. Missing or unusable neighbour ranks (not
 * yet ranked, or out of order after a manual edit) fall back to the nearest
 * usable side; with no usable neighbour the task goes after `allRanks`.
 * `current`: the task's own rank, kept when it already fits between the neighbours.
 */
export function rankForPosition(before: unknown, after: unknown, allRanks: Iterable<unknown> = [], current?: unknown): string {
  const a = isValidRank(before) ? before : null;
  const b = isValidRank(after) ? after : null;
  // 📖 Keep the task's own rank when it already fits the spot (dropped into an
  // empty column, or back where it was): its rank against all other tasks
  // stays, like Jira, and nothing needs to be written.
  if (isValidRank(current) && (a === null || a < current) && (b === null || current < b)) return current;
  if (a !== null && b !== null) {
    if (a < b) return generateKeyBetween(a, b);
    return generateKeyBetween(a, null);
  }
  if (a !== null) return generateKeyBetween(a, null);
  if (b !== null) return generateKeyBetween(null, b);
  return rankAfterAll(allRanks);
}
