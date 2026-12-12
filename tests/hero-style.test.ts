/**
 * The hero's style as the table sees it (utils/heroStyle.ts): the counters,
 * the two horizons, the decay, and the read the bots act on.
 */
import { describe, it, expect } from 'vitest'
import config from '../holdem.config'
import {
  createHeroStyleState, noteHeroStyleAction, finishHeroStyleHand, readHeroStyle,
  leanFromBand, agree, tableScale, isStealSeat, styleForHand, describeHeroImage, NO_STYLE_READ,
  type HeroStyleConfig, type HeroStyleState,
} from '../app/utils/heroStyle'

// No decay, tiny short horizon share: the long-run arithmetic on its own
const CFG: HeroStyleConfig = {
  halfLifeHands: 1e9,
  fastHalfLifeHands: 1e9,
  fastSampleShare: 1,
  showdownHalfLifeHands: 1e9,
  minHands: 20,
  minThreeBetChances: 10,
  minPostflopActions: 20,
  minShownBets: 5,
  minStealChances: 10,
  stealHalfLifeChances: 1e9,
  fastStealHalfLifeChances: 1e9,
  vpip: { tightFull: 0.10, tight: 0.16, loose: 0.25, looseFull: 0.40 },
  threeBet: { tightFull: 0.01, tight: 0.04, loose: 0.10, looseFull: 0.20 },
  postflopAgg: { tightFull: 0.05, tight: 0.15, loose: 0.45, looseFull: 0.75 },
  shownWeak: { tightFull: 0.10, tight: 0.25, loose: 0.60, looseFull: 0.80 },
  steal: { tightFull: 0, tight: 0, loose: 0.60, looseFull: 0.85 },
  stealNormal: 0.40,
  shownWeight: 0.6,
}

interface Hand { enter?: boolean; threeBet?: boolean | null; bets?: number; checks?: number; shown?: 'strong' | 'weak' | null }
/** Play `n` identical hands. */
function play(s: HeroStyleState, n: number, hand: Hand, cfg = CFG) {
  for (let i = 0; i < n; i++) {
    if (hand.threeBet !== null && hand.threeBet !== undefined) {
      noteHeroStyleAction(s, { street: 'preflop', type: hand.threeBet ? 'raise' : 'fold', preflopRaisesBefore: 1 })
    }
    else if (hand.enter) noteHeroStyleAction(s, { street: 'preflop', type: 'raise', preflopRaisesBefore: 0 })
    else noteHeroStyleAction(s, { street: 'preflop', type: 'fold', preflopRaisesBefore: 0 })
    for (let b = 0; b < (hand.bets ?? 0); b++) noteHeroStyleAction(s, { street: 'flop', type: 'raise' })
    for (let c = 0; c < (hand.checks ?? 0); c++) noteHeroStyleAction(s, { street: 'flop', type: 'check' })
    finishHeroStyleHand(s, hand.shown ?? null, cfg)
  }
}

