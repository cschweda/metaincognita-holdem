/**
 * The coach with a short stack, and facing all-ins (Round 13 follow-up audit).
 *
 * The ordinary preflop advice ranks the hand and assumes a flop to play.
 * Under 12 big blinds it advised open-limping, folding pocket nines to a
 * shove at 2-to-1, and raising to $5 with $6; a coach hero lost 9 to 12
 * bb/100 at 6 to 10 big blinds where the bots' own logic broke even.
 */
import { describe, it, expect } from 'vitest'
import { equityVsRangeWidth } from '../app/utils/rangeEquity'
import { coachAdvice, COACH_PUSH_FOLD_BB, COACH_SHORT_BAND_BB, type CoachContext } from '../app/utils/coach'
import { analyzeHand, priceSentence } from '../app/utils/handAnalysis'
import { handPercentile } from '../app/utils/ranges'
import { mulberry32 } from '../app/utils/rng'
import type { Card } from '../app/utils/cards'

const S: Record<string, Card['suit']> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }
const R: Record<string, number> = { T: 10, J: 11, Q: 12, K: 13, A: 14 }
const C = (t: string): Card => ({ rank: R[t[0]!] ?? parseInt(t[0]!, 10), suit: S[t[1]!]! })
const H = (a: string, b: string): [Card, Card] => [C(a), C(b)]
const pre = (o: object = {}) => ({ raises: 0, limpers: 0, callers: 0, heroRaised: false, ...o })

/** Advice for a preflop spot at $1/$2. `stack` is what the hero has behind, `bet` what is already in front. */
function advise(hole: [Card, Card], o: Partial<CoachContext> & { stack: number; bet?: number }) {
  const { stack, bet = 0, ...rest } = o
  const ctx: CoachContext = {
    street: 'preflop', position: 'BTN', pot: 3, toCall: 2, heroBet: bet, heroChips: stack, bb: 2, minRaise: 4, canRaise: true,
    preflop: pre(), handPct: handPercentile(hole), ...rest,
  }
  const a = analyzeHand(hole, [], 'preflop', 3, ctx.position, ctx.toCall, mulberry32(7), ctx.pot, { bb: 2, heroChips: stack })
  return coachAdvice(a, ctx)
}

describe('first in with a short stack: all-in or fold', () => {
  it('never limps and never makes a small raise under 12 big blinds', () => {
    const hands: [string, string][] = [['As', 'Ad'], ['7s', '7d'], ['As', 'Td'], ['Ks', '9s'], ['Qs', '7s'], ['9s', '8d'], ['7s', '2d'], ['Js', '4d']]
    for (const pos of ['UTG', 'MP', 'CO', 'BTN', 'SB']) {
      for (const stackBB of [2, 3, 5, 8, 11]) {
        for (const [x, y] of hands) {
          const adv = advise(H(x, y), { position: pos, stack: stackBB * 2 - (pos === 'SB' ? 1 : 0), bet: pos === 'SB' ? 1 : 0, toCall: pos === 'SB' ? 1 : 2 })
          const where = `${x}${y} ${pos} ${stackBB}bb`
          expect(['RAISE', 'FOLD'], where).toContain(adv.action)
          if (adv.action === 'RAISE') {
            expect(adv.isAllIn, where).toBe(true)
            expect(adv.raiseTo, where).toBe(stackBB * 2)
          }
        }
      }
    }
  })
  it('aces with three big blinds go all-in, not to $5 with $1 behind', () => {
    const adv = advise(H('As', 'Ad'), { stack: 6 })
    expect(adv.action).toBe('RAISE')
    expect(adv.raiseTo).toBe(6)
    expect(adv.verb).toBe('all-in')
  })
  it('sevens and ace-ten under the gun with eight big blinds shove; they are not limped', () => {
    for (const h of [H('7s', '7d'), H('As', 'Td')]) {
      const adv = advise(h, { position: 'UTG', stack: 16 })
      expect(adv.action).toBe('RAISE')
      expect(adv.isAllIn).toBe(true)
    }
  })
  it('the shoving range widens toward the button and as the stack shrinks, with no reversal', () => {
    const shoves = (pos: string, stackBB: number) => {
      let n = 0
      for (let a = 2; a <= 14; a++) for (let b = 2; b < a; b++) {
        const h: [Card, Card] = [{ rank: a, suit: 'spades' }, { rank: b, suit: 'hearts' }]
        if (advise(h, { position: pos, stack: stackBB * 2 }).action === 'RAISE') n++
      }
      return n
    }
    for (const bb of [4, 8, 11]) {
      expect(shoves('BTN', bb)).toBeGreaterThan(shoves('CO', bb))
      expect(shoves('CO', bb)).toBeGreaterThan(shoves('UTG', bb))
    }
    for (const pos of ['UTG', 'CO', 'BTN']) {
      let last = Infinity
      for (const bb of [3, 5, 7, 9, 11]) { const n = shoves(pos, bb); expect(n, `${pos} ${bb}bb`).toBeLessThanOrEqual(last); last = n }
    }
  }, 120_000)
  it('the big blind with nothing to call checks a hand it would not shove', () => {
    const adv = advise(H('7s', '2d'), { position: 'BB', stack: 14, bet: 2, toCall: 0, pot: 5, preflop: pre({ limpers: 1 }) })
    expect(adv.action).toBe('CHECK')
  })
})

