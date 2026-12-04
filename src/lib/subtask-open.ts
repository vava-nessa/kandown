/**
 * @file Pinned subtasks: what counts as a click outside
 * @description A clicked subtask stays open until a click outside the
 * Subtasks area (src/components/SubtaskItem.tsx). Clicks into BlockNote's
 * menus and toolbars of the description editor render outside the area (in
 * portals on <body>) but belong to the editing, so they do not count.
 *
 * @functions
 *  → subtaskClickIsOutside — true when the click closes pinned subtasks
 * @exports subtaskClickIsOutside
 */

export function subtaskClickIsOutside(target: EventTarget | null, area: Element | null): boolean {
  if (!area || !(target instanceof Node)) return false;
  if (area.contains(target)) return false;
  const element = target instanceof Element ? target : target.parentElement;
  if (element?.closest('.bn-container, .bn-ui-container, [class*="bn-"], [data-floating-ui-portal], .mantine-Popover-dropdown, .mantine-Menu-dropdown')) {
    return false;
  }
  return true;
}
