/**
 * @file Chip style settings in the board config (no UI imports)
 * @description Validates `board.categoryStyles` / `board.elementStyles`
 * (Settings → Colors, src/lib/chip-styles.ts): only known column colors and
 * symbol names are kept. Kept free of icon/React imports so the CLI config
 * reader can use it.
 *
 * @functions
 *  → normalizeChipStyles — keep only valid colors and symbols
 *  → normalizeChipFamilies — color family per property (Category, Element, Priority)
 * @exports ChipStyle, ChipFamily, ChipFamilies, CHIP_FAMILIES, DEFAULT_CHIP_FAMILIES, CHIP_ICON_NAMES, CHIP_COLOR_NAMES, normalizeChipStyles, normalizeChipFamilies
 */

import type { ColumnColor } from './types';

export interface ChipStyle {
  color?: ColumnColor;
  /** Symbol name from CHIP_ICON_NAMES, or 'none'. Categories only. */
  icon?: string;
}

export const CHIP_ICON_NAMES = ['box', 'code', 'palette', 'rocket', 'settings', 'bug', 'terminal', 'shield', 'chart',
  'database', 'globe', 'file', 'tool', 'sparkles', 'stack', 'tag', 'components'] as const;

export const CHIP_COLOR_NAMES: readonly ColumnColor[] = ['red', 'orange', 'amber', 'yellow', 'lime', 'green', 'emerald',
  'teal', 'cyan', 'sky', 'blue', 'indigo', 'violet', 'purple', 'fuchsia', 'pink', 'rose', 'slate', 'gray', 'zinc', 'black'];

export function normalizeChipStyles(value: unknown, allowIcon: boolean): Record<string, ChipStyle> {
  const out: Record<string, ChipStyle> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as { color?: unknown; icon?: unknown };
    const style: ChipStyle = {};
    if (typeof entry.color === 'string' && (CHIP_COLOR_NAMES as readonly string[]).includes(entry.color)) {
      style.color = entry.color as ColumnColor;
    }
    if (allowIcon && typeof entry.icon === 'string'
      && (entry.icon === 'none' || (CHIP_ICON_NAMES as readonly string[]).includes(entry.icon))) {
      style.icon = entry.icon;
    }
    if (style.color || style.icon) out[key] = style;
  }
  return out;
}

/** 📖 Color families: every value of a property gets a step of its family
 * (light → dark), so a glance tells "blue = Category" (src/lib/chip-styles.ts). */
export const CHIP_FAMILIES = ['blue', 'green', 'red', 'orange', 'violet', 'teal', 'yellow', 'pink', 'gray'] as const;
export type ChipFamily = typeof CHIP_FAMILIES[number];

export interface ChipFamilies {
  category: ChipFamily;
  element: ChipFamily;
  priority: ChipFamily;
}

export const DEFAULT_CHIP_FAMILIES: ChipFamilies = { category: 'blue', element: 'green', priority: 'red' };

export function normalizeChipFamilies(value: unknown): Partial<ChipFamilies> {
  const out: Partial<ChipFamilies> = {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) return out;
  for (const key of ['category', 'element', 'priority'] as const) {
    const family = (value as Record<string, unknown>)[key];
    if (typeof family === 'string' && (CHIP_FAMILIES as readonly string[]).includes(family)) out[key] = family as ChipFamily;
  }
  return out;
}
