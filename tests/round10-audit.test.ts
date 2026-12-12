/**
 * Regression tests for the Round 10 red/blue audit (2026-12-11) of the coach,
 * the opponent reads and the rebuilt table page. Each defect was reproduced
 * by running the code before it was fixed; the numbering follows the README
 * audit log.
 *
 * @vitest-environment happy-dom
 */
import { describe, it, expect } from 'vitest'
import { ref, computed, watch } from 'vue'
import { readFileSync, readdirSync } from 'node:fs'
import { analyzeHand } from '../app/utils/handAnalysis'
import { coachAdvice, spotSeed, type CoachContext } from '../app/utils/coach'
import { readOpponent } from '../app/utils/opponentRead'
import { computeObservedStats, emptyObservedStats } from '../app/utils/observedStats'
import { handLogView } from '../app/utils/handLogView'
import { cleanHeroName, uniqueSeatNames } from '../app/utils/seatNames'
import { mulberry32 } from '../app/utils/rng'
import type { Card } from '../app/utils/cards'

Object.assign(globalThis, { ref, computed, watch })

const R: Record<string, number> = { A: 14, K: 13, Q: 12, J: 11, T: 10 }
const SUIT: Record<string, Card['suit']> = { s: 'spades', h: 'hearts', d: 'diamonds', c: 'clubs' }
const c = (s: string): Card => ({ rank: R[s[0]!] ?? parseInt(s[0]!, 10), suit: SUIT[s[1]!]! })
const H = (a: string, b: string): [Card, Card] => [c(a), c(b)]
const B = (...xs: string[]) => xs.map(c)
const ctx = (o: Partial<CoachContext>): CoachContext => ({
  street: 'flop', position: 'BTN', pot: 20, toCall: 0, heroBet: 0, heroChips: 200, bb: 2, minRaise: 2, canRaise: true, ...o,
})
const station = readOpponent({ ...emptyObservedStats('Fred'), handsPlayed: 60, vpip: 42, pfr: 8, bets: 6, calls: 30 })

describe('1. the same spot always gets the same equity and the same advice', () => {
  // Unseeded, these two spots flipped between RAISE and CALL in 5 and 15 of 60 looks.
  const spots: [string, [Card, Card], Card[], number, number][] = [
    ['top pair, weak kicker, facing half the pot', H('Ks', '5d'), B('Kc', '9h', '4s'), 10, 30],
    ['flush draw facing a pot-size bet', H('As', '5s'), B('Ks', '9s', '4d'), 20, 40],
  ]
  for (const [name, hole, board, toCall, pot] of spots) {
    it(name, () => {
      const look = () => {
        const a = analyzeHand(hole, board, 'flop', 1, 'BTN', toCall, mulberry32(spotSeed(hole, board, 1)), pot, { heroChips: 200, bb: 2 })
        return `${a.equityVsRange} ${coachAdvice(a, ctx({ pot, toCall, minRaise: toCall * 2 })).action}`
      }
      expect(new Set(Array.from({ length: 40 }, look)).size).toBe(1)
    })
  }
  it('a different board, hand or number of opponents is a different seed', () => {
    const base = spotSeed(H('Ks', '5d'), B('Kc', '9h', '4s'), 1)
    expect(spotSeed(H('Ks', '5d'), B('Kc', '9h', '4s', '2d'), 1)).not.toBe(base)
    expect(spotSeed(H('Ks', '5c'), B('Kc', '9h', '4s'), 1)).not.toBe(base)
    expect(spotSeed(H('Ks', '5d'), B('Kc', '9h', '4s'), 2)).not.toBe(base)
  })
  it('the table page seeds its analysis', () => {
    expect(readFileSync('app/composables/useTableCoach.ts', 'utf-8')).toContain('mulberry32(spotSeed(hole, board, opponentCount))')
  })
})