describe('what counts', () => {
  it('a hand is voluntary when the hero calls or raises before the flop, once per hand', () => {
    const s = createHeroStyleState()
    noteHeroStyleAction(s, { street: 'preflop', type: 'call', preflopRaisesBefore: 0 })
    noteHeroStyleAction(s, { street: 'preflop', type: 'raise', preflopRaisesBefore: 2 })
    finishHeroStyleHand(s, null, CFG)
    noteHeroStyleAction(s, { street: 'preflop', type: 'check', preflopRaisesBefore: 0 }) // big blind, free flop
    finishHeroStyleHand(s, null, CFG)
    noteHeroStyleAction(s, { street: 'preflop', type: 'fold', preflopRaisesBefore: 1 })
    finishHeroStyleHand(s, null, CFG)
    expect(s.slow.hands).toBeCloseTo(3, 6)
    expect(s.slow.voluntary).toBeCloseTo(1, 6)
  })

  it('a 3-bet chance is a preflop action facing exactly one raise', () => {
    const s = createHeroStyleState()
    noteHeroStyleAction(s, { street: 'preflop', type: 'raise', preflopRaisesBefore: 0 }) // an open
    noteHeroStyleAction(s, { street: 'preflop', type: 'call', preflopRaisesBefore: 2 })  // facing a 3-bet
    expect(s.slow.threeBetChances).toBe(0)
    noteHeroStyleAction(s, { street: 'preflop', type: 'fold', preflopRaisesBefore: 1 })
    noteHeroStyleAction(s, { street: 'preflop', type: 'raise', preflopRaisesBefore: 1 })
    expect(s.slow.threeBetChances).toBe(2)
    expect(s.slow.threeBets).toBe(1)
    expect(s.fast.threeBetChances).toBe(2)
  })

  it('a postflop fold is neither aggressive nor passive', () => {
    const s = createHeroStyleState()
    noteHeroStyleAction(s, { street: 'turn', type: 'fold' })
    expect(s.slow.postflopAggressive + s.slow.postflopPassive).toBe(0)
  })

  it('a showdown counts only when the hero bet or raised after the flop', () => {
    const s = createHeroStyleState()
    play(s, 3, { checks: 2, shown: 'strong' })
    expect(s.shownStrong + s.shownWeak).toBe(0)
    play(s, 2, { bets: 1, shown: 'strong' })
    play(s, 1, { bets: 1, shown: 'weak' })
    expect(s.shownStrong).toBeCloseTo(2, 6)
    expect(s.shownWeak).toBeCloseTo(1, 6)
  })

  it('a preflop raise alone does not make a showdown count', () => {
    const s = createHeroStyleState()
    play(s, 1, { enter: true, shown: 'weak' })
    expect(s.shownWeak).toBe(0)
  })

  it('the per-hand flags do not carry into the next hand', () => {
    const s = createHeroStyleState()
    play(s, 1, { enter: true, bets: 1, shown: null })
    play(s, 1, { checks: 1, shown: 'weak' })
    expect(s.shownWeak).toBe(0)
    expect(s.slow.voluntary).toBeCloseTo(1, 6)
  })
})

describe('bands', () => {
  const b = { tightFull: 0.10, tight: 0.20, loose: 0.30, looseFull: 0.50 }
  it('is 0 inside the band and at its edges', () => {
    for (const x of [0.20, 0.25, 0.30]) expect(leanFromBand(x, b)).toBe(0)
  })
  it('runs linearly to −1 and +1 and stops there', () => {
    expect(leanFromBand(0.15, b)).toBeCloseTo(-0.5, 9)
    expect(leanFromBand(0.10, b)).toBe(-1)
    expect(leanFromBand(0, b)).toBe(-1)
    expect(leanFromBand(0.40, b)).toBeCloseTo(0.5, 9)
    expect(leanFromBand(0.50, b)).toBe(1)
    expect(leanFromBand(1, b)).toBe(1)
  })
  it('two horizons agree on the weaker read, and on nothing when they differ', () => {
    expect(agree(-0.8, -0.3)).toBe(-0.3)
    expect(agree(0.2, 0.9)).toBe(0.2)
    expect(agree(-0.8, 0.9)).toBe(0)
    expect(agree(0, 0.9)).toBe(0)
    expect(agree(-0.5, 0)).toBe(0)
  })
  it('the preflop bands widen for a short-handed table and not for a full one', () => {
    expect(tableScale(8, 0.12)).toBe(1)
    expect(tableScale(9, 0.12)).toBe(1)
    expect(tableScale(6, 0.12)).toBeCloseTo(1.24, 9)
    expect(tableScale(2, 0.12)).toBeCloseTo(1.72, 9)
    expect(tableScale(1, 0.12)).toBeCloseTo(1.72, 9)
  })
})

