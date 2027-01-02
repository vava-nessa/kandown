/**
 * @file Column of the open task, as a list to move it (t98)
 * @description In the line under the title the open task shows its column
 * ("· Backlog"). A click opens a list of all board columns below it, the
 * current one marked with ✓ (same look as the Category / Element list, no
 * search field and no "New": only the existing columns, no Archive). A click
 * on another column moves the task there and closes the list; a click on the
 * current one only closes it. Esc and a click outside close it without a
 * change (Esc does not close the task window).
 *
 * @functions
 *  → ColumnPicker — the column name and its dropdown list
 * @exports ColumnPicker
 */

import { useEffect, useRef, useState } from 'react';

interface ColumnPickerProps {
  current: string;
  columns: string[];
  onMove: (column: string) => void;
  disabled?: boolean;
}

export function ColumnPicker({ current, columns, onMove, disabled }: ColumnPickerProps) {
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const choose = (column: string) => {
    setOpen(false);
    if (column !== current) onMove(column);
  };

  return (
    <div
      ref={boxRef}
      className="relative inline-flex"
      data-column-picker
      onKeyDown={e => {
        // 📖 Esc closes only this list, not the task window.
        if (open && e.key === 'Escape') {
          e.preventDefault();
          setOpen(false);
        }
      }}
    >
      <button
        type="button"
        data-column-current
        onClick={() => { if (!disabled) setOpen(value => !value); }}
        disabled={disabled}
        className="text-[12.5px] text-fg-dim hover:text-fg disabled:pointer-events-none"
      >
        · {current}
      </button>
      {open && (
        <div className="absolute left-0 top-full z-50 mt-1 w-60 rounded-lg border border-border bg-card p-1.5 shadow-lg">
          <div className="max-h-56 overflow-y-auto">
            {columns.map(column => (
              <button
                key={column}
                type="button"
                data-column-option={column}
                data-current={column === current}
                onClick={() => choose(column)}
                className={`flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-[12.5px] hover:bg-black/[0.05] dark:hover:bg-white/[0.06] ${
                  column === current ? 'font-semibold text-fg' : 'text-fg'
                }`}
              >
                <span className="w-3 shrink-0 text-primary">{column === current ? '✓' : ''}</span>
                <span className="truncate">{column}</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
