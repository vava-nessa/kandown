/**
 * @file Single-line title tests
 * @description Titles of tasks and subtasks never contain line breaks.
 */

import { describe, expect, it } from 'vitest';
import { singleLine } from '../single-line';

describe('singleLine', () => {
  it('turns a line break into one space', () => {
    expect(singleLine('Farbe\nprüfen')).toBe('Farbe prüfen');
  });

  it('handles Windows and old Mac line endings and several breaks in a row', () => {
    expect(singleLine('a\r\nb\rc\n\n\nd')).toBe('a b c d');
  });

  it('swallows the spaces around a break instead of doubling them', () => {
    expect(singleLine('Farbe  \n  prüfen')).toBe('Farbe prüfen');
  });

  it('leaves titles without breaks untouched, including inner and edge spaces', () => {
    expect(singleLine(' Farbe  prüfen ')).toBe(' Farbe  prüfen ');
  });
});
