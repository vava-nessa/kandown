/**
 * @file Colors and symbols of Category, Element and Priority chips
 * @description Each property has a color family (Settings → Colors; defaults:
 * Category blue, Element green, Priority red). Its values get steps of that
 * family from light to dark, in A–Z order (Priority: P1 strongest), so a
 * glance tells which property a chip belongs to and neighbours stay
 * distinguishable. A step is the family color mixed with the page: with white
 * in the light design, with black in the dark design, at most 75 % color.
 * Text is black in the light design, white in the dark one (CSS variables
 * --chip-mix / --chip-text in globals.css). A value can still get its own
 * color (and Categories a symbol) in Settings → Colors.
 *
 * @functions
 *  → categoryStyleKey / elementStyleKey — config key of a value
 *  → stepStrength      — color share of step i of n (20…75 %)
 *  → chipFill          — background for a base color at a strength
 *  → categoryChipLook  — background and icon of a Category chip
 *  → elementChipLook   — background of an Element chip
 *  → priorityChipFill  — background of a Priority chip (P1 strongest, None gray)
 * @exports ChipStyle, CHIP_ICON_CHOICES, FAMILY_BASE, COLUMN_COLOR_BASE, MIN_STRENGTH, MAX_STRENGTH, categoryStyleKey, elementStyleKey, stepStrength, chipFill, categoryChipLook, elementChipLook, priorityChipFill
 */

import type { TablerIcon } from '@tabler/icons-react';
import { CATEGORY_ICONS, hashString } from './category-color';
import type { ColumnColor } from './types';
import { CHIP_ICON_NAMES as ICON_NAMES, type ChipFamily, type ChipStyle } from './chip-style-config';

export type { ChipStyle } from './chip-style-config';

/** 📖 The 17 symbols Kandown picks from by name, with names for the setting. */
export const CHIP_ICON_CHOICES: ReadonlyArray<{ name: string; icon: TablerIcon }> =
  ICON_NAMES.map((name, i) => ({ name, icon: CATEGORY_ICONS[i]! }));

export const FAMILY_BASE: Record<ChipFamily, string> = {
  blue: '#2563eb', green: '#16a34a', red: '#dc2626', orange: '#ea580c', violet: '#7c3aed',
  teal: '#0d9488', yellow: '#ca8a04', pink: '#db2777', gray: '#6b7280',
};

/** 📖 Base colors for a value's own color (same names as the column colors). */
export const COLUMN_COLOR_BASE: Record<ColumnColor, string> = {
  red: '#dc2626', orange: '#ea580c', amber: '#d97706', yellow: '#ca8a04', lime: '#65a30d', green: '#16a34a',
  emerald: '#059669', teal: '#0d9488', cyan: '#0891b2', sky: '#0284c7', blue: '#2563eb', indigo: '#4f46e5',
  violet: '#7c3aed', purple: '#9333ea', fuchsia: '#c026d3', pink: '#db2777', rose: '#e11d48', slate: '#475569',
  gray: '#6b7280', zinc: '#52525b', black: '#111111', blackTransparent: '#111111',
};

export const MIN_STRENGTH = 20;
export const MAX_STRENGTH = 75;

export function categoryStyleKey(label: string): string {
  return label.trim().toUpperCase();
}

export function elementStyleKey(label: string): string {
  return label.trim().toLowerCase();
}

/** 📖 Step i of n, light (20 %) → dark (75 %). A single value sits in the middle. */
export function stepStrength(index: number, count: number): number {
  if (count <= 1 || index < 0) return Math.round((MIN_STRENGTH + MAX_STRENGTH) / 2);
  return Math.round(MIN_STRENGTH + ((MAX_STRENGTH - MIN_STRENGTH) * Math.min(index, count - 1)) / (count - 1));
}

/** 📖 --chip-mix is white (light design) or black (dark design). */
export function chipFill(base: string, strength: number): string {
  return `color-mix(in srgb, ${base} ${strength}%, var(--chip-mix))`;
}

export function categoryChipLook(
  label: string,
  styles: Record<string, ChipStyle> | undefined,
  family: ChipFamily,
  order: string[],
): { background: string; icon: TablerIcon | null } {
  const key = categoryStyleKey(label);
  const style = styles?.[key];
  const base = style?.color ? COLUMN_COLOR_BASE[style.color] : FAMILY_BASE[family];
  const icon = style?.icon === 'none'
    ? null
    : CHIP_ICON_CHOICES.find(choice => choice.name === style?.icon)?.icon
      ?? CATEGORY_ICONS[hashString(key) % CATEGORY_ICONS.length]
      ?? null;
  return { background: chipFill(base, stepStrength(order.indexOf(key), order.length)), icon };
}

export function elementChipLook(
  label: string,
  styles: Record<string, ChipStyle> | undefined,
  family: ChipFamily,
  order: string[],
): { background: string } {
  const key = elementStyleKey(label);
  const style = styles?.[key];
  const base = style?.color ? COLUMN_COLOR_BASE[style.color] : FAMILY_BASE[family];
  return { background: chipFill(base, stepStrength(order.indexOf(key), order.length)) };
}

const PRIORITY_STEPS: Record<string, number> = { P1: 75, P2: 57, P3: 38, P4: 20 };

export function priorityChipFill(key: string, family: ChipFamily): string {
  const strength = PRIORITY_STEPS[key];
  return strength === undefined ? chipFill(FAMILY_BASE.gray, 25) : chipFill(FAMILY_BASE[family], strength);
}
