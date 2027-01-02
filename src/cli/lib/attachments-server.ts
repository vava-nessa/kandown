/**
 * @file Attachment files on disk (daemon side)
 * @description Stores files dropped onto a task in `tasks/attachments/`,
 * serves them back to the browser and deletes the ones no task uses any more
 * (src/lib/attachments.ts).
 *
 * 📖 Uploads stream to a temporary file while hashing, so large files (videos)
 * are never held in memory. Same name + same content reuses the existing file;
 * same name + other content gets `name-2.ext`, `name-3.ext` …
 * 📖 Served files carry `Content-Security-Policy: sandbox`: an HTML or SVG
 * attachment cannot run scripts with the board's rights.
 *
 * @functions
 *  → storeAttachment     — stream an upload into the folder, returns `attachments/<name>`
 *  → attachmentFile      — absolute path of a stored attachment, or null
 *  → referencedAttachments — every `attachments/…` entry used by a task (active + archived)
 *  → cleanupAttachments  — delete the given attachments when no task uses them
 *  → contentTypeFor      — MIME type by file extension
 *  → openAttachment      — open the file with its usual program (like a double click in Finder)
 *  → latestDownload      — the file added last to ~/Downloads
 * @exports storeAttachment, attachmentFile, referencedAttachments, cleanupAttachments, contentTypeFor, openAttachment, isRunnableFile, latestDownload
 */

import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { Transform, type Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseTaskFile } from '../../lib/parser';
import {
  ATTACHMENTS_DIR,
  attachmentName,
  attachmentPath,
  decodeList,
  isAttachmentPath,
  numberedName,
  sanitizeAttachmentName,
} from '../../lib/attachments';

async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

export async function storeAttachment(tasksDir: string, rawName: string, body: Readable): Promise<string> {
  const dir = join(tasksDir, ATTACHMENTS_DIR);
  mkdirSync(dir, { recursive: true });
  const name = sanitizeAttachmentName(rawName);
  const temp = join(dir, `.upload-${randomBytes(6).toString('hex')}`);
  const hash = createHash('sha256');
  let size = 0;
  try {
    await pipeline(body, new Transform({
      transform(chunk, _enc, done) { hash.update(chunk); size += chunk.length; done(null, chunk); },
    }), createWriteStream(temp));
  } catch (error) {
    if (existsSync(temp)) unlinkSync(temp);
    throw error;
  }
  const digest = hash.digest('hex');
  for (let n = 1; n < 10000; n++) {
    const candidate = numberedName(name, n);
    const target = join(dir, candidate);
    if (!existsSync(target)) {
      renameSync(temp, target);
      return attachmentPath(candidate);
    }
    if (statSync(target).size === size && await hashFile(target) === digest) {
      unlinkSync(temp);
      return attachmentPath(candidate);
    }
  }
  unlinkSync(temp);
  throw new Error('Too many files with this name');
}

export function attachmentFile(tasksDir: string, path: string): string | null {
  if (!isAttachmentPath(path)) return null;
  const file = join(tasksDir, ATTACHMENTS_DIR, attachmentName(path));
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

export function referencedAttachments(tasksDir: string): Set<string> {
  const used = new Set<string>();
  for (const dir of [tasksDir, join(tasksDir, 'archive')]) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.md')) continue;
      try {
        const task = parseTaskFile(readFileSync(join(dir, name), 'utf8'));
        for (const entry of decodeList(task.frontmatter.attachments)) used.add(entry);
      } catch {
        // 📖 An unreadable task file must not let its attachments be deleted:
        // keep everything when in doubt.
        return new Set(['*']);
      }
    }
  }
  return used;
}

/** 📖 Returns the deleted entries. Entries still used by any task are kept. */
export function cleanupAttachments(tasksDir: string, paths: unknown[]): string[] {
  const used = referencedAttachments(tasksDir);
  if (used.has('*')) return [];
  const deleted: string[] = [];
  for (const path of paths) {
    if (!isAttachmentPath(path) || used.has(path)) continue;
    const file = attachmentFile(tasksDir, path);
    if (!file) continue;
    unlinkSync(file);
    deleted.push(path);
  }
  return deleted;
}

const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  heic: 'image/heic', svg: 'image/svg+xml', pdf: 'application/pdf', txt: 'text/plain; charset=utf-8',
  md: 'text/plain; charset=utf-8', json: 'application/json', csv: 'text/plain; charset=utf-8',
  mp4: 'video/mp4', mov: 'video/quicktime', m4v: 'video/x-m4v', mp3: 'audio/mpeg', wav: 'audio/wav',
  m4a: 'audio/mp4', zip: 'application/zip', html: 'text/html; charset=utf-8',
};

export function contentTypeFor(name: string): string {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  return TYPES[ext] ?? 'application/octet-stream';
}

/**
 * 📖 Files that would run a program when opened (apps, scripts, installers).
 * A click on such an attachment only shows it in Finder: an attachment from
 * someone else must not start a program by a click.
 */
const RUNNABLE = /\.(app|command|sh|bash|zsh|tool|terminal|pkg|mpkg|workflow|scpt|applescript|action|jar|exe|bat|cmd|ps1|py|rb|pl)$/i;

export function isRunnableFile(name: string): boolean {
  return RUNNABLE.test(name);
}

/** 📖 Opens with the usual program (macOS `open`); runnable files are only shown in Finder. */
export function openAttachment(file: string): { revealed: boolean } {
  const reveal = isRunnableFile(file);
  const [command, args] = process.platform === 'darwin'
    ? ['open', reveal ? ['-R', file] : [file]]
    : process.platform === 'win32'
      ? ['explorer.exe', reveal ? [`/select,${file}`] : [file]]
      : ['xdg-open', [reveal ? file.replace(/\/[^/]*$/, '') : file]];
  const child = spawn(command, args as string[], { detached: true, stdio: 'ignore' });
  child.on('error', () => { /* no opener installed: nothing to do */ });
  child.unref();
  return { revealed: reveal };
}

/**
 * 📖 "+ Latest from Downloads": the file that arrived last in ~/Downloads.
 * "Arrived" = the time the file was created there (a download creates it).
 * Hidden files,
 * folders and unfinished downloads are skipped.
 */
export function latestDownload(dir = join(homedir(), 'Downloads')): string | null {
  if (!existsSync(dir)) return null;
  let best: { file: string; at: number } | null = null;
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.') || /\.(download|crdownload|part|partial)$/i.test(name)) continue;
    const file = join(dir, name);
    let info;
    try { info = statSync(file); } catch { continue; }
    if (!info.isFile()) continue;
    // 📖 Creation time: a download creates the file in Downloads. The change
    // time (ctime) also moves when a file is only touched (tags, dates).
    const at = info.birthtimeMs > 0 ? info.birthtimeMs : info.ctimeMs;
    if (!best || at > best.at) best = { file, at };
  }
  return best?.file ?? null;
}
