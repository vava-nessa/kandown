/**
 * @file Drop position tests
 * @description Dragging task B above task A must land B in front of A (the
 * global rank then gives B the higher rank). Indices are positions in the
 * column with the dragged card removed, as the move API expects.
 */

import { describe, expect, it } from 'vitest';
import { dropPosition, type CardBox } from '../drop-position';

const ids = ['A', 'B', 'C'];
const boxes: CardBox[] = [
  { id: 'A', top: 0, bottom: 40 },
  { id: 'B', top: 50, bottom: 90 },
  { id: 'C', top: 100, bottom: 140 },
];

describe('dropPosition', () => {
  it('drops B above A (pointer over the upper half of A)', () => {
    expect(dropPosition(ids, boxes, 5, 'B')).toEqual({ index: 0, beforeId: 'A', lineY: 0 });
  });

  it('drops A below C (pointer under the last card)', () => {
    expect(dropPosition(ids, boxes, 150, 'A')).toEqual({ index: 2, beforeId: null, lineY: 140 });
  });

  it('drops between B and C (pointer over the lower half of B)', () => {
    expect(dropPosition(ids, boxes, 85, 'A')).toEqual({ index: 1, beforeId: 'C', lineY: 100 });
  });

  it('places a card coming from another column at the pointer', () => {
    expect(dropPosition(ids, boxes, 60, 'X')).toEqual({ index: 1, beforeId: 'B', lineY: 50 });
  });

  it('drops into an empty column at index 0', () => {
    expect(dropPosition([], [], 30, 'X')).toEqual({ index: 0, beforeId: null, lineY: 0 });
  });

  it('keeps hidden (filtered) cards in place: dropping after the last visible card lands right behind it', () => {
    const all = ['A', 'H', 'B'];
    const visible: CardBox[] = [{ id: 'A', top: 0, bottom: 40 }];
    expect(dropPosition(all, visible, 60, 'B')).toEqual({ index: 1, beforeId: 'H', lineY: 40 });
  });
});
