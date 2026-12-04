/**
 * @file Filter row: reset "×" per property, separators
 * @description An "×" appears right of a property (Category, Element,
 * Priority) only while it has an active filter; it resets only that property.
 * The row starts with "Filter"; each property is a gray pill; no counts. The
 * gear at the right switches properties on/off (this browser), resetting a
 * hidden property's filter.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useStore } from '../store';
import { CategoryFilterRow } from '../../components/CategoryFilterRow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  const items = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, String(value)),
    removeItem: (key: string) => void items.delete(key),
  });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  const task = (id: string, category: string | null, element: string | null, priority: string | null) =>
    ({ id, title: id, category, element, priority, rank: null, checked: false, tags: [], assignee: null, ownerType: '', progress: null, frontmatter: {}, dependsOn: [], updatedAt: 0 });
  useStore.setState({
    projectName: 'test',
    columns: [{ name: 'Backlog', tasks: [task('t1', 'BUG', 'Export', 'P1'), task('t2', null, null, null)] }] as never,
  });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const filters = () => useStore.getState().filters;

describe('filter row', () => {
  it('shows "×" only for a property with a filter and resets only that one', () => {
    act(() => root.render(h(CategoryFilterRow)));
    expect(host.querySelectorAll('[data-clear-filter]')).toHaveLength(0);
    // 📖 "Filter", three gray pills (Category, Element, Priority), no counts.
    expect(host.textContent).toMatch(/^Filter/);
    expect([...host.querySelectorAll('[data-filter-group]')].map(g => (g as HTMLElement).dataset.filterGroup)).toEqual(['category', 'element', 'priority']);
    expect(host.querySelector('[data-category-key="bug"]')!.textContent).toBe('BUG');
    expect(host.querySelector('[data-priority-key="P1"]')!.textContent).toBe('P1');

    act(() => (host.querySelector('[data-category-key="bug"]') as HTMLButtonElement).click());
    act(() => (host.querySelector('[data-priority-key="P1"]') as HTMLButtonElement).click());
    expect([...host.querySelectorAll('[data-clear-filter]')].map(b => (b as HTMLElement).dataset.clearFilter)).toEqual(['category', 'priority']);

    act(() => (host.querySelector('[data-clear-filter="category"]') as HTMLButtonElement).click());
    expect(filters().category).toEqual([]);
    expect(filters().priorities).toEqual(['P1']);
    expect([...host.querySelectorAll('[data-clear-filter]')].map(b => (b as HTMLElement).dataset.clearFilter)).toEqual(['priority']);
  });

  it('the gear switches properties on/off, resets a hidden filter and is remembered', () => {
    act(() => root.render(h(CategoryFilterRow)));
    act(() => (host.querySelector('[data-element-key="export"]') as HTMLButtonElement).click());
    expect(filters().elements).toEqual(['Export']);
    act(() => (host.querySelector('[data-filter-gear]') as HTMLButtonElement).click());
    act(() => (host.querySelector('[data-filter-group-toggle="element"]') as HTMLInputElement).click());
    expect([...host.querySelectorAll('[data-filter-group]')].map(g => (g as HTMLElement).dataset.filterGroup)).toEqual(['category', 'priority']);
    expect(filters().elements).toEqual([]);
    act(() => root.render(null));
    act(() => root.render(h(CategoryFilterRow)));
    expect([...host.querySelectorAll('[data-filter-group]')].map(g => (g as HTMLElement).dataset.filterGroup)).toEqual(['category', 'priority']);
  });
});

