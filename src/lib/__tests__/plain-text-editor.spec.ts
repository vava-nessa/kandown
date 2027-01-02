/**
 * @file "Pure text" setting tests
 * @description Setting "Text fields in a task" (config.ui.textEditor): 'plain'
 * replaces the BlockNote editor (menus at the line start, toolbar on selection)
 * with a plain text field that shows and saves the markdown as stored.
 * Default stays 'extended'.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeKandownConfig } from '../config';
import { DEFAULT_CONFIG } from '../types';
import { takeIncomingText } from '../plain-text-sync';
import { readTextView, TEXT_VIEW_STORAGE_KEY, writeTextView } from '../text-view';
import { useStore } from '../store';
import { PlainMarkdownEditor } from '../../components/ui/PlainMarkdownEditor';
import { BlockNoteMarkdownEditor } from '../../components/ui/BlockNoteMarkdownEditor';
import { PropertyPicker } from '../../components/PropertyPicker';

// 📖 The preview renders BlockNote read only; its mantine view needs a real
// browser, so it is replaced by a stub that shows the markdown it got.
vi.mock('@blocknote/mantine', () => ({
  BlockNoteView: () => h('div', { className: 'bn-preview-stub' }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** 📖 Types like a user: React only sees value changes made through the native setter. */
function type(field: HTMLTextAreaElement, text: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
  act(() => {
    setter.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

describe('setting ui.textEditor', () => {
  it('defaults to extended and keeps only the two known values', () => {
    expect(DEFAULT_CONFIG.ui.textEditor).toBe('extended');
    expect(normalizeKandownConfig({}).ui.textEditor).toBe('extended');
    expect(normalizeKandownConfig({ ui: { textEditor: 'plain' } }).ui.textEditor).toBe('plain');
    expect(normalizeKandownConfig({ ui: { textEditor: 'fancy' } }).ui.textEditor).toBe('extended');
  });
});

describe('takeIncomingText', () => {
  it('ignores the echo of the own typing and trailing whitespace, takes real changes', () => {
    expect(takeIncomingText('Hallo\n', 'Hallo')).toBe(false);
    expect(takeIncomingText('A\n  \nB', 'A\n\nB')).toBe(false);
    expect(takeIncomingText('Hallo', 'Hallo Welt')).toBe(true);
    expect(takeIncomingText('', null)).toBe(false);
  });
});

describe('PlainMarkdownEditor', () => {
  it('shows the markdown as stored and saves what is typed unchanged', () => {
    const onChange = vi.fn();
    act(() => root.render(h(PlainMarkdownEditor, { value: '## Titel\n- Punkt', onChange })));
    const field = host.querySelector('textarea')!;
    expect(field.value).toBe('## Titel\n- Punkt');
    type(field, '## Titel\n- Punkt\n- noch einer');
    expect(onChange).toHaveBeenLastCalledWith('## Titel\n- Punkt\n- noch einer');
  });

  it('takes a new value from outside (Cmd+Z of the window, another task), but not its own echo', () => {
    const onChange = vi.fn();
    act(() => root.render(h(PlainMarkdownEditor, { value: 'alt', onChange })));
    const field = host.querySelector('textarea')!;
    type(field, 'alt neu ');
    act(() => root.render(h(PlainMarkdownEditor, { value: 'alt neu', onChange })));
    expect(field.value).toBe('alt neu ');
    act(() => root.render(h(PlainMarkdownEditor, { value: 'alt', onChange })));
    expect(field.value).toBe('alt');
  });

  it('is read-only while the task is locked', () => {
    act(() => root.render(h(PlainMarkdownEditor, { value: 'x', readOnly: true, onChange: () => {} })));
    expect(host.querySelector('textarea')!.readOnly).toBe(true);
  });
});

describe('BlockNoteMarkdownEditor with "Pure text"', () => {
  it('renders the plain field (no BlockNote menus) for editing surfaces', () => {
    const config = useStore.getState().config;
    act(() => useStore.setState({ config: { ...config, ui: { ...config.ui, textEditor: 'plain' } } }));
    act(() => root.render(h(BlockNoteMarkdownEditor, { value: 'Text', onChange: () => {} })));
    expect(host.querySelector('textarea.kd-plain-editor')).not.toBeNull();
    expect(host.querySelector('.bn-container, .bn-editor')).toBeNull();
    act(() => root.render(null));
    act(() => useStore.setState({ config }));
  });
});

describe('Write | Preview tabs (Pure text)', () => {
  function plainMode() {
    const config = useStore.getState().config;
    act(() => useStore.setState({ config: { ...config, ui: { ...config.ui, textEditor: 'plain' } } }));
    return () => {
      act(() => root.render(null));
      act(() => useStore.setState({ config }));
    };
  }

  // 📖 jsdom without a page URL has no localStorage: a small in-memory one.
  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, String(value)),
      removeItem: (key: string) => void items.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('remembers the last chosen view, write when none', () => {
    expect(readTextView()).toBe('write');
    writeTextView('preview');
    expect(readTextView()).toBe('preview');
    localStorage.setItem(TEXT_VIEW_STORAGE_KEY, 'odd');
    expect(readTextView()).toBe('write');
  });

  it('switches one field to the read-only preview and back, and remembers it for the next task', () => {
    const restore = plainMode();
    act(() => root.render(h('div', null,
      h(BlockNoteMarkdownEditor, { value: '## A', onChange: () => {} }),
      h(BlockNoteMarkdownEditor, { value: 'B', onChange: () => {} }),
    )));
    const tabs = host.querySelectorAll<HTMLButtonElement>('button[data-text-view="preview"]');
    expect(tabs).toHaveLength(2);
    act(() => tabs[0].click());
    // 📖 Only the clicked field switches: one preview, the other field still writes.
    expect(host.querySelectorAll('.kd-plain-preview')).toHaveLength(1);
    expect(host.querySelectorAll('textarea.kd-plain-editor')).toHaveLength(1);
    expect(host.querySelector('.kd-plain-preview .bn-preview-stub')).not.toBeNull();
    expect(readTextView()).toBe('preview');

    // A task opened later starts with the remembered view.
    act(() => root.render(null));
    act(() => root.render(h(BlockNoteMarkdownEditor, { value: 'C', onChange: () => {} })));
    expect(host.querySelector('.kd-plain-preview')).not.toBeNull();
    expect(host.querySelector('textarea')).toBeNull();

    act(() => host.querySelector<HTMLButtonElement>('button[data-text-view="write"]')!.click());
    expect(host.querySelector<HTMLTextAreaElement>('textarea.kd-plain-editor')!.value).toBe('C');
    expect(readTextView()).toBe('write');
    restore();
  });
});

describe('text view setting (Pure text): tabs, split, auto', () => {
  function withView(textView: 'tabs' | 'split' | 'auto') {
    const config = useStore.getState().config;
    act(() => useStore.setState({ config: { ...config, ui: { ...config.ui, textEditor: 'plain', textView } } }));
    return () => {
      act(() => root.render(null));
      act(() => useStore.setState({ config }));
    };
  }

  beforeEach(() => {
    const items = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, String(value)),
      removeItem: (key: string) => void items.delete(key),
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('defaults to tabs and keeps only the three known values', () => {
    expect(DEFAULT_CONFIG.ui.textView).toBe('tabs');
    expect(normalizeKandownConfig({ ui: { textView: 'split' } }).ui.textView).toBe('split');
    expect(normalizeKandownConfig({ ui: { textView: 'auto' } }).ui.textView).toBe('auto');
    expect(normalizeKandownConfig({ ui: { textView: 'odd' } }).ui.textView).toBe('tabs');
  });

  it('split: write left, preview right from 500px field width; narrower falls back to tabs', () => {
    let width = 600;
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ width } as DOMRect));
    const restore = withView('split');
    act(() => root.render(h(BlockNoteMarkdownEditor, { value: '## A', onChange: () => {} })));
    expect(host.querySelector('[data-text-layout="split"] textarea.kd-plain-editor')).not.toBeNull();
    expect(host.querySelector('[data-text-layout="split"] .kd-plain-preview')).not.toBeNull();
    act(() => root.render(null));
    width = 400;
    act(() => root.render(h(BlockNoteMarkdownEditor, { value: '## A', onChange: () => {} })));
    expect(host.querySelector('[data-text-layout="split"]')).toBeNull();
    expect(host.querySelector('button[data-text-view="preview"]')).not.toBeNull();
    rect.mockRestore();
    restore();
  });

  it('auto: preview first, a click writes (cursor in the field), leaving the field shows the preview again', () => {
    const restore = withView('auto');
    act(() => root.render(h(BlockNoteMarkdownEditor, { value: 'Text', onChange: () => {} })));
    expect(host.querySelector('[data-text-layout="auto-preview"] .kd-plain-preview')).not.toBeNull();
    expect(host.querySelector('textarea')).toBeNull();
    act(() => (host.querySelector('[data-text-layout="auto-preview"] [role="button"]') as HTMLElement).click());
    const field = host.querySelector('textarea.kd-plain-editor') as HTMLTextAreaElement;
    expect(field).not.toBeNull();
    expect(document.activeElement).toBe(field);
    act(() => { field.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body })); });
    expect(host.querySelector('[data-text-layout="auto-preview"]')).not.toBeNull();
    restore();
  });
});

