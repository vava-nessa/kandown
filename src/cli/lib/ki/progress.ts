/**
 * @file Progress lines of a run (t128)
 * @description Turns what the AI writes and does during a run of `kandown ki`
 * into lines a person understands: its own messages ("message") and one line
 * per tool ("step") with the description of the command or the name of the
 * file instead of the bare tool name. run.ts calls it for every block of an
 * answer while Claude Code streams.
 *
 * 📖 Every text passes `hideSecrets` before it is shortened, so half a token
 * can never slip through. Commands without a description are shown by their
 * first line only: what follows (heredocs, scripts) is long and is the place
 * where secrets are most likely.
 *
 * @exports ProgressLine, hideSecrets, describeTool, messageText, progressLine, ProgressFile
 */

import { appendFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { LiveRunLine } from '../../../lib/live-run.js';

export type ProgressLine = Omit<LiveRunLine, 'at'> & {
  /** t149: first line of a shell command, for the log file only (the ticket and the terminal show its description). */
  command?: string;
};

const HIDDEN = '•••';
const MESSAGE_LENGTH = 400;
const STEP_LENGTH = 120;
const SECRET_NAME = '[\\w-]*(?:token|secret|passw(?:or)?d|passwort|kennwort|api[_-]?key|access[_-]?key|private[_-]?key|credentials?)[\\w-]*';

/** Replaces tokens, passwords and the values of secret environment variables with "•••". */
export function hideSecrets(text: string, env: NodeJS.ProcessEnv = process.env): string {
  let out = text;
  for (const [name, value] of Object.entries(env)) {
    if (value && value.length >= 8 && !value.startsWith('/') && new RegExp(`^${SECRET_NAME}$`, 'i').test(name)) {
      out = out.split(value).join(HIDDEN);
    }
  }
  return out
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, HIDDEN)
    .replace(/\b(?:gh[a-z]_|github_pat_|glpat-|sk-|xox[a-z]-|npm_)[\w-]{8,}/g, HIDDEN)
    .replace(/\bAKIA[A-Z0-9]{12,}/g, HIDDEN)
    .replace(/\beyJ[\w-]+\.[\w-]+(?:\.[\w-]*)?/g, HIDDEN)
    .replace(/\b(Bearer|Basic|token)\s+[\w.~+/=-]{8,}/gi, `$1 ${HIDDEN}`)
    .replace(/(\/\/)[^\s/@]+@/g, `$1${HIDDEN}@`)
    .replace(new RegExp(`(${SECRET_NAME}["']?\\s*[=:]\\s*)("[^"]*"|'[^']*'|[^\\s"',;&|]+)`, 'gi'), `$1${HIDDEN}`)
    .replace(new RegExp(`(--${SECRET_NAME}\\s+)("[^"]*"|'[^']*'|[^\\s-][^\\s]*)`, 'gi'), `$1${HIDDEN}`)
    .replace(/(\bsshpass\s+-p\s*)("[^"]*"|'[^']*'|\S+)/g, `$1${HIDDEN}`)
    .replace(/\b(echo|printf)\s+[^|]*(\|\s*sudo\b)/g, `$1 ${HIDDEN} $2`);
}

/** One line without control characters (they could change the terminal), secrets hidden, then shortened. */
function clean(text: string, length: number): string {
  const line = hideSecrets(text)
    // eslint-disable-next-line no-control-regex
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1f\x7f-\x9f]+/g, ' ')
    .replace(/ {2,}/g, ' ')
    .trim();
  return line.length > length ? `${line.slice(0, length - 1).trimEnd()}…` : line;
}

const BOARD_STEPS: Record<string, string> = {
  get_task: 'liest Ticket',
  list_tasks: 'liest die Ticket-Liste',
  list_columns: 'liest die Spalten',
  create_task: 'legt ein Ticket an',
  update_task: 'ändert Ticket',
  move_task: 'verschiebt Ticket',
  add_question: 'stellt eine Frage in Ticket',
  answer_question: 'beantwortet eine Frage in Ticket',
  add_subtask: 'ergänzt die Checkliste in Ticket',
  check_subtask: 'hakt einen Punkt ab in Ticket',
  add_comment: 'schreibt einen Kommentar in Ticket',
  add_report: 'schreibt einen Kommentar in Ticket',
  add_attachment: 'hängt eine Datei an Ticket',
  add_dependencies: 'verknüpft Ticket',
};

