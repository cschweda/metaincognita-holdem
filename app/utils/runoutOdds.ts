/**
 * Each player's share of the pot when everyone still in is all-in and the
 * cards are face up: how often each hand wins if the board is dealt out, a tie
 * counting as the share it pays.
 *
 * With a flop down every remaining board is counted (at most 1,081); before
 * it there are more than a million, so it samples, seeded by the cards so the
 * same all-in always shows the same numbers. Uses only the cards on show: a
 * folded hand is not known, so it is not taken out of the deck.
 */
import type { Card } from './cards'
import { bestHand } from './handAnalysis'
import { mulberry32 } from './rng'

const SUITS = ['spades', 'hearts', 'diamonds', 'clubs'] as Card['suit'][]
const PREFLOP_SAMPLES = 3000

function compare(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return d
  }
  return 0
}

/** Percentages, 0 to 100, in the order of `hands`. They add up to 100. */
export function runoutOdds(hands: readonly (readonly [Card, Card])[], board: readonly Card[]): number[] {
  const used = new Set([...hands.flat(), ...board].map(c => `${c.rank}${c.suit}`))
  const deck: Card[] = []
  for (const suit of SUITS) for (let rank = 2; rank <= 14; rank++) if (!used.has(`${rank}${suit}`)) deck.push({ rank, suit } as Card)

  const won = hands.map(() => 0)
  let boards = 0
  const score = (full: Card[]) => {
    let best: readonly number[] | null = null
    let winners: number[] = []
    hands.forEach((h, i) => {
      const s = bestHand([...h], full)!.score
      const d = best ? compare(s, best) : 1
      if (d > 0) { best = s; winners = [i] } else if (d === 0) winners.push(i)
    })
    for (const i of winners) won[i]! += 1 / winners.length
    boards++
  }

  const missing = 5 - board.length
  if (missing <= 0) score([...board])
  else if (missing === 1) for (const c of deck) score([...board, c])
  else if (missing === 2) {
    for (let i = 0; i < deck.length; i++) for (let j = i + 1; j < deck.length; j++) score([...board, deck[i]!, deck[j]!])
  } else {
    let seed = 2166136261
    for (const c of hands.flat()) seed = Math.imul(seed ^ (c.rank * 8 + SUITS.indexOf(c.suit)), 16777619)
    const rng = mulberry32(seed >>> 0)
    for (let n = 0; n < PREFLOP_SAMPLES; n++) {
      for (let k = 0; k < missing; k++) {
        const j = k + Math.floor(rng() * (deck.length - k))
        const t = deck[k]!; deck[k] = deck[j]!; deck[j] = t
      }
      score([...board, ...deck.slice(0, missing)])
    }
  }
  return won.map(w => 100 * w / boards)
}
