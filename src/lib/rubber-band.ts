/**
 * @file Rubber band at the end of a horizontal scroll (t91)
 * @description Pure math for the "pull, but nothing more comes" effect at the
 * first and last column of the column strip in the open-task view:
 *  → Scrolling further at an edge does not scroll; it pulls the content a
 *    little, with growing resistance (the further you pull, the less it moves).
 *  → A spring pulls it back all the time, also while scrolling: steady
 *    pushing holds a small stretch, and as soon as the input stops (or fades
 *    out with trackpad momentum) it glides back. No timer decides the release.
 *  → The visible offset follows that stretch through a critically damped
 *    spring (position AND speed stay continuous). Pulling again while it
 *    springs back, or reversing, therefore bends the motion smoothly instead
 *    of making a corner (the second version showed the stretch directly, and
 *    every wheel step changed the speed from one frame to the next).
 *  → Afterwards the strip settles on a whole column.
 * The resistance curve is the usual one of touch interfaces:
 * offset = (1 - 1 / (pull * c / size + 1)) * size, with c = 0.55.
 *
 * @functions
 *  → rubberBandOffset: visible offset for a raw pull distance
 *  → edgePull: the part of a scroll step that pushes past an edge
 *  → springBack: the pull after `dt` seconds of spring force
 *  → nearestSnap: scroll position of the nearest whole column
 *  → followSpring: one exact step of the critically damped follower
 *
 * @exports RUBBER_BAND_C, SPRING_SECONDS, FOLLOW_OMEGA, rubberBandOffset, edgePull, springBack, nearestSnap, followSpring
 * @see src/components/useRubberBand.ts
 */

export const RUBBER_BAND_C = 0.55;
/** Time constant of the spring: after it, about 63 % of the stretch is back. */
export const SPRING_SECONDS = 0.09;
/** Stiffness of the visible follower (rad/s): settles in about 4 / omega = 0.15 s. */
export const FOLLOW_OMEGA = 26;

/** 📖 Same sign as `pull`; never reaches `size`. */
export function rubberBandOffset(pull: number, size: number, c = RUBBER_BAND_C): number {
  if (size <= 0 || pull === 0) return 0;
  const magnitude = (1 - 1 / ((Math.abs(pull) * c) / size + 1)) * size;
  return Math.sign(pull) * magnitude;
}

/**
 * 📖 `pull` so far (negative = past the left edge, positive = past the right
 * edge) plus a scroll step `delta`. Returns the new pull; 0 when the step
 * goes back into the normal scroll range (then the list scrolls normally).
 */
export function edgePull(pull: number, delta: number, scrollLeft: number, maxScroll: number): number {
  const atStart = scrollLeft <= 0.5;
  const atEnd = scrollLeft >= maxScroll - 0.5;
  if (pull < 0 || (pull === 0 && atStart && delta < 0)) return Math.min(0, pull + delta);
  if (pull > 0 || (pull === 0 && atEnd && delta > 0)) return Math.max(0, pull + delta);
  return 0;
}

/** 📖 Exponential spring back; tiny rests become exactly 0. */
export function springBack(pull: number, dt: number, tau = SPRING_SECONDS): number {
  if (dt <= 0) return pull;
  const next = pull * Math.exp(-dt / tau);
  return Math.abs(next) < 0.5 ? 0 : next;
}

/** 📖 Nearest multiple of the column width, inside [0, maxScroll]. */
export function nearestSnap(scrollLeft: number, width: number, maxScroll: number): number {
  if (width <= 0) return scrollLeft;
  return Math.max(0, Math.min(maxScroll, Math.round(scrollLeft / width) * width));
}

/**
 * 📖 Exact step of a critically damped spring from (x, v) towards `target`
 * over `dt` seconds: e(t) = (e0 + (v0 + w e0) t) e^(-w t). No overshoot, and
 * x and v never jump, whatever the target does.
 */
export function followSpring(x: number, v: number, target: number, dt: number, omega = FOLLOW_OMEGA): { x: number; v: number } {
  if (dt <= 0) return { x, v };
  const e0 = x - target;
  const b = v + omega * e0;
  const decay = Math.exp(-omega * dt);
  return {
    x: target + (e0 + b * dt) * decay,
    v: (v - omega * b * dt) * decay,
  };
}
