/**
 * @file Column title and bar colors
 * @description The column color (column menu, config.board.columnColors)
 * colors the column title and a bar on top of the column. Black follows the
 * text color (readable in dark mode); no color (gray) keeps the normal title.
 */

import { describe, expect, it } from 'vitest';
import { columnBarColor, columnTitleColor } from '../columnUtils';

describe('column colors', () => {
  it('uses the full color for title and bar', () => {
    expect(columnTitleColor('blue')).toBe('rgba(59,130,246,1)');
    expect(columnBarColor('green')).toBe('rgba(34,197,94,1)');
    expect(columnTitleColor('violet')).toBe('rgba(139,92,246,1)');
    expect(columnBarColor('sky')).toBe('rgba(14,165,233,1)');
  });

  it('black follows the text color, no color keeps the normal title', () => {
    expect(columnTitleColor('black')).toBeUndefined();
    expect(columnBarColor('black')).toBe('hsl(var(--foreground))');
    expect(columnTitleColor('gray')).toBeUndefined();
    expect(columnTitleColor(undefined)).toBeUndefined();
  });
});
