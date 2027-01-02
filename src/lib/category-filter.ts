/**
 * @file Category filter row: categories, counts, remembered choice
 * @description Categories no longer form stacks on the board (they moved
 * tasks out of rank order). Instead a row above the columns lists every
 * category with its task count; clicking one filters the board to it, several
 * can be on at once (a task matches when it has any of them). The choice is
 * remembered per board in this browser.
 *
 * @functions
 *  → boardCategories          — categories on the board with counts, A→Z
 *  → toggleCategory           — filter list with one category switched
 *  → categoryFilterStorageKey — localStorage key per board
 *  → readCategoryFilter       — remembered categories that still exist
 *  → writeCategoryFilter      — remember the current choice
 *  → priorityKey              — 'P1'…'P4', or 'none' for a task without priority
 *  → boardPriorities          — P1…P4 and None with counts (always all five)
 *  → togglePriority           — priority filter list with one entry switched
 *  → readPriorityFilter / writePriorityFilter — remembered per board
 *  → boardElements            — Element values with counts (same rules as categories)
 *  → passesChipFilters        — does a task pass the category, priority and element chips?
 *  → countWithout             — tasks without a value ("None" chip; filter value NONE_VALUE)
 * @exports BoardCategory, boardCategories, toggleCategory, categoryFilterStorageKey, readCategoryFilter, writeCategoryFilter, PriorityFilterKey, PRIORITY_FILTER_KEYS, priorityKey, boardPriorities, togglePriority, priorityFilterStorageKey, readPriorityFilter, writePriorityFilter, passesChipFilters, boardElements, NONE_VALUE, countWithout
 *
 * 📖 Priority (Kandown's P1–P4 field, not the rank) works the same way:
 * chips P1, P2, P3, P4 and None (tasks without a priority), several at once.
 * The row stays visible with an open task, and the left side follows it.
 */

export interface BoardCategory {
  /** Display form (first spelling seen). */
  label: string;
  /** Case-folded key (`WEB` and `web` are one category). */
  key: string;
  count: number;
}

export function boardCategories(columns: Array<{ tasks: Array<{ category?: string | null }> }>): BoardCategory[] {
  return boardValues(columns, task => task.category);
}

/** 📖 Element values on the board with counts, A→Z (same rules as categories).
 * t96: a task with several Elements counts once for each of them. */
export function boardElements(columns: Array<{ tasks: Array<{ element?: string | null; elements?: string[] }> }>): BoardCategory[] {
  return boardValues(columns, task => task.elements ?? task.element);
}

function boardValues<T>(columns: Array<{ tasks: T[] }>, pick: (task: T) => string | string[] | null | undefined): BoardCategory[] {
  const byKey = new Map<string, BoardCategory>();
  for (const column of columns) {
    for (const task of column.tasks) {
      const picked = pick(task);
      const labels = Array.isArray(picked) ? picked : [picked];
      const seen = new Set<string>();
      for (const raw of labels) {
        const label = (raw ?? '').trim();
        if (!label) continue;
        const key = label.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const entry = byKey.get(key);
        if (entry) entry.count += 1;
        else byKey.set(key, { label, key, count: 1 });
      }
    }
  }
  return [...byKey.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/** 📖 Filter value for "None": tasks without a Category / Element. */
export const NONE_VALUE = '__none__';

/** 📖 Tasks without a value (Category or Element), for the "None" chip. */
export function countWithout<T>(columns: Array<{ tasks: T[] }>, pick: (task: T) => string | null | undefined): number {
  let count = 0;
  for (const column of columns) for (const task of column.tasks) if (!(pick(task) ?? '').trim()) count += 1;
  return count;
}

export function toggleCategory(selected: string[], label: string): string[] {
  const key = label.trim().toLowerCase();
  return selected.some(entry => entry.trim().toLowerCase() === key)
    ? selected.filter(entry => entry.trim().toLowerCase() !== key)
    : [...selected, label];
}

export function categoryFilterStorageKey(board: string | null | undefined, kind: 'category' | 'element' = 'category'): string {
  return `kandown:${kind}-filter:${board || 'default'}`;
}

/** 📖 Categories that no longer exist are dropped: no hidden filter without a chip to switch it off. */
export function readCategoryFilter(board: string | null | undefined, existing: BoardCategory[], kind: 'category' | 'element' = 'category'): string[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = JSON.parse(localStorage.getItem(categoryFilterStorageKey(board, kind)) ?? '[]') as unknown;
    if (!Array.isArray(raw)) return [];
    const byKey = new Map(existing.map(category => [category.key, category.label]));
    byKey.set(NONE_VALUE, NONE_VALUE);
    return raw
      .filter((entry): entry is string => typeof entry === 'string')
      .map(entry => byKey.get(entry.trim().toLowerCase()))
      .filter((label): label is string => !!label);
  } catch {
    return [];
  }
}

export function writeCategoryFilter(board: string | null | undefined, selected: string[], kind: 'category' | 'element' = 'category'): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(categoryFilterStorageKey(board, kind), JSON.stringify(selected));
  } catch {
    // 📖 Storage blocked: the filter still works, it is just not remembered.
  }
}

