/**
 * @file Category / Element picker in the task header
 * @description Closed: the current value (or a dashed "+ Category" /
 * "+ Element"). Open: a text field on top, the board's existing values with
 * counts below (src/lib/property-picker.ts). Typing filters, a click picks,
 * Enter takes the typed text as a new value, "Remove" clears the property.
 * Arrow up/down move from the text field into the list; Enter then picks the
 * marked entry as if it was clicked. While the arrow keys are in use, the
 * mouse highlight is off (only one marked entry), until the mouse moves.
 * Esc and a click outside close the list without a change (Esc does not close
 * the task window).
 *
 * @functions
 *  → PropertyPicker — the header control with its dropdown list
 * @exports PropertyPicker
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { filterPickerOptions, pickedValue, type PickerOption } from '../lib/property-picker';

interface PropertyPickerProps {
  /** "Category" or "Element" (shown as "+ Category"). */
  label: string;
  /** data-property attribute, e.g. "category". */
  name: string;
  value: string;
  options: PickerOption[];
  normalize: (value: string) => string;
  onChange: (value: string) => void;
  /** How a set value looks in the header (chip). */
  renderValue: (value: string, open: () => void) => ReactNode;
  disabled?: boolean;
}

export function PropertyPicker({ label, name, value, options, normalize, onChange, renderValue, disabled }: PropertyPickerProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  // 📖 Arrow keys walk the list (-1 = the text field); Enter picks the marked entry like a click.
  const [active, setActive] = useState(-1);
  // 📖 t96: after an arrow key the mouse highlight goes away (it showed a
  // second marked entry); it comes back when the mouse moves over the list.
  const [keyNav, setKeyNav] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const openList = () => {
    if (disabled) return;
    setQuery('');
    setActive(-1);
    setKeyNav(false);
    setOpen(true);
  };
  const choose = (next: string) => {
    if (next !== value) onChange(next);
    setOpen(false);
  };

  // 📖 A click outside closes the list without a change.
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
  // 📖 Every entry of the list in display order, with what a click does.
  const entries: Array<() => void> = [
    ...visible.map(option => () => choose(normalize(option.label))),
    ...(isNew ? [() => choose(typed)] : []),
    ...(value ? [() => choose('')] : []),
  ];
  const hoverClass = keyNav ? '' : 'hover:bg-black/[0.05] dark:hover:bg-white/[0.06]';
  const marked = (i: number) => (i === active ? 'bg-black/[0.07] dark:bg-white/[0.1]' : '');
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const marked = listRef.current?.querySelector<HTMLElement>('[data-active="true"]');
    if (marked && typeof marked.scrollIntoView === 'function') marked.scrollIntoView({ block: 'nearest' });
  }, [active]);

  return (
    <div ref={boxRef} className="relative inline-flex" data-property={name}>
      {value ? (
        renderValue(value, openList)
      ) : (
        <button
          type="button"
          onClick={openList}
          disabled={disabled}
          className="text-[11.5px] text-fg-faint hover:text-fg-muted border border-dashed border-border px-1.5 py-0.5 rounded transition-colors disabled:pointer-events-none disabled:opacity-50"
        >
          + {label}
        </button>
      )}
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
                if (active >= 0 && entries[active]) entries[active]();
                else if (typed) choose(typed);
              }
              // 📖 Esc closes only this list, not the task window.
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              }
            }}
            className="mb-1 w-full rounded-md border border-border bg-transparent px-2 py-1 text-[12.5px] outline-none focus:border-primary"
          />
          <div ref={listRef} className="max-h-56 overflow-y-auto" onMouseMove={() => { if (keyNav) setKeyNav(false); }}>
            {visible.map((option, i) => (
              <button
                key={option.label}
                type="button"
                data-option={option.label}
                data-active={i === active}
                onClick={() => choose(normalize(option.label))}
                className={`flex w-full items-center justify-between rounded-md px-2 py-1 text-left text-[12.5px] ${hoverClass} ${marked(i)} ${
                  option.label === value ? 'font-semibold text-fg' : 'text-fg'
                }`}
              >
                <span className="truncate">{option.label}</span>
                <span className="font-mono text-[11px] tabular-nums text-fg-muted">{option.count}</span>
              </button>
            ))}
            {isNew && (
              <button
                type="button"
                data-option-new
                data-active={visible.length === active}
                onClick={() => choose(typed)}
                className={`flex w-full items-center rounded-md px-2 py-1 text-left text-[12.5px] text-primary ${hoverClass} ${marked(visible.length)}`}
              >
                + {t('picker.new', 'New')}: „{typed}“ (Enter)
              </button>
            )}
            {value && (
              <button
                type="button"
                data-option-remove
                data-active={entries.length - 1 === active}
                onClick={() => choose('')}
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
