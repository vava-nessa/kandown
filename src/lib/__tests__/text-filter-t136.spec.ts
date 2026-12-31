/**
 * @file Text filter of the filter row (t136)
 * @description The "Text" pill finds tasks by a piece of text, with "Match
 * case" and seven places to search (t217: ticket number and dependencies), each on or off. Covers the matching rules,
 * the texts the store collects on a board load, the pill itself, the gear and
 * the remembered choice.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { extractSubtasks, parseTaskFile } from '../parser';
import { useStore } from '../store';
import {
  buildTaskTexts, DEFAULT_TEXT_FILTER, passesTextFilter, readTextFilter, TEXT_SECTIONS,
  type TextFilter, type TextSection,
} from '../text-filter';
import { CategoryFilterRow } from '../../components/CategoryFilterRow';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const FILE = `---
id: t161
title: Alpha Titel
status: Todo
report: |
  Echo Bericht
---
Bravo Beschreibung

## Questions

- [ ] Q.1: Delta Frage
  [ANSWER] Golf Antwort

## Subtasks

- [ ] Charlie Aufgabe
  [REPORT] Hotel Notiz
`;

const { frontmatter, body } = parseTaskFile(FILE);
const { subtasks, bodyWithoutSubtasks } = extractSubtasks(body);
const texts = buildTaskTexts([{ frontmatter, subtasks, body: bodyWithoutSubtasks }]);
const task = { id: 't161', title: 'Alpha Titel', dependsOn: ['t89', 't77'] };

const only = (...on: TextSection[]) =>
  Object.fromEntries(TEXT_SECTIONS.map(section => [section, on.includes(section)])) as Record<TextSection, boolean>;
const passes = (text: string, change: Partial<TextFilter> = {}) =>
  passesTextFilter(task, { ...DEFAULT_TEXT_FILTER, text, ...change }, texts);

describe('passesTextFilter', () => {
  const words: Record<TextSection, string[]> = {
    ticket: ['161', 't161', 'T161'], dependencies: ['89', 't77'],
    title: ['Alpha'], description: ['Bravo'], subtasks: ['Charlie', 'Hotel'], questions: ['Delta', 'Golf'], report: ['Echo'],
  };
  for (const section of TEXT_SECTIONS) {
    it(`finds text of "${section}" only while that place is on`, () => {
      const others = TEXT_SECTIONS.filter(entry => entry !== section);
      for (const word of words[section]) {
        expect(passes(word, { sections: only(section) })).toBe(true);
        expect(passes(word, { sections: only(...others) })).toBe(false);
      }
    });
  }

  it('finds the ticket by its number even when the board has no texts for it', () => {
    expect(passesTextFilter(task, { ...DEFAULT_TEXT_FILTER, text: '161' }, new Map())).toBe(true);
    expect(passes('162')).toBe(false);
  });

  it('minds upper and lower case only with "Match case"', () => {
    expect(passes('bravo')).toBe(true);
    expect(passes('bravo', { matchCase: true })).toBe(false);
    expect(passes('Bravo', { matchCase: true })).toBe(true);
  });

  it('searches the text as one string and takes special characters literally', () => {
    expect(passes('bravo beschreibung')).toBe(true);
    expect(passes('beschreibung bravo')).toBe(false);
    expect(passes('b.avo')).toBe(false);
  });

  it('does not find the headings of the lists', () => {
    expect(passes('questions')).toBe(false);
    expect(passes('subtasks')).toBe(false);
  });

  it('filters nothing without a text or without a place to search', () => {
    expect(passes('  ')).toBe(true);
    expect(passes('zzz', { sections: only() })).toBe(true);
    expect(passes('zzz')).toBe(false);
  });
});

describe('text pill', () => {
  let host: HTMLDivElement;
  let root: Root;
  const text = () => useStore.getState().filters.text;
  const el = <T extends HTMLElement>(selector: string) => host.querySelector(selector) as T;
  const type = (value: string) => act(() => {
    const input = el<HTMLInputElement>('[data-text-filter]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });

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
    useStore.setState({ projectName: 'test', columns: [{ name: 'Todo', tasks: [] }] as never });
    act(() => root.render(h(CategoryFilterRow)));
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  it('writes text and options to the filter, "×" resets only the text', () => {
    type('Bravo');
    act(() => el('[data-text-option="matchCase"]').click());
    act(() => el('[data-text-option="report"]').click());
    expect(text()).toEqual({ text: 'Bravo', matchCase: true, sections: only('ticket', 'title', 'description', 'subtasks', 'questions', 'dependencies') });
    act(() => el('[data-clear-filter="text"]').click());
    expect(text().text).toBe('');
    expect(text().matchCase).toBe(true);
    expect(text().sections.report).toBe(false);
  });

  it('is remembered per board', () => {
    type('Bravo');
    act(() => el('[data-text-option="title"]').click());
    act(() => root.render(null));
    act(() => useStore.setState(state => ({ filters: { ...state.filters, text: DEFAULT_TEXT_FILTER } })));
    act(() => root.render(h(CategoryFilterRow)));
    expect(text().text).toBe('Bravo');
    expect(text().sections.title).toBe(false);
    expect(readTextFilter('other')).toEqual(DEFAULT_TEXT_FILTER);
  });

  it('switches the new places on for a choice remembered before they existed', () => {
    localStorage.setItem('kandown:text-filter:old', JSON.stringify({ text: '161', matchCase: false, sections: { title: false } }));
    expect(readTextFilter('old').sections).toEqual({ ...DEFAULT_TEXT_FILTER.sections, title: false });
  });

  it('the gear hides the pill, resets its text and is remembered', () => {
    type('Bravo');
    act(() => el('[data-filter-gear]').click());
    act(() => el('[data-filter-group-toggle="text"]').click());
    expect(el('[data-filter-group="text"]')).toBeNull();
    expect(text().text).toBe('');
    act(() => root.render(null));
    act(() => root.render(h(CategoryFilterRow)));
    expect(el('[data-filter-group="text"]')).toBeNull();
  });

  it('"clear filters" of the header empties the text, the options stay', () => {
    type('Bravo');
    act(() => el('[data-text-option="matchCase"]').click());
    act(() => useStore.getState().clearFilters());
    expect(text().text).toBe('');
    expect(text().matchCase).toBe(true);
  });
});