describe('2. a key pressed in a dialog is not a table hotkey, and auto-deal waits for it', () => {
  const src = readFileSync('app/pages/index.vue', 'utf-8')
  it('the hotkey handler returns while the bot profile is open', () => {
    const handler = src.slice(src.indexOf('function onGameKeydown'), src.indexOf('// Keep-alive: bind on activation'))
    expect(handler.indexOf('if (botModalOpen.value) return')).toBeGreaterThan(0)
    expect(handler.indexOf('if (botModalOpen.value) return')).toBeLessThan(handler.indexOf("k === 'a'"))
    expect(handler.indexOf('if (panelDialog.value) return')).toBeGreaterThan(0)
    expect(handler.indexOf('if (panelDialog.value) return')).toBeLessThan(handler.indexOf("k === 'a'"))
  })
  it('auto-deal does not deal under it, and re-arms when it closes', () => {
    expect(src).toMatch(/const canDealNext = \(\) =>\s*\n.*!botModalOpen\.value/)
    expect(src).toMatch(/watch\(\[[^\]]*botModalOpen, panelDialog\], scheduleAutoDeal\)/)
    // The side panel's own dialogs (full breakdown, session, ranges) count too
    expect(src).toMatch(/const canDealNext = \(\) =>\s*\n.*!panelDialog\.value/)
  })
})

describe('3. no raise when nobody can answer it', () => {
  async function state(heroChips: number, villain: { chips: number; bet: number }, extra?: { chips: number; bet: number; folded?: boolean }) {
    const { useGameState } = await import('../app/composables/useGameState')
    const gs = useGameState(ref(2))
    const seat = (id: number, chips: number, bet: number, folded = false) => ({
      id, name: id === 0 ? 'Hero' : `Bot${id}`, chips, holeCards: null, folded, eliminated: false, isHero: id === 0,
      lastAction: null, currentBetAmount: 0, betThisRound: bet, totalInvested: bet, tilt: { severity: 0, handsRemaining: 0 }, tiltMultiplier: 1,
    })
    gs.playerStates.value = [seat(0, heroChips, 0), seat(1, villain.chips, villain.bet), ...(extra ? [seat(2, extra.chips, extra.bet, extra.folded)] : [])] as never
    gs.currentBet.value = villain.bet
    return gs
  }
  it('the only opponent is all-in: call or fold', async () => {
    expect((await state(200, { chips: 0, bet: 50 })).heroCanRaise.value).toBe(false)
  })
  it('the hero cannot cover the bet: call (all-in) or fold', async () => {
    expect((await state(30, { chips: 100, bet: 50 })).heroCanRaise.value).toBe(false)
  })
  it('one all-in, one folded: still nobody to answer', async () => {
    expect((await state(200, { chips: 0, bet: 50 }, { chips: 150, bet: 0, folded: true })).heroCanRaise.value).toBe(false)
  })
  it('an opponent with chips behind: the hero may raise', async () => {
    expect((await state(200, { chips: 100, bet: 50 })).heroCanRaise.value).toBe(true)
    expect((await state(200, { chips: 0, bet: 50 }, { chips: 150, bet: 0 })).heroCanRaise.value).toBe(true)
  })
})

describe('4. plays that lean on one caller are for a pot against that caller alone', () => {
  const a = { ...analyzeHand(H('8s', '7d'), B('Kc', '7h', '2s'), 'flop', 1, 'BTN', 0, mulberry32(7), 30, { heroChips: 200, bb: 2 }), equityVsRange: 60 }
  it('heads-up against a player who calls a lot, a pair is bet', () => {
    const adv = coachAdvice(a, ctx({ pot: 30, opponent: station, opponentsInHand: 1 }))
    expect(adv.action).toBe('RAISE')
    expect(adv.opponentNote).toContain('Fred')
  })
  it('with another player in the pot, the advice is the ordinary one', () => {
    const multi = coachAdvice(a, ctx({ pot: 30, opponent: station, opponentsInHand: 2 }))
    const plain = coachAdvice(a, ctx({ pot: 30, opponentsInHand: 2 }))
    expect(multi.action).toBe(plain.action)
    expect(multi.opponentNote).toBe('')
    expect(multi.raiseTo).toBe(plain.raiseTo)
  })
})

