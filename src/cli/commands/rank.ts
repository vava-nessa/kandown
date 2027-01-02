/**
 * @file kandown rank
 * @description `kandown rank init`: one-time switch to the global rank
 * (Jira-style "Rank" by position, src/lib/rank.ts). Gives every task without
 * a rank one, in ticket-number order, after the tasks that already have one.
 * @exports cmdRank
 */

import { assignMissingRanks } from '../lib/board-reader';
import { err, info, success, ensureKandownDir } from '../lib/cli-shared';

export function cmdRank(rawArgs: string[]): void {
  const [subcommand, ...rest] = rawArgs;
  if (subcommand !== 'init') {
    err('Usage: kandown rank init');
    process.exit(1);
  }
  const { kandownDir } = ensureKandownDir(rest);
  const written = assignMissingRanks(kandownDir);
  if (written.length === 0) {
    info('Every task already has a rank.');
    return;
  }
  success(`Ranked ${written.length} task(s): ${written.join(', ')}`);
}
