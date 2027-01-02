/**
 * @file Section headings and the description (t156)
 * @description The headings `## Subtasks` and `## Questions` belong to the file,
 * not to the description field: they are left out when a task is read and
 * written again when it is saved.
 */

import { describe, expect, it } from 'vitest';
import { extractSubtasks, injectSubtasks } from '../parser';

const read = (body: string) => extractSubtasks(body).bodyWithoutSubtasks;
const save = (body: string) => {
  const { subtasks, bodyWithoutSubtasks } = extractSubtasks(body);
  return injectSubtasks(bodyWithoutSubtasks, subtasks);
};

const FULL = 'Text\n\n- Punkt\n\n## Questions\n\n- [ ] Q.1: Frage?\n  [DESC] A: Ja\n\n## Subtasks\n\n- [ ] eins\n- [x] zwei';

describe('section headings in the description (t156)', () => {
  it('leaves both headings out of the description', () => {
    expect(read(FULL)).toBe('Text\n\n- Punkt');
  });

  it('writes both headings again on save, unchanged after several rounds', () => {
    expect(save(FULL)).toBe(FULL);
    expect(save(save(FULL))).toBe(FULL);
  });

  it('keeps a space at the end of the last answer', () => {
    const body = 'Text\n\n## Questions\n\n- [x] Q.1: Frage?\n  [ANSWER] ja \n\n## Subtasks\n\n- [ ] eins';
    expect(save(body)).toBe(body);
  });

  it('leaves out headings of empty sections, also without any text', () => {
    expect(read('Text\n\n## Subtasks\n\n')).toBe('Text');
    expect(read('## Questions\n\n## Subtasks\n')).toBe('');
    expect(save('Text\n\n## Questions\n\n## Subtasks\n')).toBe('Text');
  });

  it('keeps text typed below a heading, and sections after it', () => {
    expect(read('Text\n\n## Subtasks\n\n- [ ] eins\n\nNotiz\n\n## Report\n\nFertig')).toBe('Text\n\nNotiz\n\n## Report\n\nFertig');
    const saved = save('Text\n\n## Subtasks\n\n- [ ] eins\n\nNotiz\n\n## Report\n\nFertig');
    expect(saved).toBe('Text\n\nNotiz\n\n## Report\n\nFertig\n\n## Subtasks\n\n- [ ] eins');
    expect(save(saved)).toBe(saved);
  });

  it('keeps headings with another wording and headings in a code block', () => {
    for (const body of ['Text\n\n## Critères\n\n- [ ] eins', 'Text\n\n## Subtasks (v2)\n\n- [ ] eins']) {
      expect(save(body)).toBe(body);
    }
    const example = '```\n## Subtasks\n```\n\nText';
    expect(read(example)).toBe(example);
  });
});