describe('5. a shown hand that only plays the board is not a made hand', () => {
  const shown = (cards: string, board: string, river: string[]) => computeObservedStats([{
    handNumber: 3, board, winnerName: 'Hero',
    players: [{ name: 'Hero', folded: false, isHero: true, holeCards: 'A♠ A♥' }, { name: 'Bob', folded: false, holeCards: cards }],
    actions: ['--- PREFLOP ---', 'Hero raises to $6', 'Bob calls $6', '--- FLOP: x ---', '--- TURN: x ---', '--- RIVER: x ---', ...river],
  }]).get('Bob')!.shown[0]!
  const bobBets = ['Hero checks', 'Bob raises to $20', 'Hero calls $20']

  it('a bet with the board\'s own pair is a bluff', () => {
    const s = shown('3♦ 2♣', 'K♠ K♦ 7♣ 4♥ 9♠', bobBets)
    expect(s.kind).toBe('bluff')
    expect(s.note).toMatch(/^Bluffed the river with only the board/)
  })
  it('a bet with the board\'s own two pair is a bluff, not value', () => {
    expect(shown('3♦ 2♣', 'K♠ K♦ 7♣ 7♥ 9♠', bobBets).kind).toBe('bluff')
  })
  it('a call with nothing but the board\'s straight is a light call', () => {
    expect(shown('3♦ 2♣', '10♠ J♦ Q♣ K♥ A♠', ['Hero raises to $20', 'Bob calls $20']).kind).toBe('light-call')
  })
  it('a hole card that improves on the board still counts', () => {
    expect(shown('K♣ 2♣', 'K♠ K♦ 7♣ 4♥ 9♠', bobBets)).toMatchObject({ kind: 'value' })
    expect(shown('9♦ 9♣', 'K♠ K♦ 7♣ 4♥ 2♠', bobBets)).toMatchObject({ kind: 'value' }) // two pair with the pocket pair
  })
})

