/**
 * @file BlockNote markdown editor component
 * @description Replaces Wysimark for the task description body.
 * Loads markdown → blocks on mount, serializes blocks → markdown on change.
 * Always-edit mode (no preview toggle — BlockNote IS the default view).
 * Dark/light and skin-aware via dynamic theme built from kandown CSS variables.
 *
 * 📖 Anti-pollution guardrails:
 *  → isInitializingRef blocks onChange during initial replaceBlocks to prevent
 *    serialization drift from polluting .md files when no edit was made.
 *  → Schema whitelist removes non-markdown blocks/styles so the slash menu
 *    only exposes blocks that round-trip cleanly to .md.
 *  → Frontmatter and title are handled by the parent — BlockNote never sees them.
 *
 * 📖 Schema whitelist (markdown-native only):
 *  Blocks kept  : paragraph, heading, bulletListItem, numberedListItem,
 *                 checkListItem, codeBlock, image, quote, divider
 *  Blocks removed: audio, file, video, table, toggleListItem
 *  Styles kept  : bold, italic, strike, code, textColor, backgroundColor
 *  Styles removed: underline (not standard markdown)
 *
 * @functions
 *  → BlockNoteMarkdownEditor — rich editor, or the plain text field (setting ui.textEditor)
 *  → PlainEditorWithPreview  — plain field with the tabs Write | Preview
 *  → RichMarkdownEditor      — BlockNote editor with markdown round-trip
 *  → useBlockNoteTheme       — builds BlockNote Theme from kandown CSS vars,
 *                              updates on skin / dark-mode change
 *
 * @exports BlockNoteMarkdownEditor, MarkdownEditorProps
 */

import { useEffect, useLayoutEffect, useRef, useState, useCallback } from 'react';
import {
  BlockNoteSchema,
  defaultBlockSpecs,
  defaultStyleSpecs,
  defaultInlineContentSpecs,
  createCodeBlockSpec,
} from '@blocknote/core';
import { useCreateBlockNote } from '@blocknote/react';
import { BlockNoteView, type Theme } from '@blocknote/mantine';
import '@blocknote/mantine/style.css';
import { codeBlockOptions } from '@blocknote/code-block';
import { editorSeedAction, normalizeEditorMarkdown } from '../../lib/editor-seed';
import { loadMarkdownWithoutUndo } from '../../lib/editor-load';
import { useStore } from '../../lib/store';
import { PlainMarkdownEditor } from './PlainMarkdownEditor';
import { useTranslation } from 'react-i18next';
import { readTextView, writeTextView, type TextView } from '../../lib/text-view';
import { holdScroll, scrollParent } from '../../lib/keep-scroll';

export interface MarkdownEditorProps {
  /** Markdown string to display/edit */
  value: string;
  /** Called on every content change. Omitting or passing undefined → read-only. */
  onChange?: (value: string) => void;
  /** When true, forces read-only regardless of onChange presence */
  readOnly?: boolean;
  /** Hint text shown when the editor is empty */
  placeholder?: string;
  /** Minimum height CSS value (default "120px") */
  minHeight?: string;
  /** 📖 Plain field only: focus it on mount, caret at the end ("auto" view). */
  autoFocus?: boolean;
}

/** 📖 Split view (write | preview) needs at least this field width; narrower → tabs. */
const SPLIT_MIN_WIDTH = 500;

// ─── Schema ────────────────────────────────────────────────────────────────────

// Keep only markdown-native blocks (but replace codeBlock with syntax-highlighted version)
const { audio, file, video, table, toggleListItem, codeBlock: _codeBlock, ...markdownBlockSpecs } = defaultBlockSpecs;

// Keep styles including textColor and backgroundColor for inline color & highlight formatting
const { underline, ...markdownStyleSpecs } = defaultStyleSpecs;

