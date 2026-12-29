/**
 * @file Question sections in a task description
 * @description Finds headings and label lines that collect open questions
 * ("Zu klären", "Offen", "Rückfragen", "Fragen", "Open questions") outside the
 * Questions section. It runs when an agent calls `create_task` or `update_task`
 * over MCP: open questions belong into `## Questions` (add_question), where the
 * user can answer them, and a written rule alone did not keep them out (t131).
 *
 * 📖 Only a heading or a label counts, never a word inside a sentence:
 *  - a heading: `## Vor dem Bauen zu klären`
 *  - a line of its own, bold or ending in a colon: `**Offen**`, `Rückfragen:`
 *  - a label with text behind it: `Zu klären: 2 oder 3 Läufe?`
 * Skipped: the Questions and Subtasks sections, code blocks and quotes.
 *
 * @functions
 *  → findQuestionSections: every such heading or label, in order
 *  → newQuestionSection: the first one an edit adds
 *
 * @exports findQuestionSections, newQuestionSection
 * @see src/cli/lib/mcp.ts
 */

import { QUESTION_HEADING, SUBTASK_HEADING } from './parser.js';

/** 📖 Words that may stand before the keyword: "Noch offen", "Weitere Rückfragen", "Wichtige offene Punkte". */
const LEAD = '(?:(?:noch|weiterhin|weitere|weiter|aktuell|derzeit|wichtige|meine|unsere|alle|die|diese|was|ist|sind|open|remaining|further|outstanding)\\s+)*';
/** 📖 What may follow it: "Fragen an den Nutzer", "Offen vor dem Bauen". */
const TAIL = '(?:\\s+(?:an|bei|vor|zu|zum|zur|für|von|ist|sind|bleibt|bleiben|for|to|about|before)(?:\\s.*)?)?';

const LABELS = [
  `${LEAD}(?:offene[nrs]?\\s+)?(?:rück|nach|verständnis)?fragen?${TAIL}`,
  `${LEAD}offene?[nrs]?(?:\\s+(?:punkte?|themen|entscheidungen|stellen))?${TAIL}`,
  '(?:.*\\s)?zu\\s+klärende[nrs]?(?:\\s.*)?',
  `(?:.*\\s)?zu\\s+klären${TAIL}`,
  `${LEAD}(?:klärungsbedarf|ungeklärt(?:e[nrs]?(?:\\s+\\S+)?)?|unklar(?:heiten|e[nrs]?\\s+\\S+)?)${TAIL}`,
  `${LEAD}(?:questions?|open\\s+(?:points?|issues?|items?))${TAIL}`,
  '(?:.*\\s)?to\\s+(?:be\\s+clarified|clarify)',
].map(source => new RegExp(`^${source}$`, 'i'));

const isQuestionLabel = (label: string) => LABELS.some(pattern => pattern.test(label));

/** 📖 The bare words of a heading or label: no markup, numbering, brackets or closing punctuation. */
function bareLabel(raw: string): string {
  return raw
    .replace(/[*_`„“”"]/g, '')
    .replace(/\([^)]*\)/g, ' ')
    .replace(/^[^\p{L}]+/u, '')
    .replace(/[\s:.?!#]+$/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 📖 The label a line carries, or undefined when the line is ordinary text. */
function questionLabelOf(line: string): string | undefined {
  const heading = line.match(/^\s{0,3}#{1,6}\s+(.*)$/);
  if (heading) {
    // 📖 "Vorgehen: offene Fragen" is judged by its whole text and by the part before the colon.
    const whole = bareLabel(heading[1]!);
    const lead = bareLabel(heading[1]!.split(':')[0]!);
    return isQuestionLabel(whole) || isQuestionLabel(lead) ? whole : undefined;
  }
  const bullet = /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
  const text = line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim();
  const isBold = /^(\*\*|__)[^*_]+\1:?$/.test(text);
  const colon = text.indexOf(':');
  if (colon === -1) {
    const label = bareLabel(text);
    // 📖 Without bold or colon only a bare keyword line counts, not a short sentence.
    return (isBold || (!bullet && label.split(' ').length <= 2)) && isQuestionLabel(label) ? label : undefined;
  }
  const label = bareLabel(text.slice(0, colon));
  if (!isQuestionLabel(label)) return undefined;
  const rest = text.slice(colon + 1).replace(/[*_\s]/g, '');
  // 📖 "- Offen: Liste ist aufgeklappt" describes a state; as a list item with
  // text behind it, a bare "Offen" needs a question mark to count.
  if (bullet && rest && /^offen$/i.test(label) && !rest.includes('?')) return undefined;
  return label;
}

/** 📖 Every question heading or label in the description part of a task body. */
export function findQuestionSections(body: string): string[] {
  const found: string[] = [];
  let fence: string | undefined;
  let inChecklist = false;
  for (const line of (body ?? '').split(/\r?\n/)) {
    const mark = line.match(/^\s*(`{3,}|~{3,})/)?.[1];
    if (fence) {
      if (mark && mark[0] === fence[0] && mark.length >= fence.length) fence = undefined;
      continue;
    }
    if (mark) { fence = mark; continue; }
    if (QUESTION_HEADING.test(line) || SUBTASK_HEADING.test(line)) { inChecklist = true; continue; }
    if (/^#{1,6}\s+/.test(line)) inChecklist = false;
    if (inChecklist || /^\s*>/.test(line)) continue;
    const label = questionLabelOf(line);
    if (label) found.push(label);
  }
  return found;
}

/**
 * 📖 The first question section `after` has and `before` does not. Sections
 * already in the task (written by the user or before this rule) stay allowed,
 * so an agent can still edit the rest of such a task.
 */
export function newQuestionSection(before: string, after: string): string | undefined {
  const known = findQuestionSections(before).map(label => label.toLowerCase());
  return findQuestionSections(after).find(label => {
    const at = known.indexOf(label.toLowerCase());
    if (at === -1) return true;
    known.splice(at, 1);
    return false;
  });
}
