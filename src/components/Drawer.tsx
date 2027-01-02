/**
 * @file Task drawer editor
 * @description Full-height task detail editor for title, description, subtasks,
 * report, save/close, autosave, and deletion.
 *
 * 📖 The drawer edits the parsed task file and writes changes back into
 * frontmatter, keeping `tasks/<id>.md` as the single source of truth for board
 * state and rich task context.
 * 📖 Destructive keyboard deletion uses Cmd/Ctrl+Backspace instead of a naked
 * Delete key so normal text editing inside title and description remains
 * predictable.
 * 📖 Layout keeps the writing surface focused: title, dependencies,
 * DESCRIPTION, editable SUBTASKS, then REPORT. Subtasks remain markdown-backed
 * checklist items so agents and the UI share the same source of truth.
 * 📖 Live agent edits (t309): while an agent session edits the open task
 * (`agent_edit_started` board events), the editor locks to read-only
 * (title, category, description, subtasks, report, dependencies), shows the
 * session's blob avatar in the header and renders the DiffOverlay live-diff
 * panel under the title. Unlocks on `agent_edit_ended`.
 *
 * @functions
 *  → Drawer — task editor panel with keyboard shortcuts and autosave
 *
 * @exports Drawer
 * @see src/lib/store.ts
 * @see src/components/SubtaskEditor.tsx
 */

import { useEffect, useRef, useCallback, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useTranslation } from 'react-i18next';
import { IconMessage } from '@tabler/icons-react';
import { KbdButton } from './KbdButton';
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
import { CategoryChip } from './CategoryChip';
import { PropertyPicker } from './PropertyPicker';
import { ElementsPicker } from './ElementsPicker';
import { ColumnPicker } from './ColumnPicker';
import { elementsValue, taskElements } from '../lib/elements';
import { AttachmentsSection } from './AttachmentsSection';
import { KiRunSettings } from './KiRunSettings';
import { freshSessions, SessionsSection } from './SessionsSection';
import { useTaskAttachments } from './useTaskAttachments';
import { boardCategories, boardElements } from '../lib/category-filter';
import { useStore } from '../lib/store';
import { buildTaskUrl } from '../lib/task-url';
import { parseSessions } from '../lib/sessions';
import type { Subtask } from '../lib/types';
import { terminalStatus } from '../lib/dependencies';
import { escapeClosesFromEditor } from '../lib/editor-escape';
import { TaskTitleEditor } from './TaskTitleEditor';

