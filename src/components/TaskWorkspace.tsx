/**
 * @file Desktop opened-task workspace
 * @description Replaces the desktop task modal with a split workspace: a
 * grouped task navigator on the left and the existing task editor surface on
 * the right, including the shared markdown-backed subtask editor, while mobile
 * keeps using the original modal drawer.
 *
 * 📖 The workspace deliberately reuses the drawer store state and save actions
 * instead of creating a second editing model. That keeps autosave, conflict
 * detection, URL deep-links, archive/delete actions, and task-file persistence
 * aligned with the existing drawer behavior.
 * 📖 Task switching is guarded when the current editor has unsaved changes so
 * quick navigation does not silently throw away draft text.
 * 📖 The left navigator has two grouping modes, switched by a small segmented
 * control and persisted in localStorage (`kandown:tasklist-group`):
 *    - `status` (default): one section per board column, collapse state kept
 *      in `collapsedSections`.
 *    - `category`: one section per category, case insensitive, with an
 *      "Uncategorized" fallback group. The category comes from the
 *      frontmatter `category:` field, falling back to a legacy leading
 *      `[CATEGORY]` title tag. Tasks inside a
 *      category are sorted by board column order, then priority. Opening a
 *      task auto-expands its own category and collapses the others, then
 *      scrolls it into view. Collapse state is tracked separately per mode.
 * 📖 Live agent edits (t309): while an agent session edits the open task
 *    (`agent_edit_started` board events), the editor locks to read-only
 *    (title, category, description, subtasks, report, dependencies), shows
 *    the session's blob avatar in the header and renders the DiffOverlay
 *    live-diff panel under the title. Unlocks on `agent_edit_ended`.
 *
 * @functions
 *  → TaskWorkspace — desktop split-pane task editor with grouped navigation
 *  → TaskSection, collapsible group of sidebar task rows (status or category)
 *
 * @exports TaskWorkspace
 * @see src/components/Drawer.tsx
 * @see src/components/SubtaskEditor.tsx
 * @see src/lib/task-title-category.ts
 * @see src/lib/store.ts
 */

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { IconMessage } from '@tabler/icons-react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { Icon } from './Icons';
import { KbdButton } from './KbdButton';
import { ListRow } from './ListRow';
import { SubtaskEditor } from './SubtaskEditor';
import { TaskComments } from './TaskComments';
import { ChecklistCounts } from './TaskCounts';
import { countChecklist } from '../lib/parser';
import { BlockNoteMarkdownEditor } from './ui/BlockNoteMarkdownEditor';
import { DependenciesHeaderMenu } from './DependenciesHeaderMenu';
import { TaskExtensionSurface } from './TaskExtensionSurface';
import { TaskAgentRunControls } from './TaskAgentRunControls';
import { AgentBlobatar } from './agent/Blobatar';
import { AgentPresenceBadge } from './agent/AgentPresenceBadge';
import { DiffOverlay } from './agent/DiffOverlay';
import { parseTaskTitle } from '../lib/task-title-category';
import { categoryColor, categoryIcon } from '../lib/category-color';
import { CategoryChip } from './CategoryChip';
import { PropertyPicker } from './PropertyPicker';
import { ElementsPicker } from './ElementsPicker';
import { ColumnPicker } from './ColumnPicker';
import { elementsValue, taskElements } from '../lib/elements';
import { AttachmentsSection } from './AttachmentsSection';
import { KiRunSettings } from './KiRunSettings';
import { freshSessions, SessionsSection } from './SessionsSection';
import { parseSessions } from '../lib/sessions';
import { useTaskAttachments } from './useTaskAttachments';
import { useStore } from '../lib/store';
import { dragGroup } from '../lib/multi-select';
import { boardCategories, boardElements, passesChipFilters } from '../lib/category-filter';
import { passesTextFilter } from '../lib/text-filter';
import { buildTaskUrl } from '../lib/task-url';
import type { BoardTask, Subtask } from '../lib/types';
import { terminalStatus } from '../lib/dependencies';
import { escapeClosesFromEditor } from '../lib/editor-escape';
import { TaskTitleEditor } from './TaskTitleEditor';
import { useMinimizedTasks } from '../lib/minimized-tasks';
import { useTaskMaximized, withMaximizedParam } from '../lib/task-maximized';

/** 📖 t110: buttons of the top row (Back, Minimize, Maximize/Restore, Open in
 *  new tab) about 25 % smaller than the default button: 33 px instead of
 *  44 px high, less padding around the text, 16 px icons. */
const TOP_ROW_BUTTON = 'h-[33px] gap-1 rounded-[8px] px-3 text-[13px]';
const TOP_ROW_ICON = 16;
import { useRubberBand } from './useRubberBand';
import { Column } from './Column';

/** 📖 Grouping mode of the "All tasks" sidebar navigator. `status` is the
 * historical behavior (one section per board column); `category` groups by
 * the frontmatter `category:` field, falling back to a legacy leading
 * `[CATEGORY]` title tag. Persisted as `kandown:tasklist-group`. */
type GroupMode = 'status' | 'category';

/** 📖 Rank for sorting tasks by priority inside a category group, P1 first. */
const PRIORITY_ORDER: Record<string, number> = { P1: 0, P2: 1, P3: 2, P4: 3, '': 4 };

function ToggleIcon({ collapsed }: { collapsed: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`inline-flex transition-transform ${collapsed ? '-rotate-90' : ''}`}
    >
      <Icon.ChevronDown size={13} />
    </span>
  );
}

/** 📖 A sidebar row plus the board column it belongs to, used to sort and
 * label tasks in category mode (status chip + board column order). */
interface SidebarTask {
  task: BoardTask;
  columnName: string;
}

/** 📖 A category group in the sidebar: normalized key (uppercase, `''` for
 * uncategorized), display label, and tasks each tagged with their board
 * column for sorting and the per-row status chip. */
