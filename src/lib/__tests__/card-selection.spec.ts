/**
 * @file Cmd+click deselects a selected card, visibly
 * @description t91: Cmd/Ctrl+click toggles a card in the multi-selection.
 * The hover frame looks like the selection frame, so after a Cmd+click the
 * hover frame is dropped until the pointer leaves; otherwise a deselected
 * card under the pointer still looked selected.
 * Colors (t91): a selected card has the green frame only; a green background
 * marks the open task (light, 8 %) and the minimized ones (stronger, 20 %,
 * review 3).
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from '../store';
import { useMinimizedTasks } from '../minimized-tasks';
import { Card } from '../../components/Card';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import type { BoardTask } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const task = (id: string): BoardTask => ({
  id, title: `Task ${id}`, checked: false, category: null, element: null, tags: [], assignee: null,
  priority: null, rank: null, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [],
  frontmatter: { id, title: `Task ${id}`, status: 'Backlog' },
} as unknown as BoardTask);

beforeEach(() => {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
  });
  useStore.setState({ selectedTaskIds: [], hoverTaskId: null, draggingTaskId: null, drawerTaskId: null });
  useMinimizedTasks.setState({ project: null, ids: [] });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root.render(h(ExtensionRuntimeProvider, null, h('div', null,
    h(Card, { task: task('t1'), density: 'comfortable', columnName: 'Backlog', rangeIds: ['t1', 't2'] } as never),
    h(Card, { task: task('t2'), density: 'comfortable', columnName: 'Backlog', rangeIds: ['t1', 't2'] } as never),
  ))));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const card = (id: string) => host.querySelector(`[data-task-id="${id}"]`) as HTMLElement;
const hover = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });
const cmdClick = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, metaKey: true })); });
const framed = (el: Element) => el.className.includes('ring-2');

describe('Cmd+click selection', () => {
  it('toggles a card in and out of the selection', () => {
    cmdClick(card('t1'));
    cmdClick(card('t2'));
    expect(useStore.getState().selectedTaskIds).toEqual(['t1', 't2']);
    cmdClick(card('t1'));
    expect(useStore.getState().selectedTaskIds).toEqual(['t2']);
  });

  it('shows the deselection at once, also while the pointer is still on the card', () => {
    hover(card('t1'));
    cmdClick(card('t1'));
    expect(framed(card('t1'))).toBe(true);
    hover(card('t1'));
    cmdClick(card('t1'));
    expect(useStore.getState().selectedTaskIds).toEqual([]);
    expect(framed(card('t1'))).toBe(false);
  });
});

describe('green background (t91)', () => {
  const tinted = (el: Element) => el.className.includes('bg-primary/[0.08]');
  const strong = (el: Element) => el.className.includes('bg-primary/[0.20]');

  it('a selected card has the frame but no green background', () => {
    cmdClick(card('t1'));
    expect(framed(card('t1'))).toBe(true);
    expect(tinted(card('t1'))).toBe(false);
  });

  it('the open task and minimized tasks have the green background', () => {
    act(() => { useStore.setState({ drawerTaskId: 't1' }); });
    expect(tinted(card('t1'))).toBe(true);
    expect(tinted(card('t2'))).toBe(false);
    expect(strong(card('t1'))).toBe(false);
    act(() => { useMinimizedTasks.setState({ ids: ['t2'] }); });
    // 📖 Minimized: the stronger green (review 3), not the light one of the open task.
    expect(strong(card('t2'))).toBe(true);
    expect(tinted(card('t2'))).toBe(false);
    expect(framed(card('t2'))).toBe(false);
  });

  it('an open task that is also in the bar shows as open (light green, frame)', () => {
    act(() => { useMinimizedTasks.setState({ ids: ['t1'] }); useStore.setState({ drawerTaskId: 't1' }); });
    expect(tinted(card('t1'))).toBe(true);
    expect(strong(card('t1'))).toBe(false);
    expect(framed(card('t1'))).toBe(true);
  });
});
