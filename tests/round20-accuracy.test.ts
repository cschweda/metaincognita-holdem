/**
 * Round 20: what the coach says a hand is worth, two bot leaks, the upright
 * table for phones, and how stakes are written.
 */
import { describe, it, expect } from 'vitest'
import config from '../holdem.config'
import { handEquityVsRange } from '../app/utils/rangeEquity'
import { EQUITY_ROWS, EQUITY_WIDTHS } from '../app/utils/equityTable'
import { ALL_HANDS, handIndexAt, handPercentile } from '../app/utils/ranges'
import { handStrength, describeHand, detectDraws } from '../app/utils/handAnalysis'
import { decideBotAction, type DecisionContext } from '../app/utils/botDecision'
import { getUprightSeat } from '../app/utils/seats'
import { money, stakeLabel } from '../app/utils/chipFormat'
import { mulberry32 } from '../app/utils/rng'
import type { Card, Suit } from '../app/utils/cards'

const SUIT: Record<string, Suit> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }
const RANK: Record<string, number> = { T: 10, J: 11, Q: 12, K: 13, A: 14 }
const cards = (s: string): Card[] => s.split(' ').map(x => ({ rank: RANK[x[0]!] ?? parseInt(x[0]!, 10), suit: SUIT[x[1]!]! }))
const hole = (s: string) => cards(s) as [Card, Card]

describe('the equity table', () => {
  const eq = (h: string, width: number) => handEquityVsRange(handPercentile(hole(h)), width)

  it('has a row for every hand and a figure for every width', () => {
    expect(EQUITY_ROWS).toHaveLength(ALL_HANDS.length)
    for (const r of EQUITY_ROWS) expect(r).toMatch(new RegExp(`^\\d{${2 * EQUITY_WIDTHS.length}}$`))
  })
  it('finds the hand a percentile belongs to', () => {
    for (const h of ['As Ah', 'Js Ts', '2s 2h', '7s 2h']) {
      expect(EQUITY_ROWS[handIndexAt(handPercentile(hole(h)))]).toBeDefined()
    }
    expect(ALL_HANDS[handIndexAt(handPercentile(hole('Js Ts')))]).toBe('JTs')
    expect(ALL_HANDS[handIndexAt(1)]).toBe('72o')
  })
  it('agrees with figures any equity calculator gives', () => {
    expect(eq('As Ah', 1)).toBe(85)
    expect(Math.abs(eq('Ks Kh', 1) - 82)).toBeLessThanOrEqual(1)
    expect(Math.abs(eq('7s 2h', 1) - 35)).toBeLessThanOrEqual(1)
    expect(Math.abs(eq('2s 2h', 1) - 50)).toBeLessThanOrEqual(1)
  })
  it('does not flatter jack-ten suited: about 40% against a top-20% range, not 53%', () => {
    expect(eq('Js Ts', 0.2)).toBeGreaterThan(36)
    expect(eq('Js Ts', 0.2)).toBeLessThan(44)
  })
})

describe('a pair on the board belongs to everybody', () => {
  const cases: [string, string, string][] = [
    ['Qs Qh', 'Kd Kc 9d 9s 2c', 'top-pair'],   // was air: folded to half the pot
    ['Qs Qh', 'Kd Kc 9d 5s 2c', 'top-pair'],
    ['Ks Qh', '5d 5c 3d 3s Kc', 'top-pair'],
    ['Qs Qh', 'Kd Kc 9d 9s Ac', 'weak-pair'],
    ['As 2h', 'Kd Kc 9d 9s 2c', 'air'],        // the pair of twos does not play
    ['8s 7h', 'Kd Kc 9d 9s 2c', 'air'],
    ['4s 4h', 'Kd Kc Ks 9s 5c', 'weak-pair'],  // kings full in name only
    ['9d 9h', 'Kd Kc 9s 5s 2c', 'strong'],
    ['Js Jh', 'Kd 9c 5s', 'weak-pair'],
  ]
  for (const [h, b, want] of cases) it(`${h} on ${b} is ${want}`, () => expect(handStrength(hole(h), cards(b))).toBe(want))
})

describe('hand names', () => {
  const cases: [string, string, string][] = [
    ['Ks 3h', 'Kd 9c 5s', 'Top Pair, 3-kicker'],        // said "9-kicker", a board card
    ['9s 3h', 'Kd 9c 5s 2h', 'Middle Pair of 9s'],
    ['5s 3h', 'Kd 9c 5d 2h', 'Third Pair of 5s'],
    ['2s 3h', 'Kd 9c 5d 2h', 'Bottom Pair of 2s'],
    ['Ts Th', 'Kd 9c 5d', 'Pocket 10s, under the board\'s K'],
  ]
  for (const [h, b, want] of cases) it(want, () => expect(describeHand(hole(h), cards(b))).toBe(want))

  it('tells a double gutshot from an open-ended draw', () => {
    const straight = (h: string, b: string) => detectDraws(hole(h), cards(b), { strict: true }).find(d => d.type.includes('straight'))
    expect(straight('8s 7h', '5d 9c Jd')).toMatchObject({ type: 'Double gutshot straight draw', outs: 8 })
    expect(straight('8s 7h', '6d 9c Kd')).toMatchObject({ type: 'Open-ended straight draw', outs: 8 })
    expect(straight('4s 3h', '2d 5c Kd')).toMatchObject({ type: 'Open-ended straight draw', outs: 8 })
    expect(straight('8s 7h', '5d 9c Kd')).toMatchObject({ type: 'Gutshot straight draw', outs: 4 })
  })
})

