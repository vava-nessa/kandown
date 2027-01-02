/**
 * @file Plain text field: when to take the incoming value
 * @description The "Pure text" setting (config.ui.textEditor = 'plain') edits
 * the task texts in a plain text field. The field keeps its own text while the
 * user types; an incoming value replaces it only when it really differs
 * (window-wide Cmd+Z, another task opened, the file changed on disk). The echo
 * of the user's own typing, or a reload that only differs in trailing
 * whitespace, must not reset the text (the cursor would jump to the end).
 *
 * @functions
 *  → normalizePlainText — trailing whitespace and whitespace-only lines ignored
 *  → takeIncomingText   — true when the incoming value must replace the field text
 * @exports normalizePlainText, takeIncomingText
 * @see src/components/ui/PlainMarkdownEditor.tsx
 */

import { normalizeEditorMarkdown } from './editor-seed';

export function normalizePlainText(text: string | null | undefined): string {
  return normalizeEditorMarkdown(text || '').replace(/\s+$/, '');
}

export function takeIncomingText(fieldText: string, incoming: string | null | undefined): boolean {
  return normalizePlainText(fieldText) !== normalizePlainText(incoming);
}
