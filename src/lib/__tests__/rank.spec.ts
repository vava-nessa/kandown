/**
 * @file Global task rank tests
 * @description Jira-style "Rank" by position: ranks are unique, ordered as
 * strings, and there is always room between two of them, so a move changes
 * only the moved task.
 */

import { describe, expect, it } from 'vitest';
import { compareRanks, generateKeyBetween, isValidRank } from '../rank';

describe('generateKeyBetween', () => {
  it('starts a board with a first rank and appends after it', () => {
    const first = generateKeyBetween(null, null);
    const second = generateKeyBetween(first, null);
    expect(compareRanks(first, second)).toBe(-1);
  });

  it('always finds a rank between two neighbours, even after many inserts in the same gap', () => {
    let low = generateKeyBetween(null, null);
    const high = generateKeyBetween(low, null);
    for (let i = 0; i < 200; i++) {
      const mid = generateKeyBetween(low, high);
      expect(compareRanks(low, mid)).toBe(-1);
      expect(compareRanks(mid, high)).toBe(-1);
      expect(isValidRank(mid)).toBe(true);
      low = mid;
    }
  });

  it('ranks before the first and after the last', () => {
    const a = generateKeyBetween(null, null);
    expect(compareRanks(generateKeyBetween(null, a), a)).toBe(-1);
    expect(compareRanks(a, generateKeyBetween(a, null))).toBe(-1);
  });

  it('keeps appended ranks short (new tasks go to the bottom)', () => {
    let last = generateKeyBetween(null, null);
    for (let i = 0; i < 1000; i++) last = generateKeyBetween(last, null);
    expect(last.length).toBeLessThanOrEqual(4);
  });

  it('keeps a random sequence of moves consistent with the visible order', () => {
    // 📖 Simulates dragging: pick a task, take it out, drop it at a random place,
    // give it a rank between its new neighbours. The rank order must always
    // equal the visual order and no rank may repeat.
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const order: { id: number; rank: string }[] = [];
    let last: string | null = null;
    for (let id = 0; id < 30; id++) {
      last = generateKeyBetween(last, null);
      order.push({ id, rank: last });
    }
    for (let step = 0; step < 500; step++) {
      const [moved] = order.splice(Math.floor(random() * order.length), 1);
      const at = Math.floor(random() * (order.length + 1));
      const before = at > 0 ? order[at - 1].rank : null;
      const after = at < order.length ? order[at].rank : null;
      moved.rank = generateKeyBetween(before, after);
      order.splice(at, 0, moved);
      const sorted = [...order].sort((x, y) => compareRanks(x.rank, y.rank));
      expect(sorted.map(t => t.id)).toEqual(order.map(t => t.id));
      expect(new Set(order.map(t => t.rank)).size).toBe(order.length);
    }
  });

  it('refuses neighbours in the wrong order', () => {
    const a = generateKeyBetween(null, null);
    const b = generateKeyBetween(a, null);
    expect(() => generateKeyBetween(b, a)).toThrow();
  });
});

describe('isValidRank', () => {
  it('accepts generated ranks and rejects other values', () => {
    expect(isValidRank(generateKeyBetween(null, null))).toBe(true);
    expect(isValidRank('')).toBe(false);
    expect(isValidRank(3)).toBe(false);
    expect(isValidRank('a0 ')).toBe(false);
    expect(isValidRank('P4')).toBe(false);
  });
});
