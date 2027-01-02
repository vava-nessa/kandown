/**
 * @file The link "Open in Xcode" in the open task (t124)
 * @description
 *  → stands under "Attachments and links", a click sends only the repo key
 *  → is absent when the daemon names no project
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
import { useMinimizedTasks } from '../minimized-tasks';
import { useTaskMaximized } from '../task-maximized';
import type { BoardTask, Column } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const task = { id: 't1', title: 'Erstes', checked: false, category: null, element: null, tags: [], assignee: null,
  priority: null, rank: null, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [],
  frontmatter: { id: 't1', title: 'Erstes', status: 'Backlog' } } as unknown as BoardTask;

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

async function open(projects: { key: string; name: string }[]) {
  const calls: { url: string; body?: unknown }[] = [];
  vi.stubGlobal('fetch', async (url: string, options?: RequestInit) => {
    if (!String(url).endsWith('/api/tasks/t1/projects')) return new Response('{}');
    calls.push({ url: String(url), ...(options?.body ? { body: JSON.parse(String(options.body)) } : {}) });
    return new Response(JSON.stringify(options?.method === 'POST' ? { ok: true } : { projects }));
  });
  useStore.setState({
    projectName: 'beatcut',
    columns: [{ name: 'Backlog', tasks: [task] }] as unknown as Column[],
    archivedTasks: [],
    drawerTaskId: 't1',
    drawerData: { frontmatter: { id: 't1', title: 'Erstes', status: 'Backlog' }, subtasks: [], body: '' },
    hasUnsavedDrawerEdits: false,
    lastSaveError: null,
  } as never);
  await act(async () => { root.render(h(ExtensionRuntimeProvider, null, h(TaskWorkspace))); });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  return calls;
}

const links = () => Array.from(host.querySelectorAll<HTMLButtonElement>('[data-task-section="attachments"] [data-open-project]'));

describe('t124 link to the project', () => {
  it('opens the project with a click', async () => {
    const calls = await open([{ key: 'app', name: 'App.xcodeproj' }]);
    expect(links().map(el => el.textContent)).toEqual(['Open in Xcode']);
    await act(async () => { links()[0].click(); });
    expect(calls.at(-1)?.body).toEqual({ key: 'app' });
  });

  it('is absent when the ticket has no project', async () => {
    await open([]);
    expect(links()).toEqual([]);
  });
});
