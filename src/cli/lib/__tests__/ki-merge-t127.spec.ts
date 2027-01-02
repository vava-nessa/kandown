/**
 * @file Merge run of `kandown ki` and the gate for Done (t127, t132, t150)
 * @description Real board files, real git with a bare repo as "GitHub" and the
 * shipped extension examples/extensions/nur-mensch-erledigt over the real MCP
 * path. Claude Code is replaced by a function.
 */

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checklistState, isChecklistComplete, openForHuman } from '../../../lib/checklist';
import { normalizeKandownConfig } from '../../../lib/config';
import { extensionStateDir } from '../../../lib/extensions/state';
import { parseTaskFile } from '../../../lib/parser';
import { parseSessions } from '../../../lib/sessions';
import { moveTaskToColumnDetailed } from '../board-reader';
import { loadExtensionHost } from '../extensions-cli';
import { KiRunner } from '../ki/control';
import { pickNext } from '../ki/selection';
import type { KiSettings } from '../ki/settings';
import { NOTES } from '../ki/states';
import type { KiDeps, KiTask } from '../ki/types';
import { handleJsonRpc } from '../mcp';

const COLUMNS = ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'];
const META = {
  Backlog: { role: 'backlog' as const },
  Todo: { role: 'ready' as const },
  'In Progress': { role: 'active' as const, aiWorks: true },
  Review: { role: 'review' as const, aiWorks: true },
  Done: { role: 'terminal' as const },
};
const DONE = '## Questions\n\n- [x] Q.1: Frage?\n\n## Subtasks\n\n- [x] [KI] gebaut\n- [x] [Human] geprüft\n';
const OPEN_DOD = DONE.replace('- [x] [Human]', '- [ ] [Human]');
/** t150: only the AI's own DOD and question are open; the DOD of the user is checked. */
const OPEN_KI = '## Questions\n\n- [ ] Q.1: Welche Farbe?\n  [ASSIGNEE] ki\n  [DESC] A: Blau\n  [DESC] B: Grün\n\n## Subtasks\n\n- [ ] gebaut\n- [x] geprüft\n  [ASSIGNEE] human\n';
const ONLY_QUESTION = '## Questions\n\n- [x] Q.1: Frage?\n';
const OPEN_QUESTION = DONE.replace('- [x] Q.1', '- [ ] Q.1');

let root: string;
let board: string;
let kandownDir: string;

function git(args: string[], cwd: string) {
  return spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
}
function head(cwd: string, ref = 'HEAD'): string {
  return git(['rev-parse', ref], cwd).stdout.trim();
}
function writeTask(id: string, status: string, body: string, extra = '') {
  writeFileSync(join(board, 'tasks', `${id}.md`), `---\nid: ${id}\ntitle: Ticket ${id}\nstatus: ${status}\n${extra}---\n\n${body}`);
}
function readFm(id: string) {
  return parseTaskFile(readFileSync(join(board, 'tasks', `${id}.md`), 'utf8')).frontmatter;
}

async function call(name: string, args: Record<string, unknown>): Promise<{ error?: { message: string } }> {
  const lines: string[] = [];
  vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array) => { lines.push(String(chunk)); return true; }) as typeof process.stdout.write);
  await handleJsonRpc(kandownDir, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
  await vi.waitFor(() => expect(lines.length).toBeGreaterThan(0));
  return JSON.parse(lines.join(''));
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ki-t127-'));
  board = join(root, 'projekt');
  kandownDir = join(board, '.kandown');
  mkdirSync(join(board, 'tasks'), { recursive: true });
  mkdirSync(kandownDir, { recursive: true });
  writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: { columns: COLUMNS, columnMeta: META } }));
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(join(extensionStateDir(board), '..'), { recursive: true, force: true });
  rmSync(root, { recursive: true, force: true });
});

describe('complete checklist', () => {
  it('counts DODs and questions; a ticket without DODs is not complete', () => {
    expect(checklistState(DONE)).toEqual({ dods: 2, total: 3, open: 0 });
    expect(isChecklistComplete(checklistState(DONE))).toBe(true);
    expect(checklistState(OPEN_DOD)).toEqual({ dods: 2, total: 3, open: 1 });
    expect(checklistState(OPEN_QUESTION)).toEqual({ dods: 2, total: 3, open: 1 });
    expect(isChecklistComplete(checklistState('Nur Text\n'))).toBe(false);
    expect(isChecklistComplete(checklistState(ONLY_QUESTION))).toBe(false);
  });
});

