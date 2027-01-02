/**
 * @file Sessions of the open task (t102, t107)
 * @description The section between attachments and report: one row per run
 * of a KI session (oldest first, t107 Q.38 B), all twelve columns side by side (t102 Q.11 B), and
 * a sum row. When the task window is too narrow, the table scrolls sideways.
 * A session paused by the usage limit is tinted like in the t107 example
 * (t107-sessions-pausiert.png). Read-only: the KI script writes the records
 * (src/lib/sessions.ts, src/cli/lib/ki/session-log.ts). Hidden when the task
 * has no sessions.
 *
 * Above the table stands the cost bar of the card, here to the cent (t151).
 *
 * While a run of the KI script is on, an hourglass turns in the row of its
 * session; a click shows live what the run does (t128 Q.1). The daemon is only
 * asked while the note says that a run may be on.
 *
 * @functions
 *  → SessionsSection — table with sum row
 *  → useLiveRun: asks the daemon for the live run every two seconds
 *  → freshSessions: the sessions as the board has them now
 * @exports freshSessions, SessionsSection
 */

import { useEffect, useRef, useState } from 'react';
import { IconHourglass } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { readLiveRun } from '../lib/filesystem';
import type { LiveRun } from '../lib/live-run';
import { formatEuro, parseEurLimit, shownEur } from '../lib/ki-limit';
import { useLiveSessions } from '../lib/ki-live';
import type { Column } from '../lib/types';
import { formatModelName, formatTokenCount, sumSessions } from '../lib/sessions';
import { EurBar } from './TaskCounts';

interface SessionsSectionProps {
  taskId: string;
  /** The `sessions` frontmatter value. */
  value: unknown;
  /** The `eur_limit` frontmatter value (t121), shown in the sum row. */
  limit?: unknown;
  /** "Euro per US dollar" from Settings. */
  eurPerUsd?: number;
}

function formatWhen(iso: string, language: string): string {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(language, {
    day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit',
  }).format(date);
}

function formatTime(iso: string, language: string): string {
  return new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
}

/**
 * 📖 t128: the open task keeps the state it was opened with, the board behind it reloads. The sessions are only
 * shown, never edited, so they come from the board: a run that starts now is visible at once.
 */
export function freshSessions(columns: Column[], taskId: string | null, opened: unknown): unknown {
  const task = columns.flatMap(c => c.tasks).find(entry => entry.id === taskId);
  return task?.frontmatter?.sessions ?? opened;
}

const POLL_MS = 2000;

/** The run that is on for this ticket; null when none is. Asks only while `maybe` is true. */
function useLiveRun(taskId: string, maybe: boolean): LiveRun | null {
  const [run, setRun] = useState<LiveRun | null>(null);
  useEffect(() => {
    setRun(null);
    if (!maybe) return;
    let ended = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const ask = async () => {
      const next = await readLiveRun(taskId).catch(() => null);
      if (ended) return;
      setRun(next);
      timer = setTimeout(ask, POLL_MS);
    };
    void ask();
    return () => { ended = true; clearTimeout(timer); };
  }, [taskId, maybe]);
  return run;
}

