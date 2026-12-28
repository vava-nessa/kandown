/**
 * @file Length, filling and colour of the budget bar of a ticket (t151)
 * @description Three things in one bar:
 *  - its length is the budget, so a big ticket has a long bar and a small one
 *    a short bar;
 *  - its filling is the used share of that budget;
 *  - the colour of the filling goes from yellow (nothing used) to the colour
 *    of the budget (all used), without steps.
 *
 * Length and colour of a budget are logarithmic and run through three points
 * the user has set: 2 € = 20 % yellow, 100 € = 85 % violet, 500 € = 100 % red.
 * No single logarithm meets all three, so each stretch between two points has
 * its own. Smaller and larger budgets keep the first or last size.
 *
 * @functions
 *  → costBar: length, filling and colour for used € and budget
 * @exports CostBar, costBar
 */

export interface CostBar {
  /** Length of the bar in percent of the room it has. */
  length: number;
  /** Filled part of the bar in percent, at most 100. */
  filled: number;
  /** CSS colour of the filling, "rgb(r, g, b)". */
  color: string;
}

const YELLOW = [250, 204, 21] as const;
const POINTS = [
  { eur: 2, percent: 20, rgb: YELLOW },
  { eur: 100, percent: 85, rgb: [124, 58, 237] },
  { eur: 500, percent: 100, rgb: [220, 38, 38] },
] as const;

const mix = (a: number, b: number, share: number) => a + (b - a) * share;

export function costBar(used: number, budget: number): CostBar {
  const amount = Math.min(Math.max(budget, POINTS[0].eur), POINTS[2].eur);
  const [from, to] = amount <= POINTS[1].eur ? [POINTS[0], POINTS[1]] : [POINTS[1], POINTS[2]];
  const share = Math.log(amount / from.eur) / Math.log(to.eur / from.eur);
  const usedShare = Math.min(Math.max(used / budget, 0), 1);
  const color = YELLOW.map((yellow, i) => Math.round(mix(yellow, mix(from.rgb[i]!, to.rgb[i]!, share), usedShare)));
  return {
    length: mix(from.percent, to.percent, share),
    filled: usedShare * 100,
    color: `rgb(${color.join(', ')})`,
  };
}
