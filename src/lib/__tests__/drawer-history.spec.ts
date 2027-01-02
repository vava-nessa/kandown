/**
 * @file Task window undo history tests
 * @description One Cmd+Z history for the whole open task. Regression: typing a
 * subtask, checking it, then pressing Cmd+Z twice emptied the text and left a
 * checked, empty subtask, because the checkbox was not undoable at all.
 */

import { describe, expect, it } from 'vitest';
import { changePath, emptyHistory, GROUP_MS, MAX_STEPS, recordChange, redoStep, undoStep, type DrawerHistory } from '../drawer-history';

interface Window {
  frontmatter: { title: string; category?: string };
  subtasks: { done: boolean; text: string }[];
  body: string;
}

const start: Window = { frontmatter: { title: 'Task' }, subtasks: [], body: 'Stored text' };

/** Applies a sequence of edits like the UI does: record, then replace. */
function edit(history: DrawerHistory<Window>, state: Window, change: (w: Window) => Window, at: number) {
  const next = change(state);
  return { history: recordChange(history, state, next, at), state: next };
}

function undo(history: DrawerHistory<Window>, state: Window) {
  const step = undoStep(history, state);
  if (!step) throw new Error('nothing to undo');
  return step;
}

describe('changePath', () => {
  it('names the first differing field, down to a subtask checkbox', () => {
    const checked = { ...start, subtasks: [{ done: true, text: 'a' }] };
    const open = { ...start, subtasks: [{ done: false, text: 'a' }] };
    expect(changePath(open, checked)).toBe('subtasks.0.done');
    expect(changePath(start, { ...start, body: 'x' })).toBe('body');
    expect(changePath(start, { ...start, frontmatter: { title: 'New' } })).toBe('frontmatter.title');
    expect(changePath(start, { ...start, subtasks: [{ done: false, text: '' }] })).toBe('subtasks');
    expect(changePath(start, { ...start })).toBeNull();
  });
});

describe('recordChange + undoStep: whole-window undo', () => {
  it('undoes the checkbox, then the text, then the new subtask (the reported case)', () => {
    let h = emptyHistory<Window>();
    let s = start;
    ({ history: h, state: s } = edit(h, s, w => ({ ...w, subtasks: [{ done: false, text: '' }] }), 0));
    for (const [i, text] of ['F', 'Fa', 'Far', 'Farbe'].entries()) {
      ({ history: h, state: s } = edit(h, s, w => ({ ...w, subtasks: [{ done: false, text }] }), 100 + i * 100));
    }
    ({ history: h, state: s } = edit(h, s, w => ({ ...w, subtasks: [{ done: true, text: 'Farbe' }] }), 600));

    ({ history: h, state: s } = undo(h, s));
    expect(s.subtasks).toEqual([{ done: false, text: 'Farbe' }]);
    ({ history: h, state: s } = undo(h, s));
    expect(s.subtasks).toEqual([{ done: false, text: '' }]);
    ({ history: h, state: s } = undo(h, s));
    expect(s.subtasks).toEqual([]);
    expect(undoStep(h, s)).toBeNull();
  });

  it('groups typing without a pause into one step and splits it after a pause', () => {
    let h = emptyHistory<Window>();
    let s = start;
    ({ history: h, state: s } = edit(h, s, w => ({ ...w, body: 'Stored text a' }), 0));
    ({ history: h, state: s } = edit(h, s, w => ({ ...w, body: 'Stored text ab' }), 300));
    ({ history: h, state: s } = edit(h, s, w => ({ ...w, body: 'Stored text ab c' }), 300 + GROUP_MS + 1));
    expect(h.past).toHaveLength(2);
    ({ history: h, state: s } = undo(h, s));
    expect(s.body).toBe('Stored text ab');
    ({ history: h, state: s } = undo(h, s));
    expect(s.body).toBe('Stored text');
  });

  it('starts a new step when typing moves to another field', () => {
    let h = emptyHistory<Window>();
    let s = start;
    ({ history: h, state: s } = edit(h, s, w => ({ ...w, body: 'Stored text!' }), 0));
    ({ history: h, state: s } = edit(h, s, w => ({ ...w, frontmatter: { title: 'Task 2' } }), 100));
    ({ history: h, state: s } = undo(h, s));
    expect(s).toEqual({ ...start, body: 'Stored text!' });
  });

  it('never undoes past the state the task was opened with', () => {
    let h = emptyHistory<Window>();
    let s = start;
    ({ history: h, state: s } = edit(h, s, w => ({ ...w, body: '' }), 0));
    ({ history: h, state: s } = undo(h, s));
    expect(s).toEqual(start);
    expect(undoStep(h, s)).toBeNull();
  });

  it('redoes what was undone, and a new edit clears the redo steps', () => {
    let h = emptyHistory<Window>();
    let s = start;
    ({ history: h, state: s } = edit(h, s, w => ({ ...w, subtasks: [{ done: false, text: 'a' }] }), 0));
    ({ history: h, state: s } = undo(h, s));
    const redone = redoStep(h, s);
    expect(redone?.state.subtasks).toEqual([{ done: false, text: 'a' }]);
    ({ history: h, state: s } = undo(redone!.history, redone!.state));
    ({ history: h, state: s } = edit(h, s, w => ({ ...w, body: 'other' }), 5000));
    expect(redoStep(h, s)).toBeNull();
  });

  it('ignores updates that change nothing', () => {
    const h = recordChange(emptyHistory<Window>(), start, { ...start }, 0);
    expect(h.past).toHaveLength(0);
  });

  it('keeps at most MAX_STEPS steps', () => {
    let h = emptyHistory<Window>();
    let s = start;
    for (let i = 0; i < MAX_STEPS + 20; i++) {
      ({ history: h, state: s } = edit(h, s, w => ({ ...w, subtasks: [...w.subtasks, { done: false, text: '' }] }), i));
    }
    expect(h.past).toHaveLength(MAX_STEPS);
  });
});
