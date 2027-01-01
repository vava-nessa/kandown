/**
 * @file Filter row above the board, list and open task
 * @description One pill per property:
 *  → Category: every category on the board, plus None.
 *  → Element: every Element value (second free property), plus None.
 *  → Priority: P1, P2, P3, P4 and None (tasks without a priority).
 *  → Text (t136): a search field, "Match case" and the places to search
 *    (ticket number, title, description, subtasks/DOD, questions, report,
 *    dependencies), see src/lib/text-filter.ts.
 *  The row starts with "Filter"; each property sits in a gray pill with its
 *  name in bold; no counts (user choice).
 * A click switches a chip on or off; several can be on (a task passes when it
 * matches any chip of a group, and both groups). Chosen chips are underlaid
 * in Kandown green with a 2 px frame; while a group has a chosen chip, its
 * other chips are faded (t97, variant B). Groups without a choice stay as
 * they are. The choice is remembered per board in this browser
 * (src/lib/category-filter.ts). The row stays visible while a task is open,
 * and the left side of the open task follows the filter.
 *
 * 📖 Replaces the category stacks: they moved tasks of one category next to
 * each other, so the columns no longer showed the rank (src/lib/rank.ts).
 *
 * @functions
 *  → CategoryFilterRow: the chip row, drives filters.category, filters.elements, filters.priorities and filters.text
 * @exports CategoryFilterRow
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { IconSettings } from '@tabler/icons-react';
import { FILTER_GROUPS, readFilterGroups, writeFilterGroups, type FilterGroup as FilterGroupName } from '../lib/filter-groups';
import { isTextFilterActive, readTextFilter, TEXT_SECTIONS, writeTextFilter, type TextFilter, type TextSection } from '../lib/text-filter';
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

/** 📖 t97 B: chosen = green with 2 px frame; others faded while their group has a choice. */
const chipClass = (on: boolean, groupActive = false) =>
  `inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 transition-[background-color,opacity] ${
    on ? 'bg-primary/[0.18] ring-2 ring-primary' : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
  }${!on && groupActive ? ' opacity-[0.35]' : ''}`;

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

function NoneChip({ name, on, groupActive, label, onClick }: { name: string; on: boolean; groupActive: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" data-none-chip={name} aria-pressed={on} onClick={onClick} className={chipClass(on, groupActive)}>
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

/** 📖 A yes/no option of the text filter (t136). */
function CheckOption({ name, label, checked, onChange }: { name: string; label: string; checked: boolean; onChange: () => void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-1 py-0.5 text-[12px] text-fg hover:bg-black/[0.04] dark:hover:bg-white/[0.06]">
      <input type="checkbox" data-text-option={name} checked={checked} onChange={onChange} className="accent-[hsl(var(--primary))]" />
      {label}
    </label>
  );
}

export function CategoryFilterRow() {
  const { t } = useTranslation();
  const columns = useStore(s => s.columns);
  const selected = useStore(s => s.filters.category);
  const priorities = useStore(s => s.filters.priorities);
  const elementFilter = useStore(s => s.filters.elements);
  const textFilter = useStore(s => s.filters.text);
  const dod = useStore(s => s.config.ui.checklistLabel === 'dod');
  const setFilter = useStore(s => s.setFilter);
  const priorityFamily = useStore(s => s.config.board.chipFamilies?.priority ?? DEFAULT_CHIP_FAMILIES.priority);
  const board = useStore(s => s.projectName);
  // 📖 Gear at the right: which properties the row offers (this browser only, filter-groups.ts).
  const [groups, setGroups] = useState(readFilterGroups);
  const [gearOpen, setGearOpen] = useState(false);
  const gearRef = useRef<HTMLDivElement>(null);
  const filterKey: Record<Exclude<FilterGroupName, 'text'>, 'category' | 'elements' | 'priorities'> = { category: 'category', element: 'elements', priority: 'priorities' };
  const toggleGroup = (group: FilterGroupName) => {
    const next = { ...groups, [group]: !groups[group] };
    setGroups(next);
    writeFilterGroups(next);
    // 📖 A hidden property must not keep filtering invisibly.
    if (next[group]) return;
    if (group === 'text') setFilter('text', { ...textFilter, text: '' });
    else setFilter(filterKey[group], []);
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
    const text = readTextFilter(board);
    setFilter('text', shown.text ? text : { ...text, text: '' });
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

  useEffect(() => {
    if (restoredFor.current === boardKey) writeTextFilter(board, textFilter);
  }, [board, boardKey, textFilter]);

  const sectionLabel: Record<TextSection, string> = {
    ticket: t('categoryFilter.textTicket', 'Ticket ID'),
    title: t('categoryFilter.textTitle', 'Title'),
    description: t('categoryFilter.textDescription', 'Description'),
    subtasks: dod ? t('dod.heading', 'DOD') : t('drawer.subtasks'),
    questions: t('question.heading', 'Questions'),
    report: t('categoryFilter.textReport', 'Report'),
    dependencies: t('categoryFilter.textDependencies', 'Dependencies'),
  };
  const setText = (change: Partial<TextFilter>) => setFilter('text', { ...textFilter, ...change });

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
              className={chipClass(on, selected.length > 0)}
            >
              <CategoryChip category={category.label} />
            </button>
          );
        })}
        <NoneChip
          name="category"
          on={selected.includes(NONE_VALUE)}
          groupActive={selected.length > 0}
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
              className={chipClass(on, elementFilter.length > 0)}
            >
              <ElementChip element={element.label} />
            </button>
          );
        })}
        <NoneChip
          name="element"
          on={elementFilter.includes(NONE_VALUE)}
          groupActive={elementFilter.length > 0}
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
              className={chipClass(on, priorities.length > 0)}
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
      {groups.text && <FilterGroup name="text" label={t('categoryFilter.text', 'Text')}>
        <input
          type="text"
          data-text-filter
          value={textFilter.text}
          placeholder={t('categoryFilter.textPlaceholder', 'Search text...')}
          aria-label={t('categoryFilter.textPlaceholder', 'Search text...')}
          onChange={event => setText({ text: event.target.value })}
          className={`h-[26px] w-44 rounded-lg border bg-card px-2 text-[12px] text-fg outline-none placeholder:text-fg-muted ${
            isTextFilterActive(textFilter) ? 'border-primary ring-1 ring-primary' : 'border-border focus:border-border-focus'
          }`}
        />
        {textFilter.text !== '' && <ClearButton name="text" label={t('categoryFilter.clear', 'Reset filter')} onClick={() => setText({ text: '' })} />}
        <CheckOption name="matchCase" label={t('categoryFilter.matchCase', 'Match case')} checked={textFilter.matchCase} onChange={() => setText({ matchCase: !textFilter.matchCase })} />
        <span className="ml-2 text-[12px] text-fg-muted">{t('categoryFilter.searchIn', 'Search in:')}</span>
        {TEXT_SECTIONS.map(section => (
          <CheckOption
            key={section}
            name={section}
            label={sectionLabel[section]}
            checked={textFilter.sections[section]}
            onChange={() => setText({ sections: { ...textFilter.sections, [section]: !textFilter.sections[section] } })}
          />
        ))}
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
                    : group === 'priority' ? t('categoryFilter.priority', 'Priority')
                      : t('categoryFilter.text', 'Text')}
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
