/**
 * @file Comments on a task and on its DODs (t149)
 * @description Reads and writes comments with author and time, oldest first.
 * The same line format is used twice: below a checklist item in the body and
 * in the `comments:` frontmatter field for the task itself. The browser and
 * the MCP server call it whenever a comment is shown, added or edited.
 *
 * 📖 Format: `[COMMENT Human 2026-12-28T10:02:00Z] first line`, further lines
 * as `[COMMENT] next line`. An edited comment keeps its time and carries
 * `edited=<time>` in the header.
 *
 * 📖 Only the newest comment can be changed or deleted, and only by its author: as soon
 * as somebody has written below it, it is part of the record (t149 Q.6).
 *
 * @functions
 *  → commentLines: one comment as file lines (without indent)
 *  → readCommentLine: adds a file line to a comment list, false when it is none
 *  → parseComments / serializeComments: the `comments:` frontmatter field
 *  → timestamp: a time as written in the file (default: now)
 *  → newComment: comment with the current time
 *  → isEditable: true for the newest comment when it is by this author
 *  → editLastComment: new text for the newest comment
 *  → removeLastComment: the list without the newest comment
 *
 * @exports COMMENT_HUMAN, COMMENT_KI, commentLines, readCommentLine, parseComments, serializeComments, timestamp, newComment, isEditable, editLastComment, removeLastComment
 * @see src/lib/parser.ts
 */

import type { TaskComment } from './types';

export const COMMENT_HUMAN = 'Human';
export const COMMENT_KI = 'KI';

const COMMENT_LINE = /^\s*\[COMMENT(?: ([^\]\s]+) ([^\]\s]+?)(?: edited=([^\]\s]+))?)?\]\s?(.*)$/;

/** 📖 The one time format of the task file, also for questions (t162). */
export const timestamp = (date = new Date()) => date.toISOString().replace(/\.\d{3}Z$/, 'Z');

export function commentLines(comment: TaskComment): string[] {
  const [first = '', ...rest] = comment.text.replace(/\r\n?/g, '\n').split('\n');
  const edited = comment.edited ? ` edited=${comment.edited}` : '';
  return [`[COMMENT ${comment.author} ${comment.at}${edited}] ${first}`, ...rest.map(line => `[COMMENT] ${line}`)];
}

export function readCommentLine(line: string, comments: TaskComment[]): boolean {
  const match = line.match(COMMENT_LINE);
  if (!match) return false;
  const [, author, at, edited, text = ''] = match;
  if (author && at) {
    comments.push({ author, at, ...(edited ? { edited } : {}), text });
    return true;
  }
  const last = comments[comments.length - 1];
  if (!last) return false;
  last.text += `\n${text}`;
  return true;
}

export function parseComments(value: unknown): TaskComment[] {
  const comments: TaskComment[] = [];
  if (typeof value !== 'string') return comments;
  for (const line of value.split('\n')) readCommentLine(line, comments);
  return comments;
}

export function serializeComments(comments: TaskComment[]): string {
  return comments.flatMap(commentLines).join('\n');
}

export function newComment(author: string, text: string, date = new Date()): TaskComment {
  return { author, at: timestamp(date), text: text.replace(/\r\n?/g, '\n').trim() };
}

export function isEditable(comments: TaskComment[], index: number, author: string): boolean {
  return index === comments.length - 1 && comments[index]?.author === author;
}

/** 📖 Unchanged when the newest comment is not by `author` or the new text is empty. */
export function editLastComment(comments: TaskComment[], author: string, text: string, date = new Date()): TaskComment[] {
  const index = comments.length - 1;
  const next = text.replace(/\r\n?/g, '\n').trim();
  if (!isEditable(comments, index, author) || !next || next === comments[index]!.text) return comments;
  return [...comments.slice(0, index), { ...comments[index]!, text: next, edited: timestamp(date) }];
}

/** 📖 Unchanged when the newest comment is not by `author`. */
export function removeLastComment(comments: TaskComment[], author: string): TaskComment[] {
  return isEditable(comments, comments.length - 1, author) ? comments.slice(0, -1) : comments;
}
