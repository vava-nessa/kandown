/**
 * @file Card and list row: DODs, questions and € apart (t126)
 * @description Two counts instead of one sum, and "used / limit" as the last
 * line of the card.
 *
 * @vitest-environment jsdom
 */
import { act, createElement as h } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Card } from '../../components/Card';
import { ExtensionRuntimeProvider } from '../../components/ExtensionRuntimeProvider';
import { ListRow } from '../../components/ListRow';
import { useGeneralEurLimit } from '../general-eur-limit';
import { parseTaskFile, taskToBoardTask } from '../parser';
import { useStore } from '../store';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

const BODY = '## Questions\n\n- [x] Q.1: a\n- [ ] Q.2: b\n\n## Subtasks\n\n- [x] eins\n- [ ] zwei\n- [ ] drei\n';
const SESSION = 'sessions: |\n  {"id":"a","input":1,"output":1,"eur":1.5}\n  {"id":"b","input":1,"output":1,"eur":0.25}\n';
const task = (fields: string, body: string) =>
  taskToBoardTask(parseTaskFile(`---\nid: t1\ntitle: x\nstatus: Todo\n${fields}---\n\n${body}`));

function render(view: 'card' | 'compact card' | 'row', fields: string, body = '') {
  const props = { task: task(fields, body), columnName: 'Todo', rangeIds: ['t1'], density: view === 'compact card' ? 'compact' : 'comfortable' };
  act(() => root.render(h(ExtensionRuntimeProvider, null, view === 'row' ? h(ListRow, props as never) : h(Card, props as never))));
}
const bar = (kind: string) => {
  const el = host.querySelector(`[data-count-bar="${kind}"]`)!;
  return { text: el.textContent, width: (el.querySelector('[data-count-fill]') as HTMLElement | null)?.style.width ?? 'hinted' };
};
const eur = () => host.querySelector('[data-task-eur]')?.textContent?.replace(/\u00a0/g, ' ');

beforeEach(() => {
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  const config = useStore.getState().config;
  useStore.setState({ config: { ...config, ui: { ...config.ui, checklistLabel: 'dod' } } });
  useGeneralEurLimit.setState({ eur: 2 });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

describe.each(['card', 'row'] as const)('%s', view => {
  it('DODs and questions have a bar each', () => {
    render(view, '', BODY);
    expect(bar('dods')).toEqual({ text: 'DOD 1/3', width: '33%' });
    expect(bar('questions')).toEqual({ text: 'Q 1/2', width: '50%' });
  });
  it('none of a kind: the bar is only hinted at; none done: an empty bar', () => {
    render(view, '', '## Subtasks\n\n- [ ] eins\n');
    expect(bar('dods')).toEqual({ text: 'DOD 0/1', width: '0%' });
    expect(bar('questions')).toEqual({ text: 'Q 0/0', width: 'hinted' });
    render(view, '');
    expect(bar('dods')).toEqual({ text: 'DOD 0/0', width: 'hinted' });
  });
  it('shows used € / general limit in whole euros (t151), or the own limit of the ticket', () => {
    render(view, SESSION);
    expect(eur()).toMatch(/€ 2 \/ 2$/);
    render(view, `${SESSION}eur_limit: 5\n`);
    expect(eur()).toMatch(/€ 2 \/ 5$/);
  });
  it('no KI run and no own limit: no amount', () => {
    render(view, '', BODY);
    expect(eur()).toBeUndefined();
  });
});

it('compact cards show the amount too; from the limit on it is red', () => {
  render('compact card', `${SESSION}eur_limit: 1.75\n`);
  expect(host.querySelector('[data-task-eur]')?.className).toContain('text-red-600');
});
