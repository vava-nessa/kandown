/**
 * @file Choosing a Category or Element value in the open task
 * @description Clicking "+ Category" / "+ Element" (or the current value)
 * opens a list: a text field on top, the existing values of the board below.
 * Typing filters the list, a click picks a value, Enter takes the typed text
 * (an existing value with the same spelling ignoring case is reused, so the
 * board does not get "BUG" and "Bug"). "Remove" clears the property.
 * Category is stored in capitals, Element as typed.
 *
 * @functions
 *  → filterPickerOptions — existing values matching the typed text
 *  → pickedValue         — the value Enter stores for the typed text
 * @exports PickerOption, filterPickerOptions, pickedValue
 */

export interface PickerOption {
  label: string;
  count: number;
}

export function filterPickerOptions(options: PickerOption[], query: string): PickerOption[] {
  const q = query.trim().toLowerCase();
  if (!q) return options;
  return options.filter(option => option.label.toLowerCase().includes(q));
}

/** 📖 '' = nothing typed (Enter then changes nothing). */
export function pickedValue(query: string, options: PickerOption[], normalize: (value: string) => string): string {
  const typed = query.trim();
  if (!typed) return '';
  const same = options.find(option => option.label.toLowerCase() === typed.toLowerCase());
  return normalize(same ? same.label : typed);
}