describe('a call for all the chips is decided by the price', () => {
  // Hero opened the button to $5 with 8 big blinds; the big blind shoved
  const facingShove = (hole: [Card, Card]) => advise(hole, {
    stack: 11, bet: 5, toCall: 11, pot: 1 + 16 + 5, preflop: pre({ raises: 2, heroRaised: true }),
  })
  it('pocket nines and ace-queen call a shove for a third of the pot (they were folded)', () => {
    for (const h of [H('9s', '9d'), H('As', 'Qd'), H('As', 'Js')]) {
      const adv = facingShove(h)
      expect(adv.action).toBe('CALL')
      expect(adv.isAllIn).toBe(true)
    }
    expect(facingShove(H('7s', '2d')).action).toBe('FOLD')
  })
  it('any two cards call $1 more into $6', () => {
    // An all-in min-raise to $3 from a player with a big blind and a half; the hero is the big blind
    const adv = advise(H('7s', '2d'), { position: 'BB', stack: 198, bet: 2, toCall: 1, pot: 6, preflop: pre({ raises: 1 }), canRaise: false })
    expect(adv.action).toBe('CALL')
  })
  it('no cliff at 45%: the hands that call shrink steadily as the shove grows', () => {
    const calls = (shove: number) => {
      let n = 0
      for (let a = 2; a <= 14; a++) for (let b = 2; b <= a; b++) {
        const h: [Card, Card] = [{ rank: a, suit: 'spades' }, { rank: b, suit: 'hearts' }]
        const adv = advise(h, { position: 'BB', stack: 198, bet: 2, toCall: shove - 2, pot: 1 + 2 + shove, preflop: pre({ raises: 1 }), canRaise: false })
        if (adv.action !== 'FOLD') n++
      }
      return n
    }
    let last = Infinity
    const counts: number[] = []
    for (let shove = 6; shove <= 50; shove += 4) {
      const n = calls(shove)
      counts.push(n)
      expect(n, `shove $${shove}`).toBeLessThanOrEqual(last)
      last = n
    }
    // from $22 to $26 (44% to 45.3% needed) the old rule went from calling 8-7 suited to folding ace-queen
    const step = (i: number) => counts[i]! - counts[i + 1]!
    // Across the old cliff (a shove of $22 against $26: 44% and 45.3% needed) few hands change, of 91
    expect(counts[4]! - counts[5]!).toBeLessThanOrEqual(10)
    expect(counts[counts.length - 1]!).toBeGreaterThanOrEqual(5)   // the best hands still call 25 big blinds
    // ace-queen calls a 12 big blind shove; eight-seven suited does not
    const at24 = (h: [Card, Card]) => advise(h, { position: 'BB', stack: 198, bet: 2, toCall: 22, pot: 27, preflop: pre({ raises: 1 }), canRaise: false }).action
    expect(at24(H('As', 'Qd'))).toBe('CALL')
    expect(at24(H('8s', '7s'))).toBe('FOLD')
  }, 120_000)
  it('a second player all-in makes the call much tighter', () => {
    const one = (h: [Card, Card]) => advise(h, { position: 'BB', stack: 14, bet: 2, toCall: 14, pot: 19, preflop: pre({ raises: 1 }) }).action
    const two = (h: [Card, Card]) => advise(h, { position: 'BB', stack: 14, bet: 2, toCall: 14, pot: 35, preflop: pre({ raises: 2, allIns: 2 }) }).action
    expect(one(H('As', '9d'))).toBe('CALL')
    expect(two(H('As', '9d'))).toBe('FOLD')
    expect(two(H('As', 'Ad'))).toBe('CALL')
  })
  it('a deep stack still raises its best hands over a shove-sized open', () => {
    const adv = advise(H('As', 'Ad'), { position: 'CO', stack: 200, toCall: 20, pot: 23, preflop: pre({ raises: 1 }) })
    expect(adv.action).toBe('RAISE')
  })
})

