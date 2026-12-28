/**
 * @file A comment being written is not lost (t153)
 * @description
 *  → Enter saves, Shift+Enter does not, Esc drops the text and keeps the task open
 *  → every way out of the task writes the comments exactly once, blanks never
 *  → a refused save keeps the task open; renamed and deleted DODs keep drafts apart
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../components/ui/BlockNoteMarkdownEditor', () => ({
  BlockNoteMarkdownEditor: () => h('div', { 'data-editor-stub': true }),
}));

import { initI18n } from '../i18n';
import { useStore } from '../store';
import { TaskWorkspace } from '../../components/TaskWorkspace';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import { rekeyCommentDrafts, setNewDraft, subtaskDraftKeys, taskDraftKey, useCommentDrafts } from '../comment-drafts';
import { parseComments } from '../comments';
import { extractSubtasks, parseTaskFile } from '../parser';
import { useMinimizedTasks } from '../minimized-tasks';
import type { Column } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const file = (id: string) => [
  '---', `id: ${id}`, `title: Task ${id}`, 'status: Todo',
  'comments: |', '  [COMMENT Human 2026-12-28T11:00:00Z] alt', '---', '',
  '## Subtasks', '', '- [ ] eins', '- [ ] zwei', '',
].join('\n');

let files: Record<string, string>;
let writes: string[];
let refuse: number;
let host: HTMLDivElement;
let root: Root;

beforeEach(async () => {
  files = { t1: file('t1'), t2: file('t2') };
  writes = [];
  refuse = 0;
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, String(value)),
    removeItem: (key: string) => void storage.delete(key),
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  window.matchMedia = globalThis.matchMedia;
  vi.stubGlobal('confirm', vi.fn(() => false));
  (window as unknown as { __KANDOWN_ROOT__: string }).__KANDOWN_ROOT__ = '/x';
  vi.stubGlobal('fetch', vi.fn(async (url: string, options?: RequestInit) => {
    const id = /\/api\/tasks\/([^/?]+)(\/archive)?$/.exec(String(url))?.[1];
    if (!id) return new Response('[]', { status: 200 });
    if (options?.method === 'PUT' || options?.method === 'POST') {
      if (refuse) return new Response(JSON.stringify({ currentContent: files[id] }), { status: refuse });
      files[id] = String(options.body);
      writes.push(id);
      return new Response('{}', { status: 200 });
    }
    return new Response(files[id], { status: 200 });
  }));
  useCommentDrafts.setState({ drafts: {} });
  useMinimizedTasks.setState({ project: null, ids: [], keepOnClose: null, switchTo: null });
  useStore.setState({
    columns: [{ name: 'Todo', tasks: [] }] as unknown as Column[],
    reloadBoard: async () => {},
    drawerRecoveryData: new Map(),
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => { await useStore.getState().openDrawer('t1'); });
  act(() => root.render(h(ExtensionRuntimeProvider, null, h(TaskWorkspace))));
});

afterEach(async () => {
  await act(async () => { root.unmount(); });
  useStore.getState().closeDrawer();
  host.remove();
  vi.unstubAllGlobals();
});

const fields = () => Array.from(host.querySelectorAll<HTMLTextAreaElement>('[data-comment-field]'));
/** Fields in the page: DOD eins, DOD zwei, task. */
const field = (index: number) => fields()[index]!;
const type = (el: HTMLTextAreaElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const press = (el: HTMLElement, key: string, init: KeyboardEventInit = {}) => {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  act(() => { el.dispatchEvent(event); });
  return event;
};
const settle = (ms = 0) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
const button = (label: string) => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim().startsWith(label))!;
const click = async (label: string) => {
  expect(button(label), label).toBeTruthy();
  await act(async () => { button(label).click(); });
  await settle(30);
};
const saved = (id = 't1') => {
  const task = parseTaskFile(files[id]!);
  return {
    task: parseComments(task.frontmatter.comments).map(c => c.text),
    dods: extractSubtasks(task.body).subtasks.map(s => (s.comments ?? []).map(c => c.text)),
  };
};
const openId = () => useStore.getState().drawerTaskId;

