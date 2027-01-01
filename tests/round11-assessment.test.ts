/**
 * Round 11 (2026-12-12): the assessment that played the app instead of
 * reading it. Each block pins one thing it found.
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { analyzeHand, handStrength, recommend } from '../app/utils/handAnalysis'
import { coachAdvice, type CoachContext } from '../app/utils/coach'
import { raisesFacedThisStreet } from '../app/utils/opponentRead'
import { uncalledBet, calculateSidePots } from '../app/utils/sidePots'
import { signedMoney } from '../app/utils/chipFormat'
import type { Card } from '../app/utils/cards'
import { mulberry32 } from '../app/utils/rng'
import config from '../holdem.config'

const R: Record<string, number> = { A: 14, K: 13, Q: 12, J: 11, T: 10 }
const SUIT: Record<string, Card['suit']> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }
const c = (s: string): Card => ({ rank: R[s[0]!] ?? parseInt(s[0]!, 10), suit: SUIT[s[1]!]! })
const H = (a: string, b: string): [Card, Card] => [c(a), c(b)]
const B = (...xs: string[]) => xs.map(c)

/** The coach's advice for a postflop spot against one opponent. */
function advise(hole: [Card, Card], board: Card[], o: { pot: number; toCall: number; heroBet?: number; heroChips?: number; raisesFaced?: number }) {
  const street = board.length === 3 ? 'flop' : board.length === 4 ? 'turn' : 'river'
  const heroChips = o.heroChips ?? 300
  const a = analyzeHand(hole, board, street, 1, 'BB', o.toCall, mulberry32(7), o.pot, { heroChips, bb: 2, raisesFaced: o.raisesFaced })
  const ctx: CoachContext = {
    street, position: 'BB', pot: o.pot, toCall: o.toCall, heroBet: o.heroBet ?? 0, heroChips, bb: 2,
    minRaise: Math.max((o.toCall + (o.heroBet ?? 0)) * 2, 4), canRaise: true, opponent: null, opponentsInHand: 1, raisesFaced: o.raisesFaced,
  }
  return { analysis: a, advice: coachAdvice(a, ctx) }
}

describe('1. what the hole cards really add to the board', () => {
  const cases: [string, [Card, Card], Card[], string][] = [
    ['second pair', H('Qd', 'Jc'), B('9h', 'Ad', 'Qc'), 'weak-pair'],
    ['top pair', H('Ad', 'Jc'), B('9h', 'As', 'Qc'), 'top-pair'],
    ['an overpair', H('Kd', 'Kc'), B('9h', '7s', '2c'), 'top-pair'],
    ['a pocket pair under the board', H('5d', '5c'), B('9h', '7s', '2c'), 'weak-pair'],
    ['two pair with both hole cards', H('Qd', '9c'), B('9h', 'Ad', 'Qc'), 'two-pair'],
    ['"two pair" on a paired board is one pair', H('Qd', 'Jc'), B('9h', '9d', 'Qc'), 'top-pair'],
    ['a pair that is on the board is nothing', H('Kd', 'Jc'), B('9h', '9d', '4c'), 'air'],
    ['two pair that are both on the board is nothing', H('Ad', 'Jc'), B('9h', '9d', '4c', '4s'), 'air'],
    ['a set', H('9s', '9c'), B('9h', 'Ad', 'Qc'), 'strong'],
    ['trips on the board is no hand', H('Kd', 'Jc'), B('9h', '9d', '9c'), 'air'],
    ['a straight made with a hole card', H('Td', '2c'), B('9h', 'Jd', 'Qc', 'Ks'), 'strong'],
    ['a straight that is all on the board', H('2d', '3c'), B('9h', 'Td', 'Jc', 'Qs', 'Kh'), 'air'],
    ['a flush draw is not a made hand', H('Ah', '5h'), B('9h', 'Kh', '2c'), 'air'],
  ]
  for (const [name, hole, board, want] of cases) {
    it(`${name} is ${want}`, () => expect(handStrength(hole, board)).toBe(want))
  }
})