const markdownSchema = BlockNoteSchema.create({
  blockSpecs: {
    ...markdownBlockSpecs,
    codeBlock: createCodeBlockSpec(codeBlockOptions),
  },
  inlineContentSpecs: defaultInlineContentSpecs,
  styleSpecs: markdownStyleSpecs,
});

// ─── Theme ─────────────────────────────────────────────────────────────────────

function buildBlockNoteTheme(): Theme {
  const cs = getComputedStyle(document.documentElement);
  // CSS vars are stored as "H S% L%" — we wrap in hsl() for BlockNote
  const r = (name: string) => `hsl(${cs.getPropertyValue(`--${name}`).trim()})`;
  const font = cs.getPropertyValue('--font-sans').trim();

  return {
    colors: {
      editor: {
        text: r('foreground'),
        background: r('background'),
      },
      menu: {
        text: r('popover-foreground'),
        background: r('popover'),
      },
      tooltip: {
        text: r('popover-foreground'),
        background: r('popover'),
      },
      hovered: {
        text: r('accent-foreground'),
        background: r('accent'),
      },
      selected: {
        text: r('primary-foreground'),
        background: r('primary'),
      },
      disabled: {
        text: r('muted-foreground'),
        background: r('muted'),
      },
      shadow: 'transparent',
      border: r('border'),
      sideMenu: r('border-strong'),
    },
    borderRadius: 6,
    fontFamily: font || 'Inter, system-ui, sans-serif',
  };
}

/**
 * Rebuilds the BlockNote theme whenever kandown's skin or dark/light mode changes.
 * Watches `class` (dark toggle) and `style` (CSS variable injection via applyProjectTheme).
 */
function useBlockNoteTheme(): Theme {
  const [theme, setTheme] = useState(buildBlockNoteTheme);

  useEffect(() => {
    const obs = new MutationObserver(() => setTheme(buildBlockNoteTheme()));
    obs.observe(document.documentElement, { attributeFilter: ['class', 'style'] });
    return () => obs.disconnect();
  }, []);

  return theme;
}

// ─── Component ─────────────────────────────────────────────────────────────────

/**
 * Always-edit BlockNote editor for task description bodies.
 * Markdown in → markdown out, no HTML pollution in .md files.
 */
/**
 * 📖 Setting "Text fields in a task" (config.ui.textEditor): 'plain' shows a
 * plain text field instead (src/components/ui/PlainMarkdownEditor.tsx). Only
 * editing surfaces switch (they pass onChange); read-only previews elsewhere
 * (settings) stay rendered.
 */
export function BlockNoteMarkdownEditor(props: MarkdownEditorProps) {
  const plain = useStore(s => s.config.ui.textEditor === 'plain');
  if (plain && props.onChange) return <PlainEditorWithPreview {...props} />;
  return <RichMarkdownEditor {...props} />;
}

/**
 * 📖 "Pure text" field with the GitHub-like tabs "Write | Preview"
 * (src/lib/text-view.ts). Preview renders the markdown read only: clicking
 * into it does nothing, "Write" switches back. Each field switches on its own;
 * the last choice is remembered and used when a task is opened.
 */
