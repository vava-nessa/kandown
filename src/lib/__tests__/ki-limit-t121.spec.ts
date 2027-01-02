/**
 * @file Ticket fields € limit, tokens, model, effort and the € column (t121)
 * @description
 *  → typing € computes the tokens at once and the other way round; only € is stored
 *  → the token number follows the model's price
 *  → the € column and the limit use the same amounts
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { KiRunSettings } from '../../components/KiRunSettings';
import { SessionsSection } from '../../components/SessionsSection';
import { initI18n } from '../i18n';
import { parseEurLimit, usedEur } from '../ki-limit';
import { parseSessions } from '../sessions';
import type { TaskFrontmatter } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const T107 = JSON.stringify({ id: 's107', last: '2026-12-21T13:00:52.957Z', input: 165, cacheWrite: 500974, cacheRead: 28972863, output: 72324, model: 'claude-opus-4-7' });

let root: Root | null = null;
let host: HTMLDivElement;
afterEach(() => { act(() => root?.unmount()); host.remove(); });
function render(element: ReturnType<typeof h>) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => root!.render(element));
}
function type(selector: string, text: string) {
  const field = host.querySelector<HTMLInputElement>(selector)!;
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, text);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const blur = (selector: string) => act(() => { host.querySelector(selector)!.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); });
const val = (selector: string) => host.querySelector<HTMLInputElement>(selector)!.value;

function fields(frontmatter: Partial<TaskFrontmatter>) {
  const changes: unknown[][] = [];
  render(h(KiRunSettings, { frontmatter: { id: 't1', ...frontmatter } as TaskFrontmatter, onChange: (key, value) => changes.push([key, value]) }));
  return changes;
}

describe('t121 ticket fields', () => {
  it('€ typed → tokens at once; stored when leaving the field', () => {
    const changes = fields({});
    expect(val('[data-ki-eur]')).toBe('');
    expect(val('[data-ki-tokens]')).toBe('');
    type('[data-ki-eur]', '2');
    // Opus 5.6, mix of the runs of 21.12.2026: 16.1746 $ for 15,716,452 tokens = 1.0291 per million.
    expect(val('[data-ki-tokens]')).toBe('1943k');
    expect(changes).toEqual([]);
    blur('[data-ki-eur]');
    expect(changes).toEqual([['eur_limit', 2]]);
  });

  it('tokens typed → € at once; only € is stored', () => {
    const changes = fields({});
    type('[data-ki-tokens]', '3M');
    expect(val('[data-ki-eur]')).toBe('3.09');
    blur('[data-ki-tokens]');
    expect(changes).toEqual([['eur_limit', 3.09]]);
  });

  it('emptied → general limit again', () => {
    const changes = fields({ eur_limit: '5' });
    expect(val('[data-ki-eur]')).toBe('5');
    type('[data-ki-eur]', '');
    expect(val('[data-ki-tokens]')).toBe('');
    blur('[data-ki-eur]');
    expect(changes).toEqual([['eur_limit', undefined]]);
  });

  it('a cheaper model gives more tokens for the same €; sessions of the ticket set the mix', () => {
    fields({ eur_limit: 2, model: 'claude-sonnet-5-6' });
    expect(val('[data-ki-tokens]')).toBe('3887k');
    act(() => root?.unmount()); host.remove();
    fields({ eur_limit: 21.31, sessions: T107 });
    expect(val('[data-ki-tokens]')).toBe('29553k');
  });

  it('model with prices and effort can be chosen and unset', () => {
    const changes = fields({ effort: 'high' });
    const model = host.querySelector<HTMLSelectElement>('[data-ki-model]')!;
    expect([...model.options].map(o => o.textContent)).toContain('Opus 5.6 (4 $ / 20 $ / 0.2 $)');
    act(() => { model.value = 'claude-opus-5-6'; model.dispatchEvent(new Event('change', { bubbles: true })); });
    const effort = host.querySelector<HTMLSelectElement>('[data-ki-effort]')!;
    expect(effort.value).toBe('high');
    act(() => { effort.value = ''; effort.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(changes).toEqual([['model', 'claude-opus-5-6'], ['effort', undefined]]);
  });

  it('accepted spellings of the € limit', () => {
    expect([2, '2', '2,50', '2.5 €', '', '0', 'viel', -1].map(parseEurLimit)).toEqual([2, 2, 2.5, 2.5, undefined, undefined, undefined, undefined]);
  });
});

describe('t121 € column', () => {
  it('shows the amount the limit counts, marked ≈ when none was written, and the own limit in the sum row', () => {
    render(h(SessionsSection, { taskId: 't1', value: T107, limit: 2, eurPerUsd: 0.9 }));
    const amount = usedEur(parseSessions(T107), 0.9).toFixed(2);
    expect(amount).toBe('19.17');
    expect(host.querySelectorAll('[data-session] td')[10]!.textContent).toBe(`≈ €${amount}`);
    expect(host.querySelectorAll('[data-sessions-total] td')[10]!.textContent).toBe(`≈ €${amount} of €2.00`);
  });
});
