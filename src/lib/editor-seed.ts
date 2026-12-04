/**
 * @file Markdown editor seeding decision
 * @description Decides what the BlockNote markdown editor does when its
 * incoming `value` arrives: reload its blocks from `value`, or keep its blocks
 * and only release the initial change lock.
 *
 * 📖 The editor starts locked (changes are ignored) so that loading a task's
 * body does not count as a user edit. The lock must be released in both
 * branches. Releasing it only after a reload left tasks with an empty
 * description locked forever: typing was dropped and "Save & close" wrote an
 * empty body.
 *
 * @functions
 *  → normalizeEditorMarkdown — whitespace-only lines become empty lines
 *  → editorSeedAction        — 'reload' when value differs, else 'unlock'
 * @exports normalizeEditorMarkdown, editorSeedAction, EditorSeedAction
 * @see src/components/ui/BlockNoteMarkdownEditor.tsx
 */

/** What the editor does with an incoming value. Both actions end unlocked. */
export type EditorSeedAction = 'reload' | 'unlock';

/**
 * 📖 BlockNote serializes empty lines between blocks as whitespace-only lines.
 * Normalizing them keeps the comparison (and the .md round-trip) stable.
 */
export function normalizeEditorMarkdown(markdown: string): string {
  return markdown.replace(/^ +$/gm, '');
}

/**
 * 📖 `currentMarkdown` is the editor's own content serialized to markdown,
 * `value` the incoming task body. Equal content means nothing to load (first
 * mount of an empty task, or the echo of the user's own typing): keep the
 * blocks, so the cursor stays put, and just unlock.
 */
export function editorSeedAction(currentMarkdown: string, value: string | null | undefined): EditorSeedAction {
  return normalizeEditorMarkdown(currentMarkdown) === (value || '') ? 'unlock' : 'reload';
}
