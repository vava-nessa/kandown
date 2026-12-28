/**
 * @file Daemon HTTP hardening integration tests
 * @description Drives a real `createServeServer` instance to pin what happens to
 * hostile or malformed writes: oversized bodies answer 413, invalid config and
 * task payloads answer 400, and in every case the file on disk is untouched.
 *
 * @see src/cli/lib/server.ts
 * @see src/lib/api-validation.ts
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateToken } from '../daemon-auth';
import { createServeServer, MAX_REQUEST_BODY_BYTES, setActiveToken } from '../server';

const CONFIG = JSON.stringify({ board: { columns: ['Todo', 'Done'] } });
const TASK = '---\nid: t1\ntitle: One\nstatus: Todo\n---\n\nOriginal\n';

let projectRoot: string;
let kandownDir: string;
let configPath: string;
let taskPath: string;
let baseUrl: string;
let server: ReturnType<typeof createServeServer>;

beforeEach(async () => {
  projectRoot = mkdtempSync(join(tmpdir(), 'kandown-http-hardening-'));
  kandownDir = join(projectRoot, '.kandown');
  configPath = join(kandownDir, 'kandown.json');
  taskPath = join(projectRoot, 'tasks', 't1.md');
  mkdirSync(kandownDir);
  mkdirSync(join(projectRoot, 'tasks'));
  writeFileSync(configPath, CONFIG);
  writeFileSync(taskPath, TASK);
  setActiveToken(null);
  server = createServeServer(kandownDir);
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected a TCP server address');
  baseUrl = `http://127.0.0.1:${address.port}`;
});

afterEach(async () => {
  setActiveToken(null);
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  rmSync(projectRoot, { recursive: true, force: true });
});

const put = (path: string, body: string, headers: Record<string, string> = {}): Promise<Response> =>
  fetch(`${baseUrl}${path}`, { method: 'PUT', body, headers });

/** 📖 Uploads without a Content-Length, so only byte counting can stop it. */
function putChunked(path: string, bytes: number): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = request(`${baseUrl}${path}`, { method: 'PUT' }, res => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    const chunk = Buffer.alloc(1024 * 1024, 'x');
    for (let sent = 0; sent < bytes; sent += chunk.length) req.write(chunk);
    req.end();
  });
}

describe('request body limit', () => {
  const oversized = 'x'.repeat(MAX_REQUEST_BODY_BYTES + 1);

  it.each(['/api/tasks/t1', '/api/config', '/api/board', '/api/instructions'])(
    'answers 413 on PUT %s and writes nothing',
    async path => {
      const response = await put(path, oversized);
      expect(response.status).toBe(413);
      expect((await response.json() as { error: string }).error).toMatch(/limit/);
      expect(readFileSync(taskPath, 'utf8')).toBe(TASK);
      expect(readFileSync(configPath, 'utf8')).toBe(CONFIG);
      expect(existsSync(join(projectRoot, 'tasks', 'board.md'))).toBe(false);
      expect(existsSync(join(kandownDir, 'kandown_work.md'))).toBe(false);
    },
  );

  it('answers 413 on routes that handle their own JSON errors', async () => {
    const response = await fetch(`${baseUrl}/api/tasks/t1/move`, { method: 'POST', body: oversized });
    expect(response.status).toBe(413);
  });

  it('counts received bytes when the upload is chunked', async () => {
    expect(await putChunked('/api/tasks/t1', MAX_REQUEST_BODY_BYTES + 1024 * 1024)).toBe(413);
    expect(readFileSync(taskPath, 'utf8')).toBe(TASK);
  });

  it('accepts a multi-byte body of exactly the limit', async () => {
    const head = '---\nid: t1\ntitle: One\nstatus: Todo\n---\n\n';
    const room = MAX_REQUEST_BODY_BYTES - Buffer.byteLength(head);
    const content = head + 'é'.repeat(Math.floor(room / 2)) + 'x'.repeat(room % 2);
    expect(Buffer.byteLength(content)).toBe(MAX_REQUEST_BODY_BYTES);
    expect((await put('/api/tasks/t1', content)).status).toBe(200);
    expect(readFileSync(taskPath, 'utf8') === content).toBe(true);
  });

  it('checks the token before reading the body', async () => {
    setActiveToken(generateToken());
    expect((await put('/api/tasks/t1', oversized)).status).toBe(401);
  });

  it('keeps serving after a client disconnects mid-upload', async () => {
    await new Promise<void>(resolve => {
      const req = request(`${baseUrl}/api/tasks/t1`, { method: 'PUT', headers: { 'Content-Length': '1000' } });
      req.on('error', () => resolve());
      req.write('---\nid: t1\n', () => req.destroy(new Error('client gone')));
    });
    expect((await fetch(`${baseUrl}/api/tasks/t1`)).status).toBe(200);
    expect(readFileSync(taskPath, 'utf8')).toBe(TASK);
  });
});

describe('PUT /api/config', () => {
  it.each(['[]', 'null', '{}', '{"board":{"columns":"Todo"}}', '{"board":{"columns":["Todo",""]}}', '{not json'])(
    'refuses %s with 400 and keeps kandown.json',
    async body => {
      const response = await put('/api/config', body);
      expect(response.status).toBe(400);
      expect((await response.json() as { error: string }).error).toBeTruthy();
      expect(readFileSync(configPath, 'utf8')).toBe(CONFIG);
    },
  );

  it('still writes a valid config', async () => {
    const response = await put('/api/config', '{"board":{"columns":["Todo","Doing","Done"]}}');
    expect(response.status).toBe(200);
    expect(JSON.parse(readFileSync(configPath, 'utf8')).board.columns).toEqual(['Todo', 'Doing', 'Done']);
  });
});

describe('PUT /api/tasks/:id', () => {
  it.each([['empty', ''], ['no frontmatter', '# One\n'], ['unclosed frontmatter', '---\nid: t1\n'], ['empty frontmatter', '---\n---\n']])(
    'refuses a task with %s and keeps the file',
    async (_label, body) => {
      const response = await put('/api/tasks/t1', body);
      expect(response.status).toBe(400);
      expect(readFileSync(taskPath, 'utf8')).toBe(TASK);
    },
  );

  it('still writes a valid task', async () => {
    const next = TASK.replace('Original', 'Edited');
    expect((await put('/api/tasks/t1', next)).status).toBe(200);
    expect(readFileSync(taskPath, 'utf8')).toBe(next);
  });
});
