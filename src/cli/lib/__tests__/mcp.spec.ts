/**
 * @file MCP server integration tests
 * @description Drives `handleJsonRpc` (the stdio MCP server's request handler)
 * against real task files and a real jiti-loaded extension. Pins three rules:
 *  1. create_task and move_task run the same extension gates as the browser
 *     and the CLI, so a gate can keep agents out of Done and the archive.
 *  2. Gate events carry their source ('mcp' | 'browser' | 'cli').
 *  3. MCP resolves slugged task files (t2_FEATURE_login.md): create_task with
 *     a body does not write a duplicate `t2.md`, add_report finds the task.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { handleJsonRpc } from '../mcp';
import { loadExtensionHost, runExtensionMoveGates } from '../extensions-cli';
import { moveTaskWithGates } from '../task-move';
import { parseTaskFile } from '../../../lib/parser';
import { serializeTaskFile } from '../../../lib/serializer';
import { compareRanks, isValidRank } from '../../../lib/rank';
import type { TaskFrontmatter } from '../../../lib/types';
import { extensionStateDir } from '../../../lib/extensions/state';

let projectDir: string;
let kandownDir: string;

const GATE_REASON = 'Done and the archive are set by a human in the browser.';

beforeEach(async () => {
  projectDir = mkdtempSync(join(tmpdir(), 'kandown-mcp-'));
  kandownDir = join(projectDir, '.kandown');
  const extDir = join(kandownDir, 'extensions', 'human-done');
  mkdirSync(extDir, { recursive: true });
  mkdirSync(join(projectDir, 'tasks'), { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({
    board: { columns: ['Backlog', 'Review', 'Done'] },
    extensions: { restricted: true },
  }));
  writeFileSync(join(extDir, 'manifest.json'), JSON.stringify({
    id: 'human-done',
    name: 'Human done',
    version: '1.0.0',
    apiVersion: 1,
    permissions: [],
  }));
  // 📖 Two gates: the rule under test (no Done/archived over MCP) and a probe
  // that reports the event source for tasks marked `probe: true`.
  writeFileSync(join(extDir, 'index.ts'), `
    const blocked = (e) => e.source === 'mcp' && typeof e.to === 'string'
      && ['done', 'archived'].includes(e.to.trim().toLowerCase());
    export default function (kd) {
      kd.contributeGate({ on: 'task:beforeMove', handler: (e) => blocked(e) ? { block: true, reason: ${JSON.stringify(GATE_REASON)} } : undefined });
      kd.contributeGate({ on: 'task:beforeCreate', handler: (e) => blocked(e) ? { block: true, reason: ${JSON.stringify(GATE_REASON)} } : undefined });
      kd.contributeGate({ on: 'task:beforeMove', handler: (e) => e.task.frontmatter.probe ? { block: true, reason: 'source=' + e.source } : undefined });
    }
  `);
  const host = await loadExtensionHost(kandownDir);
  expect(await host.enable('human-done')).toBe(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(join(extensionStateDir(projectDir), '..'), { recursive: true, force: true });
  if (existsSync(projectDir)) rmSync(projectDir, { recursive: true, force: true });
});

function writeTask(id: string, frontmatter: Partial<TaskFrontmatter> & Record<string, unknown>): void {
  writeFileSync(join(projectDir, 'tasks', `${id}.md`), serializeTaskFile({
    id,
    title: id,
    status: 'Backlog',
    ...frontmatter,
  }, `# ${id}\n`));
}

function taskFiles(): string[] {
  return readdirSync(join(projectDir, 'tasks')).filter(name => name.endsWith('.md')).sort();
}

function readTaskFile(fileName: string) {
  return parseTaskFile(readFileSync(join(projectDir, 'tasks', fileName), 'utf8'));
}

/** Sends one tools/call and returns the JSON-RPC answer written to stdout. */
async function callTool(name: string, args: Record<string, unknown>): Promise<{ result?: any; error?: { message: string } }> {
  const written: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: any) => {
    written.push(String(chunk));
    return true;
  });
  try {
    await handleJsonRpc(kandownDir, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  } finally {
    spy.mockRestore();
  }
  const answer = written.map(line => JSON.parse(line)).find(message => message.id === 1);
  expect(answer).toBeDefined();
  return answer;
}

