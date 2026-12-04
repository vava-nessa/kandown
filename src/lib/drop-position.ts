/**
 * @file Drop position inside a board column
 * @description Where a dragged card lands: before the first card whose middle
 * lies below the pointer. Gives the index the move API expects (position in
 * the target column with the dragged card removed) and the y position for the
 * drop line.
 *
 * 📖 Needed for the global rank (src/lib/rank.ts): dragging task B above task
 * A must give B the higher rank, so a drop carries its position. Before, a
 * drop only worked across columns and always appended at the bottom.
 *
 * @functions
 *  → dropPosition — index + line position for a pointer y
 * @exports CardBox, DropPosition, dropPosition
 */

export interface CardBox {
  id: string;
  top: number;
  bottom: number;
}

export interface DropPosition {
  /** Index in `columnIds` without the dragged card. */
  index: number;
  /** Card the dropped card goes in front of, null = at the end. */
  beforeId: string | null;
  /** Where to draw the drop line (same coordinates as the boxes). */
  lineY: number;
}

/**
 * @param columnIds All task ids of the column in order (also filtered-out ones).
 * @param boxes Visible cards of the column, top to bottom.
 * @param pointerY Pointer position, same coordinates as the boxes.
 * @param draggedId The card being dragged (ignored as a neighbour).
 */
export function dropPosition(columnIds: string[], boxes: CardBox[], pointerY: number, draggedId: string): DropPosition {
  const others = columnIds.filter(id => id !== draggedId);
  const visible = boxes.filter(box => box.id !== draggedId && others.includes(box.id));
  const before = visible.find(box => (box.top + box.bottom) / 2 > pointerY) ?? null;
  if (before) {
    return { index: others.indexOf(before.id), beforeId: before.id, lineY: before.top };
  }
  const last = visible[visible.length - 1];
  // 📖 After the last visible card: right behind it in the full list, so a
  // search filter that hides later cards does not jump the drop to the end.
  const index = last ? others.indexOf(last.id) + 1 : others.length;
  return { index, beforeId: others[index] ?? null, lineY: last ? last.bottom : 0 };
}
