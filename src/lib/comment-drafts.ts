/**
 * @file Comments being written, before they are saved (t153)
 * @description Holds the text of every comment field of the open task: a new
 * comment (on the task or a DOD) and a comment being changed with the pencil.
 * The fields show it, and every way out of the task saves it
 * (`saveCommentDrafts` and `saveDrawer` in src/lib/store.ts), so a comment is
 * not lost when "Comment" was not pressed.
 *
 * 📖 One place for all fields, because closing has to save several of them as
 * one change; a field that saved itself while it disappears would overwrite
 * the others and come too late for the write.
 *
 * 📖 A DOD has no id, so its draft hangs on its name (and, for equal names,
 * on which of them it is). Renaming or deleting a DOD moves the drafts along
 * with rekeyCommentDrafts.
 *
 * @functions
 *  → taskDraftKey / subtaskDraftKeys: where the drafts of a task are kept
 *  → setNewDraft / setEditDraft: change or drop one draft
 *  → rekeyCommentDrafts: follow renamed and deleted DODs
 *  → applyCommentDrafts: the task with its drafts turned into comments
 *  → clearCommentDrafts: forget the drafts of a task
 *
 * @exports CommentDraft, useCommentDrafts, taskDraftKey, subtaskDraftKeys, setNewDraft, setEditDraft, rekeyCommentDrafts, applyCommentDrafts, clearCommentDrafts
 * @see src/components/CommentThread.tsx
 */

import { create } from 'zustand';
import { COMMENT_HUMAN, editLastComment, newComment, parseComments, serializeComments } from './comments';
import type { Subtask, TaskComment, TaskFrontmatter } from './types';

export interface CommentDraft {
  /** Text in the field for a new comment. */
  text?: string;
  /** The comment being changed with the pencil: its time and the new text. */
  edit?: { at: string; text: string };
}

export const useCommentDrafts = create<{ drafts: Record<string, CommentDraft> }>(() => ({ drafts: {} }));

export const taskDraftKey = (taskId: string) => taskId;

/** One key per row, in order; null for a deleted row (null in the list). */
export function subtaskDraftKeys(taskId: string, subtasks: (Subtask | null)[]): (string | null)[] {
  const seen = new Map<string, number>();
  return subtasks.map(subtask => {
    if (!subtask) return null;
    const nth = seen.get(subtask.text) ?? 0;
    seen.set(subtask.text, nth + 1);
    return `${taskId}:${nth}:${subtask.text}`;
  });
}

function patchDraft(key: string, patch: CommentDraft): void {
  useCommentDrafts.setState(({ drafts }) => {
    const { [key]: current, ...others } = drafts;
    const next = { ...current, ...patch };
    return { drafts: next.text || next.edit ? { ...others, [key]: next } : others };
  });
}

export const setNewDraft = (key: string, text: string) => patchDraft(key, { text });
export const setEditDraft = (key: string, edit: CommentDraft['edit']) => patchDraft(key, { edit });

/** 📖 `after` has a row for every row of `before`: renamed, or null when it was deleted. */
export function rekeyCommentDrafts(taskId: string, before: Subtask[], after: (Subtask | null)[]): void {
  const { drafts } = useCommentDrafts.getState();
  const oldKeys = subtaskDraftKeys(taskId, before);
  const newKeys = subtaskDraftKeys(taskId, after);
  if (oldKeys.every((key, index) => key === newKeys[index] || !drafts[key!])) return;
  const next = { ...drafts };
  for (const key of oldKeys) delete next[key!];
  oldKeys.forEach((key, index) => {
    const draft = drafts[key!];
    const newKey = newKeys[index];
    if (draft && newKey) next[newKey] = draft;
  });
  useCommentDrafts.setState({ drafts: next });
}

function withDraft(comments: TaskComment[], draft: CommentDraft | undefined): TaskComment[] {
  if (!draft) return comments;
  const changed = draft.edit && draft.edit.at === comments[comments.length - 1]?.at
    ? editLastComment(comments, COMMENT_HUMAN, draft.edit.text)
    : comments;
  return draft.text?.trim() ? [...changed, newComment(COMMENT_HUMAN, draft.text)] : changed;
}

/** 📖 Returns `data` itself when there is nothing to save (no text, only blanks, or an unchanged comment). */
export function applyCommentDrafts<T extends { frontmatter: TaskFrontmatter; subtasks: Subtask[] }>(taskId: string, data: T): T {
  const { drafts } = useCommentDrafts.getState();
  const keys = subtaskDraftKeys(taskId, data.subtasks);
  let changed = false;
  const subtasks = data.subtasks.map((subtask, index) => {
    const before = subtask.comments ?? [];
    const comments = withDraft(before, drafts[keys[index]!]);
    if (comments === before) return subtask;
    changed = true;
    return { ...subtask, comments };
  });
  const before = parseComments(data.frontmatter.comments);
  const comments = withDraft(before, drafts[taskDraftKey(taskId)]);
  if (comments === before && !changed) return data;
  return {
    ...data,
    subtasks,
    frontmatter: comments === before ? data.frontmatter : { ...data.frontmatter, comments: serializeComments(comments) },
  };
}

export function clearCommentDrafts(taskId: string): void {
  useCommentDrafts.setState(({ drafts }) => ({
    drafts: Object.fromEntries(Object.entries(drafts).filter(([key]) => key !== taskDraftKey(taskId) && !key.startsWith(`${taskId}:`))),
  }));
}
