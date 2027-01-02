/**
 * @file Questions in a task (t101)
 * @description
 *  → own section "Questions" above the DOD (R2 A), rows "Q.1: …" (R1 B)
 *  → in the file `## Questions` with `- [ ] Q.1: …` and `[DESC]` lines, before `## Subtasks`
 *  → answering, adding and clearing: questions-comments-t149.spec.ts
 *  → numbers: highest + 1, a deleted last number comes back (R5 A)
 *  → the progress count adds questions to the subtasks (R4)
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../components/ui/BlockNoteMarkdownEditor', () => ({
  BlockNoteMarkdownEditor: ({ value }: { value: string }) => h('div', { 'data-editor-stub': true }, value),
}));

import { initI18n } from '../i18n';
import { useStore } from '../store';
import { extractSubtasks, injectSubtasks, nextQuestionNumber, parseTaskFile, taskToBoardTask } from '../parser';
import { SubtaskEditor } from '../../components/SubtaskEditor';
import { TaskWorkspace } from '../../components/TaskWorkspace';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import type { BoardTask, Column, Subtask } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const BODY = [
  'Beschreibung',
  '',
  '## Questions',
  '',
  '- [x] Q.1: Name des Abschnitts?',
  '  [DESC] A: R.1',
  '  [DESC] B: Q.1',
  '- [ ] Q.2: Wo steht der Abschnitt?',
  '',
  '## Subtasks',
  '',
  '- [ ] Es gibt die Abteilung',
  '',
].join('\n');

describe('file format (t101)', () => {
  it('reads questions with number, check and description next to the subtasks', () => {
    const { subtasks, bodyWithoutSubtasks } = extractSubtasks(BODY);
    expect(subtasks).toEqual([
      { done: true, text: 'Name des Abschnitts?', question: 1, description: 'A: R.1\nB: Q.1' },
      { done: false, text: 'Wo steht der Abschnitt?', question: 2 },
      { done: false, text: 'Es gibt die Abteilung' },
    ]);
    expect(bodyWithoutSubtasks).not.toContain('Q.1');
    expect(bodyWithoutSubtasks).not.toContain('[DESC]');
  });

  it('writes it back byte for byte', () => {
    const { subtasks, bodyWithoutSubtasks } = extractSubtasks(BODY);
    // 📖 Like the subtasks: the trailing newline is added when the file is written.
    expect(injectSubtasks(bodyWithoutSubtasks, subtasks)).toBe(BODY.trimEnd());
  });

  it('a first question gets its own section above "## Subtasks"', () => {
    const body = 'Text\n\n## Subtasks\n\n- [ ] DOD eins\n';
    const { subtasks, bodyWithoutSubtasks } = extractSubtasks(body);
    const out = injectSubtasks(bodyWithoutSubtasks, [...subtasks, { done: false, text: 'Frage?', question: 1 }]);
    expect(out).toBe('Text\n\n## Questions\n\n- [ ] Q.1: Frage?\n\n## Subtasks\n\n- [ ] DOD eins');
  });

  it('without any section: Questions first, then Subtasks', () => {
    const out = injectSubtasks('Text', [{ done: false, text: 'DOD' }, { done: false, text: 'Frage?', question: 1 }]);
    expect(out.indexOf('## Questions')).toBeGreaterThan(-1);
    expect(out.indexOf('## Questions')).toBeLessThan(out.indexOf('## Subtasks'));
    expect(extractSubtasks(out).subtasks).toHaveLength(2);
  });

  it('deleting the last question removes the section', () => {
    const { subtasks, bodyWithoutSubtasks } = extractSubtasks(BODY);
    const out = injectSubtasks(bodyWithoutSubtasks, subtasks.filter(item => item.question === undefined));
    expect(out).not.toContain('## Questions');
    expect(out).toContain('## Subtasks');
  });

  it('a question line without number gets the next one', () => {
    const { subtasks } = extractSubtasks('## Questions\n\n- [ ] Q.4: Vier\n- [ ] Ohne Nummer\n');
    expect(subtasks.map(item => item.question)).toEqual([4, 5]);
  });

  it('R5 A: next number = highest + 1; a deleted last number comes back', () => {
    const q = (n: number): Subtask => ({ done: false, text: `Q${n}`, question: n });
    expect(nextQuestionNumber([q(1), q(2), q(3)])).toBe(4);
    expect(nextQuestionNumber([q(1), q(2)])).toBe(3);
    expect(nextQuestionNumber([q(1), q(3)])).toBe(4);
    expect(nextQuestionNumber([{ done: false, text: 'DOD' }])).toBe(1);
  });

  it('t126: questions and subtasks are two counts', () => {
    const task = taskToBoardTask(parseTaskFile(`---\nid: t101\ntitle: x\nstatus: Todo\n---\n\n${BODY}`));
    expect(task.progress).toEqual({ done: 0, total: 1 });
    expect(task.questions).toEqual({ done: 1, total: 2 });
  });
});

let host: HTMLDivElement;
let root: Root;
let current: Subtask[];

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const START: Subtask[] = [
  { done: true, text: 'Name des Abschnitts?', question: 1, description: 'A: R.1\nB: Q.1' },
  { done: false, text: 'Wo steht der Abschnitt?', question: 2 },
  { done: false, text: 'Es gibt die Abteilung' },
];

function renderEditors() {
  current = START;
  function Harness() {
    const [items, setItems] = useState(START);
    const change = (next: Subtask[]) => { current = next; setItems(next); };
    return h('div', null,
      h('div', { 'data-task-section': 'questions' }, h(SubtaskEditor, { kind: 'questions', subtasks: items, onSubtasksChange: change })),
      h('div', { 'data-task-section': 'subtasks' }, h(SubtaskEditor, { subtasks: items, onSubtasksChange: change })),
    );
  }
  act(() => root.render(h(Harness)));
}

const section = (name: string) => host.querySelector(`[data-task-section="${name}"]`) as HTMLElement;
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });

describe('Questions editor (t101)', () => {
  it('shows only the questions, as "Q.n", with heading and count; the DOD list shows only subtasks', () => {
    renderEditors();
    const questions = section('questions');
    expect(questions.textContent).toContain('Questions');
    expect(questions.textContent).toContain('1/2');
    expect(Array.from(questions.querySelectorAll('[data-question-number]')).map(el => el.textContent)).toEqual(['Q.1', 'Q.2']);
    expect(questions.textContent).not.toContain('Es gibt die Abteilung');
    const subtasks = section('subtasks');
    expect(subtasks.textContent).toContain('0/1');
    expect(subtasks.textContent).not.toContain('Wo steht der Abschnitt?');
    expect(subtasks.querySelector('[data-question-number]')).toBeNull();
  });

  it('removing a question takes only that one off', () => {
    renderEditors();
    const remove = Array.from(section('questions').querySelectorAll('button')).filter(b => /remove/i.test(b.getAttribute('aria-label') ?? ''))[0]!;
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    click(remove);
    expect(current).toHaveLength(3);
    confirm.mockReturnValue(true);
    click(remove);
    expect(current.map(item => item.question ?? item.text)).toEqual([2, 'Es gibt die Abteilung']);
  });
});

describe('open task window (t101)', () => {
  it('R2 A: Questions sit between description and DOD', () => {
    const storage = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => void storage.set(k, v), removeItem: (k: string) => void storage.delete(k) });
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    window.matchMedia = globalThis.matchMedia;
    const task = { id: 't101', title: 'x', checked: false, category: null, element: null, elements: [], tags: [], assignee: null, priority: null, rank: null, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [], frontmatter: { id: 't101', title: 'x', status: 'Todo' } } as unknown as BoardTask;
    useStore.setState({
      projectName: 'beatcut', columns: [{ name: 'Todo', tasks: [task] }] as unknown as Column[], archivedTasks: [],
      drawerTaskId: 't101', drawerData: { frontmatter: { id: 't101', title: 'x', status: 'Todo' }, subtasks: START, body: 'Beschreibung' },
      hasUnsavedDrawerEdits: false, lastSaveError: null,
    } as never);
    act(() => root.render(h(ExtensionRuntimeProvider, null, h(TaskWorkspace))));
    const description = section('description');
    const questions = section('questions');
    const subtasks = section('subtasks');
    expect(questions.textContent).toContain('Q.2');
    expect(description.compareDocumentPosition(questions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(questions.compareDocumentPosition(subtasks) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
