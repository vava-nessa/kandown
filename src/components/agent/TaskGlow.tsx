/**
 * @file Glow of a task with an AI session (t129)
 * @description Background layer of a board card or list row that shows what
 * the AI is doing with the task:
 *  → running: pulsing red background with red fireflies (Q.3 B). Any session
 *    counts: `kandown ki`, chat edits, autopilot and started agents (Q.4 B).
 *    Replaces the former border beam (t309).
 *  → paused: plain yellow background, no fireflies, no animation (Q.5).
 *    Example: „pausiert: Nutzungslimit bis 15:00“.
 *  → frozen: ice blue background and frame, the same fireflies in blue. They
 *    keep their place and only glimmer faintly (t218). `kandown ki` cannot
 *    reach the API server: „pausiert: keine Verbindung“.
 *
 * 📖 The layer lies above the card's own background and below its text
 * (z-index -1 inside the card). For that the host needs its own stacking
 * context: hosts add {@link GLOW_HOST_CLASS} while `useTaskGlow` is not null.
 *
 * 📖 Only opacity and transform are animated, so the browser can leave the
 * work to the graphics chip. With `prefers-reduced-motion: reduce` the card is
 * a calm red without fireflies; frozen fireflies stay, without glimmering.
 *
 * @functions
 *  → sessionGlow: glow from the `sessions` frontmatter (pure)
 *  → fireflies: positions and rhythms, fixed per task id (pure)
 *  → useTaskGlow: glow of one task from all sources
 *  → TaskGlow: the layer itself
 *
 * @exports Glow, GLOW_HOST_CLASS, sessionGlow, fireflies, useTaskGlow, TaskGlow
 * @see src/lib/ki-live.ts: is the process of a „läuft“ session still there?
 * @see src/components/Card.tsx, src/components/ListRow.tsx: mount points
 */

import { useEffect, useMemo, type CSSProperties } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useStore } from '../../lib/store';
import { autopilotTaskStatus } from '../../lib/store/autopilotSlice';
import { MOTION } from '../../lib/motion-presets';
import { isRunAlive, useKiLive, watchKiLive } from '../../lib/ki-live';
import { parseSessions, SESSION_OFFLINE_NOTE, SESSION_PAUSED_PREFIX, SESSION_RUNNING_NOTE } from '../../lib/sessions';
import type { BoardTask } from '../../lib/types';

export type Glow = 'running' | 'paused' | 'frozen' | null;

/** 📖 z-[1]: own stacking context, and the red shine lies above the neighbour cards. */
export const GLOW_HOST_CLASS = 'z-[1]';

/** The newest session (last line) decides: an older one can no longer run. */
export function sessionGlow(value: unknown): Glow {
  const note = parseSessions(value).at(-1)?.note;
  if (note === SESSION_RUNNING_NOTE) return 'running';
  if (note === SESSION_OFFLINE_NOTE) return 'frozen';
  return note?.startsWith(SESSION_PAUSED_PREFIX) ? 'paused' : null;
}

export function useTaskGlow(task: Pick<BoardTask, 'id' | 'frontmatter'>): Glow {
  const id = task.id;
  const session = useMemo(() => sessionGlow(task.frontmatter?.sessions), [task.frontmatter?.sessions]);
  const marked = session === 'running';
  useEffect(() => (marked ? watchKiLive() : undefined), [marked]);
  const alive = useKiLive(s => isRunAlive(s.live, id));
  const inBrowser = useStore(s =>
    s.agentEdits.edits[id] !== undefined
    || autopilotTaskStatus(s.autopilot.snapshot, id) === 'active'
    || s.agentRuns.runs.some(run => run.state === 'working' && run.taskId?.toLowerCase() === id.toLowerCase()));
  if (inBrowser || (marked && alive)) return 'running';
  return marked ? null : session;
}

const FIREFLIES = 16;

/** Same task, same swarm: a re-render must not make the fireflies jump. */
export function fireflies(taskId: string): CSSProperties[] {
  const seed = [...taskId].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 9973, 7);
  const random = (i: number, k: number): number => {
    const v = Math.sin((seed + i * 131 + k * 37) * 12.9898) * 43758.5453;
    return v - Math.floor(v);
  };
  return Array.from({ length: FIREFLIES }, (_, i) => {
    const between = (k: number, from: number, to: number): number => from + random(i, k) * (to - from);
    const drift = between(1, 3, 6);
    const blink = between(2, 1.4, 3.2);
    return {
      left: `${(((i + random(i, 3)) / FIREFLIES) * 96 + 2).toFixed(1)}%`,
      top: `${between(4, 10, 90).toFixed(1)}%`,
      '--dx': `${between(5, 8, 22).toFixed(1)}px`,
      '--dy': `${between(6, 4, 11).toFixed(1)}px`,
      '--size': `${between(7, 10, 16).toFixed(1)}px`,
      // 📖 Negative delays: every firefly is already somewhere on its way at the first frame.
      animationDuration: `${drift.toFixed(2)}s, ${blink.toFixed(2)}s`,
      animationDelay: `-${(random(i, 8) * drift).toFixed(2)}s, -${(random(i, 9) * blink).toFixed(2)}s`,
    } as CSSProperties;
  });
}

