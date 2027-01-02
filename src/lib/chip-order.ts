/**
 * @file A–Z order of Category and Element values on the board
 * @description The color step of a value (src/lib/chip-styles.ts) is its
 * position in the A–Z list of all values of that property on the board.
 * Cached per board state, so every chip on the page shares one computation.
 *
 * @functions
 *  → chipOrder    — { category: keys A–Z, element: keys A–Z } for the columns
 *  → useChipOrder — the list for one property, from the store
 * @exports chipOrder, useChipOrder
 */

import { useStore } from './store';
import { boardCategories, boardElements } from './category-filter';
import { categoryStyleKey, elementStyleKey } from './chip-styles';

type Order = { category: string[]; element: string[] };
const cache = new WeakMap<object, Order>();

export function chipOrder(columns: Parameters<typeof boardCategories>[0] & Parameters<typeof boardElements>[0]): Order {
  const hit = cache.get(columns);
  if (hit) return hit;
  const order: Order = {
    category: [...new Set(boardCategories(columns).map(entry => categoryStyleKey(entry.label)))].sort(),
    element: [...new Set(boardElements(columns).map(entry => elementStyleKey(entry.label)))].sort(),
  };
  cache.set(columns, order);
  return order;
}

export function useChipOrder(kind: 'category' | 'element'): string[] {
  const columns = useStore(s => s.columns);
  return chipOrder(columns)[kind];
}
