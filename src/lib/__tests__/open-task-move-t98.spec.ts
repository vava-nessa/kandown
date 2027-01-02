/**
 * @file Moving the open task from the line under its title (t98, DOD 3)
 * @description
 *  → click on "· Backlog" lists all columns, current one with ✓ (R1 A)
 *  → click on another column moves the task there and closes the list;
 *    Esc closes the list only, not the task window
 *  → the task keeps its rank: it lands where its rank puts it (R2 C)
 *  → no Archive in the list (R3 A)
 *  → Ctrl/Cmd+Z: one history with the text, last change first (R4 A); the
 *    undo writes the old column back through the normal save
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const disk = vi.hoisted(() => ({ raw: '' as string | null, writes: [] as Array<{ fm: Record<string, unknown> }> }));

vi.mock('../filesystem', async original => ({
  ...(await original<typeof import('../filesystem')>()),
  readTaskFileRaw: vi.fn(async () => disk.raw),
  writeTaskFile: vi.fn(async (_dir: unknown, _id: string, fm: Record<string, unknown>) => {
    disk.writes.push({ fm });
    return { ok: true };
  }),
}));
vi.mock('../../components/ui/BlockNoteMarkdownEditor', () => ({
  BlockNoteMarkdownEditor: () => h('div', { 'data-editor-stub': true }),
}));

import { initI18n } from '../i18n';
import { useStore } from '../store';
import { emptyHistory } from '../drawer-history';
import { rankInsertIndex } from '../open-task-move';
import { serializeTaskFile } from '../serializer';
import { contentHash } from '../task-content-hash';
import { ColumnPicker } from '../../components/ColumnPicker';
import { TaskWorkspace } from '../../components/TaskWorkspace';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import type { BoardTask, Column } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const task = (id: string, rank: string | null, status: string): BoardTask => ({
  id, title: `Task ${id}`, checked: false, category: null, element: null, elements: [], tags: [], assignee: null,
  priority: null, rank, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [],
  frontmatter: { id, title: `Task ${id}`, status },
} as unknown as BoardTask);

// 📖 The example from R2: T98 in Backlog, Review holds T91, T96, T99.
const columns = [
  { name: 'Backlog', tasks: [task('t1', 'a1', 'Backlog'), task('t98', 'a5', 'Backlog')] },
  { name: 'Review', tasks: [task('t91', 'a0', 'Review'), task('t96', 'a3', 'Review'), task('t99', 'a9', 'Review')] },
  { name: 'Done', tasks: [] },
] as unknown as Column[];

const fileWith = (status: string) => serializeTaskFile({ id: 't98', title: 'Task t98', status, rank: 'a5' }, 'Text');

// 📖 One test replaces the save; every test starts with the real one.
const realSaveDrawerMetadata = useStore.getState().saveDrawerMetadata;

let host: HTMLDivElement;
let root: Root;
let moves: Array<[string, string, string, number | undefined]>;
let order: string[];

beforeEach(() => {
  disk.raw = fileWith('Review');
  disk.writes = [];
  moves = [];
  order = [];
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, String(value)),
    removeItem: (key: string) => void storage.delete(key),
  });
  vi.stubGlobal('matchMedia', (q: string) => ({ matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
  window.matchMedia = globalThis.matchMedia;
  const state = useStore.getState();
  useStore.setState({
    projectName: 'beatcut', columns, archivedTasks: [], tasksDirHandle: null,
    drawerTaskId: 't98',
    drawerData: { frontmatter: { id: 't98', title: 'Task t98', status: 'Backlog', rank: 'a5' }, subtasks: [], body: 'Text' },
    drawerHistory: emptyHistory(), drawerBaseVersion: null, loadedBaseHash: 'old',
    hasUnsavedDrawerEdits: false, lastSaveError: null,
    moveTask: async (id: string, from: string, to: string, toIndex?: number) => { order.push('move'); moves.push([id, from, to, toIndex]); },
    reloadBoard: async () => {},
    saveDrawerMetadata: realSaveDrawerMetadata,
    config: { ...state.config, ui: { ...state.config.ui, taskSidebar: 'all' } },
  } as never);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('place in the new column (R2 C: keeps its rank)', () => {
  it('index = tasks ranked before it; without a rank at the bottom', () => {
    expect(rankInsertIndex(columns[1]!.tasks, 'a5')).toBe(2); // after T91 (a0), T96 (a3), before T99 (a9)
    expect(rankInsertIndex(columns[1]!.tasks, 'a0')).toBe(0);
    expect(rankInsertIndex(columns[1]!.tasks, null)).toBeUndefined();
  });
});

describe('ColumnPicker', () => {
  let picked: string[];
  const render = (disabled = false) => {
    picked = [];
    act(() => root.render(h(ColumnPicker, { current: 'Backlog', columns: ['Backlog', 'Review', 'Done'], onMove: (c: string) => picked.push(c), disabled })));
  };
  const trigger = () => host.querySelector('[data-column-current]') as HTMLElement;
  const option = (name: string) => host.querySelector(`[data-column-option="${name}"]`) as HTMLElement | null;
  const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true })); });

  it('shows "· Backlog"; a click lists all columns, the current one with ✓, no Archive', () => {
    render();
    expect(trigger().textContent).toBe('· Backlog');
    expect(option('Review')).toBeNull();
    click(trigger());
    const names = Array.from(host.querySelectorAll('[data-column-option]')).map(el => el.getAttribute('data-column-option'));
    expect(names).toEqual(['Backlog', 'Review', 'Done']);
    expect(option('Backlog')!.textContent).toContain('✓');
    expect(option('Review')!.textContent).not.toContain('✓');
  });

  it('a click on another column moves and closes; on the current one it only closes', () => {
    render();
    click(trigger());
    click(option('Review')!);
    expect(picked).toEqual(['Review']);
    expect(option('Review')).toBeNull();
    click(trigger());
    click(option('Backlog')!);
    expect(picked).toEqual(['Review']);
    expect(option('Backlog')).toBeNull();
  });

  it('Esc closes only the list (the task window sees it as handled)', () => {
    render();
    click(trigger());
    const esc = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => { trigger().dispatchEvent(esc); });
    expect(option('Review')).toBeNull();
    expect(esc.defaultPrevented).toBe(true);
  });

  it('read-only (agent editing): no list', () => {
    render(true);
    click(trigger());
    expect(option('Review')).toBeNull();
  });
});

describe('moveOpenTask in the store', () => {
  it('moves through the board move at the place of its rank and takes the new file as base', async () => {
    expect(await useStore.getState().moveOpenTask('Review')).toBe(true);
    expect(moves).toEqual([['t98', 'Backlog', 'Review', 2]]);
    const state = useStore.getState();
    expect(state.drawerData!.frontmatter.status).toBe('Review');
    expect(state.loadedBaseHash).toBe(contentHash(fileWith('Review')));
    expect(state.hasUnsavedDrawerEdits).toBe(false);
  });

  it('refused by a rule (file still in Backlog): nothing changes, no undo step', async () => {
    disk.raw = fileWith('Backlog');
    expect(await useStore.getState().moveOpenTask('Done')).toBe(false);
    expect(useStore.getState().drawerData!.frontmatter.status).toBe('Backlog');
    expect(useStore.getState().drawerHistory.past).toHaveLength(0);
  });

  it('unsaved edits are saved before the move', async () => {
    useStore.setState({ hasUnsavedDrawerEdits: true, saveDrawerMetadata: async () => { order.push('save'); } } as never);
    await useStore.getState().moveOpenTask('Review');
    expect(order).toEqual(['save', 'move']);
  });

  it('R4 A: one history with the text, the last change comes back first', async () => {
    await useStore.getState().moveOpenTask('Review');
    useStore.getState().updateDrawerData(data => ({ ...data, body: 'Text plus Wort' }));
    expect(useStore.getState().undoDrawer()).toBe(true);
    expect(useStore.getState().drawerData!.body).toBe('Text');
    expect(useStore.getState().drawerData!.frontmatter.status).toBe('Review');
    expect(useStore.getState().undoDrawer()).toBe(true);
    expect(useStore.getState().drawerData!.frontmatter.status).toBe('Backlog');
    expect(useStore.getState().drawerData!.frontmatter.rank).toBe('a5');
  });
});

describe('in the open task window', () => {
  const render = () => act(() => root.render(h(ExtensionRuntimeProvider, null, h(TaskWorkspace))));

  it('the column name in the line under the title moves the task; Ctrl+Z writes the old column back', async () => {
    render();
    const meta = host.querySelector('[data-task-meta-line]')!;
    const trigger = meta.querySelector('[data-column-current]') as HTMLElement;
    expect(trigger.textContent).toBe('· Backlog');
    act(() => { trigger.click(); });
    await act(async () => { (host.querySelector('[data-column-option="Review"]') as HTMLElement).click(); });
    await vi.waitFor(() => expect(useStore.getState().drawerData!.frontmatter.status).toBe('Review'));
    expect(moves).toEqual([['t98', 'Backlog', 'Review', 2]]);

    act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true })); });
    expect(useStore.getState().drawerData!.frontmatter.status).toBe('Backlog');
    // 📖 The autosave after the undo writes the old column into the file.
    await vi.waitFor(() => expect(disk.writes.at(-1)?.fm.status).toBe('Backlog'));
    expect(disk.writes.at(-1)?.fm.rank).toBe('a5');
  });
});