export type PriorityFilterKey = 'P1' | 'P2' | 'P3' | 'P4' | 'none';

export const PRIORITY_FILTER_KEYS: PriorityFilterKey[] = ['P1', 'P2', 'P3', 'P4', 'none'];

export function priorityKey(task: { priority?: string | null }): PriorityFilterKey {
  const value = (task.priority ?? '').toUpperCase();
  return (PRIORITY_FILTER_KEYS as string[]).includes(value) && value !== 'NONE' ? value as PriorityFilterKey : 'none';
}

export function boardPriorities(columns: Array<{ tasks: Array<{ priority?: string | null }> }>): Array<{ key: PriorityFilterKey; count: number }> {
  const counts = new Map<PriorityFilterKey, number>(PRIORITY_FILTER_KEYS.map(key => [key, 0]));
  for (const column of columns) {
    for (const task of column.tasks) {
      const key = priorityKey(task);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
  }
  return PRIORITY_FILTER_KEYS.map(key => ({ key, count: counts.get(key) ?? 0 }));
}

export function togglePriority(selected: string[], key: PriorityFilterKey): PriorityFilterKey[] {
  const current = selected.filter((entry): entry is PriorityFilterKey => (PRIORITY_FILTER_KEYS as string[]).includes(entry));
  return current.includes(key) ? current.filter(entry => entry !== key) : [...current, key];
}

export function priorityFilterStorageKey(board: string | null | undefined): string {
  return `kandown:priority-filter:${board || 'default'}`;
}

export function readPriorityFilter(board: string | null | undefined): PriorityFilterKey[] {
  try {
    if (typeof localStorage === 'undefined') return [];
    const raw = JSON.parse(localStorage.getItem(priorityFilterStorageKey(board)) ?? '[]') as unknown;
    return Array.isArray(raw)
      ? raw.filter((entry): entry is PriorityFilterKey => (PRIORITY_FILTER_KEYS as unknown[]).includes(entry))
      : [];
  } catch {
    return [];
  }
}

export function writePriorityFilter(board: string | null | undefined, selected: string[]): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(priorityFilterStorageKey(board), JSON.stringify(selected));
  } catch {
    // 📖 Storage blocked: the filter still works, it is just not remembered.
  }
}

/** 📖 Empty lists filter nothing; all lists must pass. Category and Priority:
 * a task passes on ANY entry. Element (t96): the task must have ALL chosen
 * Elements (Kandown + Player shows only tasks carrying both); "None" passes
 * tasks without any Element. */
export function passesChipFilters(
  task: { category?: string | null; priority?: string | null; element?: string | null; elements?: string[] },
  categories: string[],
  priorities: string[],
  elements: string[] = [],
): boolean {
  // 📖 NONE_VALUE matches tasks without a value.
  const matches = (wanted: string[], value: string | null | undefined) => {
    const key = (value ?? '').trim().toLowerCase();
    return wanted.some(entry => (entry === NONE_VALUE ? key === '' : entry.trim().toLowerCase() === key));
  };
  if (categories.length > 0 && !matches(categories, task.category)) return false;
  if (elements.length > 0) {
    const own = (task.elements ?? (task.element ? [task.element] : []))
      .map(value => value.trim().toLowerCase())
      .filter(Boolean);
    const hasAll = elements.every(entry =>
      entry === NONE_VALUE ? own.length === 0 : own.includes(entry.trim().toLowerCase()));
    if (!hasAll) return false;
  }
  if (priorities.length > 0 && !priorities.includes(priorityKey(task))) return false;
  return true;
}
