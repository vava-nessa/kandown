/**
 * @file Local API payload validation
 * @description Shape checks the local HTTP API runs before it overwrites a file
 * the user owns. Pure and browser-safe, so the daemon, the Vite dev backend and
 * the in-browser demo backend refuse the same payloads.
 *
 * 📖 Why these exist: both readers are deliberately tolerant. `loadConfig` falls
 * back to the defaults when `kandown.json` has the wrong shape, and
 * `parseTaskFile` returns an empty task when the frontmatter is missing. That is
 * right when reading a hand-edited file, and wrong when writing: a malformed PUT
 * used to answer 200 and lose the user's columns or task without any error.
 *
 * 📖 Checks stay minimal on purpose. Unknown config keys and unusual frontmatter
 * still pass, so an older daemon never rejects what a newer client sends.
 *
 * @functions
 *  → configPayloadError: reason a parsed kandown.json payload is unusable, or null
 *  → taskContentError: reason a raw task file is unusable, or null
 *
 * @exports configPayloadError, taskContentError
 * @see src/cli/lib/server.ts
 */

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 📖 Runs on `PUT /api/config`, after JSON parsing and before the write. An empty
 * `board.columns` is accepted: deleting the last column from the board sends
 * exactly that, and `normalizeKandownConfig` then restores the default columns.
 */
export function configPayloadError(value: unknown): string | null {
  if (!isPlainObject(value)) return 'Config must be a JSON object.';
  if (!isPlainObject(value.board)) return 'Config must contain a "board" object.';
  const { columns } = value.board;
  if (!Array.isArray(columns)) return 'Config "board.columns" must be an array.';
  if (!columns.every(column => typeof column === 'string' && column.trim() !== '')) {
    return 'Config "board.columns" must only contain non-empty strings.';
  }
  return null;
}

/**
 * 📖 Runs on `PUT /api/tasks/:id`, before the write. Delimiters are matched the
 * way `parseTaskFile` matches them (trimmed lines), so CRLF files and a leading
 * BOM are accepted here exactly when the parser accepts them.
 */
export function taskContentError(content: string): string | null {
  if (!content.trim()) return 'Task content is empty.';
  const lines = content.split('\n');
  if (lines[0]?.trim() !== '---') return 'Task content must start with a "---" frontmatter block.';
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  if (end === -1) return 'Task frontmatter is not closed by a "---" line.';
  if (!lines.slice(1, end).some(line => line.trim() !== '')) return 'Task frontmatter is empty.';
  return null;
}
