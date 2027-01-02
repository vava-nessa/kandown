/**
 * @file Several Elements on one task (t96)
 * @description A task may carry several Elements. In the file one Element
 * stays a plain value (`element: Kandown`), several are a list
 * (`element: [Kandown, Player]`), so older tasks and tools keep working.
 * No Element appears twice; `Kandown` and `kandown` count as the same one
 * (the first spelling stays).
 *
 * Picker rules (answers of the user in t96):
 *  - a plain click (or Enter) on an Element that the task already has removes it,
 *  - a plain click on another Element replaces the chip the list was opened
 *    from, or adds it when the list was opened with "+ Element",
 *  - Ctrl/⌘ held with click or Enter adds or removes the Element and the list
 *    stays open (several at once).
 *
 * @functions
 *  → taskElements   — frontmatter value (string or list) → clean list
 *  → elementsValue  — list → frontmatter value (nothing, one string, or a list)
 *  → hasElement     — is the Element on the list (case ignored)
 *  → toggleElement  — add at the end or remove
 *  → pickElement    — plain click rule (remove / replace / add)
 *
 * @exports taskElements, elementsValue, hasElement, toggleElement, pickElement
 */

const keyOf = (value: string) => value.trim().toLowerCase();

/** 📖 String or list from the frontmatter → trimmed list without empties and doubles. */
export function taskElements(value: unknown): string[] {
  const raw = typeof value === 'string' ? [value] : Array.isArray(value) ? value : [];
  const out: string[] = [];
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const label = entry.trim();
    if (label && !hasElement(out, label)) out.push(label);
  }
  return out;
}

/** 📖 What goes back into the frontmatter: undefined (field dropped), one string, or a list. */
export function elementsValue(list: string[]): string | string[] | undefined {
  const clean = taskElements(list);
  if (clean.length === 0) return undefined;
  if (clean.length === 1) return clean[0];
  return clean;
}

export function hasElement(list: string[], value: string): boolean {
  const key = keyOf(value);
  return list.some(entry => keyOf(entry) === key);
}

/** 📖 Ctrl/⌘: add at the end, or remove when it is already there. */
export function toggleElement(list: string[], value: string): string[] {
  const label = value.trim();
  if (!label) return list;
  if (hasElement(list, label)) return list.filter(entry => keyOf(entry) !== keyOf(label));
  return [...list, label];
}

/**
 * 📖 Plain click. `target` is the chip the list was opened from (null = "+ Element").
 * Already on the task → removed. Otherwise it replaces the target chip in its
 * place, or is added at the end.
 */
export function pickElement(list: string[], value: string, target: string | null): string[] {
  const label = value.trim();
  if (!label) return list;
  if (hasElement(list, label)) return list.filter(entry => keyOf(entry) !== keyOf(label));
  if (target !== null && hasElement(list, target)) {
    return list.map(entry => (keyOf(entry) === keyOf(target) ? label : entry));
  }
  return [...list, label];
}
