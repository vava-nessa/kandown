/**
 * @file Task body edits for agents
 * @description Pure text operation the MCP server applies to a task body:
 * replacing exact text snippets. It runs when an agent calls `update_task`
 * over MCP and never touches anything outside the part it is asked to change.
 *
 * @functions
 *  → applyTextEdits: replace exact snippets, each of which must occur once
 *
 * @exports applyTextEdits, TextEdit
 * @see src/cli/lib/mcp.ts
 */

/** 📖 One exact replacement requested by an agent. */
export interface TextEdit {
  old_text: string;
  new_text: string;
}

/**
 * 📖 Applies the edits in order. Every `old_text` must occur exactly once in
 * the text as it stands when its edit is applied; otherwise nothing is
 * changed and the error names the edit, so an agent can retry with more
 * context instead of hitting the wrong spot.
 */
export function applyTextEdits(body: string, edits: TextEdit[]): string {
  let text = body ?? '';
  edits.forEach((edit, index) => {
    const oldText = typeof edit?.old_text === 'string' ? edit.old_text : '';
    const newText = typeof edit?.new_text === 'string' ? edit.new_text : '';
    if (!oldText) throw new Error(`Edit ${index + 1}: old_text is empty`);
    const first = text.indexOf(oldText);
    if (first === -1) throw new Error(`Edit ${index + 1}: old_text not found`);
    if (text.indexOf(oldText, first + 1) !== -1) {
      throw new Error(`Edit ${index + 1}: old_text occurs more than once, add surrounding text`);
    }
    text = text.slice(0, first) + newText + text.slice(first + oldText.length);
  });
  return text;
}
