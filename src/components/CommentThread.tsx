/**
 * @file Comments with author and time, oldest first (t149)
 * @description Shows the comments of a DOD or of the task itself and a field
 * for a new one. The user writes as "Human"; the newest comment has a pencil
 * and an × (with a question back) as long as it is the user's own (src/lib/comments.ts). The parent saves the
 * changed list with the normal autosave.
 *
 * 📖 t153: Enter or the button saves, Shift+Enter starts a new line, Esc drops
 * the text (the task stays open). The text being written lives in
 * src/lib/comment-drafts.ts under `draftKey`; leaving the task saves it.
 *
 * @functions
 *  → CommentText: markdown with the line breaks as typed
 *  → formatTime: date and time in the language of the board
 *  → CommentField: growing text field with a send button (also Enter)
 *  → CommentThread: the list and the field for a new comment
 *
 * @exports CommentText, formatTime, CommentThread
 * @see src/lib/comments.ts
 */

import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { COMMENT_HUMAN, editLastComment, isEditable, newComment, removeLastComment } from '../lib/comments';
import { setEditDraft, setNewDraft, useCommentDrafts } from '../lib/comment-drafts';
import { confirmRemove } from '../lib/confirm-remove';
import type { TaskComment } from '../lib/types';
import { MarkdownContent } from './agent/MarkdownContent';
import { Icon } from './Icons';

/** 📖 Markdown joins single line breaks into one paragraph; people expect the lines they typed. */
export function CommentText({ text }: { text: string }) {
  return <MarkdownContent text={text.replace(/([^\n])\n(?!\n)/g, '$1  \n')} />;
}

/** 📖 Also the time of a question (t162), so both always look the same. */
export function formatTime(iso: string, language: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(language, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function CommentField({ text, onText, sendLabel, onSend, onCancel }: {
  text: string;
  onText: (text: string) => void;
  sendLabel: string;
  onSend: (text: string) => void;
  /** Only when changing a comment: back to its old text. */
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const field = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (!field.current) return;
    field.current.style.height = 'auto';
    field.current.style.height = `${field.current.scrollHeight + 2}px`;
  }, [text]);

  const send = () => {
    if (text.trim()) onSend(text);
  };

  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        ref={field}
        rows={1}
        autoFocus={onCancel !== undefined}
        data-comment-field
        data-kd-native-undo=""
        value={text}
        placeholder={t('comments.placeholder', 'Write a comment...')}
        onChange={e => onText(e.target.value)}
        onKeyDown={e => {
          // 📖 While an accent or a suggestion is being composed, Enter and Esc belong to the input method.
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            send();
          } else if (e.key === 'Escape' && (text || onCancel)) {
            // 📖 Esc drops the text; the window handler skips a prevented Esc, so the task stays open.
            e.preventDefault();
            if (onCancel) onCancel();
            else onText('');
          }
        }}
        className="kd-text-field block w-full resize-none overflow-hidden rounded-[6px] border border-border bg-transparent px-2.5 py-1.5 text-[13.5px] leading-[20px] text-fg outline-none placeholder:text-fg-faint focus:border-border-strong"
      />
      {(text.trim() || onCancel) && (
        <div className="flex gap-2">
          <button type="button" data-comment-send onClick={send} disabled={!text.trim()} className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground disabled:opacity-50">
            {sendLabel}
          </button>
          {onCancel && (
            <button type="button" onClick={onCancel} className="px-1.5 py-1 text-[12px] text-fg-muted hover:text-fg">
              {t('comments.cancel', 'Cancel')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

interface CommentThreadProps {
  comments: TaskComment[];
  onChange: (comments: TaskComment[]) => void;
  draftKey: string;
  readOnly?: boolean;
}

export function CommentThread({ comments, onChange, draftKey, readOnly = false }: CommentThreadProps) {
  const { t, i18n } = useTranslation();
  const draft = useCommentDrafts(state => state.drafts[draftKey]);
  // 📖 Holds the time of the comment being edited, so an answer arriving below it ends the editing.
  const edit = draft?.edit;

  return (
    <div data-comments className="flex flex-col gap-2.5">
      {comments.map((comment, index) => {
        const editable = !readOnly && isEditable(comments, index, COMMENT_HUMAN);
        return (
          <div key={`${comment.at}-${index}`} data-comment={comment.author} className="border-l-2 border-border-strong pl-3">
            <div className="flex items-center gap-1.5 text-[12px] leading-[18px] text-fg-muted">
              <span className="font-semibold text-fg">{comment.author}</span>
              <span aria-hidden>·</span>
              <time dateTime={comment.at}>{formatTime(comment.at, i18n.language)}</time>
              {comment.edited && (
                <span title={formatTime(comment.edited, i18n.language)}>({t('comments.edited', 'edited')})</span>
              )}
              {editable && edit?.at !== comment.at && (
                <>
                  <button
                    type="button"
                    data-comment-edit
                    onClick={() => setEditDraft(draftKey, { at: comment.at, text: comment.text })}
                    title={t('comments.edit', 'Edit comment')}
                    aria-label={t('comments.edit', 'Edit comment')}
                    className="flex h-[18px] w-[18px] items-center justify-center rounded-[3px] hover:bg-bg-3 hover:text-fg"
                  >
                    <Icon.Pencil size={12} />
                  </button>
                  <button
                    type="button"
                    data-comment-remove
                    onClick={() => {
                      if (confirmRemove(comment.text, t('comments.confirmRemove', 'Really delete this comment?'))) onChange(removeLastComment(comments, COMMENT_HUMAN));
                    }}
                    title={t('comments.remove', 'Delete comment')}
                    aria-label={t('comments.remove', 'Delete comment')}
                    className="flex h-[18px] w-[18px] items-center justify-center rounded-[3px] hover:bg-bg-3 hover:text-danger"
                  >
                    <Icon.X size={12} />
                  </button>
                </>
              )}
            </div>
            {editable && edit?.at === comment.at ? (
              <CommentField
                text={edit.text}
                onText={text => setEditDraft(draftKey, { at: comment.at, text })}
                sendLabel={t('comments.save', 'Save')}
                onSend={text => { onChange(editLastComment(comments, COMMENT_HUMAN, text)); setEditDraft(draftKey, undefined); }}
                onCancel={() => setEditDraft(draftKey, undefined)}
              />
            ) : (
              <CommentText text={comment.text} />
            )}
          </div>
        );
      })}
      {!readOnly && (
        <CommentField
          text={draft?.text ?? ''}
          onText={text => setNewDraft(draftKey, text)}
          sendLabel={t('comments.send', 'Comment')}
          onSend={text => { onChange([...comments, newComment(COMMENT_HUMAN, text)]); setNewDraft(draftKey, ''); }}
        />
      )}
    </div>
  );
}
