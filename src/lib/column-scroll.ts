/**
 * @file Remember how far each board column is scrolled
 * @description Opening a task replaces the board by the open-task view, whose
 * left side builds the same columns again. A new list starts at the top, so a
 * click on task 50 of a long Backlog threw the user back to task 1. Every
 * column list writes its position here while it scrolls and takes it back
 * when it is built again, in both directions (open and Back).
 *
 * 📖 t145: view state only, kept in memory per project and column. It is not
 * task state, so nothing is saved to disk and a page reload starts at the top.
 *
 * @functions
 *  → rememberColumnScroll: store the position of one column
 *  → recallColumnScroll: last known position, 0 when the column is unknown
 *  → forgetColumnScrolls: drop everything (tests)
 * @exports rememberColumnScroll, recallColumnScroll, forgetColumnScrolls
 * @see src/components/Column.tsx
 */

const positions = new Map<string, number>();

const keyOf = (project: string | null, column: string) => JSON.stringify([project, column]);

export function rememberColumnScroll(project: string | null, column: string, top: number): void {
  positions.set(keyOf(project, column), top);
}

export function recallColumnScroll(project: string | null, column: string): number {
  return positions.get(keyOf(project, column)) ?? 0;
}

export function forgetColumnScrolls(): void {
  positions.clear();
}
