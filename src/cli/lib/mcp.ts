/**
 * @file Stdio MCP server for Kandown
 * @description Exposes Kandown task operations to MCP hosts (Claude Desktop, VSCode, etc.)
 * via JSON-RPC 2.0 over stdin/stdout.
 *
 * @functions
 *  → startMcpServer — starts stdio JSON-RPC loop
 *
 * @exports startMcpServer, handleJsonRpc
 */

import { readBoard, readTask, moveTaskToColumnDetailed, createTaskInBoard, findTaskPath } from './board-reader.js';
import { loadConfig } from './config.js';
import { existsSync, readFileSync } from 'node:fs';
import { atomicWriteFileSync } from './atomic-write.js';
import { loadExtensionHost, runExtensionCreateGates, runExtensionMoveGates } from './extensions-cli.js';
import { serializeTaskFile } from '../../lib/serializer.js';
import { stampUpdated } from '../../lib/task-meta.js';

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
  const element = typeof args.element === 'string' ? args.element.trim() : '';
  if (args.body || args.priority || args.assignee || args.tags || category || element) {
    const task = readTask(kandownDir, newId);
    // 📖 Category in capitals (like the web picker), Element as given. The
    // rank stays as createTaskInBoard set it: always at the bottom.
    const fm = {
      ...task.frontmatter,
      ...(category ? { category } : {}),
      ...(element ? { element } : {}),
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
            description: 'Get details and full content of a specific task by ID',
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
            description: 'Create a new task on the Kandown board',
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
                element: { type: 'string', description: 'Element (second free property, stored as given)' },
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
            name: 'add_report',
            description: 'Append an agent execution report to a task body',
            inputSchema: {
              type: 'object',
              properties: {
                id: { type: 'string', description: 'Task ID' },
                report: { type: 'string', description: 'Markdown report content to append under ## Report' },
              },
              required: ['id', 'report'],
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
      sendResponse(id, { result: { content: [{ type: 'text', text: JSON.stringify(task, null, 2) }] } });
      return;
    }

    if (name === 'create_task') {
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

    if (name === 'add_report') {
      const taskPath = findTaskPath(kandownDir, args.id);
      if (!taskPath || !existsSync(taskPath)) {
        sendResponse(id, { error: { code: -32602, message: `Task ${args.id} not found` } });
        return;
      }
      const task = readTask(kandownDir, args.id);
      const reportSection = `\n\n## Report\n\n${args.report.trim()}`;
      const newBody = task.body.includes('## Report')
        ? task.body.replace(/## Report[\s\S]*/, `## Report\n\n${args.report.trim()}`)
        : task.body.trim() + reportSection;
      atomicWriteFileSync(taskPath, serializeTaskFile(stampUpdated(task.frontmatter), newBody));
      sendResponse(id, { result: { content: [{ type: 'text', text: `Appended report to ${args.id}` }] } });
      return;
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
