/**
 * @file Assignee of a single DOD or question (t149)
 * @description Small select with Human, KI or nobody. Who is chosen does the
 * item and decides with the check whether it is good; it replaces marks such
 * as "[Human]" in the text.
 *
 * @functions
 *  → AssigneeSelect: the select, quiet while nobody is chosen
 * @exports AssigneeSelect
 */

import { useTranslation } from 'react-i18next';
import type { Subtask } from '../lib/types';

export function AssigneeSelect({ value, onChange }: { value: Subtask['assignee']; onChange: (value: Subtask['assignee']) => void }) {
  const { t } = useTranslation();
  const label = t('subtask.assignee', 'Assignee');
  return (
    <select
      data-item-assignee
      value={value ?? ''}
      title={label}
      aria-label={label}
      onChange={e => onChange((e.target.value || undefined) as Subtask['assignee'])}
      className={`h-[22px] flex-shrink-0 cursor-pointer appearance-none rounded-[5px] border border-border bg-transparent px-2 text-center text-[11.5px] outline-none hover:border-border-strong ${value ? 'text-fg' : 'text-fg-faint'}`}
    >
      <option value="">{t('subtask.nobody', '<none>')}</option>
      <option value="human">Human</option>
      <option value="ki">KI</option>
    </select>
  );
}
