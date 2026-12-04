/**
 * @file Subtasks open on hover, stay open when clicked
 * @description Hovering a subtask opens it, leaving it closes it at once (no
 * delay). A click pins it open until a click outside the Subtasks area;
 * several pinned subtasks stay open together.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from '../store';
import { SubtaskItem } from '../../components/SubtaskItem';
import { subtaskClickIsOutside } from '../subtask-open';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let outside: HTMLButtonElement;
let root: Root;

beforeEach(() => {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
  });
  const config = useStore.getState().config;
  useStore.setState({ config: { ...config, ui: { ...config.ui, textEditor: 'plain' } } });
  outside = document.createElement('button');
  document.body.appendChild(outside);
  host = document.createElement('div');
  host.setAttribute('data-task-section', 'subtasks');
  document.body.appendChild(host);
  root = createRoot(host);
  const noop = () => {};
  const item = (index: number, text: string) => h(SubtaskItem, {
    key: text, subtask: { text, done: false }, index,
    onToggle: noop, onChange: noop, onRemove: noop, onEnterAtEnd: noop, onDescriptionChange: noop, onReportChange: noop,
  } as never);
  act(() => root.render(h('div', null, item(0, 'A'), item(1, 'B'))));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  outside.remove();
  vi.unstubAllGlobals();
});

const rows = () => [...host.querySelectorAll<HTMLElement>('[data-subtask-open], .flex.flex-col.rounded-\\[6px\\]')];
const row = (i: number) => host.querySelectorAll<HTMLElement>('.flex.flex-col.rounded-\\[6px\\]')[i]!;
const state = () => [0, 1].map(i => row(i).dataset.subtaskOpen ?? 'closed');
const enter = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: outside })); });
const leave = (el: Element, to: Element = outside) => act(() => { el.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: to })); });
const press = (el: Element) => act(() => { el.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true })); });

describe('subtask open / close', () => {
  it('hover opens, leaving closes at once', () => {
    expect(rows().length).toBeGreaterThan(0);
    expect(state()).toEqual(['closed', 'closed']);
    enter(row(0));
    expect(state()).toEqual(['hover', 'closed']);
    leave(row(0), row(1));
    enter(row(1));
    expect(state()).toEqual(['closed', 'hover']);
    leave(row(1));
    expect(state()).toEqual(['closed', 'closed']);
  });

  it('a click pins; several stay open; a click outside the Subtasks area closes them', () => {
    enter(row(0));
    press(row(0).querySelector('span') ?? row(0));
    leave(row(0), row(1));
    enter(row(1));
    press(row(1).querySelector('span') ?? row(1));
    leave(row(1));
    expect(state()).toEqual(['pinned', 'pinned']);
    press(host);
    expect(state()).toEqual(['pinned', 'pinned']);
    press(outside);
    expect(state()).toEqual(['closed', 'closed']);
  });

  it("clicks into the editor's menus (outside the area) do not count", () => {
    const area = document.createElement('div');
    const menu = document.createElement('div');
    menu.className = 'bn-formatting-toolbar';
    document.body.append(area, menu);
    expect(subtaskClickIsOutside(menu, area)).toBe(false);
    expect(subtaskClickIsOutside(document.body, area)).toBe(true);
    area.remove();
    menu.remove();
  });
});