describe('2. the coach does not put a stack in with one pair', () => {
  // The hand that busted the hero: Q-J on 9-A-Q, bet, raised, re-raised, raised again.
  const hole = H('Qd', 'Jc'), board = B('9h', 'Ad', 'Qc')

  it('raised after betting second pair: does not raise back', () => {
    const { advice } = advise(hole, board, { pot: 43, toCall: 15, heroBet: 8, heroChips: 332, raisesFaced: 1 })
    expect(advice.action).not.toBe('RAISE')
    expect(advice.action).toBe('FOLD')
  })

  it('raised twice: folds, and never goes all-in', () => {
    const { advice } = advise(hole, board, { pot: 236, toCall: 86, heroBet: 69, heroChips: 271, raisesFaced: 2 })
    expect(advice.action).toBe('FOLD')
    expect(advice.isAllIn).toBe(false)
    expect(advice.reasoning).toMatch(/raised 2 times/)
  })

  it('top pair calls one raise and folds to a second', () => {
    const tp = H('Ad', 'Jc'), b = B('9h', 'As', '4c')
    expect(advise(tp, b, { pot: 43, toCall: 15, heroBet: 8, raisesFaced: 1 }).advice.action).toBe('CALL')
    expect(advise(tp, b, { pot: 236, toCall: 86, heroBet: 69, raisesFaced: 2 }).advice.action).toBe('FOLD')
  })

  it('a set still raises back', () => {
    const { advice } = advise(H('9s', '9c'), board, { pot: 43, toCall: 15, heroBet: 8, raisesFaced: 1 })
    expect(advice.action).toBe('RAISE')
  })

  it('two pair raises back once and calls a second raise', () => {
    const tp = H('Qs', '9c')
    expect(advise(tp, board, { pot: 43, toCall: 15, heroBet: 8, raisesFaced: 1 }).advice.action).toBe('RAISE')
    expect(advise(tp, board, { pot: 236, toCall: 86, heroBet: 69, raisesFaced: 2 }).advice.action).toBe('CALL')
  })

  it('a flush draw may call a raise at the right price, never raise it', () => {
    const { advice } = advise(H('Ah', '5h'), B('9h', 'Kh', '2c'), { pot: 43, toCall: 15, heroBet: 8, raisesFaced: 1 })
    expect(advice.action).toBe('CALL')
  })

  it('a pair below top pair does not raise a bet, and top pair does not raise a river bet', () => {
    expect(advise(hole, board, { pot: 30, toCall: 10 }).advice.action).not.toBe('RAISE')
    const river = advise(H('Ad', 'Jc'), B('9h', 'As', '4c', '7d', '2s'), { pot: 60, toCall: 20 })
    expect(river.advice.action).toBe('CALL')
  })
})

describe('3. the coach does not call with nothing, or call big bets with a small pair', () => {
  it('no pair and no draw folds to a bet, whatever the equity against random hands says', () => {
    const { analysis, advice } = advise(H('Kd', 'Jc'), B('9h', '6d', '2c'), { pot: 30, toCall: 10 })
    expect(analysis.strength).toBe('air')
    expect(analysis.equityVsRange).toBeGreaterThan(analysis.potOddsNeeded) // on equity alone it was a call
    expect(advice.action).toBe('FOLD')
  })

  it('a flush draw still calls', () => {
    expect(advise(H('Ah', '5h'), B('9h', 'Kh', '2c'), { pot: 30, toCall: 10 }).advice.action).not.toBe('FOLD')
  })

  it('a gutshot calls a small bet and folds to a big one', () => {
    const hole = H('Jd', 'Tc'), board = B('8h', '7d', '2c') // any 9
    expect(advise(hole, board, { pot: 24, toCall: 4 }).advice.action).toBe('CALL')
    expect(advise(hole, board, { pot: 40, toCall: 20 }).advice.action).toBe('FOLD')
  })

  it('second pair calls half the pot and folds to a pot-sized bet', () => {
    const hole = H('Qd', 'Jc'), board = B('9h', 'Ad', 'Qc')
    expect(advise(hole, board, { pot: 30, toCall: 10 }).advice.action).toBe('CALL')
    expect(advise(hole, board, { pot: 60, toCall: 30 }).advice.action).toBe('FOLD')
  })

  it('a pair below top pair bets the flop but checks the turn and river', () => {
    const hole = H('Qd', 'Jc')
    expect(advise(hole, B('9h', 'Ad', 'Qc', '4s'), { pot: 30, toCall: 0 }).advice.action).toBe('CHECK')
    expect(advise(hole, B('9h', 'Ad', 'Qc', '4s', '2d'), { pot: 30, toCall: 0 }).advice.action).toBe('CHECK')
  })

  it('without the made-hand information recommend() answers as before (older callers)', () => {
    expect(recommend('flop', 80, [], null, 5, 'BTN', true, 25).action).toBe('RAISE')
  })
})

