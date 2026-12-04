/**
 * @file Write / Preview view of the plain text fields
 * @description With "Pure text" (config.ui.textEditor = 'plain') every text
 * field of the task window has two tabs, like GitHub: "Write" (plain text
 * field) and "Preview" (the markdown rendered, read only). Each field switches
 * on its own; the last chosen view is remembered in this browser and used for
 * every field when a task is opened.
 *
 * @functions
 *  → readTextView  — remembered view, 'write' when none (or unknown)
 *  → writeTextView — remember the chosen view
 * @exports TextView, TEXT_VIEW_STORAGE_KEY, readTextView, writeTextView
 */

export type TextView = 'write' | 'preview';

export const TEXT_VIEW_STORAGE_KEY = 'kandown:text-view';

export function readTextView(): TextView {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(TEXT_VIEW_STORAGE_KEY) === 'preview'
      ? 'preview'
      : 'write';
  } catch {
    return 'write';
  }
}

export function writeTextView(view: TextView): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(TEXT_VIEW_STORAGE_KEY, view);
  } catch {
    // 📖 Storage blocked (private mode): the view still switches, it is just not remembered.
  }
}
