/**
 * @file Filter row above the board, list and open task
 * @description Two chip groups:
 *  → Category: every category on the board, plus None.
 *  → Element: every Element value (second free property), plus None.
 *  → Priority: P1, P2, P3, P4 and None (tasks without a priority).
 *  The row starts with "Filter"; each property sits in a gray pill with its
 *  name in bold; no counts (user choice).
 * A click switches a chip on or off; several can be on (a task passes when it
 * matches any chip of a group, and both groups). Chosen chips are underlaid
 * in Kandown green. The choice is remembered per board in this browser
 * (src/lib/category-filter.ts). The row stays visible while a task is open,
 * and the left side of the open task follows the filter.
 *
 * 📖 Replaces the category stacks: they moved tasks of one category next to
 * each other, so the columns no longer showed the rank (src/lib/rank.ts).
 *
 * @functions
 *  → CategoryFilterRow — the chip row, drives filters.category, filters.elements and filters.priorities
 * @exports CategoryFilterRow
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { IconSettings } from '@tabler/icons-react';
import { FILTER_GROUPS, readFilterGroups, writeFilterGroups, type FilterGroup as FilterGroupName } from '../lib/filter-groups';
import { useTranslation } from 'react-i18next';
import { useStore } from '../lib/store';
import { CategoryChip } from './CategoryChip';
import { ElementChip } from './ElementChip';
import { priorityChipFill } from '../lib/chip-styles';
import { DEFAULT_CHIP_FAMILIES } from '../lib/chip-style-config';
import type React from 'react';
import {
  boardCategories,
  boardElements,
  NONE_VALUE,
  boardPriorities,
  readCategoryFilter,
  readPriorityFilter,
  toggleCategory,
  togglePriority,
  writeCategoryFilter,
  writePriorityFilter,
} from '../lib/category-filter';

const chipClass = (on: boolean) =>
  `inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 transition-colors ${
    on ? 'bg-primary/[0.18] ring-1 ring-primary' : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
  }`;

/** 📖 "×" right of a property with an active filter: resets only that property. */
function ClearButton({ name, label, onClick }: { name: string; label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      data-clear-filter={name}
      aria-label={label}
      title={label}
      onClick={onClick}
      className="ml-0.5 inline-flex h-[22px] w-[22px] items-center justify-center rounded-md border border-border bg-card text-[15px] leading-none text-fg-muted hover:text-fg hover:border-border-strong"
    >
      ×
    </button>
  );
}

function NoneChip({ name, on, label, onClick }: { name: string; on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" data-none-chip={name} aria-pressed={on} onClick={onClick} className={chipClass(on)}>
      <span
        className="family-chip rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-wide"
        style={{ '--chip-bg': priorityChipFill('none', 'gray') } as React.CSSProperties}
      >
        {label}
      </span>
    </button>
  );
}

/** 📖 One property (Category, Element, Priority) as a gray pill with its name in bold (user choice C). */
function FilterGroup({ name, label, children }: { name: string; label: string; children: React.ReactNode }) {
  return (
    <div data-filter-group={name} className="flex flex-wrap items-center gap-1 rounded-full bg-black/[0.055] px-3 py-1 dark:bg-white/[0.08]">
      <span className="mr-1 text-[12px] font-bold text-fg">{label}:</span>
      {children}
    </div>
  );
}

