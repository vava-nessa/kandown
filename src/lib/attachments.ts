/**
 * @file Attachments and links of a task
 * @description Files dropped onto an open task are copied into
 * `tasks/attachments/` (one folder for all tasks, so a file can belong to
 * several tasks) and listed in the task as relative links
 * (`attachments/screenshot.png`). Web links (address + optional name) are
 * listed next to them. Both live in the task's frontmatter, one entry per
 * line:
 *
 *   attachments: |
 *     attachments/screenshot.png
 *   links: |
 *     https://developer.apple.com/hdr Apple HDR-Doku
 *
 * 📖 Same name and same content as an existing file: the existing file is
 * reused. Same name, other content: `name-2.png`. Removing an attachment
 * deletes the file when the task is closed and no other task uses it.
 *
 * @functions
 *  → decodeList / encodeList       — frontmatter block ⇄ list of entries
 *  → decodeLinks / encodeLinks     — frontmatter block ⇄ links
 *  → attachmentPath / attachmentName — `attachments/<name>` ⇄ file name
 *  → sanitizeAttachmentName        — safe file name (no folders, no control chars)
 *  → numberedName                  — name, name-2.ext, name-3.ext …
 *  → isAttachmentPath              — a valid `attachments/<name>` entry
 *  → dragHasFiles / dragHasLink    — what a drag over the task carries
 *  → linkFromDrop                  — the link of a dropped browser link
 *  → withEntry / withoutEntry      — add (no duplicates) / remove an entry
 *  → linkAddress                   — typed address as a link (adds https:// like a browser)
 * @exports LinkEntry, ATTACHMENTS_DIR, decodeList, encodeList, decodeLinks, encodeLinks, attachmentPath, attachmentName, sanitizeAttachmentName, numberedName, isAttachmentPath, dragHasFiles, dragHasLink, linkFromDrop, withEntry, withoutEntry, linkAddress
 */

export interface LinkEntry {
  url: string;
  /** Optional name; '' shows the address. */
  title: string;
}

export const ATTACHMENTS_DIR = 'attachments';

export function decodeList(value: unknown): string[] {
  const lines = Array.isArray(value)
    ? value.map(entry => String(entry))
    : typeof value === 'string' ? value.split('\n') : [];
  return lines.map(line => line.trim()).filter(Boolean);
}

/** 📖 Trailing newline: always written as a `|` block, so names with commas,
 * brackets or quotes survive the simple frontmatter parser. */
export function encodeList(items: string[]): string | undefined {
  return items.length > 0 ? `${items.join('\n')}\n` : undefined;
}

export function decodeLinks(value: unknown): LinkEntry[] {
  return decodeList(value).map(line => {
    const space = line.search(/\s/);
    return space === -1
      ? { url: line, title: '' }
      : { url: line.slice(0, space), title: line.slice(space).trim() };
  }).filter(link => link.url);
}

export function encodeLinks(links: LinkEntry[]): string | undefined {
  return encodeList(links.map(link => (link.title ? `${link.url} ${link.title}` : link.url)));
}

export function attachmentPath(name: string): string {
  return `${ATTACHMENTS_DIR}/${name}`;
}

export function attachmentName(path: string): string {
  return path.startsWith(`${ATTACHMENTS_DIR}/`) ? path.slice(ATTACHMENTS_DIR.length + 1) : path;
}

export function sanitizeAttachmentName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f:]/g, '_')
    .replace(/^[.\s]+/, '')
    .trim();
  return cleaned || 'file';
}

export function numberedName(name: string, n: number): string {
  if (n <= 1) return name;
  const dot = name.lastIndexOf('.');
  return dot > 0 ? `${name.slice(0, dot)}-${n}${name.slice(dot)}` : `${name}-${n}`;
}

export function isAttachmentPath(path: unknown): path is string {
  if (typeof path !== 'string' || !path.startsWith(`${ATTACHMENTS_DIR}/`)) return false;
  const name = attachmentName(path);
  return name.length > 0 && name === sanitizeAttachmentName(name) && name !== '..';
}

export function dragHasFiles(types: readonly string[]): boolean {
  return types.includes('Files');
}

export function dragHasLink(types: readonly string[]): boolean {
  return types.includes('text/uri-list');
}

/** 📖 `text/uri-list`: one address per line, `#` lines are comments. */
export function linkFromDrop(uriList: string, plain = ''): LinkEntry | null {
  const url = uriList.split(/\r?\n/).map(line => line.trim()).find(line => line && !line.startsWith('#'))
    ?? plain.trim();
  if (!/^https?:\/\/\S+$/i.test(url)) return null;
  return { url, title: '' };
}

export function withEntry<T>(list: T[], entry: T, same: (a: T, b: T) => boolean = (a, b) => a === b): T[] {
  return list.some(existing => same(existing, entry)) ? list : [...list, entry];
}

export function withoutEntry<T>(list: T[], entry: T, same: (a: T, b: T) => boolean = (a, b) => a === b): T[] {
  return list.filter(existing => !same(existing, entry));
}

/**
 * 📖 "www.link.de" typed into "+ Link" was dropped silently (only http(s)://
 * counted). Like a browser: an address without a scheme gets https://. Null
 * when it cannot be an address (empty, spaces, no dot).
 */
export function linkAddress(typed: string): string | null {
  const value = typed.trim();
  if (!value || /\s/.test(value)) return null;
  if (/^https?:\/\/\S+$/i.test(value)) return value;
  if (/^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[^:/]+\.[^:/]+:\d/.test(value)) return null;
  return value.includes('.') ? `https://${value}` : null;
}
