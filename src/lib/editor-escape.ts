/**
 * @file Escape inside the description editor
 * @description Decides whether Esc pressed inside a BlockNote editor closes
 * the task window (like the OK button) or belongs to the editor.
 *
 * 📖 BlockNote swallows the first Esc (it only ends editing), so closing a
 * task from the description took two Esc while every other field took one.
 * The rule now: one Esc closes, unless a BlockNote menu or toolbar is open
 * (slash menu, formatting toolbar, link toolbar, color picker...). Then Esc
 * stays with BlockNote and closes that menu first.
 *
 * @functions
 *  → blockNoteMenuOpen        — is any BlockNote menu/toolbar shown?
 *  → escapeClosesFromEditor   — Esc target is in an editor and no menu is open
 * @exports BLOCKNOTE_MENU_SELECTOR, blockNoteMenuOpen, escapeClosesFromEditor
 */

/** BlockNote (mantine) menus, toolbars and popovers that Esc must close first. */
export const BLOCKNOTE_MENU_SELECTOR = [
  '.bn-suggestion-menu',
  '.bn-grid-suggestion-menu',
  '.bn-toolbar',
  '.bn-link-toolbar',
  '.bn-menu-dropdown',
  '.bn-popover-content',
  '.bn-form-popover',
  '.bn-color-picker-dropdown',
  '.bn-panel-popover',
  '.bn-table-handle-menu',
].join(', ');

function shown(element: Element, doc: Document): boolean {
  if (element.closest('[hidden]')) return false;
  const view = doc.defaultView;
  if (!view) return true;
  const style = view.getComputedStyle(element);
  return style.display !== 'none' && style.visibility !== 'hidden';
}

export function blockNoteMenuOpen(doc: Document): boolean {
  return Array.from(doc.querySelectorAll(BLOCKNOTE_MENU_SELECTOR)).some(element => shown(element, doc));
}

export function escapeClosesFromEditor(target: EventTarget | null, doc: Document): boolean {
  const element = target && typeof (target as Element).closest === 'function' ? (target as Element) : null;
  if (!element || !element.closest('.bn-editor')) return false;
  return !blockNoteMenuOpen(doc);
}
