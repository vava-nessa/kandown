/**
 * @file Open-task view changes of t91
 * @description
 *  → Title and meta line (T91, category, ...) sit in the fixed header under
 *    Back; only the content below them scrolls (review t91).
 *  → "Minimize" next to Back closes the task and puts it into the bar at the
 *    bottom (newest left, click opens and removes, × removes, kept in
 *    localStorage per project; each entry as wide as its text plus ×).
 *  → Open tasks and the bar (decision 15.12.2026): a task opened from the
 *    bar (or its card while minimized) stays in the bar at its place, with
 *    the green frame; switching on or Minimize keep it there; Back takes it
 *    out; × only removes the entry. A task not in the bar goes in leftmost
 *    when another is opened from the bar (swap).
 *  → Left side 'column' mode: all columns in a horizontal snap strip, scrolled
 *    to the open task's column.
 *
 *  → At the first / last column a further swipe pulls the strip with
 *    resistance and it springs back (rubber band).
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
import { pushNewest, storageKey, useMinimizedTasks } from '../minimized-tasks';
import { edgePull, followSpring, nearestSnap, rubberBandOffset, springBack } from '../rubber-band';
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
  { name: 'In Progress', tasks: [task('t3', 'Drittes')] },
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
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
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

describe('title header', () => {
  it('keeps title and meta line in the fixed header, only the content scrolls', () => {
    openTask('t2');
    render();
    const title = host.querySelector('[data-task-header-title]')!;
    const meta = host.querySelector('[data-task-meta-line]')!;
    expect(title.textContent).toContain('Zweites');
    // header: no scrolling; the description is inside the overflow-y-auto area
    expect(title.closest('.overflow-y-auto')).toBeNull();
    expect(meta.closest('.overflow-y-auto')).toBeNull();
    expect(host.querySelector('[data-task-section="description"]')!.closest('.overflow-y-auto')).not.toBeNull();
    expect(meta.textContent).toContain('T2');
    // order: Back, title, then meta line
    const back = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('Back'))!;
    expect(back.compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title.compareDocumentPosition(meta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});

describe('light green open task (variant B)', () => {
  it('tints the whole task area, text fields keep the card color', async () => {
    openTask('t2');
    render();
    const main = host.querySelector('main[data-task-tinted]') as HTMLElement;
    expect(main).not.toBeNull();
    expect(main.className).toContain('bg-primary/[0.08]');
    expect(main.className.split(/\s+/)).not.toContain('bg-card');
    expect(main.className).toContain('ring-primary');
    // 📖 DOD/subtask list is a text field inside the tinted area.
    expect(main.querySelector('[data-task-section="subtasks"] .kd-text-field')).not.toBeNull();
    // 📖 The real text editors carry the marker too (description/report).
    const { PlainMarkdownEditor } = await import('../../components/ui/PlainMarkdownEditor');
    const box = document.createElement('div');
    const r = createRoot(box);
    act(() => r.render(h(PlainMarkdownEditor, { value: 'x', onChange: () => {} })));
    expect(box.querySelector('textarea')!.className).toContain('kd-text-field');
    act(() => r.unmount());
    const { readFileSync } = await import('node:fs');
    const { resolve } = await import('node:path');
    const css = readFileSync(resolve(process.cwd(), 'src/styles/globals.css'), 'utf8');
    expect(css).toMatch(/\[data-task-tinted\] \.kd-text-field \{\s*background-color: hsl\(var\(--card\)\);/);
  });
});

describe('minimize', () => {
  const minimizeButton = () => Array.from(host.querySelectorAll('button')).find(b => b.textContent === 'Minimize')!;
  const bar = () => document.querySelector('[data-minimized-bar]') as HTMLElement | null;
  const entries = () => Array.from(bar()?.querySelectorAll('[data-minimized-task]') ?? []) as HTMLElement[];

  it('has a minus symbol drawn like the Back arrow shaft', () => {
    openTask('t1');
    render();
    const path = minimizeButton().querySelector('svg path');
    expect(path?.getAttribute('d')).toBe('M5 12h14');
    const backPath = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Back')!.querySelector('svg path');
    expect(backPath?.getAttribute('d')).toContain('M19 12H5');
  });

  it('closes the task and shows it in the bar, newest left, kept in localStorage', async () => {
    // 📖 Saving needs a disk; here "save and close" only closes.
    useStore.setState({ saveDrawer: async () => useStore.getState().closeDrawer({ syncUrl: false }) } as never);
    openTask('t1');
    render();
    await act(async () => { minimizeButton().click(); });
    expect(useStore.getState().drawerTaskId).toBeNull();
    expect(entries().map(e => e.dataset.minimizedTask)).toEqual(['t1']);
    expect(entries()[0].textContent).toContain('T1');
    expect(entries()[0].textContent).toContain('Erstes');
    // 📖 Review 3: minimized entries carry the stronger green (20 %), the open task keeps 8 %.
    expect(entries()[0].className).toContain('bg-primary/[0.20]');
    expect(entries()[0].className).not.toContain('bg-primary/[0.08]');

    openTask('t3');
    render();
    await act(async () => { minimizeButton().click(); });
    expect(entries().map(e => e.dataset.minimizedTask)).toEqual(['t3', 't1']);
    expect(JSON.parse(storage.get(storageKey('beatcut'))!)).toEqual(['t3', 't1']);
  });

  it('sizes each entry to its text plus × (no percentage widths, title not shortened)', () => {
    const long = 'Kandown erweitern umbenenen Set ("Subtask""DODs" und Minimize open Task Option, Rank...)';
    storage.set(storageKey('beatcut'), JSON.stringify(['t4', 't3', 't1']));
    const longColumns: Column[] = columns.map(column => ({
      ...column,
      tasks: column.tasks.map(t => (t.id === 't3' ? { ...t, title: long } : t)),
    }));
    useStore.setState({ projectName: 'beatcut', columns: longColumns, archivedTasks: [], drawerTaskId: null, drawerData: null } as never);
    act(() => root.render(h(MinimizedTaskBar)));
    expect(entries()).toHaveLength(3);
    for (const entry of entries()) {
      // 📖 No fixed share of the bar: the entry takes the width of its content.
      expect(entry.style.width).toBe('');
      expect(entry.className).toContain('w-max');
      expect(entry.className).toContain('shrink-0');
      const openButton = entry.querySelector('button') as HTMLElement;
      expect(openButton.className).toContain('whitespace-nowrap');
      expect(openButton.className).not.toContain('flex-1');
      expect(entry.querySelector('[data-minimized-remove]')).not.toBeNull();
    }
    const title = entries()[1].querySelector('[data-minimized-title]') as HTMLElement;
    expect(title.textContent).toBe(long);
    expect(title.className).not.toContain('truncate');
  });

  describe('open tasks and the bar (15.12.2026)', () => {
    const entryButton = (id: string) => entries().find(e => e.dataset.minimizedTask === id)!.querySelector('button') as HTMLElement;
    const removeButton = (id: string) => entries().find(e => e.dataset.minimizedTask === id)!.querySelector('[data-minimized-remove]') as HTMLElement;
    const backButton = () => Array.from(host.querySelectorAll('button')).find(b => b.textContent?.trim() === 'Back')!;
    const order = () => entries().map(e => e.dataset.minimizedTask);
    const marked = () => entries().filter(e => e.dataset.minimizedOpen !== undefined).map(e => e.dataset.minimizedTask);
    // 📖 Opening reads the file from disk; here it just shows the task.
    const useFakeOpen = () => useStore.setState({
      openDrawer: vi.fn(async (id: string) => openTask(id)),
      saveDrawer: async () => useStore.getState().closeDrawer({ syncUrl: false }),
    } as never);
    const startWith = (bar: string[], open: string | null) => {
      storage.set(storageKey('beatcut'), JSON.stringify(bar));
      if (open) openTask(open);
      else useStore.setState({ projectName: 'beatcut', columns, archivedTasks: [], drawerTaskId: null, drawerData: null } as never);
      useFakeOpen();
      render();
    };

    it('a click opens the task; it stays at its place with the green frame', async () => {
      startWith(['t4', 't3', 't1'], null);
      await act(async () => { entryButton('t3').click(); });
      expect(useStore.getState().drawerTaskId).toBe('t3');
      expect(order()).toEqual(['t4', 't3', 't1']);
      expect(marked()).toEqual(['t3']);
      const entry = entries()[1];
      expect(entry.className).toContain('ring-primary');
      expect(entry.className).toContain('border-primary');
      expect(entries()[0].className).not.toContain('ring-primary');
      expect(bar()!.querySelector('[data-minimized-count]')!.textContent).toBe('(3)');
      // 📖 A click on the open task's own entry changes nothing.
      const opens = (useStore.getState().openDrawer as ReturnType<typeof vi.fn>).mock.calls.length;
      await act(async () => { entryButton('t3').click(); });
      expect((useStore.getState().openDrawer as ReturnType<typeof vi.fn>).mock.calls.length).toBe(opens);
    });

    it('× on the open task\'s entry only removes it from the bar; the task stays open', async () => {
      startWith(['t4', 't3'], null);
      await act(async () => { entryButton('t3').click(); });
      act(() => { removeButton('t3').click(); });
      expect(useStore.getState().drawerTaskId).toBe('t3');
      expect(order()).toEqual(['t4']);
      // 📖 Now "never in the bar": opening another via its card just closes it.
      await act(async () => { await useStore.getState().openDrawer('t2'); });
      expect(order()).toEqual(['t4']);
    });

    it('a minimized task opened via its card stays at its place, marked', async () => {
      startWith(['t3', 't1'], null);
      await act(async () => { await useStore.getState().openDrawer('t1'); });
      expect(useStore.getState().drawerTaskId).toBe('t1');
      expect(order()).toEqual(['t3', 't1']);
      expect(marked()).toEqual(['t1']);
    });

    it('a click in the bar while a task outside the bar is open swaps it in, leftmost', async () => {
      startWith(['t3', 't4'], 't1');
      await act(async () => { entryButton('t4').click(); });
      expect(useStore.getState().drawerTaskId).toBe('t4');
      expect(order()).toEqual(['t1', 't3', 't4']);
      expect(marked()).toEqual(['t4']);
      expect(JSON.parse(storage.get(storageKey('beatcut'))!)).toEqual(['t1', 't3', 't4']);
    });

    it('a click in the bar while a bar task is open: the open one keeps its place', async () => {
      startWith(['t3', 't4'], null);
      // 📖 Open the right one first: moving it leftmost would show.
      await act(async () => { entryButton('t4').click(); });
      await act(async () => { entryButton('t3').click(); });
      expect(useStore.getState().drawerTaskId).toBe('t3');
      expect(order()).toEqual(['t3', 't4']);
      expect(marked()).toEqual(['t3']);
    });

    it('no change when the switch is cancelled (unsaved edits kept)', async () => {
      startWith(['t3'], 't1');
      useStore.setState({ hasUnsavedDrawerEdits: true } as never);
      vi.stubGlobal('confirm', () => false);
      render();
      await act(async () => { entryButton('t3').click(); });
      expect(useStore.getState().drawerTaskId).toBe('t1');
      expect(order()).toEqual(['t3']);
    });

    it('a bar task open, another opened via its card: the bar task keeps its place', async () => {
      startWith(['t3', 't4'], null);
      await act(async () => { entryButton('t4').click(); });
      await act(async () => { await useStore.getState().openDrawer('t2'); });
      expect(useStore.getState().drawerTaskId).toBe('t2');
      expect(order()).toEqual(['t3', 't4']);
      expect(marked()).toEqual([]);
    });

    it('never in the bar, another opened via its card: just closed', async () => {
      startWith(['t4'], 't1');
      await act(async () => { await useStore.getState().openDrawer('t2'); });
      expect(useStore.getState().drawerTaskId).toBe('t2');
      expect(order()).toEqual(['t4']);
    });

    it('Back closes a bar task and takes it out of the bar', async () => {
      startWith(['t3', 't4'], null);
      await act(async () => { entryButton('t3').click(); });
      await act(async () => { backButton().click(); });
      expect(useStore.getState().drawerTaskId).toBeNull();
      expect(order()).toEqual(['t4']);
      // 📖 Gone for good: opened again via its card and then left, it does not come back.
      await act(async () => { await useStore.getState().openDrawer('t3'); });
      await act(async () => { await useStore.getState().openDrawer('t2'); });
      expect(order()).toEqual(['t4']);
    });

    it('Minimize keeps a bar task at its place (frame gone)', async () => {
      startWith(['t3', 't4'], null);
      await act(async () => { entryButton('t4').click(); });
      await act(async () => { minimizeButton().click(); });
      expect(useStore.getState().drawerTaskId).toBeNull();
      expect(order()).toEqual(['t3', 't4']);
      expect(marked()).toEqual([]);
      expect(useMinimizedTasks.getState().keepOnClose).toBeNull();
      // 📖 The mark is used up: a later Back on it takes it out as usual.
      await act(async () => { entryButton('t4').click(); });
      await act(async () => { backButton().click(); });
      expect(order()).toEqual(['t3']);
    });

    it('switching in the left column after discarding edits keeps a bar task at its place', async () => {
      startWith(['t3', 't4'], null);
      await act(async () => { entryButton('t4').click(); });
      // 📖 As in the app, opening waits for the file: the view is closed in between.
      let release: (() => void) | null = null;
      useStore.setState({
        hasUnsavedDrawerEdits: true,
        openDrawer: vi.fn((id: string) => new Promise<void>(done => { release = () => { openTask(id); done(); }; })),
      } as never);
      vi.stubGlobal('confirm', () => true);
      render();
      // 📖 The left column calls the same switch handler the bar uses.
      let switching: Promise<void> = Promise.resolve();
      await act(async () => {
        switching = useMinimizedTasks.getState().switchTo!('t2');
        await new Promise(resolve => setTimeout(resolve, 0));
      });
      expect(useStore.getState().drawerTaskId).toBeNull();
      expect(release).not.toBeNull();
      await act(async () => { release!(); await switching; });
      expect(useStore.getState().drawerTaskId).toBe('t2');
      expect(order()).toEqual(['t3', 't4']);
      expect(useMinimizedTasks.getState().keepOnClose).toBeNull();
    });
  });

  it('shows the count in brackets on the far left, outside the scrolling part', () => {
    storage.set(storageKey('beatcut'), JSON.stringify(['t4', 't3', 't1']));
    useStore.setState({ projectName: 'beatcut', columns, archivedTasks: [], drawerTaskId: null, drawerData: null } as never);
    act(() => root.render(h(MinimizedTaskBar)));
    const count = bar()!.querySelector('[data-minimized-count]') as HTMLElement;
    expect(count.textContent).toBe('(3)');
    expect(bar()!.firstElementChild).toBe(count);
    expect(count.closest('.overflow-x-auto')).toBeNull();
    expect(entries()[0].closest('.overflow-x-auto')).not.toBeNull();
    act(() => { (entries()[0].querySelector('[data-minimized-remove]') as HTMLElement).click(); });
    expect(count.textContent).toBe('(2)');
  });

  it('turns the wheel over the bar (also over the count) into horizontal scrolling', () => {
    storage.set(storageKey('beatcut'), JSON.stringify(['t4', 't3', 't1']));
    useStore.setState({ projectName: 'beatcut', columns, archivedTasks: [], drawerTaskId: null, drawerData: null } as never);
    act(() => root.render(h(MinimizedTaskBar)));
    const scroller = entries()[0].closest('.overflow-x-auto') as HTMLElement;
    Object.defineProperty(scroller, 'scrollWidth', { configurable: true, value: 900 });
    Object.defineProperty(scroller, 'clientWidth', { configurable: true, value: 300 });
    const count = bar()!.querySelector('[data-minimized-count]') as HTMLElement;
    count.dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true }));
    expect(scroller.scrollLeft).toBe(40);
  });

  it('keeps the order rule (newest left, no duplicates)', () => {
    expect(pushNewest(['t1', 't2'], 't2')).toEqual(['t2', 't1']);
  });
});

describe('column strip on the left', () => {
  it('shows all columns side by side, snapping, scrolled to the open task\'s column', () => {
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 336; } });
    openTask('t3', 'column');
    render();
    const strip = host.querySelector('[data-sidebar-column-strip]') as HTMLElement;
    const slots = Array.from(strip.querySelectorAll('[data-sidebar-column]')).map(e => (e as HTMLElement).dataset.sidebarColumn);
    expect(slots).toEqual(['Backlog', 'In Progress', 'Done']);
    expect(strip.className).toContain('snap-x');
    expect(strip.className).toContain('snap-mandatory');
    expect(strip.scrollLeft).toBe(336);
    delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
  });
});

describe('rubber band at the first and last column', () => {
  it('pulls with growing resistance and never past the strip width', () => {
    expect(rubberBandOffset(0, 336)).toBe(0);
    const small = rubberBandOffset(50, 336);
    const big = rubberBandOffset(500, 336);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(50);
    expect(big - small).toBeLessThan(500 - 50);
    expect(rubberBandOffset(1e9, 336)).toBeLessThan(336);
    expect(rubberBandOffset(-50, 336)).toBeCloseTo(-small);
  });

  it('only pulls past an edge, and returns to normal scrolling', () => {
    expect(edgePull(0, -20, 0, 672)).toBe(-20);      // left edge, swipe left
    expect(edgePull(0, 20, 0, 672)).toBe(0);         // left edge, swipe right: normal scroll
    expect(edgePull(0, 20, 336, 672)).toBe(0);       // middle: normal scroll
    expect(edgePull(0, 20, 672, 672)).toBe(20);      // right edge, swipe right
    expect(edgePull(-20, 30, 0, 672)).toBe(0);       // pulled back past zero
    expect(edgePull(-20, -10, 0, 672)).toBe(-30);
  });

  it('springs back on its own and settles on whole columns', () => {
    expect(springBack(100, 0.09)).toBeCloseTo(100 * Math.exp(-1));
    expect(springBack(100, 1)).toBe(0);
    expect(nearestSnap(400, 336, 672)).toBe(336);
    expect(nearestSnap(560, 336, 672)).toBe(672);
    expect(nearestSnap(-5, 336, 672)).toBe(0);
  });

  it('the visible follower has no jumps in position or speed', () => {
    let state = { x: 0, v: 0 };
    state = followSpring(state.x, state.v, 30, 0.016);
    expect(state.x).toBeGreaterThan(0);
    expect(state.x).toBeLessThan(5);           // no jump to the target
    for (let i = 0; i < 40; i++) state = followSpring(state.x, state.v, 30, 0.016);
    expect(state.x).toBeCloseTo(30, 0);
    expect(state.x).toBeLessThanOrEqual(30);   // no overshoot
  });

  describe('in the strip', () => {
    let scrollTo: ReturnType<typeof vi.fn>;
    let strip: HTMLElement;
    let row: HTMLElement;

    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
      Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 336; } });
      Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, get() { return 336 * 3; } });
      scrollTo = vi.fn(function (this: HTMLElement, opts: ScrollToOptions) { this.scrollLeft = opts.left ?? 0; });
      (HTMLElement.prototype as unknown as { scrollTo: unknown }).scrollTo = scrollTo;
      openTask('t1', 'column');
      render();
      strip = host.querySelector('[data-sidebar-column-strip]') as HTMLElement;
      row = host.querySelector('[data-sidebar-column-row]') as HTMLElement;
    });

    afterEach(() => {
      delete (HTMLElement.prototype as { clientWidth?: number }).clientWidth;
      delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth;
      delete (HTMLElement.prototype as { scrollTo?: unknown }).scrollTo;
      vi.useRealTimers();
    });

    const wheel = (deltaX: number) => {
      const e = new WheelEvent('wheel', { deltaX, bubbles: true, cancelable: true });
      strip.dispatchEvent(e);
      return e.defaultPrevented;
    };
    const shift = () => {
      const m = row.style.transform.match(/translate3d\((-?[\d.]+)px/);
      return m ? parseFloat(m[1]) : 0;
    };

    it('moves only the inner row (no restyle of the whole strip) and springs back by itself', () => {
      expect(strip.className).toContain('overscroll-x-none');
      expect(strip.scrollLeft).toBe(0);
      expect(wheel(-40)).toBe(true);
      vi.advanceTimersByTime(16);
      expect(shift()).toBeGreaterThan(0);
      expect(shift()).toBeLessThan(40);
      expect(strip.getAttribute('style') ?? '').not.toContain('--');
      for (const slot of Array.from(strip.querySelectorAll('[data-sidebar-column]'))) {
        expect((slot as HTMLElement).style.transform).toBe('');
      }
      vi.advanceTimersByTime(600);
      expect(row.style.transform).toBe('');
    });

    it('holds a small steady stretch while pushing (momentum cannot pile it up)', () => {
      const shifts: number[] = [];
      for (let i = 0; i < 60; i++) { wheel(-30); vi.advanceTimersByTime(16); shifts.push(shift()); }
      const late = shifts.slice(40);
      expect(Math.max(...late) - Math.min(...late)).toBeLessThan(3);
      expect(Math.max(...shifts)).toBeLessThan(336 / 3);
      // momentum fading out: smaller and smaller pushes, the stretch goes back
      for (let d = 20; d > 0; d -= 2) { wheel(-d); vi.advanceTimersByTime(16); }
      vi.advanceTimersByTime(600);
      expect(row.style.transform).toBe('');
    });

    it('pulling again or reversing during the spring back stays smooth (no corners)', () => {
      const shifts: number[] = [];
      const frame = (delta: number | null) => { if (delta !== null) wheel(delta); vi.advanceTimersByTime(16); shifts.push(shift()); };
      for (let i = 0; i < 12; i++) frame(-35);     // strong pull at the left edge
      for (let i = 0; i < 4; i++) frame(null);     // let go: springing back
      for (let i = 0; i < 6; i++) frame(-50);      // strong pull again mid spring back
      for (let i = 0; i < 3; i++) frame(40);       // reverse
      for (let i = 0; i < 40; i++) frame(null);
      expect(row.style.transform).toBe('');
      const speeds = shifts.slice(1).map((v, i) => v - shifts[i]);
      const corners = speeds.slice(1).map((v, i) => Math.abs(v - speeds[i]));
      // speed change per frame (px per frame per frame): small = round motion
      expect(Math.max(...corners)).toBeLessThan(5); // 0.59.33 (direct): 26
    });

    it('swiping into the board scrolls normally', () => {
      expect(wheel(40)).toBe(false);
      expect(row.style.transform).toBe('');
    });

    it('settles on a whole column when a scroll stops between two columns', () => {
      strip.scrollLeft = 400;
      strip.dispatchEvent(new Event('scroll'));
      vi.advanceTimersByTime(100);
      expect(scrollTo).not.toHaveBeenCalled();
      vi.advanceTimersByTime(100);
      expect(scrollTo).toHaveBeenCalledWith({ left: 336, behavior: 'smooth' });
    });
  });
});
