/**
 * @file Task card
 * @description Displays one board task as a clean, rounded card inside a
 * column. The card carries its own surface (`bg-card`), a subtle hairline
 * border, and a soft resting shadow; it lifts slightly on hover. Cards are
 * separated by a small vertical margin so they read as distinct, floating
 * chips on the column tint — the Linear / Notion kanban look.
 *
 * 📖 This matches the collapsed `CardStack` surface so individual cards and
 * grouped stacks share one visual language. The previous borderless-row
 * treatment washed out in light mode: `bg-white/25` over an already
 * near-white board read as muddy. A defined `bg-card` surface fixes that in
 * both modes.
 *
 * 📖 Layout (top → bottom):
 *   - Title row: `#` on the left, the title text fills the rest of the line
 *     and wraps freely. Hover-revealed archive / delete / drag-handle actions
 *     sit absolutely positioned in the top-right corner so they never push
 *     the title around.
 *   - Meta row: bracket tag, epic, report, dependency count — only when at
 *     least one badge is present. Sits directly below the title, no separator.
 *   - Optional block (non-compact only, when applicable): progress bar,
 *     search-match snippets, full metadata block.
 *
 * 📖 The card height grows with its content. There is no `line-clamp` on the
 * title: a 1-line title produces a compact card, a 3-line title produces a
 * taller card. Compact and non-compact differ in vertical padding, outer
 * margin and title font size — not in truncation.
 *
 * 📖 Cards are intentionally view-only. Clicking opens the drawer through the
 * store, while mutations such as moving, editing, and deleting stay centralized.
 * 📖 The hover delete control requires two clicks: first arm, then confirm.
 * This keeps fast board scanning safe while avoiding a modal confirmation for
 * every card delete.
 * 📖 AI session (t129): red glow with fireflies while one runs on the task,
 * plain yellow while it is paused (TaskGlow).
 * 📖 Live agent edits (t309): the card hosts the session's blob avatar while an agent edits the task, and the single
 * "stack host" card mounts the fixed permission approval stack (mount-point
 * agnostic, see isApprovalStackHost).
 * 📖 Autopilot (t311): the card shows the Working / Queued / Resumable chip
 * in the meta row and a always-visible stop button (top-right, left of the
 * "Ask the agent" button) while an autopilot session runs on the task.
 *
 * @functions
 *  → HighlightedText — highlights a matched keyword inside preview text
 *  → Card — single dense row used by the board columns
 *    (right click opens CardContextMenu, t91)
 *
 * @exports Card
 * @see src/components/Column.tsx
 * @see src/components/Drawer.tsx
 * @see src/components/agent/TaskGlow.tsx
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { IconMessage } from '@tabler/icons-react';
import { Icon } from './Icons';
import { AssigneeAvatar } from './agentIcons';
import { CategoryChip } from './CategoryChip';
import { ElementChip } from './ElementChip';
import { GLOW_HOST_CLASS, TaskGlow, useTaskGlow } from './agent/TaskGlow';
import { FloatingAgentBlobatar } from './agent/Blobatar';
import { ApprovalCardStack, isApprovalStackHost } from './agent/ApprovalCard';
import { AutopilotStatusChip, CardStopButton } from './agent/CardStopButton';
import { AgentRunBadge } from './TaskAgentRunControls';
import { autopilotTaskStatus } from '../lib/store/autopilotSlice';
import { mostActiveRun } from '../lib/store/agentRunsSlice';
import type { BoardTask, Density, SearchMatch } from '../lib/types';
import { useStore } from '../lib/store';
import { dragGroup } from '../lib/multi-select';
import { createDragGhost } from '../lib/drag-ghost';
import { useExtensionRuntime } from './ExtensionRuntimeProvider';
import { formatDependencyChip } from '../lib/dependency-chip-format';
import { CountBars, EurBar } from './TaskCounts';
import { CardContextMenu } from './CardContextMenu';
import { useMinimizedTasks } from '../lib/minimized-tasks';

const priorityColors: Record<string, string> = {
  P1: '#e5484d',
  P2: '#e9a23b',
  P3: '#3e63dd',
  P4: '#6e6e6e',
};

// 📖 Map known frontmatter keys to human-readable labels. Custom keys fall
// through to a capitalize() fallback so the block stays useful for any field
// the user adds to a task file (e.g. `estimate: 3d`).
const FIELD_LABELS: Record<string, string> = {
  priority: 'Priority',
  assignee: 'Assignee',
  tags: 'Tags',
  due: 'Due',
  ownerType: 'Owner',
  tools: 'Tools',
};

// Defensive: never render these even if they ever leak into frontmatter.
const EXCLUDED_KEYS = new Set(['report', 'plugins']);

function labelFor(key: string): string {
  return FIELD_LABELS[key] ?? key.charAt(0).toUpperCase() + key.slice(1).replace(/_/g, ' ');
}

function isIsoDate(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return false;
  const d = new Date(s);
  return !isNaN(d.getTime());
}

function renderValue(key: string, value: unknown) {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    return (
      <span className="flex flex-wrap gap-1">
        {value.map((item, i) => (
          <span
            key={i}
            className="inline-flex items-center h-[18px] px-1.5 rounded bg-black/[0.04] dark:bg-white/[0.08] border border-border/60 text-fg-dim"
          >
            {String(item)}
          </span>
        ))}
      </span>
    );
  }
  if (typeof value === 'string') {
    if (key === 'due' || isIsoDate(value)) {
      const d = new Date(value);
      if (!isNaN(d.getTime())) {
        return (
          <span className="text-fg-dim">
            {d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}
          </span>
        );
      }
    }
    return <span className="text-fg-dim break-words">{value}</span>;
  }
  if (typeof value === 'boolean') {
    return <span className="text-fg-dim">{value ? 'yes' : 'no'}</span>;
  }
  if (typeof value === 'number') {
    return <span className="text-fg-dim">{value}</span>;
  }
  return <span className="text-fg-dim">{String(value)}</span>;
}

/**
 * 📖 The per-card metadata block. Renders every key of the task's frontmatter
 * (except heavy/excluded ones) as a small `Label: value` list, adapting to the
 * runtime type of each value: arrays become chips, date-like strings become
 * locale-formatted dates, booleans become yes/no, everything else stays text.
 *
 * When `hidden` is true (the global default), the block returns null so cards
 * stay minimal — just id, title, progress. The App-level master switch flips
 * `hidden` to false to reveal every task's metadata in one click.
 */
