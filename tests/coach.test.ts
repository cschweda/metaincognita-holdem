/**
 * The coach: a raise comes with a size, the table and the opponent shape the
 * advice, the mix says how firm it is, and a decision can be graded.
 */
import { describe, it, expect } from 'vitest'
import { analyzeHand } from '../app/utils/handAnalysis'
import { coachAdvice, gradeDecision, readPreflopSituation, adviceLabel, type CoachContext } from '../app/utils/coach'
import { readOpponent } from '../app/utils/opponentRead'
import { emptyObservedStats } from '../app/utils/observedStats'
import type { Card } from '../app/utils/cards'
import { mulberry32 } from '../app/utils/rng'

const R: Record<string, number> = { A: 14, K: 13, Q: 12, J: 11, T: 10 }
const SUIT: Record<string, Card['suit']> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }
const c = (s: string): Card => ({ rank: R[s[0]!] ?? parseInt(s[0]!, 10), suit: SUIT[s[1]!]! })
const H = (a: string, b: string): [Card, Card] => [c(a), c(b)]
const B = (...xs: string[]) => xs.map(c)

const ctx = (o: Partial<CoachContext>): CoachContext => ({
  street: 'preflop', position: 'BTN', pot: 3, toCall: 2, heroBet: 0, heroChips: 200, bb: 2, minRaise: 4, canRaise: true, ...o,
})
const pre = (o: object = {}) => ({ raises: 0, limpers: 0, callers: 0, heroRaised: false, ...o })
const station = readOpponent({ ...emptyObservedStats('Fred'), handsPlayed: 60, vpip: 42, pfr: 8, bets: 6, calls: 30 })
const maniac = readOpponent({ ...emptyObservedStats('Wendy'), handsPlayed: 60, vpip: 45, pfr: 35, bets: 60, calls: 20 })
const nit = readOpponent({ ...emptyObservedStats('Tony'), handsPlayed: 60, vpip: 10, pfr: 8, bets: 6, calls: 5 })

describe('readPreflopSituation', () => {
  const names = ['Hero', 'Ann', 'Bob', 'Mike', 'Mike the Mouth']
  it('counts limpers before a raise and callers after it', () => {
    const s = readPreflopSituation(['--- DEAL ---', '  Ann (UTG): ??', '--- PREFLOP ---', 'Ann calls $2', 'Bob calls $2', 'Mike raises to $10', 'Mike the Mouth calls $10'], names, 'Hero')
    expect(s).toMatchObject({ raises: 1, limpers: 2, callers: 1, lastRaiser: 'Mike', lastRaiseTo: 10, heroRaised: false })
  })
  it('knows when the hero was re-raised', () => {
    const s = readPreflopSituation(['--- PREFLOP ---', 'Hero raises to $6', 'Ann raises to $20', 'Bob folds'], names, 'Hero')
    expect(s).toMatchObject({ raises: 2, lastRaiser: 'Ann', lastRaiseTo: 20, heroRaised: true })
  })
  it('stops at the flop', () => {
    const s = readPreflopSituation(['--- PREFLOP ---', 'Ann calls $2', 'Hero checks', '--- FLOP: A♠ 10♦ 7♣ ---', 'Ann raises to $4'], names, 'Hero')
    expect(s.raises).toBe(0)
  })
})

