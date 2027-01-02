/**
 * @file The two counts and the € amount of a ticket (t126)
 * @description DODs and questions are counted apart everywhere a ticket shows
 * a number, on cards and list rows each with its own bar. The € amount is "used / limit": the same sum as in the Sessions
 * table, and the limit the KI script checks (the ticket's own one, otherwise
 * the general one of ki.json). Its bar is as long as the budget is big and
 * filled by what is used (t151, src/lib/cost-bar.ts); it counts live during a run. Tickets without KI run and without own limit
 * show no amount.
 *
 * @functions
 *  → showsEur: has the ticket an amount to show
 *  → EurBar: bar and used € / limit, the numbers red from the limit on
 *  → CountBars: one bar with its number for the DODs, one for the questions
 *  → ChecklistCounts: "DOD 3/5 · Q 1/2" as text
 * @exports showsEur, EurBar, CountBars, ChecklistCounts
 */

import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { costBar } from '../lib/cost-bar';
import { parseEurLimit, shownEur, usedEur } from '../lib/ki-limit';
import { useLiveSessions } from '../lib/ki-live';
import { parseSessions } from '../lib/sessions';
import { useStore } from '../lib/store';
import type { TaskProgress } from '../lib/types';
import { loadGeneralEurLimit, useGeneralEurLimit } from '../lib/general-eur-limit';

/** A KI run or an own limit: there is an amount to show. */
export function showsEur(frontmatter: Record<string, unknown>): boolean {
  return parseSessions(frontmatter.sessions).length > 0 || parseEurLimit(frontmatter.eur_limit) !== undefined;
}

interface EurBarProps {
  taskId: string;
  frontmatter: Record<string, unknown>;
  /** card: whole euros, full width. row: whole euros, short bar. ticket: to the cent. */
  view: 'card' | 'row' | 'ticket';
  className?: string;
}

export function EurBar({ taskId, frontmatter, view, className = '' }: EurBarProps) {
  const { t, i18n } = useTranslation();
  const eurPerUsd = useStore(s => s.config.agent?.eurPerUsd);
  const general = useGeneralEurLimit(s => s.eur);
  const sessions = useLiveSessions(taskId, frontmatter.sessions);
  const own = parseEurLimit(frontmatter.eur_limit);
  const shown = showsEur(frontmatter);
  useEffect(() => { if (shown) void loadGeneralEurLimit(); }, [shown]);
  if (!shown) return null;
  const used = usedEur(sessions, eurPerUsd);
  const limit = own ?? general;
  // 📖 Amount and mark ("≥", "≈") as in the Sessions table; red follows the script's own check.
  const { eur, mark } = shownEur(sessions, eurPerUsd);
  const digits = view === 'ticket' ? 2 : 0;
  const amount = (value: number) => new Intl.NumberFormat(i18n.language || 'en', { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);
  const bar = costBar(used, limit);
  const track = view === 'row' ? 'h-[5px] w-16 flex-none' : view === 'card' ? 'h-[6px] min-w-0 flex-1' : 'h-[8px] min-w-0 flex-1';
  return (
    <div
      data-task-cost={view}
      className={`${view === 'row' ? 'inline-flex flex-none' : 'flex'} items-center gap-2 ${className}`}
      title={t('card.eurUsed', 'Used by KI runs / limit of this ticket')}
    >
      {/* 📖 The outer box is the longest possible bar; the bar itself is as long as the budget is big. */}
      <div className={track}>
        <div data-cost-track className="h-full overflow-hidden rounded-full bg-black/[0.1] dark:bg-white/[0.16]" style={{ width: `${bar.length.toFixed(1)}%` }}>
          <div
            data-cost-fill
            className="h-full rounded-full transition-[width,background-color] duration-300 ease-out"
            style={{ width: `${bar.filled.toFixed(1)}%`, backgroundColor: bar.color }}
          />
        </div>
      </div>
      {/* 📖 Fixed least width on cards: the same budget gives the same bar length on every card of the column. */}
      <span
        data-task-eur
        className={`font-mono leading-none tabular-nums whitespace-nowrap ${view === 'ticket' ? 'text-[12.5px]' : 'text-[11px]'} ${view === 'card' ? 'min-w-[88px] text-right' : ''} ${used >= limit ? 'font-semibold text-red-600 dark:text-red-400' : 'text-fg-muted'}`}
      >
        {mark ? `${mark} ` : ''}€ {amount(eur)} / {amount(limit)}
      </span>
    </div>
  );
}

function CountBar({ kind, label, count, className }: { kind: 'dods' | 'questions'; label: string; count: TaskProgress | null; className: string }) {
  const done = count?.done ?? 0;
  const total = count?.total ?? 0;
  const color = total > 0 && done === total ? '#22c55e' : kind === 'dods' ? '#737078' : '#3b82f6';
  // 📖 t154: the part still waiting for an answer is faintly red, so open questions differ from none at a glance.
  const track = kind === 'questions' && done < total ? 'bg-red-500/30 dark:bg-red-400/30' : 'bg-black/[0.06] dark:bg-white/[0.1]';
  return (
    <div data-count-bar={kind} data-count-empty={total === 0 || undefined} className="contents">
      {total === 0 ? (
        // 📖 None of the kind: the bar is only hinted at.
        <div className={`${className} rounded-full border border-dashed border-black/20 dark:border-white/25`} />
      ) : (
        <div className={`${className} overflow-hidden rounded-full ${track}`}>
          <div
            data-count-fill
            className="h-full rounded-full transition-[width] duration-300 ease-out"
            style={{ width: `${Math.round((done / total) * 100)}%`, backgroundColor: color }}
          />
        </div>
      )}
      <span className={`font-mono text-[11px] leading-none tabular-nums whitespace-nowrap ${total === 0 ? 'text-fg-faint' : 'text-fg-muted'}`}>
        {label} {done}/{total}
      </span>
    </div>
  );
}

/** 📖 t126: always both bars, so every ticket reads the same; `row` puts them side by side for the list. */
export function CountBars({ progress, questions, row = false }: { progress: TaskProgress | null; questions: TaskProgress | null; row?: boolean }) {
  const name = useStore(s => s.config.ui.checklistLabel === 'dod') ? 'DOD' : 'Subtasks';
  const bar = row ? 'h-[5px] w-8' : 'h-[6px] w-full';
  return (
    <div data-count-bars className={row ? 'inline-flex items-center gap-1.5 flex-none' : 'grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1'}>
      <CountBar kind="dods" label={name} count={progress} className={bar} />
      <CountBar kind="questions" label="Q" count={questions} className={bar} />
    </div>
  );
}

export function ChecklistCounts({ progress, questions }: { progress: TaskProgress | null; questions: TaskProgress | null }) {
  const { t } = useTranslation();
  const name = useStore(s => s.config.ui.checklistLabel === 'dod') ? 'DOD' : 'Subtasks';
  const parts = [
    ...(progress ? [`${name} ${progress.done}/${progress.total}`] : []),
    ...(questions ? [`Q ${questions.done}/${questions.total}`] : []),
  ];
  return <span data-checklist-counts>{parts.join(' · ')}</span>;
}