interface CategoryGroup {
  key: string;
  label: string | null;
  tasks: SidebarTask[];
}

interface TaskSectionProps {
  /** Section header label. Column name in status mode, `[CATEGORY]` or the
   * uncategorized label in category mode. */
  title: string;
  /** Number of tasks in this section, shown in the count badge. */
  count: number;
  tasks: SidebarTask[];
  collapsed: boolean;
  activeTaskId: string | null;
  onToggle: (name: string) => void;
  onSelectTask: (taskId: string) => void;
  /** Category-mode styling: mono accent title, per-row status chip, and a
   * `data-category` attribute so the reveal logic can scroll to it. */
  categoryMode?: boolean;
  /** Normalized category key (uppercase, `''` for uncategorized). Only set
   * in category mode, used for the `data-category` scroll target. */
  dataKey?: string;
}
/** 📖 Category chip in the "All tasks" sidebar: a colored hash chip when
 * `ui.categoryChips` is on (via the shared CategoryChip), the plain mono
 * accent label otherwise. Uncategorized stays neutral. */
function CategoryHeaderLabel({ dataKey, title }: { dataKey: string; title: string }) {
  const categoryChips = useStore(s => s.config.ui.categoryChips !== false);
  if (!categoryChips || !dataKey) {
    return (
      <span className="truncate font-mono text-[12px] uppercase font-semibold text-accent-foreground">
        {title}
      </span>
    );
  }
  return <CategoryChip category={dataKey} />;
}

