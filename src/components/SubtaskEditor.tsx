/**
 * @file Subtask editor section
 * @description Reusable checklist editor rendered below a task description in
 * both the mobile drawer and desktop workspace. It keeps the interaction model
 * (toggle, edit, add, remove, expand details, and keyboard insertion) in one
 * place while the parent owns persistence through the Zustand drawer state.
 *
 * 📖 Two settings shape it (t91): `ui.checklistLabel` names the list
 * "Subtasks" or "DOD" (display only, the file keeps `## Subtasks`), and
 * `ui.checklistEnterAddsRow` decides whether Enter in a new row starts the next
 * one (default on).
 *
 * 📖 t101/t149: with `kind="questions"` the same editor shows the task's
 * questions as cards (QuestionCard). The text of a question is typed once in
 * the field under the list and is fixed afterwards; a new question gets the
 * highest number + 1.
 *
 * 📖 Subtasks are deliberately edited as a plain `Subtask[]`; the parent marks
 * the drawer dirty and schedules the existing markdown autosave after each
 * change. This keeps the UI responsive without creating a second persistence
 * path or hiding the task-file format from the store.
 *
 * @functions
 *  → SubtaskEditor — checklist section with progress and add controls
 *
 * @exports SubtaskEditor
 * @see src/components/SubtaskItem.tsx
 * @see src/lib/parser.ts
 */

import { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { KbdButton } from './KbdButton';
import { SubtaskItem } from './SubtaskItem';
import { MOTION } from '../lib/motion-presets';
import { rekeyCommentDrafts, subtaskDraftKeys } from '../lib/comment-drafts';
import { useStore } from '../lib/store';
import { insertQuestion, questionLabel } from '../lib/questions';
import { singleLine } from '../lib/single-line';
import { QuestionCard, type QuestionFiles } from './QuestionCard';
import type { Subtask, TaskComment } from '../lib/types';

interface SubtaskEditorProps {
  /** The task's whole checklist (subtasks and questions, t101). */
  subtasks: Subtask[];
  onSubtasksChange: (subtasks: Subtask[]) => void;
  /** 📖 t101: 'questions' shows only the questions (section "Questions"), the
   * default only the subtasks. Both edit the same list. */
  kind?: 'subtasks' | 'questions';
  /** 📖 t149: files of the task, shown and added in the questions. */
  questionFiles?: QuestionFiles;
}

export function SubtaskEditor({ subtasks, onSubtasksChange, kind = 'subtasks', questionFiles }: SubtaskEditorProps) {
  const { t } = useTranslation();
  const questions = kind === 'questions';
  const dod = useStore(s => s.config.ui.checklistLabel === 'dod') && !questions;
  const enterAddsRow = useStore(s => s.config.ui.checklistEnterAddsRow !== false);
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  // 📖 Positions (in the whole list) of the rows this editor shows.
  const shown = subtasks
    .map((subtask, index) => ({ subtask, index }))
    .filter(entry => (typeof entry.subtask.question === 'number') === questions);
  const total = shown.length;
  const done = shown.filter(entry => entry.subtask.done).length;
  const newRow = (): Subtask => ({ done: false, text: '' });
  const taskId = useStore(s => s.drawerTaskId) ?? '';
  const draftKeys = subtaskDraftKeys(taskId, subtasks);
  // 📖 Text of a question being added; null = the field is closed.
  const [newQuestion, setNewQuestion] = useState<string | null>(null);
  const addQuestion = () => {
    const text = singleLine(newQuestion ?? '');
    setNewQuestion(null);
    if (text) onSubtasksChange(insertQuestion(subtasks, { done: false, text }).items);
  };
  const progress = total > 0 ? Math.round((done / total) * 100) : 0;

  // 📖 Clear the one-shot autofocus flag after the new row has mounted. If it
  // stayed true, later parent renders could unexpectedly steal focus again.
  useEffect(() => {
    if (focusedIndex === null) return;
    const frame = window.requestAnimationFrame(() => setFocusedIndex(null));
    return () => window.cancelAnimationFrame(frame);
  }, [focusedIndex]);

  const updateAt = useCallback((index: number, update: (subtask: Subtask) => Subtask) => {
    if (index < 0 || index >= subtasks.length) return;
    onSubtasksChange(subtasks.map((subtask, currentIndex) => (
      currentIndex === index ? update(subtask) : subtask
    )));
  }, [onSubtasksChange, subtasks]);

  const toggleSubtask = useCallback((index: number) => {
    updateAt(index, subtask => ({ ...subtask, done: !subtask.done }));
  }, [updateAt]);

  const changeSubtask = useCallback((index: number, text: string) => {
    // 📖 A comment being written stays with its DOD when that is renamed.
    rekeyCommentDrafts(taskId, subtasks, subtasks.map((subtask, i) => (i === index ? { ...subtask, text } : subtask)));
    updateAt(index, subtask => ({ ...subtask, text }));
  }, [subtasks, taskId, updateAt]);

  const changeAssignee = useCallback((index: number, assignee: Subtask['assignee']) => {
    updateAt(index, subtask => ({ ...subtask, assignee }));
  }, [updateAt]);

  const changeComments = useCallback((index: number, comments: TaskComment[]) => {
    updateAt(index, subtask => ({ ...subtask, comments }));
  }, [updateAt]);

  const removeSubtask = useCallback((index: number) => {
    if (index < 0 || index >= subtasks.length) return;
    const next = subtasks.filter((_, currentIndex) => currentIndex !== index);
    rekeyCommentDrafts(taskId, subtasks, subtasks.map((subtask, i) => (i === index ? null : subtask)));
    onSubtasksChange(next);
    // 📖 After a named row no field gets the focus: in a rename field Cmd+Z only
    // undoes typing, so the deleted row did not come back (t149).
    if (subtasks[index]!.text !== '') return;
    // 📖 A row that never got a name: go on in the row that took its place, if any.
    const sameKind = (item: Subtask) => typeof item.question !== 'number';
    const following = next.findIndex((item, currentIndex) => currentIndex >= index && sameKind(item));
    const previous = next.map((item, currentIndex) => (sameKind(item) ? currentIndex : -1)).filter(i => i >= 0 && i < index).pop();
    setFocusedIndex(following !== -1 ? following : previous ?? null);
  }, [onSubtasksChange, subtasks, taskId]);

  // 📖 `renamedText`: the subtask at `index` was just renamed (Enter in a new
  // subtask). Rename and insert go out as ONE change, otherwise the insert
  // works on the list from before the rename and drops the new name.
  const insertSubtaskAfter = useCallback((index: number, renamedText?: string) => {
    if (index < -1 || index >= subtasks.length) return;
    const insertionIndex = index + 1;
    const base = renamedText === undefined
      ? subtasks
      : subtasks.map((subtask, currentIndex) => (currentIndex === index ? { ...subtask, text: renamedText } : subtask));
    rekeyCommentDrafts(taskId, subtasks, base);
    const next = [
      ...base.slice(0, insertionIndex),
      newRow(),
      ...base.slice(insertionIndex),
    ];
    onSubtasksChange(next);
    setFocusedIndex(insertionIndex);
  }, [onSubtasksChange, subtasks, taskId]); // eslint-disable-line react-hooks/exhaustive-deps

  const addSubtask = useCallback(() => {
    const next = [...subtasks, newRow()];
    onSubtasksChange(next);
    setFocusedIndex(next.length - 1);
  }, [onSubtasksChange, subtasks]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section aria-labelledby={questions ? 'kandown-questions-heading' : 'kandown-subtasks-heading'}>
      <div className="flex items-center gap-2 mb-2">
        <span
          id={questions ? 'kandown-questions-heading' : 'kandown-subtasks-heading'}
          className="text-[12px] font-semibold uppercase tracking-wider text-fg-muted"
        >
          {questions ? t('question.heading', 'Questions') : dod ? t('dod.heading', 'DOD') : t('drawer.subtasks')}
        </span>
        <span className="text-[12px] text-fg-faint tabular-nums" aria-live="polite">
          {done}/{total}
        </span>
      </div>

      {total > 0 && (
        <div
          className="mb-2 h-[3px] overflow-hidden rounded-full bg-bg-2"
          role="progressbar"
          aria-label={questions ? t('question.progress', { done, total, defaultValue: '{{done}} of {{total}} questions settled' }) : dod ? t('dod.progress', { done, total }) : t('drawer.subtasksProgress', { done, total })}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <motion.div
            className="h-full rounded-full"
            style={{ backgroundColor: done === total ? '#30a46c' : '#a1a1a1' }}
            {...MOTION.progressBar(progress)}
          />
        </div>
      )}

      <div className="flex flex-col gap-2">
        {questions && shown.map(({ subtask, index }) => (
          <QuestionCard
            key={questionLabel(subtask)}
            question={subtask}
            files={questionFiles}
            onChange={next => updateAt(index, () => next)}
            onRemove={() => onSubtasksChange(subtasks.filter((_, currentIndex) => currentIndex !== index))}
          />
        ))}
        <AnimatePresence initial={false}>
          {!questions && shown.map(({ subtask, index }) => (
            <SubtaskItem
              key={index}
              subtask={subtask}
              index={index}
              autoFocus={focusedIndex === index}
              dod={dod}
              enterAddsRow={enterAddsRow}
              onToggle={toggleSubtask}
              onChange={changeSubtask}
              onRemove={removeSubtask}
              onEnterAtEnd={insertSubtaskAfter}
              onAssigneeChange={changeAssignee}
              onCommentsChange={changeComments}
              draftKey={draftKeys[index]!}
            />
          ))}
        </AnimatePresence>
        {total === 0 && newQuestion === null && (
          <p className="kd-text-field rounded-lg border border-border bg-bg/30 px-2.5 py-2 text-[12.5px] text-fg-muted">
            {questions ? t('question.empty', 'No questions yet.') : dod ? t('dod.empty', 'No DODs yet.') : t('subtask.empty')}
          </p>
        )}
      </div>

      {newQuestion !== null && (
        <textarea
          autoFocus
          rows={2}
          data-new-question
          data-kd-native-undo=""
          value={newQuestion}
          placeholder={t('question.placeholder', 'Question...')}
          onChange={e => setNewQuestion(e.target.value)}
          onBlur={addQuestion}
          onKeyDown={e => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addQuestion();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setNewQuestion(null);
            }
          }}
          className="kd-text-field mt-2 block w-full resize-none rounded-[9px] border border-border-strong bg-card px-3 py-2 text-[14px] text-fg outline-none placeholder:text-fg-faint"
        />
      )}

      <KbdButton
        variant="ghost"
        icon="Plus"
        label={questions ? t('question.add', 'Add question') : dod ? t('dod.add', 'Add DOD') : t('drawer.addSubtask')}
        onClick={questions ? () => setNewQuestion('') : addSubtask}
        className="mt-1"
      />
    </section>
  );
}

export type { SubtaskEditorProps };
