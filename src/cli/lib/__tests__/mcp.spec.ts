/**
 * @file MCP server integration tests
 * @description Drives `handleJsonRpc` (the stdio MCP server's request handler)
 * against real task files and a real jiti-loaded extension. Pins three rules:
 *  1. create_task and move_task run the same extension gates as the browser
 *     and the CLI, so a gate can keep agents out of Done and the archive.
 *  2. Gate events carry their source ('mcp' | 'browser' | 'cli').
 *  3. MCP resolves slugged task files (t2_FEATURE_login.md): create_task with
 *     a body does not write a duplicate `t2.md`, add_report finds the task.
 *  4. Editing tools change only their own part of a task: a second report
 *     keeps the first one and any section after it, update_task edits by
 *     exact snippet, subtasks and dependencies round-trip through the file.
 *  5. add_attachment (t98) stores a file like a drop in the browser: copied
 *     into tasks/attachments/, listed under attachments:, never overwriting a
 *     stored file of the same name; description and subtasks stay unchanged.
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

function writeTask(id: string, frontmatter: Partial<TaskFrontmatter> & Record<string, unknown>, body = `# ${id}\n`): void {
  writeFileSync(join(projectDir, 'tasks', `${id}.md`), serializeTaskFile({
    id,
    title: id,
    status: 'Backlog',
    ...frontmatter,
  }, body));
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
    writeTask('t2', { status: 'Review' }, '## Subtasks\n\n- [x] Tested\n');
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
    expect(answer.result?.content[0].text).toBe(`Added a comment to ${id}`);
    const files = taskFiles();
    expect(files).toHaveLength(1);
    const task = readTaskFile(files[0]);
    expect(task.frontmatter.report).toBeUndefined();
    expect(String(task.frontmatter.comments)).toMatch(/^\[COMMENT KI \d{4}-\d{2}-\d{2}T[\d:]+Z\] Report from MCP$/);
    expect(task.body).not.toContain('Report from MCP');
  });
});

describe('MCP editing tools', () => {
  function body(id: string): string {
    return readTaskFile(`${id}.md`).body;
  }

  it('t149: add_comment and the old add_report add comments, oldest first; report and description stay', async () => {
    const description = 'History\n\n## Subtasks\n\n- [x] done item\n- [ ] open item';
    writeFileSync(join(projectDir, 'tasks', 't1.md'), serializeTaskFile({ id: 't1', title: 't1', status: 'Backlog', report: 'First report\n\nwith two lines' }, description));
    expect((await callTool('add_comment', { id: 't1', text: 'Zweiter Lauf\n\n- Punkt' })).result?.content[0].text).toBe('Added a comment to t1');
    await callTool('add_report', { id: 't1', report: '[Dritter]' });
    const task = readTaskFile('t1.md');
    expect(task.body.trim()).toBe(description);
    expect(task.frontmatter.report).toBe('First report\n\nwith two lines');
    const shown = JSON.parse((await callTool('get_task', { id: 't1' })).result?.content[0].text);
    expect(shown.comments.map((c: any) => [c.author, c.text])).toEqual([['KI', 'Zweiter Lauf\n\n- Punkt'], ['KI', '[Dritter]']]);
    expect(shown.frontmatter.comments).toBeUndefined();
    expect((await callTool('add_comment', { id: 't1', text: ' ' })).error?.message).toBe('text is empty');
  });

  it('t149: a comment on a DOD; the check stays; a DOD of the human is not checked by the KI', async () => {
    writeTask('t1', {});
    await callTool('add_question', { id: 't1', text: 'Frage' });
    await callTool('add_subtask', { id: 't1', text: 'Eins', done: true });
    await callTool('add_subtask', { id: 't1', text: 'Ansehen', assignee: 'human' });
    expect((await callTool('add_comment', { id: 't1', subtask: 1, text: 'Belegt.' })).result?.content[0].text).toBe('Added a comment to subtask 1 of t1');
    const shown = JSON.parse((await callTool('get_task', { id: 't1' })).result?.content[0].text);
    expect(shown.subtasks[0]).toMatchObject({ done: true, text: 'Eins', comments: [{ author: 'KI', text: 'Belegt.' }] });
    expect(shown.subtasks[1]).toEqual({ index: 2, done: false, text: 'Ansehen', assignee: 'human' });
    const before = body('t1');
    expect((await callTool('check_subtask', { id: 't1', index: 2 })).error?.message).toContain('assigned to the human');
    expect((await callTool('add_subtask', { id: 't1', text: 'x', assignee: 'human', done: true })).error).toBeDefined();
    expect((await callTool('add_comment', { id: 't1', subtask: 3, text: 'x' })).error?.message).toContain('between 1 and 2');
    expect(body('t1')).toBe(before);
  });

  it('t149: update_task cannot change comments, questions or the check of the human through the body', async () => {
    const text = 'Text\n\n## Questions\n\n- [ ] Q.1: Frage?\n  [DESC] A: ja\n\n## Subtasks\n\n- [ ] Ansehen\n  [ASSIGNEE] human\n  [COMMENT Human 2026-12-28T10:00:00Z] zu blass';
    writeFileSync(join(projectDir, 'tasks', 't1.md'), serializeTaskFile({ id: 't1', title: 't1', status: 'Backlog' }, text));
    const edit = (old_text: string, new_text: string) => callTool('update_task', { id: 't1', edits: [{ old_text, new_text }] });
    expect((await edit('zu blass', 'gut')).error?.message).toContain('add_comment');
    expect((await edit('Frage?', 'Andere Frage?')).error?.message).toContain('Q.1');
    expect((await edit('- [ ] Q.1', '- [x] Q.1')).error?.message).toContain('Q.1');
    expect((await edit('- [ ] Ansehen', '- [x] Ansehen')).error?.message).toContain('only the user');
    expect(body('t1').trim()).toBe(text);
    expect((await edit('Text', 'Neuer Text')).error).toBeUndefined();
  });

  it('update_task edits by exact snippet and refuses ambiguous ones without writing', async () => {
    writeTask('t1', {});
    writeFileSync(join(projectDir, 'tasks', 't1.md'), serializeTaskFile({ id: 't1', title: 'Old', status: 'Backlog' }, 'Alpha\nBeta\nBeta\n'));
    const ok = await callTool('update_task', { id: 't1', title: 'New title', edits: [{ old_text: 'Alpha', new_text: 'Criteria first\n\nAlpha' }] });
    expect(ok.result?.content[0].text).toBe('Updated t1: title, body (1 edit)');
    const task = readTaskFile('t1.md');
    expect(task.frontmatter.title).toBe('New title');
    expect(task.body.startsWith('Criteria first\n\nAlpha')).toBe(true);
    const before = readFileSync(join(projectDir, 'tasks', 't1.md'), 'utf8');
    const refused = await callTool('update_task', { id: 't1', edits: [{ old_text: 'Beta', new_text: 'Gamma' }] });
    expect(refused.error?.message).toContain('more than once');
    expect(readFileSync(join(projectDir, 'tasks', 't1.md'), 'utf8')).toBe(before);
  });

  it('add_subtask and check_subtask round-trip; get_task lists items with their index', async () => {
    writeTask('t1', {});
    await callTool('add_subtask', { id: 't1', text: 'First criterion', description: 'How to test it' });
    await callTool('add_subtask', { id: 't1', text: 'Second criterion' });
    const checked = await callTool('check_subtask', { id: 't1', index: 2 });
    expect(checked.result?.content[0].text).toBe('Checked subtask 2 of t1');
    expect(body('t1')).toContain('- [ ] First criterion\n  [COMMENT KI ');
    expect(body('t1')).toMatch(/Z\] How to test it\n- \[x\] Second criterion/);
    const shown = JSON.parse((await callTool('get_task', { id: 't1' })).result?.content[0].text);
    expect(shown.subtasks.map((s: any) => [s.index, s.done, s.text])).toEqual([[1, false, 'First criterion'], [2, true, 'Second criterion']]);
    const outOfRange = await callTool('check_subtask', { id: 't1', index: 3 });
    expect(outOfRange.error?.message).toContain('between 1 and 2');
  });

  it('add_dependencies writes depends_on and refuses unknown ids, self links and cycles', async () => {
    writeTask('t1', {});
    writeTask('t2', {});
    writeTask('t3', {});
    const ok = await callTool('add_dependencies', { id: 't1', depends_on: ['t2', 't3', 't2'] });
    expect(ok.result?.content[0].text).toBe('t1 now depends on t2, t3');
    expect(readTaskFile('t1.md').frontmatter.depends_on).toEqual(['t2', 't3']);
    expect(JSON.parse((await callTool('get_task', { id: 't1' })).result?.content[0].text).depends_on).toEqual(['t2', 't3']);
    expect((await callTool('add_dependencies', { id: 't1', depends_on: ['t9'] })).error?.message).toContain('t9 not found');
    expect((await callTool('add_dependencies', { id: 't1', depends_on: ['t1'] })).error?.message).toContain('itself');
    expect((await callTool('add_dependencies', { id: 't3', depends_on: ['t1'] })).error?.message).toContain('cycle');
    expect(readTaskFile('t3.md').frontmatter.depends_on).toBeUndefined();
  });

  it('tools/list offers the editing tools', async () => {
    const written: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: any) => { written.push(String(chunk)); return true; });
    try {
      await handleJsonRpc(kandownDir, { jsonrpc: '2.0', id: 1, method: 'tools/list' });
    } finally {
      spy.mockRestore();
    }
    const names = JSON.parse(written[0]).result.tools.map((t: any) => t.name);
    expect(names).toEqual(expect.arrayContaining(['update_task', 'add_subtask', 'check_subtask', 'answer_question', 'add_dependencies', 'add_comment', 'add_report', 'add_attachment']));
    // 📖 t133: the DOD tools say whose item it is.
    const about = (name: string) => JSON.parse(written[0]).result.tools.find((t: any) => t.name === name).description;
    expect(about('add_subtask')).toContain('assignee "human"');
    expect(about('check_subtask')).toContain('only the user checks it');
    expect(names).not.toContain('check_question');
  });
});

describe('MCP add_attachment (t98)', () => {
  const attachmentsDir = () => join(projectDir, 'tasks', 'attachments');
  const source = (name: string, content: string, dir = 'outside') => {
    const folder = join(projectDir, dir);
    mkdirSync(folder, { recursive: true });
    const file = join(folder, name);
    writeFileSync(file, content);
    return file;
  };
  const listed = (id: string) => String(readTaskFile(`${id}.md`).frontmatter.attachments ?? '').split('\n').filter(Boolean);
  const description = 'Text of the task\n\n## Subtasks\n\n- [x] done item\n  [DESC] how it was tested\n- [ ] open item';

  beforeEach(() => {
    writeFileSync(join(projectDir, 'tasks', 't1.md'), serializeTaskFile(
      { id: 't1', title: 't1', status: 'Backlog', attachments: 'attachments/old.pdf\n' },
      description,
    ));
  });

  it('copies the file into tasks/attachments and lists it; description and subtasks unchanged', async () => {
    const file = source('Bild 1.png', 'PNG-1');
    const answer = await callTool('add_attachment', { id: 't1', path: file });
    expect(answer.result?.content[0].text).toBe('Attached attachments/Bild 1.png to t1');
    expect(readFileSync(join(attachmentsDir(), 'Bild 1.png'), 'utf8')).toBe('PNG-1');
    expect(listed('t1')).toEqual(['attachments/old.pdf', 'attachments/Bild 1.png']);
    expect(readTaskFile('t1.md').body.trim()).toBe(description);
    // 📖 The source stays where it was (copied, not moved).
    expect(existsSync(file)).toBe(true);
  });

  it('never overwrites: same name and other content becomes name-2; same content is reused once', async () => {
    await callTool('add_attachment', { id: 't1', path: source('shot.png', 'FIRST', 'a') });
    const other = await callTool('add_attachment', { id: 't1', path: source('shot.png', 'SECOND', 'b') });
    expect(other.result?.content[0].text).toBe('Attached attachments/shot-2.png to t1');
    expect(readFileSync(join(attachmentsDir(), 'shot.png'), 'utf8')).toBe('FIRST');
    expect(readFileSync(join(attachmentsDir(), 'shot-2.png'), 'utf8')).toBe('SECOND');
    const same = await callTool('add_attachment', { id: 't1', path: source('shot.png', 'FIRST', 'c') });
    expect(same.result?.content[0].text).toBe('t1 already lists attachments/shot.png');
    expect(readdirSync(attachmentsDir()).filter(name => name.startsWith('shot')).sort()).toEqual(['shot-2.png', 'shot.png']);
    expect(listed('t1')).toEqual(['attachments/old.pdf', 'attachments/shot.png', 'attachments/shot-2.png']);
  });

  it('a file already stored for another task is listed without a copy', async () => {
    writeTask('t2', {});
    await callTool('add_attachment', { id: 't1', path: source('plan.pdf', 'PDF') });
    const answer = await callTool('add_attachment', { id: 't2', path: join(attachmentsDir(), 'plan.pdf') });
    expect(answer.result?.content[0].text).toBe('Attached attachments/plan.pdf to t2');
    expect(readdirSync(attachmentsDir()).filter(name => name.startsWith('plan'))).toEqual(['plan.pdf']);
  });

  it('resolves a relative path against the project folder', async () => {
    source('note.txt', 'hello', '.vm-austausch');
    const answer = await callTool('add_attachment', { id: 't1', path: '.vm-austausch/note.txt' });
    expect(answer.result?.content[0].text).toBe('Attached attachments/note.txt to t1');
  });

  it('refuses a missing file or task and writes nothing', async () => {
    const before = readFileSync(join(projectDir, 'tasks', 't1.md'), 'utf8');
    expect((await callTool('add_attachment', { id: 't1', path: join(projectDir, 'nope.png') })).error?.message).toContain('File not found');
    expect((await callTool('add_attachment', { id: 't1', path: '' })).error?.message).toContain('path is empty');
    expect((await callTool('add_attachment', { id: 't9', path: source('x.png', 'X') })).error?.message).toContain('t9 not found');
    expect((await callTool('add_attachment', { id: 't1', path: join(projectDir, 'outside') })).error?.message).toContain('File not found');
    expect(readFileSync(join(projectDir, 'tasks', 't1.md'), 'utf8')).toBe(before);
    expect(existsSync(join(attachmentsDir(), 'x.png'))).toBe(false);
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

  it('t96: takes a list of Elements, writes it as a list, one stays a plain value', async () => {
    const many = await callTool('create_task', { title: 'Zwei', element: ['Kandown', 'Player', 'kandown'] });
    const manyId = many.result?.content[0].text.replace('Created task ', '');
    const manyFile = taskFiles().find(name => name.startsWith(`${manyId}`))!;
    expect(readFileSync(join(projectDir, 'tasks', manyFile), 'utf8')).toContain('element: [Kandown, Player]');
    expect(readTaskFile(manyFile).frontmatter.element).toEqual(['Kandown', 'Player']);
    const one = await callTool('create_task', { title: 'Eins', element: ['Player'] });
    const oneId = one.result?.content[0].text.replace('Created task ', '');
    expect(readTaskFile(taskFiles().find(name => name.startsWith(`${oneId}`))!).frontmatter.element).toBe('Player');
  });

  it('gives a rank also without any optional field', async () => {
    const answer = await callTool('create_task', { title: 'Nur Titel' });
    const id = answer.result?.content[0].text.replace('Created task ', '');
    const task = readTaskFile(taskFiles().find(name => name.startsWith(id))!);
    expect(isValidRank(task.frontmatter.rank)).toBe(true);
  });
});

describe('MCP update_task: several Elements (t96)', () => {
  it('sets a list, a single value, and removes all with an empty list', async () => {
    writeTask('t1', { element: 'Kandown' });
    expect((await callTool('update_task', { id: 't1', element: ['Kandown', 'Player'] })).error).toBeUndefined();
    expect(readTaskFile('t1.md').frontmatter.element).toEqual(['Kandown', 'Player']);
    await callTool('update_task', { id: 't1', element: 'Export' });
    expect(readTaskFile('t1.md').frontmatter.element).toBe('Export');
    await callTool('update_task', { id: 't1', element: [] });
    expect(readTaskFile('t1.md').frontmatter.element).toBeUndefined();
    expect(readFileSync(join(projectDir, 'tasks', 't1.md'), 'utf8')).not.toContain('element:');
  });
});

describe('MCP questions (t101)', () => {
  const body = (file = 't1.md') => readFileSync(join(projectDir, 'tasks', file), 'utf8');

  it('add_question: next number, unchecked, options A, B, C and the attachment, above the subtasks', async () => {
    writeTask('t1', { attachments: 'attachments/bild.png\n' });
    await callTool('add_subtask', { id: 't1', text: 'DOD eins' });
    const answer = await callTool('add_question', { id: 't1', text: 'Wo steht der Abschnitt?', description: 'Erklärung', options: ['Oben', 'Unten', 'Daneben'], attachments: ['bild.png'] });
    expect(answer.result?.content[0].text).toBe('Added Q.1 to t1');
    const text = body();
    // 📖 t162: with the time it was asked.
    expect(text).toMatch(/Q\.1: .*\n  \[ASKED\] \d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\n/);
    expect(text.replace(/\n  \[ASKED\] .*/, '')).toContain('## Questions\n\n- [ ] Q.1: Wo steht der Abschnitt?\n  [ASSIGNEE] human\n  [DESC] Erklärung\n  [DESC] A: Oben\n  [DESC] B: Unten\n  [DESC] C: Daneben\n  [DESC] Attachment: bild.png');
    expect(text.indexOf('## Questions')).toBeLessThan(text.indexOf('## Subtasks'));
    expect((await callTool('add_question', { id: 't1', text: 'Zweite' })).result?.content[0].text).toBe('Added Q.2 to t1');
  });

  it('add_question refuses more than 26 options and attachments the task does not have', async () => {
    writeTask('t1', {});
    const before = body();
    const many = Array.from({ length: 27 }, (_, i) => `Option ${i}`);
    expect((await callTool('add_question', { id: 't1', text: 'Zu viele', options: many })).error?.message).toContain('at most 26 options');
    expect((await callTool('add_question', { id: 't1', text: 'Bild fehlt', attachments: ['fehlt.png'] })).error?.message).toContain('fehlt.png not attached to t1');
    expect(body()).toBe(before);
  });

  it('t149: follow_up_to makes Q.1.1, Q.1.2 right below Q.1; an unknown number is refused', async () => {
    writeTask('t1', {});
    await callTool('add_question', { id: 't1', text: 'Eins', options: ['Ja', 'Nein'] });
    await callTool('add_question', { id: 't1', text: 'Zwei' });
    expect((await callTool('add_question', { id: 't1', text: 'Welche?', follow_up_to: 1 })).result?.content[0].text).toBe('Added Q.1.1 to t1');
    expect((await callTool('add_question', { id: 't1', text: 'Und?', follow_up_to: 1 })).result?.content[0].text).toBe('Added Q.1.2 to t1');
    expect((await callTool('add_question', { id: 't1', text: 'Drei' })).result?.content[0].text).toBe('Added Q.3 to t1');
    expect(body().match(/Q\.[\d.]+: \S+/g)).toEqual(['Q.1: Eins', 'Q.1.1: Welche?', 'Q.1.2: Und?', 'Q.2: Zwei', 'Q.3: Drei']);
    expect((await callTool('add_question', { id: 't1', text: 'x', follow_up_to: 7 })).error?.message).toContain('t1 has no Q.7 (questions: Q.1, Q.1.1');
  });

  it('t149: the answer is the chosen option in words; the greyed text of Other is no answer then', async () => {
    writeFileSync(join(projectDir, 'tasks', 't1.md'), serializeTaskFile({ id: 't1', title: 't1', status: 'Backlog' },
      '## Questions\n\n- [x] Q.1: Wie?\n  [DESC] A: Eins\n  [DESC] B: Zwei\n  [CHOICE] B\n  [ANSWER] alter Text\n- [x] Q.2: Und?\n  [CHOICE] other\n  [ANSWER] eigener Text'));
    const shown = JSON.parse((await callTool('get_task', { id: 't1' })).result?.content[0].text);
    expect(shown.questions.map((q: any) => q.answer)).toEqual(['B: Zwei', 'eigener Text']);
  });

  it('t150: answer_question answers questions of the KI or nobody, never one of the human or an answered one', async () => {
    writeFileSync(join(projectDir, 'tasks', 't1.md'), serializeTaskFile({ id: 't1', title: 't1', status: 'Review' },
      '## Questions\n\n- [ ] Q.1: Wie?\n  [ASSIGNEE] ki\n  [DESC] A: Eins\n  [DESC] B: Zwei\n- [ ] Q.1.1: Und?\n- [ ] Q.2: Gut so?\n  [ASSIGNEE] human\n  [DESC] A: Ja'));
    const answer = (args: object) => callTool('answer_question', { id: 't1', ...args });
    const before = body();
    expect((await answer({ number: '2', option: 'A' })).error?.message).toContain('only the user');
    expect((await answer({ number: '1', option: 'C' })).error?.message).toContain('options: A, B');
    expect((await answer({ number: '1' })).error?.message).toContain('either option');
    expect((await answer({ number: '1', option: 'A', text: 'x' })).error?.message).toContain('either option');
    expect((await answer({ number: '7', text: 'x' })).error?.message).toContain('no Q.7');
    expect(body()).toBe(before);
    expect((await answer({ number: 1, option: 'b' })).result?.content[0].text).toBe('Answered Q.1 of t1: B: Zwei');
    expect((await answer({ number: 'Q.1.1', text: 'Eigene Antwort' })).error).toBeUndefined();
    expect((await answer({ number: '1', option: 'A' })).error?.message).toContain('already answered');
    const shown = JSON.parse((await callTool('get_task', { id: 't1' })).result?.content[0].text);
    expect(shown.questions.map((q: any) => [q.number, q.done, q.answer])).toEqual([[1, true, 'B: Zwei'], ['1.1', true, 'Eigene Antwort'], [2, false, undefined]]);
  });

  it('get_task lists questions apart; subtask indexes count subtasks only', async () => {
    writeTask('t1', {});
    await callTool('add_question', { id: 't1', text: 'Frage' });
    await callTool('add_subtask', { id: 't1', text: 'DOD eins' });
    const shown = JSON.parse((await callTool('get_task', { id: 't1' })).result?.content[0].text);
    expect(shown.subtasks).toEqual([{ index: 1, done: false, text: 'DOD eins' }]);
    expect(shown.questions).toEqual([{ number: 1, done: false, text: 'Frage', asked: expect.any(String), assignee: 'human' }]);
    await callTool('check_subtask', { id: 't1', index: 1 });
    expect(body()).toContain('- [x] DOD eins');
    expect(body()).toContain('- [ ] Q.1: Frage');
  });

  it('t111: get_task lists an answer typed without a choice, still open', async () => {
    writeFileSync(join(projectDir, 'tasks', 't1.md'), serializeTaskFile(
      { id: 't1', title: 't1', status: 'Backlog' },
      'Text\n\n## Questions\n\n- [ ] Q.1: Frage\n  [DESC] A: Ja\n  [ANSWER] A, aber kleiner\n  [ANSWER] zweite Zeile',
    ));
    const shown = JSON.parse((await callTool('get_task', { id: 't1' })).result?.content[0].text);
    expect(shown.questions).toEqual([{ number: 1, done: false, text: 'Frage', description: 'A: Ja', answer: 'A, aber kleiner\nzweite Zeile' }]);
  });
});
