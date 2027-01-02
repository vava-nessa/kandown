/**
 * @file Task title with a rename button
 * @description The task title is plain text until the pencil button left of
 * it is clicked, the same pattern as the subtask names (SubtaskItem.tsx).
 *
 * 📖 Rules (user decision 03.12.2026, same as subtasks):
 *  - Pencil always visible; a click opens the title in a framed field, caret
 *    at the end.
 *  - Enter or a click elsewhere keeps the new title, Esc drops it (and does
 *    not close the task window).
 *  - A task without a title (a new task) opens straight in rename mode.
 *  - One line only: line breaks typed or pasted become a space.
 *  - Cmd+Z inside the field undoes the typing there (data-kd-native-undo).
 *  - A double-click on the title also opens it for renaming (t91).
 *
 * @exports TaskTitleEditor
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from './Icons';
import { singleLine } from '../lib/single-line';

interface TaskTitleEditorProps {
  /** The title as stored (without a legacy category bracket). */
  value: string;
  /** Identity of the open task: switching tasks resets the editor. */
  taskKey: string | null;
  readOnly?: boolean;
  placeholder: string;
  /** Text size classes of the surrounding view, e.g. "text-[24px]". */
  sizeClass: string;
  /** Delay before focusing a new, untitled task (waits for the open animation). */
  focusDelayMs?: number;
  onCommit: (title: string) => void;
}

export function TaskTitleEditor({ value, taskKey, readOnly = false, placeholder, sizeClass, focusDelayMs = 160, onCommit }: TaskTitleEditorProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const editingRef = useRef(false);

  const focusAtEnd = useCallback(() => {
    const input = inputRef.current;
    if (!input) return;
    input.focus();
    input.setSelectionRange(input.value.length, input.value.length);
  }, []);

  // 📖 Another task opened: show its title; an untitled task starts in rename mode.
  useEffect(() => {
    setDraft(value);
    const startEditing = value === '' && !readOnly;
    editingRef.current = startEditing;
    setEditing(startEditing);
    if (startEditing) {
      const timer = setTimeout(focusAtEnd, focusDelayMs);
      return () => clearTimeout(timer);
    }
    return undefined;
  }, [taskKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // 📖 Outside rename mode, follow the stored title (e.g. after Cmd+Z in the window).
  useEffect(() => {
    if (!editingRef.current) setDraft(value);
  }, [value]);

  // Grow the field with the (wrapping) title.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${input.scrollHeight}px`;
  }, [draft, editing]);

  const start = useCallback(() => {
    if (readOnly) return;
    setDraft(value);
    editingRef.current = true;
    setEditing(true);
    setTimeout(focusAtEnd, 0);
  }, [focusAtEnd, readOnly, value]);

  const finish = useCallback((keep: boolean) => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    if (keep) {
      const title = singleLine(draft);
      if (title !== value) onCommit(title);
    } else {
      setDraft(value);
    }
  }, [draft, onCommit, value]);

  return (
    <div className="flex items-start gap-2">
      {!readOnly && (
        <button
          type="button"
          onClick={start}
          title={t('drawer.renameTask', 'Rename task')}
          aria-label={t('drawer.renameTask', 'Rename task')}
          className="mt-[0.35em] flex items-center justify-center w-[22px] h-[22px] rounded-[4px] flex-shrink-0 text-fg-muted hover:text-fg hover:bg-bg-3 transition-colors"
        >
          <Icon.Pencil size={15} />
        </button>
      )}
      {editing ? (
        <textarea
          ref={inputRef}
          data-kd-native-undo=""
          value={draft}
          onChange={e => setDraft(singleLine(e.target.value))}
          onBlur={() => finish(true)}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              finish(true);
            } else if (e.key === 'Escape') {
              // 📖 preventDefault: Esc only cancels the rename; the window's
              // Esc-closes handler skips prevented events.
              e.preventDefault();
              finish(false);
            } else if ((e.metaKey || e.ctrlKey) && e.key === 's') {
              finish(true);
            }
          }}
          placeholder={placeholder}
          rows={1}
          className={`flex-1 min-w-0 bg-card border border-border-strong rounded-[6px] px-2 py-1 outline-none text-fg ${sizeClass} font-semibold tracking-tight leading-tight resize-none overflow-hidden placeholder:text-fg-faint`}
        />
      ) : (
        <div
          onDoubleClick={start}
          className={`flex-1 min-w-0 px-2 py-1 border border-transparent ${sizeClass} font-semibold tracking-tight leading-tight break-words ${
            value ? 'text-fg' : 'text-fg-faint'
          } ${readOnly ? 'opacity-90' : ''}`}
        >
          {value || placeholder}
        </div>
      )}
    </div>
  );
}