describe('the read', () => {
  it('is neutral with no sample', () => {
    const r = readHeroStyle(createHeroStyleState(), CFG)
    expect(r).toEqual({ looseness: 0, reraiseLean: 0, betLean: 0, stealLean: 0, openJamRate: null, reJamRate: null, vpip: null, threeBetRate: null, postflopAggression: null, shownWeakShare: null, stealRate: null })
    expect(r).toEqual(NO_STYLE_READ)
  })

  it('stays neutral below each sample minimum', () => {
    const s = createHeroStyleState()
    play(s, 9, { threeBet: false })                         // 9 hands < 20, 9 chances < 10
    play(s, 4, { enter: true, bets: 1, shown: 'strong' })   // 4 actions < 20, 4 shown < 5
    const r = readHeroStyle(s, CFG)
    expect(r.looseness).toBe(0)
    expect(r.reraiseLean).toBe(0)
    expect(r.betLean).toBe(0)
  })

  it('a hero inside every normal band reads neutral', () => {
    const s = createHeroStyleState()
    // plays 20% of hands, 3-bets 2 of 30 chances (6.7%), bets 3 actions in 10, shows weak 40%
    play(s, 2, { threeBet: true, bets: 3, checks: 7, shown: 'strong' })
    play(s, 28, { threeBet: false })
    play(s, 4, { enter: true, bets: 3, checks: 7, shown: 'strong' })
    play(s, 4, { enter: true, bets: 3, checks: 7, shown: 'weak' })
    play(s, 12, {})
    const r = readHeroStyle(s, CFG)
    expect(r.vpip).toBeCloseTo(0.2, 6)
    expect(r.looseness).toBe(0)
    expect(r.reraiseLean).toBe(0)
    expect(r.betLean).toBe(0)
  })

  it('a hero who folds almost everything reads tight; one who plays everything reads loose', () => {
    const tight = createHeroStyleState()
    play(tight, 19, {}); play(tight, 1, { enter: true }); play(tight, 20, {})
    expect(readHeroStyle(tight, CFG).vpip).toBeCloseTo(0.025, 6)
    expect(readHeroStyle(tight, CFG).looseness).toBe(-1)
    const loose = createHeroStyleState()
    play(loose, 40, { enter: true })
    expect(readHeroStyle(loose, CFG).looseness).toBe(1)
  })

  it('the same hero reads less loose at a short-handed table', () => {
    const s = createHeroStyleState()
    play(s, 30, { enter: true }); play(s, 70, {})          // 30% of hands
    expect(readHeroStyle(s, CFG, 1).looseness).toBeCloseTo((0.30 - 0.25) / 0.15, 6)
    expect(readHeroStyle(s, CFG, tableScale(6, 0.12)).looseness).toBe(0)
  })

  it('a hero who never 3-bets reads tight to a re-raise; one who always does reads loose', () => {
    const tight = createHeroStyleState()
    play(tight, 30, { threeBet: false })
    expect(readHeroStyle(tight, CFG).reraiseLean).toBe(-1)
    const loose = createHeroStyleState()
    play(loose, 30, { threeBet: true })
    expect(readHeroStyle(loose, CFG).reraiseLean).toBe(1)
  })

  it('a hero who bets every action reads loose after the flop; one who never bets reads tight', () => {
    const loose = createHeroStyleState()
    play(loose, 30, { enter: true, bets: 2 })
    expect(readHeroStyle(loose, CFG).betLean).toBe(1)
    const tight = createHeroStyleState()
    play(tight, 30, { enter: true, checks: 2 })
    expect(readHeroStyle(tight, CFG).betLean).toBe(-1)
  })

  it('what the hero shows down outweighs how often they bet', () => {
    const honest = createHeroStyleState()   // bets at a normal rate; every shown bet was strong
    play(honest, 10, { enter: true, bets: 3, checks: 7, shown: 'strong' })
    const r = readHeroStyle(honest, CFG)
    expect(r.shownWeakShare).toBe(0)
    expect(r.betLean).toBeCloseTo(-0.6, 6)
    const bluffer = createHeroStyleState()  // bets at a normal rate; every shown bet was nothing
    play(bluffer, 10, { enter: true, bets: 3, checks: 7, shown: 'weak' })
    expect(readHeroStyle(bluffer, CFG).betLean).toBeCloseTo(0.6, 6)
  })

  it('every lean stays within −1..+1 whatever the hero does', () => {
    const hands: Hand[] = [
      { enter: true, bets: 5, shown: 'weak', threeBet: true },
      { checks: 5, shown: 'strong', threeBet: false },
      { enter: true, bets: 1, checks: 1, shown: 'strong' },
      {},
    ]
    for (const a of hands) for (const b of hands) {
      const s = createHeroStyleState()
      play(s, 80, a, config.strategy.heroStyle)
      play(s, 80, b, config.strategy.heroStyle)
      const r = readHeroStyle(s, config.strategy.heroStyle)
      for (const k of ['looseness', 'reraiseLean', 'betLean'] as const) {
        expect(Number.isFinite(r[k])).toBe(true)
        expect(Math.abs(r[k])).toBeLessThanOrEqual(1)
      }
    }
  })
})

