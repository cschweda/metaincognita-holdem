/**
 * Rough heads-up equity of a hand against a range, by rank alone.
 *
 * Both the coach (should the hero call this shove?) and the bots (should a
 * bot call the hero's?) need the same answer: is a call for all the chips
 * worth its price against the hands that shove this much? Neither can run a
 * simulation per decision, and neither needs to: a hand's percentile among
 * all starting hands (ranges.ts handPercentile) and the width of the other
 * player's range place the equity within a few points, which is as well as
 * the range itself is known.
 */

/** Linear interpolation through points sorted by x; flat beyond both ends. */
export function lerpPoints(pts: readonly (readonly [number, number])[], x: number): number {
  if (x <= pts[0]![0]) return pts[0]![1]
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i]!
    if (x <= x1) {
      const [x0, y0] = pts[i - 1]!
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    }
  }
  return pts[pts.length - 1]![1]
}

/** Share of hands a player shoves, by the size of the shove in big blinds: the smaller, the wider. */
export const SHOVE_RANGE = [[1.5, 1], [3, 0.6], [6, 0.4], [9, 0.3], [12, 0.2], [18, 0.13], [25, 0.09]] as const

/**
 * Equity by where the hand sits against the other player's range: 0 is the
 * top of their range, 1 its last hand, 2 as far outside it again. Read off
 * heads-up equities of hands against ranges; flat at both ends on purpose
 * (aces are better than 75%, but nobody folds them).
 */
const EQUITY_BY_RANK = [[0, 75], [0.25, 60], [0.5, 52], [1, 42], [2, 36], [4, 32]] as const

/**
 * Equity (0 to 100) of a hand at percentile `p` against a range of the best
 * `width` share of hands. Continuous in both, so there is no stack, price
 * or hand at which the answer jumps.
 */
export function equityVsRangeWidth(p: number, width: number): number {
  return lerpPoints(EQUITY_BY_RANK, p / Math.max(width, 0.01))
}

/**
 * The share of hands with at least `target` equity (0 to 100) against a
 * range of that width: the calling range for a price. 0 when no hand has it.
 */
export function rangeBeating(target: number, width: number): number {
  const w = Math.max(width, 0.01)
  if (target > EQUITY_BY_RANK[0][1]) return 0
  const last = EQUITY_BY_RANK[EQUITY_BY_RANK.length - 1]!
  if (target <= last[1]) return 1
  for (let i = 1; i < EQUITY_BY_RANK.length; i++) {
    const [r1, e1] = EQUITY_BY_RANK[i]!
    if (target >= e1) {
      const [r0, e0] = EQUITY_BY_RANK[i - 1]!
      const r = r0 + (r1 - r0) * (e0 - target) / (e0 - e1)
      return Math.min(1, r * w)
    }
  }
  return 1
}
