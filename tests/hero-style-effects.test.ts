/**
 * What a bot does with a read of the hero's style (botDecision.ts,
 * strategy.heroStyle). The read may only move decisions that answer a bet or
 * raise the hero made, only in the direction the read points, and only as
 * far as the configured weight. No read, a neutral read, a read the bot has
 * not earned, or a bet somebody else made must leave every decision
 * byte-identical.
 */
import { describe, it, expect } from 'vitest'
import { decideBotAction } from '../app/utils/botDecision'
import type { DecisionContext, BotProfile, HeroProfile, BotAction } from '../app/utils/botDecision'
import type { HeroStyleRead } from '../app/utils/heroStyle'
import { mulberry32 } from '../app/utils/rng'
import type { Card } from '../app/utils/cards'
import config from '../holdem.config'

const HS = config.strategy.heroStyle
const N = 8000
const SUITS: Card['suit'][] = ['spades', 'hearts', 'diamonds', 'clubs']
const c = (rank: number, suit: Card['suit']): Card => ({ rank, suit })
const profile: BotProfile = { vpip: 0.25, pfr: 0.2, aggression: 1.1, bluffFreq: 0.14, creativeFreq: 0.06, threeBetFreq: 0.08, fourBetFreq: 0.04 }

const read = (r: Partial<HeroStyleRead>): HeroStyleRead =>
  ({ looseness: 0, reraiseLean: 0, betLean: 0, stealLean: 0, vpip: null, threeBetRate: null, postflopAggression: null, shownWeakShare: null, stealRate: null, ...r })
const hero = (style: HeroStyleRead | undefined, extra: Partial<HeroProfile> = {}): HeroProfile =>
  ({ vpip: 0, foldTo3Bet: 0, foldToCbet: 0, aggression: 1, handsTracked: 0, style, ...extra })

/** Two different cards for the bot, from the seed. */
function dealt(seed: number): [Card, Card] {
  const r = mulberry32(seed * 7919 + 13)
  const a = Math.floor(r() * 52)
  let b = Math.floor(r() * 51)
  if (b >= a) b++
  const card = (i: number) => c(2 + (i % 13), SUITS[Math.floor(i / 13)]!)
  return [card(a), card(b)]
}

type Make = (i: number, facingHeroBet: boolean | undefined) => DecisionContext

// Facing a 2.5bb open, on the button, 100bb deep
const vsOpen: Make = (i, facingHeroBet) => ({
  street: 'preflop', toCall: 5, pot: 8, currentBet: 5, playerBet: 0, chips: 200, bb: 2,
  numActivePlayers: 6, raiseLevel: 1, position: 'BTN', holeCards: dealt(i), rng: mulberry32(1000 + i), facingHeroBet,
})
// Opened to 5, facing a 3-bet to 16
const vs3Bet: Make = (i, facingHeroBet) => ({
  street: 'preflop', toCall: 11, pot: 24, currentBet: 16, playerBet: 5, chips: 195, bb: 2,
  numActivePlayers: 3, raiseLevel: 2, position: 'CO', holeCards: dealt(i), rng: mulberry32(5000 + i), facingHeroBet,
})
// River, second pair, facing a half-pot bet
const riverSecondPair: Make = (i, facingHeroBet) => ({
  street: 'river', toCall: 20, pot: 60, currentBet: 20, playerBet: 0, chips: 180, bb: 2,
  numActivePlayers: 2, raiseLevel: 0, position: 'BTN',
  holeCards: [c(9, 'spades'), c(8, 'diamonds')],
  community: [c(13, 'hearts'), c(9, 'clubs'), c(4, 'diamonds'), c(2, 'spades'), c(6, 'clubs')],
  wasPreflopRaiser: false, preflopCallers: 1, rng: mulberry32(9000 + i), facingHeroBet,
})
// Turn, top pair, facing a two-thirds-pot bet
const turnTopPair: Make = (i, facingHeroBet) => ({
  street: 'turn', toCall: 28, pot: 70, currentBet: 28, playerBet: 0, chips: 170, bb: 2,
  numActivePlayers: 2, raiseLevel: 0, position: 'BTN',
  holeCards: [c(13, 'spades'), c(10, 'diamonds')],
  community: [c(13, 'hearts'), c(9, 'clubs'), c(4, 'diamonds'), c(2, 'spades')],
  wasPreflopRaiser: false, preflopCallers: 1, rng: mulberry32(13000 + i), facingHeroBet,
})
// River, a set, facing a pot-size bet
const riverSet: Make = (i, facingHeroBet) => ({
  street: 'river', toCall: 40, pot: 80, currentBet: 40, playerBet: 0, chips: 160, bb: 2,
  numActivePlayers: 2, raiseLevel: 0, position: 'BTN',
  holeCards: [c(9, 'spades'), c(9, 'diamonds')],
  community: [c(13, 'hearts'), c(9, 'clubs'), c(4, 'diamonds'), c(2, 'spades'), c(6, 'clubs')],
  wasPreflopRaiser: false, preflopCallers: 1, rng: mulberry32(17000 + i), facingHeroBet,
})
// Checked to on the flop with air: the bot's own bet, not an answer to the hero
const flopUnbet: Make = (i, facingHeroBet) => ({
  street: 'flop', toCall: 0, pot: 20, currentBet: 0, playerBet: 0, chips: 190, bb: 2,
  numActivePlayers: 2, raiseLevel: 0, position: 'BTN', holeCards: dealt(i),
  community: [c(13, 'hearts'), c(9, 'clubs'), c(4, 'diamonds')],
  wasPreflopRaiser: true, preflopCallers: 1, rng: mulberry32(21000 + i), facingHeroBet,
})
const SPOTS: Record<string, Make> = { vsOpen, vs3Bet, riverSecondPair, turnTopPair, riverSet, flopUnbet }