describe('1b. preflop: a pot raised twice or more', () => {
  const pre = (chen: number, raises: number, needed = 30) => recommend('preflop', 50, [], null, chen, 'BTN', true, needed, true, { preflopRaises: raises }).action
  it('facing a 3-bet: JJ+/AK-suited raise, TT/AK call, the rest fold', () => {
    expect(pre(12, 2)).toBe('RAISE')
    expect(pre(10, 2)).toBe('CALL')
    expect(pre(9, 2)).toBe('FOLD')
    expect(pre(7, 2)).toBe('FOLD')
  })
  it('a strong hand folds to a 3-bet shove it cannot call', () => {
    expect(pre(10, 2, 48)).toBe('FOLD')
  })
  it('facing a 4-bet: aces and kings raise, QQ/JJ/AK-suited call, tens fold', () => {
    expect(pre(16, 3)).toBe('RAISE')
    expect(pre(14, 3)).toBe('CALL')
    expect(pre(12, 3)).toBe('CALL')
    expect(pre(10, 3)).toBe('FOLD')
  })
  it('a single raise is judged as before', () => {
    expect(pre(10, 1)).toBe('RAISE')
    expect(pre(8, 1)).toBe('CALL')
  })
})

describe('raises faced on this street, read from the hand log', () => {
  const names = ['Hero', 'Ann', 'Bob']
  const log = (...lines: string[]) => ['--- PREFLOP ---', 'Ann raises to $6', 'Hero calls $6', '--- FLOP: A♠ 10♦ 7♣ ---', ...lines]
  it('is 0 when the hero faces a first bet', () => {
    expect(raisesFacedThisStreet(log('Ann raises to $8'), names, 'Hero')).toBe(0)
  })
  it('is 1 when the hero bet and was raised', () => {
    expect(raisesFacedThisStreet(log('Hero raises to $8', 'Ann raises to $24'), names, 'Hero')).toBe(1)
  })
  it('is 2 when the hero raised back and was raised again', () => {
    expect(raisesFacedThisStreet(log('Hero raises to $8', 'Ann raises to $24', 'Hero raises to $70', 'Ann goes ALL-IN $200'), names, 'Hero')).toBe(2)
  })
  it('counts a raise behind the hero\'s call', () => {
    expect(raisesFacedThisStreet(log('Ann raises to $8', 'Hero calls $8', 'Bob raises to $30'), names, 'Hero')).toBe(1)
  })
  it('starts again on the next street and is 0 preflop', () => {
    expect(raisesFacedThisStreet([...log('Hero raises to $8', 'Ann raises to $24', 'Hero calls $16'), '--- TURN: 2♣ ---', 'Ann raises to $40'], names, 'Hero')).toBe(0)
    expect(raisesFacedThisStreet(['--- PREFLOP ---', 'Hero raises to $6', 'Ann raises to $20'], names, 'Hero')).toBe(0)
  })
  it('survives a tampered log', () => {
    expect(raisesFacedThisStreet([null as unknown as string, ...log('Hero raises to $8', 5 as unknown as string, 'Ann raises to $24')], names, 'Hero')).toBe(1)
  })
})