function PlainEditorWithPreview(props: MarkdownEditorProps) {
  const { t } = useTranslation();
  const [view, setView] = useState<TextView>(readTextView);
  const boxRef = useRef<HTMLDivElement>(null);
  const stopHold = useRef<(() => void) | null>(null);
  // 📖 Setting ui.textView: 'tabs' (default), 'split' (write left, preview
  // right from 500px field width, else tabs), 'auto' (preview; click → write,
  // click outside → preview).
  const mode = useStore(s => s.config.ui.textView ?? 'tabs');
  const [wide, setWide] = useState(false);
  const [editing, setEditing] = useState(false);
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return;
    const measure = () => setWide(box.getBoundingClientRect().width >= SPLIT_MIN_WIDTH);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  const keepScroll = () => {
    const container = scrollParent(boxRef.current);
    if (boxRef.current) setMinBoxHeight(boxRef.current.offsetHeight);
    if (container) {
      stopHold.current?.();
      stopHold.current = holdScroll(container);
    }
  };
  // 📖 The field keeps at least the height it had when switching, so a shorter
  // preview does not shorten the page (which also moved the scroll position).
  const [minBoxHeight, setMinBoxHeight] = useState<number | undefined>(undefined);
  useEffect(() => () => stopHold.current?.(), []);
  const choose = (next: TextView) => {
    // 📖 No scrolling when switching (the preview's editor scrolled the task
    // window by itself): keep the scroll position for a moment (keep-scroll.ts).
    keepScroll();
    setView(next);
    writeTextView(next);
  };
  const tab = (id: TextView, label: string) => (
    <button
      type="button"
      data-text-view={id}
      aria-pressed={view === id}
      onClick={() => choose(id)}
      className={
        'px-2.5 py-1 text-[12px] font-medium border-b-2 -mb-px transition-colors ' +
        (view === id ? 'border-primary text-fg' : 'border-transparent text-fg-muted hover:text-fg')
      }
    >
      {label}
    </button>
  );
  const preview = (
    <div className="kd-plain-preview kd-text-field rounded-[6px] border border-border">
      <RichMarkdownEditor value={props.value} readOnly minHeight={props.minHeight} />
    </div>
  );

  if (mode === 'split' && wide) {
    return (
      <div ref={boxRef} data-text-layout="split" className="kd-plain-split grid grid-cols-2 items-start gap-3">
        <PlainMarkdownEditor {...props} />
        {preview}
      </div>
    );
  }

  if (mode === 'auto') {
    const canWrite = !props.readOnly && !!props.onChange;
    return (
      <div
        ref={boxRef}
        data-text-layout={editing ? 'auto-write' : 'auto-preview'}
        style={{ minHeight: minBoxHeight }}
        onBlur={e => {
          // 📖 Focus left the field (click outside): back to the preview.
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            keepScroll();
            setEditing(false);
          }
        }}
      >
        {editing ? (
          <PlainMarkdownEditor {...props} autoFocus />
        ) : (
          <div
            role={canWrite ? 'button' : undefined}
            tabIndex={canWrite ? 0 : undefined}
            className={canWrite ? 'cursor-text' : undefined}
            onClick={() => {
              if (!canWrite) return;
              keepScroll();
              setEditing(true);
            }}
            onKeyDown={e => {
              if (canWrite && e.key === 'Enter') { e.preventDefault(); setEditing(true); }
            }}
          >
            {props.value?.trim() ? preview : (
              <div
                className="kd-text-field rounded-[6px] border border-border px-3 py-2 text-[14px] text-fg-faint"
                style={{ minHeight: props.minHeight }}
              >
                {props.placeholder}
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div ref={boxRef} className="kd-plain-tabs flex flex-col gap-1.5" style={{ minHeight: minBoxHeight }}>
      <div className="flex items-end gap-1 border-b border-border">
        {tab('write', t('editor.write', 'Write'))}
        {tab('preview', t('editor.preview', 'Preview'))}
      </div>
      {view === 'write' ? <PlainMarkdownEditor {...props} /> : preview}
    </div>
  );
}

function RichMarkdownEditor({
  value,
  onChange,
  readOnly = false,
  placeholder,
  minHeight = '120px',
}: MarkdownEditorProps) {
  const isEditable = !readOnly && !!onChange;
  // True during initial replaceBlocks — blocks onChange to prevent dirty write
  const isInitializingRef = useRef(true);
  const theme = useBlockNoteTheme();
  // Tracks the resolved color scheme so the wrapper can mirror it via data attr
  const [colorScheme, setColorScheme] = useState<'light' | 'dark'>(() =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('dark') ? 'dark' : 'light'
  );

  useEffect(() => {
    const obs = new MutationObserver(() => {
      setColorScheme(document.documentElement.classList.contains('dark') ? 'dark' : 'light');
    });
    obs.observe(document.documentElement, { attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const editor = useCreateBlockNote({ schema: markdownSchema });

  // Fix: BlockNote slash menu z-index is calc(--bn-ui-base-z-index + 40).
  // Default base is 0 → menu z-index = 40, which is below the drawer (z-101).
  // Setting base to 150 makes the menu render at 190, above the drawer.
  // This must be set on editor.portalElement (the DOM node BlockNote renders
  // slash menu / formatting toolbar into — a direct child of <body>).
  useEffect(() => {
    const portal = editor.portalElement;
    if (!portal) return;
    portal.style.setProperty('--bn-ui-base-z-index', '150');
  }, [editor]);

  // Keep portal data-mantine-color-scheme in sync with kandown's resolved mode
  // (BlockNoteView sets it from system preference; we need kandown's preference).
  useEffect(() => {
    const portal = editor.portalElement;
    if (!portal) return;
    portal.setAttribute('data-mantine-color-scheme', colorScheme);
    portal.setAttribute('data-color-scheme', colorScheme);
  }, [editor, colorScheme]);

  // 📖 Reload the editor whenever the incoming `value` differs from the
  // editor's own current markdown. Two cases covered:
  //  1. First mount — editor default is empty, value is the saved task body,
  //     so we load it.
  //  2. External value change (e.g. user picked a different task from the
  //     sidebar explorer) — value no longer matches the editor's current
  //     blocks, so we re-seed the editor with the new task's content.
  // We compare against the editor's actual current content (not against the
  // last onChange we emitted) so the cursor/focus stays put during the user's
  // own typing — the editor already has the new blocks, so the comparison
  // matches and we skip the reload. Comparing on the normalized form also
  // stays stable across BlockNote's whitespace-only-line serialization
  // (the same normalization the parent applies via onChange).
  useEffect(() => {
    const currentMarkdown = editor.blocksToMarkdownLossy(editor.document);
    if (editorSeedAction(currentMarkdown, value) === 'unlock') {
      // 📖 Nothing to load (e.g. a task with an empty description): the editor
      // starts locked (isInitializingRef = true), so unlock it here as well.
      // Without this, typing into an empty description was silently dropped
      // and "Save & close" wrote an empty body. See src/lib/editor-seed.ts.
      requestAnimationFrame(() => {
        isInitializingRef.current = false;
      });
      return;
    }
    isInitializingRef.current = true;
    // 📖 Outside the undo history: Cmd+Z must not undo the load itself
    // (that emptied the description and autosave stored it). See src/lib/editor-load.ts.
    loadMarkdownWithoutUndo(editor, value || '');
    // Wait one animation frame so the replaceBlocks onChange fires before
    // we unlock normal change tracking.
    requestAnimationFrame(() => {
      isInitializingRef.current = false;
    });
  }, [value, editor]);

  const handleChange = useCallback(() => {
    if (isInitializingRef.current || !onChange) return;
    const md = editor.blocksToMarkdownLossy(editor.document);
    // 📖 Idempotence fix: BlockNote serializes empty lines between blocks as
    // whitespace-only lines ("  "). Normalize them back to truly empty lines so
    // the .md round-trip stays byte-stable and git-friendly. Safe because a
    // whitespace-only line is semantically identical to an empty line in
    // markdown (we only touch lines that contain *nothing but* spaces).
    const normalized = normalizeEditorMarkdown(md);
    onChange(normalized);
  }, [editor, onChange]);

  return (
    <div
      className="blocknote-editor-wrapper kd-text-field rounded-[6px] overflow-hidden"
      style={{ minHeight }}
      data-placeholder={placeholder}
      data-mantine-color-scheme={colorScheme}
      data-color-scheme={colorScheme}
    >
      <BlockNoteView
        editor={editor}
        theme={theme}
        editable={isEditable}
        onChange={handleChange}
      />
    </div>
  );
}