export function Drawer() {
  const { t } = useTranslation();
  const drawerTaskId = useStore(s => s.drawerTaskId);
  const drawerData = useStore(s => s.drawerData);
  const columns = useStore(s => s.columns);
  const config = useStore(s => s.config);
  const sessions = freshSessions(columns, drawerTaskId, drawerData?.frontmatter.sessions);
  const projectName = useStore(s => s.projectName);
  const toast = useStore(s => s.toast);
  const closeDrawer = useStore(s => s.closeDrawer);
  const saveDrawer = useStore(s => s.saveDrawer);
  const hasCommentDrafts = useStore(s => s.hasCommentDrafts);
  const saveDrawerMetadata = useStore(s => s.saveDrawerMetadata);
  const moveOpenTask = useStore(s => s.moveOpenTask);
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

  // 📖 Live agent edit (t309): when a session is editing the open task, the
  // editor locks to read-only and shows the live diff + the session blob.
  const editLockSession = useStore(s => (s.drawerTaskId ? s.agentEdits.edits[s.drawerTaskId] : undefined));
  const editLocked = editLockSession !== undefined;

  const isTaskArchived = String(drawerData?.frontmatter.archived) === 'true';
  const updateDrawerData = useStore(s => s.updateDrawerData);
  const undoDrawer = useStore(s => s.undoDrawer);
  const redoDrawer = useStore(s => s.redoDrawer);

  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSavingRef = useRef(false);

  const isOpen = !!drawerTaskId && !!drawerData;
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 768px)').matches);
  const [isEditingCategory, setIsEditingCategory] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(min-width: 768px)');
    const update = () => setIsDesktop(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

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
  }, [hasCommentDrafts, hasUnsavedDrawerEdits, lastSaveError, forceCloseDrawer, handleClose]);

  const safeCloseDrawer = useCallback(async () => {
    await flushAutoSave();
    closeDrawer();
  }, [flushAutoSave, closeDrawer]);

  const handleDelete = useCallback(async () => {
    if (!drawerTaskId) return;
    if (!confirm(`${t('common.delete')} ${drawerTaskId.toUpperCase()}?`)) return;
    await deleteTask(drawerTaskId);
    await safeCloseDrawer();
  }, [safeCloseDrawer, deleteTask, drawerTaskId, t]);

  const handleArchiveToggle = useCallback(async () => {
    if (!drawerTaskId) return;
    if (isTaskArchived) {
      await unarchiveTask(drawerTaskId);
    } else {
      await flushAutoSave();
      await archiveTask(drawerTaskId);
    }
  }, [drawerTaskId, isTaskArchived, archiveTask, unarchiveTask, flushAutoSave]);

  const currentCol = drawerTaskId
    ? columns.find(c => c.tasks.some(t => t.id === drawerTaskId))?.name
    : null;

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

  const depResolution = useMemo(() => {
    const map = new Map<string, { exists: boolean; resolved: boolean }>();
    const terminal = terminalStatus(config).toLowerCase();
    for (const col of columns) {
      for (const t of col.tasks) {
        const isArch = t.frontmatter && (t.frontmatter.archived === true || t.frontmatter.archived === 'true');
        map.set(t.id, {
          exists: true,
          resolved: isArch || col.name.toLowerCase() === terminal,
        });
      }
    }
    for (const col of columns) {
      for (const t of col.tasks) {
        const deps = Array.isArray(t.frontmatter.depends_on) ? t.frontmatter.depends_on : [];
        for (const d of deps) {
          if (typeof d !== 'string' || !d.trim()) continue;
          if (!map.has(d)) map.set(d, { exists: false, resolved: true });
        }
      }
    }
    return map;
  }, [columns, config]);

  // 📖 Focus on open moved into TaskTitleEditor: only an untitled (new) task
  // opens with the cursor in the title; titles are renamed via the pencil.


  // Keyboard shortcuts
  useEffect(() => {
    if (!isOpen || isDesktop) return;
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
  }, [isOpen, isDesktop, handleProtectedClose, handleClose, handleDelete]);

  // 📖 One Cmd+Z history for the whole task window (src/lib/drawer-history.ts):
  // title, description, subtasks and their checkboxes, category, report.
  // Capture phase, so it runs before the description editor and the inputs,
  // whose own undo only covered their own text. Shift+Cmd+Z redoes.
  useEffect(() => {
    if (!isOpen || isDesktop) return;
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
  }, [isOpen, isDesktop, editLocked, undoDrawer, redoDrawer, markDrawerDirty, triggerAutoSave, handleClose]);

  const handleSubtasksChange = useCallback((subtasks: Subtask[]) => {
    // 📖 Live agent edit (t309): read-only lock while a session edits the task.
    if (editLocked) return;
    updateDrawerData(data => ({ ...data, subtasks }));
    markDrawerDirty();
    triggerAutoSave();
  }, [editLocked, markDrawerDirty, triggerAutoSave, updateDrawerData]);

  // 📖 Attachments: drop files/links anywhere on the open task (useTaskAttachments).
  const { containerProps: attachmentDrop, sectionProps: attachmentSection, questionFiles } = useTaskAttachments(editLocked, triggerAutoSave);

  if (!drawerData || isDesktop) return null;

  const updateField = <K extends keyof typeof drawerData.frontmatter>(
    key: K,
    value: (typeof drawerData.frontmatter)[K]
  ) => {
    // 📖 Live agent edit (t309): single choke point for every frontmatter
    // field (title, category, report, dependencies): no writes while locked.
    if (editLocked) return;
    updateDrawerData(d => ({
      ...d,
      frontmatter: { ...d.frontmatter, [key]: value },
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
    ? drawerData.frontmatter.depends_on.filter((d): d is string => typeof d === 'string')
    : [];

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0 }}
            onClick={handleProtectedClose}
            className="fixed inset-0 bg-black/50 backdrop-blur-[4px] z-[100]"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 10 }}
            transition={{ duration: 0 }}
            className="fixed inset-0 z-[101] flex items-center justify-center p-[10vh] pointer-events-none"
          >
            <div {...attachmentDrop} className="w-[80vw] max-w-[1200px] h-[80vh] pointer-events-auto flex flex-col glass rounded-2xl shadow-2xl">
              {/* Header. `relative`: the chat presence floating blob
                  (AgentPresenceBadge) anchors to it, hovering over the panel
                  just below this line. */}
              <div className="relative flex items-center justify-between px-5 py-3 border-b border-border rounded-t-2xl flex-wrap gap-y-2">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-mono text-[12.5px] text-fg-muted px-1.5 py-0.5 bg-bg-2 border border-border rounded-[4px]">
                    {drawerTaskId?.toUpperCase()}
                  </span>

                  {/* 📖 Live agent edit (t309): session blob + read-only notice
                      while an agent owns this task. */}
                  {editLockSession && <AgentBlobatar sessionId={editLockSession.sessionId} size={20} />}
                  {/* 📖 Chat presence: the session blob while an active chat
                      session pointed here with [show: tXXX] (non-locking). */}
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
                    title="Copy task URL"
                  >
                    Copy URL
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
                <KbdButton
                  variant="icon"
                  icon="X"
                  onClick={handleProtectedClose}
                  title={t('drawer.close')}
                />
              </div>

            {/* Body */}
            <div className="flex-1 overflow-y-auto px-5 py-5">
              <div className="flex flex-col gap-5">
                {/* 📖 Title: plain text + pencil button (TaskTitleEditor). */}
                <TaskTitleEditor
                  value={parsedTitle.cleanTitle}
                  taskKey={drawerTaskId}
                  readOnly={editLocked}
                  placeholder={t('drawer.taskTitle')}
                  sizeClass="text-[22px]"
                  focusDelayMs={250}
                  onCommit={handleCleanTitleChange}
                />

                <div className="h-px bg-border -mx-5" />

                {/* 📖 Live agent edit (t309): live diff of the agent's writes,
                    refresh-free. Self-hiding while the task has no diff yet. */}
                {drawerTaskId && <DiffOverlay taskId={drawerTaskId} />}

                {/* Description (full width) */}
                <div data-task-section="description" className="scroll-mt-3">
                  <div className="text-[12px] font-semibold uppercase tracking-wider text-fg-muted mb-2">
                    {t('drawer.description')}
                  </div>
                  <BlockNoteMarkdownEditor
                    value={drawerData.body}
                    readOnly={editLocked}
                    onChange={val => {
                      if (editLocked) return;
                      updateDrawerData(d => ({ ...d, body: val }));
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

                {/* 📖 t102 Q.16: same table as on the desktop, scrolls sideways. */}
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

                {/* 📖 t149: comments (and the report of older tasks), below subtasks. */}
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

            {/* Footer */}
            {/* 📖 Save-error banner (t110): persists in the footer until the user
             * retries successfully or discards. */}
            {lastSaveError && (
              <div className="flex items-center gap-2 px-4 py-2 bg-danger/10 border-t border-danger/30">
                <span className="text-danger text-[12px] flex-1 truncate" title={lastSaveError}>{lastSaveError}</span>
                <KbdButton
                  variant="primary"
                  label="Retry save"
                  onClick={saveDrawer}
                />
              </div>
            )}
            <div className="flex items-center justify-between gap-2 px-5 py-3 border-t border-border rounded-b-2xl">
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
                {/* 📖 "Ask the agent" (t308): opens the chat with this task as
                 * the pre-compiled context. Mobile parity with the
                 * TaskWorkspace footer action. Hidden when the useAgents flag
                 * is off (t337). */}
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
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
