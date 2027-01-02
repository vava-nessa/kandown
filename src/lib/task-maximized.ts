/**
 * @file Maximized open task (t110)
 * @description "Maximize" in the open task's top row makes the task as large
 * as possible: the board column on the left (TaskWorkspace sidebar) and the
 * filter row on top (CategoryFilterRow) disappear. The bar of minimized tasks
 * (MinimizedTaskBar) stays. While maximized the button reads "Restore" and
 * brings the normal size back (column and filters visible again).
 *  → Kept while switching tasks (bar, palette); reset when no task is open,
 *    so the next opened task starts in the normal size.
 *  → Not stored across reloads.
 *  → "Open in new tab" opens the task maximized: its URL carries
 *    `maximized=1`, which the new tab reads once at start and removes from
 *    the address bar, so a reload or "Copy URL" shows the normal size again.
 *
 * @functions
 *  → filterRowVisible: whether App shows the filter row (CategoryFilterRow)
 *  → withMaximizedParam: a task URL that opens maximized (Open in new tab)
 *  → takeMaximizedFromLocation: reads and removes that parameter at start
 *  → useTaskMaximized: small zustand store (maximized, setMaximized, toggle)
 *
 * @exports MAXIMIZED_PARAM, filterRowVisible, withMaximizedParam, takeMaximizedFromLocation, useTaskMaximized
 * @see src/components/TaskWorkspace.tsx
 * @see src/App.tsx
 */

import { create } from 'zustand';

/** Query parameter of a task URL that opens the task maximized. */
export const MAXIMIZED_PARAM = 'maximized';

/** Filter row on top: hidden in the archive view (as before) and while an
 *  open task is maximized. */
export function filterRowVisible(showArchives: boolean, taskOpen: boolean, maximized: boolean): boolean {
  return !showArchives && !(taskOpen && maximized);
}

/** The given absolute task URL with `maximized=1` added. */
export function withMaximizedParam(url: string): string {
  const next = new URL(url);
  next.searchParams.set(MAXIMIZED_PARAM, '1');
  return next.toString();
}

/** 📖 True when the page was opened with `maximized=1`. The parameter is
 *  removed from the address bar right away (no new history entry), so a
 *  reload shows the normal size and "Copy URL" never carries it. */
export function takeMaximizedFromLocation(): boolean {
  if (typeof window === 'undefined') return false;
  const url = new URL(window.location.href);
  if (url.searchParams.get(MAXIMIZED_PARAM) !== '1') return false;
  url.searchParams.delete(MAXIMIZED_PARAM);
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
  return true;
}

interface TaskMaximizedState {
  maximized: boolean;
  setMaximized: (maximized: boolean) => void;
  toggle: () => void;
}

export const useTaskMaximized = create<TaskMaximizedState>((set, get) => ({
  maximized: takeMaximizedFromLocation(),
  setMaximized: (maximized) => { if (get().maximized !== maximized) set({ maximized }); },
  toggle: () => set({ maximized: !get().maximized }),
}));