describe('decay and the two horizons (shipped config)', () => {
  const HS = config.strategy.heroStyle

  it('a hand one half-life old counts half, on each horizon', () => {
    const s = createHeroStyleState()
    noteHeroStyleAction(s, { street: 'flop', type: 'raise' })
    finishHeroStyleHand(s, null, HS)
    const slow1 = s.slow.postflopAggressive
    const fast1 = s.fast.postflopAggressive
    for (let i = 0; i < HS.fastHalfLifeHands; i++) finishHeroStyleHand(s, null, HS)
    expect(s.fast.postflopAggressive / fast1).toBeCloseTo(0.5, 6)
    for (let i = HS.fastHalfLifeHands; i < HS.halfLifeHands; i++) finishHeroStyleHand(s, null, HS)
    expect(s.slow.postflopAggressive / slow1).toBeCloseTo(0.5, 6)
  })

  it('the memory is bounded, so a read cannot be banked forever', () => {
    const s = createHeroStyleState()
    play(s, 5000, { enter: true, bets: 1, checks: 1 }, HS)
    expect(s.slow.hands).toBeLessThan(HS.halfLifeHands / Math.LN2 + 1)
    expect(s.fast.hands).toBeLessThan(HS.fastHalfLifeHands / Math.LN2 + 1)
  })

  it('a long tight history is dropped within 40 hands of the hero opening up', () => {
    const s = createHeroStyleState()
    play(s, 600, {}, HS)                       // folds everything: as tight as it gets
    expect(readHeroStyle(s, HS).looseness).toBe(-1)
    play(s, 40, { enter: true }, HS)           // now plays every hand
    expect(readHeroStyle(s, HS).looseness).toBe(0)
  })

  it('and the loose read is not handed over until the hero has played that way for a while', () => {
    const s = createHeroStyleState()
    play(s, 600, {}, HS)
    play(s, 60, { enter: true }, HS)
    expect(readHeroStyle(s, HS).looseness).toBeLessThan(0.5)   // playing EVERY hand for 60 hands earns under half a read
    play(s, 300, { enter: true }, HS)
    expect(readHeroStyle(s, HS).looseness).toBe(1)
  })

  it('the same holds in the other direction: loose history, then tight', () => {
    const s = createHeroStyleState()
    play(s, 600, { enter: true }, HS)
    expect(readHeroStyle(s, HS).looseness).toBe(1)
    play(s, 60, {}, HS)
    expect(readHeroStyle(s, HS).looseness).toBe(0)
  })

  /** One hand in five played (20%: inside the normal band), the rest folded. */
  const cycle = (s: HeroStyleState, n: number, hand: Hand) => {
    for (let i = 0; i < n; i++) { play(s, 1, { ...hand, enter: true }, HS); play(s, 4, {}, HS) }
  }

  it('a hero whose shown bets were all strong is read as an honest bettor', () => {
    const s = createHeroStyleState()
    cycle(s, 60, { bets: 3, checks: 7, shown: 'strong' })
    const r = readHeroStyle(s, HS)
    expect(r.looseness).toBe(0)
    expect(r.shownWeakShare).toBe(0)
    expect(r.betLean).toBeCloseTo(-HS.shownWeight, 6)
  })

  it('that read is dropped while the hero\'s recent betting points the other way', () => {
    const s = createHeroStyleState()
    cycle(s, 60, { bets: 3, checks: 7, shown: 'strong' })
    cycle(s, 12, { bets: 4 })                  // now bets every action, no showdowns
    expect(readHeroStyle(s, HS).betLean).toBeGreaterThanOrEqual(0)
  })

  it('and while the hero has just started playing far more hands', () => {
    const s = createHeroStyleState()
    cycle(s, 60, { bets: 3, checks: 7, shown: 'strong' })
    play(s, 40, { enter: true, bets: 3, checks: 7 }, HS)   // every hand, same betting rate
    expect(readHeroStyle(s, HS).betLean).toBe(0)
  })

  it('tight before the flop on both horizons, bluffs shown after it: that is the hero\'s game, and the shown hands stand', () => {
    // The follow-up audit: more proof of light betting used to WEAKEN this read (1.0, then 0.4 from the 12th shown hand)
    const s = createHeroStyleState()
    for (let i = 0; i < 50; i++) { play(s, 1, { enter: true, bets: 6, checks: 1, shown: 'weak' }, HS); play(s, 9, {}, HS) }
    const r = readHeroStyle(s, HS)
    expect(r.looseness).toBeLessThan(0)
    expect(r.shownWeakShare).toBe(1)
    expect(r.betLean).toBeGreaterThanOrEqual(HS.shownWeight)
  })
  it('bluffs shown, and lately tight where the long horizon is not: out of date', () => {
    const s = createHeroStyleState()
    play(s, 80, { enter: true, bets: 6, checks: 1, shown: 'weak' }, HS)   // a maniac's history
    play(s, 90, {}, HS)                                                   // then folds everything
    const r = readHeroStyle(s, HS)
    // the short horizon says tight, the long one does not yet: a change of gear
    expect(leanFromBand(s.fast.voluntary / s.fast.hands, HS.vpip)).toBeLessThan(0)
    expect(leanFromBand(s.slow.voluntary / s.slow.hands, HS.vpip)).toBeGreaterThanOrEqual(0)
    expect(r.betLean).toBeLessThan(HS.shownWeight)
  })
  it('bluffs shown by a hero who almost never bets: the two disagree, so no read, and never "honest"', () => {
    const s = createHeroStyleState()
    cycle(s, 60, { bets: 1, checks: 12, shown: 'weak' })
    const r = readHeroStyle(s, HS)
    expect(r.shownWeakShare).toBe(1)
    expect(r.betLean).toBeGreaterThanOrEqual(0)
  })

  it('a hero who shows down nothing but air after betting is read as a bluffer', () => {
    const s = createHeroStyleState()
    cycle(s, 60, { bets: 3, checks: 7, shown: 'weak' })
    expect(readHeroStyle(s, HS).betLean).toBeCloseTo(HS.shownWeight, 6)
  })

  it('a normal mix of shown hands is no read at all', () => {
    const s = createHeroStyleState()
    for (let i = 0; i < 30; i++) { cycle(s, 1, { bets: 3, checks: 7, shown: 'strong' }); cycle(s, 1, { bets: 3, checks: 7, shown: 'weak' }) }
    expect(readHeroStyle(s, HS).betLean).toBe(0)
  })
})

