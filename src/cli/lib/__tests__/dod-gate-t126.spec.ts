/**
 * @file Only tested tickets reach Done (t126): every write path of the Node side
 * @description The same rule for the browser route, MCP and the shared CLI/TUI
 * move: open DODs keep the ticket where it is, a ticket without DODs goes back
 * to Todo with "Human", or "Money" when its last run ended at the € limit.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { moveTaskToColumnDetailed, undoLastAction } from '../board-reader';
import { NOTES } from '../ki/states';
import { handleJsonRpc } from '../mcp';
import { createServeServer } from '../server';
import { parseTaskFile } from '../../../lib/parser';

let root: string;
let dir: string;

const OPEN = '## Subtasks\n\n- [x] eins\n- [ ] zwei\n';
const DONE = '## Subtasks\n\n- [x] eins\n';
const ONLY_QUESTIONS = '## Questions\n\n- [x] Q.1: Frage?\n  [ANSWER] ja\n';
const session = (id: string, note: string) =>
  JSON.stringify({ id, last: '2026-12-22T09:00:00Z', input: 1, cacheWrite: 1, cacheRead: 1, output: 1, note });

function write(body: string, status = 'Review', sessions: string[] = []): void {
  const block = sessions.length ? `sessions: |\n${sessions.map(s => `  ${s}`).join('\n')}\n` : '';
  writeFileSync(join(root, 'tasks', 't1.md'), `---\nid: t1\ntitle: x\nstatus: ${status}\nassignee: KI\n${block}---\n\nText\n\n${body}`);
}
const raw = () => readFileSync(join(root, 'tasks', 't1.md'), 'utf8');
const fm = () => parseTaskFile(raw()).frontmatter;

/** Each path returns the refusal text, or null when the ticket moved. */
const PATHS: Record<string, (to: string) => Promise<string | null>> = {
  'CLI and TUI': async to => {
    const outcome = moveTaskToColumnDetailed(dir, 't1', to);
    return outcome.ok ? null : outcome.message;
  },
  MCP: async to => {
    const written: string[] = [];
    const spy = vi.spyOn(process.stdout, 'write').mockImplementation((chunk: unknown) => { written.push(String(chunk)); return true; });
    try {
      await handleJsonRpc(dir, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'move_task', arguments: { id: 't1', status: to } } });
    } finally { spy.mockRestore(); }
    const answer = written.map(line => JSON.parse(line)).find(message => message.id === 1);
    return answer.error?.message ?? null;
  },
  browser: to => withServer(async base => {
    const res = await fetch(`${base}/api/tasks/t1/move`, { method: 'POST', body: JSON.stringify({ to }) });
    const result = await res.json() as { ok: boolean; kind?: string; reason?: string };
    if (!result.ok) expect({ status: res.status, kind: result.kind }).toEqual({ status: 409, kind: 'dod' });
    return result.ok ? null : result.reason ?? '';
  }),
};

async function withServer<T>(run: (base: string) => Promise<T>): Promise<T> {
  const server = createServeServer(dir);
  await new Promise<void>(done => server.listen(0, '127.0.0.1', () => done()));
  try {
    return await run(`http://127.0.0.1:${(server.address() as { port: number }).port}`);
  } finally {
    await new Promise<void>(done => server.close(() => done()));
  }
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kandown-dod-'));
  dir = join(root, '.kandown');
  mkdirSync(dir);
  mkdirSync(join(root, 'tasks'));
  writeFileSync(join(dir, 'kandown.json'), JSON.stringify({ board: { columns: ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'] } }));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe.each(Object.entries(PATHS))('%s', (_name, move) => {
  it('open DODs: stays in Review, the file is untouched', async () => {
    write(OPEN);
    const before = raw();
    expect(await move('Done')).toBe('Cannot move t1 to Done: 1 of 2 DODs open. It stays in Review.');
    expect(raw()).toBe(before);
  });

  it('all DODs checked: goes to Done', async () => {
    write(DONE);
    expect(await move('Done')).toBeNull();
    expect(fm()).toMatchObject({ status: 'Done', assignee: 'KI' });
  });

  it.each([['nothing', ''], ['only questions', ONLY_QUESTIONS]])('no DODs (%s): back to Todo, Human', async (_kind, body) => {
    write(body);
    expect(await move('Done')).toContain('it has no DODs. It is now in Todo, assignee Human');
    expect(fm()).toMatchObject({ status: 'Todo', assignee: 'Human' });
  });

  it('no DODs, the last run ended at the € limit: Money', async () => {
    write('', 'Review', [session('a', NOTES.review), session('b', NOTES.limit)]);
    await move('Done');
    expect(fm()).toMatchObject({ status: 'Todo', assignee: 'Money' });
  });

  it('no DODs, a run after the one at the € limit ended otherwise: Human', async () => {
    write('', 'Review', [session('a', NOTES.limit), session('b', NOTES.review)]);
    await move('Done');
    expect(fm()).toMatchObject({ status: 'Todo', assignee: 'Human' });
  });

  it('other columns stay free, also without DODs', async () => {
    write('', 'In Progress');
    expect(await move('Review')).toBeNull();
    expect(fm()).toMatchObject({ status: 'Review', assignee: 'KI' });
  });

  it('a ticket already in Done without DODs can be sorted there', async () => {
    write('', 'Done');
    expect(await move('Done')).toBeNull();
    expect(fm().status).toBe('Done');
  });
});

describe('around the gate', () => {
  it('undo brings a returned ticket back as it was', () => {
    write('');
    const before = raw();
    moveTaskToColumnDetailed(dir, 't1', 'Done');
    undoLastAction(dir);
    expect(raw()).toBe(before);
  });

  it('the daemon tells the general € limit of ki.json, 2 € without one', async () => {
    const limit = () => withServer(async base => (await fetch(`${base}/api/ki/limit`)).json());
    expect(await limit()).toEqual({ eur: 2 });
    writeFileSync(join(dir, 'ki.json'), JSON.stringify({ euroGrenze: 3.5 }));
    expect(await limit()).toEqual({ eur: 3.5 });
  });
});
