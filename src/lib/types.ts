/**
 * @file Shared domain types
 * @description Defines the board, task, config, filter, search, and appearance
 * contracts shared by the Kandown web UI, CLI, TUI, and persistence adapters.
 *
 * 📖 Keep cross-module contracts here so parser, serializer, store, React, and
 * Node entry points agree on the same task-file-backed domain model.
 *
 * @exports Priority, OwnerType, Subtask, TaskProgress, BoardTask, Column, ParsedBoard, TaskFrontmatter, ParsedTask, MoveTaskResult, SearchMatchSection, SearchMatch, TaskContent, Density, ViewMode, ThemeMode, SkinId, FontId, NotificationSoundId, Filters, ColumnRole, ColumnAgentMeta, WorkflowSelectionConfig, TaskTrackingCadence, WorkOutputDetailMode, TuiConfig, AgentsConfig, AutopilotConfig, TaskFilenameMode, KandownConfig, DEFAULT_COLUMNS, DEFAULT_WORK_OUTPUT, DEFAULT_COLUMN_META, DEFAULT_CONFIG, PermissionMode, PERMISSION_MODES, PermissionSupport, DetectedHarness, SessionIndexEntryPayload, AgentSessionPayload
 * @see src/lib/parser.ts
 * @see src/lib/store.ts
 */

import type { TextFilter } from './text-filter';

export type Priority = 'P1' | 'P2' | 'P3' | 'P4' | '';

export type OwnerType = 'human' | 'ai' | '';

/** 📖 Permission mode for kandown agent harness sessions. `yolo` (default)
 *  lets the harness apply edits directly, git is the safety net;
 *  `accept-edits` maps onto the harness' own "approve each edit" mode when it
 *  exposes one, and degrades to advisory (diff shown after the fact) when it
 *  does not. Configured per project in `agent.permissionMode` and consumed by
 *  the harness runtime (t307) and the live-edit experience (t309). */
export type PermissionMode = 'yolo' | 'accept-edits';

export const PERMISSION_MODES: readonly PermissionMode[] = ['yolo', 'accept-edits'];

/** 📖 Whether a harness natively supports a requested permission mode
 *  (`native`) or only approximates it and the UI must treat the mode as
 *  advisory (`advisory`). Reported per harness by detection and per session by
 *  the `session_started` event. */
export type PermissionSupport = 'native' | 'advisory';

/** 📖 One harness (a coding agent drivable headlessly by kandown) as returned
 *  by the `/api/agent/harnesses` backend route. Detection runs in Node (the
 *  daemon or the Vite dev middleware); the browser renders the list in
 *  Settings with an install CTA for anything missing. Mirrors the shape built
 *  by `detectHarnessesJSON` in src/cli/lib/agent/detect.ts, keep in sync. */
export interface DetectedHarness {
  id: string;
  name: string;
  bin: string;
  /** Wire protocol the runtime speaks with this harness. */
  protocol: 'claude-stream-json' | 'codex-exec-json' | 'pi-rpc' | 'acp';
  /** Absolute path the binary resolved to, or null when not installed. */
  binPath: string | null;
  /** Best-effort `--version` output (first line), null when unavailable. */
  version: string | null;
  installed: boolean;
  /** How faithfully each requested permission mode can be honoured. */
  permissionModes: Record<PermissionMode, PermissionSupport>;
  /** Where to send the user when the harness is missing (install CTA). */
  installHint: string;
}

/** 📖 One conversation in the per-project chat session index (t308), as
 *  returned by GET /api/agent/sessions-index. Kandown never stores
 *  conversations: harnesses persist their own transcripts, this thin record
 *  only lets the sidebar list, title and resume them. Browser-safe mirror of
 *  `SessionIndexEntry` in src/cli/lib/agent/session-index.ts, keep in sync. */
export interface SessionIndexEntryPayload {
  /** Kandown session id (`ses_*`), also the live runtime session id. */
  id: string;
  /** Detection id of the harness driving the conversation (`claude`, `codex`, `pi`, ...). */
  harnessId: string;
  /** The harness' own session id, present once the harness reported it; this
   *  is what a resume request passes back as `resumeSessionId`. */
  harnessSessionId?: string;
  /** Sidebar title: first line of the starting prompt, collapsed, max 60 chars. */
  title: string;
  /** Task the conversation was started from, when any. */
  taskId?: string;
  /** 📖 t337 round 5: the user's opening prompt (capped), restored by the
   *  web UI when a conversation has to be restarted without its harness
   *  session. */
  promptPreview?: string;
  /** ISO 8601 creation instant. */
  createdAt: string;
  /** ISO 8601 last-activity instant; the sidebar sorts on this, newest first. */
  updatedAt: string;
}

