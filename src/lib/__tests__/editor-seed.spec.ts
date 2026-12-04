/**
 * @file Markdown editor seeding decision tests
 * @description Pins the rule that the description editor is unlocked whether
 * or not it has to load content. Regression: a task with an empty description
 * kept the editor locked forever, typing was dropped and "Save & close" wrote
 * an empty body.
 */

import { describe, expect, it } from 'vitest';
import { editorSeedAction, normalizeEditorMarkdown } from '../editor-seed';

describe('editorSeedAction', () => {
  it('unlocks without reloading when an empty editor meets an empty description', () => {
    // 📖 The regression case: new tasks and tasks without a description.
    expect(editorSeedAction('', '')).toBe('unlock');
    expect(editorSeedAction('', undefined)).toBe('unlock');
    expect(editorSeedAction('', null)).toBe('unlock');
  });

  it('treats an empty editor serialized as whitespace-only lines as empty', () => {
    expect(editorSeedAction('  \n', '\n')).toBe('unlock');
  });

  it('reloads when the stored description differs from the editor content', () => {
    expect(editorSeedAction('', 'Existing text\n')).toBe('reload');
    expect(editorSeedAction('Old text\n', 'Other text\n')).toBe('reload');
  });

  it('keeps the blocks (unlock only) when the value is the echo of the user typing', () => {
    expect(editorSeedAction('Typed text\n\n  \nmore\n', 'Typed text\n\n\nmore\n')).toBe('unlock');
  });
});

describe('normalizeEditorMarkdown', () => {
  it('turns whitespace-only lines into empty lines and leaves text untouched', () => {
    expect(normalizeEditorMarkdown('a\n   \nb  \n')).toBe('a\n\nb  \n');
  });
});