function MetadataBlock({ frontmatter, hidden }: { frontmatter: Record<string, unknown>; hidden: boolean }) {
  if (hidden) return null;
  const entries = Object.entries(frontmatter).filter(([k, v]) => {
    if (EXCLUDED_KEYS.has(k)) return false;
    if (v === null || v === undefined || v === '') return false;
    if (Array.isArray(v) && v.length === 0) return false;
    return true;
  });
  if (entries.length === 0) return null;
  return (
    <div className="mt-2.5 pt-2 border-t border-border/60 space-y-1">
      {entries.map(([key, value]) => (
        <div key={key} className="flex items-start gap-2 text-[11.5px] leading-snug">
          <span className="text-fg-muted/80 font-medium flex-shrink-0 min-w-[64px]">{labelFor(key)}</span>
          <span className="flex-1 min-w-0">{renderValue(key, value)}</span>
        </div>
      ))}
    </div>
  );
}

function HighlightedText({ text, keyword }: { text: string; keyword: string }) {
  if (!keyword) return <>{text}</>;
  const parts = text.split(new RegExp(`(${keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi'));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === keyword.toLowerCase() ? (
          <mark key={i} className="bg-yellow-200/60 text-fg rounded px-0.5 font-semibold">{part}</mark>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

interface CardProps {
  task: BoardTask;
  searchMatches?: SearchMatch[];
  density: Density;
  onDragStart?: (e: React.DragEvent) => void;
  onDragEnd?: (e: React.DragEvent) => void;
  columnName: string;
  doneTags?: Set<string>;
  /** 📖 True when the card renders inside an expanded stack: the category
   * (chip or legacy bracket tag) is already announced by the stack's centered
   * header, so repeating it on every card is noise. */
  inStack?: boolean;
  /** 📖 Visible task ids of the card's column, top to bottom: the range of a
   * Shift+click (src/lib/multi-select.ts). */
  rangeIds?: string[];
}

export function Card({ task, searchMatches = [], density, onDragStart, onDragEnd, columnName, doneTags, inStack = false, rangeIds }: CardProps) {
  const { t } = useTranslation();
  const openDrawer = useStore(s => s.openDrawer);
  const openSidebar = useStore(s => s.openSidebar);
  const showMetadata = useStore(s => s.showMetadata);
  const { badges } = useExtensionRuntime();
  const extensionBadges = badges[task.id] ?? [];

  const isCompact = density === 'compact';

  // 📖 Autopilot (t311): chip status + the session id driving the stop
  // button. Both derive from the SSE snapshot in one place (autopilotSlice).
  const autopilotStatus = useStore(s => autopilotTaskStatus(s.autopilot.snapshot, task.id));

  // 📖 Agent run (t261): the most active run on this task drives the pill.
  // Selector returns a stored object (stable reference), not the array, so
  // only a real state change re-renders the card.
  const hasAgentRun = useStore(s => mostActiveRun(
    s.agentRuns.runs.filter(run => run.taskId?.toLowerCase() === task.id.toLowerCase()),
  ) !== null);

  // 📖 Drag tilt (vava's ask): the native drag ghost is a static snapshot,
  // so we build a rotated clone and hand it to `setDragImage`: the card
  // follows the cursor already tilted, while the original stays untouched.
  // On release the ghost vanishes, so we snap the original to the tilted
  // angle with transitions disabled and let it ease back to level over
  // 400ms, which reads as the card "landing".
  const ghostRef = useRef<HTMLElement | null>(null);
  const handleDragStart = (e: React.DragEvent) => {
    onDragStart?.(e);
    setDraggingTaskId(task.id);
    const card = e.currentTarget as HTMLElement;
    // 📖 Light Kandown green copy; with several selected tasks two hinted
    // cards peek out behind it (src/lib/drag-ghost.ts, multi-select.ts).
    const count = dragGroup(task.id, useStore.getState().selectedTaskIds).length;
    const ghost = createDragGhost(card, count);
    ghostRef.current = ghost;
    e.dataTransfer.setDragImage(ghost, card.offsetWidth / 2, card.offsetHeight / 2);
  };
  const handleDragEnd = (e: React.DragEvent) => {
    onDragEnd?.(e);
    setDraggingTaskId(null);
    ghostRef.current?.remove();
    ghostRef.current = null;
    const card = e.currentTarget as HTMLElement;
    card.style.transition = 'none';
    card.style.transform = 'rotate(3deg)';
    void card.offsetWidth;
    card.style.transition = 'transform 400ms ease-in-out';
    card.style.transform = 'rotate(0deg)';
    window.setTimeout(() => {
      card.style.transition = '';
      card.style.transform = '';
    }, 400);
  };
  const dragHandlers = {
    onDragStart: handleDragStart,
    onDragEnd: handleDragEnd,
  } as unknown as Record<string, unknown>;

  // 📖 Extract leading bracket tag from title (e.g. "[optimization] Fix X" → tag="[optimization]", rest="Fix X")
  const tagMatch = task.title.match(/^\[([^\]]+)\]\s*/);
  const bracketTag = tagMatch ? `[${tagMatch[1]}]` : '';
  const titleWithoutTag = tagMatch ? task.title.slice(tagMatch[0].length) : task.title;
  // 📖 t96: several Elements; older task objects (tests, plugins) may only carry `element`.
  const cardElements = task.elements ?? (task.element ? [task.element] : []);

  const showPreview = searchMatches.length > 0 && !isCompact;
  const hasMetaBadges = Boolean(
    bracketTag ||
      task.frontmatter.epic ||
      task.frontmatter.report ||
      task.frontmatter.agentReport ||
      (task.dependsOn && task.dependsOn.length > 0) ||
      task.assignee ||
      autopilotStatus ||
      hasAgentRun ||
      extensionBadges.length > 0
  );

  const selectedTaskIds = useStore(s => s.selectedTaskIds);
  const clickTaskSelection = useStore(s => s.clickTaskSelection);
  const resetTaskSelection = useStore(s => s.resetTaskSelection);
  const categoryChips = useStore(s => s.config.ui.categoryChips !== false);
  const useAgents = useStore(s => s.config.agent.useAgents !== false);
  const isSelected = selectedTaskIds?.includes(task.id) ?? false;
  // 📖 Open task, selected task and hover share one frame: Kandown green
  // (the primary color, as the drop line while dragging).
  const isOpenTask = useStore(s => s.drawerTaskId === task.id);
  // 📖 t91: a green background marks the open task (light, 8 %) and the
  // minimized ones (stronger, 20 %, as in MinimizedTaskBar; review 3); a
  // selected card only gets the green frame.
  const isMinimized = useMinimizedTasks(s => s.ids.includes(task.id));
  const isHovered = useStore(s => s.hoverTaskId === task.id && s.draggingTaskId === null);
  // 📖 Every task that moves along with the drag (the whole selection, when a selected task is dragged).
  const isDragged = useStore(s =>
    s.draggingTaskId !== null && dragGroup(s.draggingTaskId, s.selectedTaskIds).includes(task.id));
  const setHoverTaskId = useStore(s => s.setHoverTaskId);
  const setDraggingTaskId = useStore(s => s.setDraggingTaskId);
  // 📖 A card that disappears under the pointer (task opened, board re-rendered)
  // gets no mouseleave: drop its hover frame, or it stayed green after closing the task.
  useEffect(() => () => {
    if (useStore.getState().hoverTaskId === task.id) useStore.getState().setHoverTaskId(null);
  }, [task.id]);

  // 📖 Single dependency chip needs the title of the blocking task; build a
  // id → title lookup from every column once per board change so each card
  // stays O(deps) at render time.
  const columns = useStore(s => s.columns);
  const titleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const col of columns) {
      for (const t of col.tasks) {
        if (t.id && t.title) map.set(t.id, t.title);
      }
    }
    return map;
  }, [columns]);
  const depsChip = task.dependsOn && task.dependsOn.length > 0
    ? formatDependencyChip(task.dependsOn, titleById)
    : '';

  // 📖 Live agent edit (t309): presence, and whether this card is the single
  // host of the fixed permission stack (first task of the first non-empty
  // column, so exactly one stack exists per rendered view).
  const editSession = useStore(s => s.agentEdits.edits[task.id]);
  const isStackHost = useStore(s => isApprovalStackHost(s.columns, task.id));

  const glow = useTaskGlow(task);

  // 📖 Density drives vertical padding + title size, never truncation. Both
  // modes grow freely with the title length.
  const containerPadding = isCompact ? 'px-3 py-1.5' : 'px-3.5 py-2.5';
  // 📖 Outer margin between cards replaces the old separator. Gives
  // comfortable vertical breathing room so each card floats as a distinct chip
  // on the column background.
  const cardMargin = inStack
    ? (isCompact ? 'mb-2' : 'mb-2.5 last:mb-0')
    : (isCompact ? 'mb-2.5' : 'mb-3.5');
  const titleSize = isCompact ? 'text-[13.5px]' : 'text-[15px]';
  const metaGap = isCompact ? 'mt-1' : 'mt-1.5';
  // 📖 One boundary per card (t334): a single hairline in every state. The
  // old content-encoded border colors (category tint for solo cards, fg for
  // titled ones) drew three different card outlines per column and doubled
  // with the stack envelope; the chip carries the category color now.
  const borderClass = 'border border-border';
  // 📖 t91: right-click menu (rank top/bottom, clone, (un)select, new tab).
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

  return (
    // 📖 No `motion.div` here: drag uses native HTML5 events, and Tailwind
    // transitions cover the hover/active feedback. Mixing `whileHover` /
    // `whileTap` with Tailwind's `transition-all` produced a 500ms "pop" on
    // every card (the user reported). Hover shadow and border feedback are
    // all in the className now; the old hover lift is gone (the translate
    // made the border visually detach).
    // 📖 The card is a real surface: `bg-card` gives a clean white chip in
    // light mode and a defined elevated surface in dark mode. A hairline
    // border + resting shadow define the edge; hover tightens the border and
    // deepens the shadow. Cards are spaced by `cardMargin` (not a separator
    // border) so they float on the column tint.
    // 📖 t91: the fragment holds the card and its right-click menu (a portal).
    <>
    <div
      draggable
      {...dragHandlers}
      onClick={(e) => {
        // 📖 Multi-select (src/lib/multi-select.ts): Cmd/Ctrl+click toggles,
        // Shift+click adds the range from the last clicked task (same column),
        // a plain click opens the task and clears the selection.
        if (e.metaKey || e.ctrlKey || e.shiftKey) {
          e.stopPropagation();
          clickTaskSelection(task.id, e.shiftKey ? 'range' : 'toggle', rangeIds ?? [task.id]);
          // 📖 t91: the hover frame looks like the selection frame, so a
          // Cmd+click that deselects the card under the pointer seemed to do
          // nothing. Drop the hover frame until the pointer leaves the card.
          setHoverTaskId(null);
        } else {
          resetTaskSelection(task.id);
          openDrawer(task.id);
        }
      }}
      // 📖 Shift+click would also select page text: keep the browser from doing that.
      onMouseDown={(e) => { if (e.shiftKey) e.preventDefault(); }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu({ x: e.clientX, y: e.clientY });
      }}
      onMouseEnter={() => setHoverTaskId(task.id)}
      onMouseLeave={() => { if (useStore.getState().hoverTaskId === task.id) setHoverTaskId(null); }}
      data-task-id={task.id}
      data-col={columnName}
      className={`group relative ${glow ? GLOW_HOST_CLASS : ''} cursor-pointer rounded-lg bg-card ${borderClass} ${cardMargin}
        ${containerPadding}
        ${
        isDragged
          ? 'border-transparent bg-primary/[0.22]'
          : `${isSelected || isOpenTask
            ? 'border-primary ring-2 ring-primary'
            : isHovered
            ? 'border-primary ring-2 ring-primary shadow-[0_4px_12px_-6px_rgba(0,0,0,0.18)]'
            : ''} ${isOpenTask ? 'bg-primary/[0.08]' : isMinimized ? 'bg-primary/[0.20]' : ''}`
      } ${task.checked ? 'opacity-70' : ''}`}
    >
      {/* 📖 AI session (t129): glow behind the text. Live agent edit (t309): the
          session's deterministic blob as the
          floating companion: a bigger creature hovering over the card's
          bottom-right corner (the quietest corner: only the decorative id
          badge lives there), drifting on a slow loop, click-through. The
          "I am editing..." bubble rides along. */}
      <TaskGlow taskId={task.id} glow={glow} variant="card" />
      {editSession && (
        <FloatingAgentBlobatar
          sessionId={editSession.sessionId}
          size={44}
          bubble
          className="-bottom-3 -right-2 z-20"
        />
      )}
      {/* Title row: # | title. The title grows with its
          content — no line-clamp, no truncation. */}
      <div className="flex items-start gap-2">
        {/* 📖 "Ask the agent" (t308): hover-revealed action in the top-right
         * corner. stopPropagation on click and
         * pointerdown keeps the card's open-drawer and drag handlers quiet.
         * Hidden when the useAgents flag is off (t337). */}
        {useAgents && (
          <button
            type="button"
            aria-label={t('agentChat.askAgent', 'Ask the agent')}
            title={t('agentChat.askAgent', 'Ask the agent')}
            onClick={(e) => {
              e.stopPropagation();
              openSidebar(task.id);
            }}
            onPointerDown={e => e.stopPropagation()}
            className={`absolute right-[34px] z-20 flex h-[20px] w-[20px] items-center justify-center rounded-[5px] border border-border bg-card text-fg-muted shadow-sm transition-opacity duration-150 hover:border-border-strong hover:text-fg ${
              isCompact ? 'top-[4px]' : 'top-[8px]'
            } opacity-0 group-hover:opacity-100 focus-visible:opacity-100`}
          >
            <IconMessage size={12} stroke={1.8} />
          </button>
        )}
        {/* 📖 Autopilot stop (t311): rendered while a session is active on
         * this task, always visible (not hover-only: stopping an agent is
         * urgent), left of the "Ask the agent" button. Self-hiding: renders
         * null when the task has no active session. */}
        <CardStopButton
          taskId={task.id}
          className={`absolute right-[58px] z-20 ${isCompact ? 'top-[4px]' : 'top-[8px]'}`}
        />
        <div className="flex-1 min-w-0">
          <div
            className={`${titleSize} leading-snug font-medium break-words ${
              task.checked ? 'line-through text-fg-muted' : 'text-fg'
            }`}
          >
            {/* 📖 Category and Element sit small under the title (below). */}
            {!task.category && bracketTag && !inStack ? (
              <span className="inline-flex items-center h-[16px] px-1.5 mr-1.5 align-baseline text-[10px] font-semibold tracking-wide text-fg-muted uppercase rounded bg-black/[0.04] dark:bg-white/10">
                {bracketTag}
              </span>
            ) : null}
            {titleWithoutTag}
          </div>

          {/* 📖 Category and Element small under the title, 3px below it (user wish). */}
          {/* 📖 t96: every Element of the task side by side. */}
          {!inStack && (task.category || cardElements.length > 0) && (
            <div data-card-properties className="mt-[3px] flex flex-wrap items-center gap-[5px]">
              {task.category && <CategoryChip category={task.category} size="sm" />}
              {cardElements.map(element => <ElementChip key={element} element={element} size="sm" />)}
            </div>
          )}

          {hasMetaBadges && (
            <div className={`${metaGap} flex items-center gap-1.5 flex-wrap`}>
              {/* Assignee — branded agent logo (LobeHub) or human initial avatar */}
              {task.assignee && (
                <AssigneeAvatar assignee={task.assignee} size={16} withLabel />
              )}
              {task.frontmatter.epic ? (
                <span
                  className="inline-flex items-center h-[16px] px-1.5 text-[10px] font-semibold text-sky-700 dark:text-sky-300 bg-sky-500/10 border border-sky-500/20 rounded"
                  title={`Epic: ${task.frontmatter.epic}`}
                >
                  ⚡ {String(task.frontmatter.epic)}
                </span>
              ) : null}
              {task.frontmatter.report || task.frontmatter.agentReport ? (
                <span
                  className="inline-flex items-center h-[16px] px-1.5 text-[10px] font-semibold text-purple-700 dark:text-purple-300 bg-purple-500/10 border border-purple-500/20 rounded"
                  title="Agent report ready"
                >
                  🤖 report
                </span>
              ) : null}
              {extensionBadges.map((badge) => (
                <span
                  key={`${badge.extId}.${badge.fieldKey}`}
                  className="inline-flex items-center h-[16px] px-1.5 text-[10.5px] font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-500/10 border border-emerald-500/20 rounded"
                  title={`${badge.extId}.${badge.fieldKey}`}
                >
                  {badge.text}
                </span>
              ))}
              {/* 📖 Autopilot presence (t311): Working / Queued / Resumable. */}
              <AutopilotStatusChip taskId={task.id} />
              {/* 📖 Agent run state (t261): Working / Blocked / Done pill,
                  self-hiding when the task has no run (or its run is gone). */}
              <AgentRunBadge taskId={task.id} />
              {depsChip && (
                <span
                  className="inline-flex items-center gap-0.5 px-1.5 h-[16px] rounded text-[10.5px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 max-w-[260px] truncate"
                  title={t('card.blockedBy', { ids: task.dependsOn.join(', ') })}
                  aria-label={t('card.blockedBy', { ids: task.dependsOn.join(', ') })}
                >
                  {depsChip}
                </span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Search preview — non-compact only (compact already shows the badge in the meta row). */}
      {showPreview && (
        <div className="mt-2.5 space-y-1">
          {searchMatches.slice(0, 2).map((match, i) => (
            <div key={i} className="text-[12px] text-fg-dim bg-black/[0.03] dark:bg-white/[0.04] rounded-lg px-2.5 py-1.5 border border-black/[0.05] dark:border-white/[0.08]">
              <span className="text-[10px] font-semibold text-fg-muted uppercase tracking-wide mr-1.5">
                {t(`sectionLabels.${match.section}`) || match.section}
              </span>
              <HighlightedText text={match.snippet} keyword={match.keyword} />
            </div>
          ))}
        </div>
      )}

      {!isCompact && (
        // 📖 Bars pressed close to the content (user: too much space above and
        // below): 4px above, the card's bottom padding shortened by 4px.
        // DODs and questions have a bar each (t126).
        <div data-card-progress className="mt-1 -mb-1">
          <CountBars progress={task.progress} questions={task.questions} />
        </div>
      )}

      <MetadataBlock frontmatter={task.frontmatter} hidden={showMetadata} />

      {/* 📖 t126, t151: cost bar with used € / limit, the last line of the card. */}
      <EurBar taskId={task.id} frontmatter={task.frontmatter} view="card" className={`${isCompact ? 'mt-1' : 'mt-2.5 -mb-1'}`} />

      {/* 📖 Task id badge (vava review): a small dedicated box glued to the
          card's top-right corner. Digits only, quiet by design so the hover
          actions (moved left of it) stay the loudest thing in that corner. */}
      <span
        className="absolute top-[6px] right-[6px] rounded bg-secondary/90 px-1.5 py-1 font-mono text-[10px] font-medium leading-none text-fg-muted tabular-nums select-none pointer-events-none"
      >
        {task.id.replace(/^t/i, '')}
      </span>

      {/* 📖 Pending agent permission requests (t309): the fixed bottom-right
          approval stack. Mount-point agnostic: it is position:fixed, so which
          card mounts it does not matter; every card renders this JSX but only
          the single stack host (see isApprovalStackHost) actually mounts it,
          and the stack itself returns null while the queue is empty. Mounted
          from the board card because it must stay visible across all views. */}
      {isStackHost && <ApprovalCardStack />}
    </div>
    {contextMenu && (
      <CardContextMenu
        taskId={task.id}
        x={contextMenu.x}
        y={contextMenu.y}
        columnIds={rangeIds ?? [task.id]}
        onClose={() => setContextMenu(null)}
      />
    )}
    </>
  );
}
