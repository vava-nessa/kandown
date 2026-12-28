/**
 * @file Length and colour of the cost bar of a ticket (t151)
 * @description The bar tells at a glance whether a ticket was a big one. Its
 * scale is logarithmic and runs through three points the user has set:
 * 2 € = 20 % yellow, 100 € = 85 % violet, 500 € = 100 % red. No single
 * logarithm meets all three, so each stretch between two points has its own.
 * The colour is mixed along the same scale, without steps.
 *
 * 📖 The limit of the ticket plays no part: the same amount looks the same on
 * every ticket. Up to 2 € the bar keeps its smallest size, from 500 € its largest.
 *
 * @functions
 *  → costBar: percent and colour for an amount, null for nothing used
 * @exports CostBar, costBar
 */

export interface CostBar {
  percent: number;
  /** CSS colour, "rgb(r, g, b)". */
  color: string;
}

const POINTS = [
  { eur: 2, percent: 20, rgb: [250, 204, 21] },
  { eur: 100, percent: 85, rgb: [124, 58, 237] },
  { eur: 500, percent: 100, rgb: [220, 38, 38] },
] as const;

export function costBar(eur: number): CostBar | null {
  if (!(eur > 0)) return null;
  const amount = Math.min(Math.max(eur, POINTS[0].eur), POINTS[2].eur);
  const [from, to] = amount <= POINTS[1].eur ? [POINTS[0], POINTS[1]] : [POINTS[1], POINTS[2]];
  const share = Math.log(amount / from.eur) / Math.log(to.eur / from.eur);
  const mix = (a: number, b: number) => a + (b - a) * share;
  return {
    percent: mix(from.percent, to.percent),
    color: `rgb(${from.rgb.map((value, i) => Math.round(mix(value, to.rgb[i]!))).join(', ')})`,
  };
}
