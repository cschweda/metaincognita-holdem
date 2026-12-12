/**
 * Leak gate (Round 15): the shove lines that beat the bots away from the
 * eight-handed, equal-stack table must lose to sound play at the tables
 * where they won. See scripts/leak-probe.ts for the cells and the story.
 *
 * Before the fixes these cells read +27 to +155 bb/100 over the baseline;
 * after, −15 to −600. The sample here is small (2 seeds x 3,000 hands) and
 * the bound is zero: a cell that drifts back above the baseline fails long
 * before it is a leak again. The small-bet and river-shove cells are within
 * a few bb/100 of zero and need 16 seeds to read: `yarn probe:leaks`.
 */
import { describe, it, expect } from 'vitest'
import { CELLS, LINES, runCell } from '../scripts/leak-probe'

const GATED = [
  'open-jam 8-handed bots 30bb hero 200bb',   // the hero covers shorter bots
  'open-jam 6-handed bots 30bb hero 100bb',
  '3bet-jam 8-handed bots 30bb',              // a full table between the depths the other gates play
  'open-jam 2-handed bots 30bb',              // heads-up
  'open-jam 3-handed bots 50bb',
  'jam-late 3-handed bots 8bb',               // push/fold, short-handed
  'open-jam 6-handed bots 100bb hero 5bb',    // a short hero among deep stacks
]

describe('leak probe', () => {
  it('every cell names a line that exists, and the gated cells exist', () => {
    for (const c of CELLS) expect(LINES[c.line], c.name).toBeTypeOf('function')
    for (const name of GATED) expect(CELLS.some(c => c.name === name), name).toBe(true)
  })
  for (const name of GATED) {
    it(`${name}: loses to sound play`, () => {
      const r = runCell(CELLS.find(c => c.name === name)!, 3000, [1001, 2001])
      expect(r.delta, `line ${r.line.toFixed(1)}, baseline ${r.base.toFixed(1)} bb/100`).toBeLessThan(0)
    }, 600_000)
  }
})