describe('bots', () => {
  const sam = config.personas.find(p => p.name === 'Solid Sam')!
  const rate = (ctx: Partial<DecisionContext>, type: string, n = 2000) => {
    const rng = mulberry32(7)
    let k = 0
    for (let i = 0; i < n; i++) if (decideBotAction(sam, { bb: 2, currentBet: 0, playerBet: 0, ...ctx, rng } as DecisionContext).type === type) k++
    return k / n
  }
  it('top pair calls a flop shove for 4.5 times the pot most of the time, and no pair hardly ever', () => {
    const shove = { street: 'flop' as const, toCall: 54, pot: 66, currentBet: 54, chips: 54, numActivePlayers: 2, position: 'BTN', facingAllIn: true, community: cards('Kd 9c 4s') }
    expect(rate({ ...shove, holeCards: hole('Ks Qh') }, 'fold')).toBeLessThan(0.35)
    expect(rate({ ...shove, holeCards: hole('8s 6h') }, 'fold')).toBeGreaterThan(0.85)
  })
  it('the same bet with chips left behind, and more betting to come, folds top pair far more often', () => {
    const spot = { street: 'flop' as const, toCall: 54, pot: 66, currentBet: 54, numActivePlayers: 2, position: 'BTN', community: cards('Kd 9c 4s'), holeCards: hole('Ks Qh') }
    expect(rate({ ...spot, chips: 2000 }, 'fold')).toBeGreaterThan(rate({ ...spot, chips: 54 }, 'fold') + 0.2)
    // The bettor all-in counts too, whatever the bot has behind
    expect(rate({ ...spot, chips: 2000, facingAllIn: true }, 'fold')).toBeLessThan(0.35)
  })
  it('there is no cliff just short of all-in: one chip less is not a better bluff', () => {
    const spot = { street: 'flop' as const, pot: 66, currentBet: 54, numActivePlayers: 2, position: 'BTN', community: cards('Kd 9c 4s'), holeCards: hole('Ks Qh'), toCall: 54 }
    expect(Math.abs(rate({ ...spot, chips: 55 }, 'fold') - rate({ ...spot, chips: 54 }, 'fold'))).toBeLessThan(0.05)
  })
  it('the big blind defends its better hands against a small raise with one caller, and only those', () => {
    const bb = { street: 'preflop' as const, raiseLevel: 1, toCall: 3, pot: 13, currentBet: 5, playerBet: 2, chips: 198, position: 'BB' }
    const one = { ...bb, numActivePlayers: 3, preflopCallers: 1 }
    const q9 = hole('Qs 9s')
    expect(rate({ ...one, holeCards: q9 }, 'fold')).toBe(0)
    expect(rate({ ...one, holeCards: hole('Js 5h') }, 'fold')).toBeGreaterThan(0.9)
  })
})

describe('the upright table', () => {
  // Pixels: a 360px phone's table, at the least height each size is given
  const W = 336
  for (let n = 2; n <= 8; n++) {
    it(`${n} players: no seat touches another, the board or the pot`, () => {
      const H = n >= 7 ? 464 : 400
      const px = (p: { x: number; y: number }, w: number, h: number) => {
        const x = Math.min(Math.max(p.x / 100 * W, 44), W - 44)
        const y = p.y / 100 * H
        return { l: x - w / 2, r: x + w / 2, t: y - h / 2, b: y + h / 2 }
      }
      const boxes = Array.from({ length: n }, (_, i) => px(getUprightSeat(i, n).seat, i === 0 ? 108 : 86, i === 0 ? 112 : 74))
      boxes.push(px({ x: 50, y: 50 }, 256, 68), px({ x: 50, y: 40 }, 100, 20))
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const [a, b] = [boxes[i]!, boxes[j]!]
          expect(Math.min(a.r, b.r) - Math.max(a.l, b.l) > 2 && Math.min(a.b, b.b) - Math.max(a.t, b.t) > 2, `${i} and ${j}`).toBe(false)
        }
      }
    })
  }
  it('runs clockwise from the hero: up the left, down the right', () => {
    const seats = Array.from({ length: 6 }, (_, i) => getUprightSeat(i, 6).seat)
    expect(seats.map(s => (s.x < 50 ? 'L' : s.x > 50 ? 'R' : '-')).join('')).toBe('-LL-RR')
    expect(seats[1]!.y).toBeGreaterThan(seats[2]!.y)
    expect(seats[4]!.y).toBeLessThan(seats[5]!.y)
  })
})

describe('money', () => {
  it('has thousands separators, and cents only when there are any', () => {
    expect(money(60000)).toBe('$60,000')
    expect(money(150)).toBe('$150')
    expect(money(1234.5)).toBe('$1,234.50')
  })
  it('names a stake the way a card room does', () => {
    expect(stakeLabel(0.25, 0.5)).toBe('$0.25/$0.50')
    expect(stakeLabel(2.5, 5)).toBe('$2.50/$5')
    expect(stakeLabel(25, 50)).toBe('$25/$50')
  })
})