describe('facing a raise with a short stack: all-in or fold, never a call', () => {
  it('under 25 big blinds a raise is never flat-called', () => {
    const hands: [string, string][] = [['As', 'Ad'], ['9s', '9d'], ['As', 'Qd'], ['Ks', 'Qs'], ['8s', '7s'], ['7s', '2d']]
    for (const stackBB of [6, 10, 15, 22]) {
      for (const pos of ['CO', 'BTN', 'BB']) {
        for (const [x, y] of hands) {
          const inFront = pos === 'BB' ? 2 : 0
          const adv = advise(H(x, y), { position: pos, stack: stackBB * 2 - inFront, bet: inFront, toCall: 5 - inFront, pot: 8, preflop: pre({ raises: 1 }) })
          const where = `${x}${y} ${pos} ${stackBB}bb`
          // (the big blind closes the action: from 12 big blinds up it may call at the price, Round 15)
          if (!(pos === 'BB' && stackBB >= 12)) expect(adv.action, where).not.toBe('CALL')
          if (adv.action === 'RAISE') expect(adv.isAllIn, where).toBe(true)
        }
      }
    }
  })
  it('six big blinds, ace-queen or nines against a raise: all-in (it was "call and see a flop")', () => {
    for (const h of [H('As', 'Qd'), H('9s', '9d')]) {
      const adv = advise(h, { stack: 12, toCall: 5, pot: 8, preflop: pre({ raises: 1 }) })
      expect(adv.action).toBe('RAISE')
      expect(adv.isAllIn).toBe(true)
    }
  })
  it('between 12 and 25 big blinds a hand is raised or folded first in, not limped', () => {
    for (const stackBB of [13, 18, 24]) {
      for (const [x, y] of [['Qs', '7s'], ['9s', '8d'], ['Ks', '5s'], ['7s', '7d'], ['As', 'Td']] as [string, string][]) {
        for (const pos of ['UTG', 'CO', 'BTN']) {
          expect(advise(H(x, y), { position: pos, stack: stackBB * 2 }).action, `${x}${y} ${pos} ${stackBB}bb`).not.toBe('CALL')
        }
      }
    }
  })
})