describe('a raise comes with a size', () => {
  it('opens to 2.5 big blinds plus one per limper', () => {
    const a = analyzeHand(H('Qd', 'Td'), [], 'preflop', 5, 'CO', 2, mulberry32(1), 5, { bb: 2, heroChips: 200 })
    const adv = coachAdvice(a, ctx({ position: 'CO', pot: 5, preflop: pre({ limpers: 1 }) }))
    expect(adv.action).toBe('RAISE')
    expect(adv.raiseTo).toBe(7)
    expect(adv.verb).toBe('raise to')
    expect(adv.situation).toBe('One player limped in.')
    expect(adv.sizing).toMatch(/2\.5 big blinds, plus one for the limper/)
    expect(adviceLabel(adv)).toBe('raise to $7')
  })

  it('opens to 5 from the button with nobody in', () => {
    const a = analyzeHand(H('As', 'Ad'), [], 'preflop', 5, 'BTN', 2, mulberry32(1), 3, { bb: 2, heroChips: 200 })
    expect(coachAdvice(a, ctx({ preflop: pre() })).raiseTo).toBe(5)
  })

  it('re-raises to three times an open in position, three and a half out of it', () => {
    const a = analyzeHand(H('As', 'Ad'), [], 'preflop', 2, 'BTN', 6, mulberry32(1), 9, { bb: 2, heroChips: 200 })
    const situation = pre({ raises: 1, lastRaiser: 'Ann', lastRaiseTo: 6 })
    expect(coachAdvice(a, ctx({ pot: 9, toCall: 6, minRaise: 10, preflop: situation })).raiseTo).toBe(18)
    const bb = coachAdvice(a, ctx({ position: 'BB', pot: 9, toCall: 4, heroBet: 2, heroChips: 198, minRaise: 10, preflop: situation }))
    expect(bb.raiseTo).toBe(21)
    expect(bb.situation).toBe('Ann raised to $6.')
  })

  it('bets about two-thirds of the pot with a strong hand postflop', () => {
    const a = analyzeHand(H('As', 'Ad'), B('Ah', '7c', '2d'), 'flop', 1, 'BTN', 0, mulberry32(1), 30, { bb: 2, heroChips: 180 })
    const adv = coachAdvice(a, ctx({ street: 'flop', pot: 30, toCall: 0, minRaise: 2, heroChips: 180 }))
    expect(adv.action).toBe('RAISE')
    expect(adv.verb).toBe('bet')
    expect(adv.raiseTo).toBe(20)
  })

  it('raises a bet to three times its size', () => {
    const a = analyzeHand(H('As', 'Ad'), B('Ah', '7c', '2d'), 'flop', 1, 'BTN', 10, mulberry32(1), 40, { bb: 2, heroChips: 180 })
    expect(coachAdvice(a, ctx({ street: 'flop', pot: 40, toCall: 10, minRaise: 20, heroChips: 180 })).raiseTo).toBe(30)
  })

  it('goes all-in rather than raise most of a stack', () => {
    const a = analyzeHand(H('As', 'Ad'), B('Ah', '7c', '2d'), 'flop', 1, 'BTN', 20, mulberry32(1), 80, { bb: 2, heroChips: 70 })
    const adv = coachAdvice(a, ctx({ street: 'flop', pot: 80, toCall: 20, minRaise: 40, heroChips: 70 }))
    expect(adv.isAllIn).toBe(true)
    expect(adv.raiseTo).toBe(70)
    expect(adv.verb).toBe('all-in')
  })

  it('never sizes below the legal minimum or above the stack', () => {
    const a = analyzeHand(H('As', 'Ad'), [], 'preflop', 5, 'BTN', 2, mulberry32(1), 3, { bb: 2, heroChips: 200 })
    expect(coachAdvice(a, ctx({ minRaise: 9, preflop: pre() })).raiseTo).toBe(9)
    expect(coachAdvice(a, ctx({ heroChips: 3, preflop: pre() })).raiseTo).toBe(3)
  })

  it('a raise the rules do not allow becomes a call', () => {
    const a = analyzeHand(H('As', 'Ad'), [], 'preflop', 2, 'BTN', 6, mulberry32(1), 9, { bb: 2, heroChips: 200 })
    const adv = coachAdvice(a, ctx({ pot: 9, toCall: 6, canRaise: false, preflop: pre({ raises: 1 }) }))
    expect(adv.action).toBe('CALL')
    expect(adv.amount).toBe(6)
    expect(adv.mix.every(m => m.action !== 'RAISE')).toBe(true)
  })

  it('a call for the whole stack is an all-in call, not a raise', () => {
    const a = analyzeHand(H('As', 'Ad'), [], 'preflop', 1, 'BTN', 300, mulberry32(1), 303, { bb: 2, heroChips: 200 })
    const adv = coachAdvice(a, ctx({ pot: 303, toCall: 300, preflop: pre({ raises: 1 }) }))
    expect(adv.action).toBe('CALL')
    expect(adv.isAllIn).toBe(true)
    expect(adv.amount).toBe(200)
  })

  it('uses quarter-chips at the small stakes', () => {
    const a = analyzeHand(H('As', 'Ad'), [], 'preflop', 5, 'BTN', 0.5, mulberry32(1), 0.75, { bb: 0.5, heroChips: 50 })
    expect(coachAdvice(a, ctx({ bb: 0.5, pot: 0.75, toCall: 0.5, minRaise: 1, heroChips: 50, preflop: pre() })).raiseTo).toBe(1.25)
  })
})

describe('the mix says how firm the advice is', () => {
  it('aces are a raise every time', () => {
    const a = analyzeHand(H('As', 'Ad'), [], 'preflop', 5, 'BTN', 2, mulberry32(1), 3, { bb: 2, heroChips: 200 })
    expect(coachAdvice(a, ctx({ preflop: pre() })).mix).toEqual([{ action: 'RAISE', pct: 100 }])
  })
  it('a hand on a boundary splits, and always adds up to 100', () => {
    // First in there is no call any more (Round 15): the boundary is between a raise and a fold
    let split = 0
    for (const [x, y] of [['Ks', 'Td'], ['Qs', '9d'], ['Js', '8d'], ['Ts', '7d'], ['9s', '6d'], ['Ks', '5d'], ['Qs', '6s'], ['8s', '6s'], ['As', '4d'], ['7s', '5s']] as const) {
      for (const position of ['UTG', 'MP', 'CO']) {
        const a = analyzeHand(H(x, y), [], 'preflop', 5, position, 2, mulberry32(1), 3, { bb: 2, heroChips: 200 })
        const adv = coachAdvice(a, ctx({ preflop: pre(), position }))
        if (adv.mix.length > 1) split++
        expect(adv.action, `${x}${y} ${position}`).not.toBe('CALL')
        expect(adv.mix[0]!.action).toBe(adv.action)
        expect(adv.mix.reduce((n, m) => n + m.pct, 0)).toBe(100)
      }
    }
    expect(split).toBeGreaterThan(0)
  })
})

