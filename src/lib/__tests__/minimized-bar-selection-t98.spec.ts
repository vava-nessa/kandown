/**
 * @file Selection and context menu in the bar of minimized tasks (t98)
 * @description
 *  → Cmd/Ctrl+click on an entry toggles it in the board's multi-selection
 *    (as on a card) and opens nothing; a plain click clears the selection and
 *    opens (as on a card).
 *  → A selected entry has the strong green frame of a selected card; the open
 *    entry keeps the thin one.
 *  → Right click on an entry opens the same menu as on a card. With a
 *    selection that contains the entry, each action applies to all selected
 *    tasks, from the bar and the columns alike; otherwise only to the entry.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { useStore } from '../store';
import { storageKey, useMinimizedTasks } from '../minimized-tasks';
import { Card } from '../../components/Card';
import { MinimizedTaskBar } from '../../components/MinimizedTaskBar';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import type { BoardTask, Column } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const task = (id: string): BoardTask => ({
  id, title: `Task ${id}`, checked: false, category: null, element: null, tags: [], assignee: null,
  priority: null, rank: null, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [],
  frontmatter: { id, title: `Task ${id}`, status: 'Backlog' },
} as unknown as BoardTask);

const columns = [
  { name: 'Backlog', tasks: [task('t1'), task('t2')] },
  { name: 'Review', tasks: [task('t3'), task('t4')] },
] as unknown as Column[];

let host: HTMLDivElement;
let root: Root;
let storage: Map<string, string>;
const openDrawer = vi.fn(async () => {});
const cloneSpy = vi.fn(async () => {});
const rankSpy = vi.fn(async () => {});

beforeEach(() => {
  storage = new Map([[storageKey('beatcut'), JSON.stringify(['t3', 't4'])]]);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, String(value)),
    removeItem: (key: string) => void storage.delete(key),
  });
  openDrawer.mockClear();
  cloneSpy.mockClear();
  rankSpy.mockClear();
  useMinimizedTasks.setState({ project: null, ids: [], keepOnClose: null, switchTo: null });
  useStore.setState({
    projectName: 'beatcut', columns, archivedTasks: [], drawerTaskId: null, drawerData: null,
    selectedTaskIds: [], hoverTaskId: null, draggingTaskId: null,
    openDrawer, cloneTasks: cloneSpy, rankTasksToEdge: rankSpy,
  } as never);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  // 📖 A card of a column (t2) and the bar (t3, t4): one shared selection.
  act(() => root.render(h(ExtensionRuntimeProvider, null, h('div', null,
    h(Card, { task: task('t2'), density: 'comfortable', columnName: 'Backlog', rangeIds: ['t1', 't2'] } as never),
    h(MinimizedTaskBar),
  ))));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const entry = (id: string) => host.querySelector(`[data-minimized-task="${id}"]`) as HTMLElement;
const openButton = (id: string) => entry(id).querySelector('button') as HTMLElement;
const card = (id: string) => host.querySelector(`[data-task-id="${id}"]`) as HTMLElement;
const menu = () => document.querySelector('[data-card-context-menu]') as HTMLElement | null;
const items = () => Array.from(menu()?.querySelectorAll('[role="menuitem"]') ?? []) as HTMLElement[];
const click = (el: Element, init: MouseEventInit = {}) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })); });
const rightClick = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 60 })); });
const selection = () => useStore.getState().selectedTaskIds;

describe('selection in the bar (t98)', () => {
  it('Cmd+click toggles the entry in the selection, with the strong frame, and opens nothing', () => {
    click(openButton('t3'), { metaKey: true });
    expect(selection()).toEqual(['t3']);
    expect(entry('t3').dataset.minimizedSelected).toBe('');
    expect(entry('t3').className).toContain('ring-2');
    expect(entry('t4').className).not.toContain('ring-2');
    expect(openDrawer).not.toHaveBeenCalled();
    click(openButton('t3'), { metaKey: true });
    expect(selection()).toEqual([]);
    expect(entry('t3').className).not.toContain('ring-2');
  });

  it('Ctrl+click works the same (Windows)', () => {
    click(openButton('t4'), { ctrlKey: true });
    expect(selection()).toEqual(['t4']);
    expect(openDrawer).not.toHaveBeenCalled();
  });

  it('a plain click clears the selection and opens, as on a card', () => {
    useStore.setState({ selectedTaskIds: ['t1', 't4'] });
    click(openButton('t3'));
    expect(selection()).toEqual([]);
    expect(openDrawer).toHaveBeenCalledWith('t3');
  });

  it('the open entry keeps the thin frame; selected, it gets the strong one', () => {
    act(() => useStore.setState({ drawerTaskId: 't3' } as never));
    expect(entry('t3').className).toContain('ring-1');
    expect(entry('t3').className).not.toContain('ring-2');
    click(openButton('t3'), { metaKey: true });
    expect(entry('t3').className).toContain('ring-2');
  });
});

describe('context menu in the bar (t98)', () => {
  it('opens the same five actions as on a card', () => {
    rightClick(entry('t3'));
    expect(items().map(i => i.textContent)).toEqual([
      'Rank top', 'Rank bottom', 'Clone', 'Select', 'Open in new browser tab',
    ]);
  });

  it('one selection across column and bar: the actions apply to all selected tasks', () => {
    click(card('t2'), { metaKey: true });
    click(openButton('t3'), { metaKey: true });
    expect(selection()).toEqual(['t2', 't3']);
    rightClick(entry('t3'));
    expect(items()[0].textContent).toBe('Rank top (2 tasks)');
    click(items()[0]);
    expect(rankSpy).toHaveBeenCalledWith(['t2', 't3'], 'top');
    expect(menu()).toBeNull();
    // 📖 And the other way round: from the card the bar entry is included.
    rightClick(card('t2'));
    click(items()[2]);
    expect(cloneSpy).toHaveBeenCalledWith(['t2', 't3']);
  });

  it('an entry outside the selection: only that task', () => {
    useStore.setState({ selectedTaskIds: ['t2', 't3'] });
    rightClick(entry('t4'));
    expect(items()[1].textContent).toBe('Rank bottom');
    click(items()[1]);
    expect(rankSpy).toHaveBeenCalledWith(['t4'], 'bottom');
  });

  it('(un)selects like Cmd+click', () => {
    rightClick(entry('t4'));
    click(items()[3]);
    expect(selection()).toEqual(['t4']);
    rightClick(entry('t4'));
    expect(items()[3].textContent).toBe('Unselect');
    click(items()[3]);
    expect(selection()).toEqual([]);
  });

  it('opens nothing and keeps the bar order', () => {
    rightClick(entry('t4'));
    click(items()[0]);
    expect(openDrawer).not.toHaveBeenCalled();
    expect(Array.from(host.querySelectorAll('[data-minimized-task]')).map(e => (e as HTMLElement).dataset.minimizedTask)).toEqual(['t3', 't4']);
  });
});
