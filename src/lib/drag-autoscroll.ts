/**
 * @file Column auto-scroll while dragging a task (t91)
 * @description Pure math for scrolling a column list while a task is dragged
 * near its top or bottom edge:
 *  → Active zone: the top and the bottom 15 % of the list's visible height.
 *  → Speed inside a zone grows linearly from 1 task height per second at the
 *    inner limit (towards the middle) to 10 task heights per second at the
 *    outer edge. Up in the top zone, down in the bottom zone.
 *  → Under the list (the column's "+ Add task" row) the bottom edge speed
 *    continues, so the list keeps scrolling while the pointer is there.
 *  → The applied speed follows the target through a first-order low-pass
 *    filter with a time constant of 1/3 s, so it starts and stops smoothly.
 *
 * @functions
 *  → autoScrollTarget: target speed in px/s (negative = up) for a pointer y
 *  → lowPass: one filter step towards the target
 *
 * @exports EDGE_ZONE, MIN_TASKS_PER_SECOND, MAX_TASKS_PER_SECOND, FILTER_SECONDS, autoScrollTarget, lowPass
 * @see src/components/useDragAutoScroll.ts
 */

export const EDGE_ZONE = 0.15;
export const MIN_TASKS_PER_SECOND = 1;
export const MAX_TASKS_PER_SECOND = 10;
export const FILTER_SECONDS = 1 / 3;

/**
 * 📖 `top` / `bottom`: the list's visible edges (client coordinates).
 * `below`: lower end of the area under the list that still counts as the
 * bottom edge (the column's "+ Add task" row); there the speed is the
 * maximum. Above the list, or further down, the speed is 0.
 */
export function autoScrollTarget(y: number, top: number, bottom: number, taskHeight: number, below = bottom): number {
  const height = bottom - top;
  if (height <= 0 || y < top) return 0;
  if (y > bottom) return y <= below ? MAX_TASKS_PER_SECOND * taskHeight : 0;
  const zone = height * EDGE_ZONE;
  const speedAt = (depth: number) => {
    // depth: 0 at the inner limit, 1 at the outer edge
    const tasksPerSecond = MIN_TASKS_PER_SECOND + (MAX_TASKS_PER_SECOND - MIN_TASKS_PER_SECOND) * depth;
    return tasksPerSecond * taskHeight;
  };
  if (y <= top + zone) return -speedAt((top + zone - y) / zone);
  if (y >= bottom - zone) return speedAt((y - (bottom - zone)) / zone);
  return 0;
}

/** 📖 Exact first-order low-pass step for `dt` seconds. */
export function lowPass(current: number, target: number, dt: number, tau = FILTER_SECONDS): number {
  if (dt <= 0) return current;
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}
