/**
 * @file Questions as cards, comments on DODs and tasks, assignee per DOD (t149)
 * @description
 *  → file format: choice, assignee, comments, follow-up numbers, byte for byte
 *  → question card: single choice, "Other" with its own text, clear, delete with a question back
 *  → comments: author Human, only the own newest one can be edited
 *  → a DOD that is checked shimmers green; old reports stay, new tasks have none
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
import { editLastComment, isEditable, newComment, parseComments, removeLastComment, serializeComments } from '../comments';
import { emptyHistory, recordChange } from '../drawer-history';
import { insertQuestion, parseQuestion, withQuestionAttachment } from '../questions';
import { extractSubtasks, injectSubtasks, parseTaskFile, taskToBoardTask } from '../parser';
import { serializeTaskFile } from '../serializer';
import { SubtaskEditor } from '../../components/SubtaskEditor';
import { TaskComments } from '../../components/TaskComments';
import type { Subtask, TaskComment, TaskFrontmatter } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const BODY = [
  'Beschreibung', '',
  '## Questions', '',
  '- [x] Q.2: Welche Variante?',
  '  [ASSIGNEE] human',
  '  [DESC] Erklärung',
  '  [DESC] A: eins',
  '  [DESC] B: zwei',
  '  [CHOICE] B',
  '  [ANSWER] früherer Text',
  '- [ ] Q.2.1: Und dann?', '',
  '## Subtasks', '',
  '- [x] DOD eins',
  '  [ASSIGNEE] ki',
  '  [DESC] wie geprüft',
  '  [REPORT] alt',
  '  [COMMENT KI 2026-12-28T09:14:00Z] Gebaut.',
  '  [COMMENT] ',
  '  [COMMENT] - Punkt',
  '  [COMMENT Human 2026-12-28T10:02:00Z edited=2026-12-28T10:03:00Z] Zu blass',
].join('\n');

describe('file format', () => {
  it('reads choice, assignee, comments and follow-up numbers and writes them back byte for byte', () => {
    const { subtasks, bodyWithoutSubtasks } = extractSubtasks(BODY);
    expect(subtasks[0]).toMatchObject({ question: 2, choice: 'B', answer: 'früherer Text', assignee: 'human' });
    expect(subtasks[1]).toEqual({ done: false, text: 'Und dann?', question: 2, followUp: 1 });
    expect(subtasks[2]).toMatchObject({ assignee: 'ki', report: 'alt', comments: [
      { author: 'KI', at: '2026-12-28T09:14:00Z', text: 'Gebaut.\n\n- Punkt' },
      { author: 'Human', at: '2026-12-28T10:02:00Z', edited: '2026-12-28T10:03:00Z', text: 'Zu blass' },
    ] });
    expect(bodyWithoutSubtasks).not.toMatch(/\[(COMMENT|CHOICE|ASSIGNEE)/);
    expect(injectSubtasks(bodyWithoutSubtasks, subtasks)).toBe(BODY);
    // 📖 Also when the old lines are still in the body: nothing is doubled.
    expect(injectSubtasks(BODY, subtasks)).toBe(BODY);
  });

  it('comments of the task survive the file, also text that looks like markup', () => {
    const comments: TaskComment[] = [
      { author: 'KI', at: '2026-12-28T09:14:00Z', text: 'a: b\n---\n\n  eingerückt\n[COMMENT KI x] nur Text' },
      { author: 'Human', at: '2026-12-28T09:15:00Z', text: '[ok]' },
    ];
    const file = serializeTaskFile({ id: 't1', title: 'x', status: 'Todo', comments: serializeComments(comments) } as TaskFrontmatter, 'Text');
    const task = parseTaskFile(file);
    expect(parseComments(task.frontmatter.comments)).toEqual(comments);
    expect(task.body.trim()).toBe('Text');
    expect(taskToBoardTask(task).frontmatter).not.toHaveProperty('comments');
  });

  it('splits a question into introduction, options, files and older notes', () => {
    expect(parseQuestion('Intro\nzweite Zeile\nA: eins\nweiter\nB: zwei\nAttachment: a.png, b.png\nKI: Notiz')).toEqual({
      intro: 'Intro\nzweite Zeile', options: [{ letter: 'A', text: 'eins\nweiter' }, { letter: 'B', text: 'zwei' }], attachments: ['a.png', 'b.png'], notes: 'KI: Notiz',
    });
    expect(parseQuestion('Attachment: Bild, neu.png', ['Bild, neu.png']).attachments).toEqual(['Bild, neu.png']);
    const once = withQuestionAttachment({ done: false, text: 'x', question: 1, description: 'A: eins' }, 'a.png');
    expect(once.description).toBe('A: eins\nAttachment: a.png');
    expect(withQuestionAttachment(once, 'a.png')).toBe(once);
  });

  it('a follow-up stands below its question and the earlier follow-ups', () => {
    const q = (question: number, followUp?: number): Subtask => ({ done: false, text: 'x', question, ...(followUp ? { followUp } : {}) });
    const { items } = insertQuestion([q(1), q(2), q(2, 1), q(3)], { done: false, text: 'neu' }, 2);
    expect(items.map(i => [i.question, i.followUp])).toEqual([[1, undefined], [2, undefined], [2, 1], [2, 2], [3, undefined]]);
  });

  it('only the newest comment can be edited, only by its author; time stays, "edited" is noted', () => {
    const own = newComment('Human', ' blas ', new Date('2026-12-28T10:00:00.123Z'));
    expect(own).toEqual({ author: 'Human', at: '2026-12-28T10:00:00Z', text: 'blas' });
    expect(editLastComment([own], 'Human', 'blass', new Date('2026-12-28T10:05:00Z'))).toEqual([{ ...own, text: 'blass', edited: '2026-12-28T10:05:00Z' }]);
    const answered = [own, newComment('KI', 'Erledigt')];
    expect(isEditable(answered, 0, 'Human')).toBe(false);
    expect(isEditable(answered, 1, 'Human')).toBe(false);
    expect(editLastComment(answered, 'Human', 'x')).toBe(answered);
    expect(editLastComment([own], 'Human', '  ')).toEqual([own]);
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

function render(start: Subtask[]) {
  current = start;
  function Harness() {
    const [items, setItems] = useState(start);
    const change = (next: Subtask[]) => { current = next; setItems(next); };
    return h('div', null,
      h('div', { 'data-task-section': 'questions' }, h(SubtaskEditor, { kind: 'questions', subtasks: items, onSubtasksChange: change })),
      h('div', { 'data-task-section': 'subtasks' }, h(SubtaskEditor, { subtasks: items, onSubtasksChange: change })));
  }
  act(() => root.render(h(Harness)));
}
const $ = <T extends Element = HTMLElement>(selector: string) => host.querySelector(selector) as T;
const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });
const type = (el: Element, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const radio = (choice: string) => $(`[data-option="${choice}"] [role="radio"]`);
const other = () => $<HTMLTextAreaElement>('[data-question-other]');

describe('question card', () => {
  const QUESTION: Subtask = { done: false, text: 'Welche Variante?', question: 1, description: 'Intro\nA: eins\nB: zwei' };

  it('has no checkbox; choosing an option answers it, another one replaces the choice, clear opens it again', () => {
    render([QUESTION]);
    expect(Array.from(host.querySelectorAll('[role="radio"]')).map(el => el.textContent)).toEqual(['Aeins', 'Bzwei', '…Other (own answer)']);
    expect($('[data-clear-answer]')).toBeNull();
    click(radio('A'));
    expect(current[0]).toEqual({ ...QUESTION, done: true, choice: 'A' });
    click(radio('B'));
    expect(current[0]).toMatchObject({ done: true, choice: 'B' });
    expect(host.querySelectorAll('[aria-checked="true"]')).toHaveLength(1);
    expect($('[data-task-section="questions"]').textContent).toContain('1/1');
    click($('[data-clear-answer]'));
    expect(current[0]).toEqual(QUESTION);
  });

  it('Other: writable only while chosen, inside its frame; the text stays greyed out for another option', () => {
    render([QUESTION]);
    expect(other()).toBeNull();
    click(radio('other'));
    expect(other().closest('[data-option="other"]')).not.toBeNull();
    type(other(), 'meine Antwort');
    expect(current[0]).toMatchObject({ done: true, choice: 'other', answer: 'meine Antwort' });
    click(radio('A'));
    expect(other().disabled).toBe(true);
    expect(other().value).toBe('meine Antwort');
    expect(other().className).toContain('text-fg-faint');
    click(radio('other'));
    expect(other().disabled).toBe(false);
  });

  it('a question settled before t149 shows its text as Other', () => {
    render([{ ...QUESTION, done: true, answer: 'A, aber kleiner' }]);
    expect(radio('other').getAttribute('aria-checked')).toBe('true');
    expect(other().value).toBe('A, aber kleiner');
  });

  it('delete asks back with the first 50 characters', () => {
    const confirm = vi.fn((_message?: string) => true);
    vi.stubGlobal('confirm', confirm);
    render([{ ...QUESTION, text: `${'x'.repeat(50)}yyy` }]);
    click($('[aria-label="Remove question"]'));
    expect(confirm.mock.calls[0]![0]).toContain(`"${'x'.repeat(50)}..."`);
    expect(current).toEqual([]);
  });

  it('the user adds a question; its text is fixed afterwards', () => {
    render([QUESTION]);
    click(Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('Add question'))!);
    type($('[data-new-question]'), 'Neue Frage?');
    expect(current).toHaveLength(1);
    act(() => { $('[data-new-question]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    expect(current[1]).toEqual({ done: false, text: 'Neue Frage?', question: 2, asked: expect.any(String) });
    expect($('[data-new-question]')).toBeNull();
    expect(host.querySelectorAll('[data-question] textarea')).toHaveLength(0);
  });
});

describe('DOD', () => {
  it('comment as Human, edit it with the pencil, no pencil once the KI has answered', () => {
    render([{ done: true, text: 'Balken' }]);
    type($('[data-comment-field]'), 'Zu blas');
    click($('[data-comment-send]'));
    expect(current[0]!.done).toBe(true);
    expect(current[0]!.comments).toMatchObject([{ author: 'Human', text: 'Zu blas' }]);
    click($('[data-comment-edit]'));
    type($('[data-comment] [data-comment-field]'), 'Zu blass');
    click($('[data-comment] [data-comment-send]'));
    expect(current[0]!.comments).toMatchObject([{ text: 'Zu blass', edited: expect.any(String) }]);
    act(() => root.unmount());
    root = createRoot(host);
    render([{ done: true, text: 'Balken', comments: [...current[0]!.comments!, newComment('KI', 'Kräftiger')] }]);
    expect($('[data-comment-edit]')).toBeNull();
    expect(Array.from(host.querySelectorAll('[data-comment]')).map(el => el.getAttribute('data-comment'))).toEqual(['Human', 'KI']);
  });

  it('green shimmer only when checked; the assignee can be chosen and removed', () => {
    render([{ done: true, text: 'Eins' }, { done: false, text: 'Zwei' }]);
    const frames = Array.from(host.querySelectorAll('[data-task-section="subtasks"] .rounded-\\[9px\\]'));
    expect(frames.map(el => el.className.includes('--success'))).toEqual([true, false]);
    const select = $<HTMLSelectElement>('[data-item-assignee]');
    const pick = (value: string) => act(() => { select.value = value; select.dispatchEvent(new Event('change', { bubbles: true })); });
    pick('human');
    expect(current[0]!.assignee).toBe('human');
    pick('');
    expect(current[0]!.assignee).toBeUndefined();
  });
});

describe('DOD without description (second round)', () => {
  const pin = () => act(() => { $('[data-task-section="subtasks"] .group').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });

  it('has no description field and no chevron; old texts stay readable, not editable', () => {
    render([{ done: false, text: 'Neu' }]);
    pin();
    expect($('[data-subtask-detail]')).toBeNull();
    expect($('[data-subtask-chevron]')).toBeNull();
    expect(host.textContent).not.toContain('Description');
    act(() => root.unmount());
    root = createRoot(host);
    render([{ done: true, text: 'Alt', description: 'Wie geprüft', report: 'Damals ok' }]);
    pin();
    expect($('[data-subtask-chevron]')).not.toBeNull();
    expect($('[data-subtask-detail]').textContent).toBe('DescriptionWie geprüftReportDamals ok');
    expect($('[data-subtask-detail]').querySelector('textarea, [data-editor-stub]')).toBeNull();
  });

  it('deleting asks back with the first 50 characters; an unnamed row goes at once', () => {
    const confirm = vi.fn((_message?: string) => false);
    vi.stubGlobal('confirm', confirm);
    render([{ done: false, text: 'y'.repeat(60) }, { done: false, text: '' }]);
    const remove = () => Array.from(host.querySelectorAll('[aria-label="Remove subtask"]'));
    click(remove()[0]!);
    expect(confirm.mock.calls[0]![0]).toBe(`Really delete this subtask?\n\n"${'y'.repeat(50)}..."`);
    expect(current).toHaveLength(2);
    click(remove()[1]!);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(current).toHaveLength(1);
    confirm.mockReturnValue(true);
    click(remove()[0]!);
    expect(current).toEqual([]);
  });

  it('Backspace on an emptied name asks too; "no" keeps the name', () => {
    vi.stubGlobal('confirm', () => false);
    render([{ done: false, text: 'Name' }]);
    click($('[aria-label="Rename subtask"]'));
    type($('[data-subtask-rename]'), '');
    act(() => { $('[data-subtask-rename]').dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true })); });
    expect(current).toEqual([{ done: false, text: 'Name' }]);
    expect($('[data-subtask-name]').textContent).toBe('Name');
  });
});

describe('deleting and Cmd+Z (third round)', () => {
  const at = '2026-12-28T09:14:00Z';
  const human = (text: string): TaskComment => ({ author: 'Human', at, text });

  it('after deleting a DOD no field has the focus, so Cmd+Z reaches the window and not the typing in a field', () => {
    vi.stubGlobal('confirm', () => true);
    render([{ done: false, text: 'eins' }, { done: false, text: 'zwei' }, { done: false, text: 'drei' }]);
    click(host.querySelectorAll('[aria-label="Remove subtask"]')[1]!);
    expect(current.map(s => s.text)).toEqual(['eins', 'drei']);
    expect($('[data-subtask-rename]')).toBeNull();
    expect(document.activeElement?.closest('[data-kd-native-undo]') ?? null).toBeNull();
  });

  it('the own newest comment has a delete button that asks back; then the own one before it has it', () => {
    const confirm = vi.fn((_message?: string) => false);
    vi.stubGlobal('confirm', confirm);
    render([{ done: false, text: 'Punkt', comments: [human('eins'), human('zwei\nZeilen')] }]);
    expect(host.querySelectorAll('[data-comment-remove]')).toHaveLength(1);
    click($('[data-comment-remove]'));
    expect(confirm.mock.calls[0]![0]).toBe('Really delete this comment?\n\n"zwei Zeilen"');
    expect(current[0]!.comments).toHaveLength(2);
    confirm.mockReturnValue(true);
    click($('[data-comment-remove]'));
    expect(current[0]!.comments).toEqual([human('eins')]);
    click($('[data-comment-remove]'));
    expect(current[0]!.comments).toEqual([]);
  });

  it('comments of the KI, and own ones with an answer below, have no delete button', () => {
    render([{ done: false, text: 'Punkt', comments: [human('eins'), { author: 'KI', at, text: 'Antwort' }] }]);
    expect($('[data-comment-remove]')).toBeNull();
    const answered = [human('eins'), { author: 'KI', at, text: 'Antwort' }];
    expect(removeLastComment(answered, 'Human')).toBe(answered);
  });

  it('a sent and at once deleted comment of the task are two undo steps', () => {
    const state = (comments: string) => ({ frontmatter: { comments } });
    let history = recordChange(emptyHistory<ReturnType<typeof state>>(), state(''), state('a'), 1000);
    history = recordChange(history, state('a'), state(''), 1100);
    expect(history.past).toEqual([state(''), state('a')]);
  });
});

describe('comments of the task', () => {
  const show = (frontmatter: Partial<TaskFrontmatter>, onChange = vi.fn()) => {
    act(() => root.render(h(TaskComments, { frontmatter: { id: 't1', title: 'x', status: 'Todo', ...frontmatter } as TaskFrontmatter, readOnly: false, onChange })));
    return onChange;
  };

  it('a task without a report has no report field; a new comment goes below the others', () => {
    const onChange = show({ comments: '[COMMENT KI 2026-12-28T09:14:00Z] Gebaut.' });
    expect($('[data-task-report]')).toBeNull();
    type($('[data-comment-field]'), 'Danke');
    click($('[data-comment-send]'));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]![0]).toBe('comments');
    expect(parseComments(onChange.mock.calls[0]![1]).map(c => [c.author, c.text])).toEqual([['KI', 'Gebaut.'], ['Human', 'Danke']]);
  });

  it('a report of an older task stays above the comments', () => {
    show({ report: 'Alter Bericht' });
    expect($('[data-task-report]').textContent).toContain('Alter Bericht');
  });
});
