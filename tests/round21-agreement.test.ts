/**
 * Round 21: the coach, the numbers panel and the range chart say the same
 * thing before the flop; an all-in turns the hands up and shows the odds; and
 * amounts at the small stakes are written in full.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as vue from 'vue'
import { nextTick, ref } from 'vue'
import type { Card } from '../app/utils/cards'
import { analyzeHand } from '../app/utils/handAnalysis'
import { callOdds, coachAdvice, isCallForStack, type CoachContext } from '../app/utils/coach'
import { ALL_HANDS, getOpenRange, handPercentile } from '../app/utils/ranges'
import { assignPositions } from '../app/utils/seats'
import { runoutOdds } from '../app/utils/runoutOdds'
import { handLogView, opensBetting } from '../app/utils/handLogView'
import { mulberry32 } from '../app/utils/rng'
import { useGameState } from '../app/composables/useGameState'
import { useGameEngine } from '../app/composables/useGameEngine'
import { useCommentary } from '../app/composables/useCommentary'

// The composables rely on Nuxt's auto-imports
for (const k of ['ref', 'computed', 'watch', 'readonly', 'nextTick'] as const) vi.stubGlobal(k, vue[k])

const V: Record<string, number> = { A: 14, K: 13, Q: 12, J: 11, T: 10 }
const rank = (c: string) => V[c] ?? Number(c)
const SUIT: Record<string, string> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }
const C = (t: string) => ({ rank: rank(t[0]!), suit: SUIT[t[1]!] }) as Card
const H = (a: string, b: string) => [C(a), C(b)] as [Card, Card]
const ofClass = (h: string) => H(`${h[0]}s`, `${h[1]}${h[2] === 's' ? 's' : 'h'}`)

function advise(hole: [Card, Card], o: Partial<CoachContext> = {}, opponents = 2) {
  const ctx: CoachContext = {
    street: 'preflop', position: 'CO', pot: 3, toCall: 2, heroBet: 0, heroChips: 200, bb: 2, minRaise: 4, canRaise: true,
    preflop: { raises: 0, limpers: 0, callers: 0, heroRaised: false, allIns: 0 }, handPct: handPercentile(hole), tablePlayers: 6, ...o,
  }
  const a = analyzeHand(hole, [], 'preflop', opponents, ctx.position, ctx.toCall, mulberry32(1), ctx.pot, { bb: 2, heroChips: ctx.heroChips, preflopRaises: ctx.preflop!.raises })
  return { a, ctx, adv: coachAdvice(a, ctx) }
}

describe('first in, the coach raises the hands the chart lights up and folds the rest', () => {
  for (const players of [2, 3, 4, 5, 6, 8]) {
    it(`${players}-handed, every seat and every starting hand`, () => {
      for (const position of assignPositions(players, 0).filter(p => p !== 'BB')) {
        const lit = new Set(getOpenRange(position, players).hands)
        const sb = position.endsWith('SB')
        for (const h of ALL_HANDS) {
          const { adv } = advise(ofClass(h), { position, tablePlayers: players, toCall: sb ? 1 : 2, heroBet: sb ? 1 : 0 })
          expect(adv.action, `${h} ${position} ${players}-handed`).toBe(lit.has(h) ? 'RAISE' : 'FOLD')
        }
      }
    }, 120_000)
  }
  it('the first seat opens wider the fewer players are behind it', () => {
    const pct = (n: number) => getOpenRange('UTG', n).percentage
    expect(pct(4)).toBeGreaterThan(pct(5))
    expect(pct(5)).toBeGreaterThan(pct(6))
    expect(pct(8)).toBe(pct(6))
  })
})

describe('the numbers panel never contradicts the coach', () => {
  const spots: [string, Partial<CoachContext>][] = [
    ['first in', {}],
    ['facing an open', { pot: 9, toCall: 6, preflop: { raises: 1, limpers: 0, callers: 0, heroRaised: false, allIns: 0 } }],
    ['the big blind facing an open', { position: 'BB', pot: 9, toCall: 4, heroBet: 2, heroChips: 198, preflop: { raises: 1, limpers: 0, callers: 0, heroRaised: false, allIns: 0 } }],
    ['facing a 3-bet', { pot: 24, toCall: 11, heroBet: 5, heroChips: 195, preflop: { raises: 2, limpers: 0, callers: 0, heroRaised: true, allIns: 0 } }],
    ['facing a shove', { pot: 203, toCall: 198, heroBet: 2, heroChips: 198, preflop: { raises: 1, limpers: 0, callers: 0, heroRaised: false, allIns: 1 } }],
  ]
  it.each(spots)('%s', (_, o) => {
    for (const h of ALL_HANDS) {
      const { a, ctx, adv } = advise(ofClass(h), o)
      const allIn = isCallForStack(ctx.toCall, ctx.heroChips)
      const p = ctx.preflop!
      const odds = callOdds({
        street: 'preflop', equity: a.equityVsRange, needed: a.potOddsNeeded, allInCall: allIn, action: adv.action,
        raisers: p.raises ? { handPct: ctx.handPct!, raises: p.raises, callers: p.callers, betBB: (ctx.toCall + ctx.heroBet) / 2, allIn, allIns: p.allIns } : null,
      })!
      if (adv.action === 'FOLD') expect(odds.verdict, h).not.toBe('pass')
      else expect(odds.verdict, h).not.toBe('fail')
      if (!allIn) expect(odds.showEV, h).toBe(false) // three more rounds of betting are not in the figure
    }
  }, 120_000)
  it('after the flop a price the coach folds to is not called a good one, nor the reverse', () => {
    const post = { street: 'flop', needed: 30, allInCall: false }
    expect(callOdds({ ...post, equity: 40, action: 'CALL' })!.verdict).toBe('pass')
    expect(callOdds({ ...post, equity: 20, action: 'FOLD' })!.verdict).toBe('fail')
    const a = callOdds({ ...post, equity: 40, action: 'FOLD' })!
    const b = callOdds({ ...post, equity: 20, action: 'CALL' })!
    expect([a.verdict, b.verdict]).toEqual(['open', 'open'])
    expect(a.text).toBe(b.text) // the wording does not say which way the coach went
  })
})

describe('the odds of an all-in', () => {
  const sum = (x: number[]) => x.reduce((a, b) => a + b, 0)
  it('on the turn and river they are counted exactly', () => {
    // Nine flush cards out of 44 beat a pair of aces
    const turn = runoutOdds([H('As', 'Ad'), H('Kh', 'Qh')], [C('2h'), C('7h'), C('9c'), C('3s')])
    expect(turn[1]).toBeCloseTo(100 * 9 / 44, 5)
    expect(runoutOdds([H('As', 'Ad'), H('Kh', 'Qh')], [C('2h'), C('7h'), C('9c'), C('3s'), C('4h')])).toEqual([0, 100])
  })
  it('a shared board is split', () => {
    expect(runoutOdds([H('2s', '3d'), H('2h', '3c')], [C('Ts'), C('Jd'), C('Qc'), C('Kh'), C('As')])).toEqual([50, 50])
  })
  it('before the flop: aces over kings about 82%, the same each time', () => {
    const go = () => runoutOdds([H('As', 'Ad'), H('Kh', 'Kc')], [])
    expect(go()[0]).toBeGreaterThan(79)
    expect(go()[0]).toBeLessThan(85)
    expect(go()).toEqual(go())
    expect(sum(go())).toBeCloseTo(100, 6)
  })
  it('three players add up to 100', () => {
    expect(sum(runoutOdds([H('As', 'Ad'), H('Kh', 'Kc'), H('7d', '8d')], [C('9d'), C('Td'), C('2c')]))).toBeCloseTo(100, 6)
  })
})

describe('the table during an all-in', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })
  function table(actions: { type: string; amount?: number }[], chips = [200, 200, 200]) {
    const bb = ref(2)
    const gs = useGameState(bb)
    let ended = false
    const engine = useGameEngine({
      gameState: gs, bb, sb: ref(1), positions: ref(['D/BTN', 'SB', 'BB']),
      makeBotDecision: () => (actions.shift() ?? { type: 'fold' }) as never,
      onEndHand: () => { ended = true; gs.street.value = 'showdown' },
      botDelay: { min: 1000, max: 1000, heroFoldedMin: 100, heroFoldedMax: 100 },
    })
    gs.playerStates.value = chips.map((n, i) => ({
      id: i, name: i ? `Bot${i}` : 'Hero', chips: n, holeCards: [{ rank: 2 + i, suit: 'hearts' }, { rank: 9 + i, suit: 'spades' }],
      folded: false, eliminated: false, isHero: i === 0, lastAction: null, currentBetAmount: 0, betThisRound: 0, totalInvested: 0,
      tilt: { severity: 0, handsRemaining: 0 }, tiltMultiplier: 1,
    })) as never
    gs.allCommunity.value = [2, 5, 8, 11, 13].map(r => ({ rank: r, suit: 'clubs' })) as never
    gs.resetGameState()
    gs.handActionLog.value = ['--- DEAL ---', '--- PREFLOP ---']
    engine.postBlindsAndStartBetting()
    return { gs, engine, ended: () => ended }
  }
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('turns the hands up once the last call is in, before any more cards', async () => {
    const t = table([{ type: 'call' }, { type: 'fold' }])
    await pass(1500)
    t.engine.handleRaise(200)
    expect(t.gs.runout.value).toBe(false)
    expect(t.gs.activeSeat.value).toBe(-1) // "Hero is thinking" after the hero's own shove
    await pass(1450)
    expect(t.gs.runout.value).toBe(false) // one player has still to answer: nothing is shown
    await pass(1000)
    expect(t.gs.runout.value).toBe(true)
    expect(t.gs.street.value).toBe('preflop')
    await pass(1700)
    expect(t.gs.street.value).toBe('flop')
    expect(t.ended()).toBe(false)
    await pass(6000)
    expect(t.ended()).toBe(true)
  })
  it('an ordinary hand is never turned up', async () => {
    const t = table([{ type: 'call' }, { type: 'check' }])
    await pass(1500)
    t.engine.handleCall()
    await pass(4000)
    expect(t.gs.street.value).toBe('flop')
    expect(t.gs.runout.value).toBe(false)
  })
  it('a shove everyone folds to shows nothing', async () => {
    const t = table([{ type: 'fold' }, { type: 'fold' }])
    await pass(1500)
    t.engine.handleRaise(200)
    await pass(6000)
    expect(t.ended()).toBe(true)
    expect(t.gs.runout.value).toBe(false)
  })
  it('the first chips in after the flop are a bet, and the next are a raise', async () => {
    const t = table([{ type: 'call' }, { type: 'check' }, { type: 'raise', amount: 4 }, { type: 'raise', amount: 12 }])
    await pass(1500)
    t.engine.handleCall()
    await pass(4900)
    expect(t.gs.playerStates.value[1]!.lastAction).toBe('bet')
    await pass(1000)
    expect(t.gs.playerStates.value[2]!.lastAction).toBe('raise')
  })
})

describe('amounts at the small stakes', () => {
  const log = ['--- PREFLOP ---', 'Fred raises to $1.5', 'Hero calls $1.5', '--- FLOP: A♦ 3♥ 6♥ ---', 'Fred checks', 'Hero raises to $2.25', 'Fred raises to $7']
  it('the hand log writes cents in full, names a bet a bet, and follows the unit', () => {
    const text = (fmt?: (n: number) => string) => handLogView(log, fmt).filter(e => e.kind === 'action').map(e => e.text)
    expect(text()).toEqual(['Fred raises to $1.50', 'Hero calls $1.50', 'Fred checks', 'Hero bets $2.25', 'Fred raises to $7'])
    expect(text(n => `${n / 0.5} BB`)[3]).toBe('Hero bets 4.5 BB')
    expect(opensBetting(log.slice(0, 2), log[1]!)).toBe(false)
  })
  it('the commentary says $1.25, not $1', async () => {
    const gs = useGameState(ref(0.5))
    gs.playerStates.value = ['Hero', 'Fred'].map((name, i) => ({ id: i, name, isHero: !i, chips: 50, holeCards: H('7s', '2d'), folded: false, eliminated: false, tilt: {}, tiltMultiplier: 1 })) as never
    const c = useCommentary({ ...gs, bb: ref(0.5) } as never)
    gs.dealt.value = true
    for (const line of ['Fred raises to $1.25', 'Fred calls $0.75', 'Fred goes ALL-IN $47.5']) {
      gs.handActionLog.value.push(line)
      await nextTick()
    }
    const all = c.lines.value.map(l => l.text).join('\n')
    for (const amount of ['$1.25', '$0.75', '$47.50']) expect(all).toContain(amount)
  })
})
