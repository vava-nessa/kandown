/**
 * @file Subtasks, DODs and questions: wrapping names, answer field, no scrolling (t111)
 * @description
 *  → the name of a subtask / DOD / question wraps instead of being cut off
 *  → the answer to a question is stored in `[ANSWER]` lines (the card: questions-comments-t149.spec.ts)
 *  → opening or closing a row keeps the task window's scroll position, until the user scrolls
 *  → Q.2 B: while scrolling with wheel/trackpad, hovering opens nothing until the mouse moves
 *  → Q.3 A: the rename field has several lines and grows; Enter keeps the name
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../components/ui/BlockNoteMarkdownEditor', () => ({
  BlockNoteMarkdownEditor: ({ value, onChange }: { value: string; onChange?: (v: string) => void }) =>
    h('textarea', { 'data-editor-stub': true, value, onChange: (e: { target: { value: string } }) => onChange?.(e.target.value) }),
}));

import { initI18n } from '../i18n';
import { extractSubtasks, injectSubtasks } from '../parser';
import { holdScroll } from '../keep-scroll';
import { hoverOpenAllowed, resetHoverScrollGuard } from '../hover-scroll-guard';
import { SubtaskEditor } from '../../components/SubtaskEditor';
import type { Subtask } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const BODY = [
  'Beschreibung',
  '',
  '## Questions',
  '',
  '- [ ] Q.1: Welche Variante?',
  '  [DESC] A: eins',
  '  [DESC] B: zwei',
  '  [ANSWER] B, weil kürzer',
  '  [ANSWER] und schneller',
  '- [ ] Q.2: Ohne Antwort?',
  '  [DESC] A: ja',
  '',
  '## Subtasks',
  '',
  '- [ ] DOD eins',
  '  [DESC] wie geprüft',
  '',
].join('\n');

describe('file format of the answer (t111)', () => {
  it('reads [ANSWER] lines as the answer of the question above', () => {
    const { subtasks, bodyWithoutSubtasks } = extractSubtasks(BODY);
    expect(subtasks).toEqual([
      { done: false, text: 'Welche Variante?', question: 1, description: 'A: eins\nB: zwei', answer: 'B, weil kürzer\nund schneller' },
      { done: false, text: 'Ohne Antwort?', question: 2, description: 'A: ja' },
      { done: false, text: 'DOD eins', description: 'wie geprüft' },
    ]);
    expect(bodyWithoutSubtasks).not.toContain('[ANSWER]');
  });

  it('writes it back byte for byte, the answer right after the description', () => {
    const { subtasks, bodyWithoutSubtasks } = extractSubtasks(BODY);
    expect(injectSubtasks(bodyWithoutSubtasks, subtasks)).toBe(BODY.trimEnd());
  });

  it('a new answer is written below the description', () => {
    const { subtasks, bodyWithoutSubtasks } = extractSubtasks(BODY);
    const next = subtasks.map(item => (item.question === 2 ? { ...item, answer: 'Ja.' } : item));
    expect(injectSubtasks(bodyWithoutSubtasks, next)).toContain('- [ ] Q.2: Ohne Antwort?\n  [DESC] A: ja\n  [ANSWER] Ja.');
  });
});

let host: HTMLDivElement;
let root: Root;
let current: Subtask[];

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  resetHoverScrollGuard();
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

const LONG = 'Ein sehr langer Name, der in einem schmalen Fenster nicht in eine Zeile passt und deshalb umbrechen muss';
const START: Subtask[] = [
  { done: false, text: LONG, question: 1, description: 'A: eins', answer: 'B' },
  { done: false, text: LONG },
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
const openRow = (name: string) => {
  const row = section(name).querySelector('.group')!.parentElement!;
  act(() => { row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
  return row;
};

describe('wrapping names (t111)', () => {
  it('question and subtask names wrap instead of being cut off', () => {
    renderEditors();
    for (const [name, selector] of [['questions', '[data-question-text]'], ['subtasks', '[data-subtask-name]']] as const) {
      const label = section(name).querySelector(selector)!;
      expect(label.textContent).toBe(LONG);
      expect(label.className).not.toContain('truncate');
      expect(label.className).toContain('whitespace-normal');
      expect(label.className).toContain('break-words');
      // 📖 The row grows downward; the buttons stay on the first line.
      expect(label.parentElement!.className).toContain('items-start');
      expect(label.parentElement!.className).not.toContain('items-center');
    }
  });
});

describe('no scrolling when a row opens or closes (t111)', () => {
  it('the editors of a freshly opened row cannot move the task window', () => {
    vi.useFakeTimers();
    renderEditors();
    const scroller = host.firstElementChild as HTMLElement;
    scroller.style.overflowY = 'auto';
    Object.defineProperty(scroller, 'scrollHeight', { value: 2000, configurable: true });
    Object.defineProperty(scroller, 'clientHeight', { value: 500, configurable: true });
    scroller.scrollTop = 100;
    openRow('subtasks');
    scroller.scrollTop = 160;
    scroller.dispatchEvent(new Event('scroll'));
    expect(scroller.scrollTop).toBe(100);
  });

  it('the hold ends at once when the user scrolls (wheel, trackpad, keys)', () => {
    vi.useFakeTimers();
    for (const input of [new WheelEvent('wheel', { bubbles: true }), new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }), new Event('touchmove', { bubbles: true })]) {
      const box = document.createElement('div');
      document.body.appendChild(box);
      box.scrollTop = 0;
      const stop = holdScroll(box, 600, { releaseOnUserInput: true });
      box.dispatchEvent(input);
      box.scrollTop = 80;
      box.dispatchEvent(new Event('scroll'));
      expect(box.scrollTop).toBe(80);
      stop();
      box.remove();
    }
  });

  it('without user input it still ends after the given time', () => {
    vi.useFakeTimers();
    const box = document.createElement('div');
    box.scrollTop = 0;
    holdScroll(box, 600, { releaseOnUserInput: true });
    box.scrollTop = 30;
    box.dispatchEvent(new Event('scroll'));
    expect(box.scrollTop).toBe(0);
    vi.advanceTimersByTime(700);
    box.scrollTop = 30;
    box.dispatchEvent(new Event('scroll'));
    expect(box.scrollTop).toBe(30);
  });
});

describe('no hover-open while scrolling (t111 Q.2 B)', () => {
  const rowOf = (name: string) => section(name).querySelector('.group')!.parentElement!;
  const enter = (row: Element) => act(() => {
    row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }));
  });
  const move = (row: Element, x: number, y: number) => act(() => {
    row.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, screenX: x, screenY: y }));
  });
  const wheel = () => act(() => { host.dispatchEvent(new WheelEvent('wheel', { bubbles: true })); });

  it('without scrolling, hovering opens a row as before', () => {
    renderEditors();
    const row = rowOf('subtasks');
    enter(row);
    expect(row.getAttribute('data-subtask-open')).toBe('hover');
  });

  it('after a wheel event a row the list slides under does not open', () => {
    renderEditors();
    move(document.body, 100, 100);
    wheel();
    const row = rowOf('subtasks');
    enter(row);
    expect(row.getAttribute('data-subtask-open')).toBeNull();
    // 📖 Mouse events the browser sends after scrolling keep the screen position.
    move(row, 100, 100);
    expect(row.getAttribute('data-subtask-open')).toBeNull();
    expect(hoverOpenAllowed()).toBe(false);
  });

  it('the first real mouse movement opens the row under the pointer again', () => {
    renderEditors();
    move(document.body, 100, 100);
    wheel();
    const row = rowOf('subtasks');
    enter(row);
    move(row, 103, 101);
    expect(hoverOpenAllowed()).toBe(true);
    expect(row.getAttribute('data-subtask-open')).toBe('hover');
  });

  it('a click still opens (pins) a row while scrolling', () => {
    renderEditors();
    move(document.body, 100, 100);
    wheel();
    const row = rowOf('subtasks');
    act(() => { row.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); });
    expect(row.getAttribute('data-subtask-open')).toBe('pinned');
  });
});

describe('rename field with several lines (t111 Q.3 A)', () => {
  const field = () => section('subtasks').querySelector('textarea[data-subtask-rename]') as HTMLTextAreaElement | null;
  const startRename = () => {
    const pencil = Array.from(section('subtasks').querySelectorAll('button')).find(b => /rename/i.test(b.getAttribute('aria-label') ?? ''))!;
    act(() => { pencil.click(); });
  };
  const typeInto = (el: HTMLTextAreaElement, value: string) => act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });

  it('the pencil opens a textarea (not a one-line input) with the whole name, wrapping', () => {
    renderEditors();
    startRename();
    const el = field()!;
    expect(el).not.toBeNull();
    expect(section('subtasks').querySelector('input[type="text"]')).toBeNull();
    expect(el.value).toBe(LONG);
    expect(el.className).toContain('whitespace-pre-wrap');
    expect(el.className).toContain('resize-none');
  });

  it('grows with the text: its height follows the text height', () => {
    renderEditors();
    startRename();
    const el = field()!;
    Object.defineProperty(el, 'scrollHeight', { value: 64, configurable: true });
    Object.defineProperty(el, 'offsetHeight', { value: 26, configurable: true });
    Object.defineProperty(el, 'clientHeight', { value: 24, configurable: true });
    typeInto(el, `${LONG} und noch mehr`);
    expect(el.style.height).toBe('66px');
  });

  it('Enter keeps the name; a pasted line break never gets into the name', () => {
    renderEditors();
    startRename();
    const el = field()!;
    typeInto(el, 'Erste Zeile\nzweite Zeile');
    expect(el.value).toBe('Erste Zeile zweite Zeile');
    act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); });
    expect(field()).toBeNull();
    expect(current[1]!.text).toBe('Erste Zeile zweite Zeile');
  });
});
