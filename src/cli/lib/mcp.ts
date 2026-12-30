/**
 * @file Stdio MCP server for Kandown
 * @description Exposes Kandown task operations to MCP hosts (Claude Desktop, VSCode, etc.)
 * via JSON-RPC 2.0 over stdin/stdout.
 *
 * 📖 Editing tools (update_task, add_subtask, check_subtask, answer_question,
 * add_dependencies, add_comment, add_attachment) exist so an agent never has to work around a missing tool by
 * stuffing sections into the description. Each one reads the task file, changes only
 * its own part and writes it back through `writeTaskContent`, the same writer
 * the rest of the CLI uses. Git is never touched (`useGit: false`): staging
 * stays with the human.
 * 📖 add_attachment (t98) stores a file exactly like a drop onto the open task
 * in the browser (storeAttachment: same name and content reuses the file,
 * same name and other content gets `name-2.ext`, nothing is overwritten) and
 * lists it under `attachments:`; description and subtasks stay unchanged.
 * 📖 create_task and update_task refuse a body that adds a section of open
 * questions (t131, question-sections.ts): questions go through add_question.
 *
 * @functions
 *  → startMcpServer — starts stdio JSON-RPC loop
 *  → handleJsonRpc: answers one request (exported for the tests)
 *
 * @exports startMcpServer, handleJsonRpc
 */

import { readBoard, readTask, moveTaskToColumnDetailed, createTaskInBoard, findTaskPath, getProjectRoot, getTasksDir, listTaskIds, writeTaskContent } from './board-reader.js';
import { storeAttachment } from './attachments-server.js';
import { decodeList, encodeList, withEntry } from '../../lib/attachments.js';
import { loadConfig } from './config.js';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { basename, isAbsolute, resolve } from 'node:path';
import { atomicWriteFileSync } from './atomic-write.js';
import { loadExtensionHost, runExtensionCreateGates, runExtensionMoveGates } from './extensions-cli.js';
import { serializeTaskFile } from '../../lib/serializer.js';
import { stampUpdated } from '../../lib/task-meta.js';
import { withDoneDate } from '../../lib/done-date.js';
import { extractSubtasks, injectSubtasks, parseTaskFile } from '../../lib/parser.js';
import { applyTextEdits } from '../../lib/task-body-edit.js';
import type { Subtask, TaskFrontmatter } from '../../lib/types.js';
import { COMMENT_KI, newComment, parseComments, serializeComments } from '../../lib/comments.js';
import { answerText, choose, insertQuestion, OTHER, parseQuestion, questionLabel } from '../../lib/questions.js';
import { isHumanItem } from '../../lib/checklist.js';
import { newQuestionSection } from '../../lib/question-sections.js';
import { elementsValue, taskElements } from '../../lib/elements.js';

interface JsonRpcRequest {
  jsonrpc: string;
  id?: string | number;
  method: string;
  params?: any;
}

export function startMcpServer(kandownDir: string): void {
  // Ensure stdout is used only for JSON-RPC messages
  process.stdin.setEncoding('utf8');

  let buffer = '';

  process.stdin.on('data', (chunk: string) => {
    buffer += chunk;
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const req: JsonRpcRequest = JSON.parse(trimmed);
        handleJsonRpc(kandownDir, req);
      } catch (e) {
        sendResponse(null, { error: { code: -32700, message: 'Parse error' } });
      }
    }
  });
}

function sendResponse(id: string | number | null | undefined, resultOrError: any): void {
  if (id === undefined) return; // Notification
  const resp = {
    jsonrpc: '2.0',
    id,
    ...resultOrError,
  };
  process.stdout.write(JSON.stringify(resp) + '\n');
}

/**
 * 📖 Runs an async tool call and sends its answer. Gate checks are async (the
 * extension host loads plugins), while the rest of this loop is synchronous;
 * a throw becomes a JSON-RPC error instead of an unanswered request.
 */
async function gatedMcpCall(id: string | number | undefined, call: () => Promise<any>): Promise<void> {
  try {
    sendResponse(id, await call());
  } catch (e) {
    sendResponse(id, { error: { code: -32603, message: `Internal error: ${(e as Error).message}` } });
  }
}