describe('4. a bet nobody matched goes back to the bettor', () => {
  const p = (id: number, totalInvested: number, folded = false) => ({ id, totalInvested, folded })
  it('a shove into a shorter stack: only the matched part is the pot', () => {
    // Hero all-in for 346, the bot has put in 854
    expect(uncalledBet([p(0, 346), p(1, 854)])).toEqual({ id: 1, amount: 508 })
  })
  it('a bet everyone folded to', () => {
    expect(uncalledBet([p(0, 60), p(1, 10, true), p(2, 10, true)])).toEqual({ id: 0, amount: 50 })
  })
  it('nothing to return when the top bet was called', () => {
    expect(uncalledBet([p(0, 100), p(1, 100), p(2, 40, true)])).toBeNull()
  })
  it('chips a folded player put in beyond the others stay in the pot', () => {
    expect(uncalledBet([p(0, 100, true), p(1, 60), p(2, 60)])).toBeNull()
  })
  it('after the return, the pots add up to what is left and the bettor is not paid twice', () => {
    const players = [{ id: 0, totalInvested: 346, folded: false, holeCards: null }, { id: 1, totalInvested: 854, folded: false, holeCards: null }]
    const back = uncalledBet(players)!
    players[back.id]!.totalInvested -= back.amount
    const pots = calculateSidePots(players)
    expect(pots.reduce((s, x) => s + x.amount, 0)).toBe(692)
    expect(pots).toHaveLength(1)
    expect(uncalledBet(players)).toBeNull() // a second call returns nothing
  })
  it('the engine returns it at an all-in runout and when the hand ends, on both table pages', () => {
    const engine = readFileSync('app/composables/useGameEngine.ts', 'utf-8')
    expect(engine).toMatch(/if \(gs\.activeNonAllIn\.value\.length <= 1\) \{\s*\n\s*returnUncalledBet\(\)/)
    expect(engine).toMatch(/if \(p\.id === 0\) gs\.heroTotalWagered\.value -= back\.amount/)
    for (const page of ['app/pages/index.vue', 'app/pages/replay.vue']) {
      const src = readFileSync(page, 'utf-8')
      const end = src.slice(src.indexOf('function endHand() {'))
      expect(end.indexOf('engine.returnUncalledBet()'), page).toBeGreaterThan(0)
      expect(end.indexOf('engine.returnUncalledBet()'), page).toBeLessThan(end.indexOf('gs.pot.value'))
    }
  })
})

describe('5. a bot that goes broke buys back in', () => {
  const src = readFileSync('app/pages/index.vue', 'utf-8')
  it('is on by default, and off in career mode', () => {
    expect(config.session.botRebuyEnabled).toBe(true)
    expect(src).toMatch(/const botsRebuy = computed\(\(\) => config\.session\.botRebuyEnabled && !careerMode\.value\)/)
  })
  it('the deal gives a busted bot a starting stack and cards', () => {
    expect(src).toMatch(/const rebuying = Array\.from\(\{ length: count \}, \(_, i\) => i > 0 && botsRebuy\.value && !!gs\.playerStates\.value\[i\]\?\.eliminated\)/)
    expect(src).toMatch(/rebuying\[i\] \? startingStack\.value : prevState\.eliminated \? 0 : prevState\.chips/)
    expect(src).toMatch(/!gs\.playerStates\.value\[i\]\?\.eliminated \|\| rebuying\[i\]!/)
  })
  it('the table is never "cleared" while bots can come back', () => {
    expect(src).toMatch(/const tableCleared = computed\(\(\) =>\s*\n\s*!botsRebuy\.value/)
  })
})

describe('display', () => {
  it('money with a sign puts the sign before the dollar', () => {
    expect(signedMoney(-346)).toBe('−$346')
    expect(signedMoney(12)).toBe('+$12')
    expect(signedMoney(0)).toBe('$0')
    expect(signedMoney(-2.5)).toBe('−$2.50')
    expect(signedMoney(-3.14159, 1)).toBe('−$3.1')
  })
  it('no template or helper builds "$-5" any more', () => {
    for (const f of ['app/components/StatsPanel.vue', 'app/pages/index.vue', 'app/pages/replay.vue', 'app/pages/career.vue', 'app/composables/useStatsData.ts']) {
      expect(readFileSync(f, 'utf-8'), f).not.toMatch(/\? '\+' : ''\s*\}\}?\s*\$/)
    }
  })
  it('heads-up, the commentary says "One opponent"', () => {
    const src = readFileSync('app/composables/useCommentary.ts', 'utf-8')
    expect(src).toContain("playerCount - 1 === 1 ? 'One opponent to get through.'")
  })
  it('the opponent\'s read wraps instead of being cut off, and the opponent card gives way to the hand log', () => {
    const card = readFileSync('app/components/OpponentCard.vue', 'utf-8')
    expect(card).not.toMatch(/min-w-0 truncate text-base/)
    expect(card).toMatch(/<PanelCard id="opponent" title="About this opponent" shrink>/)
  })
  it('the status line is centred, so tall thinking notes do not reach the hero\'s seat', () => {
    const src = readFileSync('app/pages/index.vue', 'utf-8')
    expect(src).toMatch(/fit:h-\[3\.25rem\] tight:h-\[2\.5rem\]! fit:shrink-0 fit:flex-nowrap fit:items-center/)
  })
})