/** `facing`: is the bet the hero's? 'absent' leaves the field off, as a caller that does not say would. */
const actions = (make: Make, h: HeroProfile | undefined, facing: boolean | 'absent' = true, n = N): BotAction[] =>
  Array.from({ length: n }, (_, i) => decideBotAction(profile, make(i, facing === 'absent' ? undefined : facing), 1, h))
const continueRate = (as: BotAction[]) => as.filter(a => a.type !== 'fold').length / as.length

const TIGHT = read({ looseness: -1, reraiseLean: -1, betLean: -1 })
const LOOSE = read({ looseness: 1, reraiseLean: 1, betLean: 1 })

describe('no read, no change', () => {
  for (const [name, make] of Object.entries(SPOTS)) {
    it(`${name}: a neutral read is byte-identical to no hero profile`, () => {
      expect(actions(make, hero(read({})), true, 2000)).toEqual(actions(make, undefined, true, 2000))
    })
    it(`${name}: a full read changes nothing when the bet is not the hero's`, () => {
      const none = actions(make, undefined, false, 2000)
      for (const style of [TIGHT, LOOSE]) {
        expect(actions(make, hero(style), false, 2000)).toEqual(none)
        // facingHeroBet absent (a caller that does not say) is not the hero's bet either
        expect(actions(make, hero(style), 'absent', 2000)).toEqual(actions(make, undefined, 'absent', 2000))
      }
    })
    it(`${name}: a bot that does not know the hero yet (readStrength 0) plays them straight`, () => {
      const none = actions(make, undefined, true, 2000)
      for (const style of [TIGHT, LOOSE]) expect(actions(make, hero(style, { readStrength: 0 }), true, 2000)).toEqual(none)
    })
  }

  it('the bot\'s own bet when checked to is never moved by the style read', () => {
    const none = actions(flopUnbet, undefined, true, 3000)
    expect(actions(flopUnbet, hero(TIGHT), true, 3000)).toEqual(none)
    expect(actions(flopUnbet, hero(LOOSE), true, 3000)).toEqual(none)
  })
})

/** A side with weight 0 is switched off and must change nothing; otherwise it moves the rate the right way, within its weight. */
function expectSide(name: string, make: Make, style: HeroStyleRead, weight: number, sign: -1 | 1, slack = 0.08) {
  const base = continueRate(actions(make, undefined))
  const got = continueRate(actions(make, hero(style)))
  if (weight === 0) {
    expect(got, `${name}: weight 0 must be inert`).toBe(base)
    return
  }
  const ratio = got / base
  if (sign < 0) {
    expect(ratio, `${name}: a tight read must lower the continue rate (${base.toFixed(3)} -> ${got.toFixed(3)})`).toBeLessThan(1)
    expect(ratio, `${name}: and by no more than its weight`).toBeGreaterThan(1 - weight - slack)
  }
  else {
    expect(ratio, `${name}: a loose read must raise the continue rate (${base.toFixed(3)} -> ${got.toFixed(3)})`).toBeGreaterThan(1)
    expect(ratio, `${name}: and by no more than its weight`).toBeLessThan(1 + weight + slack)
  }
}