/** 📖 JSON view of one harness session, as returned by POST
 *  /api/agent/sessions and GET /api/agent/sessions/:id. Browser-safe mirror
 *  of `AgentSessionInfo` in src/cli/lib/agent/types.ts, keep in sync. */
export interface AgentSessionPayload {
  id: string;
  harnessId: string;
  /** Lifecycle: `starting` | `running` | `completed` | `stopped` | `failed`. */
  status: string;
  harnessSessionId?: string;
  /** ISO 8601 instant the session was created. */
  startedAt: string;
  exitCode?: number | null;
  /** 📖 Cumulative usage for this session, summed from the harness' usage
   * events: `tokens` counts input + output + cached-input tokens, `costUsd`
   * sums the harness-reported cost. Present on sessions served by daemons
   * that know about usage (t311); optional so older payloads stay valid. */
  usageTotals?: { tokens: number; costUsd: number };
}

/** 📖 t149: a comment on a task or on one of its DODs (src/lib/comments.ts). */
export interface TaskComment {
  /** "Human" or "KI". */
  author: string;
  /** ISO time it was written. */
  at: string;
  /** ISO time of the last edit. */
  edited?: string;
  text: string;
}

export interface Subtask {
  done: boolean;
  text: string;
  description?: string;
  report?: string;
  /** 📖 t101: set for a question (section `## Questions`, line `- [ ] Q.3: text`):
   * its number. Questions live in the same list as the subtasks, so saving
   * and undo treat them alike; they are counted apart (t126), written to their
   * own section and have no report. */
  question?: number;
  /** 📖 t111: the answer to a question (questions only), written below the
   * description as `[ANSWER]` lines. */
  answer?: string;
  /** 📖 t149: chosen option of a question (`[CHOICE]` line): its letter or "other"; `answer` is the text of "other". */
  choice?: string;
  /** 📖 t149: 1 in Q.2.1, a follow-up of question 2. */
  followUp?: number;
  /** 📖 t162: ISO time a question was asked (`[ASKED]` line); questions written before t162 have none. */
  asked?: string;
  /** 📖 t149: who does and judges this item (`[ASSIGNEE]` line); without it the KI decides. */
  assignee?: 'human' | 'ki';
  /** 📖 t149: comments, oldest first (`[COMMENT ...]` lines). */
  comments?: TaskComment[];
}

export interface TaskProgress {
  done: number;
  total: number;
}

/** 📖 One detected AI agent, as returned by the `/api/agents` backend route.
 *  The browser cannot run `which` itself, so the daemon (or the Vite dev
 *  middleware, both Node) performs detection and hands this JSON to the web
 *  UI. Mirrors `AgentDetectionJSON` in src/cli/lib/agents.ts — keep them in
 *  sync. */
export interface DetectedAgent {
  id: string;
  name: string;
  bin: string;
  /** Whether the binary was found in $PATH by the backend's `which` check. */
  installed: boolean;
  /** 📖 Absolute path the binary resolved to, or null when not installed. The
   *  TUI picker prints it under each agent name; the web UI can surface it to
   *  answer "which install of this tool would actually run?". */
  binPath: string | null;
  interactive: boolean;
  description: string;
  aliases: string[];
  preferred?: boolean;
}