describe('stealing: raising first-in from the cutoff and button', () => {
  const SHIP = config.strategy.heroStyle
  /** `n` first-in chances in a steal seat, raising `rate` of them, among folded hands elsewhere. */
  function steals(s: HeroStyleState, n: number, rate: number, cfg: HeroStyleConfig = SHIP, handsBetween = 3) {
    let acc = 0
    for (let i = 0; i < n; i++) {
      acc += rate
      const raise = acc >= 1
      if (raise) acc -= 1
      noteHeroStyleAction(s, { street: 'preflop', type: raise ? 'raise' : 'fold', preflopRaisesBefore: 0, firstInLate: true }, cfg)
      finishHeroStyleHand(s, null, cfg)
      for (let k = 0; k < handsBetween; k++) {
        noteHeroStyleAction(s, { street: 'preflop', type: 'fold', preflopRaisesBefore: 1 }, cfg)
        finishHeroStyleHand(s, null, cfg)
      }
    }
  }

  it('only the cutoff and button count, and not three-handed or fewer', () => {
    for (const pos of ['CO', 'BTN', 'D', 'D/BTN']) expect(isStealSeat(pos, 6), pos).toBe(true)
    for (const pos of ['UTG', 'MP', 'HJ', 'SB', 'BB', 'D/SB', '', undefined]) expect(isStealSeat(pos, 6), String(pos)).toBe(false)
    expect(isStealSeat('BTN', 4)).toBe(true)
    expect(isStealSeat('BTN', 3)).toBe(false)
    expect(isStealSeat('D', 2)).toBe(false)
  })

  it('a hero who raises every late pot is read as stealing while still reading tight overall', () => {
    const s = createHeroStyleState()
    steals(s, 60, 1, SHIP, 7)                    // one hand in eight
    const r = readHeroStyle(s, SHIP)
    expect(r.stealRate).toBeCloseTo(1, 5)
    expect(r.stealLean).toBe(1)
    expect(r.looseness).toBeLessThan(0)          // 12.5% of hands played: tight for a full table
  })

  it('normal opening rates give no steal read (measured: 22% to 49% for every profile)', () => {
    for (const rate of [0.2, 0.33, 0.49, 0.6]) {
      const s = createHeroStyleState()
      steals(s, 80, rate)
      expect(readHeroStyle(s, SHIP).stealLean, `rate ${rate}`).toBe(0)
    }
  })

  it('never reads tighter than normal: there is no tight side', () => {
    const s = createHeroStyleState()
    steals(s, 80, 0)
    const r = readHeroStyle(s, SHIP)
    expect(r.stealRate).toBe(0)
    expect(r.stealLean).toBe(0)
  })

  it('needs its sample', () => {
    const s = createHeroStyleState()
    steals(s, 3, 1)
    expect(readHeroStyle(s, SHIP).stealLean).toBe(0)
    expect(readHeroStyle(s, SHIP).stealRate).toBeNull()
  })

  it('ages per chance, so hands in other seats do not wear the sample away', () => {
    const a = createHeroStyleState(); steals(a, 40, 1, SHIP, 0)
    const b = createHeroStyleState(); steals(b, 40, 1, SHIP, 12)
    expect(b.fast.stealChances).toBeCloseTo(a.fast.stealChances, 9)
    expect(b.slow.stealChances).toBeCloseTo(a.slow.stealChances, 9)
    expect(readHeroStyle(b, SHIP).stealLean).toBe(1)
  })

  it('is dropped once the hero stops: both horizons must agree', () => {
    const s = createHeroStyleState()
    steals(s, 80, 1)
    expect(readHeroStyle(s, SHIP).stealLean).toBe(1)
    steals(s, 12, 0.3)
    expect(readHeroStyle(s, SHIP).stealLean).toBe(0)
  })

  it('applies to the answer to the hero\'s open only, in a steal seat only', () => {
    const tightStealer = { ...NO_STYLE_READ, looseness: -0.8, stealLean: 1, stealRate: 0.95, reraiseLean: -0.5, betLean: 0.3 }
    const inSeat = styleForHand(tightStealer, true, SHIP)
    expect(inSeat.openLooseness).toBe(1)
    // hands played, the 3-bet read and the bet read are what they were
    expect(inSeat).toEqual({ ...tightStealer, openLooseness: 1 })
    expect(styleForHand(tightStealer, false, SHIP)).toBe(tightStealer)
  })
  it('a tight hero who does not steal keeps the tight read on the button', () => {
    for (const rate of [0, 0.2, 0.33, SHIP.stealNormal]) {
      const r = { ...NO_STYLE_READ, looseness: -0.8, stealLean: 0, stealRate: rate }
      expect(styleForHand(r, true, SHIP), `rate ${rate}`).toBe(r)
    }
  })
  it('the tight read fades between the normal rate and the band, with no step', () => {
    const at = (rate: number) => styleForHand({ ...NO_STYLE_READ, looseness: -1, stealLean: 0, stealRate: rate }, true, SHIP).openLooseness ?? -1
    const mid = (SHIP.stealNormal + SHIP.steal.loose) / 2
    expect(at(mid)).toBeCloseTo(-0.5, 9)
    expect(at(SHIP.steal.loose)).toBeCloseTo(0, 9)
    let last = -1
    for (let r = SHIP.stealNormal; r <= 1.0001; r += 0.01) {
      const stealLean = Math.max(0, Math.min(1, (r - SHIP.steal.loose) / (SHIP.steal.looseFull - SHIP.steal.loose)))
      const v = styleForHand({ ...NO_STYLE_READ, looseness: -1, stealLean, stealRate: r }, true, SHIP).openLooseness ?? -1
      expect(v, `rate ${r.toFixed(2)}`).toBeGreaterThanOrEqual(last - 1e-9)
      expect(v - last, `no jump at ${r.toFixed(2)}`).toBeLessThan(0.08)
      last = v
    }
    expect(last).toBe(1)
  })
  it('a hero already read looser than their stealing is left alone, and no sample means no change', () => {
    const looser = { ...NO_STYLE_READ, looseness: 0.9, stealLean: 0.4, stealRate: 0.7 }
    expect(styleForHand(looser, true, SHIP)).toBe(looser)
    const noSample = { ...NO_STYLE_READ, looseness: -0.8 }
    expect(styleForHand(noSample, true, SHIP)).toBe(noSample)
  })

  it('is told to the hero', () => {
    const img = describeHeroImage({ ...NO_STYLE_READ, stealLean: 1, stealRate: 0.92 })
    expect(img?.label).toBe('Steals a lot')
    expect(img?.lines.join(' ')).toMatch(/late position \(92%\)/)
  })
})

