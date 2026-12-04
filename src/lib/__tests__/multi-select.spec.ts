/**
 * @file Multi-select, multi-drag, drag image and category filter row tests
 * @description Checkboxes are gone: Cmd/Ctrl+click toggles, Shift+click adds
 * the range from the last clicked task inside one column, a plain click
 * clears the selection. Dragging a selected task moves the whole selection as
 * one block in rank order. Categories no longer stack; they are a filter row
 * whose choice is remembered per board.
 *
 * @vitest-environment jsdom
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  blockBeforeId,
  blockMoveSteps,
  dragGroup,
  orderByRank,
  rangeInColumn,
} from '../multi-select';
import { createDragGhost } from '../drag-ghost';
import {
  boardCategories,
  categoryFilterStorageKey,
  readCategoryFilter,
  toggleCategory,
  writeCategoryFilter,
  boardPriorities,
  boardElements,
  passesChipFilters,
  priorityKey,
  readPriorityFilter,
  togglePriority,
  writePriorityFilter,
} from '../category-filter';
import { useStore } from '../store';
import { filterPickerOptions, pickedValue } from '../property-picker';

const backlog = ['A', 'B', 'C', 'D', 'E'];

describe('rangeInColumn (Shift+click)', () => {
  it('covers everything between the last clicked task and the clicked one, both ways', () => {
    expect(rangeInColumn(backlog, 'B', 'D')).toEqual(['B', 'C', 'D']);
    expect(rangeInColumn(backlog, 'D', 'B')).toEqual(['B', 'C', 'D']);
  });

  it('gives no range across columns or without a last clicked task', () => {
    expect(rangeInColumn(backlog, 'X', 'C')).toBeNull();
    expect(rangeInColumn(backlog, null, 'C')).toBeNull();
  });
});

describe('selection in the store', () => {
  beforeEach(() => useStore.setState({ selectedTaskIds: [], selectionAnchorId: null }));

  it('Cmd+click selects, a second Cmd+click deselects', () => {
    const { clickTaskSelection } = useStore.getState();
    clickTaskSelection('B', 'toggle', backlog);
    clickTaskSelection('D', 'toggle', backlog);
    expect(useStore.getState().selectedTaskIds).toEqual(['B', 'D']);
    clickTaskSelection('B', 'toggle', backlog);
    expect(useStore.getState().selectedTaskIds).toEqual(['D']);
  });

  it('Shift+click adds the range to the selection; in another column it acts like Cmd+click', () => {
    const { clickTaskSelection } = useStore.getState();
    clickTaskSelection('E', 'toggle', backlog);
    clickTaskSelection('A', 'toggle', backlog);
    clickTaskSelection('C', 'range', backlog);
    expect([...useStore.getState().selectedTaskIds].sort()).toEqual(['A', 'B', 'C', 'E']);
    clickTaskSelection('X', 'range', ['X', 'Y']);
    expect(useStore.getState().selectedTaskIds).toContain('X');
    expect(useStore.getState().selectedTaskIds).not.toContain('Y');
  });

  it('a plain click clears the selection and becomes the start of the next range', () => {
    const { clickTaskSelection, resetTaskSelection } = useStore.getState();
    clickTaskSelection('A', 'toggle', backlog);
    resetTaskSelection('B');
    expect(useStore.getState().selectedTaskIds).toEqual([]);
    useStore.getState().clickTaskSelection('D', 'range', backlog);
    expect(useStore.getState().selectedTaskIds).toEqual(['B', 'C', 'D']);
  });
});

describe('multi-drag', () => {
  const columns = [
    { name: 'Backlog', tasks: [{ id: 'A', rank: 'a0' }, { id: 'B', rank: 'a1' }, { id: 'C', rank: 'a2' }, { id: 'D', rank: 'a3' }, { id: 'E', rank: 'a4' }] },
    { name: 'Todo', tasks: [{ id: 'X', rank: 'Zz' }, { id: 'Y', rank: 'a5' }] },
  ];

  it('drags the whole selection only when a selected task is grabbed', () => {
    expect(dragGroup('C', ['A', 'C', 'E'])).toEqual(['A', 'C', 'E']);
    expect(dragGroup('B', ['A', 'C', 'E'])).toEqual(['B']);
    expect(dragGroup('A', ['A'])).toEqual(['A']);
  });

  it('orders the block by rank, not by click order', () => {
    expect(orderByRank(['E', 'Y', 'A', 'X'], columns)).toEqual(['X', 'A', 'E', 'Y']);
  });

  it('lands in front of the next task that stays when the drop spot is part of the block', () => {
    expect(blockBeforeId(backlog, 'C', ['C', 'D'])).toBe('E');
    expect(blockBeforeId(backlog, 'E', ['E'])).toBeNull();
    expect(blockBeforeId(backlog, null, ['A'])).toBeNull();
  });

  it('places A, C, E as a block behind D: B D A C E', () => {
    const steps = blockMoveSteps(columns, ['E', 'A', 'C'], 'Backlog', blockBeforeId(backlog, 'E', ['A', 'C', 'E']));
    expect(steps.map(step => step.taskId)).toEqual(['A', 'C', 'E']);
    const board = [...backlog];
    for (const step of steps) {
      board.splice(board.indexOf(step.taskId), 1);
      board.splice(step.toIndex, 0, step.taskId);
    }
    expect(board).toEqual(['B', 'D', 'A', 'C', 'E']);
  });

  it('moves tasks from several columns into the target column, in front of the drop spot', () => {
    const steps = blockMoveSteps(columns, ['Y', 'B'], 'Todo', 'Y');
    // 📖 Y is part of the block: the caller passes blockBeforeId first.
    const before = blockBeforeId(['X', 'Y'], 'Y', ['Y', 'B']);
    expect(before).toBeNull();
    const placed = blockMoveSteps(columns, ['Y', 'B'], 'Todo', before);
    expect(placed.map(step => [step.taskId, step.fromCol, step.toIndex])).toEqual([['B', 'Backlog', 2], ['Y', 'Todo', 2]]);
    expect(steps).toHaveLength(2);
  });
});

describe('drag image', () => {
  it('hints a stack behind the card only for several tasks', () => {
    const card = document.createElement('div');
    card.textContent = 'Mit Text';
    document.body.appendChild(card);
    const one = createDragGhost(card, 1);
    const three = createDragGhost(card, 3);
    expect(one.querySelectorAll('[data-kd-drag-layer]')).toHaveLength(0);
    expect(three.querySelectorAll('[data-kd-drag-layer]')).toHaveLength(2);
    expect(three.lastElementChild?.textContent).toBe('Mit Text');
    one.remove();
    three.remove();
    card.remove();
  });
});

describe('category filter row', () => {
  const columns = [
    { tasks: [{ category: 'BUG' }, { category: 'Optik' }, { category: null }] },
    { tasks: [{ category: 'bug' }, { category: ' FEATURE ' }] },
  ];

  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, String(value)),
      removeItem: (key: string) => void items.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lists every category once with its count, A to Z', () => {
    expect(boardCategories(columns)).toEqual([
      { label: 'BUG', key: 'bug', count: 2 },
      { label: 'FEATURE', key: 'feature', count: 1 },
      { label: 'Optik', key: 'optik', count: 1 },
    ]);
  });

  it('switches one category on and off, several at once', () => {
    let selected = toggleCategory([], 'BUG');
    selected = toggleCategory(selected, 'Optik');
    expect(selected).toEqual(['BUG', 'Optik']);
    expect(toggleCategory(selected, 'bug')).toEqual(['Optik']);
  });

  it('remembers the choice per board and drops categories that no longer exist', () => {
    writeCategoryFilter('board', ['BUG', 'GONE']);
    expect(localStorage.getItem(categoryFilterStorageKey('board'))).toBe('["BUG","GONE"]');
    expect(readCategoryFilter('board', boardCategories(columns))).toEqual(['BUG']);
    expect(readCategoryFilter('other', boardCategories(columns))).toEqual([]);
  });
});

describe('priority filter row', () => {
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, String(value)),
      removeItem: (key: string) => void items.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('counts P1–P4 and None (no priority), always all five', () => {
    const columns = [{ tasks: [{ priority: 'P2' }, { priority: null }, {}] }, { tasks: [{ priority: 'p2' }, { priority: 'weird' }] }];
    expect(boardPriorities(columns)).toEqual([
      { key: 'P1', count: 0 }, { key: 'P2', count: 2 }, { key: 'P3', count: 0 }, { key: 'P4', count: 0 }, { key: 'none', count: 3 },
    ]);
    expect(priorityKey({ priority: 'NONE' })).toBe('none');
  });

  it('switches chips on and off, several at once, remembered per board', () => {
    let selected = togglePriority([], 'none');
    selected = togglePriority(selected, 'P1');
    expect(selected).toEqual(['none', 'P1']);
    expect(togglePriority(selected, 'none')).toEqual(['P1']);
    writePriorityFilter('board', ['P1', 'bogus']);
    expect(readPriorityFilter('board')).toEqual(['P1']);
    expect(readPriorityFilter('other')).toEqual([]);
  });

  it('a task passes when it matches any chip of a group, and both groups', () => {
    const bug = { category: 'BUG', priority: null };
    const optikP1 = { category: 'Optik', priority: 'P1' };
    expect(passesChipFilters(bug, [], [])).toBe(true);
    expect(passesChipFilters(bug, ['bug', 'OPTIK'], [])).toBe(true);
    expect(passesChipFilters(bug, [], ['none'])).toBe(true);
    expect(passesChipFilters(bug, ['BUG'], ['P1'])).toBe(false);
    expect(passesChipFilters(optikP1, ['BUG', 'optik'], ['P1', 'none'])).toBe(true);
  });
});

describe('Element property and the Category/Element picker', () => {
  it('lists Element values with counts and filters by them together with the other chips', () => {
    const columns = [{ tasks: [{ element: 'Clip-Editor', category: 'BUG' }, { element: 'clip-editor' }, { element: 'Export' }, {}] }];
    expect(boardElements(columns)).toEqual([
      { label: 'Clip-Editor', key: 'clip-editor', count: 2 },
      { label: 'Export', key: 'export', count: 1 },
    ]);
    expect(passesChipFilters({ element: 'Export' }, [], [], ['export'])).toBe(true);
    expect(passesChipFilters({ element: 'Export', category: 'BUG' }, ['BUG'], [], ['Clip-Editor'])).toBe(false);
    expect(passesChipFilters({ element: null }, [], [], ['Export'])).toBe(false);
  });

  it('filters the list while typing and takes the typed text on Enter, reusing an existing spelling', () => {
    const options = [{ label: 'BUG', count: 3 }, { label: 'FEATURE', count: 5 }, { label: 'OPTIK', count: 1 }];
    expect(filterPickerOptions(options, 'fe').map(o => o.label)).toEqual(['FEATURE']);
    expect(filterPickerOptions(options, '').map(o => o.label)).toEqual(['BUG', 'FEATURE', 'OPTIK']);
    const upper = (v: string) => v.trim().toUpperCase();
    expect(pickedValue('  idee ', options, upper)).toBe('IDEE');
    expect(pickedValue('feature', options, upper)).toBe('FEATURE');
    const asTyped = (v: string) => v.trim();
    expect(pickedValue('clip-editor', [{ label: 'Clip-Editor', count: 2 }], asTyped)).toBe('Clip-Editor');
    expect(pickedValue('Neuer Teil', [], asTyped)).toBe('Neuer Teil');
    expect(pickedValue('   ', options, upper)).toBe('');
  });
});

