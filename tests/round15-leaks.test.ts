/**
 * Round 15 (2026-12-12): the review that left the eight-handed, equal-stack
 * table every probe had been played at. Each block pins one thing it found.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { decideBotAction, livePotShare } from '../app/utils/botDecision'
import type { DecisionContext, BotProfile, HeroProfile } from '../app/utils/botDecision'
import { createHeroStyleState, noteHeroStyleAction, readHeroStyle } from '../app/utils/heroStyle'
import type { HeroStyleRead } from '../app/utils/heroStyle'
import { awardPots, chipUnitFor, roundToChip } from '../app/utils/sidePots'
import { potFractionRaiseTo } from '../app/utils/heroInput'
import { rangeBeating, equityVsRangeWidth } from '../app/utils/rangeEquity'
import { coachAdvice, type CoachContext } from '../app/utils/coach'
import { analyzeHand } from '../app/utils/handAnalysis'
import { handPercentile } from '../app/utils/ranges'
import { mulberry32 } from '../app/utils/rng'
import type { Card } from '../app/utils/cards'
import config from '../holdem.config'

const S: Record<string, Card['suit']> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }
const R: Record<string, number> = { T: 10, J: 11, Q: 12, K: 13, A: 14 }
const C = (t: string): Card => ({ rank: R[t[0]!] ?? parseInt(t[0]!, 10), suit: S[t[1]!]! })
const H = (a: string, b: string): [Card, Card] => [C(a), C(b)]
const B = (...xs: string[]) => xs.map(C)
const SUITS: Card['suit'][] = ['spades', 'hearts', 'diamonds', 'clubs']

const profile: BotProfile = { vpip: 0.25, pfr: 0.2, aggression: 1.1, bluffFreq: 0.14, creativeFreq: 0.06, threeBetFreq: 0.08, fourBetFreq: 0.04 }
const N = 3000

function dealt(seed: number): [Card, Card] {
  const r = mulberry32(seed * 7919 + 13)
  const a = Math.floor(r() * 52)
  let b = Math.floor(r() * 51)
  if (b >= a) b++
  const card = (i: number): Card => ({ rank: 2 + (i % 13), suit: SUITS[Math.floor(i / 13)]! })
  return [card(a), card(b)]
}
const read = (r: Partial<HeroStyleRead>): HeroStyleRead =>
  ({ looseness: 0, reraiseLean: 0, betLean: 0, stealLean: 0, vpip: null, threeBetRate: null, postflopAggression: null, shownWeakShare: null, stealRate: null, ...r })
const hero = (style: HeroStyleRead): HeroProfile => ({ vpip: 0, foldTo3Bet: 0, foldToCbet: 0, aggression: 1, handsTracked: 0, style })
const share = (n: number, f: (i: number) => boolean) => { let k = 0; for (let i = 0; i < n; i++) if (f(i)) k++; return k / n }

describe('1. a bet is judged by the part of it the bot can call', () => {
  it('a 100bb shove into a 15bb stack is the same decision as a 15bb shove', () => {
    for (let i = 0; i < N; i++) {
      const base = { street: 'preflop' as const, playerBet: 0, chips: 30, bb: 2, numActivePlayers: 4, raiseLevel: 1, position: 'CO', holeCards: dealt(i) }
      const covered = decideBotAction(profile, { ...base, toCall: 200, pot: 203, currentBet: 200, rng: mulberry32(i) }, 1)
      const exact = decideBotAction(profile, { ...base, toCall: 30, pot: 33, currentBet: 30, rng: mulberry32(i) }, 1)
      expect(covered, `hand ${i}`).toEqual(exact)
    }
  })
  it('after the flop too: second pair with 10bb behind calls a covering shove as it calls a 10bb one', () => {
    const ctx = (toCall: number, pot: number, i: number): DecisionContext => ({
      street: 'flop', toCall, pot, currentBet: toCall, playerBet: 0, chips: 20, bb: 2, numActivePlayers: 2,
      position: 'BB', holeCards: H('9s', '8d'), community: B('Kh', '9c', '4d'), rng: mulberry32(i), inPosition: false,
    })
    for (let i = 0; i < 500; i++) {
      expect(decideBotAction(profile, ctx(200, 240, i), 1)).toEqual(decideBotAction(profile, ctx(20, 60, i), 1))
    }
  })
})

describe('2. the hero\'s shove rate is read, and a shove is called at its price', () => {
  const cfg = config.strategy.heroStyle
  it('no rate until a few chances have been seen, then the share of them shoved', () => {
    const s = createHeroStyleState()
    for (let i = 0; i < 5; i++) noteHeroStyleAction(s, { street: 'preflop', type: 'raise', preflopRaisesBefore: 0, jam: true }, cfg)
    expect(readHeroStyle(s, cfg).openJamRate).toBeNull()
    for (let i = 0; i < 20; i++) noteHeroStyleAction(s, { street: 'preflop', type: 'raise', preflopRaisesBefore: 0, jam: true }, cfg)
    expect(readHeroStyle(s, cfg).openJamRate).toBeCloseTo(1, 5)
    expect(readHeroStyle(s, cfg).reJamRate).toBeNull() // a different spot, counted apart
  })
  it('folds and ordinary raises count as chances not taken', () => {
    const s = createHeroStyleState()
    for (let i = 0; i < 40; i++) {
      noteHeroStyleAction(s, { street: 'preflop', type: i % 10 === 0 ? 'raise' : 'fold', preflopRaisesBefore: 1, jam: i % 10 === 0 }, cfg)
    }
    const r = readHeroStyle(s, cfg).reJamRate!
    expect(r).toBeGreaterThan(0.04)
    expect(r).toBeLessThan(0.2)
  })
  it('a hero who stops shoving is forgotten within a few dozen chances', () => {
    const s = createHeroStyleState()
    for (let i = 0; i < 30; i++) noteHeroStyleAction(s, { street: 'preflop', type: 'raise', preflopRaisesBefore: 0, jam: true }, cfg)
    for (let i = 0; i < 120; i++) noteHeroStyleAction(s, { street: 'preflop', type: 'fold', preflopRaisesBefore: 0 }, cfg)
    expect(readHeroStyle(s, cfg).openJamRate!).toBeLessThan(config.strategy.preflop.jamReadFrom)
  })

  // Heads-up, 30bb each: the hero shoves the button, the big blind has 1bb in
  const facing = (i: number): DecisionContext => ({
    street: 'preflop', toCall: 58, pot: 62, currentBet: 60, playerBet: 2, chips: 58, bb: 2, numActivePlayers: 2,
    raiseLevel: 1, position: 'BB', holeCards: dealt(i), rng: mulberry32(i), facingHeroBet: true, facingAllIn: true, toActBehind: 0,
  })
  const called = (style: HeroStyleRead) => share(N, i => decideBotAction(profile, facing(i), 1, hero(style)).type !== 'fold')
  it('with no read the range is the old one, a few percent', () => {
    expect(called(read({}))).toBeLessThan(0.08)
  })
  it('against a hero who shoves every hand, about half of all hands call', () => {
    const c = called(read({ openJamRate: 1 }))
    expect(c).toBeGreaterThan(0.4)
    expect(c).toBeLessThan(0.65)
  })
  it('against a hero who shoves one hand in forty, nothing changes', () => {
    expect(called(read({ openJamRate: 0.025 }))).toBe(called(read({})))
  })
  it('the wider the hero shoves, the wider the call: never the other way', () => {
    let last = 0
    for (const rate of [0.03, 0.08, 0.15, 0.3, 0.6, 1]) {
      const c = called(read({ openJamRate: rate }))
      expect(c, `rate ${rate}`).toBeGreaterThanOrEqual(last)
      last = c
    }
  })
  it('a shove over a raise is priced by the re-shove rate, not the opening one', () => {
    const over = (i: number): DecisionContext => ({ ...facing(i), raiseLevel: 2, playerBet: 5, toCall: 55, pot: 68, position: 'BTN' })
    const c = (style: HeroStyleRead) => share(N, i => decideBotAction(profile, over(i), 1, hero(style)).type !== 'fold')
    expect(c(read({ openJamRate: 1 }))).toBe(c(read({})))
    expect(c(read({ reJamRate: 1 }))).toBeGreaterThan(c(read({})) + 0.2)
  })
  it('somebody else\'s shove is not the hero\'s: the read does not apply', () => {
    const c = (style: HeroStyleRead) => share(N, i => decideBotAction(profile, { ...facing(i), facingHeroBet: false }, 1, hero(style)).type !== 'fold')
    expect(c(read({ openJamRate: 1 }))).toBe(c(read({})))
  })
  it('players still to act behind make the call tighter', () => {
    const c = (behind: number) => share(N, i => decideBotAction(profile, { ...facing(i), numActivePlayers: 6, toActBehind: behind }, 1, hero(read({ openJamRate: 1 }))).type !== 'fold')
    expect(c(4)).toBeLessThan(c(0) - 0.1)
  })
})

describe('3. a short stack calls a shove at its price', () => {
  // The big blind has 2bb behind and is getting 2 to 1
  it('two big blinds more into a pot of six: nearly any two cards', () => {
    const ctx = (i: number): DecisionContext => ({
      street: 'preflop', toCall: 4, pot: 9, currentBet: 6, playerBet: 2, chips: 4, bb: 2, numActivePlayers: 2,
      raiseLevel: 1, position: 'BB', holeCards: dealt(i), rng: mulberry32(i), toActBehind: 0, facingAllIn: true,
    })
    expect(share(N, i => decideBotAction(profile, ctx(i), 1).type !== 'fold')).toBeGreaterThan(0.9)
  })
  it('six big blinds against a six big blind shove: wider than the old one hand in eight', () => {
    const ctx = (i: number): DecisionContext => ({
      street: 'preflop', toCall: 10, pot: 15, currentBet: 12, playerBet: 2, chips: 10, bb: 2, numActivePlayers: 2,
      raiseLevel: 1, position: 'BB', holeCards: dealt(i), rng: mulberry32(i), toActBehind: 0, facingAllIn: true,
    })
    const c = share(N, i => decideBotAction(profile, ctx(i), 1).type !== 'fold')
    expect(c).toBeGreaterThan(0.2)
    expect(c).toBeLessThan(0.6)
  })
  it('a deep stack that opened does not fold to a five big blind shove for 2.5 more', () => {
    const ctx = (i: number): DecisionContext => ({
      street: 'preflop', toCall: 5, pot: 18, currentBet: 10, playerBet: 5, chips: 195, bb: 2, numActivePlayers: 2,
      raiseLevel: 2, position: 'CO', holeCards: dealt(i), rng: mulberry32(i), toActBehind: 0, facingAllIn: true,
    })
    expect(share(N, i => decideBotAction(profile, ctx(i), 1).type !== 'fold')).toBeGreaterThan(0.95)
  })
  it('the same shove with five players still to act is called by far fewer hands', () => {
    const ctx = (i: number, behind: number): DecisionContext => ({
      street: 'preflop', toCall: 10, pot: 13, currentBet: 10, playerBet: 0, chips: 200, bb: 2, numActivePlayers: 8,
      raiseLevel: 1, position: 'UTG+1', holeCards: dealt(i), rng: mulberry32(i), toActBehind: behind, facingAllIn: true,
    })
    const early = share(N, i => decideBotAction(profile, ctx(i, 5), 1).type !== 'fold')
    const last = share(N, i => decideBotAction(profile, { ...ctx(i, 0), position: 'BB', playerBet: 2, toCall: 8 }, 1).type !== 'fold')
    expect(early).toBeLessThan(0.3)
    expect(last).toBeGreaterThan(early + 0.2)
  })
})

describe('4. range equity: one answer for the coach and the bots', () => {
  it('rangeBeating is the inverse of equityVsRangeWidth', () => {
    for (const width of [0.05, 0.2, 0.5, 1]) {
      for (const target of [35, 40, 45, 50, 55, 60, 70]) {
        const r = rangeBeating(target, width)
        if (r > 0 && r < 1) expect(equityVsRangeWidth(r, width), `${target} vs ${width}`).toBeCloseTo(target, 5)
      }
    }
  })
  it('no hand has the equity for a price above the best hand\'s; every hand has it for a low one', () => {
    expect(rangeBeating(80, 1)).toBe(0)
    expect(rangeBeating(30, 1)).toBe(1)
  })
  it('a better price or a wider range never narrows the call', () => {
    for (const width of [0.05, 0.3, 1]) {
      let last = 1
      for (let t = 30; t <= 76; t += 2) { const r = rangeBeating(t, width); expect(r).toBeLessThanOrEqual(last); last = r }
    }
    for (const t of [40, 50, 60]) expect(rangeBeating(t, 0.6)).toBeGreaterThanOrEqual(rangeBeating(t, 0.2))
  })
})

describe('5. a dry side pot is not bluffed at', () => {
  it('livePotShare: nobody all-in is 1; one short all-in matched by two is 0', () => {
    expect(livePotShare([{ folded: false, chips: 100, totalInvested: 10 }, { folded: false, chips: 90, totalInvested: 10 }])).toBe(1)
    expect(livePotShare([
      { folded: false, chips: 0, totalInvested: 10 }, { folded: false, chips: 90, totalInvested: 10 }, { folded: false, chips: 50, totalInvested: 10 },
    ])).toBe(0)
  })
  it('livePotShare: chips bet over the all-in player\'s stake are the live share', () => {
    expect(livePotShare([
      { folded: false, chips: 0, totalInvested: 10 }, { folded: false, chips: 60, totalInvested: 40 }, { folded: false, chips: 60, totalInvested: 40 },
    ])).toBeCloseTo(60 / 90, 10)
    // a folded all-in player is not in the hand
    expect(livePotShare([{ folded: true, chips: 0, totalInvested: 10 }, { folded: false, chips: 60, totalInvested: 40 }])).toBe(1)
  })
  const air = (i: number, live: number | undefined): DecisionContext => ({
    street: 'flop', toCall: 0, pot: 30, currentBet: 0, playerBet: 0, chips: 190, bb: 2, numActivePlayers: 3,
    position: 'BTN', inPosition: true, holeCards: H('7s', '2d'), community: B('Ah', 'Kc', '9d'), rng: mulberry32(i),
    wasPreflopRaiser: true, livePotShare: live,
  })
  it('with air, a bot that bets a live pot never bets a dry one', () => {
    expect(share(1000, i => decideBotAction(profile, air(i, undefined), 1).type === 'raise')).toBeGreaterThan(0.2)
    expect(share(1000, i => decideBotAction(profile, air(i, 1), 1).type === 'raise')).toBeGreaterThan(0.2)
    expect(share(1000, i => decideBotAction(profile, air(i, 0), 1).type === 'raise')).toBe(0)
  })
  it('a made hand still bets a dry pot', () => {
    const made = (i: number): DecisionContext => ({ ...air(i, 0), holeCards: H('As', 'Qd') })
    expect(share(1000, i => decideBotAction(profile, made(i), 1).type === 'raise')).toBeGreaterThan(0.4)
  })
})

describe('6. no fold at a price the hand beats', () => {
  const river = (hole: [Card, Card], toCall: number, pot: number, i: number): DecisionContext => ({
    street: 'river', toCall, pot, currentBet: toCall, playerBet: 0, chips: 180, bb: 2, numActivePlayers: 2,
    position: 'BB', inPosition: false, holeCards: hole, community: B('Kh', '9c', '4d', '7s', '2h'), rng: mulberry32(i), checkedThisStreet: true,
  })
  it('one big blind into twenty on the river: no hand folds', () => {
    for (const hole of [H('As', 'Jd'), H('9s', '8d'), H('Qs', 'Jd'), H('6s', '5d')]) {
      expect(share(600, i => decideBotAction(profile, river(hole, 2, 42, i), 1).type === 'fold')).toBe(0)
    }
  })
  it('a tenth of the pot on the river: a pair and ace-high call, queen-high may fold', () => {
    expect(share(600, i => decideBotAction(profile, river(H('9s', '8d'), 4, 44, i), 1).type === 'fold')).toBe(0)
    expect(share(600, i => decideBotAction(profile, river(H('Qs', 'Jd'), 4, 44, i), 1).type === 'fold')).toBeGreaterThan(0.5)
  })
  it('a pot-sized bet is still folded to: the floor is for cheap prices only', () => {
    expect(share(600, i => decideBotAction(profile, river(H('9s', '8d'), 40, 80, i), 1).type === 'fold')).toBeGreaterThan(0.3)
    expect(share(600, i => decideBotAction(profile, river(H('Qs', 'Jd'), 40, 80, i), 1).type === 'fold')).toBeGreaterThan(0.9)
  })
  it('an all-in raise of a few chips more is called by a pair', () => {
    // The bot bet 20 into 20 and was raised all-in to 22: 2 more into 62
    const ctx = (i: number): DecisionContext => ({
      street: 'river', toCall: 2, pot: 62, currentBet: 22, playerBet: 20, chips: 160, bb: 2, numActivePlayers: 2,
      position: 'BB', inPosition: false, holeCards: H('9s', '8d'), community: B('Kh', '9c', '4d', '7s', '2h'), rng: mulberry32(i), facingAllIn: true,
    })
    expect(share(600, i => decideBotAction(profile, ctx(i), 1).type === 'fold')).toBe(0)
  })
  it('on the flop a fifth of the pot is not folded to with two overcards', () => {
    const ctx = (i: number): DecisionContext => ({
      street: 'flop', toCall: 2, pot: 12, currentBet: 2, playerBet: 0, chips: 190, bb: 2, numActivePlayers: 2,
      position: 'BB', inPosition: false, holeCards: H('As', 'Qd'), community: B('9h', '6c', '3d'), rng: mulberry32(i),
    })
    expect(share(600, i => decideBotAction(profile, ctx(i), 1).type === 'fold')).toBe(0)
  })
})

describe('7. the river checking range is not capped at one pair', () => {
  const set = (i: number, inPosition: boolean): DecisionContext => ({
    street: 'river', toCall: 0, pot: 40, currentBet: 0, playerBet: 0, chips: 160, bb: 2, numActivePlayers: 2,
    position: inPosition ? 'BTN' : 'BB', inPosition, holeCards: H('9s', '9d'), community: B('Kh', '9c', '4d', '7s', '2h'), rng: mulberry32(i),
    streetHistory: { flop: 'call', turn: 'check' },
  })
  it('out of position a set is checked some of the time; in position it always bets', () => {
    const oop = share(2000, i => decideBotAction(profile, set(i, false), 1).type === 'check')
    expect(oop).toBeGreaterThan(config.strategy.river.trapCheck - 0.08)
    expect(oop).toBeLessThan(config.strategy.river.trapCheck + 0.08)
    expect(share(2000, i => decideBotAction(profile, set(i, true), 1).type === 'check')).toBe(0)
  })
  it('a checked set does not fold to a shove', () => {
    const ctx = (i: number): DecisionContext => ({ ...set(i, false), toCall: 160, pot: 200, currentBet: 160, checkedThisStreet: true })
    expect(share(1000, i => decideBotAction(profile, ctx(i), 1).type === 'fold')).toBe(0)
  })
  it('top pair that checked calls a pot-sized bet more often than top pair that did not', () => {
    const tp = (i: number, checked: boolean): DecisionContext => ({
      street: 'river', toCall: 40, pot: 80, currentBet: 40, playerBet: 0, chips: 160, bb: 2, numActivePlayers: 2,
      position: 'BB', inPosition: false, holeCards: H('Ks', 'Td'), community: B('Kh', '9c', '4d', '7s', '2h'), rng: mulberry32(i), checkedThisStreet: checked,
    })
    const after = share(3000, i => decideBotAction(profile, tp(i, true), 1).type !== 'fold')
    const without = share(3000, i => decideBotAction(profile, tp(i, false), 1).type !== 'fold')
    expect(after).toBeGreaterThan(without + 0.05)
  })
})

describe('8. chips, not dollars', () => {
  it('the smallest chip at each stake', () => {
    expect(config.stakes.map(s => chipUnitFor(s.bb))).toEqual([0.25, 0.5, 1, 0.5, 1, 1])
    for (const s of config.stakes) {
      expect(Number.isInteger(s.sb / chipUnitFor(s.bb)), `${s.name}: the small blind is a whole number of chips`).toBe(true)
    }
    expect(roundToChip(1.3, 0.25)).toBe(1.25)
    expect(roundToChip(1.3, 1)).toBe(1)
  })
  const two = [{ id: 0, holeCards: H('As', 'Kd') }, { id: 1, holeCards: H('Ah', 'Kc') }]
  const board = B('Qh', 'Jc', 'Td', '3s', '2h')
  it('a $1 pot split two ways at $0.25/$0.50 is fifty cents each, not $1 and $0', () => {
    const { awards } = awardPots([{ amount: 1, eligible: [0, 1] }], two, board, 0, 0.25)
    expect(awards.get(0)).toBe(0.5)
    expect(awards.get(1)).toBe(0.5)
  })
  it('the odd chip goes to the first player clockwise from the button', () => {
    const { awards } = awardPots([{ amount: 1.25, eligible: [0, 1] }], two, board, 0, 0.25)
    expect(awards.get(1)).toBe(0.75)
    expect(awards.get(0)).toBe(0.5)
  })
  it('three ways with two chips over: one each, and every chip is paid', () => {
    const three = [...two, { id: 2, holeCards: H('Ad', 'Kh') }]
    const { awards } = awardPots([{ amount: 2, eligible: [0, 1, 2] }], three, board, 2, 0.25)
    expect([awards.get(0), awards.get(1), awards.get(2)]).toEqual([0.75, 0.75, 0.5])
    expect([...awards.values()].reduce((a, b) => a + b, 0)).toBe(2)
  })
  it('whole-dollar tables split as before', () => {
    const { awards } = awardPots([{ amount: 5, eligible: [0, 1] }], two, board, 0)
    expect(awards.get(1)).toBe(3)
    expect(awards.get(0)).toBe(2)
  })
  it('a bot\'s opening raise at $0.25/$0.50 is not rounded to a min-raise', () => {
    const sizes = new Set<number>()
    for (let i = 0; i < 400; i++) {
      const a = decideBotAction(profile, {
        street: 'preflop', toCall: 0.5, pot: 0.75, currentBet: 0.5, playerBet: 0, chips: 50, bb: 0.5, numActivePlayers: 6,
        raiseLevel: 0, position: 'BTN', holeCards: H('As', 'Kd'), rng: mulberry32(i),
      }, 1)
      if (a.type === 'raise') sizes.add(a.amount!)
    }
    expect(sizes.size).toBeGreaterThan(0)
    for (const s of sizes) {
      expect(s, 'more than the $1 min-raise').toBeGreaterThan(1)
      expect(Number.isInteger(s / 0.25), `${s} is a whole number of quarters`).toBe(true)
    }
  })
  it('a bot at $1/$2 decides exactly as before: the chip is the dollar', () => {
    const ctx = (i: number): DecisionContext => ({
      street: 'preflop', toCall: 2, pot: 3, currentBet: 2, playerBet: 0, chips: 200, bb: 2, numActivePlayers: 6,
      raiseLevel: 0, position: 'BTN', holeCards: dealt(i), rng: mulberry32(i),
    })
    for (let i = 0; i < 300; i++) {
      const a = decideBotAction(profile, ctx(i), 1)
      if (a.type === 'raise') expect(Number.isInteger(a.amount!)).toBe(true)
    }
  })
  it('the hero\'s half-pot button is a whole number of chips', () => {
    expect(potFractionRaiseTo({ pot: 1.75, toCall: 0, heroBet: 0 }, 0.5, 0.25)).toBe(1)
    expect(potFractionRaiseTo({ pot: 2.25, toCall: 0, heroBet: 0 }, 0.5, 0.25)).toBe(1.25)
    expect(potFractionRaiseTo({ pot: 7, toCall: 0, heroBet: 0 }, 0.5)).toBe(4)
  })
})

describe('9. the coach says what the hero\'s image does; it does not play it', () => {
  function advise(hole: [Card, Card], o: Partial<CoachContext> = {}) {
    const ctx: CoachContext = {
      street: 'preflop', position: 'BTN', pot: 3, toCall: 2, heroBet: 0, heroChips: 200, bb: 2, minRaise: 4, canRaise: true,
      preflop: { raises: 0, limpers: 0, callers: 0, heroRaised: false }, handPct: handPercentile(hole), tablePlayers: 8, ...o,
    }
    const a = analyzeHand(hole, [], 'preflop', 3, ctx.position, ctx.toCall, mulberry32(7), ctx.pot, { bb: 2, heroChips: ctx.heroChips })
    return coachAdvice(a, ctx)
  }
  const blend = config.strategy.heroStyle
  const hands: [string, string][] = [['As', 'Ad'], ['Ks', 'Qs'], ['Js', 'Td'], ['9s', '8s'], ['Ks', '7d'], ['7s', '2d'], ['Ah', '5h'], ['6s', '6d']]
  it('the action and the size are the same with any image', () => {
    const images = [
      { looseness: 0.8, openLooseness: 0.9, reraiseLean: 0.7, betLean: 0.8 },
      { looseness: -0.8, openLooseness: -0.9, reraiseLean: -0.7, betLean: -0.8 },
    ]
    for (const [x, y] of hands) {
      for (const position of ['UTG', 'CO', 'BTN']) {
        for (const pre of [{ raises: 0, limpers: 0, callers: 0, heroRaised: false }, { raises: 1, limpers: 0, callers: 0, heroRaised: false }]) {
          const o = { position, preflop: pre, toCall: pre.raises ? 6 : 2, pot: pre.raises ? 9 : 3 }
          const plain = advise(H(x, y), o)
          for (const heroImage of images) {
            const withImage = advise(H(x, y), { ...o, heroImage, imageBlend: blend })
            expect([withImage.action, withImage.raiseTo], `${x}${y} ${position}`).toEqual([plain.action, plain.raiseTo])
          }
        }
      }
    }
  }, 120_000)
  it('a steal by a player seen stealing says so', () => {
    const adv = advise(H('As', 'Kd'), { heroImage: { looseness: 0.5, openLooseness: 0.6, reraiseLean: 0, betLean: 0 }, imageBlend: blend })
    expect(adv.action).toBe('RAISE')
    expect(adv.opponentNote).toMatch(/Your image: you raise a lot from late position/)
  }, 120_000)
  it('a raise by a player seen as tight says it gets more folds', () => {
    const adv = advise(H('As', 'Kd'), { heroImage: { looseness: -0.5, openLooseness: -0.6, reraiseLean: 0, betLean: 0 }, imageBlend: blend })
    expect(adv.opponentNote).toMatch(/Your image: you play few hands/)
  }, 120_000)
  it('no image, a weak one, or a fold: nothing is said', () => {
    expect(advise(H('As', 'Kd')).opponentNote).not.toMatch(/Your image/)
    expect(advise(H('As', 'Kd'), { heroImage: { looseness: 0.1, openLooseness: 0.1, reraiseLean: 0, betLean: 0 }, imageBlend: blend }).opponentNote).not.toMatch(/Your image/)
    const fold = advise(H('7s', '2d'), { position: 'UTG', heroImage: { looseness: 0.9, openLooseness: 0.9, reraiseLean: 0, betLean: 0 }, imageBlend: blend })
    expect(fold.action).toBe('FOLD')
    expect(fold.opponentNote).not.toMatch(/Your image/)
  }, 120_000)
})

describe('10. the coach short-handed, and between 12 and 25 big blinds', () => {
  function advise(hole: [Card, Card], o: Partial<CoachContext> = {}) {
    const ctx: CoachContext = {
      street: 'preflop', position: 'BTN', pot: 3, toCall: 2, heroBet: 0, heroChips: 200, bb: 2, minRaise: 4, canRaise: true,
      preflop: { raises: 0, limpers: 0, callers: 0, heroRaised: false }, handPct: handPercentile(hole), ...o,
    }
    const a = analyzeHand(hole, [], 'preflop', 3, ctx.position, ctx.toCall, mulberry32(7), ctx.pot, { bb: 2, heroChips: ctx.heroChips })
    return coachAdvice(a, ctx)
  }
  const deck: [Card, Card][] = []
  for (let i = 0; i < 400; i++) deck.push(dealt(i))
  const opens = (players: number | undefined, position: string) =>
    deck.filter(h => advise(h, { position, tablePlayers: players, toCall: position === 'D/SB' ? 1 : 2, heroBet: position === 'D/SB' ? 1 : 0 }).action === 'RAISE').length / deck.length
  it('opens wider the fewer players there are', () => {
    const full = opens(8, 'UTG')
    expect(opens(undefined, 'UTG')).toBe(full) // an unknown table is a full one
    expect(opens(6, 'UTG')).toBe(full)
    expect(opens(5, 'UTG')).toBeGreaterThan(full)
    expect(opens(3, 'UTG')).toBeGreaterThan(opens(5, 'UTG'))
    expect(opens(2, 'D/SB')).toBeGreaterThan(opens(8, 'BTN'))
  }, 120_000)
  it('the heads-up button is a button: it opens most hands', () => {
    expect(opens(2, 'D/SB')).toBeGreaterThan(0.6)
  }, 120_000)
  it('with 14 big blinds a raise is shoved over with more hands than with 11', () => {
    const over = (stackBB: number) => deck.filter(h => advise(h, {
      position: 'BTN', heroChips: stackBB * 2, toCall: 5, pot: 8, preflop: { raises: 1, limpers: 0, callers: 0, heroRaised: false },
    }).action === 'RAISE').length / deck.length
    expect(over(14)).toBeGreaterThan(over(11))
    expect(over(14)).toBeGreaterThan(0.12)
    expect(over(14)).toBeLessThan(0.25)
    expect(over(24)).toBeLessThan(over(14) + 0.001)
  }, 120_000)
})

describe('11. the table page', () => {
  const page = readFileSync('app/pages/index.vue', 'utf-8')
  const fn = (name: string) => {
    const i = page.indexOf(`function ${name}(`)
    expect(i, `${name} exists`).toBeGreaterThan(-1)
    return page.slice(i, page.indexOf('\n}\n', i))
  }
  it('a career session that ends clears the table: the next one cannot inherit its stacks', () => {
    expect(fn('clearTable')).toMatch(/gs\.playerStates\.value = \[\]/)
    expect(fn('clearTable')).toMatch(/gs\.dealt\.value = false/)
    expect(fn('endCareerSession')).toMatch(/clearTable\(\)/)
    expect(fn('endCareerSession').indexOf('clearTable()')).toBeLessThan(fn('endCareerSession').indexOf('navigateTo'))
    expect(fn('backToSetup')).toMatch(/clearTable\(\)/)
  })
  it('starting a table clears the seats before anything can read them', () => {
    const start = fn('handleStart')
    expect(start).toMatch(/gs\.playerStates\.value = \[\]/)
    expect(start.indexOf('gs.playerStates.value = []')).toBeLessThan(start.indexOf('uniqueSeatNames'))
  })
  it('retiring elsewhere does not strand the table: the settle cannot throw past the clear', () => {
    expect(fn('endCareerSession')).toMatch(/try \{ careerStore\.settle/)
  })
  it('bot names are cleaned like the hero\'s', () => {
    expect(fn('handleStart')).toMatch(/botConfigs\.map\(\(b, i\) => cleanHeroName\(b\.name/)
  })
  it('a career table has no New Session button', () => {
    expect(page).toMatch(/:can-reset-session="!careerMode"/)
    expect(readFileSync('app/components/StatsPanel.vue', 'utf-8')).toMatch(/v-if="canResetSession !== false"/)
  })
  it('the hero cannot check when there is a bet to call', () => {
    expect(fn('heroCheck')).toMatch(/gs\.toCall\.value > 0\) return/)
  })
  it('the bots are told who is all-in, who is still to act and how much of the pot is live', () => {
    expect(page).toMatch(/facingAllIn: !!lastAggressor && lastAggressor\.chips === 0/)
    expect(page).toMatch(/toActBehind: /)
    expect(page).toMatch(/livePotShare: livePotShare\(/)
  })
  it('the hero\'s shoves are counted, and split pots are paid in chips', () => {
    expect(fn('noteHeroStyle')).toMatch(/jam: street === 'preflop' && type === 'raise'/)
    expect(fn('heroRaise')).toMatch(/noteHeroStyle\('raise', amount\)/)
    expect(page).toMatch(/gs\.dealerSeat\.value,\n\s+chipUnitFor\(bb\.value\),/)
  })
  it('the stats page links a hand to practise by its number, not its place in the list', () => {
    expect(readFileSync('app/pages/stats.vue', 'utf-8')).toMatch(/startsWith\('local-'\) \? selectedHand\.hand_number/)
  })
})

describe('12. the coach: spots the review played', () => {
  const pre = (o: object = {}) => ({ raises: 0, limpers: 0, callers: 0, heroRaised: false, ...o })
  /** Preflop at $1/$2. `stack` is what the hero has behind, `bet` what is already in front. */
  function pf(hole: [Card, Card], o: Partial<CoachContext> & { stack: number; bet?: number }) {
    const { stack, bet = 0, ...rest } = o
    const ctx: CoachContext = {
      street: 'preflop', position: 'BTN', pot: 3, toCall: 2, heroBet: bet, heroChips: stack, bb: 2, minRaise: 4, canRaise: true,
      preflop: pre(), handPct: handPercentile(hole), tablePlayers: 8, ...rest,
    }
    const a = analyzeHand(hole, [], 'preflop', 3, ctx.position, ctx.toCall, mulberry32(7), ctx.pot, { bb: 2, heroChips: stack })
    return coachAdvice(a, ctx)
  }
  /** After the flop, one opponent. */
  function post(hole: [Card, Card], board: Card[], o: { pot: number; toCall: number; heroBet?: number; heroChips?: number; raisesFaced?: number; canRaise?: boolean; opponents?: number }) {
    const street = board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river'
    const heroChips = o.heroChips ?? 300
    const a = analyzeHand(hole, board, street, o.opponents ?? 1, 'BB', o.toCall, mulberry32(7), o.pot, { heroChips, bb: 2, raisesFaced: o.raisesFaced })
    const ctx: CoachContext = {
      street, position: 'BB', pot: o.pot, toCall: o.toCall, heroBet: o.heroBet ?? 0, heroChips, bb: 2,
      minRaise: Math.max((o.toCall + (o.heroBet ?? 0)) * 2, 4), canRaise: o.canRaise ?? true, opponent: null, opponentsInHand: o.opponents ?? 1, raisesFaced: o.raisesFaced,
    }
    return coachAdvice(a, ctx)
  }

  it('a short stack does not call a covering shove with any two cards: the price is what it can win', () => {
    // Button shoves $200, the hero has $60 in the big blind
    const bb = pf(H('7s', '2d'), { position: 'BB', stack: 58, bet: 2, toCall: 198, pot: 203, preflop: pre({ raises: 1, allIns: 1 }) })
    expect(bb.action).toBe('FOLD')
    expect(bb.reasoning).toMatch(/needs 4[5-9]%/)
    // Opened to $5 with $30, shoved on for $200
    expect(pf(H('7s', '2d'), { stack: 25, bet: 5, toCall: 195, pot: 208, preflop: pre({ raises: 2, heroRaised: true, allIns: 1 }) }).action).toBe('FOLD')
    // $16 in the big blind against a $200 shove from the small blind
    expect(pf(H('7s', '2d'), { position: 'BB', stack: 14, bet: 2, toCall: 198, pot: 202, preflop: pre({ raises: 1, allIns: 1 }) }).action).toBe('FOLD')
    // a real hand still calls (ace-queen against a 100bb shove is close either way; queens are not)
    expect(pf(H('Qs', 'Qd'), { position: 'BB', stack: 58, bet: 2, toCall: 198, pot: 203, preflop: pre({ raises: 1, allIns: 1 }) }).action).toBe('CALL')
  })
  it('aces and kings are never folded before the flop', () => {
    const spots: (Partial<CoachContext> & { stack: number; bet?: number })[] = [
      { stack: 60, toCall: 60, pot: 69, preflop: pre({ raises: 2, allIns: 1 }) },                                  // open, 3-bet shove, hero cold
      { stack: 195, bet: 5, toCall: 195, pot: 224, preflop: pre({ raises: 3, heroRaised: true, allIns: 1 }) },     // open, 3-bet, cold 4-bet shove
      { stack: 182, bet: 18, toCall: 182, pot: 265, preflop: pre({ raises: 5, heroRaised: true, allIns: 1 }) },    // 5-bet shove
      { position: 'D/SB', stack: 163, bet: 37, toCall: 163, pot: 237, preflop: pre({ raises: 4, heroRaised: true, allIns: 1 }), tablePlayers: 2 },
      { stack: 60, toCall: 60, pot: 129, preflop: pre({ raises: 2, allIns: 2 }) },                                 // two players all-in
    ]
    for (const [i, o] of spots.entries()) {
      for (const h of [H('As', 'Ad'), H('Ks', 'Kd')]) expect(pf(h, o).action, `spot ${i}`).not.toBe('FOLD')
    }
    // queens heads-up, shoved on after a 4-bet: one opponent, not three
    expect(pf(H('Qs', 'Qd'), spots[3]!).action).toBe('CALL')
  })
  it('a shove of the stack and a shove of a dollar less get the same answer', () => {
    for (const h of [H('Ks', 'Qs'), H('As', 'Ks'), H('Ts', 'Td'), H('As', 'Jd')]) {
      const at = (stack: number) => pf(h, { position: 'BB', stack: stack - 2, bet: 2, toCall: 198, pot: 203, preflop: pre({ raises: 1, allIns: 1 }) })
      expect(at(202).action, 'covered by a little').toBe(at(200).action === 'CALL' ? 'CALL' : 'FOLD')
      expect(at(202).isAllIn && at(202).action === 'RAISE').toBe(false)
    }
  })
  it('first in is a raise or a fold from every seat: no limp', () => {
    const hands: [string, string][] = [['7s', '7d'], ['As', '9s'], ['Ks', 'Jd'], ['Ks', '2s'], ['As', '2d'], ['9s', '8s'], ['Qs', 'Td'], ['5s', '5d'], ['7s', '2d']]
    for (const position of ['UTG', 'UTG+1', 'MP', 'MP+1', 'CO', 'BTN', 'SB']) {
      for (const [x, y] of hands) {
        const sb = position === 'SB'
        const adv = pf(H(x, y), { position, stack: 200 - (sb ? 1 : 0), bet: sb ? 1 : 0, toCall: sb ? 1 : 2 })
        expect(adv.action, `${x}${y} ${position}`).not.toBe('CALL')
        if (adv.action === 'RAISE') expect(adv.raiseTo!, `${x}${y} ${position}`).toBeGreaterThanOrEqual(4)
      }
    }
    expect(pf(H('7s', '7d'), { position: 'UTG', stack: 200 }).action).toBe('RAISE')
    // behind a limper the limp is still there
    expect(['CALL', 'RAISE', 'FOLD']).toContain(pf(H('7s', '6s'), { position: 'CO', stack: 200, pot: 5, preflop: pre({ limpers: 1 }) }).action)
  })
  it('the big blind defends a small raise by its price', () => {
    const minRaise = (h: [Card, Card], stack = 198) => pf(h, { position: 'BB', stack, bet: 2, toCall: 2, pot: 7, preflop: pre({ raises: 1 }) }).action
    for (const h of [H('2s', '2d'), H('5s', '5d'), H('Ks', '9d'), H('Qs', '8s'), H('Ts', '9s')]) expect(minRaise(h)).not.toBe('FOLD')
    expect(minRaise(H('7s', '2d'))).toBe('FOLD')
    // a raise to four times the blind is another matter
    expect(pf(H('Qs', '8s'), { position: 'BB', stack: 198, bet: 2, toCall: 6, pot: 11, preflop: pre({ raises: 1 }) }).action).toBe('FOLD')
    // with 24 big blinds too: the band's "all-in or fold" does not apply to the seat that closes the action
    for (const h of [H('Ts', '9s'), H('Ks', 'Jd'), H('7s', '7d'), H('As', 'Td')]) expect(minRaise(h, 46)).not.toBe('FOLD')
  })
  it('a re-raise that is barely a raise is called with good hands', () => {
    // opened to $5, min 3-bet to $8: $3 into $16
    const min3 = (h: [Card, Card]) => pf(h, { stack: 195, bet: 5, toCall: 3, pot: 16, preflop: pre({ raises: 2, heroRaised: true }) }).action
    for (const h of [H('9s', '9d'), H('As', 'Qd'), H('As', 'Ts'), H('Ks', 'Qd')]) expect(min3(h)).not.toBe('FOLD')
    expect(min3(H('7s', '2d'))).toBe('FOLD')
  })
  it('a raise to nine dollars and one to ten are the same kind of raise', () => {
    const at = (to: number) => pf(H('Qs', '9d'), { stack: 200, toCall: to, pot: to + 3, preflop: pre({ raises: 1 }) })
    expect(at(10).action).toBe(at(9).action)
    expect(at(10).reasoning).not.toMatch(/short stack's shove/)
  })
  it('one pair does not put a stack in against a bet of sixteen times the pot', () => {
    expect(post(H('Ks', '3d'), B('Kh', '9c', '4d'), { pot: 206, toCall: 194, heroChips: 194 }).action).toBe('FOLD')
    expect(post(H('As', 'Ad'), B('9h', '8h', '7c', '2h'), { pot: 206, toCall: 194, heroChips: 194 }).action).toBe('FOLD')
    expect(post(H('Ks', 'Qd'), B('Kh', '9c', '4d', '7s', '2h'), { pot: 120, toCall: 80, heroChips: 200 }).action).toBe('FOLD') // twice the pot on the river
    // two pair and better still play
    expect(post(H('Ks', '9d'), B('Kh', '9c', '4d'), { pot: 206, toCall: 194, heroChips: 194 }).action).not.toBe('FOLD')
    // and a pot-sized bet is not an overbet
    expect(post(H('Ks', 'Qd'), B('Kh', '9c', '4d'), { pot: 24, toCall: 12 }).action).not.toBe('FOLD')
  })
  it('a draw is not raised on the turn, or against a bet bigger than the pot', () => {
    const turn = post(H('As', '5s'), B('Ks', '9s', '4d', '2h'), { pot: 48, toCall: 36 })
    expect(turn.action).not.toBe('RAISE')
    const jt = post(H('Js', 'Td'), B('9h', '8c', '2d', '2s'), { pot: 24, toCall: 12, heroChips: 150 })
    expect(jt.action).not.toBe('RAISE')
    expect(post(H('As', '5s'), B('Ks', '9s', '4d'), { pot: 206, toCall: 194, heroChips: 194 }).action).not.toBe('RAISE')
  })
  it('a few chips more into a big pot is a call', () => {
    // queens on A-7-2: bet $26, a short stack is all-in for $30
    expect(post(H('Qs', 'Qd'), B('Ah', '7c', '2d'), { pot: 96, toCall: 4, heroBet: 26, raisesFaced: 1, canRaise: false }).action).toBe('CALL')
    // top pair top kicker on the river, a second raise, $4 more into $164
    expect(post(H('As', 'Kd'), B('Kh', '9c', '4d', '7s', '2h'), { pot: 164, toCall: 4, heroBet: 60, raisesFaced: 2, canRaise: false }).action).toBe('CALL')
    // ace-high on the river for $2 into $100
    expect(post(H('As', 'Qd'), B('Kh', '9c', '4d', '7s', '2h'), { pot: 102, toCall: 2 }).action).toBe('CALL')
  })
  it('top pair and overpairs bet when checked to', () => {
    expect(post(H('As', 'Ad'), B('9h', '8h', '7c'), { pot: 12, toCall: 0 }).action).toBe('RAISE')
    expect(post(H('Ks', 'Kd'), B('Jh', 'Th', '9c'), { pot: 12, toCall: 0 }).action).toBe('RAISE')
    expect(post(H('As', 'Kd'), B('Kh', '9c', '4d'), { pot: 12, toCall: 0, opponents: 3 }).action).toBe('RAISE')
    // air still checks
    expect(post(H('7s', '2d'), B('Kh', '9c', '4d'), { pot: 12, toCall: 0 }).action).toBe('CHECK')
  })
  it('the river is not checked "to see a free card"', () => {
    const adv = post(H('9s', '8d'), B('Kh', '9c', '4d', '7s', '2h'), { pot: 12, toCall: 0 })
    expect(adv.reasoning).not.toMatch(/free card/)
  })
})

