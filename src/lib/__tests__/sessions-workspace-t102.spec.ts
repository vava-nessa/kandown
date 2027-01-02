/**
 * @file The Sessions section in the open task (t102, t107)
 * @description
 *  → between "Attachments and links" and "Report", only when the task has sessions
 *  → also in the narrow view (Drawer, t102 Q.16)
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
import { Drawer } from '../../components/Drawer';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import { useMinimizedTasks } from '../minimized-tasks';
import { useTaskMaximized } from '../task-maximized';
import type { BoardTask, Column } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const task = { id: 't1', title: 'Erstes', checked: false, category: null, element: null, tags: [], assignee: null,
  priority: null, rank: null, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [],
  frontmatter: { id: 't1', title: 'Erstes', status: 'Backlog' } } as unknown as BoardTask;
const SESSION = JSON.stringify({ id: 'abcd-1', last: '2026-12-18T08:00:00Z', input: 1, cacheWrite: 2, cacheRead: 3, output: 4 });

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  const storage = new Map<string, string>();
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
});

function open(sessions?: string, view: typeof TaskWorkspace | typeof Drawer = TaskWorkspace) {
  useStore.setState({
    projectName: 'beatcut',
    columns: [{ name: 'Backlog', tasks: [task] }] as unknown as Column[],
    archivedTasks: [],
    drawerTaskId: 't1',
    drawerData: { frontmatter: { id: 't1', title: 'Erstes', status: 'Backlog', ...(sessions ? { sessions } : {}) }, subtasks: [], body: '' },
    hasUnsavedDrawerEdits: false,
    lastSaveError: null,
  } as never);
  act(() => root.render(h(ExtensionRuntimeProvider, null, h(view))));
}

const sectionOrder = () => Array.from(host.querySelectorAll('[data-task-section]')).map(el => el.getAttribute('data-task-section'));

describe('t102 Sessions in the open task', () => {
  it('stands between attachments and report', () => {
    open(SESSION);
    const order = sectionOrder();
    expect(order).toContain('sessions');
    expect(order.indexOf('sessions')).toBe(order.indexOf('attachments') + 1);
    expect(order.indexOf('report')).toBe(order.indexOf('sessions') + 1);
  });

  it('shows a session that began after the task was opened (t128)', () => {
    open();
    const fresh = { ...task, frontmatter: { ...task.frontmatter, sessions: SESSION } };
    act(() => useStore.setState({ columns: [{ name: 'Backlog', tasks: [fresh] }] } as never));
    expect(sectionOrder()).toContain('sessions');
  });

  it('is absent when the task has no sessions', () => {
    open();
    expect(sectionOrder()).not.toContain('sessions');
    expect(sectionOrder().indexOf('report')).toBe(sectionOrder().indexOf('attachments') + 1);
  });

  it('Q.16: the narrow view shows the same table, only when there are sessions', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    window.matchMedia = globalThis.matchMedia;
    open(SESSION, Drawer);
    expect(document.querySelectorAll('[data-sessions-scroll] thead th')).toHaveLength(12);
    expect(document.querySelector('[data-session="abcd-1"]')).not.toBeNull();
    open(undefined, Drawer);
    expect(document.querySelector('[data-task-section="sessions"]')).toBeNull();
  });
});
