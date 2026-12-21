/**
 * Studied play: the higher career stakes play closer to the coach.
 * See app/utils/studiedPlay.ts and scripts/career-probe.ts.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { decideBotAction, type BotProfile, type DecisionContext } from '../app/utils/botDecision'
import { studiedAction } from '../app/utils/studiedPlay'
import { mulberry32 } from '../app/utils/rng'
import { runTier } from '../scripts/career-probe'
import type { Card } from '../app/utils/cards'
import config from '../holdem.config'

const profile: BotProfile = { vpip: 0.25, pfr: 0.2, aggression: 1.2, bluffFreq: 0.14, creativeFreq: 0.05, threeBetFreq: 0.08, fourBetFreq: 0.04, fiveBetFreq: 0.01 }
const suits = ['hearts', 'diamonds', 'clubs', 'spades'] as const
function cards(rng: () => number, n: number): Card[] {
  const out: Card[] = []
  while (out.length < n) {
    const c = { rank: 2 + Math.floor(rng() * 13), suit: suits[Math.floor(rng() * 4)]! }
    if (!out.some(x => x.rank === c.rank && x.suit === c.suit)) out.push(c)
  }
  return out
}
/** A random but coherent spot at the given big blind. */
function spot(seed: number, bb: number): DecisionContext & { runout: Card[] } {
  const rng = mulberry32(seed)
  const c = cards(rng, 7)
  const street = (['preflop', 'flop', 'turn', 'river'] as const)[Math.floor(rng() * 4)]!
  const shown = { preflop: 0, flop: 3, turn: 4, river: 5 }[street]
  const faced = rng() < 0.6 || street === 'preflop'
  const currentBet = faced ? bb * (1 + Math.floor(rng() * 12)) : 0
  const playerBet = faced && rng() < 0.3 ? Math.min(bb, currentBet) : 0
  return {
    street, bb, currentBet, playerBet, toCall: currentBet - playerBet, pot: currentBet + playerBet + bb * (2 + Math.floor(rng() * 20)),
    chips: bb * (1 + Math.floor(rng() * 120)), numActivePlayers: 2 + Math.floor(rng() * 4), raiseLevel: street === 'preflop' ? (currentBet > bb ? 1 : 0) : 0,
    position: ['UTG', 'CO', 'BTN', 'SB', 'BB'][Math.floor(rng() * 5)], holeCards: [c[0]!, c[1]!],
    community: shown ? c.slice(2, 2 + shown) : undefined, preflopCallers: 1, tablePlayers: 6, runout: c.slice(2),
  }
}

describe('studied play', () => {
  it('is off when the share is absent or zero: same decision, same random stream', () => {
    for (let s = 1; s <= 400; s++) {
      const { runout: _r, ...ctx } = spot(s, 2)
      const a = mulberry32(s)
      const b = mulberry32(s)
      expect(decideBotAction(profile, { ...ctx, rng: a, studiedShare: 0 }, 0.95)).toEqual(decideBotAction(profile, { ...ctx, rng: b }, 0.95))
      expect(a()).toBe(b())
    }
  })

  it('never sees a card its street does not show', () => {
    for (let s = 1; s <= 300; s++) {
      const { runout, ...ctx } = spot(s, 2)
      const act = (community: Card[] | undefined) => decideBotAction(profile, { ...ctx, community, rng: mulberry32(s), studiedShare: 1 }, 1)
      expect(act(runout), `seed ${s} ${ctx.street}`).toEqual(act(ctx.community))
    }
  })

  it('makes legal plays in the table\'s own chips at every stake', () => {
    for (const { bb } of config.stakes) {
      for (let s = 1; s <= 150; s++) {
        const { runout: _r, ...ctx } = spot(s, bb)
        const a = decideBotAction(profile, { ...ctx, rng: mulberry32(s), studiedShare: 1 }, 1)
        if (ctx.toCall <= 0) expect(a.type).not.toBe('fold')
        if (a.type === 'check') expect(ctx.toCall).toBeLessThanOrEqual(0)
        if (a.type === 'raise') {
          expect(a.amount!).toBeGreaterThan(Math.min(ctx.currentBet, ctx.chips + ctx.playerBet) - 1e-9)
          expect(a.amount!).toBeLessThanOrEqual(ctx.chips + ctx.playerBet + 1e-9)
        }
      }
    }
  })

  it('plays aces and folds seven-deuce to a raise', () => {
    const base: DecisionContext = { street: 'preflop', toCall: 6, pot: 9, currentBet: 6, playerBet: 0, chips: 200, bb: 2, numActivePlayers: 3, raiseLevel: 1, position: 'BTN', preflopCallers: 0, tablePlayers: 6 }
    expect(studiedAction({ ...base, holeCards: [{ rank: 14, suit: 'spades' }, { rank: 14, suit: 'hearts' }] })?.type).toBe('raise')
    expect(studiedAction({ ...base, holeCards: [{ rank: 7, suit: 'spades' }, { rank: 2, suit: 'hearts' }] })?.type).toBe('fold')
    expect(studiedAction(base)).toBeNull()
  })
})

describe('the career ladder', () => {
  it('every tier has a share, none below the tier under it, none at the start', () => {
    const tiers = Object.keys(config.career.tiers).map(Number)
    for (const t of tiers) expect(config.career.studied[t], `tier ${t}`).toBeTypeOf('number')
    for (const t of tiers.slice(1)) expect(config.career.studied[t]!).toBeGreaterThanOrEqual(config.career.studied[t - 1]!)
    expect(config.career.studied[1]).toBe(0)
  })

  it('only a career table studies: practice tables pass zero', () => {
    const page = readFileSync('app/pages/index.vue', 'utf8')
    expect(page).toMatch(/studiedShare: careerMode\.value \? .*: 0,/)
  })

  it('studied play makes the top table harder for a solid player', () => {
    // 48,000 hands each way: the difference (about -19 bb/100) has a standard
    // error of about 9. 20,000 hands could not see it.
    const seeds = Array.from({ length: 12 }, (_, i) => 1001 + i)
    const mean = (share?: number) => seeds.reduce((a, s) => a + runTier(6, 'solid', 4000, s, share), 0) / seeds.length
    expect(mean()).toBeLessThan(mean(0))
  }, 600_000)
})