/** What a tool call does, in German; `name` is the tool's name as Claude Code reports it. */
export function describeTool(name: string, input: Record<string, unknown> = {}): string {
  const mcp = name.match(/^mcp__(.+?)__(.+)$/);
  const tool = mcp ? mcp[2] : name;
  const str = (key: string): string => typeof input[key] === 'string' ? (input[key] as string).trim() : '';
  const file = basename(str('file_path') || str('notebook_path') || str('path'));

  if (tool in BOARD_STEPS && (!mcp || /kandown/i.test(mcp[1]))) {
    const target = tool === 'move_task' && str('status') ? ` nach „${str('status')}“` : '';
    return [BOARD_STEPS[tool], str('id')].filter(Boolean).join(' ') + target;
  }
  // 📖 Servers such as "beatcut-vm" offer the same tools as Claude Code; name the place they work in.
  const where = mcp ? `[${mcp[1]}] ` : '';
  const known = ((): string => {
    switch (tool) {
      case 'Bash': {
        if (str('description')) return str('description');
        const command = hideSecrets(str('command')).replace(/^cd\s+(?:"[^"]*"|'[^']*'|[^\s;&]+)\s*(?:&&|;|\n)\s*/, '');
        return command ? `Befehl: ${command.split('\n')[0]}` : 'Befehl';
      }
      case 'Read': return file && `liest ${file}`;
      case 'Edit':
      case 'MultiEdit':
      case 'NotebookEdit': return file && `ändert ${file}`;
      case 'Write': return file && `schreibt ${file}`;
      case 'Grep':
      case 'Glob': return str('pattern') && `sucht „${str('pattern')}“`;
      case 'WebSearch': return str('query') && `sucht im Web „${str('query')}“`;
      case 'WebFetch': {
        // 📖 Only the host: addresses may carry keys.
        try { return `liest Webseite ${new URL(str('url')).hostname}`; } catch { return 'liest Webseite'; }
      }
      case 'Agent':
      case 'Task': return str('description') && `Teilaufgabe: ${str('description')}`;
      case 'Skill': return str('skill') && `nutzt Anleitung ${str('skill')}`;
      case 'ToolSearch': return 'lädt Werkzeuge';
      default: return '';
    }
  })();
  return where + (known || str('description') || `Werkzeug ${tool}`);
}

/**
 * What the AI tells the user in a content block, '' when it is none.
 * 📖 Claude Code delivers some of the messages between two tools as a
 * "thinking" block with text (7 of 36 in the sessions of t128). The thinking
 * itself arrives with an empty text, so a filled block is such a message.
 */
export function messageText(block: unknown): string {
  if (!block || typeof block !== 'object') return '';
  const b = block as Record<string, unknown>;
  const text = b.type === 'text' ? b.text : b.type === 'thinking' ? b.thinking : '';
  return typeof text === 'string' ? text.trim() : '';
}

/** The line for one content block of an answer; null when there is nothing to show (empty text or thinking). */
export function progressLine(block: unknown): ProgressLine | null {
  if (!block || typeof block !== 'object') return null;
  const b = block as Record<string, unknown>;
  if (b.type === 'tool_use' && typeof b.name === 'string') {
    const input = b.input && typeof b.input === 'object' ? b.input as Record<string, unknown> : {};
    const command = typeof input.command === 'string' ? clean(input.command.trim().split('\n')[0] ?? '', MESSAGE_LENGTH) : '';
    return { kind: 'step', text: clean(describeTool(b.name, input), STEP_LENGTH), ...(command ? { command } : {}) };
  }
  const text = clean(messageText(block), MESSAGE_LENGTH);
  return text ? { kind: 'message', text } : null;
}

/**
 * The progress of the live run of each ticket: `<stateDir>/verlauf-<project>-<ticket>.jsonl`,
 * next to the PID files and outside the repos. The script writes it, the
 * daemon reads it for the open ticket. It lives as long as the run.
 *
 * 📖 t149 Q.4: next to it `protokoll-<project>-<ticket>.log` keeps the prompt,
 * the messages and the commands of every run, readable by the user only. The
 * ticket itself gets the AI's summary as a comment, nothing of this.
 */
export class ProgressFile {
  constructor(readonly stateDir: string, readonly projectKey: string) {}

  private path(ticket: string): string {
    return join(this.stateDir, `verlauf-${this.projectKey}-${ticket}.jsonl`);
  }

  logPath(ticket: string): string {
    return join(this.stateDir, `protokoll-${this.projectKey}-${ticket}.log`);
  }

  /** Empties the live file for a new run; the log goes on below the earlier runs. */
  start(ticket: string, prompt: string, at: Date): void {
    mkdirSync(this.stateDir, { recursive: true });
    writeFileSync(this.path(ticket), '', { mode: 0o600 });
    this.log(ticket, `\n===== Lauf ${at.toISOString()} =====\nAuftrag:\n${hideSecrets(prompt)}\n\n`);
  }

  private log(ticket: string, text: string): void {
    // 📖 Like the live file: a full disk must never end a run.
    try { appendFileSync(this.logPath(ticket), text, { mode: 0o600 }); } catch { /* shown in the terminal anyway */ }
  }

  add(ticket: string, { command, ...line }: LiveRunLine & Pick<ProgressLine, 'command'>): void {
    this.log(ticket, `${line.at} ${line.kind === 'message' ? 'KI: ' : ''}${line.text}${command ? `\n    $ ${command}` : ''}\n`);
    // 📖 The display must never end a run (disk full, folder gone).
    try { appendFileSync(this.path(ticket), `${JSON.stringify(line)}\n`, { mode: 0o600 }); } catch { /* shown in the terminal anyway */ }
  }

  read(ticket: string): LiveRunLine[] {
    let text: string;
    try { text = readFileSync(this.path(ticket), 'utf8'); } catch { return []; }
    return text.split('\n').flatMap(raw => {
      // 📖 The last line may be half written while the daemon reads.
      try {
        const line = JSON.parse(raw) as LiveRunLine;
        return typeof line?.text === 'string' && typeof line.at === 'string' ? [line] : [];
      } catch { return []; }
    });
  }

  remove(ticket: string): void {
    rmSync(this.path(ticket), { force: true });
  }
}
