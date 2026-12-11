/**
 * Opponent reads: the situational stats parsed from the action log, the
 * plain-English read built on them, and which opponent the panel shows.
 */
import { describe, it, expect } from 'vitest'
import { computeObservedStats, describeShownHand, emptyObservedStats, type ObservedPlayerStats } from '../app/utils/observedStats'
import { readOpponent, pickFocusOpponent, bettorEquityShift, shrunkStats } from '../app/utils/opponentRead'

const pl = (name: string, folded = false, isHero = false, holeCards = '') => ({ name, folded, isHero, holeCards })
const FLOP = '--- FLOP: A♠ 10♦ 7♣ ---'
const TURN = '--- TURN: 2♥ ---'
const RIVER = '--- RIVER: 9♠ ---'
const hand = (actions: string[], players = [pl('Hero', false, true), pl('Ann'), pl('Bob')], extra: object = {}) =>
  ({ actions, players, board: '', ...extra })
const stats = (hands: ReturnType<typeof hand>[], name = 'Ann') => computeObservedStats(hands).get(name)!

describe('situational stats', () => {
  it('a limp is a call in an unraised pot; a big-blind check is not a chance to limp', () => {
    const s = stats([
      hand(['Ann calls $2', 'Bob folds', 'Hero checks']),
      hand(['Ann raises to $6', 'Bob folds', 'Hero folds']),
      hand(['Bob calls $2', 'Hero calls $1', 'Ann checks']),
    ])
    expect(s.limpOpp).toBe(2)
    expect(s.limp).toBe(50)
  })

  it('calling a raise is not a limp', () => {
    const s = stats([hand(['Bob raises to $6', 'Ann calls $6', 'Hero folds'])])
    expect(s.limpOpp).toBe(0)
  })

  it('3-bet: a re-raise when facing exactly one raise', () => {
    const s = stats([
      hand(['Bob raises to $6', 'Ann raises to $18', 'Hero folds', 'Bob folds']),
      hand(['Bob raises to $6', 'Ann calls $6', 'Hero folds']),
      hand(['Hero raises to $6', 'Ann folds', 'Bob folds']),
      hand(['Ann raises to $6', 'Bob folds', 'Hero folds']), // opening is not a 3-bet chance
    ])
    expect(s.threeBetOpp).toBe(3)
    expect(Math.round(s.threeBet)).toBe(33)
  })

  it('fold to 3-bet: the opener answers a re-raise', () => {
    const s = stats([
      hand(['Ann raises to $6', 'Bob folds', 'Hero raises to $20', 'Ann folds']),
      hand(['Ann raises to $6', 'Bob raises to $20', 'Hero folds', 'Ann calls $14']),
      hand(['Ann raises to $6', 'Bob folds', 'Hero calls $4']),
    ])
    expect(s.foldTo3BetOpp).toBe(2)
    expect(s.foldTo3Bet).toBe(50)
  })

  it('c-bet: the last preflop raiser bets a flop nobody has bet', () => {
    const s = stats([
      hand(['Ann raises to $6', 'Bob folds', 'Hero calls $4', FLOP, 'Hero checks', 'Ann raises to $8', 'Hero folds']),
      hand(['Ann raises to $6', 'Bob folds', 'Hero calls $4', FLOP, 'Hero checks', 'Ann checks']),
      hand(['Ann raises to $6', 'Bob folds', 'Hero calls $4', FLOP, 'Hero raises to $9', 'Ann calls $9']), // donked into: no chance
    ])
    expect(s.cbetOpp).toBe(2)
    expect(s.cbet).toBe(50)
  })

  it('fold to c-bet: each player\'s first answer, until someone raises it', () => {
    const hands = [
      hand(['Hero raises to $6', 'Ann calls $6', 'Bob calls $6', FLOP, 'Ann checks', 'Bob checks', 'Hero raises to $10', 'Ann folds', 'Bob calls $10']),
      hand(['Hero raises to $6', 'Ann calls $6', 'Bob calls $6', FLOP, 'Ann checks', 'Bob checks', 'Hero raises to $10', 'Ann calls $10', 'Bob raises to $30', 'Hero folds', 'Ann folds']),
      hand(['Hero raises to $6', 'Ann calls $6', 'Bob folds', FLOP, 'Ann checks', 'Hero checks', TURN, 'Ann checks', 'Hero raises to $8', 'Ann folds']), // turn bet is not a c-bet
    ]
    const ann = stats(hands)
    expect(ann.foldToCbetOpp).toBe(2)
    expect(ann.foldToCbet).toBe(50)
    const bob = stats(hands, 'Bob')
    expect(bob.foldToCbetOpp).toBe(2)
    expect(bob.foldToCbet).toBe(0)
  })

  it('a longer name is not credited to a shorter one', () => {
    const players = [pl('Hero', false, true), pl('Mike'), pl('Mike the Mouth')]
    const s = computeObservedStats([hand(['Mike the Mouth raises to $6', 'Mike raises to $18', 'Hero folds', 'Mike the Mouth folds'], players)])
    expect(s.get('Mike')!.threeBet).toBe(100)
    expect(s.get('Mike the Mouth')!.foldTo3Bet).toBe(100)
    expect(s.get('Mike the Mouth')!.threeBetOpp).toBe(0)
  })

  it('won-at-showdown counts split pots', () => {
    const players = [pl('Hero', true, true), pl('Ann'), pl('Bob')]
    const line = ['Ann calls $2', 'Bob calls $2', 'Hero folds', FLOP, 'Ann checks', 'Bob checks', TURN, 'Ann checks', 'Bob checks', RIVER, 'Ann checks', 'Bob checks']
    const board = 'A♠ 10♦ 7♣ 2♥ 9♠'
    const s = stats([
      hand(line, players, { board, winnerName: 'Ann' }),
      hand(line, players, { board, winnerName: 'Bob' }),
      hand(line, players, { board, winnerName: 'Split: Ann & Bob' }),
      hand(line, players, { board, winnerName: 'Bob' }),
    ])
    expect(s.showdowns).toBe(4)
    expect(s.wsd).toBe(50)
  })
})

