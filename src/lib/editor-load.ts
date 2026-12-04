/**
 * @file Load markdown into a BlockNote editor without an undo step
 * @description Seeds the description editor with a task's stored markdown.
 *
 * 📖 Loading must not be undoable. When the load landed in the undo history,
 * one Cmd+Z right after opening a task replaced the stored description with
 * the empty editor, and autosave wrote that empty body to the task file.
 * `addToHistory: false` is the ProseMirror history meta for "not a user edit".
 *
 * @functions
 *  → loadMarkdownWithoutUndo — replace all blocks, outside the undo history
 * @exports loadMarkdownWithoutUndo
 * @see src/components/ui/BlockNoteMarkdownEditor.tsx
 */

import type { BlockNoteEditor } from '@blocknote/core';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyBlockNoteEditor = BlockNoteEditor<any, any, any>;

export function loadMarkdownWithoutUndo(editor: AnyBlockNoteEditor, markdown: string): void {
  const blocks = editor.tryParseMarkdownToBlocks(markdown);
  editor.transact((tr) => {
    tr.setMeta('addToHistory', false);
    editor.replaceBlocks(editor.document, blocks);
  });
}