describe('the hero\'s raise before the flop', () => {
  it('a tight hero\'s open is defended with fewer hands', () => {
    expectSide('open/tight', vsOpen, read({ looseness: -1 }), HS.preflopOpenTight, -1)
  })
  it('a loose hero\'s open is defended with more', () => {
    expectSide('open/loose', vsOpen, read({ looseness: 1 }), HS.preflopOpenLoose, 1)
  })
  it('a 3-bet from a hero who rarely 3-bets is continued against less', () => {
    expectSide('3bet/tight', vs3Bet, read({ looseness: -1, reraiseLean: -1 }), HS.preflopReraiseTight, -1, 0.15)
  })
  it('a 3-bet from a hero who 3-bets constantly is continued against more', () => {
    expectSide('3bet/loose', vs3Bet, read({ looseness: 1, reraiseLean: 1 }), HS.preflopReraiseLoose, 1, 0.15)
  })
  it('the 3-bet rate carries most of the read on a 3-bet; hands played carries all of it on an open', () => {
    const base = actions(vsOpen, undefined, true, 3000)
    // reraiseLean alone does nothing to an open
    expect(actions(vsOpen, hero(read({ reraiseLean: -1 })), true, 3000)).toEqual(base)
    expect(actions(vsOpen, hero(read({ betLean: -1 })), true, 3000)).toEqual(base)
  })
  it('half a read moves the defence less than a full one', () => {
    if (HS.preflopOpenTight === 0) return
    const base = continueRate(actions(vsOpen, undefined))
    const half = continueRate(actions(vsOpen, hero(read({ looseness: -0.5 }))))
    const full = continueRate(actions(vsOpen, hero(read({ looseness: -1 }))))
    expect(half).toBeLessThan(base)
    expect(full).toBeLessThan(half)
  })
  it('familiarity scales the read: a bot that half knows the hero moves half as far', () => {
    if (HS.preflopOpenTight === 0) return
    const halfKnown = actions(vsOpen, hero(read({ looseness: -1 }), { readStrength: 0.5 }), true, 3000)
    const halfRead = actions(vsOpen, hero(read({ looseness: -0.5 })), true, 3000)
    expect(halfKnown).toEqual(halfRead)
  })
  it('aces and kings continue against any hero', () => {
    for (const style of [TIGHT, LOOSE]) {
      for (const hole of [[c(14, 'spades'), c(14, 'hearts')], [c(13, 'spades'), c(13, 'hearts')]] as [Card, Card][]) {
        for (const make of [vsOpen, vs3Bet]) {
          for (let i = 0; i < 300; i++) {
            const a = decideBotAction(profile, { ...make(i, true), holeCards: hole }, 1, hero(style))
            expect(a.type).not.toBe('fold')
          }
        }
      }
    }
  })
})

describe('the hero\'s bet after the flop', () => {
  it('second pair on the river calls a tight hero less', () => {
    expectSide('river/tight', riverSecondPair, read({ betLean: -1 }), HS.postflopCallTight, -1)
  })
  it('second pair on the river calls a loose hero more', () => {
    expectSide('river/loose', riverSecondPair, read({ betLean: 1 }), HS.postflopCallLoose, 1)
  })
  it('top pair on the turn calls a tight hero less and a loose hero more', () => {
    expectSide('turn/tight', turnTopPair, read({ betLean: -1 }), HS.postflopCallTight, -1)
    expectSide('turn/loose', turnTopPair, read({ betLean: 1 }), HS.postflopCallLoose, 1)
  })
  it('hands played counts toward the read of a bet, at its configured share', () => {
    if (HS.postflopCallTight === 0 || HS.betFromLooseness === 0) return
    const base = continueRate(actions(riverSecondPair, undefined))
    const fromLooseness = continueRate(actions(riverSecondPair, hero(read({ looseness: -1 }))))
    const fromBets = continueRate(actions(riverSecondPair, hero(read({ betLean: -1 }))))
    expect(fromLooseness).toBeLessThan(base)
    expect(fromBets).toBeLessThanOrEqual(fromLooseness)
  })
  it('a set never folds to a pot-size bet, whoever made it', () => {
    for (const style of [undefined, TIGHT, LOOSE]) {
      expect(continueRate(actions(riverSet, style ? hero(style) : undefined, true, 3000))).toBe(1)
    }
  })
  it('the read stays inside each rule\'s own floor and ceiling', () => {
    // The weak-hand river rule is clamped to river.weakMin..weakMax whatever multiplies it
    const R = config.strategy.river
    for (const style of [TIGHT, LOOSE]) {
      const rate = continueRate(actions(riverSecondPair, hero(style)))
      expect(rate).toBeGreaterThan(R.weakMin - 0.03)
      expect(rate).toBeLessThan(R.weakMax + 0.03)
    }
  })
})

