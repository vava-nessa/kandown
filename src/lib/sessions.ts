/**
 * @file KI sessions of a task (t102, t107)
 * @description One record per run of a Claude session that worked on the task
 * (t107 Q.38 B: a resumed session has several rows, each with the share of its
 * run; rows without `run` are older and cover the session up to then): when it
 * last worked, how big its history is, the four token kinds, model, effort,
 * source, the € amount (fixed when written, t102 Q.12 A) and a note such as
 * "pausiert: Nutzungslimit bis 15:00". Stored in the task frontmatter as the
 * `sessions: |` block, one JSON object per line, oldest first (t102 Q.5 A,
 * t107 "Abschnitt Sessions").
 *
 * @functions
 *  → parseSessions — reads the `sessions` frontmatter value (invalid lines are skipped)
 *  → serializeSessions — writes records back, one JSON line each
 *  → upsertSession: replaces the record of the same run (id and run) or appends it
 *  → sumSessions — totals for the sum row
 *  → formatTokenCount, formatModelName — display helpers
 *
 * @exports SESSION_RUNNING_NOTE, SESSION_PAUSED_PREFIX, SESSION_OFFLINE_NOTE, SessionRecord, SessionTotals,
 *   parseSessions, serializeSessions, isSameRun, upsertSession, sumSessions, formatTokenCount,
 *   formatModelName
 */

/** t129: notes the script writes and the board reads (glow of a card); states.ts uses the same ones. */
export const SESSION_RUNNING_NOTE = 'läuft';
export const SESSION_PAUSED_PREFIX = 'pausiert';
/** t218: the run is on, but Claude Code cannot reach the API server. */
export const SESSION_OFFLINE_NOTE = `${SESSION_PAUSED_PREFIX}: keine Verbindung`;

export interface SessionRecord {
  /** Claude Code session id. */
  id: string;
  /** ISO start time of the run this row belongs to (t107 Q.38 B); absent in rows older than that. */
  run?: string;
  /** ISO time of the last answer in this session. */
  last: string;
  /** Size of the session history in kB. */
  kb?: number;
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
  /** Model of the last answer, e.g. "claude-opus-5-5". */
  model?: string;
  /** Effort of the last answer, e.g. "high". */
  effort?: string;
  /** Where the session ran, e.g. "claude-code" (t102 Q.7 A). */
  source?: string;
  /** API-equivalent cost in $ (each answer at the price of its model); basis of the € limit when `eur` is absent (t121). */
  usd?: number;
  /** 📖 t102 Q.15: only when an answer used a model without price: $ of the priced answers. `eur` is then a minimum. */
  knownUsd?: number;
  /** API-equivalent cost in € at the time of writing; absent when unknown. */
  eur?: number;
  /** Note of this session, e.g. "beendet: fertig → Review". */
  note?: string;
}

export interface SessionTotals {
  kb: number;
  input: number;
  cacheWrite: number;
  cacheRead: number;
  output: number;
  /** Sum of the known € amounts; absent when no session has one. */
  eur?: number;
}

function num(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0;
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function toRecord(raw: unknown): SessionRecord | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const id = str(o.id);
  if (!id) return null;
  const record: SessionRecord = {
    id,
    last: str(o.last) ?? '',
    input: num(o.input),
    cacheWrite: num(o.cacheWrite),
    cacheRead: num(o.cacheRead),
    output: num(o.output),
  };
  const run = str(o.run); if (run) record.run = run;
  if (typeof o.kb === 'number' && Number.isFinite(o.kb)) record.kb = o.kb;
  const model = str(o.model); if (model) record.model = model;
  const effort = str(o.effort); if (effort) record.effort = effort;
  const source = str(o.source); if (source) record.source = source;
  if (typeof o.usd === 'number' && Number.isFinite(o.usd)) record.usd = o.usd;
  if (typeof o.knownUsd === 'number' && Number.isFinite(o.knownUsd)) record.knownUsd = o.knownUsd;
  if (typeof o.eur === 'number' && Number.isFinite(o.eur)) record.eur = o.eur;
  const note = str(o.note); if (note) record.note = note;
  return record;
}

