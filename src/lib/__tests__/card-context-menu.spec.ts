/**
 * @file Card context menu (t91)
 * @description Right click on a board card: the menu opens with rank top,
 * rank bottom, clone, (un)select and open in new tab. With a selection that
 * contains the clicked card, each action applies to all selected tasks.
 * Also checks the pure planning (src/lib/card-context-actions.ts) and the
 * store action that ranks tasks to the top / bottom of their column.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initI18n } from '../i18n';
import { useStore } from '../store';
import { Card } from '../../components/Card';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import { contextTargets, groupByColumn, planClones, rankTopBeforeId, cloneTitle } from '../card-context-actions';
import type { BoardTask, Column } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const task = (id: string, rank: string | null = null): BoardTask => ({
  id, title: `Task ${id}`, checked: false, category: null, element: null, tags: [], assignee: null,
  priority: null, rank, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [],
  frontmatter: { id, title: `Task ${id}`, status: 'Backlog' },
} as unknown as BoardTask);

const col = (name: string, tasks: BoardTask[]) => ({ name, tasks } as unknown as Column);

describe('context menu planning', () => {
  it('acts on the selection only when the clicked card is in it', () => {
    expect(contextTargets('t1', ['t1', 't3'])).toEqual(['t1', 't3']);
    expect(contextTargets('t2', ['t1', 't3'])).toEqual(['t2']);
  });

  it('groups targets per column in board order', () => {
    const columns = [col('A', [task('t1'), task('t2'), task('t3')]), col('B', [task('t4'), task('t5')])];
    expect(groupByColumn(columns, ['t5', 't3', 't1'])).toEqual([
      { column: 'A', ids: ['t1', 't3'] },
      { column: 'B', ids: ['t5'] },
    ]);
  });

  it('finds the first task that stays for "rank top"', () => {
    const column = col('A', [task('t1'), task('t2'), task('t3')]);
    expect(rankTopBeforeId(column, ['t1', 't3'])).toBe('t2');
    expect(rankTopBeforeId(column, ['t1', 't2', 't3'])).toBeNull();
  });

  it('places each clone directly below its original with new ids', () => {
    const columns = [col('A', [task('t1', 'a0'), task('t2', 'a1'), task('t7', 'a2')])];
    const plans = planClones(columns, [task('t9', 'a5')], ['t2', 't1']);
    expect(plans.map(p => [p.sourceId, p.newId, p.column])).toEqual([['t1', 't10', 'A'], ['t2', 't11', 'A']]);
    expect(plans[0].rank > 'a0' && plans[0].rank < 'a1').toBe(true);
    expect(plans[1].rank > 'a1' && plans[1].rank < 'a2').toBe(true);
    expect(cloneTitle('Alter Titel')).toBe('clone - Alter Titel');
  });
});

describe('rankTasksToEdge (store)', () => {
  // 📖 moveTask is replaced by a pure reorder on the store columns, so the real
  // moveTaskBlock / rankTasksToEdge logic runs without a disk.
  beforeEach(() => {
    useStore.setState({
      columns: [col('A', [task('t1'), task('t2'), task('t3'), task('t4')]), col('B', [task('t5'), task('t6')])],
      moveTask: async (taskId: string, fromCol: string, toCol: string, toIndex?: number) => {
        const columns = useStore.getState().columns.map(c => ({ ...c, tasks: [...c.tasks] }));
        const from = columns.find(c => c.name === fromCol)!;
        const moved = from.tasks.splice(from.tasks.findIndex(t => t.id === taskId), 1)[0];
        const to = columns.find(c => c.name === toCol)!;
        to.tasks.splice(toIndex ?? to.tasks.length, 0, moved);
        useStore.setState({ columns });
      },
    } as never);
  });

  const order = (name: string) => useStore.getState().columns.find(c => c.name === name)!.tasks.map(t => t.id);

  it('moves the selected tasks of each column to its top, keeping their order', async () => {
    await useStore.getState().rankTasksToEdge(['t4', 't2', 't6'], 'top');
    expect(order('A')).toEqual(['t2', 't4', 't1', 't3']);
    expect(order('B')).toEqual(['t6', 't5']);
  });

  it('moves the selected tasks of each column to its bottom, keeping their order', async () => {
    await useStore.getState().rankTasksToEdge(['t3', 't1', 't5'], 'bottom');
    expect(order('A')).toEqual(['t2', 't4', 't1', 't3']);
    expect(order('B')).toEqual(['t6', 't5']);
  });
});

describe('right click on a card', () => {
  let host: HTMLDivElement;
  let root: Root;
  const cloneSpy = vi.fn(async () => {});
  const rankSpy = vi.fn(async () => {});

  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, String(value)),
      removeItem: (key: string) => void items.delete(key),
    });
    cloneSpy.mockClear();
    rankSpy.mockClear();
    useStore.setState({ selectedTaskIds: [], hoverTaskId: null, draggingTaskId: null, cloneTasks: cloneSpy, rankTasksToEdge: rankSpy } as never);
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    act(() => root.render(h(ExtensionRuntimeProvider, null, h('div', null,
      ...['t1', 't2', 't3'].map(id =>
        h(Card, { key: id, task: task(id), density: 'comfortable', columnName: 'Backlog', rangeIds: ['t1', 't2', 't3'] } as never)),
    ))));
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  const card = (id: string) => host.querySelector(`[data-task-id="${id}"]`) as HTMLElement;
  const rightClick = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 60 })); });
  const menu = () => document.querySelector('[data-card-context-menu]') as HTMLElement | null;
  const items = () => Array.from(menu()?.querySelectorAll('[role="menuitem"]') ?? []) as HTMLElement[];
  const click = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); });

  it('shows no source comments as text on the card', () => {
    expect(card('t1').textContent).toBe('Task t1Subtasks 0/0Q 0/01');
    expect(host.textContent).not.toContain('motion.div');
  });

  it('opens with the five actions', () => {
    rightClick(card('t2'));
    expect(items().map(i => i.textContent)).toEqual([
      'Rank top', 'Rank bottom', 'Clone', 'Select', 'Open in new browser tab',
    ]);
  });

  it('applies to the whole selection when the clicked card is selected', () => {
    useStore.setState({ selectedTaskIds: ['t1', 't3'] });
    rightClick(card('t3'));
    expect(items()[0].textContent).toBe('Rank top (2 tasks)');
    click(items()[2]);
    expect(cloneSpy).toHaveBeenCalledWith(['t1', 't3']);
    expect(menu()).toBeNull();
  });

  it('applies only to the clicked card when it is not selected', () => {
    useStore.setState({ selectedTaskIds: ['t1', 't3'] });
    rightClick(card('t2'));
    click(items()[1]);
    expect(rankSpy).toHaveBeenCalledWith(['t2'], 'bottom');
  });

  it('(un)selects like Cmd+click', () => {
    rightClick(card('t2'));
    click(items()[3]);
    expect(useStore.getState().selectedTaskIds).toEqual(['t2']);
    rightClick(card('t2'));
    expect(items()[3].textContent).toBe('Unselect');
    click(items()[3]);
    expect(useStore.getState().selectedTaskIds).toEqual([]);
  });

  it('opens each target in a new browser tab', () => {
    const open = vi.fn();
    vi.stubGlobal('open', open);
    useStore.setState({ projectName: 'beatcut', selectedTaskIds: ['t1', 't2'] } as never);
    rightClick(card('t1'));
    click(items()[4]);
    expect(open.mock.calls.map(c => [c[0], c[1]])).toEqual([['/1?p=beatcut', '_blank'], ['/2?p=beatcut', '_blank']]);
  });
});