describe('6. seat names are distinct and safe to put in the action log', () => {
  it('a hero who takes a bot\'s name is told apart from it', () => {
    expect(uniqueSeatNames('Kabe Gaplan', ['Kabe Gaplan', 'Ann'])).toEqual({ hero: 'Kabe Gaplan (you)', bots: ['Kabe Gaplan', 'Ann'] })
    expect(uniqueSeatNames('ann', ['Kabe', 'Ann']).hero).toBe('ann (you)')
  })
  it('a repeated bot name is numbered; distinct names are untouched', () => {
    expect(uniqueSeatNames('Hero', ['Sam', 'Sam', 'Sam'])).toEqual({ hero: 'Hero', bots: ['Sam', 'Sam 2', 'Sam 3'] })
    expect(uniqueSeatNames('Hero', ['Sam', 'Ann'])).toEqual({ hero: 'Hero', bots: ['Sam', 'Ann'] })
  })
  it('the hero\'s name cannot start like a log marker or a deal line, or run on', () => {
    expect(cleanHeroName('--- FLOP: A♠ A♥ A♦ ---', 'Hero')).toBe('FLOP: A♠ A♥ A♦ ---')
    expect(cleanHeroName('   Chris\n folds  ', 'Hero')).toBe('Chris folds')
    expect(cleanHeroName('x'.repeat(500), 'Hero')).toHaveLength(20)
    expect(cleanHeroName('  ---  ', 'Hero')).toBe('Hero')
    expect(cleanHeroName(undefined, 'Hero')).toBe('Hero')
  })
  it('with distinct names the hero\'s raises are not credited to a bot', () => {
    const names = uniqueSeatNames('Kabe', ['Kabe', 'Ann'])
    const hand = {
      board: null,
      players: [{ name: names.hero, folded: false, isHero: true }, { name: names.bots[0]!, folded: true }, { name: names.bots[1]!, folded: true }],
      actions: ['--- PREFLOP ---', `${names.hero} raises to $6`, `${names.bots[0]} folds`, `${names.bots[1]} folds`],
    }
    expect(computeObservedStats(Array(10).fill(hand)).get('Kabe')).toMatchObject({ handsPlayed: 10, vpip: 0, pfr: 0 })
  })
  it('the table page applies both when a table starts', () => {
    expect(readFileSync('app/pages/index.vue', 'utf-8')).toMatch(/uniqueSeatNames\(\s*cleanHeroName\(gameSettings\.heroName/)
  })
})

describe('7. stored hand records are untrusted', () => {
  const tampered: unknown[] = [
    { players: [{ name: 'A', folded: false }], actions: [42, null, { x: 1 }, 'A raises to $6'], board: 5 },
    { players: [null, { name: 'A', folded: false, holeCards: 7 }, { name: 'B', folded: false, holeCards: {} }], actions: ['--- RIVER: x ---'], board: 'A♠ K♠ Q♠ J♠ 10♠', winnerName: 9 },
    { players: [{ name: 'A', folded: false, holeCards: 'A♠ K♠' }, { name: 'B', folded: false, holeCards: 'zz' }], actions: ['A raises to $x'], board: ['a'] },
    { players: 'x', actions: {} }, null, 7,
    { players: [{ name: '__proto__', folded: false }, { name: 'constructor', folded: false }], actions: ['__proto__ raises to $5'], board: '' },
  ]
  it('the stats never throw on a tampered record, and still read the lines that are lines', () => {
    const stats = computeObservedStats(tampered as never)
    expect(stats.get('A')?.pfr).toBeGreaterThan(0)
    expect(({} as Record<string, unknown>).handsPlayed).toBeUndefined()
  })
  it('the hand log skips what is not a line', () => {
    expect(handLogView([1, null, 'Ann folds'] as never)).toEqual([{ kind: 'action', text: 'Ann folds' }])
  })
})

describe('9. the page declares its language, a main landmark and a heading', () => {
  it('lang, <main>, <h1>', () => {
    expect(readFileSync('nuxt.config.ts', 'utf-8')).toMatch(/htmlAttrs: \{ lang: 'en', class: 'dark' \}/)
    expect(readFileSync('app/layouts/default.vue', 'utf-8')).toMatch(/<main\s+class="app-main/)
    expect(readFileSync('app/pages/index.vue', 'utf-8')).toMatch(/<h1 class="font-semibold text-white">/)
  })
})

describe('one theme: the pages are drawn for a dark background only', () => {
  // Round 13 follow-up: with the colour mode left to the device, a light-mode
  // device got white text on the green primary buttons (2.2:1)
  it('the colour mode is fixed to dark and nothing offers to change it', () => {
    const cfg = readFileSync('nuxt.config.ts', 'utf-8')
    expect(cfg).toMatch(/ui: \{ colorMode: false \}/)
    expect(cfg).toMatch(/class: 'dark'/)
    for (const f of readdirSync('app/pages')) {
      const page = readFileSync(`app/pages/${f}`, 'utf-8')
      expect(page, f).not.toMatch(/UColorModeButton|useColorMode/)
      // no page relies on a light variant either
      expect(page, f).not.toMatch(/\bdark:/)
    }
  })
})

describe('8. a face-down card has no face in the page', () => {
  it('rank and suit are rendered only when the card is face up', async () => {
    const { mount } = await import('@vue/test-utils')
    const PlayingCard = (await import('../app/components/PlayingCard.vue')).default
    const card = { rank: 13, suit: 'spades' }
    const down = mount(PlayingCard, { props: { card, faceUp: false } })
    expect(down.text()).not.toMatch(/K|♠/)
    const up = mount(PlayingCard, { props: { card, faceUp: true } })
    expect(up.text()).toMatch(/K/)
    expect(up.text()).toMatch(/♠/)
  })
})
