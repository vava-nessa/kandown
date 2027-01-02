/**
 * @file Checkbox "AI works in this column (script)" in Settings (t107 Q.13 A)
 * @description Under each column's instruction field; on and off write
 * `aiWorks` into the column's settings, nothing else changes.
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../components/ui/BlockNoteMarkdownEditor', () => ({
  BlockNoteMarkdownEditor: () => h('div', { 'data-editor-stub': true }),
}));
import { normalizeKandownConfig } from '../config';
import { WorkOutputConfigurator } from '../../components/settings/WorkOutputConfigurator';
import type { ColumnAgentMeta } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let host: HTMLDivElement | null = null;

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
});

async function render(meta: Record<string, unknown>) {
  const config = normalizeKandownConfig({ board: { columns: ['Backlog', 'In Progress'], columnMeta: meta } });
  const onColumnMetaChange = vi.fn<(next: Record<string, ColumnAgentMeta>) => void>();
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(h(WorkOutputConfigurator, {
      config,
      columns: [],
      // 📖 A project folder without kandown_work.md (the view then starts empty).
      dirHandle: { getFileHandle: async () => { throw Object.assign(new Error('none'), { name: 'NotFoundError' }); } } as unknown as FileSystemDirectoryHandle,
      onChange: () => {},
      onWorkflowChange: () => {},
      onColumnMetaChange,
      toast: () => {},
      agentSettings: [],
      getConfigValue: () => undefined,
      handleChange: () => {},
      notificationPermission: 'default',
      onRequestNotificationPermission: () => {},
    }));
  });
  let tab: HTMLButtonElement | undefined;
  for (let i = 0; i < 50 && !tab; i++) {
    await act(async () => { await new Promise(done => setTimeout(done, 10)); });
    tab = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Kandown Work'));
  }
  if (!tab) throw new Error(host.innerHTML.slice(0, 300));
  await act(async () => { tab.click(); });
  return { onColumnMetaChange };
}

describe('column checkbox for the script (t107 Q.13 A)', () => {
  it('sits under the instruction field of every column and turns aiWorks on', async () => {
    const { onColumnMetaChange } = await render({ 'In Progress': { role: 'active', instructions: 'Entwickeln.' } });
    const label = host!.querySelector('[data-column-ai-works="In Progress"]')!;
    expect(label.textContent).toBe('AI works in this column (script)');
    expect(label.previousElementSibling?.tagName).toBe('TEXTAREA');
    expect(host!.querySelector('[data-column-ai-works="Backlog"]')).not.toBeNull();
    const box = label.querySelector('input')!;
    expect(box.checked).toBe(false);
    await act(async () => { box.click(); });
    expect(onColumnMetaChange.mock.calls[0][0]['In Progress']).toEqual({ role: 'active', instructions: 'Entwickeln.', aiWorks: true });
  });

  it('turns it off without leaving a false value behind', async () => {
    const { onColumnMetaChange } = await render({ 'In Progress': { role: 'active', aiWorks: true } });
    const box = host!.querySelector<HTMLInputElement>('[data-column-ai-works="In Progress"] input')!;
    expect(box.checked).toBe(true);
    await act(async () => { box.click(); });
    expect(onColumnMetaChange.mock.calls[0][0]['In Progress']).toEqual({ role: 'active' });
  });
});

describe('instruction field of a column (t107 DOD 1)', () => {
  it('keeps spaces and line breaks while typing, although every keystroke saves trimmed text', async () => {
    const saved: string[] = [];
    let config = normalizeKandownConfig({ board: { columns: ['In Progress'], columnMeta: { 'In Progress': { role: 'active' } } } });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    const draw = () => root!.render(h(WorkOutputConfigurator, {
      config,
      columns: [],
      dirHandle: { getFileHandle: async () => { throw Object.assign(new Error('none'), { name: 'NotFoundError' }); } } as unknown as FileSystemDirectoryHandle,
      onChange: () => {},
      onWorkflowChange: () => {},
      // 📖 Like the settings page: save, load again (trims), draw again.
      onColumnMetaChange: next => {
        config = normalizeKandownConfig({ board: { columns: ['In Progress'], columnMeta: next } });
        saved.push(config.board.columnMeta?.['In Progress']?.instructions ?? '');
        draw();
      },
      toast: () => {},
      agentSettings: [],
      getConfigValue: () => undefined,
      handleChange: () => {},
      notificationPermission: 'default',
      onRequestNotificationPermission: () => {},
    }));
    await act(async () => { draw(); });
    let tab: HTMLButtonElement | undefined;
    for (let i = 0; i < 50 && !tab; i++) {
      await act(async () => { await new Promise(done => setTimeout(done, 10)); });
      tab = [...host.querySelectorAll('button')].find(b => b.textContent?.includes('Kandown Work'));
    }
    await act(async () => { tab!.click(); });
    const field = () => host!.querySelector<HTMLTextAreaElement>('[data-column-ai-works="In Progress"]')!.previousElementSibling as HTMLTextAreaElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    const type = async (text: string) => {
      await act(async () => {
        setValue.call(field(), text);
        field().dispatchEvent(new Event('input', { bubbles: true }));
      });
    };
    await act(async () => { field().focus(); });
    await type('Entwickeln');
    await type('Entwickeln ');
    expect(field().value).toBe('Entwickeln ');
    await type('Entwickeln und testen.\n');
    expect(field().value).toBe('Entwickeln und testen.\n');
    await type('Entwickeln und testen.\nDann Review.');
    expect(saved.at(-1)).toBe('Entwickeln und testen.\nDann Review.');
    expect(saved).toContain('Entwickeln');
    await act(async () => { field().blur(); });
    expect(field().value).toBe('Entwickeln und testen.\nDann Review.');
  });
});