describe('t150: whose open item is it', () => {
  const open = (text: string, assignee = '') => openForHuman(`## Subtasks\n\n- [ ] ${text}\n${assignee && `  [ASSIGNEE] ${assignee}\n`}`);

  it('the assignee decides; without one the older marks in the text', () => {
    expect(open('ansehen', 'human')).toBe(1);
    expect(open('bauen', 'ki')).toBe(0);
    expect(open('bauen')).toBe(0);
    for (const text of ['HUMAN: ansehen', '[Human] ansehen', '**HUMAN:** ansehen']) expect(open(text)).toBe(1);
    expect(open('HUMAN: ansehen', 'ki')).toBe(0);
    expect(open('[KI] bauen, der Human sieht es')).toBe(0);
    expect(openForHuman('## Questions\n\n- [ ] Q.1: Frage?\n  [ASSIGNEE] human\n')).toBe(1);
    expect(openForHuman(DONE)).toBe(0);
  });
});

describe('gate for Done over MCP', () => {
  beforeEach(async () => {
    cpSync(join(process.cwd(), 'examples/extensions/nur-mensch-erledigt'), join(kandownDir, 'extensions/nur-mensch-erledigt'), { recursive: true });
    expect(await (await loadExtensionHost(kandownDir)).enable('nur-mensch-erledigt')).toBe(true);
  });

  it('allows Done only when everything is checked', async () => {
    writeTask('t1', 'Review', DONE);
    writeTask('t2', 'Review', OPEN_DOD);
    writeTask('t3', 'Review', OPEN_QUESTION);
    writeTask('t4', 'Review', 'Nur Text\n');
    writeTask('t5', 'Review', ONLY_QUESTION);
    writeTask('t6', 'Review', OPEN_KI);
    expect((await call('move_task', { id: 't1', status: 'Done' })).error).toBeUndefined();
    expect(readFm('t1').status).toBe('Done');
    for (const [id, why] of [['t2', '1 von 3 offen'], ['t3', '1 von 3 offen'], ['t4', 'keine DODs'], ['t5', 'keine DODs'], ['t6', '2 von 3 offen']]) {
      expect((await call('move_task', { id, status: 'Done' })).error?.message).toContain(why);
      expect(readFm(id).status).toBe('Review');
    }
  });

  it('keeps the archive and new tickets in Done for the user', async () => {
    writeTask('t1', 'Review', DONE);
    expect((await call('move_task', { id: 't1', status: 'archived' })).error?.message).toContain('nur der Nutzer');
    expect(readFm('t1').status).toBe('Review');
    expect((await call('create_task', { title: 'x', status: 'Done' })).error).toBeDefined();
    expect((await call('move_task', { id: 't1', status: 'Todo' })).error).toBeUndefined();
  });
});

describe('choice of tickets in Review', () => {
  const config = normalizeKandownConfig({ board: { columns: COLUMNS, columnMeta: META } });
  const task = (id: string, body: string, assignee: string): KiTask =>
    ({ id, status: 'Review', assignee, archived: false, elements: [], checklist: checklistState(body), openForHuman: openForHuman(body) });

  const HUMAN_QUESTION = OPEN_QUESTION.replace('Frage?', 'Frage?\n  [ASSIGNEE] human');

  it('takes a complete ticket although it belongs to Human, never one where everything open is the user\'s', () => {
    expect(pickNext([task('t1', OPEN_DOD, 'KI'), task('t2', HUMAN_QUESTION, 'KI'), task('t3', '', 'KI')], config, () => false).task).toBeNull();
    expect(pickNext([task('t1', OPEN_DOD, 'KI'), task('t4', DONE, 'Human')], config, () => false).task?.id).toBe('t4');
  });

  it('t150: takes a ticket with only the AI\'s own or nobody\'s items open, also next to open items of the user', () => {
    expect(pickNext([task('t1', OPEN_KI, 'Human')], config, () => false).task?.id).toBe('t1');
    expect(pickNext([task('t1', OPEN_QUESTION, 'Human')], config, () => false).task?.id).toBe('t1');
    expect(pickNext([task('t1', `${OPEN_KI}- [ ] ansehen\n  [ASSIGNEE] human\n`, 'KI')], config, () => false).task?.id).toBe('t1');
  });

  it('takes nothing when the column is not checked for the AI', () => {
    const off = normalizeKandownConfig({ board: { columns: COLUMNS, columnMeta: { ...META, Review: { role: 'review' } } } });
    expect(pickNext([task('t4', DONE, 'Human')], off, () => false).task).toBeNull();
  });
});