export interface BoardTask {
  id: string;
  title: string;
  checked: boolean;
  /** 📖 The task category: the frontmatter `category:` field when present,
   * falling back to a leading `[BRACKET]` in the title for legacy files.
   * Null when neither exists. Drives the category chip, the "All tasks"
   * category grouping and the TUI category rows. */
  category: string | null;
  /** 📖 Second free property next to the category (frontmatter `element:`,
   * stored as typed). Shown in the open task and the filter row only, not on
   * cards. Null when absent. With several Elements (t96) this is the first. */
  element: string | null;
  /** 📖 t96: every Element of the task, in file order, no doubles (src/lib/elements.ts). */
  elements: string[];
  tags: string[];
  assignee: string | null;
  priority: Priority | null;
  /** 📖 Global rank (src/lib/rank.ts): position-based order ("Rank") across all columns. Null until ranked. */
  rank: string | null;
  ownerType: OwnerType;
  /** 📖 DODs (subtasks) only; null without any. */
  progress: TaskProgress | null;
  /** 📖 t126: questions, counted apart from the DODs; null without any. */
  questions: TaskProgress | null;
  /** 📖 Effective last-activity moment as epoch ms, resolved by
   * `taskTimestamp` from `updated` → `created` → null. Drives the TUI list
   * view's `Age` column and its age sort. Null when the task file carries
   * neither timestamp. */
  updatedAt: number | null;
  /** 📖 Other task ids this task is blocked by. Surfaced as a `↪N` chip on
   * the card (N = unresolved dependency count) and as a "Blocked by" panel
   * in the task drawer. The store enforces a gate on terminal status
   * transitions based on this. */
  dependsOn: string[];
  /** 📖 Raw frontmatter metadata (structural fields + report already filtered
   * out by taskToBoardTask). The card's metadata block iterates over this to
   * render every key generically — no hardcoded field list. */
  frontmatter: Record<string, unknown>;
}

export interface Column {
  name: string;
  tasks: BoardTask[];
}

export interface ParsedBoard {
  frontmatter: Record<string, unknown> | null;
  title: string;
  columns: Column[];
}

export interface TaskFrontmatter {
  id: string;
  title: string;
  /** 📖 First-class task category (e.g. `UI`, `BILLING`, `FABLE_CLEANUP`).
   * Source of truth since the 0.53.0 refactor; the filename mirrors it as an
   * uppercase segment (`t232_UI_fix_login.md`) and the web drawer renders it
   * as the header chip. Legacy tasks carry the category as a leading
   * `[BRACKET]` in the title instead; readers fall back to that when this
   * field is absent. */
  category?: string;
  /** 📖 Free property next to the category, as typed (see BoardTask.element);
   * one value, or a list for several Elements (t96). */
  element?: string | string[];
  /** 📖 Attached files, one `attachments/<name>` per line (src/lib/attachments.ts). */
  attachments?: string;
  /** 📖 Web links, one `<address> <optional name>` per line. */
  links?: string;
  status?: string;
  order?: number | string;
  priority?: string;
  tags?: string[];
  assignee?: string;
  created?: string;
  /** 📖 ISO 8601 UTC instant (second precision) of the last mutation, stamped
   * by `stampUpdated` on every write path — CLI, MCP and web alike. Powers the
   * TUI list view's `Age` column. Preferred over the file mtime because mtime
   * does not survive a `git clone`. Absent on tasks created before the field
   * existed; readers fall back to `created`. See src/lib/task-meta.ts. */
  updated?: string;
  /** 📖 t135: moment the task was last moved into the Done (terminal) column; removed when it
   * leaves. Sorts that column, newest on top. See src/lib/done-date.ts. */
  done_at?: string;
  due?: string;
  ownerType?: OwnerType;
  tools?: string;
  report?: string;
  /** 📖 t149: comments on the task itself, oldest first (src/lib/comments.ts). */
  comments?: string;
  /** 📖 t102/t107: KI sessions of this task, one JSON object per line (src/lib/sessions.ts). */
  sessions?: string;
  /** 📖 t121: own € limit for the KI script (sum of all sessions); empty = general limit from ki.json. */
  eur_limit?: number | string;
  /** 📖 t121 Q.5: model and effort the KI script uses for this ticket; empty = ki.json. */
  model?: string;
  effort?: string;
  /** 📖 t143: when the KI script checked this ticket in the Backlog (duplicates, dependencies, size); set once, then never checked again. */
  backlog_checked?: string;
  /** 📖 Other task ids this one is blocked by. Moving the task to the
   * terminal board column (last entry of `config.board.columns`, default
   * "Done") is rejected while any dependency is not yet in the terminal
   * status. Other transitions stay free — the gate is only on the final
   * hop, matching how GitHub / Linear / Jira treat blocking relations. */
  depends_on?: string[];
  /** When true the task is archived: hidden from the active board and stored
   * under `tasks/archive/` at the project root. The flag is the source of
   * truth; the file location mirrors it. Set/toggled by the archive/unarchive
   * actions. */
  archived?: boolean;
  [k: string]: unknown;
}

export interface ParsedTask {
  frontmatter: TaskFrontmatter;
  body: string;
}