function TaskSection({
  title,
  count,
  tasks,
  collapsed,
  activeTaskId,
  onToggle,
  onSelectTask,
  categoryMode = false,
  dataKey,
}: TaskSectionProps) {
  return (
    <section
      data-category={categoryMode ? dataKey : undefined}
      className="overflow-hidden rounded-lg"
    >
      <button
        type="button"
        onClick={() => onToggle(categoryMode ? (dataKey ?? title) : title)}
        className="flex w-full items-center justify-between gap-2.5 px-1.5 py-2 text-left rounded-md hover:bg-bg-2 transition-colors"
      >
        <span className="flex min-w-0 items-center gap-2">
          <ToggleIcon collapsed={collapsed} />
          {categoryMode ? (
            <CategoryHeaderLabel dataKey={dataKey ?? ''} title={title} />
          ) : (
            <span className="truncate text-[12.5px] font-semibold text-fg">{title}</span>
          )}
        </span>
        <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-[10.5px] text-fg-muted tabular-nums">
          {count}
        </span>
      </button>

      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden"
          >
            {tasks.length === 0 ? (
              <div className="px-3 py-3 text-[11.5px] text-fg-muted">No tasks in this group.</div>
            ) : (
              <div className="divide-y divide-border/30">
                {tasks.map(({ task, columnName }) => (
                  <ListRow
                    key={task.id}
                    task={task}
                    columnName={columnName}
                    statusLabel={categoryMode ? columnName : undefined}
                    isActive={task.id === activeTaskId}
                    onSelect={onSelectTask}
                    rangeIds={tasks.map(entry => entry.task.id)}
                    inline
                  />
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

export function TaskWorkspace({ variant = 'page' }: { variant?: 'page' | 'panel' }) {
  const { t } = useTranslation();
  const drawerTaskId = useStore(s => s.drawerTaskId);
  const drawerData = useStore(s => s.drawerData);
  const columns = useStore(s => s.columns);
  const config = useStore(s => s.config);
  const sessions = freshSessions(columns, drawerTaskId, drawerData?.frontmatter.sessions);
  const projectName = useStore(s => s.projectName);
  const toast = useStore(s => s.toast);
  const openDrawer = useStore(s => s.openDrawer);
  const closeDrawer = useStore(s => s.closeDrawer);
  const saveDrawer = useStore(s => s.saveDrawer);
  const hasCommentDrafts = useStore(s => s.hasCommentDrafts);
  const saveCommentDrafts = useStore(s => s.saveCommentDrafts);
  const saveDrawerMetadata = useStore(s => s.saveDrawerMetadata);
  const deleteTask = useStore(s => s.deleteTask);
  const archiveTask = useStore(s => s.archiveTask);
  const unarchiveTask = useStore(s => s.unarchiveTask);
  const agentHook = useStore(s => s.agentHook);
  const sendTaskToAgent = useStore(s => s.sendTaskToAgent);
  const openSidebar = useStore(s => s.openSidebar);
  const hasUnsavedDrawerEdits = useStore(s => s.hasUnsavedDrawerEdits);
  const lastSaveError = useStore(s => s.lastSaveError);
  const markDrawerDirty = useStore(s => s.markDrawerDirty);
  const forceCloseDrawer = useStore(s => s.forceCloseDrawer);
  const updateDrawerData = useStore(s => s.updateDrawerData);
  const undoDrawer = useStore(s => s.undoDrawer);
  const redoDrawer = useStore(s => s.redoDrawer);

  // 📖 Live agent edit (t309): when a session is editing the open task, the
  // editor locks to read-only and shows the live diff + the session blob.
  const editLockSession = useStore(s => (s.drawerTaskId ? s.agentEdits.edits[s.drawerTaskId] : undefined));
  const editLocked = editLockSession !== undefined;

  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSavingRef = useRef(false);
  const sidebarListRef = useRef<HTMLDivElement>(null);
  const [collapsedSections, setCollapsedSections] = useState<Set<string>>(() => new Set());
  const [collapsedCategorySections, setCollapsedCategorySections] = useState<Set<string>>(() => new Set());
  const [groupMode, setGroupMode] = useState<GroupMode>(() =>
    localStorage.getItem('kandown:tasklist-group') === 'category' ? 'category' : 'status'
  );
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  const [isEditingCategory, setIsEditingCategory] = useState(false);

  // 📖 Persist the sidebar grouping mode across reloads, same pattern as
  // `kandown:view` / `kandown:density` in the store's uiSlice.
  useEffect(() => {
    localStorage.setItem('kandown:tasklist-group', groupMode);
  }, [groupMode]);

  useEffect(() => {
    const query = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktop(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  const isTaskArchived = String(drawerData?.frontmatter.archived) === 'true';
  const isOpen = !!drawerTaskId && !!drawerData;

  const currentCol = drawerTaskId
    ? columns.find(c => c.tasks.some(task => task.id === drawerTaskId))?.name
    : null;

  // 📖 Left side setting (ui.taskSidebar): 'column' shows only the open task's
  // board column as draggable cards, so the rank (global,
  // src/lib/rank.ts) can be changed while the task is open.
  const sidebarMode = config.ui.taskSidebar === 'column' ? 'column' : 'all';
  // 📖 t110: maximized, the left side (column strip or task list) is hidden.
  const maximized = useTaskMaximized(s => s.maximized);
  const toggleMaximized = useTaskMaximized(s => s.toggle);
  const showSide = variant === 'page' && !maximized;
  // 📖 t110: closing the open task (the view goes away) ends the maximized
  // mode, so the next opened task starts in the normal size. Switching tasks
  // keeps the view mounted and the mode.
  useEffect(() => () => {
    if (variant === 'page') useTaskMaximized.getState().setMaximized(false);
  }, [variant]);
  const density = useStore(s => s.density);
  const searchMatches = useStore(s => s.searchMatches);
  const moveTask = useStore(s => s.moveTask);
  const moveOpenTask = useStore(s => s.moveOpenTask);
  const moveTaskBlock = useStore(s => s.moveTaskBlock);
  const [sideDrag, setSideDrag] = useState<{ id: string; from: string } | null>(null);
  const sidebarColumnIndex = columns.findIndex(c => c.name === currentCol);
  // 📖 t91: the column strip shows the open task's column; it is moved there
  // (without animation) whenever that column changes or the strip appears.
  const sidebarStripRef = useRef<HTMLElement>(null);
  const sidebarStripRowRef = useRef<HTMLDivElement>(null);
  // 📖 The strip exists only in this case; the effects re-run when it appears.
  const stripShown = showSide && sidebarMode === 'column' && Boolean(drawerData) && isDesktop;
  useLayoutEffect(() => {
    const strip = sidebarStripRef.current;
    if (!strip || sidebarColumnIndex < 0) return;
    strip.scrollLeft = sidebarColumnIndex * strip.clientWidth;
  }, [sidebarColumnIndex, sidebarMode, stripShown]);
  useRubberBand(sidebarStripRef, sidebarStripRowRef, stripShown);
  // 📖 The filter row (CategoryFilterRow) stays visible with an open task, and
  // the left side follows it (category, element and priority chips, text).
  const chipCategories = useStore(s => s.filters.category);
  const chipPriorities = useStore(s => s.filters.priorities);
  const chipElements = useStore(s => s.filters.elements);
  const textFilter = useStore(s => s.filters.text);
  const taskTexts = useStore(s => s.taskTexts);
  const sideColumns = useMemo(
    () => columns.map(column => ({
      ...column,
      tasks: column.tasks.filter(task => passesChipFilters(task, chipCategories, chipPriorities, chipElements)
        && passesTextFilter(task, textFilter, taskTexts)),
    })),
    [columns, chipCategories, chipPriorities, chipElements, textFilter, taskTexts],
  );

  // 📖 Board column order as a lookup map. The store keeps `columns` in visual
  // board order, so the array index is the status rank used by the category
  // mode sort (tasks grouped by status, then priority inside the same status).
  const columnIndex = useMemo(() => {
    const map = new Map<string, number>();
    columns.forEach((col, i) => map.set(col.name.toLowerCase(), i));
    return map;
  }, [columns]);

  // 📖 Group every board task by its category: the frontmatter `category:`
  // field first, legacy leading `[BRACKET]` title tag as fallback.
  const categoryGroups = useMemo<CategoryGroup[]>(() => {
    const groups = new Map<string, CategoryGroup>();
    for (const col of sideColumns) {
      for (const task of col.tasks) {
        const raw = task.category ?? parseTaskTitle(task.title).category;
        const key = raw ? raw.trim().toUpperCase() : '';
        let group = groups.get(key);
        if (!group) {
          group = { key, label: raw, tasks: [] };
          groups.set(key, group);
        }
        group.tasks.push({ task, columnName: col.name });
      }
    }
    for (const group of groups.values()) {
      group.tasks.sort((a, b) => {
        const rankA = columnIndex.get(a.columnName.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
        const rankB = columnIndex.get(b.columnName.toLowerCase()) ?? Number.MAX_SAFE_INTEGER;
        if (rankA !== rankB) return rankA - rankB;
        return (PRIORITY_ORDER[a.task.priority ?? ''] ?? 4) - (PRIORITY_ORDER[b.task.priority ?? ''] ?? 4);
      });
    }
    const list = [...groups.values()];
    list.sort((a, b) => {
      if (!a.key) return 1;
      if (!b.key) return -1;
      return (a.label ?? '').localeCompare(b.label ?? '', undefined, { sensitivity: 'base' });
    });
    return list;
  }, [sideColumns, columnIndex]);

  // 📖 Normalized category of the task currently open in the editor, `''` for
  // uncategorized, `null` when no task is open. Drives the auto-reveal.
  const activeCategory = useMemo(() => {
    if (!drawerTaskId) return null;
    for (const col of columns) {
      const task = col.tasks.find(candidate => candidate.id === drawerTaskId);
      if (task) {
        const raw = task.category ?? parseTaskTitle(task.title).category;
        return raw ? raw.trim().toUpperCase() : '';
      }
    }
    return null;
  }, [columns, drawerTaskId]);

  // 📖 Keep the latest category groups in a ref so the auto-reveal effect can
  // read them without re-running when tasks change (editing a title would
  // otherwise collapse every section on each keystroke).
  const categoryGroupsRef = useRef(categoryGroups);
  categoryGroupsRef.current = categoryGroups;

  // 📖 Category mode: whenever the open task changes, expand its own category
  // (or the uncategorized group) and collapse every other one, then scroll it
  // into view. Status mode and manual collapse state are left untouched.
  useEffect(() => {
    if (groupMode !== 'category') return;
    if (activeCategory === null) return;
    setCollapsedCategorySections(() => {
      const keys = categoryGroupsRef.current.map(group => group.key);
      return new Set(keys.filter(key => key !== activeCategory));
    });
    const frame = requestAnimationFrame(() => {
      const target = sidebarListRef.current?.querySelector(
        `[data-category="${CSS.escape(activeCategory)}"]`
      );
      target?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [groupMode, activeCategory]);

  const depResolution = useMemo(() => {
    const map = new Map<string, { exists: boolean; resolved: boolean }>();
    const terminal = terminalStatus(config).toLowerCase();
    for (const col of columns) {
      for (const task of col.tasks) {
        const archived = task.frontmatter.archived === true || task.frontmatter.archived === 'true';
        map.set(task.id, {
          exists: true,
          resolved: archived || col.name.toLowerCase() === terminal,
        });
      }
    }
    for (const col of columns) {
      for (const task of col.tasks) {
        const deps = Array.isArray(task.frontmatter.depends_on) ? task.frontmatter.depends_on : [];
        for (const depId of deps) {
          if (typeof depId !== 'string' || !depId.trim()) continue;
          if (!map.has(depId)) map.set(depId, { exists: false, resolved: true });
        }
      }
    }
    return map;
  }, [columns, config]);

  const triggerAutoSave = useCallback(() => {
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = setTimeout(() => {
      if (isSavingRef.current) return;
      isSavingRef.current = true;
      saveDrawerMetadata().finally(() => {
        isSavingRef.current = false;
      });
    }, 150);
  }, [saveDrawerMetadata]);

  const flushAutoSave = useCallback(async () => {
    if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = null;
    if (isSavingRef.current) {
      await new Promise(resolve => {
        const check = setInterval(() => {
          if (!isSavingRef.current) {
            clearInterval(check);
            resolve(undefined);
          }
        }, 20);
      });
    }
  }, []);

  const handleClose = useCallback(async () => {
    await flushAutoSave();
    await saveDrawer();
  }, [flushAutoSave, saveDrawer]);

  const handleProtectedClose = useCallback(async () => {
    // 📖 t153: a comment being written is saved on leaving, without a question.
    if (hasCommentDrafts()) {
      await handleClose();
      return;
    }
    if (hasUnsavedDrawerEdits || lastSaveError) {
      const msg = lastSaveError
        ? `${lastSaveError}\n\nDiscard your unsaved edits? They will be kept as a draft you can restore.`
        : 'You have unsaved edits. Discard them? They will be kept as a draft you can restore.';
      if (!confirm(msg)) return;
      forceCloseDrawer();
      return;
    }
    await handleClose();
  }, [forceCloseDrawer, handleClose, hasCommentDrafts, hasUnsavedDrawerEdits, lastSaveError]);

  const handleMinimize = useCallback(async () => {
    const id = drawerTaskId;
    if (!id) return;
    // 📖 t91: not a Back, so a task in the bar keeps its place there.
    useMinimizedTasks.getState().setKeepOnClose(id);
    await handleProtectedClose();
    const bar = useMinimizedTasks.getState();
    if (useStore.getState().drawerTaskId === id) {
      bar.setKeepOnClose(null);
      return;
    }
    if (!bar.ids.includes(id)) bar.minimize(id);
  }, [drawerTaskId, handleProtectedClose]);

  const safeCloseDrawer = useCallback(async () => {
    await flushAutoSave();
    closeDrawer();
  }, [closeDrawer, flushAutoSave]);

  const handleDelete = useCallback(async () => {
    if (!drawerTaskId) return;
    if (!confirm(`${t('common.delete')} ${drawerTaskId.toUpperCase()}?`)) return;
    await deleteTask(drawerTaskId);
    await safeCloseDrawer();
  }, [deleteTask, drawerTaskId, safeCloseDrawer, t]);

  const handleArchiveToggle = useCallback(async () => {
    if (!drawerTaskId) return;
    if (isTaskArchived) {
      await unarchiveTask(drawerTaskId);
    } else {
      await flushAutoSave();
      await archiveTask(drawerTaskId);
    }
  }, [archiveTask, drawerTaskId, flushAutoSave, isTaskArchived, unarchiveTask]);

  const handleSendToAgent = useCallback(() => {
    if (!drawerTaskId) return;
    void sendTaskToAgent(drawerTaskId);
  }, [drawerTaskId, sendTaskToAgent]);

  const handleCopyTaskUrl = useCallback(async () => {
    if (!drawerTaskId) return;
    const url = new URL(buildTaskUrl(drawerTaskId, projectName), window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(url);
      toast('Task URL copied', 'success');
    } catch {
      toast(url, 'info', 8000);
    }
  }, [drawerTaskId, projectName, toast]);

  // 📖 t110: the same task URL as "Copy URL", opened in a new browser tab,
  // where the task starts maximized (`maximized=1`, see task-maximized.ts).
  const handleOpenInNewTab = useCallback(() => {
    if (!drawerTaskId) return;
    const url = new URL(buildTaskUrl(drawerTaskId, projectName), window.location.origin).toString();
    window.open(withMaximizedParam(url), '_blank', 'noopener,noreferrer');
  }, [drawerTaskId, projectName]);

  const handleSelectTask = useCallback(async (taskId: string) => {
    if (taskId === drawerTaskId) return;
    await flushAutoSave();
    // 📖 t153: saved with everything else that was open, so nothing is left to ask about.
    const commentsSaved = hasCommentDrafts();
    if (!(await saveCommentDrafts())) return;
    if (!commentsSaved && (hasUnsavedDrawerEdits || lastSaveError)) {
      const shouldDiscard = confirm('Switch tasks and discard current unsaved edits? They will be kept as a draft you can restore.');
      if (!shouldDiscard) return;
      // 📖 t91: the close in between is not a Back: a task in the bar stays there.
      if (drawerTaskId) useMinimizedTasks.getState().setKeepOnClose(drawerTaskId);
      forceCloseDrawer();
    }
    await openDrawer(taskId, { replace: true });
  }, [drawerTaskId, flushAutoSave, forceCloseDrawer, hasCommentDrafts, hasUnsavedDrawerEdits, lastSaveError, openDrawer, saveCommentDrafts]);

  // 📖 t91: a click in the bar of minimized tasks switches like the left column.
  useEffect(() => {
    useMinimizedTasks.getState().setSwitchTo(handleSelectTask);
    return () => useMinimizedTasks.getState().setSwitchTo(null);
  }, [handleSelectTask]);

  const toggleSection = useCallback((name: string) => {
    setCollapsedSections(current => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  const toggleCategorySection = useCallback((name: string) => {
    setCollapsedCategorySections(current => {
      const next = new Set(current);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }, []);

  // 📖 Focus on open moved into TaskTitleEditor: only an untitled (new) task
  // opens with the cursor in the title; titles are renamed via the pencil.


  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        // 📖 Esc acts like the OK button: save and close.
        void handleClose();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 's') {
        e.preventDefault();
        void handleClose();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === 'Backspace') {
        e.preventDefault();
        void handleDelete();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [handleClose, handleDelete, handleProtectedClose, isOpen]);

  // 📖 One Cmd+Z history for the whole task window (src/lib/drawer-history.ts):
  // title, description, subtasks and their checkboxes, category, report.
  // Capture phase, so it runs before the description editor and the inputs,
  // whose own undo only covered their own text. Shift+Cmd+Z redoes.
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e: KeyboardEvent) => {
      // 📖 One Esc closes from the description editor too (like OK), unless a
      // BlockNote menu is open: then BlockNote closes that menu first.
      if (e.key === 'Escape' && escapeClosesFromEditor(e.target, document)) {
        e.preventDefault();
        e.stopPropagation();
        void handleClose();
        return;
      }
      if (!(e.metaKey || e.ctrlKey) || e.altKey || e.key.toLowerCase() !== 'z') return;
      // 📖 While a subtask is being renamed, Cmd+Z first undoes the typing in that field.
      if ((e.target as HTMLElement | null)?.closest?.('[data-kd-native-undo]')) return;
      e.preventDefault();
      e.stopPropagation();
      if (editLocked) return;
      const changed = e.shiftKey ? redoDrawer() : undoDrawer();
      if (changed) {
        markDrawerDirty();
        triggerAutoSave();
      }
    };
    window.addEventListener('keydown', handler, true);
    return () => window.removeEventListener('keydown', handler, true);
  }, [isOpen, editLocked, undoDrawer, redoDrawer, markDrawerDirty, triggerAutoSave, handleClose]);

  const handleSubtasksChange = useCallback((subtasks: Subtask[]) => {
    // 📖 Live agent edit (t309): read-only lock while a session edits the task.
    if (editLocked) return;
    updateDrawerData(data => ({ ...data, subtasks }));
    markDrawerDirty();
    triggerAutoSave();
  }, [editLocked, markDrawerDirty, triggerAutoSave, updateDrawerData]);

  // 📖 Attachments: drop files/links anywhere on the open task (useTaskAttachments).
  const { containerProps: attachmentDrop, sectionProps: attachmentSection, questionFiles } = useTaskAttachments(editLocked, triggerAutoSave);

  if (!drawerData || !isDesktop) return null;

  const updateField = <K extends keyof typeof drawerData.frontmatter>(
    key: K,
    value: (typeof drawerData.frontmatter)[K]
  ) => {
    // 📖 Live agent edit (t309): single choke point for every frontmatter
    // field (title, category, report, dependencies): no writes while locked.
    if (editLocked) return;
    updateDrawerData(data => ({
      ...data,
      frontmatter: { ...data.frontmatter, [key]: value },
    }));
    markDrawerDirty();
    triggerAutoSave();
  };

  const rawTitle = (drawerData.frontmatter.title as string) || '';
  // 📖 The category is a first-class frontmatter field since 0.53.0. Legacy
  // files that predate the field carry it as a leading `[BRACKET]` in the
  // title; the fallback keeps those files editable without a migration step.
  const parsedTitle = parseTaskTitle(rawTitle);
  const displayCategory =
    (drawerData.frontmatter.category || '').trim() || parsedTitle.category || '';

  const handleCleanTitleChange = (newCleanTitle: string) => {
    // 📖 The title is clean prose; the category lives in its own field, so a
    // title edit never touches it and never rewrites the filename.
    updateField('title', newCleanTitle);
    // 📖 Guard: on a legacy file the category sits in the title bracket. A
    // title edit would drop it silently, so the bracket is migrated into the
    // `category:` field before it disappears.
    if (parsedTitle.category) {
      updateField('category', parsedTitle.category);
    }
  };

  const handleCategorySubmit = (newCat: string) => {
    // 📖 Upper-cased on save so the chip, the grouping key and the filename
    // segment all agree (the filename normalizes further to ASCII anyway).
    updateField('category', newCat.trim().toUpperCase() || '');
    // 📖 A legacy title still carrying its `[BRACKET]` is migrated on edit:
    // the bracket is stripped so it cannot keep feeding the fallback and
    // resurrect a cleared category on the next reload.
    if (parsedTitle.category) {
      updateField('title', parsedTitle.cleanTitle.trim());
    }
    setIsEditingCategory(false);
  };

  const currentDependsOn = Array.isArray(drawerData.frontmatter.depends_on)
    ? drawerData.frontmatter.depends_on.filter((depId): depId is string => typeof depId === 'string')
    : [];

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      className={`flex flex-1 min-h-0 ${
        variant === 'page' ? 'hidden gap-5 p-5 md:flex' : 'flex-col'
      } ${variant === 'page' && config.ui.background === 'solid' ? 'board-bg' : ''}`}
    >
      {/* 📖 Panel variant (t337): embedded in the agent page's right panel,
       * so no page padding or board background, and the task navigator is
       * dropped: the panel shows exactly the drawer store's open task. */}
      {/* 📖 Frameless editor (t335): the task list is a flat index on the page
       * background, the editing sheet is the only paper surface. No panel
       * borders, no blur, no shadow: one visible boundary per region. The
       * navigator only exists in the page variant; the panel variant shows
       * the open task alone. */}
      {/* 📖 t91: all board columns side by side in a horizontal strip, one
          column wide. A horizontal trackpad swipe (Shift+wheel with a mouse)
          shows the next / previous column; CSS scroll snap lets the strip
          settle smoothly on a whole column when the scrolling stops. The strip
          jumps to the open task's column whenever that column changes. At the
          first and last column a further swipe pulls the columns a little and
          they spring back, then settle on a whole column (useRubberBand; the
          browser's own bounce is off). */}
      {showSide && sidebarMode === 'column' && (
      <aside
        ref={sidebarStripRef}
        data-sidebar-column-strip
        className="h-full w-[336px] flex-none snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-none"
      >
        {/* 📖 One inner row: the rubber band moves only this element. */}
        <div ref={sidebarStripRowRef} data-sidebar-column-row className="flex h-full w-max will-change-transform">
        {columns.map((column, index) => (
          <div
            key={column.name}
            data-sidebar-column={column.name}
            className="flex h-full w-[336px] flex-none snap-start snap-always flex-col overflow-hidden"
          >
            <Column
              column={column}
              filteredTasks={sideColumns[index]?.tasks ?? column.tasks}
              searchMatches={searchMatches}
              density={density}
              draggedTaskId={sideDrag?.id ?? null}
              draggedFromCol={sideDrag?.from ?? null}
              draggedColIndex={null}
              onCardDragStart={(id, from) => setSideDrag({ id, from })}
              onCardDragEnd={() => setSideDrag(null)}
              onDrop={(toCol, toIndex, beforeId) => {
                if (sideDrag) {
                  // 📖 A selected task drags the whole selection (src/lib/multi-select.ts).
                  const group = dragGroup(sideDrag.id, useStore.getState().selectedTaskIds);
                  if (group.length > 1) void moveTaskBlock(group, toCol, beforeId ?? null);
                  else void moveTask(sideDrag.id, sideDrag.from, toCol, toIndex);
                }
                setSideDrag(null);
              }}
              onColumnDragStart={() => {}}
              onColumnDragEnd={() => {}}
              columnIndex={index}
            />
          </div>
        ))}
        </div>
      </aside>
      )}
      {showSide && sidebarMode === 'all' && (
      <aside className="flex h-full w-1/4 min-w-[260px] max-w-[360px] flex-col overflow-hidden">
        <div className="space-y-2 px-2 py-3">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[12px] font-semibold uppercase tracking-wider text-fg-muted">
              {t('taskWorkspace.allTasks')}
            </div>
            <div className="flex items-center gap-0.5 rounded-md bg-secondary p-0.5">
              {(['status', 'category'] as const).map(mode => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={groupMode === mode}
                  onClick={() => setGroupMode(mode)}
                  className={`h-5 rounded px-2 text-[11px] font-medium transition-colors ${
                    groupMode === mode
                      ? 'bg-bg-hover text-fg'
                      : 'text-fg-muted hover:text-fg'
                  }`}
                >
                  {mode === 'status' ? t('taskWorkspace.groupByStatus') : t('taskWorkspace.groupByCategory')}
                </button>
              ))}
            </div>
          </div>
          <div className="text-[12.5px] text-fg-faint">
            {groupMode === 'status' ? t('taskWorkspace.switchHint') : t('taskWorkspace.switchHintCategory')}
          </div>
        </div>
        <div ref={sidebarListRef} className="flex-1 space-y-3 overflow-y-auto p-3">
          {groupMode === 'status' ? (
            sideColumns.map(column => (
              <TaskSection
                key={column.name}
                title={column.name}
                count={column.tasks.length}
                tasks={column.tasks.map(task => ({ task, columnName: column.name }))}
                collapsed={collapsedSections.has(column.name)}
                activeTaskId={drawerTaskId}
                onToggle={toggleSection}
                onSelectTask={(taskId) => { void handleSelectTask(taskId); }}
              />
            ))
          ) : categoryGroups.length === 0 ? (
            <div className="px-3 py-3 text-[11.5px] text-fg-muted">No tasks.</div>
          ) : (
            categoryGroups.map(group => (
              <TaskSection
                key={group.key || '__uncategorized__'}
                title={group.label ? `[${group.label}]` : t('taskWorkspace.uncategorized')}
                count={group.tasks.length}
                tasks={group.tasks}
                collapsed={collapsedCategorySections.has(group.key)}
                activeTaskId={drawerTaskId}
                onToggle={toggleCategorySection}
                onSelectTask={(taskId) => { void handleSelectTask(taskId); }}
                categoryMode
                dataKey={group.key}
              />
            ))
          )}
        </div>
      </aside>
      )}

      {/* 📖 Open task framed in Kandown green, like its card on the left.
          t91 (variant B): the whole task area carries the light green of the
          open card; text fields (.kd-text-field) stay on the card color
          (globals.css, [data-task-tinted]). */}
      <main {...attachmentDrop} data-task-tinted className="flex h-full min-w-0 flex-1 flex-col overflow-hidden rounded-2xl bg-primary/[0.08] shadow-[0_1px_4px_rgba(0,0,0,0.06)] ring-2 ring-primary">
        {/* 📖 `relative`: the chat presence floating blob (AgentPresenceBadge)
            anchors to this header, hovering over the panel just below it. */}
        <div className="relative flex flex-col items-start gap-2 border-b border-border px-5 py-3">
          {/* 📖 Back lives in the task itself (top left, own row); the meta
              line (id, category, column, subtasks, links) sits below it. */}
          {/* 📖 t91: Minimize next to Back closes the task (same unsaved-edit
              guard as Back) and puts it into the bar at the bottom
              (MinimizedTaskBar); only when the task really closed. */}
          {/* 📖 t110: Maximize (column on the left and filter row disappear,
              the minimized bar stays) turns into Restore while maximized;
              "Open in new tab" opens the task URL in a new browser tab. All
              top-row buttons about 25 % smaller (TOP_ROW_BUTTON). */}
          <div data-task-top-row className="flex items-center gap-1.5">
            <KbdButton
              variant="secondary"
              icon="ArrowLeft"
              label={t('common.back')}
              title={t('taskWorkspace.backToCards', 'Back to cards')}
              onClick={handleProtectedClose}
              className={TOP_ROW_BUTTON}
              iconSize={TOP_ROW_ICON}
            />
            <KbdButton
              variant="secondary"
              icon="Minus"
              label={t('taskWorkspace.minimize')}
              title={t('taskWorkspace.minimizeTitle')}
              onClick={handleMinimize}
              className={TOP_ROW_BUTTON}
              iconSize={TOP_ROW_ICON}
            />
            {variant === 'page' && (
              <KbdButton
                variant="secondary"
                icon={maximized ? 'Restore' : 'Maximize'}
                label={maximized ? t('taskWorkspace.restore', 'Restore') : t('taskWorkspace.maximize', 'Maximize')}
                title={maximized
                  ? t('taskWorkspace.restoreTitle', 'Restore: normal size, column and filters visible again')
                  : t('taskWorkspace.maximizeTitle', 'Maximize: show the task as large as possible')}
                onClick={toggleMaximized}
                className={TOP_ROW_BUTTON}
                iconSize={TOP_ROW_ICON}
              />
            )}
            <KbdButton
              variant="secondary"
              icon="ExternalLink"
              label={t('taskWorkspace.openInNewTab', 'Open in new tab')}
              title={t('taskWorkspace.openInNewTabTitle', 'Open this task in a new browser tab')}
              onClick={handleOpenInNewTab}
              className={TOP_ROW_BUTTON}
              iconSize={TOP_ROW_ICON}
            />
          </div>
          {/* 📖 t91: title between Back and the meta line; it stays in the
              fixed header, so it never scrolls away. */}
          <div data-task-header-title className="self-stretch min-w-0">
            <TaskTitleEditor
              value={parsedTitle.cleanTitle}
              taskKey={drawerTaskId}
              readOnly={editLocked}
              placeholder={t('drawer.taskTitle')}
              sizeClass="text-[24px]"
              focusDelayMs={160}
              onCommit={handleCleanTitleChange}
            />
          </div>
          {/* 📖 t91: the meta line (id, category, column, ...) stays in the
              fixed header too, under the title; only the content below scrolls. */}
          <div data-task-meta-line className="relative flex self-stretch min-w-0 items-center gap-2.5 flex-wrap">
            <span className="font-mono text-[12.5px] text-fg-muted tabular-nums">
              {drawerTaskId?.toUpperCase()}
            </span>

            {/* 📖 Live agent edit (t309): session blob + read-only notice while
                an agent owns this task. */}
            {editLockSession && <AgentBlobatar sessionId={editLockSession.sessionId} size={20} />}
            {/* 📖 Chat presence: the session blob while an active chat session
                pointed here with [show: tXXX] (non-locking). */}
            <AgentPresenceBadge taskId={drawerTaskId} />
            {editLocked && (
              <span className="text-[11px] font-medium text-amber-600 dark:text-amber-300">
                {t('agentEdits.editorLocked', 'An agent is editing this task. Fields are read-only until it finishes.')}
              </span>
            )}

            {/* 📖 Category and Element: list of the board's values with a search
                field on top, Enter takes a new value (PropertyPicker). */}
            <PropertyPicker
              label="Category"
              name="category"
              value={displayCategory}
              options={boardCategories(columns)}
              normalize={value => value.trim().toUpperCase()}
              onChange={handleCategorySubmit}
              renderValue={(value, open) => <CategoryChip category={value} onClick={editLocked ? undefined : open} />}
              disabled={editLocked}
            />
            {/* 📖 t96: several Elements, chips side by side plus "+ Element". */}
            <ElementsPicker
              values={taskElements(drawerData.frontmatter.element)}
              options={boardElements(columns)}
              onChange={next => updateField('element', elementsValue(next))}
              disabled={editLocked}
            />

            {/* 📖 t98: click on the column name lists all columns to move the task. */}
            {currentCol && (
              <ColumnPicker
                current={currentCol}
                columns={columns.map(column => column.name)}
                disabled={editLocked}
                onMove={column => { void flushAutoSave().then(() => moveOpenTask(column)); }}
              />
            )}
            {drawerData.subtasks.length > 0 && (
              <span className="text-[12px] text-fg-muted tabular-nums">
                <ChecklistCounts {...countChecklist(drawerData.subtasks)} />
              </span>
            )}
            <button
              type="button"
              onClick={handleCopyTaskUrl}
              className="text-[12.5px] text-fg-muted underline underline-offset-2 hover:text-fg"
              title={t('taskWorkspace.copyUrl')}
            >
              {t('taskWorkspace.copyUrl')}
            </button>

            {/* Compact Header Dependencies Hoverable Menu */}
            <DependenciesHeaderMenu
              currentTaskId={drawerTaskId || ''}
              dependsOn={currentDependsOn}
              depResolution={depResolution}
              onUpdateDependencies={nextDeps => {
                updateField('depends_on', nextDeps.length > 0 ? nextDeps : undefined);
              }}
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-5">
          <div className="flex flex-col gap-5">
            {/* 📖 Live agent edit (t309): live diff of the agent's writes,
                refresh-free. Self-hiding while the task has no diff yet. */}
            {drawerTaskId && <DiffOverlay taskId={drawerTaskId} />}

            <div data-task-section="description" className="scroll-mt-3">
              <div className="text-[12px] font-semibold uppercase tracking-wider text-fg-muted mb-2">
                {t('drawer.description')}
              </div>
              <BlockNoteMarkdownEditor
                value={drawerData.body}
                readOnly={editLocked}
                onChange={val => {
                  if (editLocked) return;
                  updateDrawerData(data => ({ ...data, body: val }));
                  markDrawerDirty();
                  triggerAutoSave();
                }}
                placeholder={t('drawer.descriptionPlaceholder')}
                minHeight="280px"
              />
            </div>

            <div className="h-px bg-border -mx-5" />

            {/* 📖 t101: questions between description and DOD, same list as the subtasks. */}
            <div data-task-section="questions" className="scroll-mt-3">
              <SubtaskEditor
                kind="questions"
                questionFiles={questionFiles}
                subtasks={drawerData.subtasks}
                onSubtasksChange={handleSubtasksChange}
              />
            </div>

            <div className="h-px bg-border -mx-5" />

            {/* 📖 data-task-section: the chat [show:] directive anchor target. */}
            <div data-task-section="subtasks" className="scroll-mt-3">
              <SubtaskEditor
                subtasks={drawerData.subtasks}
                onSubtasksChange={handleSubtasksChange}
              />
            </div>

            <div className="h-px bg-border -mx-5" />

            {/* 📖 Attachments and links (files and links are dropped anywhere on the task). */}
            <AttachmentsSection {...attachmentSection} />

            <div className="h-px bg-border -mx-5" />

            {/* 📖 t121: € limit, model and effort of this ticket for the KI script. */}
            <KiRunSettings
              frontmatter={drawerData.frontmatter}
              eurPerUsd={config.agent.eurPerUsd}
              disabled={editLocked}
              onChange={updateField}
            />
            <div className="h-px bg-border -mx-5" />

            {/* 📖 t102/t107: KI sessions of the task, only when there are any. */}
            {parseSessions(sessions).length > 0 && (
              <>
                <SessionsSection
                  taskId={drawerData.frontmatter.id}
                  value={sessions}
                  limit={drawerData.frontmatter.eur_limit}
                  eurPerUsd={config.agent.eurPerUsd}
                />
                <div className="h-px bg-border -mx-5" />
              </>
            )}

            <div data-task-section="report" className="scroll-mt-3">
              <TaskComments
                key={drawerData.frontmatter.id}
                frontmatter={drawerData.frontmatter}
                readOnly={editLocked}
                onChange={updateField}
              />
            </div>

            {drawerTaskId && (
              <TaskAgentRunControls taskId={drawerTaskId} frontmatter={drawerData.frontmatter} />
            )}

            {drawerTaskId && (
              <TaskExtensionSurface taskId={drawerTaskId} frontmatter={drawerData.frontmatter} />
            )}
          </div>
        </div>

        {lastSaveError && (
          <div className="flex items-center gap-2 border-t border-danger/30 bg-danger/10 px-4 py-2">
            <span className="flex-1 truncate text-[12px] text-danger" title={lastSaveError}>{lastSaveError}</span>
            <KbdButton variant="primary" label="Retry save" onClick={saveDrawer} />
          </div>
        )}
        <div className="flex items-center justify-between gap-2 border-t border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <KbdButton
              variant="danger"
              icon="Trash"
              label={t('drawer.deleteTask')}
              shortcut="⌘⌫"
              onClick={handleDelete}
            />
            <KbdButton
              variant="secondary"
              icon={isTaskArchived ? 'ArchiveRestore' : 'Archive'}
              label={t(isTaskArchived ? 'drawer.restore' : 'drawer.archive')}
              onClick={handleArchiveToggle}
            />
            {agentHook && (
              <KbdButton
                variant="secondary"
                icon="Arrow"
                label={`${t('drawer.sendToAgent')} · ${agentHook.label}`}
                onClick={handleSendToAgent}
                title={t('drawer.sendToAgentTitle')}
              />
            )}
            {/* 📖 "Ask the agent" (t308): opens the chat with this task as the
             * pre-compiled context (the agent page since t337). Hidden when
             * the useAgents flag is off. */}
            {config.agent.useAgents !== false && (
              <button
                type="button"
                onClick={() => { if (drawerTaskId) openSidebar(drawerTaskId); }}
                title={t('agentChat.askAgentTitle', 'Open the agent chat with this task as context')}
                className="inline-flex items-center gap-2 rounded-xl border border-border bg-bg px-3 py-2 text-[13px] font-semibold text-fg shadow-sm transition-colors hover:border-border-strong hover:bg-bg-2"
              >
                <IconMessage size={14} stroke={1.8} />
                <span>{t('agentChat.askAgent', 'Ask the agent')}</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            {hasUnsavedDrawerEdits && (
              <span className="text-[11px] text-amber-600 dark:text-amber-300" title="Unsaved edits kept as a draft if you close">
                ● unsaved
              </span>
            )}
            {/* 📖 One button: Kandown autosaves every edit, so Cancel and Save & Close did the same. */}
            <KbdButton
              variant="primary"
              label={t('drawer.ok', 'OK')}
              shortcut="Esc · ⌘S"
              onClick={handleClose}
            />
          </div>
        </div>
      </main>
    </motion.div>
  );
}
