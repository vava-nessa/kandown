/**
 * @file Question back before a DOD, question or comment is deleted (t149)
 * @description Small browser dialog with the start of the text, so a slip on
 * the × does not take a DOD with all its comments away.
 *
 * @functions
 *  → confirmRemove: true when the user really wants to delete
 * @exports confirmRemove
 */

const SHOWN = 50;

export function confirmRemove(fullText: string, question: string): boolean {
  const text = fullText.replace(/\s+/g, ' ').trim();
  const short = text.length > SHOWN ? `${text.slice(0, SHOWN)}...` : text;
  return window.confirm(`${question}\n\n"${short}"`);
}
