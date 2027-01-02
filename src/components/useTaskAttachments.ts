/**
 * @file Attachments of the open task: drop handling and list changes
 * @description Files and browser links dropped anywhere on the open task are
 * attached (src/lib/attachments.ts). While something droppable is dragged over
 * the task, the Attachments section scrolls into view and is framed in
 * Kandown green. Drops are caught in the capture phase, so the description
 * editor does not take the file itself.
 * 📖 t149: files dropped on a question (`data-question`) are also named in it.
 * Every change goes through updateDrawerData: it is saved like any edit and
 * undone with Cmd+Z. A removed file is marked for deletion; the daemon deletes
 * it after the task is saved and closed, if no task uses it any more.
 *
 * @functions
 *  → useTaskAttachments — props for the task container, the section and the questions
 * @exports useTaskAttachments
 */

import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from '../lib/store';
import {
  attachmentName,
  decodeLinks,
  decodeList,
  dragHasFiles,
  dragHasLink,
  encodeLinks,
  encodeList,
  linkFromDrop,
  withEntry,
  withoutEntry,
  type LinkEntry,
} from '../lib/attachments';
import { questionLabel, withQuestionAttachment } from '../lib/questions';
import type { ProjectLink } from '../lib/project-link';
import { attachLatestDownload, listTicketProjects, openAttachmentFile, openTicketProject, uploadAttachment } from '../lib/filesystem';

const sameLink = (a: LinkEntry, b: LinkEntry) => a.url === b.url;

