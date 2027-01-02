/**
 * @file General € limit per ticket in the browser (t126)
 * @description The limit of tickets without an own one is in ki.json, which
 * the browser cannot read: the daemon tells it (GET /api/ki/limit). Loaded
 * once per project and page, when the first card needs it. Without a daemon
 * that knows the route the script's default counts.
 *
 * @functions
 *  → useGeneralEurLimit: store with the amount
 *  → loadGeneralEurLimit: loads it once per project
 * @exports useGeneralEurLimit, loadGeneralEurLimit
 */

import { create } from 'zustand';
import { fetchGeneralEurLimit, getServerRoot } from './filesystem';
import { DEFAULT_EUR_LIMIT } from './ki-limit';

export const useGeneralEurLimit = create<{ eur: number }>(() => ({ eur: DEFAULT_EUR_LIMIT }));

let loadedFor: string | null = null;

export async function loadGeneralEurLimit(): Promise<void> {
  const root = getServerRoot();
  if (!root || loadedFor === root) return;
  loadedFor = root;
  const eur = await fetchGeneralEurLimit().catch(() => undefined);
  // 📖 The project may have changed while the answer was on its way.
  if (loadedFor === root) useGeneralEurLimit.setState({ eur: eur ?? DEFAULT_EUR_LIMIT });
}