describe('the configured weights are bounded', () => {
  it('no weight moves a range or a continue rate by more than a third', () => {
    for (const k of ['preflopOpenTight', 'preflopOpenLoose', 'preflopReraiseTight', 'preflopReraiseLoose', 'postflopCallTight', 'postflopCallLoose'] as const) {
      expect(HS[k]).toBeGreaterThanOrEqual(0)
      expect(HS[k]).toBeLessThanOrEqual(0.34)
    }
    expect(HS.reraiseFromThreeBet).toBeGreaterThanOrEqual(0)
    expect(HS.reraiseFromThreeBet).toBeLessThanOrEqual(1)
    expect(HS.betFromLooseness).toBeGreaterThanOrEqual(0)
    expect(HS.betFromLooseness).toBeLessThanOrEqual(1)
  })
  it('each band is ordered, and the short horizon is shorter than the long one', () => {
    for (const b of [HS.vpip, HS.threeBet, HS.postflopAgg, HS.shownWeak]) {
      expect(b.tightFull).toBeLessThan(b.tight)
      expect(b.tight).toBeLessThan(b.loose)
      expect(b.loose).toBeLessThan(b.looseFull)
    }
    expect(HS.fastHalfLifeHands).toBeLessThan(HS.halfLifeHands)
    expect(HS.fastSampleShare).toBeGreaterThan(0)
    expect(HS.fastSampleShare).toBeLessThanOrEqual(1)
  })
})

describe('a short-stacked bot reads the hero too (under pushFoldBB it only shoves or folds)', () => {
  // 10bb behind, facing a 2.5bb open
  const shortVsOpen: Make = (i, facingHeroBet) => ({
    street: 'preflop', toCall: 5, pot: 8, currentBet: 5, playerBet: 0, chips: 20, bb: 2,
    numActivePlayers: 6, raiseLevel: 1, position: 'BTN', holeCards: dealt(i), rng: mulberry32(31000 + i), facingHeroBet,
  })
  const shoveRate = (as: BotAction[]) => as.filter(a => a.type === 'raise').length / as.length

  it('the spot is push/fold: nothing is called', () => {
    expect(config.strategy.preflop.pushFoldBB).toBeGreaterThan(10)
    expect(actions(shortVsOpen, undefined).every(a => a.type === 'raise' || a.type === 'fold')).toBe(true)
  })
  it('no read, a neutral read, or another player\'s raise: identical', () => {
    const none = actions(shortVsOpen, undefined, true, 3000)
    expect(actions(shortVsOpen, hero(read({})), true, 3000)).toEqual(none)
    expect(actions(shortVsOpen, hero(TIGHT), false, 3000)).toEqual(actions(shortVsOpen, undefined, false, 3000))
    expect(actions(shortVsOpen, hero(LOOSE), 'absent', 3000)).toEqual(actions(shortVsOpen, undefined, 'absent', 3000))
  })
  it('a tight hero\'s raise is shoved over with fewer hands, a loose hero\'s with more, each within its weight', () => {
    const base = shoveRate(actions(shortVsOpen, undefined))
    const tight = shoveRate(actions(shortVsOpen, hero(read({ looseness: -1 }))))
    const loose = shoveRate(actions(shortVsOpen, hero(read({ looseness: 1 }))))
    expect(tight).toBeLessThan(base)
    expect(tight / base).toBeGreaterThan(1 - HS.preflopOpenTight - 0.08)
    expect(loose).toBeGreaterThan(base)
    expect(loose / base).toBeLessThan(1 + HS.preflopOpenLoose + 0.08)
  })
  it('aces are shoved whatever the read', () => {
    const aces: Make = (i, f) => ({ ...shortVsOpen(i, f), holeCards: [c(14, 'spades'), c(14, 'hearts')] })
    expect(actions(aces, hero(TIGHT), true, 500).every(a => a.type === 'raise')).toBe(true)
  })
})