describe('the rules leave a deep stack alone', () => {
  it('at 100 big blinds the advice is the same with and without the hand rank once there is a raise, except against all-ins', () => {
    const rng = mulberry32(5)
    let checked = 0
    for (let i = 0; i < 400; i++) {
      const a = 2 + Math.floor(rng() * 13)
      const b = 2 + Math.floor(rng() * 13)
      const hole: [Card, Card] = [{ rank: a, suit: 'spades' }, { rank: b, suit: a === b || rng() < 0.7 ? 'hearts' : 'spades' }]
      const pos = ['UTG', 'MP', 'CO', 'BTN', 'SB', 'BB'][Math.floor(rng() * 6)]!
      // First in, the opening chart decides, and it needs the rank (round21-agreement)
      const raises = 1 + Math.floor(rng() * 2)
      const toCall = raises === 1 ? 6 : 18
      const ctx: CoachContext = { street: 'preflop', position: pos, pot: 3 + toCall, toCall, heroBet: 0, heroChips: 200, bb: 2, minRaise: toCall * 2, canRaise: true, preflop: pre({ raises }) }
      const an = analyzeHand(hole, [], 'preflop', 3, pos, toCall, mulberry32(i), ctx.pot, { bb: 2, heroChips: 200 })
      const plain = coachAdvice(an, ctx)
      const ranked = coachAdvice(an, { ...ctx, handPct: handPercentile(hole) })
      expect(ranked.action, `${a}-${b} ${pos} raises=${raises}`).toBe(plain.action)
      expect(ranked.raiseTo).toBe(plain.raiseTo)
      checked++
    }
    expect(checked).toBe(400)
  })
  it('the bands are the bots\' own', () => {
    expect(COACH_PUSH_FOLD_BB).toBe(12)
    expect(COACH_SHORT_BAND_BB).toBe(25)
  })
})

describe('equityVsRangeWidth', () => {
  it('falls as the hand gets worse and as the range gets tighter, without a step', () => {
    for (const w of [0.08, 0.2, 0.5, 1]) {
      let last = Infinity
      for (let p = 0; p <= 1.0001; p += 0.01) {
        const e = equityVsRangeWidth(p, w)
        expect(e).toBeLessThanOrEqual(last + 1e-9)
        if (last !== Infinity) expect(last - e, `p ${p.toFixed(2)} w ${w}`).toBeLessThan(8)
        last = e
      }
    }
    for (const p of [0.02, 0.2, 0.6]) {
      expect(equityVsRangeWidth(p, 0.1)).toBeLessThanOrEqual(equityVsRangeWidth(p, 0.5))
    }
  })
  it('is in the right place for hands that are easy to check', () => {
    expect(equityVsRangeWidth(1, 1)).toBeGreaterThan(30)       // seven-deuce against any two cards: about a third
    expect(equityVsRangeWidth(1, 1)).toBeLessThan(45)
    expect(equityVsRangeWidth(0.5, 1)).toBeGreaterThan(45)     // a median hand against any two: about even
    expect(equityVsRangeWidth(0.5, 1)).toBeLessThan(55)
    expect(equityVsRangeWidth(0.4, 0.1)).toBeLessThan(38)      // a middling hand against a tight range
  })
})

describe('the price sentence', () => {
  it('whole numbers when they differ', () => {
    expect(priceSentence(33.4, 41.2)).toBe(' This call needs 33% equity; you have 41%.')
  })
  it('one decimal when whole numbers would read the same but the verdict hangs on the difference', () => {
    expect(priceSentence(33.4, 33.2)).toBe(' This call needs 33.4% equity; you have 33.2%.')
    expect(priceSentence(33, 33)).toBe(' This call needs 33% equity; you have 33%.')
  })
})

describe('folded to on the button', () => {
  const at = (hole: [Card, Card], position: string, o: object = {}) => {
    const ctx: CoachContext = { street: 'preflop', position, pot: 3, toCall: 2, heroBet: 0, heroChips: 200, bb: 2, minRaise: 4, canRaise: true, preflop: pre(o) }
    return coachAdvice(analyzeHand(hole, [], 'preflop', 3, position, 2, mulberry32(3), 3, { bb: 2, heroChips: 200 }), ctx)
  }
  it('a playable hand is raised, not limped', () => {
    const adv = at(H('Qs', '7s'), 'BTN')
    expect(adv.action).toBe('RAISE')
    expect(adv.reasoning).toMatch(/button/)
  })
  it('behind a limper it is still a call, and elsewhere the advice is what it was', () => {
    expect(at(H('Qs', '7s'), 'BTN', { limpers: 1 }).action).toBe('CALL')
    expect(at(H('7s', '2d'), 'BTN').action).toBe('FOLD')
  })
})