describe('MCP server: extension gates', () => {
  it('refuses move_task to Done and leaves the task unchanged', async () => {
    writeTask('t1', { status: 'Review' });
    const before = readFileSync(join(projectDir, 'tasks', 't1.md'), 'utf8');
    const answer = await callTool('move_task', { id: 't1', status: 'Done' });
    expect(answer.error?.message).toContain(GATE_REASON);
    expect(readFileSync(join(projectDir, 'tasks', 't1.md'), 'utf8')).toBe(before);
  });

  it('refuses move_task to the archive, whatever the spelling', async () => {
    writeTask('t1', { status: 'Review' });
    for (const status of ['archived', 'done', ' DONE ']) {
      const answer = await callTool('move_task', { id: 't1', status });
      expect(answer.error?.message).toContain(GATE_REASON);
    }
    expect(readTaskFile('t1.md').frontmatter.status).toBe('Review');
  });

  it('lets move_task reach the other columns', async () => {
    writeTask('t1', { status: 'Backlog' });
    const answer = await callTool('move_task', { id: 't1', status: 'Review' });
    expect(answer.result?.content[0].text).toBe('Moved t1 to Review');
    expect(readTaskFile('t1.md').frontmatter.status).toBe('Review');
  });

  it('refuses create_task directly in Done and creates no file', async () => {
    const answer = await callTool('create_task', { title: 'Straight to done', status: 'Done' });
    expect(answer.error?.message).toContain(GATE_REASON);
    expect(taskFiles()).toEqual([]);
  });

  it('creates tasks in the other columns', async () => {
    const answer = await callTool('create_task', { title: 'Regular task', status: 'Backlog' });
    expect(answer.result?.content[0].text).toMatch(/^Created task t\d+$/);
    expect(taskFiles()).toHaveLength(1);
  });
});

describe('gate events carry their source', () => {
  beforeEach(() => {
    writeTask('t1', { status: 'Backlog', probe: true });
  });

  it('reports mcp for move_task over MCP', async () => {
    const answer = await callTool('move_task', { id: 't1', status: 'Review' });
    expect(answer.error?.message).toContain('source=mcp');
  });

  it('reports browser for moves through the daemon coordinator', async () => {
    const result = await moveTaskWithGates(await loadExtensionHost(kandownDir), kandownDir, 't1', 'Review');
    expect(result.ok).toBe(false);
    expect(result.ok ? '' : result.reason).toContain('source=browser');
  });

  it('reports cli for the kandown move command path', async () => {
    const verdict = await runExtensionMoveGates(await loadExtensionHost(kandownDir), kandownDir, 't1', 'Backlog', 'Review', 'cli');
    expect(verdict).toEqual({ allowed: false, reason: 'source=cli' });
  });

  it('lets the browser move a task to Done (the rule binds agents only)', async () => {
    writeTask('t2', { status: 'Review' });
    const result = await moveTaskWithGates(await loadExtensionHost(kandownDir), kandownDir, 't2', 'Done');
    expect(result.ok).toBe(true);
  });
});

describe('MCP server: slugged task files', () => {
  it('writes the create_task body into the one task file instead of a duplicate <id>.md', async () => {
    const answer = await callTool('create_task', { title: '[Feature] Login button', body: 'Body from MCP', priority: 'P2' });
    const id = answer.result?.content[0].text.replace('Created task ', '');
    const files = taskFiles();
    expect(files).toHaveLength(1);
    expect(files[0]).not.toBe(`${id}.md`);
    const task = readTaskFile(files[0]);
    expect(task.frontmatter.id).toBe(id);
    expect(task.frontmatter.priority).toBe('P2');
    expect(task.body).toContain('Body from MCP');
  });

  it('appends add_report to a slugged task file', async () => {
    const created = await callTool('create_task', { title: '[Bug] Report target' });
    const id = created.result?.content[0].text.replace('Created task ', '');
    const answer = await callTool('add_report', { id, report: 'Report from MCP' });
    expect(answer.result?.content[0].text).toBe(`Appended report to ${id}`);
    const files = taskFiles();
    expect(files).toHaveLength(1);
    expect(readTaskFile(files[0]).body).toContain('## Report\n\nReport from MCP');
  });
});

describe('MCP create_task: rank, category, element', () => {
  it('puts a new task at the bottom with a rank and stores category in capitals, element as given', async () => {
    writeTask('t1', { rank: 'a5' });
    const answer = await callTool('create_task', { title: 'Einstellungen strukturieren', category: 'feature', element: 'Clip-Editor', body: '- Punkt' });
    const id = answer.result?.content[0].text.replace('Created task ', '');
    const file = taskFiles().find(name => name.startsWith(`${id}`) && name !== 't1.md')!;
    const task = readTaskFile(file);
    expect(isValidRank(task.frontmatter.rank)).toBe(true);
    expect(compareRanks('a5', task.frontmatter.rank as string)).toBe(-1);
    expect(task.frontmatter.category).toBe('FEATURE');
    expect(task.frontmatter.element).toBe('Clip-Editor');
    expect(task.body).toContain('- Punkt');
  });

  it('gives a rank also without any optional field', async () => {
    const answer = await callTool('create_task', { title: 'Nur Titel' });
    const id = answer.result?.content[0].text.replace('Created task ', '');
    const task = readTaskFile(taskFiles().find(name => name.startsWith(id))!);
    expect(isValidRank(task.frontmatter.rank)).toBe(true);
  });
});

