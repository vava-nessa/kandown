/**
 * @file Text filter of the filter row (t136)
 * @description The "Text" pill of the filter row (CategoryFilterRow) finds
 * tasks by a piece of text. "Match case" and the places to search (ticket
 * number, title, description, subtasks/DOD, questions, report, dependencies)
 * are switched on or off one by one. The choice is remembered per board in this browser.
 *
 * 📖 The text is searched literally, as one string: "a b" finds "a b", not
 * "a" and "b" apart. Spaces at the start and end are ignored.
 * 📖 t217: "161" and "t161" find the ticket t161 (place "ticket") and every
 * ticket that depends on it (place "dependencies").
 * 📖 The store fills one TaskSearchText per task on every board load (`taskTexts`
 * in src/lib/store.ts). It does not use the lazy `taskContents` cache of the
 * header search: that cache stays empty on large boards opened through the CLI.
 *
 * @functions
 *  → taskSearchText       : the searchable text of one task, per place
 *  → buildTaskTexts       : the same for all tasks of a load, by task id
 *  → isTextFilterActive   : is there a text and at least one place to search?
 *  → passesTextFilter     : does a task contain the text in a chosen place?
 *  → readTextFilter / writeTextFilter : remembered per board
 * @exports TEXT_SECTIONS, TextSection, TextFilter, TaskSearchText, DEFAULT_TEXT_FILTER, taskSearchText, buildTaskTexts, isTextFilterActive, passesTextFilter, textFilterStorageKey, readTextFilter, writeTextFilter
 */

import { parseComments } from './comments';
import type { Subtask, TaskContent } from './types';

export const TEXT_SECTIONS = ['ticket', 'title', 'description', 'subtasks', 'questions', 'report', 'dependencies'] as const;
export type TextSection = typeof TEXT_SECTIONS[number];

export interface TextFilter {
  text: string;
  matchCase: boolean;
  sections: Record<TextSection, boolean>;
}

/** 📖 Places read from the board task itself; its title also knows legacy titles. */
type BoardTextSection = 'ticket' | 'title' | 'dependencies';
export type TaskSearchText = Record<Exclude<TextSection, BoardTextSection>, string>;

export const DEFAULT_TEXT_FILTER: TextFilter = {
  text: '',
  matchCase: false,
  sections: { ticket: true, title: true, description: true, subtasks: true, questions: true, report: true, dependencies: true },
};

/** 📖 The headings of the two lists stay in the body; without this, "questions" would match every task that has the section. */
const LIST_HEADING = /^#{1,6}\s+(subtasks?|questions?)\s*$/gim;

const itemText = (item: Subtask) => [item.text, item.description, item.answer, item.report, ...(item.comments ?? []).map(comment => comment.text)].filter(Boolean).join('\n');

export function taskSearchText({ frontmatter, subtasks, body }: TaskContent): TaskSearchText {
  const isQuestion = (item: Subtask) => typeof item.question === 'number';
  return {
    description: body.replace(LIST_HEADING, ''),
    subtasks: subtasks.filter(item => !isQuestion(item)).map(itemText).join('\n'),
    questions: subtasks.filter(isQuestion).map(itemText).join('\n'),
    // 📖 t149: comments took the place of the report, both are searched together.
    report: [frontmatter.report, ...parseComments(frontmatter.comments).map(comment => comment.text)].filter(text => typeof text === 'string' && text).join('\n'),
  };
}

export function buildTaskTexts(tasks: TaskContent[]): Map<string, TaskSearchText> {
  return new Map(tasks.map(task => [task.frontmatter.id, taskSearchText(task)]));
}

/** 📖 Without a place to search the filter is off, like an empty chip list: it filters nothing. */
export function isTextFilterActive(filter: TextFilter): boolean {
  return filter.text.trim() !== '' && TEXT_SECTIONS.some(section => filter.sections[section]);
}

export function passesTextFilter(
  task: { id: string; title: string; dependsOn: string[] },
  filter: TextFilter,
  texts: ReadonlyMap<string, TaskSearchText>,
): boolean {
  if (!isTextFilterActive(filter)) return true;
  const fold = (value: string) => (filter.matchCase ? value : value.toLowerCase());
  const wanted = fold(filter.text.trim());
  const places: Partial<Record<TextSection, string>> = {
    ...texts.get(task.id),
    ticket: task.id,
    title: task.title,
    dependencies: task.dependsOn.join('\n'),
  };
  return TEXT_SECTIONS.some(section =>
    filter.sections[section] && fold(places[section] ?? '').includes(wanted));
}

export function textFilterStorageKey(board: string | null | undefined): string {
  return `kandown:text-filter:${board || 'default'}`;
}

export function readTextFilter(board: string | null | undefined): TextFilter {
  const filter: TextFilter = { ...DEFAULT_TEXT_FILTER, sections: { ...DEFAULT_TEXT_FILTER.sections } };
  try {
    if (typeof localStorage === 'undefined') return filter;
    const raw = JSON.parse(localStorage.getItem(textFilterStorageKey(board)) ?? 'null') as Partial<TextFilter> | null;
    if (!raw || typeof raw !== 'object') return filter;
    if (typeof raw.text === 'string') filter.text = raw.text;
    if (typeof raw.matchCase === 'boolean') filter.matchCase = raw.matchCase;
    for (const section of TEXT_SECTIONS) {
      const value = raw.sections?.[section];
      if (typeof value === 'boolean') filter.sections[section] = value;
    }
    return filter;
  } catch {
    return filter;
  }
}

export function writeTextFilter(board: string | null | undefined, filter: TextFilter): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(textFilterStorageKey(board), JSON.stringify(filter));
  } catch {
    // 📖 Storage blocked: the filter still works, it is just not remembered.
  }
}