export function useTaskAttachments(readOnly: boolean, triggerAutoSave: () => void) {
  const drawerData = useStore(s => s.drawerData);
  const updateDrawerData = useStore(s => s.updateDrawerData);
  const markDrawerDirty = useStore(s => s.markDrawerDirty);
  const markAttachmentRemoved = useStore(s => s.markAttachmentRemoved);
  const toast = useStore(s => s.toast);
  const { t } = useTranslation();
  const [dropActive, setDropActive] = useState(false);
  const [uploading, setUploading] = useState<string[]>([]);
  const depth = useRef(0);
  const sectionRef = useRef<HTMLDivElement>(null);
  const autoSave = useRef(triggerAutoSave);
  autoSave.current = triggerAutoSave;

  const attachments = decodeList(drawerData?.frontmatter.attachments);
  const links = decodeLinks(drawerData?.frontmatter.links);

  // 📖 t124: "Open in Xcode"; asked again when another task is opened or its Element changes.
  const taskId = drawerData?.frontmatter.id;
  const elementKey = JSON.stringify(drawerData?.frontmatter.element ?? null);
  const [projects, setProjects] = useState<{ id: string; list: ProjectLink[] } | null>(null);
  useEffect(() => {
    if (!taskId) return;
    let current = true;
    listTicketProjects(taskId)
      .then(list => { if (current) setProjects({ id: taskId, list }); })
      .catch(() => { if (current) setProjects(null); });
    return () => { current = false; };
  }, [taskId, elementKey]);

  const change = useCallback((edit: (files: string[], links: LinkEntry[]) => { files: string[]; links: LinkEntry[] }) => {
    updateDrawerData(data => {
      const next = edit(decodeList(data.frontmatter.attachments), decodeLinks(data.frontmatter.links));
      return {
        ...data,
        frontmatter: { ...data.frontmatter, attachments: encodeList(next.files), links: encodeLinks(next.links) },
      };
    });
    markDrawerDirty();
    autoSave.current();
  }, [markDrawerDirty, updateDrawerData]);

  useEffect(() => {
    if (dropActive) sectionRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [dropActive]);

  // 📖 Copies files into tasks/attachments one after the other (drop and "+ Attachment").
  // `question`: label of the question they belong to ("2.1").
  const attachFiles = async (files: File[], question?: string) => {
    for (const file of files) {
      setUploading(list => [...list, file.name]);
      try {
        const path = await uploadAttachment(file);
        if (question) {
          updateDrawerData(data => ({
            ...data,
            subtasks: data.subtasks.map(item => (item.question !== undefined && questionLabel(item) === question
              ? withQuestionAttachment(item, attachmentName(path)) : item)),
          }));
        }
        change((current, currentLinks) => ({ files: withEntry(current, path), links: currentLinks }));
      } catch (error) {
        toast(`Could not attach ${file.name}: ${(error as Error).message}`, 'error', 8000);
      } finally {
        setUploading(list => {
          const i = list.indexOf(file.name);
          return i === -1 ? list : [...list.slice(0, i), ...list.slice(i + 1)];
        });
      }
    }
  };

  const droppable = (e: React.DragEvent) =>
    !readOnly
    && useStore.getState().draggingTaskId === null
    && (dragHasFiles(Array.from(e.dataTransfer.types)) || dragHasLink(Array.from(e.dataTransfer.types)));

  const containerProps = {
    onDragEnterCapture: (e: React.DragEvent) => {
      if (!droppable(e)) return;
      depth.current += 1;
      setDropActive(true);
    },
    onDragOverCapture: (e: React.DragEvent) => {
      if (!droppable(e)) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
    },
    onDragLeaveCapture: (e: React.DragEvent) => {
      if (!droppable(e)) return;
      depth.current = Math.max(0, depth.current - 1);
      if (depth.current === 0) setDropActive(false);
    },
    onDropCapture: (e: React.DragEvent) => {
      if (!droppable(e)) return;
      e.preventDefault();
      e.stopPropagation();
      depth.current = 0;
      setDropActive(false);
      const files = Array.from(e.dataTransfer.files);
      if (files.length > 0) {
        void attachFiles(files, (e.target as Element).closest?.('[data-question]')?.getAttribute('data-question') ?? undefined);
        return;
      }
      const link = linkFromDrop(e.dataTransfer.getData('text/uri-list'), e.dataTransfer.getData('text/plain'));
      if (link) change((current, currentLinks) => ({ files: current, links: withEntry(currentLinks, link, sameLink) }));
    },
  };

  const sectionProps = {
    ref: sectionRef,
    attachments,
    links,
    projects: projects && projects.id === taskId ? projects.list : [],
    uploading,
    dropActive,
    readOnly,
    onRemoveAttachment: (path: string) => {
      markAttachmentRemoved(path);
      change((current, currentLinks) => ({ files: withoutEntry(current, path), links: currentLinks }));
    },
    onOpenAttachment: (path: string) => {
      openAttachmentFile(path)
        .then(({ revealed }) => {
          if (revealed) toast('This file could start a program: shown in Finder instead of opened.', 'info', 6000);
        })
        .catch(error => toast(`Could not open ${path}: ${(error as Error).message}`, 'error', 8000));
    },
    onOpenProject: (key: string) => {
      if (!taskId) return;
      // 📖 t134: a test board needs a few seconds to start; without the hint a second click follows.
      if (projects?.list.find(project => project.key === key)?.testBoard) {
        toast(t('attachments.testBoardStarting', 'Starting the test board of {{id}} …', { id: taskId }), 'info', 4000);
      }
      openTicketProject(taskId, key)
        .catch(error => toast(`Could not open the project: ${(error as Error).message}`, 'error', 8000));
    },
    onAddFiles: (files: File[]) => { void attachFiles(files); },
    onAddLatestDownload: () => {
      setUploading(list => [...list, 'Downloads …']);
      attachLatestDownload()
        .then(({ path, source }) => {
          change((current, currentLinks) => ({ files: withEntry(current, path), links: currentLinks }));
          toast(`Attached ${source} from Downloads`, 'success', 4000);
        })
        .catch(error => toast(`Could not attach from Downloads: ${(error as Error).message}`, 'error', 8000))
        .finally(() => setUploading(list => list.filter(name => name !== 'Downloads …')));
    },
    onAddLink: (link: LinkEntry) => change((current, currentLinks) => ({ files: current, links: withEntry(currentLinks, link, sameLink) })),
    onRemoveLink: (link: LinkEntry) => change((current, currentLinks) => ({ files: current, links: withoutEntry(currentLinks, link, sameLink) })),
  };

  const questionFiles = {
    attachments,
    onOpen: sectionProps.onOpenAttachment,
    onAdd: (files: File[], question: string) => { if (!readOnly) void attachFiles(files, question); },
  };

  return { containerProps, sectionProps, questionFiles };
}