/** Result returned by the authoritative managed-backend move operation. */
export type MoveTaskResult =
  | { ok: true; from: string; to: string; failedIds: string[] }
  | {
      ok: false;
      kind: 'dependency' | 'dod' | 'extension' | 'not-found' | 'invalid-target' | 'write';
      reason: string;
      blockedBy?: string[];
      /** t126: a ticket without DODs was put back into this column. */
      returnedTo?: string;
    };

export type SearchMatchSection = 'title' | 'subtasks' | 'context' | 'notes' | 'whatWasDone' | 'tags' | 'assignee' | 'priority';
export interface SearchMatch {
  section: SearchMatchSection;
  snippet: string;
  keyword: string;
}

export interface TaskContent {
  frontmatter: TaskFrontmatter;
  subtasks: Subtask[];
  body: string;
}

export type Density = 'compact' | 'comfortable';
export type ViewMode = 'board' | 'list';
export type ThemeMode = 'auto' | 'light' | 'dark';
export type SkinId = string;
export type FontId = 'inter' | 'system' | 'serif' | 'mono' | 'rounded';
export type BackgroundId = 'solid' | 'static-gradient';
export type NotificationSoundId = 'soft' | 'chime' | 'ping' | 'pop';

export type TokenName =
  | 'background'
  | 'foreground'
  | 'card'
  | 'card-foreground'
  | 'popover'
  | 'popover-foreground'
  | 'primary'
  | 'primary-foreground'
  | 'secondary'
  | 'secondary-foreground'
  | 'muted'
  | 'muted-foreground'
  | 'accent'
  | 'accent-foreground'
  | 'destructive'
  | 'destructive-foreground'
  | 'border'
  | 'border-strong'
  | 'border-focus'
  | 'input'
  | 'ring'
  | 'success'
  | 'warning'
  | 'grid'
  | 'grid-strong'
  | 'glass'
  | 'glass-border'
  // 📖 Code-block tokens, mode-aware: `code-bg` is light in light mode and
  // dark in dark mode so the bundled Shiki palette (github-light / github-dark)
  // always renders with high contrast. `code-fg` is the fallback for the
  // theoretical case where Shiki fails to load. `code-inline-bg` /
  // `code-inline-fg` style single-backtick `code` spans in body prose.
  // `code-block-border` separates the block from the surrounding card on
  // themes where `code-bg` is close to `card`.
  | 'code-bg'
  | 'code-fg'
  | 'code-inline-bg'
  | 'code-inline-fg'
  | 'code-block-border';

export type ThemeTokens = Record<TokenName, string>;

export interface ThemeAppearance {
  radius: string;
  borderWidth?: string;
  shadows: 'none' | 'soft' | 'elevated' | 'dramatic';
  density: 'compact' | 'comfortable' | 'relaxed';
  glass: boolean;
  motion: 'none' | 'subtle' | 'playful';
  /** 📖 Backdrop blur amount (px) when glass is on. Defaults to 20. */
  glassIntensity?: number;
  /** 📖 Optional per-level shadow overrides — when set, used instead of the
   * level-derived value (see `getShadowValue` in src/lib/theme.ts). Lets
   * contributors ship a curated theme with bespoke shadow colors that don't
   * fit the four built-in levels. */
  shadowCard?: string;
  shadowPopover?: string;
  shadowDrawer?: string;
}

export interface ThemeFonts {
  sans?: string;
  display?: string;
  mono?: string;
}

export interface KandownTheme {
  id: string;
  name: string;
  author?: string;
  description?: string;
  base?: string;
  isCustom?: boolean;
  appearance: ThemeAppearance;
  fonts?: ThemeFonts;
  light: ThemeTokens;
  dark: ThemeTokens;
  columnAccents?: Record<string, string>;
}

export type WorkOutputMode = 'blocks' | 'raw';
export type WorkOutputBaseRulesMode = 'verbose' | 'optimized' | 'caveman' | 'full' | 'concise';
export type WorkOutputDetailMode = 'caveman' | 'standard' | 'complete';
export type WorkOutputSectionId = 'baseRules' | 'projectInstructions' | 'boardDigest';
export type TaskTrackingCadence = 'live' | 'balanced' | 'economy';
export type ColumnRole = 'backlog' | 'ready' | 'active' | 'review' | 'terminal' | 'custom';