export function SessionsSection({ taskId, value, limit, eurPerUsd }: SessionsSectionProps) {
  const { t, i18n } = useTranslation();
  // 📖 t151: the row of a run that is on counts live.
  const sessions = useLiveSessions(taskId, value);
  // 📖 The script works on the newest session; "läuft" and "pausiert" are its notes during a run (states.ts).
  const newest = sessions[sessions.length - 1];
  const run = useLiveRun(taskId, /^(läuft|pausiert)/.test(newest?.note ?? ''));
  const [open, setOpen] = useState(false);
  const running = run !== null;
  useEffect(() => { if (!running) setOpen(false); }, [running, taskId]);
  const lines = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const count = run?.lines.length ?? 0;
  useEffect(() => {
    // 📖 Follow the newest line, unless the reader scrolled up.
    if (!open) atEnd.current = true;
    else if (lines.current && atEnd.current) lines.current.scrollTop = lines.current.scrollHeight;
  }, [open, count]);
  if (sessions.length === 0) return null;
  const language = i18n.language || 'en';
  const totals = sumSessions(sessions);
  const tokens = (n: number) => formatTokenCount(n, language);
  const ownLimit = parseEurLimit(limit);
  const euro = (list: typeof sessions) => {
    const { eur, mark } = shownEur(list, eurPerUsd);
    return `${mark ? `${mark} ` : ''}${formatEuro(eur, language)}`;
  };
  const total = euro(sessions);
  const cell = 'px-2 py-1.5 whitespace-nowrap';
  const num = `${cell} text-right tabular-nums`;

  return (
    <div data-task-section="sessions" className="scroll-mt-3">
      <div className="mb-2 flex items-center gap-2">
        <div className="text-[12px] font-semibold uppercase tracking-wider text-fg-muted">
          {t('sessions.title', 'Sessions')}
        </div>
        <span className="font-mono text-[11px] text-fg-muted tabular-nums">{sessions.length}</span>
      </div>
      <EurBar taskId={taskId} frontmatter={{ sessions: value, eur_limit: limit }} view="ticket" className="mb-2" />
      <div className="overflow-x-auto" data-sessions-scroll>
        <table className="min-w-full border-collapse text-[12.5px] text-fg" data-sessions-table>
          <thead>
            <tr className="bg-bg-2 text-left text-[11.5px] font-semibold text-fg-muted">
              <th className={cell}>{t('sessions.session', 'Session')}</th>
              <th className={cell}>{t('sessions.last', 'Last worked')}</th>
              <th className={`${cell} text-right`}>{t('sessions.history', 'History')}</th>
              <th className={`${cell} text-right`}>{t('sessions.input', 'Input')}</th>
              <th className={`${cell} text-right`}>{t('sessions.cacheWrite', 'Cache write')}</th>
              <th className={`${cell} text-right`}>{t('sessions.cacheRead', 'Cache read')}</th>
              <th className={`${cell} text-right`}>{t('sessions.output', 'Output')}</th>
              <th className={cell}>{t('sessions.model', 'Model')}</th>
              <th className={cell}>{t('sessions.effort', 'Effort')}</th>
              <th className={cell}>{t('sessions.source', 'Source')}</th>
              <th className={`${cell} text-right`}>€</th>
              <th className={cell}>{t('sessions.note', 'Note')}</th>
            </tr>
          </thead>
          <tbody>
            {sessions.map((s, i) => {
              // 📖 Only the latest run can still be paused; earlier rows keep the note of their end.
              const paused = i === sessions.length - 1 && (s.note ?? '').startsWith('pausiert');
              return (
                <tr
                  key={`${s.id} ${s.run ?? ''}`}
                  data-session={s.id}
                  data-session-paused={paused || undefined}
                  className={`border-b border-border ${paused ? 'bg-amber-500/10' : ''}`}
                >
                  <td className={`${cell} font-mono`} title={s.id}>
                    {s.id.slice(0, 4)}…
                    {run && s === newest && (
                      <button
                        type="button"
                        data-session-running
                        aria-expanded={open}
                        aria-label={t('sessions.running', 'Running: show what is happening')}
                        title={t('sessions.running', 'Running: show what is happening')}
                        onClick={() => setOpen(o => !o)}
                        className="ml-1.5 inline-flex h-[20px] w-[20px] items-center justify-center rounded align-middle text-fg hover:bg-fg/10"
                      >
                        <IconHourglass size={16} stroke={2} className="animate-spin [animation-duration:2.5s]" aria-hidden />
                      </button>
                    )}
                  </td>
                  <td className={cell}>{formatWhen(s.last, language)}</td>
                  <td className={num}>{s.kb !== undefined ? `${s.kb} kB` : ''}</td>
                  <td className={num}>{tokens(s.input)}</td>
                  <td className={num}>{tokens(s.cacheWrite)}</td>
                  <td className={num}>{tokens(s.cacheRead)}</td>
                  <td className={num}>{tokens(s.output)}</td>
                  <td className={cell} title={s.model}>{formatModelName(s.model)}</td>
                  <td className={cell}>{s.effort ?? ''}</td>
                  <td className={cell}>{s.source ?? ''}</td>
                  <td className={num}>{euro([s])}</td>
                  <td className={`${cell} ${paused ? 'font-semibold text-amber-700 dark:text-amber-400' : ''}`}>{s.note ?? ''}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr data-sessions-total className="border-t-2 border-border font-semibold">
              <td className={cell}>{t('sessions.total', 'Total')}</td>
              <td className={cell} />
              <td className={num}>{`${totals.kb} kB`}</td>
              <td className={num}>{tokens(totals.input)}</td>
              <td className={num}>{tokens(totals.cacheWrite)}</td>
              <td className={num}>{tokens(totals.cacheRead)}</td>
              <td className={num}>{tokens(totals.output)}</td>
              <td className={cell} />
              <td className={cell} />
              <td className={cell} />
              <td className={num}>{ownLimit !== undefined ? t('sessions.ofLimit', { defaultValue: '{{used}} of {{limit}}', used: total, limit: formatEuro(ownLimit, language) }) : total}</td>
              <td className={cell} />
            </tr>
          </tfoot>
        </table>
      </div>
      {run && open && (
        <div
          ref={lines}
          data-session-live
          onScroll={e => {
            const el = e.currentTarget;
            atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
          }}
          className="mt-2 max-h-[280px] overflow-y-auto rounded border border-border bg-bg-2 px-3 py-2 font-mono text-[12px] leading-relaxed"
        >
          {count === 0 && <div className="text-fg-muted">{t('sessions.noLines', 'Nothing to show yet')}</div>}
          {run.lines.map((line, i) => (
            <div key={i} className={`break-words ${line.kind === 'message' ? 'font-semibold text-fg' : 'pl-4 text-fg-muted'}`}>
              {formatTime(line.at, language)} {line.text}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