export function parseSessions(value: unknown): SessionRecord[] {
  if (typeof value !== 'string' || !value.trim()) return [];
  const out: SessionRecord[] = [];
  for (const line of value.split('\n')) {
    const text = line.trim();
    if (!text) continue;
    try {
      const record = toRecord(JSON.parse(text));
      if (record) out.push(record);
    } catch {
      // 📖 A hand-damaged line is skipped instead of hiding the whole table.
    }
  }
  return out;
}

export function serializeSessions(records: SessionRecord[]): string {
  return records.map(r => JSON.stringify(r)).join('\n');
}

/** Same session and same run. */
export function isSameRun(a: Pick<SessionRecord, 'id' | 'run'>, b: Pick<SessionRecord, 'id' | 'run'>): boolean {
  return a.id === b.id && a.run === b.run;
}

export function upsertSession(value: unknown, record: SessionRecord): string {
  const list = parseSessions(value);
  const at = list.findIndex(r => isSameRun(r, record));
  if (at >= 0) list[at] = record; else list.push(record);
  return serializeSessions(list);
}

export function sumSessions(records: SessionRecord[]): SessionTotals {
  const totals: SessionTotals = { kb: 0, input: 0, cacheWrite: 0, cacheRead: 0, output: 0 };
  let eur: number | undefined;
  // 📖 The history belongs to the session, not to the run: each session counts once, with its latest size.
  const kb = new Map<string, number>();
  for (const r of records) {
    if (r.kb !== undefined) kb.set(r.id, r.kb);
    totals.input += r.input;
    totals.cacheWrite += r.cacheWrite;
    totals.cacheRead += r.cacheRead;
    totals.output += r.output;
    if (r.eur !== undefined) eur = (eur ?? 0) + r.eur;
  }
  for (const size of kb.values()) totals.kb += size;
  if (eur !== undefined) totals.eur = Math.round(eur * 100) / 100;
  return totals;
}

/** 📖 Always in thousands (t102 Q.14): "0,9k", "5,3k", "1.200k" (German) or "0.9k", "5.3k", "1,200k". */
export function formatTokenCount(n: number, language = 'en'): string {
  const fmt = new Intl.NumberFormat(language, { maximumFractionDigits: 1 });
  return `${fmt.format(n / 1000)}k`;
}

/**
 * 📖 A typed token number (t107 Q.20, t121). Accepts 30000, "30000", "30.000",
 * "30,000", "30k" and "2,5M"; anything else (empty, 0, text) = none.
 */
export function parseTokenLimit(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) && value > 0 ? Math.round(value) : undefined;
  if (typeof value !== 'string') return undefined;
  const millions = value.trim().toLowerCase().match(/^(\d+(?:[.,]\d+)?)\s*(?:m|mio\.?)$/);
  if (millions) return Math.round(Number(millions[1]!.replace(',', '.')) * 1_000_000) || undefined;
  const m = value.trim().toLowerCase().replace(/[\s.,']/g, '').match(/^(\d+)(k?)$/);
  if (!m) return undefined;
  const n = Number(m[1]) * (m[2] ? 1000 : 1);
  return n > 0 ? n : undefined;
}

/** 📖 "claude-opus-5-5" → "Opus 5.5", "claude-haiku-4-5-20251001" → "Haiku 4.5". */
export function formatModelName(model: string | undefined): string {
  if (!model) return '';
  const parts = model.replace(/^claude-/, '').split('-').filter(p => !/^\d{8}$/.test(p));
  if (parts.length === 0) return model;
  const [family, ...version] = parts;
  const name = family!.charAt(0).toUpperCase() + family!.slice(1);
  return version.length > 0 ? `${name} ${version.join('.')}` : name;
}