export interface ColumnAgentMeta {
  role: ColumnRole;
  instructions?: string;
  /** 📖 t107 Q.13 A: the script `kandown ki` works tickets in this column; the
   *  instructions above are its work order. */
  aiWorks?: boolean;
}

export interface WorkflowSelectionConfig {
  active: string;
  skills: string[];
  trackingCadence: TaskTrackingCadence;
}

export interface WorkOutputConfig {
  /** 📖 Canonical instruction density consumed by the workflow compiler. */
  detailMode: WorkOutputDetailMode;
  boardDigest: {
    showColumnCounts: boolean;
    showTasks: boolean;
    showPriority: boolean;
    showAssignee: boolean;
    showBlockedBy: boolean;
    showNextActionable: boolean;
  };
}

export interface Filters {
  search: string;
  priority: Priority | null;
  tag: string | null;
  assignee: string | null;
  ownerType: OwnerType | null;
  /** 📖 Active category filter, multi-select: an empty array filters nothing.
   * A task passes when its canonical category (see taskCategory) matches ANY
   * selected entry, case-folded. Set by the filter row (CategoryFilterRow). */
  category: string[];
  /** 📖 Priority chips of the filter row (src/lib/category-filter.ts):
   * 'P1'…'P4' and 'none' (no priority), several at once; empty = no filter.
   * Independent of fields.priority (the old single `priority` filter). */
  priorities: string[];
  /** 📖 Element chips of the filter row; empty = no filter. */
  elements: string[];
  /** 📖 t136: text filter of the filter row (src/lib/text-filter.ts); no text = no filter. */
  text: TextFilter;
  groupBy?: 'none' | 'assignee' | 'priority' | 'epic';
}

/** 📖 Color families of chips (src/lib/chip-style-config.ts CHIP_FAMILIES). */
export type ChipFamilyName = 'blue' | 'green' | 'red' | 'orange' | 'violet' | 'teal' | 'yellow' | 'pink' | 'gray';

export type ColumnColor =
  | 'red'
  | 'orange'
  | 'amber'
  | 'yellow'
  | 'lime'
  | 'green'
  | 'emerald'
  | 'teal'
  | 'cyan'
  | 'sky'
  | 'blue'
  | 'indigo'
  | 'violet'
  | 'purple'
  | 'fuchsia'
  | 'pink'
  | 'rose'
  | 'slate'
  | 'gray'
  | 'zinc'
  | 'black'
  | 'blackTransparent';

export interface TuiConfig {
  defaultView: 'list' | 'board';
  showDetailPane: boolean;
  listSort: 'status' | 'age' | 'priority' | 'id';
  listSortDir: 'asc' | 'desc';
  columns: {
    age: boolean;
    status: boolean;
    priority: boolean;
    owner: boolean;
    deps: boolean;
    tags: boolean;
    assignee: boolean;
  };
}

export interface AgentsConfig {
  preferred?: string;
  extraArgs?: Record<string, string[]>;
}

/** 📖 Autopilot orchestration settings (t311), normalized under
 * `agent.autopilot`. `maxParallel` is how many harness sessions the
 * orchestrator runs at once (clamped to 1..8, default 2). The four caps stop
 * runaway spend: a session cap stops one session when its cumulative usage
 * passes the limit, a run cap stops the whole autopilot run. Any cap left
 * undefined (or written as a non-finite or negative number in kandown.json)
 * means unlimited. */
export interface AutopilotConfig {
  maxParallel: number;
  sessionTokenCap?: number;
  sessionCostCapUsd?: number;
  runTokenCap?: number;
  runCostCapUsd?: number;
}

/** 📖 Naming of task files, see `KandownConfig.board.taskFilenames`. */
export type TaskFilenameMode = 'descriptive' | 'id';