/** Creates the task file and applies the optional MCP fields. Returns the new id. */
function createMcpTask(kandownDir: string, args: any): string {
  const newId = createTaskInBoard(kandownDir, args.title, args.status);
  const category = typeof args.category === 'string' ? args.category.trim().toUpperCase() : '';
  // 📖 t96: one Element or a list of them.
  const element = elementsValue(taskElements(args.element));
  if (args.body || args.priority || args.assignee || args.tags || category || element !== undefined) {
    const task = readTask(kandownDir, newId);
    // 📖 Category in capitals (like the web picker), Element as given. The
    // rank stays as createTaskInBoard set it: always at the bottom.
    const fm = {
      ...task.frontmatter,
      ...(category ? { category } : {}),
      ...(element !== undefined ? { element } : {}),
      ...(args.priority ? { priority: args.priority } : {}),
      ...(args.assignee ? { assignee: args.assignee } : {}),
      ...(args.tags ? { tags: args.tags } : {}),
    };
    const body = args.body ? (task.body + '\n\n' + args.body).trim() : task.body;
    // 📖 Task files carry a slug (t7_BUG_login.md), so resolve the real path
    // instead of writing a second `t7.md` with the same id.
    const taskPath = findTaskPath(kandownDir, newId);
    if (!taskPath) throw new Error(`Created ${newId} but cannot find its file`);
    atomicWriteFileSync(taskPath, serializeTaskFile(stampUpdated(fm), body));
  }
  return newId;
}

/** 📖 Error raised by an editing tool; becomes a JSON-RPC error with this text. */
class McpToolError extends Error {}

/** 📖 t101: a checklist entry of the Questions section. */
const isQuestion = (item: Subtask): item is Subtask & { question: number } => typeof item.question === 'number';

/** 📖 Reads the task file as written on disk (no defaults merged in), so a write-back changes only what the tool changed. */
function loadTaskForEdit(kandownDir: string, taskId: unknown): { id: string; frontmatter: TaskFrontmatter & Record<string, unknown>; body: string } {
  const id = typeof taskId === 'string' ? taskId.trim() : '';
  const path = id ? findTaskPath(kandownDir, id) : null;
  if (!path) throw new McpToolError(`Task ${id || '(no id)'} not found`);
  const parsed = parseTaskFile(readFileSync(path, 'utf8'));
  return { id, frontmatter: parsed.frontmatter as TaskFrontmatter & Record<string, unknown>, body: parsed.body };
}

/** 📖 Writes the task back where it lives, with a fresh `updated` stamp. */
function saveEditedTask(kandownDir: string, id: string, frontmatter: TaskFrontmatter & Record<string, unknown>, body: string): void {
  writeTaskContent(kandownDir, id, serializeTaskFile(stampUpdated(withDoneDate(frontmatter, frontmatter.status, loadConfig(kandownDir))), body), { useGit: false });
}

/** 📖 t101: `value` is an index that counts subtasks only (questions have their own numbers); `at` is the place in `all`. */
function subtaskAt(task: { id: string; body: string }, value: unknown): { all: Subtask[]; at: number; index: number } {
  const all = extractSubtasks(task.body).subtasks;
  const positions = all.map((item, i) => (isQuestion(item) ? -1 : i)).filter(i => i >= 0);
  const index = Number(value);
  if (!Number.isInteger(index) || index < 1 || index > positions.length) {
    throw new McpToolError(`index must be between 1 and ${positions.length} (task ${task.id} has ${positions.length} subtasks)`);
  }
  return { all, at: positions[index - 1]!, index };
}

/**
 * 📖 t149: comments are a record with an author, questions and their answers belong to the user, and only the user
 * checks a DOD of the human. Editing the body as text must not get around that.
 */
function guardBodyEdit(before: string, after: string): void {
  const old = extractSubtasks(before).subtasks;
  const next = extractSubtasks(after).subtasks;
  const comments = (items: Subtask[]) => JSON.stringify(items.flatMap(item => item.comments ?? []));
  if (comments(old) !== comments(next)) throw new McpToolError('Comments cannot be added, changed or removed through the body; use add_comment');
  const kept = new Set(next.filter(isQuestion).map(item => JSON.stringify(item)));
  const lost = old.filter(isQuestion).find(item => !kept.has(JSON.stringify(item)));
  if (lost) throw new McpToolError(`Q.${questionLabel(lost)} cannot be changed or removed; ask a new one with add_question`);
  const checkedByUser = new Set(old.filter(item => item.assignee === 'human' && item.done).map(item => item.text));
  const forged = next.find(item => !isQuestion(item) && item.assignee === 'human' && item.done && !checkedByUser.has(item.text));
  if (forged) throw new McpToolError(`"${forged.text}" is assigned to the human: only the user checks it`);
}

