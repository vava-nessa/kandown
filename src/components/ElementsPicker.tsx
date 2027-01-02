/**
 * @file Element picker for several Elements (t96)
 * @description In the task header every Element of the task is a chip, and a
 * dashed "+ Element" sits right of them. A click on a chip or on "+ Element"
 * opens the same list as the Category picker (search field, the board's
 * Elements with counts, "New" for a typed value). Elements the task already
 * has stay in the list, marked with ✓, so a click can take them off again.
 *
 * Rules (src/lib/elements.ts):
 *  - plain click / Enter on an Element the task has: removed, list closes,
 *  - plain click / Enter on another one: replaces the chip the list came from
 *    (or is added, from "+ Element"), list closes,
 *  - Ctrl or ⌘ held with click / Enter: added or removed, the list stays open.
 *    On a Mac Ctrl+click reaches the page as a right click; that is taken as
 *    the same toggle inside the list.
 * Arrow keys, Esc and a click outside behave as in PropertyPicker.
 *
 * @functions
 *  → ElementsPicker — chips, "+ Element" and the dropdown list
 * @exports ElementsPicker
 */

import { useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { filterPickerOptions, pickedValue, type PickerOption } from '../lib/property-picker';
import { hasElement, pickElement, toggleElement } from '../lib/elements';
import { ElementChip } from './ElementChip';

interface ElementsPickerProps {
  values: string[];
  options: PickerOption[];
  onChange: (next: string[]) => void;
  disabled?: boolean;
}

const normalize = (value: string) => value.trim();

export function ElementsPicker({ values, options, onChange, disabled }: ElementsPickerProps) {
  const { t } = useTranslation();
  const label = 'Element';
  const [open, setOpen] = useState(false);
  // 📖 The chip the list was opened from; null = opened with "+ Element".
  const [target, setTarget] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const [keyNav, setKeyNav] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // 📖 Some browsers send both a right click and a click for Ctrl+click: take it once.
  const lastRightClick = useRef<number>(0);

  const openList = (from: string | null) => {
    if (disabled) return;
    setTarget(from);
    setQuery('');
    setActive(-1);
    setKeyNav(false);
    setOpen(true);
  };

  const pick = (value: string) => {
    const next = pickElement(values, value, target);
    if (next !== values) onChange(next);
    setOpen(false);
  };
  const toggle = (value: string) => {
    const next = toggleElement(values, value);
    // 📖 The chip the list came from was taken off: "Remove" no longer applies.
    if (target !== null && !hasElement(next, target)) setTarget(null);
    onChange(next);
  };
  const removeTarget = () => {
    if (target !== null) onChange(values.filter(value => value.trim().toLowerCase() !== target.trim().toLowerCase()));
    setOpen(false);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const visible = filterPickerOptions(options, query);
  const typed = pickedValue(query, options, normalize);
  const isNew = typed !== '' && !options.some(option => option.label.toLowerCase() === typed.toLowerCase());
  // 📖 Every entry in display order: what a plain pick and a Ctrl/⌘ pick do.
  const entries: Array<{ plain: () => void; multi: () => void }> = [
    ...visible.map(option => ({ plain: () => pick(option.label), multi: () => toggle(option.label) })),
    ...(isNew ? [{ plain: () => pick(typed), multi: () => { toggle(typed); setQuery(''); setActive(-1); } }] : []),
    ...(target !== null ? [{ plain: removeTarget, multi: removeTarget }] : []),
  ];
  const hoverClass = keyNav ? '' : 'hover:bg-black/[0.05] dark:hover:bg-white/[0.06]';
  const marked = (i: number) => (i === active ? 'bg-black/[0.07] dark:bg-white/[0.1]' : '');
  useEffect(() => {
    const el = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    if (el && typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const multiKey = (e: { ctrlKey: boolean; metaKey: boolean }) => e.ctrlKey || e.metaKey;
  const onOptionClick = (e: ReactMouseEvent, entry: { plain: () => void; multi: () => void }) => {
    if (multiKey(e)) {
      if (Date.now() - lastRightClick.current < 400) return;
      entry.multi();
    } else entry.plain();
  };
  const onOptionContextMenu = (e: ReactMouseEvent, entry: { plain: () => void; multi: () => void }) => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    lastRightClick.current = Date.now();
    entry.multi();
  };

  return (
    <div ref={boxRef} className="relative inline-flex items-center gap-1.5" data-property="element">
      {values.map(value => (
        <span key={value} data-element-chip={value} className="inline-flex">
          <ElementChip element={value} onClick={disabled ? undefined : () => openList(value)} />
        </span>
      ))}
      <button
        type="button"
        data-element-add
        onClick={() => openList(null)}
        disabled={disabled}
        className="text-[11.5px] text-fg-faint hover:text-fg-muted border border-dashed border-border px-1.5 py-0.5 rounded transition-colors disabled:pointer-events-none disabled:opacity-50"
      >
        + {label}
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-60 rounded-lg border border-border bg-card p-1.5 shadow-lg">
          <input
            type="text"
            autoFocus
            value={query}
            placeholder={label}
            onChange={e => { setQuery(e.target.value); setActive(-1); }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setKeyNav(true);
                setActive(i => Math.min(i + 1, entries.length - 1));
              }
              if (e.key === 'ArrowUp') {
                e.preventDefault();
                setKeyNav(true);
                setActive(i => Math.max(i - 1, -1));
              }
              if (e.key === 'Enter') {
                e.preventDefault();
                const entry = active >= 0 ? entries[active] : undefined;
                if (entry) {
                  if (multiKey(e)) entry.multi();
                  else entry.plain();
                } else if (typed) {
                  // 📖 Nothing marked: the typed text, as in PropertyPicker.
                  if (multiKey(e)) { toggle(typed); setQuery(''); } else pick(typed);
                }
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              }
            }}
            className="mb-1 w-full rounded-md border border-border bg-transparent px-2 py-1 text-[12.5px] outline-none focus:border-primary"
          />
          <div ref={listRef} className="max-h-56 overflow-y-auto" onMouseMove={() => { if (keyNav) setKeyNav(false); }}>
            {visible.map((option, i) => {
              const chosen = hasElement(values, option.label);
              return (
                <button
                  key={option.label}
                  type="button"
                  data-option={option.label}
                  data-chosen={chosen}
                  data-active={i === active}
                  onClick={e => onOptionClick(e, entries[i]!)}
                  onContextMenu={e => onOptionContextMenu(e, entries[i]!)}
                  className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[12.5px] ${hoverClass} ${marked(i)} ${
                    chosen ? 'font-semibold text-fg' : 'text-fg'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span className="w-3 shrink-0 text-primary">{chosen ? '✓' : ''}</span>
                    <span className="truncate">{option.label}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-fg-muted">{option.count}</span>
                </button>
              );
            })}
            {isNew && (
              <button
                type="button"
                data-option-new
                data-active={visible.length === active}
                onClick={e => onOptionClick(e, entries[visible.length]!)}
                onContextMenu={e => onOptionContextMenu(e, entries[visible.length]!)}
                className={`flex w-full items-center rounded-md px-2 py-1 text-left text-[12.5px] text-primary ${hoverClass} ${marked(visible.length)}`}
              >
                + {t('picker.new', 'New')}: „{typed}“ (Enter)
              </button>
            )}
            {target !== null && (
              <button
                type="button"
                data-option-remove
                data-active={entries.length - 1 === active}
                onClick={removeTarget}
                className={`flex w-full items-center rounded-md px-2 py-1 text-left text-[12.5px] text-fg-muted ${hoverClass} ${marked(entries.length - 1)}`}
              >
                × {t('picker.remove', 'Remove')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