export interface KandownConfig {
  ui: {
    language: string;
    theme: ThemeMode;
    skin: SkinId;
    font: FontId;
    background: BackgroundId;
    customThemes?: KandownTheme[];
    /** 📖 Per-project flag that gates the onboarding modal. Stored in
     * `.kandown/kandown.json` so each project gets its own "have I already
     * shown the tour to this user" state. Defaults to `false` in
     * `DEFAULT_CONFIG`, so new projects (and projects that never wrote the
     * key) see the tour once on first open. Set to `true` on any dismissal
     * (X, Esc, Next → last step, "Get Started"). The Settings UI can flip
     * it back to `false` to re-open the tour. */
    onboardingCompleted: boolean;
    /** 📖 When true (default), category names render as colored chips with a
     * stable hash-derived color and icon (see src/lib/category-color.ts).
     * When false, categories fall back to the monochrome accent text. */
    categoryChips: boolean;
    /** 📖 Optional color accent next to column titles (t334). Off by
     * default: columns are neutral containers; users who miss the colored
     * columns turn the dot on in Settings. */
    columnAccents?: boolean;
    /** 📖 Left side of an open task: 'all' = every task grouped (default),
     * 'column' = only the open task's board column as draggable cards. */
    taskSidebar?: 'all' | 'column';
    /** 📖 Name of the checklist in the task window (t91): 'subtasks' (default)
     * or 'dod' (Definition of Done). Display only: the file keeps `## Subtasks`. */
    checklistLabel?: 'subtasks' | 'dod';
    /** 📖 Enter in a new checklist row starts the next empty row (t91).
     * Default true (as before); false: Enter only keeps the row. */
    checklistEnterAddsRow?: boolean;
    /** 📖 Text fields of the task window (description, report, subtask texts):
     * 'extended' = BlockNote with its type and font menus (default),
     * 'plain' = a plain text field showing the markdown as stored. */
    textEditor?: 'extended' | 'plain';
    /** 📖 How a Pure-text field shows Write and Preview: 'tabs' (Write | Preview,
     * default), 'split' (write left, preview right when the field is at least
     * 500px wide, else tabs), 'auto' (preview; a click into it writes, a click
     * outside shows the preview again). */
    textView?: 'tabs' | 'split' | 'auto';
  };
  agent: {
    /** 📖 Master switch for the agent chat surfaces (t337). True by default;
     * when false the web UI hides the agent page, the conversation rail list,
     * the ask-the-agent entries and autopilot controls, leaving a plain
     * board / list / archives app for users who do not want an agent. The
     * assign-and-launch board features (TUI `a`, assignee pickers) are not
     * affected: they are board features, not chat surfaces. */
    useAgents: boolean;
    suggestFollowUp: boolean;
    maxSuggestions: number;
    /** 📖 Default permission mode for harness sessions launched from the web
     * UI (chat sidebar, live editing, orchestration). `yolo` is the default:
     * the harness applies edits directly and git is the safety net.
     * `accept-edits` requests the harness' own approval mode when it exposes
     * one. See src/cli/lib/agent/ for the runtime that consumes it. */
    permissionMode: PermissionMode;
    /** 📖 Project-scoped compiler settings for `kandown work`. The actual
     * editable prose lives in `.kandown/kandown_work.md`. Historical raw-mode,
     * section-order, and core-removal fields are accepted during normalization
     * but never enter this canonical contract or affect the immutable core. */
    workOutput: WorkOutputConfig;
    /** 📖 Autopilot orchestration (t311): parallelism and budget caps for the
     * daemon-side task loop. Always populated by normalization (maxParallel
     * defaults to 2); absent caps mean unlimited. See AutopilotConfig. */
    autopilot?: AutopilotConfig;
    /** 📖 t102 Q.12 A: exchange rate for the € amount of a KI session
     * (€ per US dollar, e.g. 0.92). Absent: no € amount is written, the € limit counts 1 $ as 1 € (t121). */
    eurPerUsd?: number;
  };
  workflow: WorkflowSelectionConfig;
  board: {
    columns: string[];
    defaultPriority: string;
    defaultOwnerType: 'human' | 'ai';
    columnColors?: Record<string, ColumnColor>;
    /** 📖 Settings → Colors (src/lib/chip-styles.ts): color and symbol per
     * Category (key in capitals) and color per Element (key in lower case).
     * Missing entries use the automatic color (blue / green tones). */
    categoryStyles?: Record<string, { color?: ColumnColor; icon?: string }>;
    elementStyles?: Record<string, { color?: ColumnColor; icon?: string }>;
    /** 📖 Color family per property (Settings → Colors); defaults blue / green / red. */
    chipFamilies?: { category?: ChipFamilyName; element?: ChipFamilyName; priority?: ChipFamilyName };
    wipLimits?: Record<string, number>;
    columnMeta: Record<string, ColumnAgentMeta>;
    /** 📖 Default visual state for groups of tasks sharing the same `[bracket]`
     * or `#hashtag` title tag. `'collapsed'` shows them as a single stacked
     * summary card (click to expand), `'expanded'` always renders the
     * individual cards inline. Search forces `'expanded'` regardless of this
     * value so match highlights stay visible. */
    stackDefaultState: 'collapsed' | 'expanded';
    /** 📖 How new task files are named (src/lib/task-filename.ts). `'descriptive'`
     * (default): `t232_BUG_remove_dead_code.md`, renamed when the category
     * changes. `'id'`: only `t232.md`, never renamed, so a category edit shows up
     * in git as a content change instead of a rename. Existing names are kept. */
    taskFilenames?: TaskFilenameMode;
  };
  tui: TuiConfig;
  fields: {
    priority: boolean;
    assignee: boolean;
    tags: boolean;
    dueDate: boolean;
    ownerType: boolean;
    tools: boolean;
  };
  notifications: {
    browser: boolean;
    sound: boolean;
    soundId: NotificationSoundId;
    statusChanges: boolean;
    taskEdits: boolean;
    subtaskCompletions: boolean;
    editDebounceMs: number;
    webhookUrl?: string;
  };
  /** 📖 Extension system settings. `restricted` defaults to true (the Obsidian
   *  model): community/global extensions load disabled until the user enables
   *  them. See docs/EXTENSIONS.md § "Security model". */
  extensions: {
    restricted: boolean;
  };
  agents?: AgentsConfig;
}