describe('13. a slip never folds aces or kings before the flop', () => {
  it('with the worst consistency there is, facing a shove', () => {
    for (const hole of [H('As', 'Ad'), H('Ks', 'Kd')]) {
      const folds = share(2000, i => decideBotAction(profile, {
        street: 'preflop', toCall: 198, pot: 203, currentBet: 200, playerBet: 2, chips: 198, bb: 2, numActivePlayers: 2,
        raiseLevel: 1, position: 'BB', holeCards: hole, rng: mulberry32(i),
      }, 0.5).type === 'fold')
      expect(folds).toBe(0)
    }
  })
})

describe('14. short all-ins that add up to a full raise', () => {
  it('reopen the betting to the player still at the last full bet, not to one who already matched a short all-in', async () => {
    const { startBettingRound, applyEngineAction } = await import('../app/utils/bettingEngine')
    const players = [200, 16, 200, 23].map((chips, id) => ({ id, chips, betThisRound: 0, totalInvested: 0, folded: false }))
    const r = { players, currentBet: 0, lastRaiseIncrement: 2, pot: 0, bb: 2, needsToAct: new Set<number>() } as import('../app/utils/bettingEngine').BettingRound
    startBettingRound(r)
    applyEngineAction(r, 0, { type: 'raise', amount: 10 })   // a full bet: the next raise must be to 20
    applyEngineAction(r, 1, { type: 'raise', amount: 16 })   // all-in, six more: short
    applyEngineAction(r, 2, { type: 'call' })                // matches the 16
    const res = applyEngineAction(r, 3, { type: 'raise', amount: 23 }) // all-in, seven more: short, but 13 over the last full bet
    expect(res.isAllIn).toBe(true)
    expect(r.currentBet).toBe(23)
    // seat 0 bet 10 and now faces 13 more, a full raise: it may raise again
    expect(r.needsToAct.has(0)).toBe(true)
    expect(r.raiseClosed?.has(0) ?? false).toBe(false)
    // seat 2 called 16 and faces 7 more, less than a full raise: call or fold only
    expect(r.needsToAct.has(2)).toBe(true)
    expect(r.raiseClosed?.has(2)).toBe(true)
  })
})
