/**
 * @file Comments of the task itself, with the report of older tasks above (t149)
 * @description Last section of the open task, used by the desktop window and
 * the mobile drawer. New texts are comments; a task that already has a report
 * keeps its Report field above them (t149 Q.3).
 *
 * @functions
 *  → TaskComments: report (only when there is one) and the comments
 * @exports TaskComments
 * @see src/components/CommentThread.tsx
 */

import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { taskDraftKey } from '../lib/comment-drafts';
import { parseComments, serializeComments } from '../lib/comments';
import type { TaskFrontmatter } from '../lib/types';
import { CommentThread } from './CommentThread';
import { BlockNoteMarkdownEditor } from './ui/BlockNoteMarkdownEditor';

interface TaskCommentsProps {
  frontmatter: TaskFrontmatter;
  readOnly: boolean;
  onChange: (key: 'report' | 'comments', value: string) => void;
}

/** 📖 Mount it with the task id as key: whether there is a report is decided once, so emptying it does not take the field away while typing. */
export function TaskComments({ frontmatter, readOnly, onChange }: TaskCommentsProps) {
  const { t } = useTranslation();
  const report = typeof frontmatter.report === 'string' ? frontmatter.report : '';
  const [hadReport] = useState(report.trim() !== '');
  const comments = useMemo(() => parseComments(frontmatter.comments), [frontmatter.comments]);
  const heading = 'text-[12px] font-semibold uppercase tracking-wider text-fg-muted';

  return (
    <div className="flex flex-col gap-5">
      {(hadReport || report.trim() !== '') && (
        <div data-task-report>
          <div className={`${heading} mb-2`}>{t('drawer.report')}</div>
          <BlockNoteMarkdownEditor
            value={report}
            readOnly={readOnly}
            onChange={value => onChange('report', value)}
            placeholder={t('drawer.reportPlaceholder')}
            minHeight="120px"
          />
        </div>
      )}
      <div data-task-comments>
        <div className="mb-2 flex items-center gap-2">
          <span className={heading}>{t('comments.heading', 'Comments')}</span>
          <span className="text-[12px] text-fg-faint tabular-nums">{comments.length}</span>
        </div>
        <CommentThread
          comments={comments}
          readOnly={readOnly}
          draftKey={taskDraftKey(frontmatter.id)}
          onChange={next => onChange('comments', serializeComments(next))}
        />
      </div>
    </div>
  );
}
