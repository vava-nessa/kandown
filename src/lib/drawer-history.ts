/**
 * @file Undo history for the open task window
 * @description One undo/redo history for everything edited in an open task:
 * title, description, subtasks (add, remove, text, checkbox), category, column (t98),
 * report. Cmd+Z steps back through all of it, whatever field had the focus.
 *
 * 📖 Why one history for the whole window. Each field used to undo on its own
 * (the description editor its own history, inputs the browser's), and
 * checking a subtask could not be undone at all: two Cmd+Z after "type a
 * subtask, check it" emptied the text and left a checked, empty subtask.
 *
 * 📖 Steps. Typing in one text field without a pause of GROUP_MS is one step.
 * Every other change (a checkbox, adding or removing a subtask, moving to
 * another field) is its own step. The history starts when the task opens and
 * ends when it closes.
 *
 * @functions
 *  → emptyHistory      — a fresh history
 *  → changePath        — where two snapshots first differ ("subtasks.1.done")
 *  → recordChange      — remember the state before a change, grouping typing
 *  → undoStep / redoStep — move one step back or forward
 * @exports DrawerHistory, emptyHistory, changePath, recordChange, undoStep, redoStep, GROUP_MS, MAX_STEPS
 */

/** Typing pauses shorter than this stay in the same undo step. */
export const GROUP_MS = 1000;
/** Oldest steps are dropped beyond this many. */
export const MAX_STEPS = 200;

export interface DrawerHistory<T> {
  past: T[];
  future: T[];
  /** Path and time of the last recorded change, for grouping typing. */
  lastPath: string | null;
  lastAt: number;
  /** True when the last change edited a text value (only those group). */
  lastWasText: boolean;
}

export function emptyHistory<T>(): DrawerHistory<T> {
  return { past: [], future: [], lastPath: null, lastAt: 0, lastWasText: false };
}

interface Difference {
  path: string;
  text: boolean;
}

/**
 * 📖 First difference between two plain JSON-like values. An array that
 * changes length is a structural change at the array's own path (adding or
 * removing a subtask), never a text edit.
 */
function firstDifference(a: unknown, b: unknown, path: string): Difference | null {
  if (Object.is(a, b)) return null;
  // 📖 Comments of the task are one string, but each sent, changed or deleted comment is its own step.
  if (typeof a === 'string' && typeof b === 'string') return { path, text: path !== 'frontmatter.comments' };
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return { path, text: false };
    for (let i = 0; i < a.length; i++) {
      const d = firstDifference(a[i], b[i], path ? `${path}.${i}` : String(i));
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a as object), ...Object.keys(b as object)]);
    for (const key of [...keys].sort()) {
      const d = firstDifference((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], path ? `${path}.${key}` : key);
      if (d) return d;
    }
    return null;
  }
  return { path, text: false };
}

/** Where `before` and `after` first differ, or null when they are equal. */
export function changePath(before: unknown, after: unknown): string | null {
  return firstDifference(before, after, '')?.path ?? null;
}

/**
 * 📖 Records that the window changed from `before` to `after` at time `now`.
 * Continued typing in the same text field within GROUP_MS keeps the existing
 * step (its "before" is already on the stack); anything else pushes `before`
 * as a new step. A new change always clears the redo stack.
 */
export function recordChange<T>(history: DrawerHistory<T>, before: T, after: T, now: number): DrawerHistory<T> {
  const diff = firstDifference(before, after, '');
  if (!diff) return history;
  const continuesTyping = diff.text
    && history.lastWasText
    && history.lastPath === diff.path
    && now - history.lastAt < GROUP_MS
    && history.past.length > 0;
  const past = continuesTyping ? history.past : [...history.past, before].slice(-MAX_STEPS);
  return { past, future: [], lastPath: diff.path, lastAt: now, lastWasText: diff.text };
}

/** One step back: returns the state to restore, or null when nothing is left. */
export function undoStep<T>(history: DrawerHistory<T>, current: T): { history: DrawerHistory<T>; state: T } | null {
  if (history.past.length === 0) return null;
  const state = history.past[history.past.length - 1];
  return {
    state,
    history: { past: history.past.slice(0, -1), future: [...history.future, current], lastPath: null, lastAt: 0, lastWasText: false },
  };
}

/** One step forward again (after undo). */
export function redoStep<T>(history: DrawerHistory<T>, current: T): { history: DrawerHistory<T>; state: T } | null {
  if (history.future.length === 0) return null;
  const state = history.future[history.future.length - 1];
  return {
    state,
    history: { past: [...history.past, current], future: history.future.slice(0, -1), lastPath: null, lastAt: 0, lastWasText: false },
  };
}
