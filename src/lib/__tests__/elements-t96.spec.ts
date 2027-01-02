/**
 * @file Several Elements on one task (t96)
 * @description
 *  → file: one Element stays `element: X`, several are `element: [X, Y]`
 *  → filter: a chip shows tasks that carry the Element among others; two chips
 *    show only tasks carrying both; counts count every Element
 *  → card: all Element chips side by side
 *  → picker: chips plus "+ Element"; chosen Elements stay in the list (✓);
 *    plain click on a chosen one removes it, on another one replaces the chip
 *    (or adds, from "+ Element"); Ctrl/⌘ with click or Enter adds/removes and
 *    the list stays open; Ctrl+click on a Mac (right click) does the same.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { initI18n } from '../i18n';
import { useStore } from '../store';
import { elementsValue, pickElement, taskElements, toggleElement } from '../elements';
import { parseTaskFile, taskToBoardTask } from '../parser';
import { serializeTaskFile } from '../serializer';
import { boardElements, NONE_VALUE, passesChipFilters } from '../category-filter';
import { Card } from '../../components/Card';
import { ElementsPicker } from '../../components/ElementsPicker';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import type { BoardTask, Column } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

describe('Elements in the file (t96)', () => {
  it('reads one value and a list, without empties and doubles (case ignored)', () => {
    expect(taskElements('Kandown')).toEqual(['Kandown']);
    expect(taskElements(['Kandown', ' Player ', 'kandown', ''])).toEqual(['Kandown', 'Player']);
    expect(taskElements(undefined)).toEqual([]);
  });

  it('writes nothing, one plain value, or a list, and reads it back the same', () => {
    expect(elementsValue([])).toBeUndefined();
    expect(elementsValue(['Kandown'])).toBe('Kandown');
    expect(elementsValue(['Kandown', 'Player'])).toEqual(['Kandown', 'Player']);
    const md = serializeTaskFile({ id: 't96', title: 'x', status: 'Backlog', element: elementsValue(['Kandown', 'Player']) }, '');
    expect(md).toContain('element: [Kandown, Player]');
    const task = taskToBoardTask(parseTaskFile(md));
    expect(task.elements).toEqual(['Kandown', 'Player']);
    expect(task.element).toBe('Kandown');
    const single = taskToBoardTask(parseTaskFile(serializeTaskFile({ id: 't1', title: 'x', status: 'Backlog', element: 'Player' }, '')));
    expect(single.elements).toEqual(['Player']);
    expect(single.element).toBe('Player');
  });

  it('plain pick: chosen → removed; other → replaces the chip, or added from "+ Element"', () => {
    expect(pickElement(['Kandown', 'Player'], 'player', null)).toEqual(['Kandown']);
    expect(pickElement(['Kandown', 'Player'], 'Export', 'Kandown')).toEqual(['Export', 'Player']);
    expect(pickElement(['Kandown'], 'Export', null)).toEqual(['Kandown', 'Export']);
  });

  it('Ctrl/⌘ pick: adds at the end or removes', () => {
    expect(toggleElement(['Kandown'], 'Player')).toEqual(['Kandown', 'Player']);
    expect(toggleElement(['Kandown', 'Player'], 'KANDOWN')).toEqual(['Player']);
  });
});

describe('Element filter with several Elements (t96)', () => {
  const t = (elements: string[]) => ({ elements, element: elements[0] ?? null });

  it('one chip: tasks that have the Element among others', () => {
    expect(passesChipFilters(t(['Kandown', 'Player']), [], [], ['kandown'])).toBe(true);
    expect(passesChipFilters(t(['Player']), [], [], ['Kandown'])).toBe(false);
  });

  it('two chips: only tasks that have both', () => {
    expect(passesChipFilters(t(['Kandown', 'Player']), [], [], ['Kandown', 'Player'])).toBe(true);
    expect(passesChipFilters(t(['Kandown']), [], [], ['Kandown', 'Player'])).toBe(false);
    expect(passesChipFilters(t(['Player', 'Export']), [], [], ['Kandown', 'Player'])).toBe(false);
  });

  it('"None" shows tasks without any Element; Category still passes on any entry', () => {
    expect(passesChipFilters(t([]), [], [], [NONE_VALUE])).toBe(true);
    expect(passesChipFilters(t(['Kandown']), [], [], [NONE_VALUE])).toBe(false);
    expect(passesChipFilters({ category: 'BUG', ...t(['Kandown']) }, ['FEATURE', 'BUG'], [], ['Kandown'])).toBe(true);
  });

  it('counts every Element of a task once', () => {
    const columns = [{ tasks: [t(['Kandown', 'Player']), t(['kandown']), t([])] }];
    expect(boardElements(columns).map(e => [e.label, e.count])).toEqual([['Kandown', 2], ['Player', 1]]);
  });
});

let host: HTMLDivElement;
let root: Root;

const boardTask = (id: string, elements: string[]): BoardTask => ({
  id, title: `Task ${id}`, checked: false, category: 'FEATURE', element: elements[0] ?? null, elements, tags: [],
  assignee: null, priority: null, rank: null, ownerType: 'human', progress: null, updatedAt: null, dependsOn: [],
  frontmatter: { id, title: `Task ${id}`, status: 'Backlog' },
} as unknown as BoardTask);

beforeEach(() => {
  useStore.setState({
    projectName: 'beatcut', archivedTasks: [], drawerTaskId: null, drawerData: null, selectedTaskIds: [],
    columns: [{ name: 'Backlog', tasks: [boardTask('t96', ['Kandown', 'Player'])] }] as unknown as Column[],
  } as never);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe('card with several Elements (t96)', () => {
  it('shows all Element chips side by side', () => {
    act(() => root.render(h(ExtensionRuntimeProvider, null,
      h(Card, { task: boardTask('t96', ['Kandown', 'Player']), density: 'comfortable', columnName: 'Backlog', rangeIds: ['t96'] } as never))));
    const chips = Array.from(host.querySelectorAll('[data-card-properties] > *')).map(el => el.textContent);
    expect(chips).toContain('Kandown');
    expect(chips).toContain('Player');
  });
});

describe('Element picker in the open task (t96)', () => {
  const options = [
    { label: 'Export', count: 1 }, { label: 'Kandown', count: 4 }, { label: 'Player', count: 2 },
  ];
  let current: string[] = [];

  const render = (start: string[]) => {
    current = start;
    function Harness() {
      const [values, setValues] = useState(start);
      return h(ElementsPicker, { values, options, onChange: (next: string[]) => { current = next; setValues(next); } });
    }
    act(() => root.render(h(Harness)));
  };
  const chip = (name: string) => host.querySelector(`[data-element-chip="${name}"] button`) as HTMLElement;
  const add = () => host.querySelector('[data-element-add]') as HTMLElement;
  const option = (name: string) => host.querySelector(`[data-option="${name}"]`) as HTMLElement | null;
  const input = () => host.querySelector('[data-property="element"] input') as HTMLInputElement | null;
  const click = (el: Element, init: MouseEventInit = {}) => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, ...init })); });
  const key = (k: string, init: KeyboardEventInit = {}) => act(() => { input()!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })); });
  const type = (text: string) => act(() => {
    const field = input()!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });

  it('shows every chip and "+ Element" right of them', () => {
    render(['Kandown', 'Player']);
    const parts = Array.from(host.querySelector('[data-property="element"]')!.children).map(el => el.textContent);
    expect(parts).toEqual(['Kandown', 'Player', '+ Element']);
  });

  it('chosen Elements stay in the list with ✓', () => {
    render(['Kandown']);
    click(add());
    expect(option('Kandown')!.dataset.chosen).toBe('true');
    expect(option('Kandown')!.textContent).toContain('✓');
    expect(option('Player')!.dataset.chosen).toBe('false');
  });

  it('"+ Element", plain click: adds and closes', () => {
    render(['Kandown']);
    click(add());
    click(option('Player')!);
    expect(current).toEqual(['Kandown', 'Player']);
    expect(input()).toBeNull();
  });

  it('click on a chip, plain click on another Element: replaces that chip', () => {
    render(['Kandown', 'Player']);
    click(chip('Kandown'));
    click(option('Export')!);
    expect(current).toEqual(['Export', 'Player']);
  });

  it('plain click on a chosen Element removes it', () => {
    render(['Kandown', 'Player']);
    click(add());
    click(option('Player')!);
    expect(current).toEqual(['Kandown']);
    expect(input()).toBeNull();
  });

  it('Ctrl+click and ⌘+click add and remove, the list stays open', () => {
    render(['Kandown']);
    click(add());
    click(option('Player')!, { ctrlKey: true });
    expect(current).toEqual(['Kandown', 'Player']);
    expect(input()).not.toBeNull();
    click(option('Export')!, { metaKey: true });
    expect(current).toEqual(['Kandown', 'Player', 'Export']);
    click(option('Kandown')!, { metaKey: true });
    expect(current).toEqual(['Player', 'Export']);
    expect(option('Kandown')!.dataset.chosen).toBe('false');
    expect(input()).not.toBeNull();
  });

  it('Ctrl+click on a Mac (arrives as right click) toggles too; a plain right click does nothing', () => {
    render(['Kandown']);
    click(add());
    act(() => { option('Player')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, ctrlKey: true })); });
    expect(current).toEqual(['Kandown', 'Player']);
    expect(input()).not.toBeNull();
    act(() => { option('Export')!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); });
    expect(current).toEqual(['Kandown', 'Player']);
  });

  it('keyboard: Ctrl+Enter on the marked Element toggles and stays open, Enter picks and closes', () => {
    render(['Kandown']);
    click(add());
    key('ArrowDown'); // Export
    key('Enter', { ctrlKey: true });
    expect(current).toEqual(['Kandown', 'Export']);
    expect(input()).not.toBeNull();
    key('ArrowDown'); // Kandown
    key('Enter', { metaKey: true });
    expect(current).toEqual(['Export']);
    key('ArrowDown'); // Player
    key('Enter');
    expect(current).toEqual(['Export', 'Player']);
    expect(input()).toBeNull();
  });

  it('a typed new value: Ctrl+Enter adds it and keeps the list open', () => {
    render(['Kandown']);
    click(add());
    type('Timeline');
    key('Enter', { ctrlKey: true });
    expect(current).toEqual(['Kandown', 'Timeline']);
    expect(input()).not.toBeNull();
    expect(input()!.value).toBe('');
  });

  it('opened from a chip, "Remove" takes off only that chip', () => {
    render(['Kandown', 'Player']);
    click(chip('Player'));
    click(host.querySelector('[data-option-remove]')!);
    expect(current).toEqual(['Kandown']);
  });
});
