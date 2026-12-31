/**
 * @file One question with its answer options (t149)
 * @description Card in the Questions section: the fixed question text, an
 * explanation, attached files, the lettered options as a single choice, and
 * "Other" with an own text in the same frame. Choosing an option answers the
 * question, "Clear answer" opens it again.
 *
 * 📖 The text of "Other" can only be typed while "Other" is chosen. It stays,
 * greyed out, when another option is chosen (t149 Q.1).
 *
 * 📖 Files dropped on the card or picked with "+ Attachment" are attached to
 * the task and named in the question (useTaskAttachments, `data-question`).
 *
 * 📖 t162: the time the question was asked stands below its text, written as in
 * a comment; older questions have none and show none.
 *
 * 📖 t219: an answered question has a blue frame and shimmer around the whole
 * card, built like the green one of a checked DOD (SubtaskItem).
 *
 * @functions
 *  → QuestionCard: the card
 * @exports QuestionCard, QuestionFiles
 * @see src/lib/questions.ts
 */

import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { attachmentName } from '../lib/attachments';
import { confirmRemove } from '../lib/confirm-remove';
import { choose, chosenOption, OTHER, parseQuestion, questionLabel } from '../lib/questions';
import type { Subtask } from '../lib/types';
import { AssigneeSelect } from './AssigneeSelect';
import { CommentText, formatTime } from './CommentThread';
import { Icon } from './Icons';

export interface QuestionFiles {
  /** Paths of the files attached to the task. */
  attachments: string[];
  onOpen: (path: string) => void;
  onAdd: (files: File[], question: string) => void;
}

interface QuestionCardProps {
  question: Subtask;
  files?: QuestionFiles;
  onChange: (question: Subtask) => void;
  onRemove: () => void;
}