describe('showdown memory', () => {
  const board = 'A♠ 10♦ 7♣ 2♥ 9♠'
  it('a river bet with no pair is a bluff', () => {
    const h = describeShownHand('Ann', 'K♥ Q♥', board, ['Ann raises to $20', 'Hero calls $20'], false, 7)!
    expect(h.kind).toBe('bluff')
    expect(h.note).toMatch(/Bluffed the river with King-high/)
  })
  it('a river call with one pair is a light call', () => {
    const h = describeShownHand('Ann', '7♥ 6♥', board, ['Hero raises to $20', 'Ann calls $20'], true)!
    expect(h.kind).toBe('light-call')
    expect(h.note).toMatch(/and won$/)
  })
  it('a river bet with two pair or better is value', () => {
    expect(describeShownHand('Ann', 'A♥ 10♥', board, ['Ann raises to $20'], true)!.kind).toBe('value')
  })
  it('unparseable cards or a short board yield nothing', () => {
    expect(describeShownHand('Ann', 'Ah Kd', board, [], false)).toBeNull()
    expect(describeShownHand('Ann', 'K♥ Q♥', 'A♠ 10♦ 7♣', [], false)).toBeNull()
  })
  it('keeps the three most recent shown hands, newest first', () => {
    const players = [pl('Hero', false, true, 'A♥ A♦'), pl('Ann', false, false, 'K♥ Q♥')]
    const line = ['Ann calls $2', 'Hero checks', FLOP, 'Hero checks', 'Ann checks', TURN, 'Hero checks', 'Ann checks', RIVER, 'Hero checks', 'Ann raises to $4', 'Hero calls $4']
    const hands = [1, 2, 3, 4].map(n => hand(line, players, { board, winnerName: 'Hero', handNumber: n }))
    const s = stats(hands)
    expect(s.shown.map(h => h.handNumber)).toEqual([4, 3, 2])
    expect(s.shown[0]!.kind).toBe('bluff')
  })
})

const S = (o: Partial<ObservedPlayerStats>): ObservedPlayerStats => ({ ...emptyObservedStats('Fred'), ...o })