/** 📖 t131: error text when a body adds a section of open questions, undefined when it does not. */
function questionSectionError(before: string, after: unknown): string | undefined {
  const label = typeof after === 'string' ? newQuestionSection(before, after) : undefined;
  return label && `Offene Fragen bitte mit add_question stellen: „${label}“ gehört nicht in die Beschreibung. Nichts wurde gespeichert. (Open questions belong into the Questions section: leave this part out of the body, then call add_question once per question.)`;
}

/** 📖 A task's `depends_on` as a clean list of ids, whatever shape the file uses. */
function dependencyList(value: unknown): string[] {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return raw.filter((d): d is string => typeof d === 'string').map(d => d.trim()).filter(Boolean);
}

/** 📖 True when `from` can already reach `target` by following depends_on links. */
function reaches(graph: Map<string, string[]>, from: string, target: string): boolean {
  const seen = new Set<string>();
  const stack = [from];
  while (stack.length) {
    const current = stack.pop()!;
    if (current === target) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    stack.push(...(graph.get(current) ?? []));
  }
  return false;
}

/** 📖 Runs a synchronous editing tool and turns its outcome into one JSON-RPC answer. */
function editTool(id: string | number | undefined, run: () => string): void {
  try {
    sendResponse(id, { result: { content: [{ type: 'text', text: run() }] } });
  } catch (e) {
    sendResponse(id, { error: { code: -32602, message: (e as Error).message } });
  }
}

/**
 * 📖 Answers one JSON-RPC request on stdout. Exported for the test suite.
 * Gated tool calls (create_task, move_task) answer asynchronously; the
 * returned promise settles once their response has been written.
 */