describe('the short horizon and the showdown decay (review notes)', () => {
  const SHIP = config.strategy.heroStyle
  it('the short horizon needs fastSampleShare of each minimum, no less', () => {
    // 3-bet chances: minimum 12, share 0.4 → the short horizon needs 4.8
    const s = createHeroStyleState()
    s.slow.threeBetChances = 40; s.slow.threeBets = 0
    s.fast.threeBetChances = SHIP.minThreeBetChances * SHIP.fastSampleShare - 0.1; s.fast.threeBets = 0
    expect(readHeroStyle(s, SHIP).reraiseLean).toBe(0)
    s.fast.threeBetChances = SHIP.minThreeBetChances * SHIP.fastSampleShare
    expect(readHeroStyle(s, SHIP).reraiseLean).toBe(-1)
    // and the long horizon needs the whole minimum
    s.slow.threeBetChances = SHIP.minThreeBetChances - 0.1
    expect(readHeroStyle(s, SHIP).reraiseLean).toBe(0)
  })
  it('shown hands halve over showdownHalfLifeHands', () => {
    const s = createHeroStyleState()
    noteHeroStyleAction(s, { street: 'flop', type: 'raise' })
    finishHeroStyleHand(s, 'weak', SHIP)
    const start = s.shownWeak
    for (let i = 0; i < SHIP.showdownHalfLifeHands; i++) finishHeroStyleHand(s, null, SHIP)
    expect(s.shownWeak / start).toBeCloseTo(0.5, 6)
    expect(s.shownStrong).toBe(0)
  })
})

