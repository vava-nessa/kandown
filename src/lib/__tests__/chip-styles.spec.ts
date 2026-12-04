/**
 * @file Chip colors, None filter, link addresses, scroll hold
 * @description Each property has a color family (Category blue, Element green,
 * Priority red); values get steps light → dark (A–Z, P1 strongest), mixed with
 * white / black by design. Own color and symbol per value in Settings → Colors. "None" filters
 * tasks without a value. "www.link.de" becomes a link. Switching Write →
 * Preview does not scroll the task window.
 *
 * @vitest-environment jsdom
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { CHIP_ICON_CHOICES, COLUMN_COLOR_BASE, FAMILY_BASE, MAX_STRENGTH, categoryChipLook, elementChipLook, priorityChipFill, stepStrength } from '../chip-styles';
import { DEFAULT_CHIP_FAMILIES, normalizeChipFamilies, normalizeChipStyles } from '../chip-style-config';
import { chipOrder } from '../chip-order';
import { normalizeKandownConfig } from '../config';
import { NONE_VALUE, countWithout, passesChipFilters } from '../category-filter';
import { linkAddress } from '../attachments';
import { holdScroll } from '../keep-scroll';

describe('color families', () => {
  it('steps light (20 %) → dark (75 %) in A–Z order; a single value sits in the middle', () => {
    expect([0, 1, 2, 3, 4].map(i => stepStrength(i, 5))).toEqual([20, 34, 48, 61, 75]);
    expect(stepStrength(0, 1)).toBe(48);
    expect(stepStrength(-1, 3)).toBe(48);
    expect(MAX_STRENGTH).toBe(75);
  });

  it('mixes the family color with white (light) or black (dark) through --chip-mix', () => {
    const order = ['BUG', 'FEATURE', 'OPTIK'];
    expect(categoryChipLook('feature', undefined, 'blue', order).background)
      .toBe(`color-mix(in srgb, ${FAMILY_BASE.blue} 48%, var(--chip-mix))`);
    expect(elementChipLook('Export', undefined, 'green', ['clip-editor', 'export']).background)
      .toBe(`color-mix(in srgb, ${FAMILY_BASE.green} 75%, var(--chip-mix))`);
  });

  it('priority: P1 strongest, None gray', () => {
    expect(priorityChipFill('P1', 'red')).toBe(`color-mix(in srgb, ${FAMILY_BASE.red} 75%, var(--chip-mix))`);
    expect(priorityChipFill('P4', 'red')).toBe(`color-mix(in srgb, ${FAMILY_BASE.red} 20%, var(--chip-mix))`);
    expect(priorityChipFill('none', 'red')).toContain(FAMILY_BASE.gray);
  });

  it("a value's own color and symbol win; symbol 'none' removes it", () => {
    const styles = { BUG: { color: 'violet' as const, icon: 'bug' }, OPTIK: { icon: 'none' } };
    const bug = categoryChipLook('bug', styles, 'blue', ['BUG', 'OPTIK']);
    expect(bug.background).toContain(COLUMN_COLOR_BASE.violet);
    expect(bug.icon).toBe(CHIP_ICON_CHOICES.find(choice => choice.name === 'bug')!.icon);
    expect(categoryChipLook('OPTIK', styles, 'blue', ['BUG', 'OPTIK']).icon).toBeNull();
  });

  it('keeps only valid settings in the board config, families included', () => {
    expect(normalizeChipStyles({ BUG: { color: 'red', icon: 'bug' }, X: { color: 'neon' }, Y: 'red' }, true)).toEqual({ BUG: { color: 'red', icon: 'bug' } });
    expect(normalizeChipStyles({ a: { color: 'green', icon: 'bug' } }, false)).toEqual({ a: { color: 'green' } });
    expect(normalizeChipFamilies({ category: 'violet', element: 'neon', priority: 'orange' })).toEqual({ category: 'violet', priority: 'orange' });
    expect(DEFAULT_CHIP_FAMILIES).toEqual({ category: 'blue', element: 'green', priority: 'red' });
    const config = normalizeKandownConfig({ board: { chipFamilies: { category: 'teal' }, categoryStyles: { BUG: { color: 'blue', icon: 'none' } } } });
    expect(config.board.chipFamilies).toEqual({ category: 'teal' });
    expect(config.board.categoryStyles).toEqual({ BUG: { color: 'blue', icon: 'none' } });
  });

  it('A–Z order per board, shared by all chips', () => {
    const columns = [{ name: 'B', tasks: [{ category: 'Optik', element: 'Export' }, { category: 'BUG', element: 'clip-editor' }, { category: 'bug' }] }];
    const order = chipOrder(columns as never);
    expect(order.category).toEqual(['BUG', 'OPTIK']);
    expect(order.element).toEqual(['clip-editor', 'export']);
    expect(chipOrder(columns as never)).toBe(order);
  });
});

describe('None in the Category and Element filters', () => {
  it('matches tasks without a value, alone or together with values', () => {
    expect(passesChipFilters({ category: null }, [NONE_VALUE], [])).toBe(true);
    expect(passesChipFilters({ category: 'BUG' }, [NONE_VALUE], [])).toBe(false);
    expect(passesChipFilters({ category: 'BUG' }, [NONE_VALUE, 'bug'], [])).toBe(true);
    expect(passesChipFilters({ element: '' }, [], [], [NONE_VALUE])).toBe(true);
    expect(passesChipFilters({ element: 'Export' }, [], [], [NONE_VALUE])).toBe(false);
    expect(countWithout([{ tasks: [{ category: 'A' }, { category: null }, { category: ' ' }] }], task => task.category)).toBe(2);
  });
});

describe('+ Link address', () => {
  it('adds https:// like a browser and refuses non-addresses', () => {
    expect(linkAddress('www.link.de')).toBe('https://www.link.de');
    expect(linkAddress(' http://www.google.de ')).toBe('http://www.google.de');
    expect(linkAddress('example.com:8080/x')).toBe('https://example.com:8080/x');
    expect(linkAddress('Beschreibung')).toBeNull();
    expect(linkAddress('zwei worte.de')).toBeNull();
    expect(linkAddress('')).toBeNull();
    expect(linkAddress('javascript:alert(1)')).toBeNull();
  });
});

describe('no scrolling when switching Write → Preview', () => {
  afterEach(() => vi.useRealTimers());

  it('puts the scroll position back while the preview mounts', () => {
    vi.useFakeTimers();
    const box = document.createElement('div');
    box.scrollTop = 0;
    const stop = holdScroll(box, 600);
    box.scrollTop = 27;
    box.dispatchEvent(new Event('scroll'));
    expect(box.scrollTop).toBe(0);
    vi.advanceTimersByTime(700);
    box.scrollTop = 40;
    box.dispatchEvent(new Event('scroll'));
    expect(box.scrollTop).toBe(40);
    stop();
  });
});
