/**
 * @file Questions with answer options (t149)
 * @description Splits the stored text of a question into introduction, lettered
 * options, attachments and notes, and decides what its answer is. Used by the
 * question card in the browser and by the MCP server.
 *
 * 📖 A question is answered as soon as an option is chosen; the check in the
 * file (`- [x]`) always follows the choice, so every count and gate keeps
 * working. The own text of "Other" stays stored when another option is chosen.
 *
 * @functions
 *  → parseQuestion: introduction, options, attachments, notes
 *  → questionLabel: "2" or "2.1" for a follow-up question
 *  → chosenOption: letter, "other" or undefined
 *  → choose: sets or clears the choice
 *  → answerText: the answer in words, for the KI
 *  → withQuestionAttachment: names a further file in the question
 *  → insertQuestion: adds a question with the current time (t162), a follow-up right below its question
 *
 * @exports OTHER, QuestionParts, parseQuestion, questionLabel, chosenOption, choose, answerText, withQuestionAttachment, insertQuestion
 * @see src/components/QuestionCard.tsx
 */

import { timestamp } from './comments';
import type { Subtask } from './types';

export const OTHER = 'other';

export interface QuestionParts {
  intro: string;
  options: { letter: string; text: string }[];
  attachments: string[];
  /** Notes of the KI in questions written before t149. */
  notes: string;
}

/** 📖 `known`: file names attached to the task, so a name with a comma stays whole. */
export function parseQuestion(description: string | undefined, known: string[] = []): QuestionParts {
  const intro: string[] = [];
  const notes: string[] = [];
  const options: QuestionParts['options'] = [];
  const attachments: string[] = [];
  for (const line of (description ?? '').split('\n')) {
    const attached = line.match(/^Attachment: (.+)$/);
    if (attached) {
      const value = attached[1]!.trim();
      attachments.push(...(known.includes(value) ? [value] : value.split(', ').map(name => name.trim()).filter(Boolean)));
      continue;
    }
    const option = line.match(/^([A-Z]): (.*)$/);
    if (option && option[1] === String.fromCharCode(65 + options.length) && notes.length === 0) {
      options.push({ letter: option[1]!, text: option[2]! });
      continue;
    }
    if (notes.length > 0 || /^KI: /.test(line)) notes.push(line);
    else if (options.length > 0) options[options.length - 1]!.text += `\n${line}`;
    else intro.push(line);
  }
  for (const option of options) option.text = option.text.trim();
  return { intro: intro.join('\n').trim(), options, attachments: [...new Set(attachments)], notes: notes.join('\n').trim() };
}

export function questionLabel(item: Pick<Subtask, 'question' | 'followUp'>): string {
  return item.followUp ? `${item.question}.${item.followUp}` : String(item.question);
}

/** 📖 A question settled before t149 has a check and a text, but no choice: that text is its "Other". */
export function chosenOption(item: Subtask): string | undefined {
  return item.choice ?? (item.done && item.answer?.trim() ? OTHER : undefined);
}

export function choose(item: Subtask, choice: string | undefined): Subtask {
  const { choice: _before, ...rest } = item;
  return choice ? { ...rest, choice, done: true } : { ...rest, done: false };
}

export function answerText(item: Subtask): string | undefined {
  const choice = chosenOption(item);
  if (!choice || choice === OTHER) return item.answer?.trim() ? item.answer : choice ? 'Other (no text)' : undefined;
  const option = parseQuestion(item.description).options.find(entry => entry.letter === choice);
  return option ? `${choice}: ${option.text}` : choice;
}

export function withQuestionAttachment(item: Subtask, name: string): Subtask {
  if (parseQuestion(item.description, [name]).attachments.includes(name)) return item;
  const line = `Attachment: ${name}`;
  return { ...item, description: item.description ? `${item.description}\n${line}` : line };
}

/** 📖 `parent`: number of the question this one follows up on; it becomes Q.2.1, Q.2.2 ... below Q.2. */
export function insertQuestion(items: Subtask[], question: Omit<Subtask, 'question' | 'followUp' | 'asked'>, parent?: number): { items: Subtask[]; added: Subtask } {
  const numbers = items.map(item => item.question).filter((n): n is number => typeof n === 'number');
  if (parent === undefined) {
    const added = { ...question, question: Math.max(0, ...numbers) + 1, asked: timestamp() };
    return { items: [...items, added], added };
  }
  const family = items.map((item, index) => (item.question === parent ? index : -1)).filter(index => index >= 0);
  const followUp = Math.max(0, ...family.map(index => items[index]!.followUp ?? 0)) + 1;
  const at = family[family.length - 1]! + 1;
  const added = { ...question, question: parent, followUp, asked: timestamp() };
  return { items: [...items.slice(0, at), added, ...items.slice(at)], added };
}