describe('the opponent shapes the advice', () => {
  // Middle pair, checked to: ahead of a random hand, and the plain advice is a check
  const midPair = () => analyzeHand(H('8s', '7d'), B('Kh', '7c', '2d'), 'flop', 1, 'BTN', 0, mulberry32(3), 20, { bb: 2, heroChips: 190 })
  const flop = (o: Partial<CoachContext> = {}) => ctx({ street: 'flop', pot: 20, toCall: 0, minRaise: 2, heroChips: 190, ...o })

  it('bets one pair for value into a player who calls too much, and bets bigger', () => {
    const a = midPair()
    expect(a.madeHand?.rank).toBe(1)
    expect(coachAdvice(a, flop()).action).toBe('CHECK')
    const exploit = coachAdvice(a, flop({ opponent: station }))
    expect(exploit.action).toBe('RAISE')
    expect(exploit.verb).toBe('bet')
    expect(exploit.opponentNote).toBe('Fred calls a lot, so a pair is worth a bet.')
    expect(exploit.raiseTo).toBe(14) // half the pot, made 35% bigger
    expect(exploit.sizing).toMatch(/Fred pays off/)
  })

  it('does not semi-bluff a player who never folds', () => {
    // Flush draw plus open-ender, multiway enough that it is a draw and not a favourite
    const d = analyzeHand(H('9h', '8h'), B('7h', '6h', '2c'), 'flop', 3, 'BTN', 0, mulberry32(2), 20, { bb: 2, heroChips: 190 })
    const a = { ...d, equity: 45, equityVsRange: 45 }
    const plain = coachAdvice(a, flop())
    expect(plain.action).toBe('RAISE')
    expect(plain.reasoning).toMatch(/semi-bluff/)
    expect(plain.raiseTo).toBe(12)
    const exploit = coachAdvice(a, flop({ opponent: station }))
    expect(exploit.action).toBe('CHECK')
    expect(exploit.reasoning).toMatch(/free card/)
  })

  it('a bet from a tight player is judged harder than the same bet from a maniac', () => {
    // A marginal call: find a price right at the hero's equity
    const a = analyzeHand(H('Js', 'Td'), B('Jh', '8c', '3d'), 'flop', 1, 'BTN', 20, mulberry32(5), 40, { bb: 2, heroChips: 180 })
    const facing = (opponent: typeof nit) => coachAdvice({ ...a, potOddsNeeded: a.equityVsRange - 2 }, ctx({ street: 'flop', pot: 40, toCall: 20, minRaise: 40, heroChips: 180, opponent }))
    const vsNit = facing(nit)
    const vsManiac = facing(maniac)
    expect(vsNit.opponentNote).toMatch(/taken seriously/)
    expect(vsManiac.opponentNote).toMatch(/trusted less/)
    expect(vsNit.action).toBe('FOLD')
    expect(vsManiac.action).not.toBe('FOLD')
  })

  it('a player with no read changes nothing', () => {
    const a = midPair()
    const unread = readOpponent({ ...emptyObservedStats('New'), handsPlayed: 2, vpip: 100 })
    expect(coachAdvice(a, flop({ opponent: unread }))).toEqual(coachAdvice(a, flop()))
  })
})

describe('gradeDecision', () => {
  const a = analyzeHand(H('Qd', 'Td'), [], 'preflop', 5, 'CO', 2, mulberry32(1), 5, { bb: 2, heroChips: 200 })
  const adv = coachAdvice(a, ctx({ position: 'CO', pot: 5, preflop: pre({ limpers: 1 }) })) // raise to $7

  it('the same action is a match', () => {
    expect(gradeDecision(adv, { type: 'raise', amount: 8 })).toMatchObject({ grade: 'match', played: 'You raised to $8' })
  })
  it('the right action at a very different size is close', () => {
    expect(gradeDecision(adv, { type: 'raise', amount: 4 }).text).toMatch(/small size.*\$7/)
    expect(gradeDecision(adv, { type: 'raise', amount: 14 }).text).toMatch(/big size/)
    // many times the size is not the same play (a shove where the coach bet small)
    expect(gradeDecision(adv, { type: 'raise', amount: 40 })).toMatchObject({ grade: 'differs' })
  })
  it('an action the coach gave weight to is close; one it did not is a difference', () => {
    const split = { ...adv, mix: [{ action: 'RAISE' as const, pct: 75 }, { action: 'CALL' as const, pct: 25 }] }
    expect(gradeDecision(split, { type: 'call', amount: 2 }).grade).toBe('close')
    const r = gradeDecision(split, { type: 'fold' })
    expect(r.grade).toBe('differs')
    expect(r.text).toBe('The coach would raise to $7.')
  })
})