describe('Category / Element list: arrow keys and Enter', () => {
  it('arrow down marks entries, Enter picks the marked one like a click; up goes back to the text field', () => {
    const picked: string[] = [];
    act(() => root.render(h(PropertyPicker, {
      label: 'Category', name: 'category', value: 'BUG',
      options: [{ label: 'BUG', count: 2 }, { label: 'FEATURE', count: 1 }, { label: 'OPTIK', count: 1 }],
      normalize: (v: string) => v.trim().toUpperCase(),
      onChange: (v: string) => picked.push(v),
      renderValue: (v: string, open: () => void) => h('button', { 'data-open': true, onClick: open }, v),
    })));
    act(() => (host.querySelector('[data-open]') as HTMLButtonElement).click());
    const input = host.querySelector('[data-property] input') as HTMLInputElement;
    const key = (k: string) => act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); });
    key('ArrowDown');
    key('ArrowDown');
    expect(host.querySelector('[data-active="true"]')?.getAttribute('data-option')).toBe('FEATURE');
    key('Enter');
    expect(picked).toEqual(['FEATURE']);

    act(() => (host.querySelector('[data-open]') as HTMLButtonElement).click());
    const again = host.querySelector('[data-property] input') as HTMLInputElement;
    const key2 = (k: string) => act(() => { again.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true })); });
    for (let i = 0; i < 6; i++) key2('ArrowDown');
    expect(host.querySelector('[data-active="true"]')?.hasAttribute('data-option-remove')).toBe(true);
    key2('Enter');
    expect(picked).toEqual(['FEATURE', '']);
  });

  it('t96: arrow keys turn the mouse highlight off until the mouse moves again', () => {
    act(() => root.render(h(PropertyPicker, {
      label: 'Element', name: 'element', value: '',
      options: [{ label: 'Kandown', count: 2 }, { label: 'Player', count: 1 }],
      normalize: (v: string) => v.trim(),
      onChange: () => {},
      renderValue: (v: string) => h('span', null, v),
    })));
    act(() => (host.querySelector('[data-property] button') as HTMLButtonElement).click());
    const input = host.querySelector('[data-property] input') as HTMLInputElement;
    const hoverable = () => Array.from(host.querySelectorAll('[data-option]')).every(el => el.className.includes('hover:bg-'));
    expect(hoverable()).toBe(true);
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })); });
    expect(hoverable()).toBe(false);
    expect(host.querySelectorAll('[data-active="true"]').length).toBe(1);
    act(() => { host.querySelector('[data-option="Player"]')!.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); });
    expect(hoverable()).toBe(true);
  });
});

