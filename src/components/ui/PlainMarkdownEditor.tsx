/**
 * @file Plain text field for the task texts ("Pure text" setting)
 * @description Shown instead of the BlockNote editor when the setting
 * config.ui.textEditor is 'plain': a plain text field without the menus at
 * the line start, the toolbar on selection or the slash menu. It shows the
 * markdown exactly as it is stored ("## Heading", "- item") and saves what is
 * typed unchanged. Grows with its content, so the task window scrolls, not
 * the field.
 *
 * 📖 Esc and Cmd+Z are not handled here: they bubble to the task window
 * (Esc = OK, Cmd+Z = window-wide history), like in the BlockNote editor.
 *
 * @functions
 *  → PlainMarkdownEditor — auto-growing textarea with value sync
 * @exports PlainMarkdownEditor
 */

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { takeIncomingText } from '../../lib/plain-text-sync';
import type { MarkdownEditorProps } from './BlockNoteMarkdownEditor';

export function PlainMarkdownEditor({
  value,
  onChange,
  readOnly = false,
  placeholder,
  minHeight = '120px',
  autoFocus = false,
}: MarkdownEditorProps) {
  const [text, setText] = useState(value || '');
  const textRef = useRef(text);
  const fieldRef = useRef<HTMLTextAreaElement>(null);

  // 📖 Take the incoming value only when it really differs (see plain-text-sync.ts).
  useEffect(() => {
    if (takeIncomingText(textRef.current, value)) {
      textRef.current = value || '';
      setText(value || '');
    }
  }, [value]);

  useLayoutEffect(() => {
    const field = fieldRef.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight + 2}px`;
  }, [text]);

  const editable = !readOnly && !!onChange;

  // 📖 "auto" view: the field appears after a click into the preview; the
  // cursor goes straight in, at the end of the text.
  useEffect(() => {
    const field = fieldRef.current;
    if (!autoFocus || !field) return;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  }, [autoFocus]);

  return (
    <textarea
      ref={fieldRef}
      className="kd-plain-editor kd-text-field block w-full resize-none overflow-hidden rounded-[6px] border border-border bg-transparent px-3 py-2 text-[14px] leading-relaxed text-fg placeholder:text-fg-faint focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary"
      style={{ minHeight }}
      value={text}
      readOnly={!editable}
      placeholder={placeholder}
      spellCheck
      onChange={e => {
        const next = e.target.value;
        textRef.current = next;
        setText(next);
        onChange?.(next);
      }}
    />
  );
}