const STYLE_ID = 'kd-task-glow-style';

const GLOW_CSS = `
.kd-glow {
  position: absolute;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  border-radius: inherit;
  --glow-red: 229, 72, 77;
  --fly-core: rgb(215, 20, 30);
}
.dark .kd-glow { --fly-core: rgb(255, 205, 195); }
.kd-glow-base, .kd-glow-pulse, .kd-glow-flies {
  position: absolute;
  inset: 0;
  border-radius: inherit;
}
.kd-glow-base { background: rgba(var(--glow-red), 0.10); }
.kd-glow-pulse {
  background: rgba(var(--glow-red), 0.22);
  animation: kd-glow-pulse 2s ease-in-out infinite;
}
.kd-glow-card .kd-glow-base { box-shadow: 0 0 0 1px rgba(var(--glow-red), 0.55), 0 0 7px rgba(var(--glow-red), 0.30); }
.kd-glow-card .kd-glow-pulse { box-shadow: 0 0 0 1px rgba(var(--glow-red), 0.60), 0 0 14px rgba(var(--glow-red), 0.60); }
.kd-glow-flies { overflow: hidden; }
.kd-glow-fly {
  position: absolute;
  width: var(--size);
  height: var(--size);
  margin: calc(var(--size) / -2) 0 0 calc(var(--size) / -2);
  background: radial-gradient(circle, var(--fly-core) 0 10%, rgba(255, 60, 60, 0.55) 16%, rgba(255, 60, 60, 0.18) 40%, transparent 70%);
  animation: kd-glow-drift ease-in-out infinite, kd-glow-blink ease-in-out infinite;
}
.kd-glow-paused { background: rgba(245, 190, 30, 0.30); }
.dark .kd-glow-paused { background: rgba(245, 190, 30, 0.24); }
/* 📖 t218: frozen. No transform at all, so nothing moves; two classes win over .kd-glow-fly. */
.kd-glow-frozen { --glow-ice: 56, 165, 235; --fly-core: rgb(10, 110, 200); }
.dark .kd-glow-frozen { --glow-ice: 120, 205, 255; --fly-core: rgb(225, 246, 255); }
.kd-glow-frozen .kd-glow-base { background: rgba(var(--glow-ice), 0.20); }
.kd-glow-frozen.kd-glow-card .kd-glow-base { box-shadow: 0 0 0 1px rgba(var(--glow-ice), 0.75), 0 0 8px rgba(var(--glow-ice), 0.35); }
.kd-glow-frozen .kd-glow-fly {
  background: radial-gradient(circle, var(--fly-core) 0 10%, rgba(var(--glow-ice), 0.60) 16%, rgba(var(--glow-ice), 0.20) 40%, transparent 70%);
  opacity: 0.45;
  animation-name: none, kd-glow-glimmer;
  animation-duration: 6s !important;
}
@keyframes kd-glow-glimmer {
  0%, 100% { opacity: 0.35; }
  50% { opacity: 0.6; }
}
@keyframes kd-glow-pulse {
  0%, 100% { opacity: 0; }
  50% { opacity: 1; }
}
@keyframes kd-glow-drift {
  0%, 100% { transform: translate(calc(var(--dx) * -1), 0); }
  25% { transform: translate(0, var(--dy)); }
  50% { transform: translate(var(--dx), 0); }
  75% { transform: translate(0, calc(var(--dy) * -1)); }
}
@keyframes kd-glow-blink {
  0%, 100% { opacity: 0.12; }
  50% { opacity: 1; }
}
@media (prefers-reduced-motion: reduce) {
  .kd-glow-pulse { animation: none; opacity: 0.5; }
  .kd-glow-flies { display: none; }
  .kd-glow-frozen .kd-glow-flies { display: block; }
  .kd-glow-frozen .kd-glow-fly { animation: none !important; }
}
`;

/** 📖 One stylesheet per page, guarded by its id: many cards, one injection. */
function ensureGlowStyles(): void {
  if (typeof document === 'undefined' || document.getElementById(STYLE_ID)) return;
  const tag = document.createElement('style');
  tag.id = STYLE_ID;
  tag.textContent = GLOW_CSS;
  document.head.appendChild(tag);
}

interface TaskGlowProps {
  taskId: string;
  glow: Glow;
  /** `card` also shines around the card; a list row keeps the glow inside. */
  variant?: 'card' | 'row';
}

export function TaskGlow({ taskId, glow, variant = 'card' }: TaskGlowProps) {
  ensureGlowStyles();
  const flies = useMemo(() => fireflies(taskId), [taskId]);
  return (
    <AnimatePresence initial={false}>
      {glow && (
        <motion.div
          key={glow}
          {...MOTION.fade}
          aria-hidden="true"
          data-glow={glow}
          className={`kd-glow kd-glow-${variant} ${glow === 'running' ? '' : `kd-glow-${glow}`}`}
        >
          {glow !== 'paused' && (
            <>
              <div className="kd-glow-base" />
              {glow === 'running' && <div className="kd-glow-pulse" />}
              <div className="kd-glow-flies">
                {flies.map((style, i) => <span key={i} className="kd-glow-fly" style={style} />)}
              </div>
            </>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
