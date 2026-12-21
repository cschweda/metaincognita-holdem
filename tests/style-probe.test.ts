/**
 * Style gate — the bots' read of the hero's style, played out.
 *
 * tests/hero-style*.test.ts pin the tracker and each decision. This file
 * plays whole sessions: every hero style against the pro table with the
 * read off and on (same seeds, same cards), the heroes built to abuse the
 * read, and the full exploit battery with the read switched on.
 *
 * The bounds are noise bands around measured values, not targets. The
 * measurements they come from (16 seeds x 60,000 hands, 2026-12-12) are in
 * the README's Style Probe section; a run here is 48,000 hands, so a single
 * style can swing several bb/100 and only the pooled figures are held tight.
 */
import { describe, it, expect } from 'vitest'
import { STRATEGIES, runStrategy, type ProbeCtx } from '../scripts/exploit-probe'
import { STYLE_HEROES, STYLE_SEEDS, runStyleHero, type StyleResult } from '../scripts/style-probe'
import config from '../holdem.config'
import type { Card } from '../app/utils/cards'

const HS = config.strategy.heroStyle
const SEED = 20260712
const SEEDS = [20260712, 999, 7, 4242]

describe('the probe\'s own machinery', () => {
  it('tracking the style without showing it to the bots changes nothing', () => {
    const plain = runStrategy('station', STRATEGIES['station']!, 400, SEED)
    const tracked = runStrategy('station', STRATEGIES['station']!, 400, SEED, 100, 1, { styleRead: HS, styleTrackOnly: true })
    expect(tracked.probeNet).toBe(plain.probeNet)
    expect(tracked.bb100).toBe(plain.bb100)
    expect(tracked.tableReadWindows).toEqual(plain.tableReadWindows)
    // and with no style option at all, nothing is tracked
    expect(plain.styleReadStats.hands).toBe(0)
    expect(plain.styleState.slow.hands).toBe(0)
  }, 180_000)

  it('a read-on run is deterministic', () => {
    const a = runStrategy('minraise-spam', STRATEGIES['minraise-spam']!, 400, SEED, 100, 1, { styleRead: HS, pairedDecks: true })
    const b = runStrategy('minraise-spam', STRATEGIES['minraise-spam']!, 400, SEED, 100, 1, { styleRead: HS, pairedDecks: true })
    expect(a).toEqual(b)
  }, 180_000)

  it('paired decks deal the same cards hand for hand, whatever the hero does', () => {
    const seen = (fn: (c: ProbeCtx) => { type: 'fold' | 'check' | 'call' }) => {
      const cards = new Map<number, string>()
      const key = (h: [Card, Card]) => `${h[0].rank}${h[0].suit}${h[1].rank}${h[1].suit}`
      runStrategy('x', (c) => { cards.set(c.hand, key(c.holeCards)); return fn(c) }, 600, SEED, 100, 1, { pairedDecks: true })
      return cards
    }
    const folder = seen(c => (c.toCall === 0 ? { type: 'check' } : { type: 'fold' }))
    const caller = seen(c => (c.toCall === 0 ? { type: 'check' } : { type: 'call' }))
    let both = 0
    for (const [hand, cards] of folder) {
      if (!caller.has(hand)) continue
      both++
      expect(caller.get(hand), `hand ${hand}`).toBe(cards)
    }
    expect(both).toBeGreaterThan(450)
  }, 180_000)

  it('without paired decks the two heroes are dealt different cards (the option is doing the work)', () => {
    const first = (fn: (c: ProbeCtx) => { type: 'fold' | 'check' | 'call' }) => {
      const cards: string[] = []
      runStrategy('x', (c) => { if (c.hand === 40 && cards.length === 0) cards.push(`${c.holeCards[0].rank}${c.holeCards[0].suit}${c.holeCards[1].rank}${c.holeCards[1].suit}`); return fn(c) }, 60, SEED)
      return cards[0]
    }
    const a = first(c => (c.toCall === 0 ? { type: 'check' } : { type: 'fold' }))
    const b = first(c => (c.toCall === 0 ? { type: 'check' } : { type: 'call' }))
    expect(a).toBeDefined()
    expect(b).toBeDefined()
    expect(a).not.toBe(b)
  }, 180_000)
})

// One pass over the profile heroes, shared by the tests below
const PROFILE_HEROES = ['solid', 'nit', 'TAG', 'LAG', 'LAG-3bet', 'loose-passive', 'maniac']
const GEAR_HEROES = Object.keys(STYLE_HEROES).filter(k => k.startsWith('gears '))
const results = new Map<string, StyleResult>()
const result = (name: string, hands = 12000) => {
  if (!results.has(name)) results.set(name, runStyleHero(name, STYLE_HEROES[name]!, hands, SEEDS))
  return results.get(name)!
}

