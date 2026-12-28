/**
 * @file Attachments and links of the open task
 * @description The section below the subtasks: attached files
 * (`attachments/<name>`, click opens the file in a new tab) and web links
 * (click opens the address). "+ Link" opens fields for the address and an
 * optional name. × removes an entry; a file no other task uses is deleted when
 * the task closes (src/lib/attachments.ts, store.runAttachmentCleanup).
 *
 * 📖 t124: "Open in Xcode" stands first and opens the ticket's project on this
 * computer. It comes from .kandown/ki.json, not from the task, so it has no ×.
 * t134: a Kandown ticket gets "Open test board" there (src/cli/lib/ki/test-board.ts).
 *
 * 📖 Files and browser links are dropped anywhere on the open task (the task
 * window handles the drop); while something is dragged over the task, this
 * section is framed in Kandown green with "Drop to attach".
 *
 * @functions
 *  → AttachmentsSection — list, "+ Link" form, drop hint
 * @exports AttachmentsSection
 */

import { forwardRef, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { attachmentName, linkAddress, type LinkEntry } from '../lib/attachments';
import { opensInXcode, type ProjectLink } from '../lib/project-link';

interface AttachmentsSectionProps {
  attachments: string[];
  links: LinkEntry[];
  /** t124: project files this ticket can open. */
  projects: ProjectLink[];
  /** Names still being uploaded (shown greyed). */
  uploading: string[];
  dropActive: boolean;
  readOnly?: boolean;
  onRemoveAttachment: (path: string) => void;
  onOpenAttachment: (path: string) => void;
  onOpenProject: (key: string) => void;
  onAddFiles: (files: File[]) => void;
  onAddLatestDownload: () => void;
  onAddLink: (link: LinkEntry) => void;
  onRemoveLink: (link: LinkEntry) => void;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

export const AttachmentsSection = forwardRef<HTMLDivElement, AttachmentsSectionProps>(function AttachmentsSection(
  { attachments, links, projects, uploading, dropActive, readOnly, onRemoveAttachment, onOpenAttachment, onOpenProject, onAddFiles, onAddLatestDownload, onAddLink, onRemoveLink },
  ref,
) {
  const { t } = useTranslation();
  const [linkForm, setLinkForm] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [url, setUrl] = useState('');
  const [title, setTitle] = useState('');
  const count = attachments.length + links.length + projects.length;

  const [linkError, setLinkError] = useState(false);
  const submitLink = () => {
    const address = linkAddress(url);
    if (!address) {
      setLinkError(true);
      return;
    }
    onAddLink({ url: address, title: title.trim() });
    setUrl('');
    setTitle('');
    setLinkError(false);
    setLinkForm(false);
  };

  return (
    <div
      ref={ref}
      data-task-section="attachments"
      data-drop-active={dropActive || undefined}
      className={`scroll-mt-3 rounded-lg transition-colors ${dropActive ? 'bg-primary/[0.08] ring-2 ring-primary p-3 -m-3' : ''}`}
    >
      <div className="mb-2 flex items-center gap-2">
        <div className="text-[12px] font-semibold uppercase tracking-wider text-fg-muted">
          {t('attachments.title', 'Attachments and links')}
        </div>
        <span className="font-mono text-[11px] text-fg-muted tabular-nums">{count}</span>
        {!readOnly && (
          <div className="ml-auto flex items-center gap-3">
            {/* 📖 "+ Attachment": the system file dialog (Finder). */}
            <button
              type="button"
              data-add-file
              onClick={() => fileInputRef.current?.click()}
              className="text-[12px] text-fg-muted hover:text-fg"
            >
              + {t('attachments.addFile', 'Attachment')}
            </button>
            <button
              type="button"
              data-add-latest-download
              onClick={onAddLatestDownload}
              className="text-[12px] text-fg-muted hover:text-fg"
            >
              + {t('attachments.addLatestDownload', 'Latest from Downloads')}
            </button>
            <button
              type="button"
              data-add-link
              onClick={() => setLinkForm(open => !open)}
              className="text-[12px] text-fg-muted hover:text-fg"
            >
              + {t('attachments.addLink', 'Link')}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              hidden
              data-file-input
              onChange={e => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (files.length > 0) onAddFiles(files);
              }}
            />
          </div>
        )}
      </div>

      {dropActive && (
        <div className="mb-2 rounded-md border-2 border-dashed border-primary px-3 py-3 text-center text-[13px] font-medium text-primary">
          ↓ {t('attachments.dropHere', 'Drop to attach')}
        </div>
      )}

      {linkForm && (
        <div className="mb-2 flex flex-wrap items-center gap-2" data-link-form>
          <input
            type="url"
            autoFocus
            value={url}
            placeholder="https://…"
            onChange={e => { setUrl(e.target.value); setLinkError(false); }}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); submitLink(); }
              if (e.key === 'Escape') { e.preventDefault(); setLinkForm(false); }
            }}
            className="min-w-[220px] flex-1 rounded-md border border-border bg-transparent px-2 py-1 text-[12.5px] outline-none focus:border-primary"
          />
          <input
            type="text"
            value={title}
            placeholder={t('attachments.linkName', 'Name (optional)')}
            onChange={e => setTitle(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.preventDefault(); submitLink(); }
              if (e.key === 'Escape') { e.preventDefault(); setLinkForm(false); }
            }}
            className="w-44 rounded-md border border-border bg-transparent px-2 py-1 text-[12.5px] outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={submitLink}
            className="rounded-md bg-primary px-2.5 py-1 text-[12px] font-medium text-primary-foreground"
          >
            OK
          </button>
          {linkError && (
            <span className="w-full text-[12px] text-red-600 dark:text-red-400" data-link-error>
              {t('attachments.badLink', 'This is not a web address (e.g. www.example.com).')}
            </span>
          )}
        </div>
      )}

      {count === 0 && uploading.length === 0 && !dropActive ? (
        <div className="rounded-md border border-border px-3 py-2 text-[12.5px] text-fg-muted">
          {t('attachments.empty', 'No attachments yet.')}
        </div>
      ) : (
        <ul className="flex flex-col gap-1">
          {projects.map(project => {
            const label = project.testBoard
              ? t('attachments.openTestBoard', 'Open test board')
              : opensInXcode(project.name)
              ? t('attachments.openInXcode', 'Open in Xcode')
              : t('attachments.openProject', 'Open {{name}}', { name: project.name });
            return (
              <li key={`project-${project.key}`} data-project={project.key} className="group flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]">
                <span aria-hidden>🔗</span>
                <button
                  type="button"
                  data-open-project
                  onClick={() => onOpenProject(project.key)}
                  className="min-w-0 flex-1 truncate text-left text-[13px] text-fg underline-offset-2 hover:underline"
                >
                  {projects.length > 1 ? `${label} (${project.key})` : label}
                </button>
              </li>
            );
          })}
          {attachments.map(path => {
            const name = attachmentName(path);
            return (
              <li key={path} data-attachment={path} className="group flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]">
                <span aria-hidden>📎</span>
                {/* 📖 Opens with the usual program on this computer (no download). */}
                <button
                  type="button"
                  data-open-attachment
                  onClick={() => onOpenAttachment(path)}
                  className="min-w-0 flex-1 truncate text-left text-[13px] text-fg underline-offset-2 hover:underline"
                >
                  {name}
                </button>
                <span className="hidden font-mono text-[11px] text-fg-faint md:inline">{path}</span>
                {!readOnly && (
                  <button
                    type="button"
                    aria-label={t('attachments.remove', 'Remove')}
                    onClick={() => onRemoveAttachment(path)}
                    className="px-1 text-fg-muted opacity-60 hover:text-fg hover:opacity-100"
                  >
                    ×
                  </button>
                )}
              </li>
            );
          })}
          {uploading.map(name => (
            <li key={`up-${name}`} className="flex items-center gap-2 px-1 py-0.5 text-[13px] text-fg-muted">
              <span aria-hidden>⏳</span>
              <span className="truncate">{name}</span>
            </li>
          ))}
          {links.map(link => (
            <li key={link.url} data-link={link.url} className="group flex items-center gap-2 rounded-md px-1 py-0.5 hover:bg-black/[0.03] dark:hover:bg-white/[0.04]">
              <span aria-hidden>🔗</span>
              <a
                href={link.url}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 flex-1 truncate text-[13px] text-fg underline-offset-2 hover:underline"
              >
                {link.title || link.url}
              </a>
              <span className="hidden font-mono text-[11px] text-fg-faint md:inline">{hostOf(link.url)}</span>
              {!readOnly && (
                <button
                  type="button"
                  aria-label={t('attachments.remove', 'Remove')}
                  onClick={() => onRemoveLink(link)}
                  className="px-1 text-fg-muted opacity-60 hover:text-fg hover:opacity-100"
                >
                  ×
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
});