export function QuestionCard({ question, files, onChange, onRemove }: QuestionCardProps) {
  const { t, i18n } = useTranslation();
  const fileInput = useRef<HTMLInputElement>(null);
  const otherField = useRef<HTMLTextAreaElement>(null);
  const label = questionLabel(question);
  const paths = files?.attachments ?? [];
  const parts = parseQuestion(question.description, paths.map(attachmentName));
  const chosen = chosenOption(question);
  const other = chosen === OTHER;
  const ownText = question.answer ?? '';

  useLayoutEffect(() => {
    const field = otherField.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [ownText, other]);

  const remove = () => {
    if (confirmRemove(question.text, t('question.confirmRemove', 'Really delete this question?'))) onRemove();
  };

  const optionRow = (choice: string, letter: string, content: ReactNode, below?: ReactNode) => {
    const selected = chosen === choice;
    return (
      <div
        key={choice}
        data-option={choice}
        className={`rounded-[7px] border transition-colors ${selected ? 'border-[#4a8fe7] bg-[#4a8fe7]/[0.14]' : 'border-border hover:border-border-strong'}`}
      >
        <button
          type="button"
          role="radio"
          aria-checked={selected}
          onClick={() => {
            if (!selected) onChange(choose(question, choice));
            if (choice === OTHER) requestAnimationFrame(() => otherField.current?.focus());
          }}
          className="flex w-full items-start gap-2.5 px-2.5 py-1.5 text-left"
        >
          <span aria-hidden className={`mt-[3px] h-[14px] w-[14px] flex-shrink-0 rounded-full bg-transparent ${selected ? 'border-[4.5px] border-[#4a8fe7]' : 'border-[1.5px] border-fg-faint'}`} />
          <span aria-hidden className="w-4 flex-shrink-0 text-[13.5px] font-semibold leading-[20px] text-fg-muted">{letter}</span>
          <span className="min-w-0 flex-1 whitespace-pre-wrap text-[13.5px] leading-[20px] text-fg [overflow-wrap:anywhere]">{content}</span>
        </button>
        {below}
      </div>
    );
  };

  return (
    <div
      data-question={label}
      data-question-done={question.done || undefined}
      // 📖 The shimmer is an image, not a color: the text-field rule of a tinted card sets the background color.
      className={`kd-text-field group/question rounded-[9px] border px-3.5 py-3 transition-colors duration-150 ${
        question.done
          ? 'border-[#4a8fe7]/40 bg-[linear-gradient(rgb(74_143_231/0.1),rgb(74_143_231/0.1))]'
          : 'border-border bg-bg/30'
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span data-question-number className="flex-shrink-0 font-mono text-[12.5px] leading-[21px] tabular-nums text-fg-muted">Q.{label}</span>
        <span data-question-text className="min-w-0 flex-1 whitespace-normal break-words text-[14.5px] font-semibold leading-[21px] text-fg [overflow-wrap:anywhere]">{question.text}</span>
        {question.done && (
          <button
            type="button"
            data-clear-answer
            onClick={() => onChange(choose(question, undefined))}
            className="h-[22px] flex-shrink-0 whitespace-nowrap rounded-[5px] border border-border px-2 text-[11.5px] text-fg-muted hover:border-border-strong hover:text-fg"
          >
            {t('question.clear', 'Clear answer')} ✕
          </button>
        )}
        <AssigneeSelect value={question.assignee} onChange={assignee => onChange({ ...question, assignee })} />
        <button
          type="button"
          onClick={remove}
          aria-label={t('question.remove', 'Remove question')}
          title={t('question.remove', 'Remove question')}
          className="mt-px flex-shrink-0 rounded-[3px] px-1 py-1 text-fg-muted opacity-70 transition-all hover:bg-bg-3 hover:text-danger md:opacity-0 md:group-focus-within/question:opacity-100 md:group-hover/question:opacity-100"
        >
          <Icon.X size={12} />
        </button>
      </div>

      <div className="mt-1.5 flex flex-col gap-2 md:pl-[38px]">
        {question.asked && (
          <time data-question-asked dateTime={question.asked} className="text-[12px] leading-[18px] text-fg-muted">{formatTime(question.asked, i18n.language)}</time>
        )}
        {parts.intro && <div data-question-intro className="opacity-80"><CommentText text={parts.intro} /></div>}

        {(parts.attachments.length > 0 || files) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
            {parts.attachments.map(name => {
              const path = paths.find(entry => attachmentName(entry) === name);
              return path ? (
                <button key={name} type="button" data-question-attachment onClick={() => files?.onOpen(path)} className="text-[#4a8fe7] underline-offset-2 hover:underline">
                  📎 {name}
                </button>
              ) : <span key={name} data-question-attachment className="text-fg-muted">📎 {name}</span>;
            })}
            {files && (
              <>
                <button type="button" data-question-add-file onClick={() => fileInput.current?.click()} className="text-[12px] text-fg-muted hover:text-fg">
                  + {t('attachments.addFile', 'Attachment')}
                </button>
                <input
                  ref={fileInput}
                  type="file"
                  multiple
                  hidden
                  onChange={e => {
                    const picked = Array.from(e.target.files ?? []);
                    e.target.value = '';
                    if (picked.length > 0) files.onAdd(picked, label);
                  }}
                />
              </>
            )}
          </div>
        )}

        <div role="radiogroup" aria-label={question.text} className="flex flex-col gap-1.5">
          {parts.options.map(option => optionRow(option.letter, option.letter, option.text))}
          {optionRow(OTHER, '…', t('question.other', 'Other (own answer)'), (other || ownText) && (
            <textarea
              ref={otherField}
              rows={1}
              data-question-other
              disabled={!other}
              value={ownText}
              placeholder={t('question.answerPlaceholder', 'Answer...')}
              onChange={e => onChange({ ...choose(question, OTHER), answer: e.target.value })}
              onKeyDown={e => {
                if (e.key !== 'Escape') return;
                e.preventDefault();
                e.currentTarget.blur();
              }}
              className={`block w-full resize-none overflow-hidden border-t border-border/60 bg-transparent py-1.5 pl-[60px] pr-2.5 text-[13.5px] leading-[20px] outline-none placeholder:text-fg-faint ${other ? 'text-fg' : 'cursor-not-allowed text-fg-faint'}`}
            />
          ))}
        </div>

        {parts.notes && <div className="opacity-80"><CommentText text={parts.notes} /></div>}
      </div>
    </div>
  );
}
