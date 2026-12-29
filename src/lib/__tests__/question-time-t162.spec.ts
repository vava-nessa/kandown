/**
 * @file Questions carry the time they were asked (t162)
 * @description
 *  → file: `[ASKED]` line, written for new questions and follow-ups, kept on every change
 *  → older questions without a time stay byte for byte as they are
 *  → card: time in the same format as a comment, nothing for older questions
 *
 * @vitest-environment jsdom
 */

import { act, createElement as h } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../components/ui/BlockNoteMarkdownEditor', () => ({ BlockNoteMarkdownEditor: () => null }));

import { initI18n } from '../i18n';
import { choose, insertQuestion, withQuestionAttachment } from '../questions';
import { extractSubtasks, injectSubtasks } from '../parser';
import { QuestionCard } from '../../components/QuestionCard';
import { CommentThread } from '../../components/CommentThread';
import type { Subtask } from '../types';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
initI18n('en');

const AT = '2026-12-28T17:40:00Z';
const OLD = ['## Questions', '', '- [ ] Q.1: Alt?', '  [ASSIGNEE] human', '  [DESC] A: eins', '', '## Subtasks', '', '- [ ] DOD'].join('\n');

afterEach(() => { vi.useRealTimers(); });

describe('file', () => {
  it('a new question and a follow-up get the time; the older question stays without', () => {
    vi.useFakeTimers({ now: new Date(AT) });
    const first = insertQuestion(extractSubtasks(OLD).subtasks, { done: false, text: 'Neu?' }).items;
    const body = injectSubtasks(OLD, insertQuestion(first, { done: false, text: 'Folge?' }, 1).items);
    expect(body).toBe(OLD.replace('  [DESC] A: eins\n', `  [DESC] A: eins\n- [ ] Q.1.1: Folge?\n  [ASKED] ${AT}\n- [ ] Q.2: Neu?\n  [ASKED] ${AT}\n`));
  });

  it('answering, clearing, reassigning and attaching keep the time', () => {
    const body = OLD.replace('Alt?\n', `Alt?\n  [ASKED] ${AT}\n`);
    const { subtasks: [question, dod], bodyWithoutSubtasks } = extractSubtasks(body);
    expect(question!.asked).toBe(AT);
    expect(bodyWithoutSubtasks).not.toContain('ASKED');
    for (const change of [
      choose(question!, 'A'),
      choose(choose(question!, 'A'), undefined),
      { ...question!, assignee: 'ki' as const },
      withQuestionAttachment(question!, 'a.png'),
    ]) {
      const saved = injectSubtasks(body, [change, dod!]);
      expect(saved.match(/\[ASKED\]/g)).toHaveLength(1);
      expect(extractSubtasks(saved).subtasks[0]!.asked).toBe(AT);
    }
  });

  it('an older question is written back unchanged and gets no time when answered', () => {
    const { subtasks } = extractSubtasks(OLD);
    expect(injectSubtasks(OLD, subtasks)).toBe(OLD);
    expect(injectSubtasks(OLD, [choose(subtasks[0]!, 'A'), subtasks[1]!])).not.toContain('ASKED');
  });
});

it('card: same time text as a comment, none for an older question', () => {
  const host = document.createElement('div');
  const root = createRoot(host);
  const card = (question: Subtask) => h(QuestionCard, { question, onChange: () => {}, onRemove: () => {} });
  const old: Subtask = { done: false, text: 'Alt?', question: 1 };
  act(() => root.render(h('div', null,
    card(old),
    card({ ...old, question: 2, asked: AT }),
    h(CommentThread, { comments: [{ author: 'KI', at: AT, text: 'x' }], onChange: () => {}, draftKey: 'x' }))));
  const times = Array.from(host.querySelectorAll('time'));
  expect(times).toHaveLength(2);
  expect(times[0]!.closest('[data-question]')!.getAttribute('data-question')).toBe('2');
  expect(times[0]!.textContent).toBe(times[1]!.textContent);
  expect(times[0]!.textContent).toContain('2026');
  act(() => root.unmount());
});
