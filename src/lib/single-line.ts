/**
 * @file Single-line titles
 * @description Task and subtask titles are one line. Line breaks (typed or
 * pasted) become a single space.
 *
 * @functions
 *  → singleLine — replace every line break (and the spaces around it) with one space
 * @exports singleLine
 */

export function singleLine(text: string): string {
  return text.replace(/[ \t]*(?:\r\n|\r|\n)+[ \t]*/g, ' ');
}