export const DEFAULT_COLUMNS = ['Backlog', 'Todo', 'In Progress', 'Review', 'Done'];

export const DEFAULT_WORK_OUTPUT: WorkOutputConfig = {
  detailMode: 'complete',
  boardDigest: {
    showColumnCounts: true,
    showTasks: true,
    showPriority: true,
    showAssignee: true,
    showBlockedBy: true,
    showNextActionable: true,
  },
};

export const DEFAULT_COLUMN_META: Record<string, ColumnAgentMeta> = {
  Backlog: {
    role: 'backlog',
    instructions: 'Capture unscheduled work here. Keep enough context to decide whether it belongs in this workflow.',
  },
  Todo: {
    role: 'ready',
    instructions: 'Only move work here when its required inputs, acceptance criteria, dependencies, and approvals are ready.',
  },
  'In Progress': {
    role: 'active',
    instructions: 'Execute the current workflow phase, update the checklist as work happens, and record blockers immediately.',
  },
  Review: {
    role: 'review',
    instructions: 'Require completed verification, reproducible evidence, and the workflow-specific review gate before acceptance.',
  },
  Done: {
    role: 'terminal',
    instructions: 'Only accept work whose criteria and required review are satisfied. Preserve the completion report and evidence.',
  },
};

export const DEFAULT_CONFIG: KandownConfig = {
  ui: { language: 'en', theme: 'auto', skin: 'base', font: 'inter', background: 'solid', onboardingCompleted: false, categoryChips: true, columnAccents: false, taskSidebar: 'all', checklistLabel: 'subtasks', checklistEnterAddsRow: true, textEditor: 'extended', textView: 'tabs' },
  agent: { useAgents: true, suggestFollowUp: false, maxSuggestions: 3, permissionMode: 'yolo', workOutput: DEFAULT_WORK_OUTPUT, autopilot: { maxParallel: 2 } },
  workflow: { active: 'kandown-standard', skills: [], trackingCadence: 'balanced' },
  board: {
    columns: DEFAULT_COLUMNS,
    defaultPriority: 'P3',
    defaultOwnerType: 'human',
    columnColors: {
      backlog: 'red',
      todo: 'blue',
      'in progress': 'orange',
      review: 'violet',
      done: 'green',
    },
    columnMeta: DEFAULT_COLUMN_META,
    stackDefaultState: 'collapsed',
    taskFilenames: 'descriptive',
  },
  tui: {
    defaultView: 'list',
    showDetailPane: true,
    listSort: 'status',
    listSortDir: 'asc',
    columns: {
      age: true,
      status: true,
      priority: true,
      owner: true,
      deps: true,
      tags: false,
      assignee: true,
    },
  },
  fields: {
    priority: false,
    assignee: false,
    tags: false,
    dueDate: false,
    ownerType: false,
    tools: false,
  },
  notifications: {
    browser: false,
    sound: false,
    soundId: 'soft',
    statusChanges: true,
    taskEdits: true,
    subtaskCompletions: true,
    editDebounceMs: 2000,
  },
  extensions: {
    restricted: true,
  },
};
