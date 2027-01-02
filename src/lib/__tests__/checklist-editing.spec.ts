/**
 * @file Checklist editing: unnamed rows, double-click, Enter setting, DOD wording
 * @description Pins the t91 rules for the checklist in the task window: an
 * unnamed row keeps its text field so a click goes straight into it; a named
 * row opens for renaming on a double-click (the task title too); Enter in a
 * new row starts the next row only while the setting `ui.checklistEnterAddsRow`
 * is on; `ui.checklistLabel: 'dod'` renames the list to "DOD".
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from '../store';
import { SubtaskItem } from '../../components/SubtaskItem';
import { SubtaskEditor } from '../../components/SubtaskEditor';
import { TaskTitleEditor } from '../../components/TaskTitleEditor';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
  });
  const config = useStore.getState().config;
  useStore.setState({ config: { ...config, ui: { ...config.ui, textEditor: 'plain', checklistLabel: 'subtasks' } } });
  host = document.createElement('div');
  host.setAttribute('data-task-section', 'subtasks');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

function renderItem(text: string, props: Record<string, unknown> = {}) {
  const calls = { change: [] as unknown[][], enter: [] as unknown[][], remove: [] as unknown[][] };
  act(() => root.render(h(SubtaskItem, {
    subtask: { text, done: false },
    index: 0,
    onToggle: () => {},
    onChange: (...a: unknown[]) => calls.change.push(a),
    onRemove: (...a: unknown[]) => calls.remove.push(a),
    onEnterAtEnd: (...a: unknown[]) => calls.enter.push(a),
    onDescriptionChange: () => {},
    onReportChange: () => {},
    ...props,
  } as never)));
  return calls;
}

// 📖 t111 Q.3 A: the rename field is a growing textarea (several lines).
const input = () => host.querySelector('textarea[data-subtask-rename]') as HTMLTextAreaElement | null;
function type(el: HTMLTextAreaElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => { setter.call(el, value); el.dispatchEvent(new Event('input', { bubbles: true })); });
}
const key = (el: Element, k: string) => act(() => { el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); });
const dblclick = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); });

describe('unnamed checklist row', () => {
  it('keeps its text field after leaving it, and a click goes straight in', () => {
    const calls = renderItem('');
    expect(input()).not.toBeNull();
    act(() => { input()!.focus(); });
    act(() => { input()!.blur(); });
    expect(input()).not.toBeNull();
    act(() => { input()!.focus(); });
    type(input()!, 'Criterion');
    key(input()!, 'Enter');
    expect(calls.enter).toEqual([[0, 'Criterion']]);
  });

  it('Enter only keeps the row when the setting is off', () => {
    const calls = renderItem('', { enterAddsRow: false });
    act(() => { input()!.focus(); });
    type(input()!, 'Criterion');
    key(input()!, 'Enter');
    expect(calls.enter).toEqual([]);
    expect(calls.change).toEqual([[0, 'Criterion']]);
  });
});

describe('double-click to rename', () => {
  it('opens a named row for renaming', () => {
    const calls = renderItem('Old name');
    expect(input()).toBeNull();
    const name = [...host.querySelectorAll('span')].find(s => s.textContent === 'Old name')!;
    dblclick(name);
    expect(input()?.value).toBe('Old name');
    type(input()!, 'New name');
    key(input()!, 'Enter');
    expect(calls.change).toEqual([[0, 'New name']]);
    expect(calls.enter).toEqual([]);
  });

  it('opens the task title for renaming', () => {
    const commits: string[] = [];
    act(() => root.render(h(TaskTitleEditor, {
      value: 'Task title', taskKey: 't1', placeholder: 'Title', sizeClass: 'text-[24px]', onCommit: (v: string) => commits.push(v),
    })));
    expect(host.querySelector('textarea')).toBeNull();
    const title = [...host.querySelectorAll('div')].find(d => d.textContent === 'Task title' && d.children.length === 0)!;
    dblclick(title);
    expect(host.querySelector('textarea')?.value).toBe('Task title');
  });
});

describe('checklist wording', () => {
  const renderEditor = () => act(() => root.render(h(SubtaskEditor, {
    subtasks: [{ text: 'A', done: true }, { text: 'B', done: false }],
    onSubtasksChange: () => {},
  })));

  it('says DOD when the setting is dod', () => {
    const config = useStore.getState().config;
    useStore.setState({ config: { ...config, ui: { ...config.ui, checklistLabel: 'dod' } } });
    renderEditor();
    expect(host.querySelector('#kandown-subtasks-heading')?.textContent).toBe('DOD');
    expect(host.textContent).toContain('1/2');
  });

  it('keeps the subtasks wording by default', () => {
    renderEditor();
    expect(host.querySelector('#kandown-subtasks-heading')?.textContent).not.toBe('DOD');
  });
});