export function CategoryFilterRow() {
  const { t } = useTranslation();
  const columns = useStore(s => s.columns);
  const selected = useStore(s => s.filters.category);
  const priorities = useStore(s => s.filters.priorities);
  const elementFilter = useStore(s => s.filters.elements);
  const setFilter = useStore(s => s.setFilter);
  const priorityFamily = useStore(s => s.config.board.chipFamilies?.priority ?? DEFAULT_CHIP_FAMILIES.priority);
  const board = useStore(s => s.projectName);
  // 📖 Gear at the right: which properties the row offers (this browser only, filter-groups.ts).
  const [groups, setGroups] = useState(readFilterGroups);
  const [gearOpen, setGearOpen] = useState(false);
  const gearRef = useRef<HTMLDivElement>(null);
  const filterKey: Record<FilterGroupName, 'category' | 'elements' | 'priorities'> = { category: 'category', element: 'elements', priority: 'priorities' };
  const toggleGroup = (group: FilterGroupName) => {
    const next = { ...groups, [group]: !groups[group] };
    setGroups(next);
    writeFilterGroups(next);
    // 📖 A hidden property must not keep filtering invisibly.
    if (!next[group]) setFilter(filterKey[group], []);
  };
  useEffect(() => {
    if (!gearOpen) return;
    const onDown = (e: MouseEvent) => {
      if (gearRef.current && !gearRef.current.contains(e.target as Node)) setGearOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); setGearOpen(false); }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [gearOpen]);
  const categories = useMemo(() => boardCategories(columns), [columns]);
  const priorityCounts = useMemo(() => boardPriorities(columns), [columns]);
  const elements = useMemo(() => boardElements(columns), [columns]);
  const elementKeys = useMemo(() => new Set(elementFilter.map(entry => entry.trim().toLowerCase())), [elementFilter]);
  const selectedKeys = useMemo(() => new Set(selected.map(entry => entry.trim().toLowerCase())), [selected]);

  // 📖 Restore the remembered choice once per board, as soon as its tasks are loaded.
  const restoredFor = useRef<string | null>(null);
  const boardKey = board ?? '';
  useEffect(() => {
    if (restoredFor.current === boardKey || columns.length === 0) return;
    restoredFor.current = boardKey;
    const shown = readFilterGroups();
    setFilter('category', shown.category ? readCategoryFilter(board, categories) : []);
    setFilter('priorities', shown.priority ? readPriorityFilter(board) : []);
    setFilter('elements', shown.element ? readCategoryFilter(board, elements, 'element') : []);
  }, [board, boardKey, categories, elements, columns.length, setFilter]);

  useEffect(() => {
    if (restoredFor.current === boardKey) writeCategoryFilter(board, elementFilter, 'element');
  }, [board, boardKey, elementFilter]);

  useEffect(() => {
    if (restoredFor.current === boardKey) writeCategoryFilter(board, selected);
  }, [board, boardKey, selected]);

  useEffect(() => {
    if (restoredFor.current === boardKey) writePriorityFilter(board, priorities);
  }, [board, boardKey, priorities]);

  if (columns.length === 0) return null;

  return (
    <div data-category-filter className="flex flex-none items-start gap-2.5 border-b border-border px-5 py-2">
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
      {/* 📖 "Filter", then one gray pill per property; no counts (user wish). */}
      <span className="mr-1 text-[13px] font-bold text-fg">{t('categoryFilter.title', 'Filter')}</span>
      {groups.category && <FilterGroup name="category" label={t('categoryFilter.label', 'Category')}>
        {categories.map(category => {
          const on = selectedKeys.has(category.key);
          return (
            <button
              key={category.key}
              type="button"
              data-category-key={category.key}
              aria-pressed={on}
              onClick={() => setFilter('category', toggleCategory(selected, category.label))}
              className={chipClass(on)}
            >
              <CategoryChip category={category.label} />
            </button>
          );
        })}
        <NoneChip
          name="category"
          on={selected.includes(NONE_VALUE)}
          label={t('categoryFilter.none', 'None')}
          onClick={() => setFilter('category', toggleCategory(selected, NONE_VALUE))}
        />
        {selected.length > 0 && <ClearButton name="category" label={t('categoryFilter.clear', 'Reset filter')} onClick={() => setFilter('category', [])} />}
      </FilterGroup>}
      {groups.element && <FilterGroup name="element" label={t('categoryFilter.element', 'Element')}>
        {elements.map(element => {
          const on = elementKeys.has(element.key);
          return (
            <button
              key={element.key}
              type="button"
              data-element-key={element.key}
              aria-pressed={on}
              onClick={() => setFilter('elements', toggleCategory(elementFilter, element.label))}
              className={chipClass(on)}
            >
              <ElementChip element={element.label} />
            </button>
          );
        })}
        <NoneChip
          name="element"
          on={elementFilter.includes(NONE_VALUE)}
          label={t('categoryFilter.none', 'None')}
          onClick={() => setFilter('elements', toggleCategory(elementFilter, NONE_VALUE))}
        />
        {elementFilter.length > 0 && <ClearButton name="element" label={t('categoryFilter.clear', 'Reset filter')} onClick={() => setFilter('elements', [])} />}
      </FilterGroup>}
      {groups.priority && <FilterGroup name="priority" label={t('categoryFilter.priority', 'Priority')}>
        {priorityCounts.map(({ key }) => {
          const on = priorities.includes(key);
          return (
            <button
              key={key}
              type="button"
              data-priority-key={key}
              aria-pressed={on}
              onClick={() => setFilter('priorities', togglePriority(priorities, key))}
              className={chipClass(on)}
            >
              <span
                className="family-chip rounded-md px-2 py-0.5 text-[11px] font-semibold tracking-wide"
                style={{ '--chip-bg': priorityChipFill(key, priorityFamily) } as React.CSSProperties}
              >
                {key === 'none' ? t('categoryFilter.none', 'None') : key}
              </span>
            </button>
          );
        })}
        {priorities.length > 0 && <ClearButton name="priority" label={t('categoryFilter.clear', 'Reset filter')} onClick={() => setFilter('priorities', [])} />}
      </FilterGroup>}
      </div>
      {/* 📖 Gear: switch properties on/off in this row; always at the right of the first line. */}
      <div ref={gearRef} className="relative flex-none">
        <button
          type="button"
          data-filter-gear
          aria-label={t('categoryFilter.configure', 'Choose filters')}
          title={t('categoryFilter.configure', 'Choose filters')}
          aria-expanded={gearOpen}
          onClick={() => setGearOpen(open => !open)}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-fg-muted hover:bg-black/[0.06] hover:text-fg dark:hover:bg-white/[0.08]"
        >
          <IconSettings size={16} stroke={1.8} />
        </button>
        {gearOpen && (
          <div data-filter-gear-menu className="absolute right-0 top-full z-50 mt-1 w-52 rounded-lg border border-border bg-card p-2 shadow-lg">
            <div className="mb-1 px-1 text-[11px] font-semibold uppercase tracking-wider text-fg-muted">
              {t('categoryFilter.configure', 'Choose filters')}
            </div>
            {FILTER_GROUPS.map(group => (
              <label key={group} className="flex cursor-pointer items-center gap-2 rounded-md px-1 py-1 text-[13px] text-fg hover:bg-black/[0.04] dark:hover:bg-white/[0.06]">
                <input
                  type="checkbox"
                  data-filter-group-toggle={group}
                  checked={groups[group]}
                  onChange={() => toggleGroup(group)}
                  className="accent-[hsl(var(--primary))]"
                />
                {group === 'category' ? t('categoryFilter.label', 'Category')
                  : group === 'element' ? t('categoryFilter.element', 'Element')
                    : t('categoryFilter.priority', 'Priority')}
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
