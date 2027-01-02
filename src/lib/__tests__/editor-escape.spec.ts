/**
 * @file Escape inside the description editor tests
 * @description One Esc closes the task window from the description editor,
 * unless a BlockNote menu or toolbar is open (then Esc closes that first).
 * Regression: BlockNote swallowed the first Esc, so closing took two.
 *
 * @vitest-environment jsdom
 */

import { afterEach, describe, expect, it } from 'vitest';
import { blockNoteMenuOpen, escapeClosesFromEditor } from '../editor-escape';

afterEach(() => {
  document.body.innerHTML = '';
});

function editorParagraph(): HTMLElement {
  document.body.innerHTML = '<div class="bn-editor" contenteditable="true"><p id="text">Description</p></div>';
  return document.getElementById('text')!;
}

describe('escapeClosesFromEditor', () => {
  it('closes from inside the description editor when no menu is open', () => {
    expect(escapeClosesFromEditor(editorParagraph(), document)).toBe(true);
  });

  it('leaves Esc to BlockNote while the slash menu is open', () => {
    const target = editorParagraph();
    document.body.insertAdjacentHTML('beforeend', '<div class="bn-suggestion-menu" role="listbox"></div>');
    expect(escapeClosesFromEditor(target, document)).toBe(false);
  });

  it('leaves Esc to BlockNote while the formatting toolbar is shown', () => {
    const target = editorParagraph();
    document.body.insertAdjacentHTML('beforeend', '<div class="bn-toolbar bn-formatting-toolbar"></div>');
    expect(escapeClosesFromEditor(target, document)).toBe(false);
  });

  it('ignores menus that are in the page but hidden', () => {
    const target = editorParagraph();
    document.body.insertAdjacentHTML('beforeend', '<div class="bn-suggestion-menu" style="display:none"></div><div hidden><div class="bn-toolbar"></div></div>');
    expect(blockNoteMenuOpen(document)).toBe(false);
    expect(escapeClosesFromEditor(target, document)).toBe(true);
  });

  it('does not act outside the description editor (other fields keep their own Esc)', () => {
    document.body.innerHTML = '<input id="category" />';
    expect(escapeClosesFromEditor(document.getElementById('category'), document)).toBe(false);
    expect(escapeClosesFromEditor(null, document)).toBe(false);
  });

  it('treats the always-visible side menu (drag handle) as no open menu', () => {
    const target = editorParagraph();
    document.body.insertAdjacentHTML('beforeend', '<div class="bn-side-menu"></div>');
    expect(escapeClosesFromEditor(target, document)).toBe(true);
  });
});
