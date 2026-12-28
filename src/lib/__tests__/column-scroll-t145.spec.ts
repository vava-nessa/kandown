/**
 * @file Columns keep their scroll position when a task opens (t145)
 * @description Board and open-task view build their own column lists. Checks
 * that the position moves along in both directions, for every column, and
 * that columns and projects do not mix.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../components/ui/BlockNoteMarkdownEditor', () => ({
  BlockNoteMarkdownEditor: () => h('div'),
}));

import { initI18n } from '../i18n';
import { useStore } from '../store';
import { Board } from '../../components/Board';
import { TaskWorkspace } from '../../components/TaskWorkspace';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import { forgetColumnScrolls } from '../column-scroll';
import type { BoardTask, Column } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const task = (id: string, status: string): BoardTask => ({
  id, title: `Task ${id}`, checked: false, category: null, element: null, tags: [], assignee: null,
  priority: null, rank: null, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [],
  frontmatter: { id, title: `Task ${id}`, status },
} as unknown as BoardTask);

const columns = [
  { name: 'Backlog', tasks: [task('t1', 'Backlog'), task('t2', 'Backlog')] },
  { name: 'Todo', tasks: [task('t3', 'Todo')] },
] as unknown as Column[];

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, String(value)),
    removeItem: (key: string) => void storage.delete(key),
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {} }));
  window.matchMedia = globalThis.matchMedia;
  forgetColumnScrolls();
  const { config } = useStore.getState();
  useStore.setState({
    projectName: 'one', columns, archivedTasks: [], drawerTaskId: null, drawerData: null,
    config: { ...config, ui: { ...config.ui, taskSidebar: 'column' } },
  } as never);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const show = (view: typeof Board | typeof TaskWorkspace) =>
  act(() => root.render(h(ExtensionRuntimeProvider, null, h(view))));
const showBoard = () => {
  act(() => useStore.setState({ drawerTaskId: null, drawerData: null } as never));
  show(Board);
};
const showTask = (id: string) => {
  act(() => useStore.setState({
    drawerTaskId: id,
    drawerData: { frontmatter: { id, title: id, status: 'Backlog' }, subtasks: [], body: '' },
  } as never));
  show(TaskWorkspace);
};
const list = (name: string) => host.querySelector<HTMLElement>(`[data-column="${name}"] [data-column-list]`)!;
const scroll = (name: string, top: number) => act(() => {
  list(name).scrollTop = top;
  list(name).dispatchEvent(new Event('scroll'));
});

describe('column scroll position (t145)', () => {
  it('stays when a task is opened, for every column', () => {
    showBoard();
    const before = list('Backlog');
    scroll('Backlog', 4200);
    scroll('Todo', 70);
    showTask('t2');
    expect(host.querySelector('[data-sidebar-column-strip]')).not.toBeNull();
    expect(list('Backlog')).not.toBe(before);
    expect(list('Backlog').scrollTop).toBe(4200);
    expect(list('Todo').scrollTop).toBe(70);
  });

  it('stays when switching tasks and going back to the board', () => {
    showTask('t1');
    scroll('Backlog', 900);
    showTask('t2');
    expect(list('Backlog').scrollTop).toBe(900);
    showBoard();
    expect(list('Backlog').scrollTop).toBe(900);
  });

  it('does not carry over to another project', () => {
    showBoard();
    scroll('Backlog', 500);
    act(() => useStore.setState({ projectName: 'two' }));
    expect(list('Backlog').scrollTop).toBe(0);
    act(() => useStore.setState({ projectName: 'one' }));
    expect(list('Backlog').scrollTop).toBe(500);
  });
});