describe('readOpponent', () => {
  it('gives no read under five hands', () => {
    const r = readOpponent(S({ handsPlayed: 4, vpip: 100 }))
    expect(r.type).toBe('unknown')
    expect(r.confidence).toBe('none')
    expect(r.summary).toMatch(/1 more/)
  })

  it('a loose player who calls far more than they bet "calls a lot"', () => {
    const r = readOpponent(S({ handsPlayed: 40, vpip: 42, pfr: 8, bets: 6, calls: 30 }))
    expect(r.type).toBe('station')
    expect(r.label).toBe('calls a lot')
    expect(r.exploit).toMatch(/skip the bluffs/)
    expect(r.confidence).toBe('high')
  })

  it('classifies the other types', () => {
    expect(readOpponent(S({ handsPlayed: 60, vpip: 10, pfr: 8, bets: 6, calls: 5 })).type).toBe('nit')
    expect(readOpponent(S({ handsPlayed: 60, vpip: 20, pfr: 17, bets: 30, calls: 12 })).type).toBe('tag')
    expect(readOpponent(S({ handsPlayed: 60, vpip: 32, pfr: 25, bets: 40, calls: 24 })).type).toBe('lag')
    expect(readOpponent(S({ handsPlayed: 60, vpip: 45, pfr: 35, bets: 60, calls: 20 })).type).toBe('maniac')
    expect(readOpponent(S({ handsPlayed: 60, vpip: 25, pfr: 12, bets: 5, calls: 20 })).type).toBe('passive')
    expect(readOpponent(S({ handsPlayed: 60, vpip: 25, pfr: 19, bets: 20, calls: 20 })).type).toBe('balanced')
  })

  it('a small sample is pulled toward an ordinary player', () => {
    // Five hands, all folded: 0% VPIP on paper, but not yet a nit
    const five = S({ handsPlayed: 5, vpip: 0, pfr: 0 })
    expect(shrunkStats(five).vpip).toBeCloseTo(16, 0)
    expect(readOpponent(five).type).not.toBe('nit')
    expect(readOpponent(five).confidence).toBe('low')
    // Thirty hands of it is a nit
    expect(readOpponent(S({ handsPlayed: 30, vpip: 3, pfr: 3 })).type).toBe('nit')
  })

  it('situational tips need enough chances', () => {
    const few = readOpponent(S({ handsPlayed: 30, vpip: 25, pfr: 18, bets: 10, calls: 10, foldToCbet: 100, foldToCbetOpp: 3 }))
    expect(few.tips).toEqual([])
    const enough = readOpponent(S({ handsPlayed: 30, vpip: 25, pfr: 18, bets: 10, calls: 10, foldToCbet: 80, foldToCbetOpp: 6 }))
    expect(enough.tips[0]).toMatch(/Folds to 80% of flop bets/)
  })

  it('a shown bluff becomes a tip, even before there is a read', () => {
    const shown = [{ cards: 'K♥ Q♥', made: 'King-high', kind: 'bluff' as const, won: false, note: 'Bluffed the river with King-high', handNumber: 3 }]
    expect(readOpponent(S({ handsPlayed: 3, shown })).tips[0]).toBe('Bluffed the river with King-high (hand 3).')
  })
})

describe('bettorEquityShift', () => {
  it('a passive player\'s bet counts for more, a maniac\'s for less, and a young read for half', () => {
    const station = readOpponent(S({ handsPlayed: 60, vpip: 42, pfr: 8, bets: 6, calls: 30 }))
    const maniac = readOpponent(S({ handsPlayed: 60, vpip: 45, pfr: 35, bets: 60, calls: 20 }))
    expect(bettorEquityShift(station)).toBe(-5)
    expect(bettorEquityShift(maniac)).toBe(7)
    expect(bettorEquityShift(readOpponent(S({ handsPlayed: 8, vpip: 90, pfr: 80, bets: 20, calls: 2 })))).toBe(4)
    expect(bettorEquityShift(readOpponent(S({ handsPlayed: 2 })))).toBe(0)
    expect(bettorEquityShift(null)).toBe(0)
  })
})

describe('pickFocusOpponent', () => {
  const opp = (name: string, o: object = {}) => ({ name, folded: false, ...o })
  it('the player who bet this street', () => {
    const log = ['--- PREFLOP ---', 'Ann raises to $6', 'Bob calls $6', 'Hero calls $4', FLOP, 'Hero checks', 'Bob raises to $10']
    expect(pickFocusOpponent({ log, opponents: [opp('Ann'), opp('Bob')] })).toEqual({ name: 'Bob', reason: 'bettor' })
  })
  it('else the last raiser from an earlier street', () => {
    const log = ['--- PREFLOP ---', 'Ann raises to $6', 'Bob calls $6', 'Hero calls $4', FLOP, 'Hero checks']
    expect(pickFocusOpponent({ log, opponents: [opp('Ann'), opp('Bob')] })).toEqual({ name: 'Ann', reason: 'aggressor' })
  })
  it('never a player who has folded', () => {
    const log = ['--- PREFLOP ---', 'Ann raises to $6', 'Bob calls $6', 'Hero raises to $20', 'Ann folds']
    expect(pickFocusOpponent({ log, opponents: [opp('Ann', { folded: true }), opp('Bob')] })).toEqual({ name: 'Bob', reason: 'caller' })
  })
  it('a limper when nobody has raised', () => {
    const log = ['--- PREFLOP ---', 'Ann calls $2', 'Bob folds']
    expect(pickFocusOpponent({ log, opponents: [opp('Ann'), opp('Bob', { folded: true })] })).toEqual({ name: 'Ann', reason: 'caller' })
  })
  it('the only opponent left, then whoever is acting, then nobody', () => {
    expect(pickFocusOpponent({ log: [], opponents: [opp('Ann'), opp('Bob', { folded: true })] })).toEqual({ name: 'Ann', reason: 'only' })
    expect(pickFocusOpponent({ log: [], opponents: [opp('Ann'), opp('Bob', { acting: true })] })).toEqual({ name: 'Bob', reason: 'acting' })
    expect(pickFocusOpponent({ log: [], opponents: [opp('Ann'), opp('Bob')] })).toBeNull()
    expect(pickFocusOpponent({ log: [], opponents: [opp('Ann', { folded: true })] })).toBeNull()
  })
})
