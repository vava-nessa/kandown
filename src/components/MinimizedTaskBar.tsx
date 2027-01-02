/**
 * @file Bar of minimized tasks (t91)
 * @description One-line bar at the bottom of the board frame with the tasks
 * that were minimized from the open-task view. Each entry shows the task
 * number and its current title. Newest entry on the left. A click opens the
 * task; it stays in the bar at its place while it is open (also when opened
 * via its card, the URL or the palette) and its entry carries the green
 * frame. × only removes an entry (an open task stays open). While a task that
 * is not in the bar is open, a click swaps: that task goes into the bar
 * (leftmost). Back closes a task and takes it out of the bar (rules in
 * src/lib/minimized-tasks.ts). Entries carry the
 * stronger green of minimized tasks (20 %, as their cards in the columns; the
 * open task keeps the light 8 %). On the far left, outside the scrolling
 * part, a grey count in brackets, e.g. "(3)" (review 3).
 * 📖 Selection and context menu (t98): the entries share the board's
 * multi-selection. Cmd/Ctrl+click toggles an entry (as on a card), a plain
 * click clears the selection and opens (as on a card); a selected entry
 * carries the strong green frame of a selected card (the open entry keeps the
 * thin one). Right click opens the same menu as on a card (CardContextMenu):
 * with a selection that contains the entry, every action applies to all
 * selected tasks, from the bar and the columns alike.
 *
 * 📖 Width (t91 review 2): each entry is as wide as its text (number, full
 * title) plus the ×; no percentage rule, no shortening of the title. When the
 * entries do not fit, the bar scrolls horizontally. A trackpad scrolls it
 * natively; a vertical wheel or trackpad move over the bar is turned into a
 * horizontal scroll (normal mice have no horizontal wheel).
 *
 * @functions
 *  → MinimizedTaskBar: the bar (renders nothing while it is empty)
 *
 * @exports MinimizedTaskBar
 * @see src/lib/minimized-tasks.ts
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useStore } from '../lib/store';
import { useMinimizedTasks } from '../lib/minimized-tasks';
import { Icon } from './Icons';
import { CardContextMenu } from './CardContextMenu';

export function MinimizedTaskBar() {
  const { t } = useTranslation();
  const projectName = useStore(s => s.projectName);
  const columns = useStore(s => s.columns);
  const archivedTasks = useStore(s => s.archivedTasks);
  const ids = useMinimizedTasks(s => s.ids);
  const openTaskId = useStore(s => s.drawerTaskId);
  const selectedTaskIds = useStore(s => s.selectedTaskIds);
  const [contextMenu, setContextMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    useMinimizedTasks.getState().load(projectName);
  }, [projectName]);

  // 📖 Closing the open task (decision 15.12.2026): Back (any close that is
  // not marked keepOnClose) takes it out of the bar; Minimize and switching
  // after discarding edits keep it at its place. Switching straight to
  // another task changes nothing here: a task in the bar stays there.
  const lastOpenRef = useRef<string | null>(openTaskId);
  useEffect(() => {
    const previous = lastOpenRef.current;
    lastOpenRef.current = openTaskId;
    if (!previous || previous === openTaskId) return;
    const bar = useMinimizedTasks.getState();
    if (openTaskId !== null) {
      // 📖 Switched straight on: a mark for the previous task is no longer needed.
      if (bar.keepOnClose === previous) bar.setKeepOnClose(null);
      return;
    }
    if (bar.keepOnClose === previous) {
      bar.setKeepOnClose(null);
      return;
    }
    bar.remove(previous);
  }, [openTaskId]);

  const openFromBar = async (id: string) => {
    const previous = useStore.getState().drawerTaskId;
    if (previous === id) return;
    const bar = useMinimizedTasks.getState();
    if (!previous) {
      await useStore.getState().openDrawer(id);
      return;
    }
    // 📖 Switch like the left column does (saves, or asks about unsaved
    // edits). Only when the switch happened, a previous task that is not in
    // the bar goes in, leftmost (swap); one in the bar keeps its place.
    if (bar.switchTo) await bar.switchTo(id);
    else await useStore.getState().openDrawer(id);
    const after = useMinimizedTasks.getState();
    if (useStore.getState().drawerTaskId === id && !after.ids.includes(previous)) after.minimize(previous);
  };

  // 📖 Current titles; a task that no longer exists (deleted) is not shown.
  const titleById = useMemo(() => {
    const map = new Map<string, string>();
    for (const task of [...columns.flatMap(column => column.tasks), ...(archivedTasks ?? [])]) {
      map.set(task.id, task.title);
    }
    return map;
  }, [columns, archivedTasks]);
  const visible = ids.filter(id => titleById.has(id));

  useEffect(() => {
    const bar = barRef.current;
    const el = scrollerRef.current;
    if (!bar || !el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      if (el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    // 📖 On the whole bar, so the wheel also works over the count.
    bar.addEventListener('wheel', onWheel, { passive: false });
    return () => bar.removeEventListener('wheel', onWheel);
  }, [visible.length > 0]);

  if (visible.length === 0) return null;

  return (
    <div
      ref={barRef}
      data-minimized-bar
      className="flex shrink-0 items-center gap-2 border-t border-border bg-background px-2 py-1.5"
    >
      <span data-minimized-count className="shrink-0 pl-1 text-[13px] text-fg-muted tabular-nums">
        ({visible.length})
      </span>
      <div
        ref={scrollerRef}
        role="list"
        aria-label={t('minimizedBar.label')}
        className="flex min-w-0 flex-1 gap-2 overflow-x-auto overflow-y-hidden"
      >
        {visible.map(id => (
          <div
            key={id}
            role="listitem"
            data-minimized-task={id}
            data-minimized-open={id === openTaskId ? '' : undefined}
            data-minimized-selected={selectedTaskIds.includes(id) ? '' : undefined}
            className={`group flex h-8 w-max shrink-0 items-center gap-1 rounded-lg border bg-primary/[0.20] pl-2.5 pr-1 hover:border-primary ${
              // 📖 Frames are inset, so the bar does not clip them. Selected: the
              // strong frame of a selected card; open: the thin one.
              selectedTaskIds.includes(id)
                ? 'border-primary ring-2 ring-inset ring-primary'
                : id === openTaskId ? 'border-primary ring-1 ring-inset ring-primary' : 'border-border'
            }`}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setContextMenu({ id, x: e.clientX, y: e.clientY });
            }}
          >
            <button
              type="button"
              className="flex items-center gap-2 whitespace-nowrap text-left text-[13px] text-fg"
              title={t('minimizedBar.open', { id: id.toUpperCase() })}
              onClick={(e) => {
                // 📖 As on a card: Cmd/Ctrl+click toggles the selection, a plain click clears it and opens.
                if (e.metaKey || e.ctrlKey) {
                  e.preventDefault();
                  useStore.getState().clickTaskSelection(id, 'toggle', [id]);
                  return;
                }
                useStore.getState().resetTaskSelection(id);
                void openFromBar(id);
              }}
            >
              <span className="shrink-0 font-mono text-[12px] text-fg-muted tabular-nums">{id.toUpperCase()}</span>
              <span data-minimized-title>{titleById.get(id)}</span>
            </button>
            <button
              type="button"
              data-minimized-remove
              className="shrink-0 rounded p-1 text-fg-muted hover:bg-secondary hover:text-fg"
              title={t('minimizedBar.remove')}
              aria-label={t('minimizedBar.remove')}
              onClick={() => useMinimizedTasks.getState().remove(id)}
            >
              <Icon.X size={13} />
            </button>
          </div>
        ))}
      </div>
      {contextMenu && (
        <CardContextMenu
          taskId={contextMenu.id}
          x={contextMenu.x}
          y={contextMenu.y}
          columnIds={[contextMenu.id]}
          onClose={() => setContextMenu(null)}
        />
      )}
    </div>
  );
}
