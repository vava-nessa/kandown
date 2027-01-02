/**
 * @file Maximize, Restore and Open in new tab in the open task (t110)
 * @description
 *  → Top row: Back, Minimize, Maximize, Open in new tab; about 25 % smaller
 *    buttons (33 px instead of 44 px high, less padding, 16 px icons).
 *  → Maximize hides the board column on the left (both sidebar modes) and the
 *    filter row on top; the minimized bar stays. The button then reads
 *    "Restore" and brings column and filters back.
 *  → Switching tasks keeps the mode; closing the task ends it.
 *  → Open in new tab opens the task URL (as "Copy URL") in a new tab, where
 *    the task starts maximized (`maximized=1`, removed from the address at start).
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
import { MinimizedTaskBar } from '../../components/MinimizedTaskBar';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import { useMinimizedTasks } from '../minimized-tasks';
import { filterRowVisible, useTaskMaximized } from '../task-maximized';
import type { BoardTask, Column } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const task = (id: string, title = `Task ${id}`): BoardTask => ({
  id, title, checked: false, category: null, element: null, tags: [], assignee: null,
  priority: null, rank: null, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [],
  frontmatter: { id, title, status: 'Backlog' },
} as unknown as BoardTask);

const columns = [
  { name: 'Backlog', tasks: [task('t1', 'Erstes'), task('t2', 'Zweites')] },
  { name: 'Done', tasks: [task('t4', 'Viertes')] },
] as unknown as Column[];

let host: HTMLDivElement;
let root: Root;
let storage: Map<string, string>;

beforeEach(() => {
  storage = new Map();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, String(value)),
    removeItem: (key: string) => void storage.delete(key),
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  window.matchMedia = globalThis.matchMedia;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  useMinimizedTasks.setState({ project: null, ids: [], keepOnClose: null, switchTo: null });
  useTaskMaximized.setState({ maximized: false });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function openTask(id: string, sidebar: 'column' | 'all' = 'all') {
  const state = useStore.getState();
  useStore.setState({
    projectName: 'beatcut',
    columns,
    archivedTasks: [],
    drawerTaskId: id,
    drawerData: { frontmatter: { id, title: columns.flatMap(c => c.tasks).find(t => t.id === id)!.title, status: 'Backlog' }, subtasks: [], body: '' },
    hasUnsavedDrawerEdits: false,
    lastSaveError: null,
    config: { ...state.config, ui: { ...state.config.ui, taskSidebar: sidebar } },
  } as never);
}

const render = () => act(() => root.render(h(ExtensionRuntimeProvider, null, h('div', null, h(TaskWorkspace), h(MinimizedTaskBar)))));
const topRow = () => host.querySelector('[data-task-top-row]') as HTMLElement;
const button = (label: string) => Array.from(topRow().querySelectorAll('button')).find(b => b.textContent?.trim() === label);
const leftSide = () => host.querySelector('aside');

describe('top row', () => {
  it('shows Back, Minimize, Maximize and Open in new tab, in this order', () => {
    openTask('t1');
    render();
    const labels = Array.from(topRow().querySelectorAll('button')).map(b => b.textContent?.trim());
    expect(labels).toEqual(['Back', 'Minimize', 'Maximize', 'Open in new tab']);
  });

  it('makes all top-row buttons about 25 % smaller (33 px high, less padding, 16 px icons)', () => {
    openTask('t1');
    render();
    for (const b of Array.from(topRow().querySelectorAll('button'))) {
      const classes = b.className.split(/\s+/);
      expect(classes).toContain('h-[33px]');
      expect(classes).not.toContain('h-11');
      expect(classes).toContain('px-3');
      expect(classes).not.toContain('px-4');
      expect(classes).toContain('text-[13px]');
      expect(b.querySelector('svg')!.getAttribute('width')).toBe('16');
    }
  });
});

describe('maximize and restore', () => {
  it.each(['all', 'column'] as const)('hides the left side (%s mode) and turns into Restore; Restore brings it back', async (mode) => {
    openTask('t1', mode);
    render();
    expect(leftSide()).not.toBeNull();
    await act(async () => { button('Maximize')!.click(); });
    expect(leftSide()).toBeNull();
    expect(button('Maximize')).toBeUndefined();
    expect(button('Restore')).toBeDefined();
    // 📖 The task itself is still there, now on the whole width.
    expect(host.querySelector('main[data-task-tinted]')).not.toBeNull();
    await act(async () => { button('Restore')!.click(); });
    expect(leftSide()).not.toBeNull();
    expect(button('Maximize')).toBeDefined();
  });

  it('hides the filter row only while an open task is maximized', () => {
    expect(filterRowVisible(false, true, true)).toBe(false);
    expect(filterRowVisible(false, true, false)).toBe(true);
    expect(filterRowVisible(false, false, true)).toBe(true);
    expect(filterRowVisible(true, true, false)).toBe(false);
  });

  it('App uses this rule for the filter row', async () => {
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    expect(app).toMatch(/filterRowVisible\(showArchives, Boolean\(drawerTaskId && drawerData\), taskMaximized\) && <CategoryFilterRow \/>/);
  });

  it.each([false, true])('keeps the minimized bar (bar with entries: %s)', async (withEntries) => {
    // 📖 The bar reads its entries per project from localStorage.
    if (withEntries) storage.set('kandown:minimized:beatcut', JSON.stringify(['t2']));
    openTask('t1');
    render();
    await act(async () => { button('Maximize')!.click(); });
    expect(useTaskMaximized.getState().maximized).toBe(true);
    expect(document.querySelector('[data-minimized-bar]') !== null).toBe(withEntries);
    if (withEntries) expect(document.querySelector('[data-minimized-task="t2"]')).not.toBeNull();
  });

  it('keeps the mode when switching to another task, ends it when the task closes', async () => {
    openTask('t1');
    render();
    await act(async () => { button('Maximize')!.click(); });
    act(() => openTask('t2'));
    expect(useTaskMaximized.getState().maximized).toBe(true);
    expect(button('Restore')).toBeDefined();
    expect(leftSide()).toBeNull();
    // 📖 Closed: the view goes away (App renders the board instead).
    act(() => root.render(h('div')));
    expect(useTaskMaximized.getState().maximized).toBe(false);
  });
});

describe('open in new tab', () => {
  it('opens the task URL (as Copy URL) in a new tab, with maximized=1', async () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    window.open = open as never;
    openTask('t2');
    render();
    await act(async () => { button('Open in new tab')!.click(); });
    expect(open).toHaveBeenCalledTimes(1);
    const [url, target, features] = open.mock.calls[0];
    expect(url).toBe(new URL('/2?p=beatcut&maximized=1', window.location.origin).toString());
    expect(target).toBe('_blank');
    expect(features).toContain('noopener');
  });

  it('a page opened with maximized=1 starts maximized and removes the parameter from the address', async () => {
    window.history.replaceState({}, '', '/2?p=beatcut&maximized=1');
    vi.resetModules();
    const fresh = await import('../task-maximized');
    expect(fresh.useTaskMaximized.getState().maximized).toBe(true);
    // 📖 Reload and "Copy URL" show the normal size again (Q.2 A).
    expect(`${window.location.pathname}${window.location.search}`).toBe('/2?p=beatcut');
    expect(fresh.takeMaximizedFromLocation()).toBe(false);
    window.history.replaceState({}, '', '/');
  });

  it('a page opened without the parameter starts in the normal size', async () => {
    window.history.replaceState({}, '', '/2?p=beatcut');
    vi.resetModules();
    const fresh = await import('../task-maximized');
    expect(fresh.useTaskMaximized.getState().maximized).toBe(false);
    expect(`${window.location.pathname}${window.location.search}`).toBe('/2?p=beatcut');
    window.history.replaceState({}, '', '/');
  });
});
