/**
 * @file Subtask row editor
 * @description Editable row for one markdown checklist item inside the task
 * drawer, with toggle, text edit, enter-to-add, empty-backspace removal,
 * and an expandable panel for per-subtask description and report notes.
 *
 * 📖 Subtasks remain plain markdown checklist lines. Description and report
 * are stored as `[DESC]` and `[REPORT]` markers in the markdown body.
 *
 * @functions
 *  → SubtaskItem — animated editable checklist row with expandable detail panel
 *
 * @exports SubtaskItem
 * @see src/components/Drawer.tsx
 * @see src/lib/parser.ts
 */

import { motion, AnimatePresence } from 'motion/react';
import { useRef, useEffect, useState, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from './Icons';
import { singleLine } from '../lib/single-line';
import { BlockNoteMarkdownEditor } from './ui/BlockNoteMarkdownEditor';
import { MOTION } from '../lib/motion-presets';
import type { Subtask } from '../lib/types';
import { subtaskClickIsOutside } from '../lib/subtask-open';

interface SubtaskItemProps {
  subtask: Subtask;
  index: number;
  autoFocus?: boolean;
  onToggle: (index: number) => void;
  onChange: (index: number, text: string) => void;
  onRemove: (index: number) => void;
  onEnterAtEnd: (index: number, renamedText?: string) => void;
  onDescriptionChange: (index: number, description: string) => void;
  onReportChange: (index: number, report: string) => void;
}

export function SubtaskItem({
  subtask,
  index,
  autoFocus,
  onToggle,
  onChange,
  onRemove,
  onEnterAtEnd,
  onDescriptionChange,
  onReportChange,
}: SubtaskItemProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  // 📖 Open/close (user wish): hovering opens a subtask and leaving it closes
  // it at once; a click pins it open until a click outside the Subtasks area.
  // Several pinned subtasks can be open at the same time. The chevron pins /
  // unpins. (Before: a 3-second countdown after leaving.)
  const [hovered, setHovered] = useState(false);
  const [pinned, setPinned] = useState(!!autoFocus);
  // 📖 After the chevron closed a pinned subtask, hovering must not reopen it
  // until the pointer has left once.
  const [hoverSuppressed, setHoverSuppressed] = useState(false);
  const expanded = pinned || (hovered && !hoverSuppressed);
  // 📖 Rename mode (Jira-style): the name is plain text until the pencil
  // button is clicked. Enter or a click elsewhere keeps the new name, Esc
  // drops it. A new (empty) subtask opens straight in rename mode, and Enter
  // there also starts the next subtask, like before.
  const [editing, setEditing] = useState(() => !!autoFocus || subtask.text === '');
  const [draft, setDraft] = useState(subtask.text);
  const editingRef = useRef(editing);
  const startedEmptyRef = useRef(subtask.text === '');

  const startEditing = useCallback(() => {
    startedEmptyRef.current = subtask.text === '';
    setDraft(subtask.text);
    editingRef.current = true;
    setEditing(true);
  }, [subtask.text]);

  const finishEditing = useCallback((keep: boolean, startNext: boolean) => {
    if (!editingRef.current) return;
    editingRef.current = false;
    setEditing(false);
    if (keep) {
      const name = singleLine(draft);
      if (startNext) onEnterAtEnd(index, name);
      else if (name !== subtask.text) onChange(index, name);
    } else {
      setDraft(subtask.text);
      // 📖 Esc on a brand-new subtask that never got a name removes it again.
      if (startedEmptyRef.current && subtask.text === '') onRemove(index);
    }
  }, [draft, index, onChange, onEnterAtEnd, onRemove, subtask.text]);

  useEffect(() => {
    if (autoFocus && !editingRef.current) startEditing();
    if (autoFocus) setPinned(true);
  }, [autoFocus, startEditing]);

  // 📖 Focus only on a deliberate start (pencil click, or a subtask just
  // created via Add/Enter). Empty subtasks also start in rename mode when a
  // task opens, and must not steal the cursor then.
  const mountedRef = useRef(false);
  useEffect(() => {
    if (editing && (mountedRef.current || autoFocus)) {
      // 📖 Caret at the end, nothing selected: typing extends the name
      // instead of silently replacing it.
      const input = inputRef.current;
      input?.focus();
      input?.setSelectionRange(input.value.length, input.value.length);
    }
    mountedRef.current = true;
  }, [editing]); // eslint-disable-line react-hooks/exhaustive-deps

  // 📖 A click outside the Subtasks area (the section around all subtasks)
  // closes pinned subtasks. Clicks into the description editor's menus, which
  // render outside (BlockNote portals), do not count as outside.
  useEffect(() => {
    if (!pinned) return;
    const onDown = (e: PointerEvent) => {
      const item = containerRef.current;
      const area = item?.closest('[data-task-section="subtasks"]') ?? item;
      if (subtaskClickIsOutside(e.target, area ?? null)) setPinned(false);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [pinned]);

  const handleMouseEnter = () => setHovered(true);

  const handleMouseLeave = (e: React.MouseEvent<HTMLDivElement>) => {
    const container = containerRef.current;
    if (container && e.relatedTarget instanceof Node && container.contains(e.relatedTarget)) return;
    setHovered(false);
    setHoverSuppressed(false);
  };

  const hasDetail = !!(subtask.description || subtask.report);
  const showReport = subtask.done || (subtask.report && subtask.report.trim() !== '');

  return (
    <div
      ref={containerRef}
      className="flex flex-col rounded-[6px] hover:bg-bg-3/90 dark:hover:bg-bg-1/80 transition-colors duration-150"
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      // 📖 A click anywhere in the subtask pins it open (the chevron handles itself).
      onPointerDownCapture={e => {
        if ((e.target as HTMLElement).closest?.('[data-subtask-chevron]')) return;
        setPinned(true);
      }}
      data-subtask-open={expanded ? (pinned ? 'pinned' : 'hover') : undefined}
    >
      <motion.div
        layout
        {...MOTION.panel}
        className="group flex items-center gap-2 px-1.5 py-1"
      >
        <button
          type="button"
          onClick={() => onToggle(index)}
          aria-label={subtask.done ? t('subtask.markOpen') : t('subtask.markDone')}
          className={`flex items-center justify-center w-[14px] h-[14px] rounded-[3px] border flex-shrink-0 transition-all ${
            subtask.done
              ? 'bg-success border-success'
              : 'border-border-strong hover:border-fg-dim'
          }`}
        >
          {subtask.done && <Icon.Check size={10} className="text-white" strokeWidth={2.5} />}
        </button>
        <button
          type="button"
          onClick={startEditing}
          title={t('subtask.rename', 'Rename subtask')}
          aria-label={t('subtask.rename', 'Rename subtask')}
          className="flex items-center justify-center w-[18px] h-[18px] rounded-[3px] flex-shrink-0 text-fg-muted hover:text-fg hover:bg-bg-3 transition-colors"
        >
          <Icon.Pencil size={12} />
        </button>
        {editing ? (
          <input
            ref={inputRef}
            type="text"
            data-kd-native-undo=""
            value={draft}
            onChange={e => setDraft(singleLine(e.target.value))}
            onBlur={() => finishEditing(true, false)}
            onKeyDown={e => {
              if (e.key === 'Enter') {
                e.preventDefault();
                finishEditing(true, startedEmptyRef.current);
              } else if (e.key === 'Escape') {
                // 📖 preventDefault: Esc only cancels the rename, it must not
                // also close the task window (that handler skips prevented Esc).
                e.preventDefault();
                finishEditing(false, false);
              } else if (e.key === 'Backspace' && draft === '') {
                e.preventDefault();
                editingRef.current = false;
                setEditing(false);
                onRemove(index);
              } else if ((e.metaKey || e.ctrlKey) && e.key === 's') {
                // Save shortcut while renaming: keep the name, the window closes.
                finishEditing(true, false);
              }
            }}
            placeholder={t('subtask.placeholder')}
            className={`flex-1 min-w-0 bg-card border border-border-strong rounded-[5px] px-2 py-[2px] outline-none text-[13.5px] ${
              subtask.done ? 'text-fg-muted line-through' : 'text-fg'
            }`}
          />
        ) : (
          <span
            className={`flex-1 min-w-0 truncate px-2 py-[3px] text-[13.5px] ${
              subtask.text ? (subtask.done ? 'text-fg-muted line-through' : 'text-fg') : 'text-fg-faint'
            }`}
          >
            {subtask.text || t('subtask.placeholder')}
          </span>
        )}
        <button
          type="button"
          data-subtask-chevron
          onClick={() => {
            if (expanded) {
              setPinned(false);
              setHoverSuppressed(true);
            } else {
              setPinned(true);
            }
          }}
          title={expanded ? t('subtask.collapse') : t('subtask.expand')}
          aria-label={expanded ? t('subtask.collapse') : t('subtask.expand')}
          className={`opacity-70 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 px-1 py-0.5 rounded-[3px] transition-all ${
            hasDetail ? 'text-accent' : 'text-fg-muted'
          } hover:bg-bg-3`}
        >
          <motion.div
            {...MOTION.rotate(expanded)}
          >
            <Icon.ChevronDown size={12} />
          </motion.div>
        </button>
        <button
          type="button"
          onClick={() => onRemove(index)}
          aria-label={t('subtask.remove')}
          className="opacity-70 md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100 text-fg-muted hover:text-danger px-1.5 py-0.5 rounded-[3px] hover:bg-bg-3 transition-all"
        >
          <Icon.X size={12} />
        </button>
      </motion.div>

      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            {...MOTION.panel}
            className="ml-6 mr-2 mb-1 flex flex-col gap-2"
          >
            <div className="flex flex-col gap-1">
              <label className="text-[11px] font-medium text-fg-muted uppercase tracking-wide">
                {t('subtask.description')}
              </label>
              <BlockNoteMarkdownEditor
                value={subtask.description ?? ''}
                onChange={val => onDescriptionChange(index, val)}
                placeholder={t('subtask.descriptionPlaceholder')}
                minHeight="80px"
              />
            </div>
            <AnimatePresence initial={false}>
              {showReport && (
                <motion.div
                  {...MOTION.panel}
                  className="flex flex-col gap-1"
                >
                  <label className="text-[11px] font-medium text-fg-muted uppercase tracking-wide">
                    {t('subtask.report')}
                    {subtask.done && (
                      <span className="ml-1 text-fg-faint normal-case font-normal tracking-normal">
                        {t('subtask.aiFillsThis')}
                      </span>
                    )}
                  </label>
                  <BlockNoteMarkdownEditor
                    value={subtask.report ?? ''}
                    onChange={val => onReportChange(index, val)}
                    placeholder={t('subtask.reportPlaceholder')}
                    minHeight="60px"
                  />
                </motion.div>
              )}
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