export function handleJsonRpc(kandownDir: string, req: JsonRpcRequest): void | Promise<void> {
  const { id, method, params } = req;

  if (method === 'initialize') {
    sendResponse(id, {
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'kandown', version: '0.20.0' },
      },
    });
    return;
  }

  if (method === 'notifications/initialized') {
    return;
  }

  if (method === 'tools/list') {
    sendResponse(id, {
      result: {
        tools: [
          {
            name: 'list_tasks',
            description: 'List all tasks on the Kandown board with optional filtering',
            inputSchema: {
              type: 'object',
              properties: {
                status: { type: 'string', description: 'Filter by column/status name' },
                assignee: { type: 'string', description: 'Filter by assignee' },
                tag: { type: 'string', description: 'Filter by tag' },
                priority: { type: 'string', description: 'Filter by priority (P1, P2, P3, P4)' },
              },
            },
          },
          {
            name: 'get_task',
            description: 'Get details and full content of a specific task by ID. questions: done = answered, answer = chosen option or own text (done false with an answer: text without a chosen option, not final), asked = when it was asked (missing on older questions). comments: on the task; each subtask has its own comments and assignee.',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID (e.g. t1, t42)' },
              },
              required: ['id'],
            },
          },
          {
            name: 'create_task',
            description: 'Create a new task on the Kandown board. Open questions do not belong into the body (a section like "Zu klären" or "Open questions" is refused): create the task, then ask each one with add_question.',
            inputSchema: {
              type: 'object',
              properties: {
                title: { type: 'string', description: 'Task title (supports inline syntax #tag @user p1 due:date)' },
                status: { type: 'string', description: 'Target column name (default: first configured column)' },
                priority: { type: 'string', description: 'Priority level (P1, P2, P3, P4)' },
                assignee: { type: 'string', description: 'Assignee username' },
                tags: { type: 'array', items: { type: 'string' }, description: 'Tags' },
                body: { type: 'string', description: 'Markdown body content' },
                category: { type: 'string', description: 'Category (stored in capitals, e.g. BUG, FEATURE)' },
                element: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], description: 'Element (second free property, stored as given); a list for several Elements' },
              },
              required: ['title'],
            },
          },
          {
            name: 'move_task',
            description: 'Move a task to a different column or to archived',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                status: { type: 'string', description: 'Target column name or "archived"' },
              },
              required: ['id', 'status'],
            },
          },
          {
            name: 'add_comment',
            description: 'Add a comment (author KI, current time) to a task, or to one of its checklist items (subtask). This is where results belong: write only what is new in this run (what changed, how it was tested, what is open), never repeat earlier comments. Comments cannot be changed afterwards.',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                text: { type: 'string', description: 'The comment (markdown)' },
                subtask: { type: 'number', description: '1-based position of the checklist item, as listed by get_task; without it the comment belongs to the task itself' },
              },
              required: ['id', 'text'],
            },
          },
          {
            name: 'add_report',
            description: 'Old name of add_comment for the task itself: the text becomes a comment. Use add_comment.',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                report: { type: 'string', description: 'The comment (markdown)' },
              },
              required: ['id', 'report'],
            },
          },
          {
            name: 'update_task',
            description: 'Edit a task: title, category, element, priority, and its markdown body, either replaced whole (body) or by exact snippets (edits). get_task shows the current body. A body that adds a section of open questions is refused: ask them with add_question.',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                title: { type: 'string', description: 'New title' },
                category: { type: 'string', description: 'Category (stored in capitals)' },
                element: { anyOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], description: 'Element (stored as given); a list sets several Elements, an empty string or list removes them' },
                priority: { type: 'string', description: 'Priority level (P1, P2, P3, P4)' },
                body: { type: 'string', description: 'New markdown body, replacing the whole body. Not together with edits.' },
                edits: {
                  type: 'array',
                  description: 'Exact replacements in the body, applied in order. Each old_text must occur exactly once. Not together with body.',
                  items: {
                    type: 'object',
                    properties: {
                      old_text: { type: 'string' },
                      new_text: { type: 'string' },
                    },
                    required: ['old_text', 'new_text'],
                  },
                },
              },
              required: ['id'],
            },
          },
          {
            name: 'add_subtask',
            description: 'Add a checklist item to the task\'s ## Subtasks section (shown as Subtasks or DOD in the browser). Set assignee "human" when only a human can do or test it, and say exactly what to check; an item without an assignee is yours to do.',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                text: { type: 'string', description: 'Item text (one line)' },
                description: { type: 'string', description: 'Optional details, e.g. what exactly to check; they become the first comment of the item' },
                assignee: { type: 'string', enum: ['human', 'ki'], description: 'Who does it and decides whether it is good (default: nobody)' },
                done: { type: 'boolean', description: 'Add it already checked (default false); not for assignee "human"' },
              },
              required: ['id', 'text'],
            },
          },
          {
            name: 'check_subtask',
            description: 'Check or uncheck one checklist item. get_task lists the items with their index. An item with assignee "human" is refused: only the user checks it. The same holds for older items without an assignee whose text is marked for a human ("HUMAN:", "[Human]"). Check any other item yourself once you have verified it.',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                index: { type: 'number', description: '1-based position of the item, as listed by get_task' },
                done: { type: 'boolean', description: 'true checks the item, false unchecks it (default true)' },
              },
              required: ['id', 'index'],
            },
          },
          {
            name: 'add_dependencies',
            description: 'Add tasks this task depends on (frontmatter depends_on). A task cannot move to the terminal column while a dependency is unresolved. Unknown ids, self references and cycles are refused.',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                depends_on: { type: 'array', items: { type: 'string' }, description: 'Task IDs to add, e.g. ["t89", "t77"]' },
              },
              required: ['id', 'depends_on'],
            },
          },
          {
            name: 'add_attachment',
            description: 'Attach a file (image, video, PDF ...) to a task, like dropping it onto the open task in the browser: it is copied into tasks/attachments/ and listed under Attachments. Same name and same content reuses the stored file; same name and other content is stored as name-2.ext; nothing is overwritten. Description and subtasks stay unchanged.',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                path: { type: 'string', description: 'Path of the file to attach: absolute, or relative to the project folder (the folder that contains tasks/)' },
              },
              required: ['id', 'path'],
            },
          },
          {
            name: 'answer_question',
            description: 'Answer a question that is assigned to you (assignee "ki"). A question without an assignee only when your instructions tell you to settle it: it may be meant for the user. A question of the human and an answered one are refused. Give either option or text.',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                number: { type: 'string', description: 'Number of the question as listed by get_task, e.g. "2" or "2.1"' },
                option: { type: 'string', description: 'Letter of the chosen option, e.g. "A"' },
                text: { type: 'string', description: 'An answer in your own words, when no option fits or there are none' },
              },
              required: ['id', 'number'],
            },
          },
          {
            name: 'add_question',
            description: 'Add a question to the task\'s Questions section (above the DOD). It gets the next number (Q.1, Q.2 ...); with follow_up_to: 2 it becomes Q.2.1 and stands right below Q.2. The user picks one option or "Other" with an own text (always offered, do not list it); then the question is answered. Questions cannot be changed afterwards: when an answer is not enough, ask a follow-up. Answer options are lettered A, B, C ... (at most 26). Attachments named here must already be attached to the task (add_attachment); they are named in the question.',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                text: { type: 'string', description: 'The question (one line)' },
                description: { type: 'string', description: 'Optional explanation, shown before the options' },
                options: { type: 'array', items: { type: 'string' }, description: 'Answer options, lettered A, B, C ... in this order (at most 26)' },
                follow_up_to: { type: 'number', description: 'Number of the question this one follows up on, e.g. 2 for Q.2' },
                attachments: { type: 'array', items: { type: 'string' }, description: 'File names of attachments of this task that belong to the question, e.g. ["t98-bild.png"]' },
              },
              required: ['id', 'text'],
            },
          },
          {
            name: 'list_columns',
            description: 'List configured board columns and task counts',
            inputSchema: { type: 'object', properties: {} },
          },
        ],
      },
    });
    return;
  }

  if (method === 'tools/call') {
    const { name, arguments: args = {} } = params || {};

    if (name === 'list_tasks') {
      const board = readBoard(kandownDir);
      let tasks: any[] = [];
      for (const col of board.columns) {
        if (args.status && col.name.toLowerCase() !== String(args.status).toLowerCase()) continue;
        for (const t of col.tasks) {
          if (args.assignee && t.assignee !== args.assignee) continue;
          if (args.priority && t.priority !== args.priority) continue;
          if (args.tag && !t.tags.includes(args.tag)) continue;
          tasks.push({ ...t, status: col.name });
        }
      }
      sendResponse(id, { result: { content: [{ type: 'text', text: JSON.stringify(tasks, null, 2) }] } });
      return;
    }

    if (name === 'get_task') {
      const task = readTask(kandownDir, args.id);
      // 📖 The parsed checklist and dependencies are listed next to the raw
      // body so an agent can address an item by index (check_subtask) and see
      // links without parsing markdown itself.
      // 📖 t101: questions are listed apart, by number; subtask indexes count subtasks only.
      const checklist = extractSubtasks(task.body).subtasks;
      const subtasks = checklist.filter(item => !isQuestion(item)).map((subtask, i) => ({ index: i + 1, ...subtask }));
      // 📖 t111: the answer (field "Answer" below the description) when there is one.
      const questions = checklist.filter(isQuestion).map(item => {
        const answer = answerText(item);
        return {
          number: item.followUp ? questionLabel(item) : item.question,
          done: item.done,
          text: item.text,
          ...(item.asked ? { asked: item.asked } : {}),
          ...(item.assignee ? { assignee: item.assignee } : {}),
          ...(item.description ? { description: item.description } : {}),
          ...(answer ? { answer } : {}),
          ...(item.comments ? { comments: item.comments } : {}),
        };
      });
      const { comments: stored, ...frontmatter } = task.frontmatter as Record<string, unknown>;
      const comments = parseComments(stored);
      const dependsOn = dependencyList((task.frontmatter as Record<string, unknown>).depends_on);
      sendResponse(id, { result: { content: [{ type: 'text', text: JSON.stringify({ ...task, frontmatter, subtasks, ...(questions.length > 0 ? { questions } : {}), ...(comments.length > 0 ? { comments } : {}), depends_on: dependsOn }, null, 2) }] } });
      return;
    }

    if (name === 'create_task') {
      const refused = questionSectionError('', args.body);
      if (refused) {
        sendResponse(id, { error: { code: -32602, message: refused } });
        return;
      }
      // 📖 Same extension gates as the browser and the CLI, tagged 'mcp' so a
      // gate can hold agents to different rules than the human at the board.
      return gatedMcpCall(id, async () => {
        const host = await loadExtensionHost(kandownDir);
        const gate = await runExtensionCreateGates(host, String(args.title ?? ''), args.status, 'mcp');
        if (!gate.allowed) {
          return { error: { code: -32602, message: `Cannot create task in ${args.status}: ${gate.reason ?? 'blocked by an extension'}` } };
        }
        return { result: { content: [{ type: 'text', text: `Created task ${createMcpTask(kandownDir, args)}` }] } };
      });
    }

    if (name === 'move_task') {
      return gatedMcpCall(id, async () => {
        const host = await loadExtensionHost(kandownDir);
        let fromStatus: string | undefined;
        try { fromStatus = readTask(kandownDir, args.id).frontmatter.status as string | undefined; } catch { /* not found: reported below */ }
        const gate = await runExtensionMoveGates(host, kandownDir, args.id, fromStatus, args.status, 'mcp');
        if (!gate.allowed) {
          return { error: { code: -32602, message: `Cannot move ${args.id} to ${args.status}: ${gate.reason ?? 'blocked by an extension'}` } };
        }
        // 📖 Agents act on the error text, so hand them the real verdict
        // ("blocked by t2") rather than a guess covering three causes at once.
        const outcome = moveTaskToColumnDetailed(kandownDir, args.id, args.status);
        if (!outcome.ok) return { error: { code: -32602, message: outcome.message } };
        try {
          const moved = readTask(kandownDir, args.id);
          const fm = moved.frontmatter as Record<string, unknown>;
          host.dispatchSync({ type: 'task:afterMove', task: { id: args.id, frontmatter: fm, plugins: fm.plugins as Record<string, unknown> | undefined }, from: fromStatus, to: args.status, source: 'mcp' });
        } catch { /* sync handlers never undo a persisted move */ }
        return { result: { content: [{ type: 'text', text: `Moved ${args.id} to ${args.status}` }] } };
      });
    }

    if (name === 'add_comment' || name === 'add_report') {
      editTool(id, () => {
        // 📖 t149: reports are comments now; `add_report` stays for agents that still know the old name.
        const text = name === 'add_report' ? args.report : args.text;
        if (typeof text !== 'string' || !text.trim()) throw new McpToolError(`${name === 'add_report' ? 'report' : 'text'} is empty`);
        const task = loadTaskForEdit(kandownDir, args.id);
        const comment = newComment(COMMENT_KI, text);
        if (name === 'add_comment' && args.subtask !== undefined) {
          const { all, at, index } = subtaskAt(task, args.subtask);
          all[at] = { ...all[at]!, comments: [...(all[at]!.comments ?? []), comment] };
          saveEditedTask(kandownDir, task.id, task.frontmatter, injectSubtasks(task.body, all));
          return `Added a comment to subtask ${index} of ${task.id}`;
        }
        const comments = serializeComments([...parseComments(task.frontmatter.comments), comment]);
        saveEditedTask(kandownDir, task.id, { ...task.frontmatter, comments }, task.body);
        return `Added a comment to ${task.id}`;
      });
      return;
    }

    if (name === 'update_task') {
      editTool(id, () => {
        const task = loadTaskForEdit(kandownDir, args.id);
        if (args.body !== undefined && args.edits !== undefined) throw new McpToolError('Give either body or edits, not both');
        const fm = { ...task.frontmatter };
        const changed: string[] = [];
        if (typeof args.title === 'string') {
          if (!args.title.trim()) throw new McpToolError('title is empty');
          fm.title = args.title.trim();
          changed.push('title');
        }
        if (typeof args.category === 'string') { fm.category = args.category.trim().toUpperCase(); changed.push('category'); }
        if (typeof args.element === 'string' || Array.isArray(args.element)) {
          // 📖 t96: replaces all Elements of the task; empty removes the field.
          const element = elementsValue(taskElements(args.element));
          if (element === undefined) delete fm.element; else fm.element = element;
          changed.push('element');
        }
        if (typeof args.priority === 'string') { fm.priority = args.priority.trim() as TaskFrontmatter['priority']; changed.push('priority'); }
        let body = task.body;
        if (typeof args.body === 'string') { body = args.body; changed.push('body'); }
        if (args.edits !== undefined) {
          if (!Array.isArray(args.edits) || args.edits.length === 0) throw new McpToolError('edits must be a non-empty list');
          try { body = applyTextEdits(body, args.edits); } catch (e) { throw new McpToolError((e as Error).message); }
          changed.push(`body (${args.edits.length} edit${args.edits.length === 1 ? '' : 's'})`);
        }
        if (body !== task.body) {
          guardBodyEdit(task.body, body);
          const refused = questionSectionError(task.body, body);
          if (refused) throw new McpToolError(refused);
        }
        if (!changed.length) throw new McpToolError('Nothing to change: give title, category, element, priority, body or edits');
        saveEditedTask(kandownDir, task.id, fm, body);
        return `Updated ${task.id}: ${changed.join(', ')}`;
      });
      return;
    }

    if (name === 'add_subtask') {
      editTool(id, () => {
        const text = typeof args.text === 'string' ? args.text.replace(/\r?\n/g, ' ').trim() : '';
        if (!text) throw new McpToolError('text is empty');
        const task = loadTaskForEdit(kandownDir, args.id);
        const { subtasks } = extractSubtasks(task.body);
        const description = typeof args.description === 'string' && args.description.trim() ? args.description.trim() : undefined;
        if (args.assignee !== undefined && args.assignee !== 'human' && args.assignee !== 'ki') throw new McpToolError('assignee must be "human" or "ki"');
        if (args.assignee === 'human' && args.done === true) throw new McpToolError('An item of the human is checked by the user only');
        subtasks.push({ done: args.done === true, text, ...(args.assignee ? { assignee: args.assignee as 'human' | 'ki' } : {}), ...(description ? { comments: [newComment(COMMENT_KI, description)] } : {}) });
        saveEditedTask(kandownDir, task.id, task.frontmatter, injectSubtasks(task.body, subtasks));
        return `Added subtask ${subtasks.filter(item => !isQuestion(item)).length} to ${task.id}`;
      });
      return;
    }

    if (name === 'check_subtask') {
      editTool(id, () => {
        const task = loadTaskForEdit(kandownDir, args.id);
        const { all, at, index } = subtaskAt(task, args.index);
        const done = args.done !== false;
        if (all[at]!.assignee === 'human') {
          throw new McpToolError(`Subtask ${index} of ${task.id} is assigned to the human: only the user checks or unchecks it. Leave a comment with add_comment instead.`);
        }
        all[at] = { ...all[at]!, done };
        saveEditedTask(kandownDir, task.id, task.frontmatter, injectSubtasks(task.body, all));
        return `${done ? 'Checked' : 'Unchecked'} subtask ${index} of ${task.id}`;
      });
      return;
    }

    if (name === 'add_dependencies') {
      editTool(id, () => {
        const task = loadTaskForEdit(kandownDir, args.id);
        const wanted = dependencyList(args.depends_on);
        if (!wanted.length) throw new McpToolError('depends_on is empty');
        const ids = new Set(listTaskIds(kandownDir));
        // 📖 Graph of every existing link, used to refuse a link that would
        // close a loop (two tasks waiting on each other can never reach Done).
        const graph = new Map<string, string[]>();
        for (const other of ids) {
          try {
            const path = findTaskPath(kandownDir, other);
            if (path) graph.set(other, dependencyList(parseTaskFile(readFileSync(path, 'utf8')).frontmatter.depends_on));
          } catch { /* unreadable file: no links */ }
        }
        const current = dependencyList(task.frontmatter.depends_on);
        const added: string[] = [];
        for (const dep of wanted) {
          if (dep === task.id) throw new McpToolError(`${task.id} cannot depend on itself`);
          if (!ids.has(dep)) throw new McpToolError(`Task ${dep} not found`);
          if (current.includes(dep) || added.includes(dep)) continue;
          if (reaches(graph, dep, task.id)) throw new McpToolError(`${task.id} -> ${dep} would create a cycle (${dep} already depends on ${task.id})`);
          added.push(dep);
          graph.set(task.id, [...current, ...added]);
        }
        if (!added.length) return `${task.id} already depends on ${wanted.join(', ')}`;
        saveEditedTask(kandownDir, task.id, { ...task.frontmatter, depends_on: [...current, ...added] }, task.body);
        return `${task.id} now depends on ${[...current, ...added].join(', ')}`;
      });
      return;
    }

    if (name === 'add_question') {
      editTool(id, () => {
        const text = typeof args.text === 'string' ? args.text.replace(/\r?\n/g, ' ').trim() : '';
        if (!text) throw new McpToolError('text is empty');
        const options = Array.isArray(args.options) ? args.options.map((o: unknown) => String(o).trim()).filter(Boolean) : [];
        if (options.length > 26) throw new McpToolError(`at most 26 options (A to Z), got ${options.length}`);
        const task = loadTaskForEdit(kandownDir, args.id);
        const attached = decodeList(task.frontmatter.attachments).map(entry => entry.replace(/^attachments\//, ''));
        const names = Array.isArray(args.attachments) ? args.attachments.map((n: unknown) => String(n).trim().replace(/^attachments\//, '')).filter(Boolean) : [];
        const missing = names.filter((n: string) => !attached.includes(n));
        if (missing.length > 0) throw new McpToolError(`${missing.join(', ')} not attached to ${task.id}; attach it first with add_attachment`);
        const intro = typeof args.description === 'string' && args.description.trim() ? [args.description.trim()] : [];
        const lines = [
          ...intro,
          ...options.map((option: string, i: number) => `${String.fromCharCode(65 + i)}: ${option}`),
          ...(names.length > 0 ? [`Attachment: ${names.join(', ')}`] : []),
        ];
        const all = extractSubtasks(task.body).subtasks;
        const parent = args.follow_up_to === undefined ? undefined : Number(args.follow_up_to);
        if (parent !== undefined && !all.some(item => item.question === parent)) {
          const known = all.filter(isQuestion).map(item => `Q.${questionLabel(item)}`);
          throw new McpToolError(`${task.id} has no Q.${args.follow_up_to} (questions: ${known.join(', ') || 'none'})`);
        }
        const { items, added } = insertQuestion(all, { done: false, text, assignee: 'human', ...(lines.length > 0 ? { description: lines.join('\n') } : {}) }, parent);
        saveEditedTask(kandownDir, task.id, task.frontmatter, injectSubtasks(task.body, items));
        return `Added Q.${questionLabel(added)} to ${task.id}`;
      });
      return;
    }

    // 📖 t150: the KI answers a question that is its own. What is asked of the user stays with the user.
    if (name === 'answer_question') {
      editTool(id, () => {
        const task = loadTaskForEdit(kandownDir, args.id);
        const all = extractSubtasks(task.body).subtasks;
        const wanted = String(args.number ?? '').trim().replace(/^Q\.?/i, '');
        const at = all.findIndex(item => isQuestion(item) && questionLabel(item) === wanted);
        if (at < 0) throw new McpToolError(`${task.id} has no Q.${wanted} (questions: ${all.filter(isQuestion).map(item => `Q.${questionLabel(item)}`).join(', ') || 'none'})`);
        const item = all[at]!;
        if (isHumanItem(item)) throw new McpToolError(`Q.${wanted} of ${task.id} is assigned to the human: only the user answers it`);
        if (item.done) throw new McpToolError(`Q.${wanted} of ${task.id} is already answered`);
        const option = typeof args.option === 'string' ? args.option.trim().toUpperCase() : '';
        const text = typeof args.text === 'string' ? args.text.trim() : '';
        if (!option === !text) throw new McpToolError('Give either option (its letter) or text (an answer of your own)');
        if (option) {
          const letters = parseQuestion(item.description).options.map(entry => entry.letter);
          if (!letters.includes(option)) throw new McpToolError(`Q.${wanted} has no option ${option} (options: ${letters.join(', ') || 'none'})`);
        }
        all[at] = option ? choose(item, option) : { ...choose(item, OTHER), answer: text };
        saveEditedTask(kandownDir, task.id, task.frontmatter, injectSubtasks(task.body, all));
        return `Answered Q.${wanted} of ${task.id}: ${answerText(all[at]!)}`;
      });
      return;
    }

    if (name === 'add_attachment') {
      return (async () => {
        try {
          const task = loadTaskForEdit(kandownDir, args.id);
          const raw = typeof args.path === 'string' ? args.path.trim() : '';
          if (!raw) throw new McpToolError('path is empty');
          const file = isAbsolute(raw) ? raw : resolve(getProjectRoot(kandownDir), raw);
          if (!existsSync(file) || !statSync(file).isFile()) throw new McpToolError(`File not found: ${file}`);
          const stored = await storeAttachment(getTasksDir(kandownDir), basename(file), createReadStream(file));
          // 📖 Read again after storing (the file copy is async): write back the task as it is now.
          const fresh = loadTaskForEdit(kandownDir, task.id);
          const list = decodeList(fresh.frontmatter.attachments);
          const listed = list.includes(stored);
          if (!listed) {
            saveEditedTask(kandownDir, fresh.id, { ...fresh.frontmatter, attachments: encodeList(withEntry(list, stored)) }, fresh.body);
          }
          const text = listed ? `${fresh.id} already lists ${stored}` : `Attached ${stored} to ${fresh.id}`;
          sendResponse(id, { result: { content: [{ type: 'text', text }] } });
        } catch (e) {
          sendResponse(id, { error: { code: -32602, message: (e as Error).message } });
        }
      })();
    }

    if (name === 'list_columns') {
      const config = loadConfig(kandownDir);
      const board = readBoard(kandownDir);
      const cols = board.columns.map(c => ({ name: c.name, count: c.tasks.length }));
      sendResponse(id, { result: { content: [{ type: 'text', text: JSON.stringify(cols, null, 2) }] } });
      return;
    }

    sendResponse(id, { error: { code: -32601, message: `Unknown tool: ${name}` } });
    return;
  }

  sendResponse(id, { error: { code: -32601, message: `Method not found: ${method}` } });
}
