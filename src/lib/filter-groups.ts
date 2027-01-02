/**
 * @file Which properties the filter row offers
 * @description The gear at the right of the filter row switches Category,
 * Element, Priority and Text (t136) on or off in the row. Remembered in this browser only
 * (user choice). A hidden property's filter is reset, so no invisible filter
 * stays active.
 *
 * @functions
 *  → readFilterGroups  — visible properties (all when nothing is stored)
 *  → writeFilterGroups — remember the choice
 * @exports FilterGroup, FILTER_GROUPS, FILTER_GROUPS_STORAGE_KEY, readFilterGroups, writeFilterGroups
 */

export const FILTER_GROUPS = ['category', 'element', 'priority', 'text'] as const;
export type FilterGroup = typeof FILTER_GROUPS[number];

export const FILTER_GROUPS_STORAGE_KEY = 'kandown:filter-groups';

export function readFilterGroups(): Record<FilterGroup, boolean> {
  const all = { category: true, element: true, priority: true, text: true };
  try {
    if (typeof localStorage === 'undefined') return all;
    const raw = JSON.parse(localStorage.getItem(FILTER_GROUPS_STORAGE_KEY) ?? 'null') as unknown;
    if (!raw || typeof raw !== 'object') return all;
    for (const group of FILTER_GROUPS) {
      const value = (raw as Record<string, unknown>)[group];
      if (typeof value === 'boolean') all[group] = value;
    }
    return all;
  } catch {
    return all;
  }
}

export function writeFilterGroups(groups: Record<FilterGroup, boolean>): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(FILTER_GROUPS_STORAGE_KEY, JSON.stringify(groups));
  } catch {
    // 📖 Storage blocked: the choice still applies until reload.
  }
}
