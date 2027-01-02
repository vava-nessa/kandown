/**
 * @file An answered question is framed as a whole (t219)
 * @description
 *  → answered (option, own answer, older question without a choice): blue frame around the card
 *  → open, text without a chosen option, cleared answer: grey frame
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';

vi.mock('../../components/ui/BlockNoteMarkdownEditor', () => ({ BlockNoteMarkdownEditor: () => null }));

import { initI18n } from '../i18n';
import { QuestionCard } from '../../components/QuestionCard';
import type { Subtask } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const OPEN: Subtask = { done: false, text: 'Farbe?', question: 1, description: 'A: Blau\nB: Rot' };
const BLUE = 'border-[#4a8fe7]/40';

function Card({ start }: { start: Subtask }) {
  const [question, setQuestion] = useState(start);
  return h(QuestionCard, { question, onChange: setQuestion, onRemove: () => {} });
}

function mount(start: Subtask) {
  const host = document.createElement('div');
  const root = createRoot(host);
  act(() => root.render(h(Card, { start })));
  const card = host.querySelector<HTMLElement>('[data-question]')!;
  return {
    blue: () => card.classList.contains(BLUE) && !card.classList.contains('border-border'),
    click: (selector: string) => act(() => host.querySelector<HTMLElement>(selector)!.click()),
    unmount: () => act(() => root.unmount()),
  };
}

it('the frame turns blue with an answer and grey again when it is cleared', () => {
  const card = mount(OPEN);
  expect(card.blue()).toBe(false);
  card.click('[data-option="A"] button');
  expect(card.blue()).toBe(true);
  card.click('[data-clear-answer]');
  expect(card.blue()).toBe(false);
  card.unmount();
});

it.each([
  ['own answer', { ...OPEN, done: true, choice: 'other', answer: 'Gelb' }, true],
  ['older answer without a choice', { ...OPEN, done: true, answer: 'Gelb' }, true],
  ['text without a chosen option', { ...OPEN, answer: 'Gelb' }, false],
] as [string, Subtask, boolean][])('%s', (_name, question, blue) => {
  const card = mount(question);
  expect(card.blue()).toBe(blue);
  card.unmount();
});
