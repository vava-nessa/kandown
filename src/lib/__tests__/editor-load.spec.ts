/**
 * @file Undo-free editor load tests
 * @description Runs a real (headless) BlockNote editor. Regression: loading a
 * task's description was an undo step, so one Cmd+Z right after opening a task
 * emptied the description and autosave stored the empty body.
 *
 * @vitest-environment jsdom
 */

import { describe, expect, it } from 'vitest';
import { BlockNoteEditor } from '@blocknote/core';
import { loadMarkdownWithoutUndo } from '../editor-load';

function markdownOf(editor: BlockNoteEditor): string {
  return editor.blocksToMarkdownLossy(editor.document).trim();
}

function mountedEditor(): BlockNoteEditor {
  const editor = BlockNoteEditor.create();
  editor.mount(document.createElement('div'));
  return editor;
}

describe('loadMarkdownWithoutUndo', () => {
  it('loads the stored description', () => {
    const editor = mountedEditor();
    loadMarkdownWithoutUndo(editor, 'Stored text\n');
    expect(markdownOf(editor)).toBe('Stored text');
  });

  it('cannot be undone: Cmd+Z right after opening keeps the stored description', () => {
    const editor = mountedEditor();
    loadMarkdownWithoutUndo(editor, 'Stored text\n');
    editor.undo();
    expect(markdownOf(editor)).toBe('Stored text');
  });

  it('still undoes the user edits made after the load, back to the loaded text', () => {
    const editor = mountedEditor();
    loadMarkdownWithoutUndo(editor, 'Stored text\n');
    editor.insertBlocks([{ type: 'paragraph', content: 'Typed by the user' }], editor.document[editor.document.length - 1], 'after');
    expect(markdownOf(editor)).toContain('Typed by the user');
    editor.undo();
    expect(markdownOf(editor)).toBe('Stored text');
    editor.undo();
    expect(markdownOf(editor)).toBe('Stored text');
  });
});
