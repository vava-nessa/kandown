/**
 * @file Minimized tasks (t91)
 * @description The bar of minimized tasks at the bottom of the board frame.
 *  → "Minimize" in an open task closes it and puts it into the bar.
 *  → The newest minimized task is on the LEFT, older ones to the right of it.
 *  → A click on an entry opens the task and removes it from the bar; × only
 *    removes it.
 *  → The bar survives a reload: kept in localStorage, one list per project.
 *  → Entry width: as wide as its text plus × (src/components/MinimizedTaskBar.tsx).
 *  → Open tasks and the bar (decision 15.12.2026):
 *    - A task opened from the bar (a click there, or its card / palette / URL
 *      while it is minimized) stays in the bar at its place while it is open;
 *      its entry carries the green frame. "Came from the bar" = is in the bar.
 *    - Another task opened while one is open: a task in the bar stays at its
 *      place. One not in the bar goes in leftmost when the other was opened
 *      from the bar (swap); opened any other way, it just closes.
 *    - Minimize: a task in the bar keeps its place, others go in leftmost.
 *    - Back (any other close): closed and out of the bar. `keepOnClose` marks
 *      the closes that are not Back (Minimize, switching after discarding).
 *    - × on the open task's entry: out of the bar only, the task stays open.
 *
 * @functions
 *  → storageKey: localStorage key per project
 *  → pushNewest: adds an id at the left end (no duplicates)
 *  → withoutId: removes an id
 *  → loadMinimized: reads the list of a project
 *  → useMinimizedTasks: small zustand store: ids of the current project, the
 *    task whose next close keeps it in the bar, the open view's switch handler
 *
 * @exports storageKey, pushNewest, withoutId, loadMinimized, useMinimizedTasks
 * @see src/components/MinimizedTaskBar.tsx
 * @see src/components/TaskWorkspace.tsx
 */

import { create } from 'zustand';

export function storageKey(project: string | null): string {
  return `kandown:minimized:${project ?? ''}`;
}

export function pushNewest(ids: string[], id: string): string[] {
  return [id, ...ids.filter(other => other !== id)];
}

export function withoutId(ids: string[], id: string): string[] {
  return ids.filter(other => other !== id);
}

export function loadMinimized(project: string | null): string[] {
  try {
    const raw = globalThis.localStorage?.getItem(storageKey(project));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

function saveMinimized(project: string | null, ids: string[]): void {
  try {
    globalThis.localStorage?.setItem(storageKey(project), JSON.stringify(ids));
  } catch {
    // 📖 Storage full or blocked: the bar still works for this page view.
  }
}

interface MinimizedState {
  project: string | null;
  ids: string[];
  /** Switches to the list of `project` (read from localStorage). */
  load: (project: string | null) => void;
  minimize: (id: string) => void;
  remove: (id: string) => void;
  /** Task whose next close is not a Back (Minimize, switching after
   * discarding edits): it stays in the bar. Null: a close removes it. */
  keepOnClose: string | null;
  setKeepOnClose: (id: string | null) => void;
  /** Switch handler of the open task view (saves or asks like switching in
   * the left column); null while no task is open. */
  switchTo: ((id: string) => Promise<void>) | null;
  setSwitchTo: (handler: ((id: string) => Promise<void>) | null) => void;
}

export const useMinimizedTasks = create<MinimizedState>((set, get) => ({
  project: null,
  ids: [],
  load: (project) => set({ project, ids: loadMinimized(project) }),
  minimize: (id) => {
    const ids = pushNewest(get().ids, id);
    saveMinimized(get().project, ids);
    set({ ids });
  },
  remove: (id) => {
    const ids = withoutId(get().ids, id);
    saveMinimized(get().project, ids);
    set({ ids });
  },
  keepOnClose: null,
  setKeepOnClose: (keepOnClose) => { if (get().keepOnClose !== keepOnClose) set({ keepOnClose }); },
  switchTo: null,
  setSwitchTo: (switchTo) => set({ switchTo }),
}));