describe('keys in the comment field', () => {
  it('Enter saves once and empties the field; Shift+Enter, blanks and composing do not save', async () => {
    type(field(1), 'Hallo');
    expect(press(field(1), 'Enter', { shiftKey: true }).defaultPrevented).toBe(false);
    press(field(1), 'Enter', { isComposing: true });
    expect(field(1).value).toBe('Hallo');
    press(field(1), 'Enter');
    press(field(1), 'Enter');
    expect(field(1).value).toBe('');
    type(field(0), '  \n ');
    press(field(0), 'Enter');
    await settle(200);
    expect(saved()).toEqual({ task: ['alt'], dods: [[], ['Hallo']] });
    await click('OK');
    expect(saved()).toEqual({ task: ['alt'], dods: [[], ['Hallo']] });
  });

  it('Esc drops the text, the task stays open, and the text is gone after opening again', async () => {
    type(field(0), 'weg');
    press(field(0), 'Escape');
    expect(field(0).value).toBe('');
    expect(openId()).toBe('t1');
    await click('OK');
    expect(openId()).toBeNull();
    await act(async () => { await useStore.getState().openDrawer('t1'); });
    expect(fields().map(f => f.value)).toEqual(['', '', '']);
    expect(saved()).toEqual({ task: ['alt'], dods: [[], []] });
  });

  it('pencil: Esc brings the old text back, Enter saves, leaving saves', async () => {
    const pencil = () => act(() => host.querySelector<HTMLElement>('[data-comment-edit]')!.click());
    pencil();
    type(field(2), 'neu');
    press(field(2), 'Escape');
    expect(host.querySelector('[data-comment]')!.textContent).toContain('alt');
    expect(openId()).toBe('t1');
    pencil();
    expect(field(2).value).toBe('alt');
    type(field(2), 'neu');
    press(field(2), 'Enter');
    pencil();
    type(field(2), 'noch neuer');
    await click('OK');
    expect(saved().task).toEqual(['noch neuer']);
  });
});

describe('leaving the task', () => {
  const write = () => {
    type(field(0), 'an eins');
    type(field(1), 'an zwei');
    type(field(2), 'am Ticket');
  };
  const all = { task: ['alt', 'am Ticket'], dods: [['an eins'], ['an zwei']] };
  const ways: [string, () => Promise<void>][] = [
    ['OK', () => click('OK')],
    ['Minimize', () => click('Minimize')],
    ['Back', () => click('Back')],
    ['Esc outside the field', async () => { press(document.body, 'Escape'); await settle(30); }],
    ['another task', async () => { await act(async () => { await useStore.getState().openDrawer('t2'); }); }],
    ['task switch of the view', async () => { await act(async () => { await useMinimizedTasks.getState().switchTo!('t2'); }); }],
    ['another page', async () => { act(() => useStore.getState().setCurrentPage('settings')); await settle(30); }],
    ['archive', async () => { await act(async () => { await useStore.getState().archiveTask('t1'); }); }],
    ['bulk archive', async () => { await act(async () => { await useStore.getState().bulkArchiveTasks(['t1']); }); }],
  ];
  it.each(ways)('%s saves all three comments once', async (_name, leave) => {
    write();
    await leave();
    expect(openId()).not.toBe('t1');
    expect(saved()).toEqual(all);
    expect(saved('t2')).toEqual({ task: ['alt'], dods: [[], []] });
    expect(globalThis.confirm).not.toHaveBeenCalled();
    await act(async () => { await useStore.getState().openDrawer('t1'); });
    expect(fields().map(f => f.value)).toEqual(['', '', '']);
    await click('OK');
    expect(saved()).toEqual(all);
  });

  it('closing the tab: the write has started when the event returns', async () => {
    write();
    act(() => { void useStore.getState().saveCommentDrafts(); });
    const put = vi.mocked(fetch).mock.calls.find(([, options]) => options?.method === 'PUT');
    expect(String(put?.[1]?.body)).toContain('an zwei');
    await settle(30);
  });

  it('a running autosave and the save on leaving do not collide', async () => {
    type(field(0), 'erster');
    press(field(0), 'Enter');
    await settle(149);
    write();
    await act(async () => { await useStore.getState().openDrawer('t2'); });
    await settle(200);
    expect(saved().dods).toEqual([['erster', 'an eins'], ['an zwei']]);
    expect(useStore.getState().showConflictModal).toBe(false);
  });

  it('refused as a conflict: the task stays open with the comments', async () => {
    write();
    refuse = 409;
    await act(async () => { await useStore.getState().openDrawer('t2'); });
    expect(openId()).toBe('t1');
    expect(useStore.getState().showConflictModal).toBe(true);
    expect(host.textContent).toContain('an zwei');
    refuse = 0;
  });

  it('blank fields write nothing', async () => {
    type(field(0), '   ');
    await act(async () => { await useStore.getState().openDrawer('t2'); });
    expect(writes).toEqual([]);
  });
});

describe('drafts and DOD names', () => {
  it('follow a renamed DOD, go with a deleted one, and equal names stay apart', () => {
    const row = (text: string) => ({ done: false, text });
    const before = [row('a'), row('a'), row('b')];
    const [a0, a1, b] = subtaskDraftKeys('t1', before) as string[];
    setNewDraft(a0!, 'eins');
    setNewDraft(a1!, 'zwei');
    setNewDraft(b!, 'drei');
    setNewDraft(taskDraftKey('t1'), 'Ticket');
    rekeyCommentDrafts('t1', before, [null, row('a'), row('c')]);
    const text = (key: string | null) => useCommentDrafts.getState().drafts[key!]?.text;
    expect(subtaskDraftKeys('t1', [row('a'), row('c')]).map(text)).toEqual(['zwei', 'drei']);
    expect(text(taskDraftKey('t1'))).toBe('Ticket');
    expect(Object.keys(useCommentDrafts.getState().drafts)).toHaveLength(3);
  });
});
