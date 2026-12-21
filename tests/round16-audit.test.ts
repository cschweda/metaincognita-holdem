import { describe, it, expect } from 'vitest'
import { analyzeHand, estimateEquity } from '../app/utils/handAnalysis'
import { coachAdvice } from '../app/utils/coach'
import type { OpponentRead } from '../app/utils/opponentRead'
import { mulberry32 } from '../app/utils/rng'
import type { Card, Suit } from '../app/utils/cards'

const SUITS: Record<string, Suit> = { h: 'hearts', d: 'diamonds', c: 'clubs', s: 'spades' }
const RANKS: Record<string, number> = { T: 10, J: 11, Q: 12, K: 13, A: 14 }
const C = (s: string): Card => ({ rank: RANKS[s[0]!] ?? Number(s[0]), suit: SUITS[s[1]!]! })
const B = (...s: string[]) => s.map(C)
const H = (a: string, b: string): [Card, Card] => [C(a), C(b)]

describe('Round 16: a tied pot is shared by everyone who ties', () => {
  const royal = B('As', 'Ks', 'Qs', 'Js', 'Ts')

  it('pays 1/k of the pot on a board everybody plays', () => {
    expect(estimateEquity(H('2h', '3d'), royal, 1, 50, mulberry32(1))).toBeCloseTo(50)
    expect(estimateEquity(H('2h', '3d'), royal, 3, 50, mulberry32(1))).toBeCloseTo(25)
    expect(estimateEquity(H('2h', '3d'), royal, 7, 50, mulberry32(1))).toBeCloseTo(12.5)
  })

  it('does not call a three-way chop on the board a 40% hand', () => {
    // Queens full of nines is on the board: only a queen or a pair of tens or better beats it
    const eq = estimateEquity(H('Ah', '3d'), B('Qc', 'Qd', 'Qs', '9h', '9c'), 3, 20000, mulberry32(5))
    expect(eq).toBeGreaterThan(18)
    expect(eq).toBeLessThan(23)
  })
})

describe('Round 16: the coach writes whole sentences about an opponent', () => {
  const read = (type: OpponentRead['type'], label: string): OpponentRead =>
    ({ name: 'Dom Twan', type, label, tone: 'aggressive', summary: '', exploit: '', confidence: 'good', hands: 200 } as unknown as OpponentRead)
  const note = (r: OpponentRead) => {
    const hole = H('8s', '7d')
    const board = B('Kc', '7h', '2s')
    const a = analyzeHand(hole, board, 'flop', 1, 'BTN', 10, mulberry32(7), 30, { heroChips: 200, bb: 2 })
    return coachAdvice(a, {
      street: 'flop', position: 'BTN', pot: 30, toCall: 10, heroBet: 0, heroChips: 200, bb: 2,
      minRaise: 20, canRaise: true, opponent: r, opponentsInHand: 1,
    }).opponentNote
  }

  it('adds "is" before a description, and not before a verb', () => {
    expect(note(read('lag', 'loose and aggressive'))).toMatch(/^Dom Twan is loose and aggressive, so /)
    expect(note(read('maniac', 'raises constantly'))).toMatch(/^Dom Twan raises constantly, so /)
  })
})
