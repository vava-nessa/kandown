/**
 * @file Comments with author and time, oldest first (t149)
 * @description Shows the comments of a DOD or of the task itself and a field
 * for a new one. The user writes as "Human"; the newest comment has a pencil
 * and an × (with a question back) as long as it is the user's own (src/lib/comments.ts). The parent saves the
 * changed list with the normal autosave.
 *
 * 📖 A text that was not sent yet survives closing the task window: drafts are
 * kept in memory under `draftKey`.
 *
 * @functions
 *  → CommentText: markdown with the line breaks as typed
 *  → CommentField: growing text field with a send button (also Cmd+Enter)
 *  → CommentThread: the list and the field for a new comment
 *
 * @exports CommentText, CommentThread
 * @see src/lib/comments.ts
 */

import { useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { COMMENT_HUMAN, editLastComment, isEditable, newComment, removeLastComment } from '../lib/comments';
import { confirmRemove } from '../lib/confirm-remove';
import type { TaskComment } from '../lib/types';
import { MarkdownContent } from './agent/MarkdownContent';
import { Icon } from './Icons';

const drafts = new Map<string, string>();

/** 📖 Markdown joins single line breaks into one paragraph; people expect the lines they typed. */
export function CommentText({ text }: { text: string }) {
  return <MarkdownContent text={text.replace(/([^\n])\n(?!\n)/g, '$1  \n')} />;
}

function formatTime(iso: string, language: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(language, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

function CommentField({ initial, draftKey, sendLabel, onSend, onCancel }: {
  initial?: string;
  draftKey?: string;
  sendLabel: string;
  onSend: (text: string) => void;
  onCancel?: () => void;
}) {
  const { t } = useTranslation();
  const [text, setText] = useState(() => initial ?? (draftKey ? drafts.get(draftKey) : undefined) ?? '');
  const field = useRef<HTMLTextAreaElement>(null);

  useLayoutEffect(() => {
    if (!field.current) return;
    field.current.style.height = 'auto';
    field.current.style.height = `${field.current.scrollHeight + 2}px`;
  }, [text]);

  const change = (value: string) => {
    setText(value);
    if (!draftKey) return;
    if (value) drafts.set(draftKey, value);
    else drafts.delete(draftKey);
  };
  const send = () => {
    if (!text.trim()) return;
    onSend(text);
    change('');
  };

  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        ref={field}
        rows={1}
        autoFocus={initial !== undefined}
        data-comment-field
        data-kd-native-undo=""
        value={text}
        placeholder={t('comments.placeholder', 'Write a comment...')}
        onChange={e => change(e.target.value)}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            send();
          } else if (e.key === 'Escape' && (text || onCancel)) {
            // 📖 Esc leaves the field; the window handler skips a prevented Esc.
            e.preventDefault();
            if (onCancel) onCancel();
            else e.currentTarget.blur();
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
  // 📖 Time of the comment being edited, so an answer arriving below it ends the editing.
  const [editing, setEditing] = useState<string | null>(null);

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
              {editable && editing !== comment.at && (
                <>
                  <button
                    type="button"
                    data-comment-edit
                    onClick={() => setEditing(comment.at)}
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
            {editable && editing === comment.at ? (
              <CommentField
                initial={comment.text}
                sendLabel={t('comments.save', 'Save')}
                onSend={text => { onChange(editLastComment(comments, COMMENT_HUMAN, text)); setEditing(null); }}
                onCancel={() => setEditing(null)}
              />
            ) : (
              <CommentText text={comment.text} />
            )}
          </div>
        );
      })}
      {!readOnly && (
        <CommentField
          draftKey={draftKey}
          sendLabel={t('comments.send', 'Comment')}
          onSend={text => onChange([...comments, newComment(COMMENT_HUMAN, text)])}
        />
      )}
    </div>
  );
}