describe('the read is calibrated: each style is seen for what it is', () => {
  it('a solid hero is read as nothing in particular', () => {
    const r = result('solid').reads
    expect(r.looseness.tight + r.looseness.loose).toBeLessThan(0.10)
    expect(r.reraiseLean.tight + r.reraiseLean.loose).toBeLessThan(0.15)
    expect(r.betLean.tight + r.betLean.loose).toBeLessThan(0.08)
  }, 600_000)

  it('a nit is read tight most of the time and never loose', () => {
    const r = result('nit').reads
    expect(r.looseness.tight).toBeGreaterThan(0.70)
    expect(r.looseness.loose).toBeLessThan(0.01)
    expect(r.reraiseLean.loose).toBeLessThan(0.01)
  }, 600_000)

  it('loose-aggressive heroes and the maniac are read loose and never tight', () => {
    for (const name of ['LAG', 'LAG-3bet', 'maniac']) {
      const r = result(name).reads
      expect(r.looseness.loose, name).toBeGreaterThan(name === 'maniac' ? 0.95 : 0.65)
      expect(r.looseness.tight, name).toBeLessThan(0.01)
    }
    expect(result('LAG-3bet').reads.reraiseLean.loose).toBeGreaterThan(0.75)
    expect(result('maniac').reads.reraiseLean.loose).toBeGreaterThan(0.75)
  }, 600_000)

  it('a hero who changes gears every few dozen hands is given almost no read to play into', () => {
    for (const name of ['gears nit>maniac 150/50', 'gears nit>LAG 60/30']) {
      const r = result(name).reads
      expect(r.looseness.tight + r.looseness.loose, name).toBeLessThan(0.25)
    }
  }, 600_000)
})

describe('the read never pays the hero', () => {
  it('pooled over the seven playing styles, the read does not pay the hero', () => {
    const deltas = PROFILE_HEROES.map(n => result(n).delta)
    const pooled = deltas.reduce((a, b) => a + b, 0) / deltas.length
    expect(pooled, `per style: ${PROFILE_HEROES.map((n, i) => `${n} ${deltas[i]!.toFixed(1)}`).join(', ')}`).toBeLessThan(POOLED_STYLE_MAX)
  }, 600_000)

  it('no single style gains more than the noise band', () => {
    for (const n of PROFILE_HEROES) {
      // The maniac's figure has a standard error of about 12 on four seeds, as
      // wide as the bound, so it is judged on sixteen.
      const delta = n === 'maniac' ? runStyleHero(n, STYLE_HEROES[n]!, 12000, STYLE_SEEDS).delta : result(n).delta
      expect(delta, n).toBeLessThan(SINGLE_STYLE_MAX)
    }
  }, 600_000)

  it('the tight styles, the ones the bots used to pay, are not paid with the read on', () => {
    const tight = (result('nit').delta + result('TAG').delta) / 2
    expect(tight).toBeLessThan(TIGHT_STYLES_MAX)
  }, 600_000)

  it('changing gears to abuse the read is not a way to win: every gear-shifter stays below the solid hero', () => {
    const solid = result('solid').on
    for (const n of GEAR_HEROES) {
      const r = result(n)
      expect(r.on, `${n} made ${r.on.toFixed(1)} with the read on; the solid hero made ${solid.toFixed(1)}`).toBeLessThan(solid)
    }
  }, 900_000)

  it('and pooled, the gear-shifters gain no more than the noise band from the read', () => {
    const deltas = GEAR_HEROES.map(n => result(n).delta)
    const pooled = deltas.reduce((a, b) => a + b, 0) / deltas.length
    expect(pooled, GEAR_HEROES.map((n, i) => `${n} ${deltas[i]!.toFixed(1)}`).join(', ')).toBeLessThan(POOLED_GEARS_MAX)
  }, 900_000)
})

// The exploit battery again, with the bots reading the hero: the read must
// not open a line the battery had closed. Same bound, hands and seeds as
// tests/exploit-probe.test.ts.
const HANDS = 5000
const HANDS_FOR: Record<string, number> = { 'nit-value': 20000 }
const MAX_BB100 = 10
for (const depthBB of [100, 25, 20]) {
  describe(`with the read on, no degenerate hero strategy beats the pro bots at ${depthBB}bb`, () => {
    for (const [i, name] of Object.keys(STRATEGIES).entries()) {
      it(`${name} is unprofitable at ${depthBB}bb`, () => {
        const hands = HANDS_FOR[name] ?? HANDS
        const r = runStrategy(name, STRATEGIES[name]!, hands, SEED + i, depthBB, 1, { styleRead: HS })
        expect(r.bb100, `${name} won ${r.bb100.toFixed(1)} bb/100 over ${hands} hands at ${depthBB}bb with the style read on (seed ${SEED + i})`).toBeLessThan(MAX_BB100)
      }, 120_000)
    }
  })
}

// Noise bands (see the header). Measured on these four seeds at 12,000
// hands each, 2026-12-12 (change with the read on, bb/100):
//   solid 0.0, nit -6.2, TAG -4.2, LAG +1.9, LAG-3bet +5.9,
//   loose-passive -6.8, maniac -20.1                       pooled -4.2
//   gears: +10.5, -2.2, -4.9, +3.0                         pooled +1.6
// At this sample one style swings about +/-5 by chance (LAG-3bet reads 0.0
// +/-1.3 and the 150/50 gear-shifter +1.1 +/-1.0 over 1.9 million hands), so
// single styles get a wide band and the pooled figures a narrow one.
// Round 15 (2026-12-12): the bots were made harder to beat with or without
// the read (a bet is judged by what can be called, folds have a price
// floor), and what the read adds on top is smaller. Measured, 16 seeds x
// 20,000 hands: solid -0.8 ± 1.3, nit +0.8 ± 1.4, TAG -4.5 ± 1.5, LAG -0.7
// ± 2.7, LAG-3bet +0.3 ± 3.6, loose-passive +3.5 ± 2.9, maniac -3.1 ± 4.4:
// pooled -0.6, the two tight styles -1.9. A run here is a tenth of that, so
// the pooled figure has a standard error near 2: the bound is two of them.
const POOLED_STYLE_MAX = 4
const TIGHT_STYLES_MAX = 4
const SINGLE_STYLE_MAX = 12
const POOLED_GEARS_MAX = 6
