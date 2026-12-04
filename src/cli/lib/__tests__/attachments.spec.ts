/**
 * @file Attachments tests
 * @description Files dropped onto a task land in tasks/attachments (one folder
 * for all tasks), are listed in the task as `attachments/<name>`, links next
 * to them. Same name + same content reuses the file, other content gets
 * `name-2`. A removed attachment is deleted only when no task uses it.
 * The daemon serves files back without letting them run scripts.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { Readable } from 'node:stream';
import {
  attachmentName,
  decodeLinks,
  decodeList,
  encodeLinks,
  encodeList,
  isAttachmentPath,
  linkFromDrop,
  numberedName,
  sanitizeAttachmentName,
  withEntry,
  withoutEntry,
} from '../../../lib/attachments';
import { parseTaskFile } from '../../../lib/parser';
import { serializeTaskFile } from '../../../lib/serializer';
import { attachmentFile, cleanupAttachments, isRunnableFile, latestDownload, storeAttachment } from '../attachments-server';
import { createServeServer } from '../server';

let projectDir: string;
let tasksDir: string;
let kandownDir: string;

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'kandown-attach-'));
  kandownDir = join(projectDir, '.kandown');
  tasksDir = join(projectDir, 'tasks');
  mkdirSync(kandownDir, { recursive: true });
  mkdirSync(tasksDir, { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: { columns: ['Backlog', 'Done'] } }));
});

afterEach(() => {
  rmSync(projectDir, { recursive: true, force: true });
});

const body = (text: string) => Readable.from([Buffer.from(text)]);

function writeTask(id: string, attachments: string[], dir = tasksDir): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${id}.md`), serializeTaskFile({ id, title: id, status: 'Backlog', attachments: encodeList(attachments) }, ''));
}

describe('task frontmatter', () => {
  it('round-trips names with commas, brackets and quotes, and links with names', () => {
    const files = ['attachments/notiz, final.pdf', 'attachments/[draft] "a".png', 'attachments/x.png'];
    const links = [{ url: 'https://developer.apple.com/hdr?a=1,2', title: 'Apple HDR-Doku' }, { url: 'https://kandown.dev', title: '' }];
    const raw = serializeTaskFile({ id: 't1', title: 't1', attachments: encodeList(files), links: encodeLinks(links) }, 'Text');
    const parsed = parseTaskFile(raw).frontmatter;
    expect(decodeList(parsed.attachments)).toEqual(files);
    expect(decodeLinks(parsed.links)).toEqual(links);
    // A single entry is also written as a block, so it parses back unchanged.
    const one = parseTaskFile(serializeTaskFile({ id: 't2', title: 't2', attachments: encodeList(['attachments/[x].png']) }, '')).frontmatter;
    expect(decodeList(one.attachments)).toEqual(['attachments/[x].png']);
    expect(encodeList([])).toBeUndefined();
    // Saved again unchanged (value read back without the trailing newline): still a block.
    const again = parseTaskFile(serializeTaskFile({ id: 't3', title: 't3', attachments: 'attachments/[x].png' }, '')).frontmatter;
    expect(decodeList(again.attachments)).toEqual(['attachments/[x].png']);
  });

  it('adds without duplicates and removes entries', () => {
    expect(withEntry(['attachments/a.png'], 'attachments/a.png')).toEqual(['attachments/a.png']);
    expect(withoutEntry(['attachments/a.png', 'attachments/b.png'], 'attachments/a.png')).toEqual(['attachments/b.png']);
  });
});

describe('names and drops', () => {
  it('keeps file names inside the folder and numbers duplicates', () => {
    expect(sanitizeAttachmentName('../../etc/passwd')).toBe('passwd');
    expect(sanitizeAttachmentName('C:\\Users\\x\\bild.png')).toBe('bild.png');
    expect(sanitizeAttachmentName('.hidden')).toBe('hidden');
    expect(sanitizeAttachmentName('')).toBe('file');
    expect(numberedName('bild.png', 1)).toBe('bild.png');
    expect(numberedName('bild.png', 2)).toBe('bild-2.png');
    expect(numberedName('README', 3)).toBe('README-3');
    expect(isAttachmentPath('attachments/bild.png')).toBe(true);
    expect(isAttachmentPath('attachments/../t1.md')).toBe(false);
    expect(isAttachmentPath('t1.md')).toBe(false);
    expect(attachmentName('attachments/bild.png')).toBe('bild.png');
  });

  it('takes the link of a dropped browser link', () => {
    expect(linkFromDrop('# comment\r\nhttps://apple.com/a b\r\n')).toBeNull();
    expect(linkFromDrop('# comment\nhttps://apple.com/hdr\n')).toEqual({ url: 'https://apple.com/hdr', title: '' });
    expect(linkFromDrop('', 'https://kandown.dev')).toEqual({ url: 'https://kandown.dev', title: '' });
    expect(linkFromDrop('', 'nur Text')).toBeNull();
  });
});

describe('storing files', () => {
  it('stores a new file, reuses the same content, numbers other content', async () => {
    expect(await storeAttachment(tasksDir, 'bild.png', body('A'))).toBe('attachments/bild.png');
    expect(await storeAttachment(tasksDir, 'bild.png', body('A'))).toBe('attachments/bild.png');
    expect(await storeAttachment(tasksDir, 'bild.png', body('B'))).toBe('attachments/bild-2.png');
    expect(await storeAttachment(tasksDir, 'bild.png', body('B'))).toBe('attachments/bild-2.png');
    expect(readFileSync(join(tasksDir, 'attachments', 'bild-2.png'), 'utf8')).toBe('B');
    expect(attachmentFile(tasksDir, 'attachments/../kandown.json')).toBeNull();
  });

  it('deletes a removed file only when no task (also archived) uses it', async () => {
    await storeAttachment(tasksDir, 'frei.png', body('1'));
    await storeAttachment(tasksDir, 'geteilt.png', body('2'));
    await storeAttachment(tasksDir, 'archiv.png', body('3'));
    writeTask('t1', []);
    writeTask('t2', ['attachments/geteilt.png']);
    writeTask('t3', ['attachments/archiv.png'], join(tasksDir, 'archive'));
    const deleted = cleanupAttachments(tasksDir, ['attachments/frei.png', 'attachments/geteilt.png', 'attachments/archiv.png', '../t1.md']);
    expect(deleted).toEqual(['attachments/frei.png']);
    expect(existsSync(join(tasksDir, 'attachments', 'frei.png'))).toBe(false);
    expect(existsSync(join(tasksDir, 'attachments', 'geteilt.png'))).toBe(true);
    expect(existsSync(join(tasksDir, 'attachments', 'archiv.png'))).toBe(true);
  });
});

describe('daemon routes', () => {
  async function withServer(run: (base: string) => Promise<void>): Promise<void> {
    const server = createServeServer(kandownDir);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('no address');
      await run(`http://127.0.0.1:${address.port}`);
    } finally {
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  }

  it('uploads, serves (no scripts) and cleans up an attachment', async () => {
    await withServer(async base => {
      const up = await fetch(`${base}/api/attachments?name=${encodeURIComponent('Notiz 1.html')}`, { method: 'POST', body: '<script>x</script>' });
      expect(await up.json()).toEqual({ ok: true, path: 'attachments/Notiz 1.html' });
      const get = await fetch(`${base}/api/attachments/${encodeURIComponent('Notiz 1.html')}`);
      expect(get.status).toBe(200);
      expect(get.headers.get('content-security-policy')).toBe('sandbox');
      expect(await get.text()).toBe('<script>x</script>');
      expect((await fetch(`${base}/api/attachments/${encodeURIComponent('../kandown.json')}`)).status).toBe(404);
      const clean = await fetch(`${base}/api/attachments/cleanup`, { method: 'POST', body: JSON.stringify({ paths: ['attachments/Notiz 1.html'] }) });
      expect(await clean.json()).toEqual({ ok: true, deleted: ['attachments/Notiz 1.html'] });
    });
  });
});

describe('open and latest download', () => {
  it('finds the file added last to Downloads, skipping hidden files, folders and unfinished downloads', async () => {
    const downloads = join(projectDir, 'Downloads');
    mkdirSync(join(downloads, 'Ordner'), { recursive: true });
    writeFileSync(join(downloads, 'alt.pdf'), 'alt');
    await new Promise(resolve => setTimeout(resolve, 30));
    writeFileSync(join(downloads, 'neu.png'), 'neu');
    await new Promise(resolve => setTimeout(resolve, 30));
    writeFileSync(join(downloads, '.DS_Store'), 'x');
    writeFileSync(join(downloads, 'halb.zip.download'), 'x');
    // Opening an old file does not count: the time it arrived counts.
    utimesSync(join(downloads, 'alt.pdf'), new Date(), new Date(2000, 0, 1));
    expect(latestDownload(downloads)).toBe(join(downloads, 'neu.png'));
    expect(latestDownload(join(projectDir, 'fehlt'))).toBeNull();
  });

  it('only shows programs and scripts in Finder instead of starting them', () => {
    expect(isRunnableFile('install.command')).toBe(true);
    expect(isRunnableFile('Tool.app')).toBe(true);
    expect(isRunnableFile('run.sh')).toBe(true);
    expect(isRunnableFile('Hajdenaj.bct')).toBe(false);
    expect(isRunnableFile('notiz.pdf')).toBe(false);
  });

  it('daemon routes: open an attachment, attach the latest download', async () => {
    const downloads = join(projectDir, 'Downloads');
    mkdirSync(downloads, { recursive: true });
    writeFileSync(join(downloads, 'neu.png'), 'PNG');
    process.env.KANDOWN_NO_OPEN = '1';
    process.env.KANDOWN_DOWNLOADS_DIR = downloads;
    const server = createServeServer(kandownDir);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('no address');
      const base = `http://127.0.0.1:${address.port}`;
      const latest = await fetch(`${base}/api/attachments/from-downloads`, { method: 'POST' });
      expect(await latest.json()).toEqual({ ok: true, path: 'attachments/neu.png', source: 'neu.png' });
      expect(readFileSync(join(tasksDir, 'attachments', 'neu.png'), 'utf8')).toBe('PNG');
      const open = await fetch(`${base}/api/attachments/open`, { method: 'POST', body: JSON.stringify({ path: 'attachments/neu.png' }) });
      expect(await open.json()).toEqual({ ok: true, revealed: false, skipped: true });
      const missing = await fetch(`${base}/api/attachments/open`, { method: 'POST', body: JSON.stringify({ path: 'attachments/../../x' }) });
      expect(missing.status).toBe(404);
    } finally {
      delete process.env.KANDOWN_NO_OPEN;
      delete process.env.KANDOWN_DOWNLOADS_DIR;
      await new Promise<void>(resolve => server.close(() => resolve()));
    }
  });
});

