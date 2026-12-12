/**
 * The coach gate. The exploit and composite probes measure the bots; until
 * 2026-12-12 nothing measured the coach, and a hero who did exactly what it
 * said lost about 6 bb/100 at the project's own table (a solid player makes
 * about +4 there) while every test passed. It called bets with nothing,
 * called big bets with small pairs, kept raising one pair after being raised,
 * and continued in 3-bet and 4-bet pots with hands that should fold.
 *
 * Two gates:
 *  - the coach's advice must WIN against the bots (measured about +30 bb/100
 *    over 3 x 30,000 hands; the bound leaves room for a 60,000-hand sample);
 *  - it must never raise a pair or less after being raised, and never call a
 *    second raise with less than two pair unless it holds a strong draw.
 *
 * A failure reproduces with `yarn probe:coach 15000 20260712,999,7,4242`
 * (add `tags` for the per-decision breakdown).
 */
import { describe, it, expect } from 'vitest'
import { runStrategy, type ProbeCtx } from '../scripts/exploit-probe'
import { coachDecision, runCoach } from '../scripts/coach-probe'
import { BASELINE } from '../scripts/composite-probe'
import { handStrength, detectDraws } from '../app/utils/handAnalysis'

const SEEDS = [20260712, 999, 7, 4242]
const HANDS = 15000
const MIN_MEAN_BB100 = 10

describe('a hero who follows the coach', () => {
  it(`wins against the bots (mean of ${SEEDS.length} seeds x ${HANDS} hands)`, () => {
    const runs = SEEDS.map(seed => runCoach(HANDS, seed).bb100)
    const mean = runs.reduce((a, b) => a + b, 0) / runs.length
    expect(mean, `coach made ${mean.toFixed(1)} bb/100 (per seed: ${runs.map(r => r.toFixed(1)).join(', ')})`).toBeGreaterThan(MIN_MEAN_BB100)
  }, 600_000)

  it('is deterministic for a fixed seed', () => {
    expect(runCoach(400, 7).bb100).toBe(runCoach(400, 7).bb100)
  }, 120_000)

  it('never raises a pair or less after being raised, and never calls a second raise without two pair or a strong draw', () => {
    const violations: string[] = []
    let raisedSpots = 0
    const watched = (c: ProbeCtx) => {
      const action = coachDecision(c)
      if (c.street !== 'preflop' && c.toCall > 0 && c.playerBet > 0) {
        raisedSpots++
        const strength = handStrength(c.holeCards, c.community)
        const strongDraw = c.street !== 'river' && detectDraws(c.holeCards, c.community).some(d => d.outs >= 8)
        const raisesFaced = (c.mem[`raised:${c.street}`] as number) ?? 1
        const weak = strength === 'air' || strength === 'weak-pair' || strength === 'top-pair'
        if (action.type === 'raise' && weak) violations.push(`raised with ${strength} after being raised on the ${c.street}`)
        if (action.type === 'call' && raisesFaced >= 2 && weak && !strongDraw) violations.push(`called raise #${raisesFaced} with ${strength} on the ${c.street}`)
        if (action.type === 'call' && (strength === 'air' || strength === 'weak-pair') && !strongDraw) violations.push(`called a raise with ${strength} on the ${c.street}`)
      }
      return action
    }
    runStrategy('coach-watched', watched, 6000, 20260712, 100, 1, { baselineProfile: BASELINE })
    expect(raisedSpots).toBeGreaterThan(50) // the situation actually came up
    expect(violations.slice(0, 5)).toEqual([])
  }, 300_000)
})