describe('the image text says what the bots do', () => {
  const BLEND = { reraiseFromThreeBet: config.strategy.heroStyle.reraiseFromThreeBet, betFromLooseness: config.strategy.heroStyle.betFromLooseness }
  const img = (o: Partial<typeof NO_STYLE_READ>, players = 8) => describeHeroImage({ ...NO_STYLE_READ, ...o }, BLEND, players)
  const text = (o: Partial<typeof NO_STYLE_READ>, players = 8) => (img(o, players)?.lines ?? []).join(' ')

  it('the blend weights are the ones the bots use', () => {
    expect(BLEND).toEqual({ reraiseFromThreeBet: 0.6, betFromLooseness: 0.5 })
  })
  it('a tight hero with no bet read is told their bets are called less too (the bots fold more to them)', () => {
    expect(text({ looseness: -0.6, vpip: 0.1 })).toMatch(/your bets after the flop are called a little less too/)
    expect(text({ looseness: 0.6, vpip: 0.5 })).toMatch(/your bets after the flop are called a little more too/)
  })
  it('light bets outweighed by a tight image are not "called more"', () => {
    const t = text({ looseness: -1, betLean: 0.4, shownWeakShare: 0.8, vpip: 0.08 })
    expect(t).toMatch(/Your bets have often been light, but you play so few hands that they are not called any more/)
    expect(t).not.toMatch(/they are called more\./)
  })
  it('honest bets outweighed by a loose image are not "called less"', () => {
    const t = text({ looseness: 1, betLean: -0.4, shownWeakShare: 0.1, vpip: 0.6 })
    expect(t).toMatch(/but you play so many hands that they are not called any less/)
  })
  it('frequent 3-bets from a tight hero still get credit, and the text says so', () => {
    const t = text({ looseness: -1, reraiseLean: 0.3, vpip: 0.08, threeBetRate: 0.12 })
    expect(t).toMatch(/You 3-bet often \(12%\), but you play so few hands that your 3-bets are still given credit/)
  })
  it('every line agrees in direction with the blend the bots act on', () => {
    for (const looseness of [-1, -0.5, 0, 0.5, 1]) for (const betLean of [-1, -0.4, 0, 0.4, 1]) for (const reraiseLean of [-1, -0.3, 0, 0.3, 1]) {
      const t = text({ looseness, betLean, reraiseLean, shownWeakShare: 0.5 })
      const netBet = Math.max(-1, Math.min(1, betLean + BLEND.betFromLooseness * looseness))
      const net3 = BLEND.reraiseFromThreeBet * reraiseLean + (1 - BLEND.reraiseFromThreeBet) * looseness
      const where = `loose ${looseness} bet ${betLean} 3bet ${reraiseLean}`
      if (netBet <= 0) expect(t, where).not.toMatch(/(they are|your bets are) called more\.|called a little more/)
      if (netBet >= 0) expect(t, where).not.toMatch(/(they are|it is) called less\.|called a little less/)
      if (net3 <= 0) expect(t, where).not.toMatch(/continued against more/)
      if (net3 >= 0) expect(t, where).not.toMatch(/3-bets are (still )?given credit/)
    }
  })
  it('a hero who has shown no hands is not told "your bets have meant a hand"', () => {
    // check and call only: the read is from how rarely they bet, and says that
    const t = text({ betLean: -1, postflopAggression: 0, shownWeakShare: null })
    expect(t).toMatch(/You rarely bet or raise after the flop \(0%\): when you do, it is called less\./)
    expect(t).not.toMatch(/have meant a hand/)
    expect(img({ betLean: -1, postflopAggression: 0, shownWeakShare: null })!.label).toBe('Rare bets')
    expect(img({ betLean: 1, postflopAggression: 0.7, shownWeakShare: null })!.label).toBe('Bets a lot')
    expect(img({ betLean: -1, shownWeakShare: 0.1 })!.label).toBe('Honest bets')
  })
  it('the steal line is shown only where the read is used: four players or more', () => {
    const o = { stealLean: 1, stealRate: 0.92 }
    expect(text(o, 6)).toMatch(/late position \(92%\)/)
    expect(img(o, 3)).toBeNull()
    expect(img(o, 2)).toBeNull()
  })
  it('a tight hero who steals is not labelled just "Tight"', () => {
    const i = img({ looseness: -0.8, vpip: 0.1, stealLean: 1, stealRate: 1 })!
    expect(i.label).toBe('Tight, steals a lot')
    expect(i.lines.join(' ')).toMatch(/defended against more, whatever you do elsewhere/)
    expect(img({ looseness: -0.8, vpip: 0.1, stealLean: 1, stealRate: 1 }, 3)!.label).toBe('Tight')
  })
})

describe('the bands follow the table as it shrinks', () => {
  it('the same play is "loose" six-handed and normal three-handed', () => {
    const s = createHeroStyleState()
    for (let i = 0; i < 200; i++) play(s, 1, { enter: i % 20 < 9 }, config.strategy.heroStyle)   // 45% of hands
    const six = readHeroStyle(s, config.strategy.heroStyle, tableScale(6, config.strategy.heroStyle.perSeatScale))
    const three = readHeroStyle(s, config.strategy.heroStyle, tableScale(3, config.strategy.heroStyle.perSeatScale))
    expect(six.looseness).toBeGreaterThan(0.5)
    expect(three.looseness).toBeLessThan(six.looseness - 0.4)
  })
})
