/**
 * @file Open questions stay out of the description (t131)
 * @description Drives create_task and update_task over the real MCP handler:
 * a body with a section of open questions is refused with a pointer to
 * add_question and changes no file. The texts are those of t130, the task that
 * caused the rule, before and after its correction.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { handleJsonRpc } from '../mcp';
import { findQuestionSections } from '../../../lib/question-sections';

const T130_HEAD = `## Problem

Das Skript (\`kandown ki --modus auto\`) bearbeitet immer nur ein Ticket. Beispiel 22.12.2026: t107 läuft lange, t102, t127, t129 und t99 warten in „In Progress“, obwohl manche davon nichts mit t107 zu tun haben.

## Wunsch des Nutzers (Chat 22.12.2026)

Läuft ein Ticket, darf das Skript ein zweites starten, wenn sich die beiden nicht kreuzen: weder die Tickets selbst noch ihre Abhängigkeiten (depends_on, auch über mehrere Stufen).

Beispiel:
- t107 läuft. t102 hängt von t107 ab → t102 wartet.
- t129 hat keine Abhängigkeit zu t107 und t107 keine zu t129 → t129 darf parallel starten.
`;
const T130_OPEN = `
## Vor dem Bauen zu klären (als Questions im Ticket)

- Wie viele Läufe höchstens gleichzeitig (2 oder einstellbar in ki.json)?
- **VM:** Es gibt nur eine VM „beatcut“. Dürfen beide die VM nutzen, oder nur einer?
- **Gleiches Repo:** Erlaubt oder nur bei verschiedenen Repos?
- Nutzungslimit des Claude-Kontos: Zwei Läufe verbrauchen das Kontingent doppelt so schnell.
`;
const T130_QUESTIONS = `
## Questions

- [ ] Q.1: Wie viele Läufe dürfen höchstens gleichzeitig laufen?
  [DESC] A: Fest 2: t107 läuft, t129 startet dazu, ein drittes unabhängiges Ticket wartet
  [DESC] B: Einstellbar in ki.json, z. B. "parallel": 2; ohne Eintrag 1 wie heute
- [ ] Q.2: Dürfen zwei Läufe gleichzeitig die VM „beatcut“ nutzen?
`;
const T130_SUBTASKS = `
## Subtasks

- [ ] [KI] Regeln aus den Questions (Anzahl, VM, gleiches Repo) umgesetzt.
- [ ] [Human] Im Terminal sehen, dass zwei unabhängige Tickets gleichzeitig laufen und ein abhängiges wartet.
`;
const BEFORE = T130_HEAD + T130_OPEN + T130_SUBTASKS;
const AFTER = T130_HEAD + T130_QUESTIONS + T130_SUBTASKS;
const REFUSED = 'Offene Fragen bitte mit add_question stellen';

let projectDir: string;
const tasks = () => join(projectDir, 'tasks');
const read = () => readFileSync(join(tasks(), readdirSync(tasks())[0]!), 'utf8');

beforeEach(() => {
  projectDir = mkdtempSync(join(tmpdir(), 'kandown-t131-'));
  mkdirSync(join(projectDir, '.kandown'));
  mkdirSync(tasks());
  writeFileSync(join(projectDir, '.kandown', 'kandown.json'), JSON.stringify({ board: { columns: ['Todo', 'Done'] } }));
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(projectDir, { recursive: true, force: true });
});

async function call(name: string, args: Record<string, unknown>): Promise<any> {
  const written: string[] = [];
  const spy = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => { written.push(String(chunk)); return true; }) as never);
  try {
    handleJsonRpc(join(projectDir, '.kandown'), { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });
    await vi.waitFor(() => expect(written.length).toBeGreaterThan(0));
  } finally {
    spy.mockRestore();
  }
  return JSON.parse(written[0]!);
}

describe('create_task', () => {
  it('refuses the body of t130 before its correction and creates no file', async () => {
    const answer = await call('create_task', { title: 'Zweiter Lauf', body: BEFORE });
    expect(answer.error?.message).toContain(REFUSED);
    expect(answer.error?.message).toContain('Vor dem Bauen zu klären');
    expect(readdirSync(tasks())).toEqual([]);
  });

  it('accepts the body of t130 after its correction', async () => {
    const answer = await call('create_task', { title: 'Zweiter Lauf', body: AFTER });
    expect(answer.error).toBeUndefined();
    expect(read()).toContain('Q.1: Wie viele Läufe');
  });
});

describe('update_task', () => {
  it('refuses a question section as body and as edit, and leaves the file unchanged', async () => {
    await call('create_task', { title: 'Zweiter Lauf', body: AFTER });
    const before = read();
    for (const change of [{ body: BEFORE.replace(T130_SUBTASKS, T130_QUESTIONS + T130_SUBTASKS) }, { edits: [{ old_text: '## Questions', new_text: '**Offen:** 2 oder 3 Läufe?\n\n## Questions' }] }]) {
      const answer = await call('update_task', { id: 't1', title: 'Neu', ...change });
      expect(answer.error?.message).toContain(REFUSED);
      expect(read()).toBe(before);
    }
  });

  it('still edits a task that already had such a section, but adds no second one', async () => {
    writeFileSync(join(tasks(), 't1.md'), `---\nid: t1\ntitle: Alt\nstatus: Todo\n---\n\n${BEFORE}`);
    const ok = await call('update_task', { id: 't1', edits: [{ old_text: '- [ ] [Human] Im Terminal', new_text: '- [ ] Im Terminal' }] });
    expect(ok.error).toBeUndefined();
    const again = await call('update_task', { id: 't1', edits: [{ old_text: '## Subtasks', new_text: '## Rückfragen\n\n- Wann?\n\n## Subtasks' }] });
    expect(again.error?.message).toContain('„Rückfragen“');
  });
});

describe('findQuestionSections', () => {
  it.each([
    '## Zu klären', '### Noch zu klären:', '## Offen', '## Noch offen', '## Offene Punkte', '## Offene Fragen', '# Rückfragen',
    '## Fragen', '## Fragen an den Nutzer', '## 3. Rückfragen (vor dem Bauen)', '## Offene Fragen: VM', '## Open questions', '## To clarify',
    '## Questions for the user', '**Offen**', '**Zu klären:**', 'Rückfragen:', 'Offen', '- **Offene Fragen:**', 'Zu klären: 2 oder 3 Läufe?',
    'Offen: Farbe des Knopfs', '- Offen: Welche Farbe?', '## Was noch offen ist',
  ])('finds %s', line => expect(findQuestionSections(`Text\n\n${line}\n`)).toHaveLength(1));

  it.each([
    '## Questions', '## Problem', '## Vorschlag der KI (15.12.2026): Ablauf bei Rückfragen', '## Fragen im Ticket kopieren',
    '## Öffnen der Datei', '## Offener Teil des Balkens', 'Vor dem Bauen im Ticket fragen, mit Beispielen.', 'Die Liste ist offen.',
    '- Offen: Liste ist aufgeklappt', 'Die KI schreibt offene Punkte so: „Zu klären“', '> Offen: Zitat', '```\n## Offene Fragen\n```',
    '## Questions\n\n- [ ] Q.1: Farbe?\n  [DESC] Offen: rot', '## Subtasks\n\n- [ ] Fragen: Balken rot',
  ])('leaves %s alone', text => expect(findQuestionSections(text)).toEqual([]));
});