describe('merge run', () => {
  let hub: string;
  let calls: { args: string[]; cwd: string }[];

  beforeEach(() => {
    calls = [];
    hub = join(root, 'github.git');
    git(['init', '-q', '--bare', '-b', 'main', hub], root);
    git(['init', '-q', '-b', 'main'], board);
    writeFileSync(join(board, 'a.txt'), 'eins\n');
    git(['add', 'a.txt'], board);
    git(['commit', '-q', '-m', 'start'], board);
    git(['remote', 'add', 'github', hub], board);
    git(['push', '-q', '-u', 'github', 'main'], board);
    // The reviewed ticket branch, then the main branch goes on.
    git(['branch', 't1'], board);
    git(['worktree', 'add', join(root, 'ki', 'app-t1'), 't1'], board);
    writeFileSync(join(root, 'ki', 'app-t1', 'neu.txt'), 'neu\n');
    git(['add', 'neu.txt'], join(root, 'ki', 'app-t1'));
    git(['commit', '-q', '-m', 't1'], join(root, 'ki', 'app-t1'));
    writeFileSync(join(board, 'b.txt'), 'zwei\n');
    git(['add', 'b.txt'], board);
    git(['commit', '-q', '-m', 'weiter'], board);
    git(['push', '-q'], board);
  });

  function runner(behaviour: (cwd: string) => void | Promise<void>, sources = { claude: 1 }): KiRunner {
    const settings: KiSettings = {
      worktreeRoot: join(root, 'ki'), stateDir: join(root, 'ki', '.laeufe'),
      repos: [{ key: 'app', path: board, mainBranch: 'main', elements: '*' }],
      eurLimit: 2, pollSeconds: 60, claudeProjectsDir: join(root, 'claude'), mcpServer: 'kandown',
      model: 'claude-opus-5-6', effort: 'high', sources,
    };
    const deps: KiDeps = {
      now: () => new Date('2026-12-22T10:00:00'),
      sleep: async () => {},
      spawnClaude(args, cwd) {
        calls.push({ args, cwd });
        const work = behaviour(cwd);
        return { pid: 1000 + calls.length, stop: () => {}, done: Promise.resolve(work).then(() => 0) };
      },
      git: (args, cwd) => git(args, cwd),
      isClaudeAlive: () => false,
      newSessionId: () => `s${calls.length}`,
      log: () => {},
    };
    return new KiRunner(kandownDir, 'auto', settings, deps);
  }

  /** What the AI does: trial merge, push, merge on "GitHub", fetch. */
  function merge(cwd: string) {
    expect(git(['merge', '-q', '--no-edit', 'main'], cwd).status).toBe(0);
    expect(git(['push', '-q', 'github', 'HEAD:main'], cwd).status).toBe(0);
    git(['fetch', '-q', 'github'], cwd);
  }

  it('merges without rebase, moves local main forward, ends in Done and is not taken again', async () => {
    writeTask('t1', 'Review', DONE, 'assignee: Human\n');
    const reviewed = head(join(root, 'ki', 'app-t1'));
    let atStart = '';
    const r = runner(cwd => {
      atStart = head(cwd);
      merge(cwd);
      moveTaskToColumnDetailed(kandownDir, 't1', 'Done');
    });
    expect(await r.step()).toBe('moved');
    expect(atStart).toBe(reviewed);
    const prompt = calls[0].args[1];
    expect(prompt).toContain('Führe es jetzt fertig zusammen');
    expect(prompt).toContain('nicht zusammenführen, Kommentar mit add_comment, Ticket nach „Todo“');
    expect(prompt).toContain(`${board}/CLAUDE.md`);
    expect(prompt).not.toContain('fertig → „Review“');
    expect(head(board)).toBe(head(hub, 'main'));
    expect(existsSync(join(board, 'neu.txt'))).toBe(true);
    expect(readFm('t1').status).toBe('Done');
    expect(readFm('t1').comments).toBeUndefined();
    expect(await r.step()).toBe('idle');
    expect(calls).toHaveLength(1);
    expect(existsSync(join(root, 'ki', 'app-t1'))).toBe(false);
  });

  it('t132: In Progress, everything checked: merged and in Done in one run', async () => {
    writeTask('t1', 'In Progress', DONE);
    const r = runner(cwd => { merge(cwd); moveTaskToColumnDetailed(kandownDir, 't1', 'Done'); });
    expect(await r.step()).toBe('moved');
    const prompt = calls[0].args[1];
    expect(prompt).toContain('in diesem Lauf direkt zusammenführen');
    expect(prompt).toContain('mindestens ein DOD');
    expect(prompt).toContain('Fehlt eine Bedingung');
    expect(prompt).toContain('nicht zusammenführen, Kommentar mit add_comment, Ticket nach „Todo“');
    expect(prompt).not.toContain('Baue nichts Neues');
    expect(prompt).not.toContain('fertig → „Review“');
    expect(head(board)).toBe(head(hub, 'main'));
    expect(existsSync(join(board, 'neu.txt'))).toBe(true);
    expect(readFm('t1')).toMatchObject({ status: 'Done', assignee: 'Human' });
    expect(await r.step()).toBe('idle');
    expect(calls).toHaveLength(1);
    expect(existsSync(join(root, 'ki', 'app-t1'))).toBe(false);
  });

  it('t132: In Progress with an open [Human] DOD ends in Review, unmerged and without a second run', async () => {
    writeTask('t1', 'In Progress', OPEN_DOD);
    const before = head(board);
    const r = runner(() => { moveTaskToColumnDetailed(kandownDir, 't1', 'Review'); });
    expect(await r.step()).toBe('review');
    expect(head(board)).toBe(before);
    expect(readFm('t1').status).toBe('Review');
    expect(await r.step()).toBe('idle');
    expect(calls).toHaveLength(1);
  });

  it('t132: red test in the same run: Todo, main stays', async () => {
    writeTask('t1', 'In Progress', DONE);
    const before = head(board);
    expect(await runner(() => { moveTaskToColumnDetailed(kandownDir, 't1', 'Todo'); }).step()).toBe('questions');
    expect(head(board)).toBe(before);
    expect(readFm('t1').status).toBe('Todo');
  });

  it('t132: merges only when the AI works in Review; otherwise the prompt stays as before', async () => {
    writeFileSync(join(kandownDir, 'kandown.json'), JSON.stringify({ board: { columns: COLUMNS, columnMeta: { ...META, Review: { role: 'review' } } } }));
    writeTask('t1', 'In Progress', DONE);
    await runner(() => { moveTaskToColumnDetailed(kandownDir, 't1', 'Review'); }).step();
    expect(calls[0].args[1]).toContain('fertig → „Review“');
    expect(calls[0].args[1]).not.toContain('direkt zusammenführen');
  });

  it('t132: € limit reached after the move to Done: the ticket stays in Done, main is moved forward', async () => {
    writeTask('t1', 'In Progress', DONE);
    const r = runner(() => {});
    r.deps.spawnClaude = (args, cwd, _env, onLine) => {
      calls.push({ args, cwd });
      merge(cwd);
      moveTaskToColumnDetailed(kandownDir, 't1', 'Done');
      onLine(JSON.stringify({ type: 'assistant', message: { id: 'm1', model: 'claude-opus-5-6', usage: { output_tokens: 10_000_000 } } }));
      return { pid: 1, stop: () => {}, done: Promise.resolve(0) };
    };
    expect(await r.step()).toBe('limitReview');
    expect(readFm('t1').status).toBe('Done');
    expect(head(board)).toBe(head(hub, 'main'));
  });

  it('starts no run for a ticket with an open check', async () => {
    writeTask('t1', 'Review', OPEN_DOD, 'assignee: KI\n');
    expect(await runner(() => {}).step()).toBe('idle');
    expect(calls).toHaveLength(0);
  });

  it('t150: the file of a ticket waiting for the user stays as it is', async () => {
    writeTask('t1', 'Review', `${OPEN_DOD}- [ ] ansehen\n  [ASSIGNEE] human\n`, 'assignee: KI\n');
    const before = readFileSync(join(board, 'tasks', 't1.md'), 'utf8');
    const r = runner(() => {});
    expect(await r.step()).toBe('idle');
    expect(await r.step()).toBe('idle');
    expect(calls).toHaveLength(0);
    expect(readFileSync(join(board, 'tasks', 't1.md'), 'utf8')).toBe(before);
  });

  it('t150: only items of the AI open: it settles them over MCP and merges in the same run', async () => {
    writeTask('t1', 'Review', OPEN_KI, 'assignee: Human\n');
    const r = runner(async cwd => {
      expect((await call('answer_question', { id: 't1', number: '1', option: 'B' })).error).toBeUndefined();
      expect((await call('add_comment', { id: 't1', subtask: 1, text: 'Tests grün.' })).error).toBeUndefined();
      expect((await call('check_subtask', { id: 't1', index: 1 })).error).toBeUndefined();
      merge(cwd);
      expect((await call('move_task', { id: 't1', status: 'Done' })).error).toBeUndefined();
    });
    expect(await r.step()).toBe('moved');
    const prompt = calls[0].args[1];
    for (const part of ['die nicht „human“ gehören', 'answer_question', 'Ist danach noch etwas von „human“ offen', 'Zuständigkeit der DODs', '[ASSIGNEE] human', 'zusammen, ohne Rückfrage']) expect(prompt).toContain(part);
    expect(prompt).not.toContain('alle DODs und Fragen sind abgehakt');
    const text = readFileSync(join(board, 'tasks', 't1.md'), 'utf8');
    expect(text).toContain('[CHOICE] B');
    expect(text).toContain('Tests grün.');
    expect(readFm('t1').status).toBe('Done');
    expect(head(board)).toBe(head(hub, 'main'));
  });

  it('t150 Q.1 A: a DOD handed to the user keeps the ticket in Review, without a second run', async () => {
    writeTask('t1', 'Review', '## Subtasks\n\n- [ ] gebaut\n- [x] geprüft\n', 'assignee: Human\n');
    const before = head(board);
    const r = runner(async () => {
      expect((await call('update_task', { id: 't1', edits: [{ old_text: '- [ ] gebaut', new_text: '- [ ] gebaut\n  [ASSIGNEE] human' }] })).error).toBeUndefined();
      expect((await call('add_comment', { id: 't1', subtask: 1, text: 'Bitte ansehen.' })).error).toBeUndefined();
      expect((await call('check_subtask', { id: 't1', index: 1 })).error).toBeDefined();
    });
    expect(await r.step()).toBe('review');
    expect(readFm('t1')).toMatchObject({ status: 'Review', assignee: 'Human' });
    expect(parseSessions(readFm('t1').sessions)[0].note).toBe(NOTES.waitsForHuman);
    expect(head(board)).toBe(before);
    expect(await r.step()).toBe('idle');
    expect(calls).toHaveLength(1);
  });

  it('t150: mixed: settles the DOD of nobody, leaves the one of the user, stays in Review, no second run', async () => {
    writeTask('t1', 'Review', '## Subtasks\n\n- [ ] gebaut\n- [ ] ansehen\n  [ASSIGNEE] human\n', 'assignee: Human\n');
    const before = head(board);
    const r = runner(async () => {
      expect((await call('check_subtask', { id: 't1', index: 1 })).error).toBeUndefined();
      expect((await call('check_subtask', { id: 't1', index: 2 })).error).toBeDefined();
    });
    expect(await r.step()).toBe('review');
    expect(calls[0].args[1]).toContain('von „human“ rührst du nicht an');
    expect(readFileSync(join(board, 'tasks', 't1.md'), 'utf8')).toContain('- [x] gebaut\n- [ ] ansehen\n  [ASSIGNEE] human');
    expect(readFm('t1')).toMatchObject({ status: 'Review', assignee: 'Human' });
    expect(head(board)).toBe(before);
    expect(await r.step()).toBe('idle');
    expect(calls).toHaveLength(1);
  });

  it('t150: mixed, but its own DOD stays open: Todo, not one run after the other', async () => {
    writeTask('t1', 'Review', `${OPEN_KI}- [ ] ansehen\n  [ASSIGNEE] human\n`);
    const r = runner(() => {});
    expect(await r.step()).toBe('noMove');
    expect(readFm('t1').status).toBe('Todo');
    expect(await r.step()).toBe('idle');
    expect(calls).toHaveLength(1);
  });

  it('t150: ended with its own DOD still open: Todo, not one run after the other', async () => {
    writeTask('t1', 'Review', OPEN_KI);
    const r = runner(() => {});
    expect(await r.step()).toBe('noMove');
    expect(readFm('t1').status).toBe('Todo');
    expect(await r.step()).toBe('idle');
    expect(calls).toHaveLength(1);
  });

  it('red test: the AI moves it to Todo, main stays, the note says so', async () => {
    writeTask('t1', 'Review', DONE);
    const before = head(board);
    expect(await runner(() => { moveTaskToColumnDetailed(kandownDir, 't1', 'Todo'); }).step()).toBe('questions');
    expect(head(board)).toBe(before);
    expect(readFm('t1').status).toBe('Todo');
    expect(parseSessions(readFm('t1').sessions)[0].note).toBe(NOTES.notMerged);
  });

  it('ended without a move: Todo, not one run after the other', async () => {
    writeTask('t1', 'Review', DONE);
    const r = runner(() => {});
    expect(await r.step()).toBe('noMove');
    expect(readFm('t1').status).toBe('Todo');
    expect(await r.step()).toBe('idle');
    expect(calls).toHaveLength(1);
  });

  it('changed file of the user in the way: nothing overwritten, reported in the ticket', async () => {
    writeTask('t1', 'Review', DONE);
    writeFileSync(join(board, 'neu.txt'), 'vom Nutzer\n');
    const before = head(board);
    await runner(cwd => { merge(cwd); moveTaskToColumnDetailed(kandownDir, 't1', 'Done'); }).step();
    expect(head(board)).toBe(before);
    expect(readFileSync(join(board, 'neu.txt'), 'utf8')).toBe('vom Nutzer\n');
    expect(readFm('t1').comments).toContain('nicht auf github/main nachgezogen');
  });

  it('€ limit used up: stays in Review with Money, others go on; a raised limit is enough (Q.2)', async () => {
    const used = `sessions: '{"id":"alt","last":"2026-12-22T09:00:00Z","input":0,"cacheWrite":0,"cacheRead":0,"output":10,"usd":6.73,"model":"claude-opus-5-6"}'\n`;
    writeTask('t1', 'Review', DONE, `rank: b1\nassignee: Human\neur_limit: 5\n${used}`);
    writeTask('t2', 'Review', DONE, 'rank: b2\n');
    const r = runner(() => { moveTaskToColumnDetailed(kandownDir, calls.length === 1 ? 't2' : 't1', 'Done'); });
    expect(await r.step()).toBe('limitReview');
    expect(readFm('t1')).toMatchObject({ status: 'Review', assignee: 'Money' });
    expect(calls).toHaveLength(0);
    expect(await r.step()).toBe('moved');
    expect(readFm('t2').status).toBe('Done');
    const marked = readFileSync(join(board, 'tasks', 't1.md'), 'utf8');
    expect(await r.step()).toBe('idle');
    expect(readFileSync(join(board, 'tasks', 't1.md'), 'utf8')).toBe(marked);
    writeFileSync(join(board, 'tasks', 't1.md'), marked.replace(/eur_limit: .*/, 'eur_limit: 9'));
    expect(readFm('t1').assignee).toBe('Money');
    expect(await r.step()).toBe('moved');
    expect(readFm('t1').status).toBe('Done');
  });

  it('merges one ticket at a time, also with two places', async () => {
    writeTask('t1', 'Review', DONE);
    writeTask('t2', 'Review', DONE);
    let running = 0;
    let most = 0;
    let stop = false;
    const r = runner(async () => {
      const id = calls.length === 1 ? 't1' : 't2';
      most = Math.max(most, ++running);
      await new Promise(done => setTimeout(done, 100));
      moveTaskToColumnDetailed(kandownDir, id, 'Done');
      running--;
      if (id === 't2') stop = true;
    }, { claude: 2 });
    r.deps.sleep = ms => new Promise(done => setTimeout(done, Math.min(ms, 10)));
    await r.run(() => stop);
    expect(calls).toHaveLength(2);
    expect(most).toBe(1);
  });
});
