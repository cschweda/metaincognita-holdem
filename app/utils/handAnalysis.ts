/**
 * Hand analysis engine — evaluates 5-card hand strength, detects flush/straight/overcard/set draws,
 * counts deduplicated outs, runs Monte Carlo equity simulations, computes hand improvement
 * probabilities, and generates preflop/postflop action recommendations.
 *
 * Powers the real-time StatsPanel advisor. Works at every street from preflop through river.
 */
import type { Card, Suit } from './cards'
import type { Rng } from './rng'
import { RANK_DISPLAY, SUIT_SYMBOLS } from './cards'

// ─── Hand Rank Constants ───────────────────────────────────────
export const HAND_RANKS = {
  HIGH_CARD: 0,
  ONE_PAIR: 1,
  TWO_PAIR: 2,
  THREE_OF_A_KIND: 3,
  STRAIGHT: 4,
  FLUSH: 5,
  FULL_HOUSE: 6,
  FOUR_OF_A_KIND: 7,
  STRAIGHT_FLUSH: 8,
} as const

export const HAND_RANK_NAMES: Record<number, string> = {
  0: 'High Card',
  1: 'One Pair',
  2: 'Two Pair',
  3: 'Three of a Kind',
  4: 'Straight',
  5: 'Flush',
  6: 'Full House',
  7: 'Four of a Kind',
  8: 'Straight Flush',
}

// ─── Types ─────────────────────────────────────────────────────
export interface HandResult {
  rank: number
  name: string
  score: number[]
  bestFive: Card[]
}

export interface DrawInfo {
  type: string
  outs: number      // distinct unseen cards that complete this draw
  cards: number[]   // ranks involved (display)
  outCards: Card[]  // the physical out cards, so totals can de-duplicate across draws
}

export interface HandAnalysis {
  // Current hand
  madeHand: HandResult | null
  handDescription: string

  // Preflop strength
  chenScore: number       // classic chen formula (raw hand strength)
  chenMaxScore: number    // chen+ adjusted for position & playstyle
  preflopTier: 'premium' | 'strong' | 'playable' | 'marginal' | 'trash'
  preflopTierLabel: string

  // Draws and outs
  draws: DrawInfo[]
  totalOuts: number
  probNextCard: number  // % to improve by next card
  probByRiver: number   // % to improve by river (from flop)

  // Equity estimate (Monte Carlo) vs random hands
  equity: number // 0-100
  // Equity to judge a call by. Equal to `equity` unless facing a postflop bet,
  // where it is discounted for the bettor's range (see equityVsBettingRange).
  equityVsRange: number // 0-100
  strength: HandStrength // what the hole cards really add to the board

  // Hand improvement probabilities (% chance of making each hand by river)
  handProbabilities: HandProbability[]

  // Pot odds — % equity the current call needs (0 when not facing a bet)
  potOddsNeeded: number
  // What calling actually costs: the bet, capped at the hero's stack
  callAmount: number

  // Recommendation
  action: 'FOLD' | 'CHECK' | 'CALL' | 'RAISE'
  reasoning: string
}

export interface HandProbability {
  rank: number         // 0-8
  name: string         // "One Pair", "Flush", etc.
  current: boolean     // true if hero already has this hand or better
  probability: number  // 0-100, chance of making this hand by river
}

// ─── Chen Formula (preflop hand strength) ──────────────────────
export function chenScore(hole: [Card, Card]): number {
  const [a, b] = hole.map(c => c.rank).sort((x, y) => y - x)
  const suited = hole[0].suit === hole[1].suit

  let score = 0

  // Highest card score
  if (a === 14) score = 10
  else if (a === 13) score = 8
  else if (a === 12) score = 7
  else if (a === 11) score = 6
  else score = a / 2

  // Pair bonus
  if (a === b) {
    score = Math.max(score * 2, 5)
    return Math.ceil(score)
  }

  // Suited bonus
  if (suited) score += 2

  // Gap penalty
  const gap = a - b - 1
  if (gap === 1) score -= 1
  else if (gap === 2) score -= 2
  else if (gap === 3) score -= 4
  else if (gap >= 4) score -= 5

  // Straight potential bonus for connected/gapped low cards
  if (gap <= 1 && a < 12) score += 1

  return Math.max(Math.ceil(score), 0)
}

/**
 * Chen+ — position- and style-adjusted preflop hand strength.
 * Starts with classic chen, then adjusts:
 *   +1 to +3 for late position (CO/BTN play wider profitably)
 *   -1 to -2 for early position under pressure
 *   +1 for suited connectors when playstyle is loose/creative
 *   +1 for high-card hands when playstyle is tight/aggressive
 * Returns a score 0–20+ where higher = stronger in context.
 */
export function chenPlusScore(
  hole: [Card, Card],
  position: string,
  style?: { vpip?: number; aggression?: number; creativeFreq?: number },
): number {
  let score = chenScore(hole)
  const [a, b] = hole.map(c => c.rank).sort((x, y) => y - x)
  const suited = hole[0].suit === hole[1].suit
  const gap = a - b - 1
  const connected = gap <= 1

  // Position adjustment — late position makes hands more valuable
  // Kept moderate since these directly shift the percentile threshold
  const POS_ADJ: Record<string, number> = {
    'BTN': 2, 'D': 2, 'D/BTN': 2, 'D/SB': 1,
    'CO': 1, 'SB': 0, 'BB': 1,
    'MP': 0, 'MP+1': 0,
    'UTG': -1, 'UTG+1': -1,
  }
  score += POS_ADJ[position] ?? 0

  // Style adjustments (when bot/hero profile is available)
  if (style) {
    // Loose/creative players extract more value from suited connectors
    if (suited && connected && (style.vpip ?? 0) > 0.27) score += 1
    if ((style.creativeFreq ?? 0) > 0.08 && suited && gap <= 2) score += 1

    // Tight-aggressive players get more from big-card hands
    if ((style.vpip ?? 0) < 0.22 && (style.aggression ?? 0) > 1.2 && a >= 12) score += 1
  }

  return Math.max(score, 0)
}

export function preflopTier(score: number): { tier: HandAnalysis['preflopTier']; label: string } {
  if (score >= 10) return { tier: 'premium', label: 'Premium' }
  if (score >= 8) return { tier: 'strong', label: 'Strong' }
  if (score >= 6) return { tier: 'playable', label: 'Playable' }
  if (score >= 4) return { tier: 'marginal', label: 'Marginal' }
  return { tier: 'trash', label: 'Trash' }
}

// ─── 5-Card Hand Evaluator ─────────────────────────────────────
function evaluateFive(cards: Card[]): HandResult {
  const ranks = cards.map(c => c.rank).sort((a, b) => b - a)
  const suits = cards.map(c => c.suit)

  const isFlush = suits.every(s => s === suits[0])

  // Straight detection
  let isStraight = false
  let straightHigh = 0

  // Normal straight
  if (ranks[0] - ranks[4] === 4 && new Set(ranks).size === 5) {
    isStraight = true
    straightHigh = ranks[0]
  }
  // Wheel: A-2-3-4-5
  if (!isStraight && ranks[0] === 14 && ranks[1] === 5 && ranks[2] === 4 && ranks[3] === 3 && ranks[4] === 2) {
    isStraight = true
    straightHigh = 5
  }

  // Rank frequency
  const freq = new Map<number, number>()
  for (const r of ranks) freq.set(r, (freq.get(r) || 0) + 1)
  const groups = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])
  const pattern = groups.map(g => g[1]).join('')

  // Classify
  if (isStraight && isFlush) {
    const name = straightHigh === 14 ? 'Royal Flush' : `${RANK_DISPLAY[straightHigh]}-high Straight Flush`
    return { rank: 8, name, score: [8, straightHigh], bestFive: cards }
  }
  if (pattern === '41') {
    return { rank: 7, name: `Four ${RANK_DISPLAY[groups[0][0]]}s`, score: [7, groups[0][0], groups[1][0]], bestFive: cards }
  }
  if (pattern === '32') {
    return { rank: 6, name: `${RANK_DISPLAY[groups[0][0]]}s full of ${RANK_DISPLAY[groups[1][0]]}s`, score: [6, groups[0][0], groups[1][0]], bestFive: cards }
  }
  if (isFlush) {
    return { rank: 5, name: `${RANK_DISPLAY[ranks[0]]}-high Flush`, score: [5, ...ranks], bestFive: cards }
  }
  if (isStraight) {
    return { rank: 4, name: `${RANK_DISPLAY[straightHigh]}-high Straight`, score: [4, straightHigh], bestFive: cards }
  }
  if (pattern === '311') {
    const kickers = groups.filter(g => g[1] === 1).map(g => g[0]).sort((a, b) => b - a)
    return { rank: 3, name: `Three ${RANK_DISPLAY[groups[0][0]]}s`, score: [3, groups[0][0], ...kickers], bestFive: cards }
  }
  if (pattern === '221') {
    const pairs = groups.filter(g => g[1] === 2).map(g => g[0]).sort((a, b) => b - a)
    const kicker = groups.find(g => g[1] === 1)![0]
    return { rank: 2, name: `${RANK_DISPLAY[pairs[0]]}s and ${RANK_DISPLAY[pairs[1]]}s`, score: [2, pairs[0], pairs[1], kicker], bestFive: cards }
  }
  if (pattern === '2111') {
    const pairRank = groups[0][0]
    const kickers = groups.filter(g => g[1] === 1).map(g => g[0]).sort((a, b) => b - a)
    return { rank: 1, name: `Pair of ${RANK_DISPLAY[pairRank]}s`, score: [1, pairRank, ...kickers], bestFive: cards }
  }

  // High card
  return { rank: 0, name: `${RANK_DISPLAY[ranks[0]]}-high`, score: [0, ...ranks], bestFive: cards }
}

// ─── Best Hand from N Cards ────────────────────────────────────
function combinations(arr: Card[], k: number): Card[][] {
  if (k === 0) return [[]]
  if (arr.length < k) return []
  const result: Card[][] = []
  const [first, ...rest] = arr
  for (const combo of combinations(rest, k - 1)) {
    result.push([first, ...combo])
  }
  result.push(...combinations(rest, k))
  return result
}

function compareScores(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}

/**
 * Reference evaluator — enumerates all C(n,5) 5-card combos and takes the max.
 * O(21) allocations per call, but obviously correct. Retained as the test
 * oracle that the fast bitmask evaluator (below) is proven equivalent to.
 */
export function bestHandOracle(holeCards: Card[], community: Card[]): HandResult | null {
  const all = [...holeCards, ...community]
  if (all.length < 5) return null

  const combos = combinations(all, 5)
  let best: HandResult | null = null
  for (const combo of combos) {
    const result = evaluateFive(combo)
    if (!best || compareScores(result.score, best.score) > 0) {
      best = result
    }
  }
  return best
}

// ─── Fast Bitmask Evaluator ────────────────────────────────────
/**
 * Evaluates 5–7 cards directly via rank/suit bitmasks — no 21-combo
 * enumeration. Produces the SAME category + tiebreak semantics as
 * evaluateFive, so score = [cat, ...tb] is byte-for-byte compatible with the
 * old evaluator (the equivalence is enforced by tests/bitmask-evaluator.test.ts).
 *
 * cat: 0 high card … 8 straight flush. tb: ordered tiebreak ranks.
 */
const SUIT_INDEX: Record<Suit, number> = { hearts: 0, diamonds: 1, clubs: 2, spades: 3 }

function popcount(x: number): number {
  let c = 0
  while (x) { x &= x - 1; c++ }
  return c
}

/** Highest straight in a rank bitmask (bit r set = rank r present). Returns high (5–14) or 0. */
function highestStraight(mask: number): number {
  let m = mask
  if (m & (1 << 14)) m |= (1 << 1) // Ace plays low for the wheel (A-2-3-4-5)
  for (let hi = 14; hi >= 5; hi--) {
    const need = (1 << hi) | (1 << (hi - 1)) | (1 << (hi - 2)) | (1 << (hi - 3)) | (1 << (hi - 4))
    if ((m & need) === need) return hi
  }
  return 0
}

/** Top k ranks present in a bitmask, descending. */
function topRanks(mask: number, k: number): number[] {
  const out: number[] = []
  for (let r = 14; r >= 2 && out.length < k; r--) if (mask & (1 << r)) out.push(r)
  return out
}

/** Top k ranks present in a bitmask, descending, skipping the excluded ranks. */
function topRanksExcluding(mask: number, exclude: number[], k: number): number[] {
  const out: number[] = []
  for (let r = 14; r >= 2 && out.length < k; r--) {
    if (mask & (1 << r) && !exclude.includes(r)) out.push(r)
  }
  return out
}

interface Eval7 { cat: number; tb: number[]; flushSuit: number }

function eval7(cards: Card[]): Eval7 {
  const counts = new Int8Array(15) // counts[rank], rank 2..14
  const suitMask = [0, 0, 0, 0]
  let rankMask = 0
  for (const c of cards) {
    counts[c.rank]++
    suitMask[SUIT_INDEX[c.suit]]! |= (1 << c.rank)
    rankMask |= (1 << c.rank)
  }

  // Flush / straight flush
  let flushSuit = -1
  for (let s = 0; s < 4; s++) {
    if (popcount(suitMask[s]!) >= 5) { flushSuit = s; break }
  }
  if (flushSuit >= 0) {
    const sfHigh = highestStraight(suitMask[flushSuit]!)
    if (sfHigh) return { cat: 8, tb: [sfHigh], flushSuit }
  }

  // Rank multiplicities, highest-first within each group
  const quads: number[] = [], trips: number[] = [], pairs: number[] = []
  for (let r = 14; r >= 2; r--) {
    const n = counts[r]
    if (n === 4) quads.push(r)
    else if (n === 3) trips.push(r)
    else if (n === 2) pairs.push(r)
  }

  if (quads.length) {
    const q = quads[0]!
    return { cat: 7, tb: [q, topRanksExcluding(rankMask, [q], 1)[0]!], flushSuit }
  }

  if (trips.length >= 1 && (pairs.length >= 1 || trips.length >= 2)) {
    const t = trips[0]!
    const pairCand = Math.max(trips.length >= 2 ? trips[1]! : 0, pairs.length ? pairs[0]! : 0)
    return { cat: 6, tb: [t, pairCand], flushSuit }
  }

  if (flushSuit >= 0) {
    return { cat: 5, tb: topRanks(suitMask[flushSuit]!, 5), flushSuit }
  }

  const stHigh = highestStraight(rankMask)
  if (stHigh) return { cat: 4, tb: [stHigh], flushSuit }

  if (trips.length) {
    const t = trips[0]!
    return { cat: 3, tb: [t, ...topRanksExcluding(rankMask, [t], 2)], flushSuit }
  }

  if (pairs.length >= 2) {
    const hi = pairs[0]!, lo = pairs[1]!
    return { cat: 2, tb: [hi, lo, topRanksExcluding(rankMask, [hi, lo], 1)[0]!], flushSuit }
  }

  if (pairs.length === 1) {
    const p = pairs[0]!
    return { cat: 1, tb: [p, ...topRanksExcluding(rankMask, [p], 3)], flushSuit }
  }

  return { cat: 0, tb: topRanks(rankMask, 5), flushSuit }
}

/**
 * Allocation-free hand strength for 5–7 cards, packed into a single integer
 * that is monotonic with poker hand strength (higher = better). Use this in
 * hot loops (equity sims, side-pot resolution) instead of bestHand().score +
 * compareScores — it encodes category + all tiebreaks, so equal ints ⇔ true tie.
 */
export function rank7(cards: Card[]): number {
  const { cat, tb } = eval7(cards)
  let v = cat
  for (let i = 0; i < 5; i++) v = (v << 4) | (tb[i] ?? 0)
  return v
}

/** Just the hand category (0–8) for 5–7 cards. */
export function handCategory7(cards: Card[]): number {
  return eval7(cards).cat
}

function nameFor(cat: number, tb: number[]): string {
  switch (cat) {
    case 8: return tb[0] === 14 ? 'Royal Flush' : `${RANK_DISPLAY[tb[0]!]}-high Straight Flush`
    case 7: return `Four ${RANK_DISPLAY[tb[0]!]}s`
    case 6: return `${RANK_DISPLAY[tb[0]!]}s full of ${RANK_DISPLAY[tb[1]!]}s`
    case 5: return `${RANK_DISPLAY[tb[0]!]}-high Flush`
    case 4: return `${RANK_DISPLAY[tb[0]!]}-high Straight`
    case 3: return `Three ${RANK_DISPLAY[tb[0]!]}s`
    case 2: return `${RANK_DISPLAY[tb[0]!]}s and ${RANK_DISPLAY[tb[1]!]}s`
    case 1: return `Pair of ${RANK_DISPLAY[tb[0]!]}s`
    default: return `${RANK_DISPLAY[tb[0]!]}-high`
  }
}

/** Reconstruct the best five cards for display (bestFive is not used in hot paths). */
function pickBestFive(cards: Card[], cat: number, tb: number[], flushSuit: number): Card[] {
  const pool = [...cards]
  const used: Card[] = []
  const takeRank = (r: number, suitIdx?: number) => {
    const i = pool.findIndex(c => c.rank === r && (suitIdx === undefined || SUIT_INDEX[c.suit] === suitIdx))
    if (i >= 0) used.push(pool.splice(i, 1)[0]!)
  }

  if (cat === 8 || cat === 4) {
    const hi = tb[0]!
    const ranks = hi === 5 ? [5, 4, 3, 2, 14] : [hi, hi - 1, hi - 2, hi - 3, hi - 4]
    for (const r of ranks) takeRank(r, cat === 8 ? flushSuit : undefined)
    return used
  }
  if (cat === 5) {
    return pool.filter(c => SUIT_INDEX[c.suit] === flushSuit).sort((a, b) => b.rank - a.rank).slice(0, 5)
  }

  const spec: Record<number, number[]> = { 7: [4, 1], 6: [3, 2], 3: [3, 1, 1], 2: [2, 2, 1], 1: [2, 1, 1, 1], 0: [1, 1, 1, 1, 1] }
  const need = spec[cat]!
  for (let i = 0; i < need.length; i++) {
    for (let k = 0; k < need[i]!; k++) takeRank(tb[i]!)
  }
  return used
}

/**
 * Best 5-card hand from 5–7 cards. Fast bitmask path; identical rank/name/score
 * contract as the reference evaluator (bestHandOracle).
 */
export function bestHand(holeCards: Card[], community: Card[]): HandResult | null {
  const all = [...holeCards, ...community]
  if (all.length < 5) return null
  const { cat, tb, flushSuit } = eval7(all)
  return {
    rank: cat,
    name: nameFor(cat, tb),
    score: [cat, ...tb],
    bestFive: pickBestFive(all, cat, tb, flushSuit),
  }
}

// ─── Draw Detection ────────────────────────────────────────────
export interface DrawOptions {
  /**
   * Count only outs that are the hero's own. Off by default.
   *
   *  - A flush or straight draw the board holds by itself (four to it on the
   *    board, no hole card taking part) is skipped: the card that completes it
   *    completes it for everyone.
   *  - Trips count every card that fills them up, including the three that
   *    pair the hero's other hole card (K5 on K-K-9 is 7 outs, not 4).
   *
   * Every caller in the app asks for this — coach panel, bots, commentary,
   * the Hand Analysis modal and /replay-hand. The legacy count remains the
   * default only so the option reads as what it adds.
   */
  strict?: boolean
}

export function detectDraws(holeCards: Card[], community: Card[], opts: DrawOptions = {}): DrawInfo[] {
  if (community.length === 0) return []
  const strict = !!opts.strict
  const all = [...holeCards, ...community]
  const draws: DrawInfo[] = []
  const suits: Suit[] = ['hearts', 'diamonds', 'clubs', 'spades']
  const known = new Set(all.map(c => `${c.rank}-${c.suit}`))
  /** Unseen cards of a rank (optionally one suit) — the only thing an "out" can be. */
  const unseen = (rank: number, suit?: Suit): Card[] =>
    (suit ? [suit] : suits).filter(s => !known.has(`${rank}-${s}`)).map(s => ({ rank, suit: s }))
  const push = (type: string, outCards: Card[], cards: number[]) => {
    if (outCards.length > 0) draws.push({ type, outs: outCards.length, cards, outCards })
  }
  const madeRank = bestHand(holeCards, community)?.rank ?? HAND_RANKS.HIGH_CARD

  // Flush draw — four to a suit (a made flush is not a draw)
  if (madeRank < HAND_RANKS.FLUSH) {
    const suitCounts = new Map<Suit, number>()
    for (const c of all) suitCounts.set(c.suit, (suitCounts.get(c.suit) || 0) + 1)
    for (const [suit, count] of suitCounts) {
      if (count === 4) {
        // Four of a suit all on the board is the board's draw, not the hero's
        if (strict && !holeCards.some(c => c.suit === suit)) continue
        const outCards: Card[] = []
        for (let rank = 2; rank <= 14; rank++) outCards.push(...unseen(rank, suit))
        push(`${SUIT_SYMBOLS[suit]} Flush draw`, outCards, all.filter(c => c.suit === suit).map(c => c.rank))
      }
    }
  }

  // Straight draw — every five-card window missing exactly one rank contributes
  // that rank's unseen cards; the union decides open-ended (8) vs gutshot (4).
  // A-K-Q-J and A-2-3-4 each fit only one window, so they are gutshots.
  if (madeRank < HAND_RANKS.STRAIGHT) {
    const ranks = new Set(all.map(c => c.rank))
    const has = (r: number) => ranks.has(r === 1 ? 14 : r)
    const boardRankSet = new Set(community.map(c => c.rank))
    const onBoard = (r: number) => boardRankSet.has(r === 1 ? 14 : r)
    const missing = new Set<number>()
    const have = new Set<number>()
    for (let low = 1; low <= 10; low++) {
      const window = [low, low + 1, low + 2, low + 3, low + 4]
      const need = window.filter(r => !has(r))
      // A window the board fills four of by itself is the board's draw
      const usesHoleCard = window.some(r => has(r) && !onBoard(r))
      if (need.length === 1 && (!strict || usesHoleCard)) {
        missing.add(need[0] === 1 ? 14 : need[0]!)
        for (const r of window) if (has(r)) have.add(r === 1 ? 14 : r)
      }
    }
    if (missing.size > 0) {
      const outCards = [...missing].flatMap(r => unseen(r))
      // Two ranks five apart fill either end of the same four cards; any
      // other two are a gap each (7-8 with 5-9-J: a six or a ten)
      const lows = [...missing].map(r => (r === 14 && have.has(5) ? 1 : r))
      const openEnded = lows.some(r => lows.includes(r + 5))
      const type = outCards.length >= 8 || openEnded
        ? (openEnded ? 'Open-ended straight draw' : 'Double gutshot straight draw')
        : 'Gutshot straight draw'
      push(type, outCards, [...have].sort((a, b) => a - b))
    }
  }

  const holeRanks = holeCards.map(c => c.rank)
  const boardRanks = community.map(c => c.rank)
  const pocketPair = holeRanks.length === 2 && holeRanks[0] === holeRanks[1]

  // Overcards — unpaired hole cards above the board on the flop/turn. A pocket
  // pair's "overcards" are its set outs, counted below, not extra outs.
  if (community.length >= 3 && all.length <= 6 && !pocketPair) {
    const boardMax = Math.max(...boardRanks)
    const overcards = holeCards.filter(c => c.rank > boardMax)
    if (overcards.length > 0) {
      push(`${overcards.length} overcard${overcards.length > 1 ? 's' : ''}`,
        overcards.flatMap(c => unseen(c.rank)), overcards.map(c => c.rank))
    }
  }

  // Set draw — pocket pair that has not hit (two pair+ is covered by the boat draw)
  if (pocketPair && madeRank < HAND_RANKS.TWO_PAIR) {
    push('Set draw (pocket pair)', unseen(holeRanks[0]!), [holeRanks[0]!])
  }

  const rankCounts = new Map<number, number>()
  for (const c of all) rankCounts.set(c.rank, (rankCounts.get(c.rank) || 0) + 1)
  const pairedRanks = [...rankCounts.entries()].filter(([, n]) => n === 2).map(([r]) => r)
  const tripRanks = [...rankCounts.entries()].filter(([, n]) => n === 3).map(([r]) => r)
  const heroPairedRanks = pairedRanks.filter(r => holeRanks.includes(r))

  // Two pair (using a hole card) → full house: the remaining cards of each paired rank
  if (heroPairedRanks.length >= 1 && pairedRanks.length >= 2 && tripRanks.length === 0) {
    push('Full house draw', pairedRanks.flatMap(r => unseen(r)), pairedRanks)
  }

  // Trips (using a hole card) → quads (the last card) or a full house (board pairs)
  const heroTripRanks = tripRanks.filter(r => holeRanks.includes(r))
  if (heroTripRanks.length > 0 && strict) {
    // Any other card in play that pairs makes the boat — the board's cards
    // and the hero's own kicker alike. Already full: only quads improve it.
    const full = madeRank >= HAND_RANKS.FULL_HOUSE
    const kickerRanks = full ? [] : [...rankCounts.entries()].filter(([, n]) => n === 1).map(([r]) => r)
    push(full ? 'Quads draw' : 'Quads/full house draw',
      [...heroTripRanks.flatMap(r => unseen(r)), ...kickerRanks.flatMap(r => unseen(r))], heroTripRanks)
  } else if (heroTripRanks.length > 0) {
    const nonTripBoardRanks = [...new Set(boardRanks.filter(r => !tripRanks.includes(r)))]
    push('Quads/full house draw',
      [...heroTripRanks.flatMap(r => unseen(r)), ...nonTripBoardRanks.flatMap(r => unseen(r))], heroTripRanks)
  }

  // One pair made with a hole card (not a pocket pair) → trips
  if (!pocketPair && heroPairedRanks.length === 1 && pairedRanks.length === 1 && tripRanks.length === 0) {
    push('Trips draw', unseen(heroPairedRanks[0]!), [heroPairedRanks[0]!])
  }

  return draws
}

// ─── Deduplicated Outs ─────────────────────────────────────────
export function totalOuts(draws: DrawInfo[]): number {
  const seen = new Set<string>()
  for (const d of draws) for (const c of d.outCards) seen.add(`${c.rank}-${c.suit}`)
  return seen.size
}

// ─── Probability Calculations ──────────────────────────────────
export function probNextCard(outs: number, cardsRemaining: number): number {
  if (cardsRemaining <= 0 || outs <= 0) return 0
  return (outs / cardsRemaining) * 100
}

export function probByRiver(outs: number, cardsRemaining: number): number {
  if (cardsRemaining <= 1 || outs <= 0) return 0
  const miss1 = (cardsRemaining - outs) / cardsRemaining
  const miss2 = (cardsRemaining - 1 - outs) / (cardsRemaining - 1)
  return (1 - miss1 * miss2) * 100
}

// ─── Monte Carlo Runouts (shared hot loop) ─────────────────────
/**
 * One pass of random runouts computing BOTH hero equity vs numOpponents
 * random hands AND the hero hand-category histogram. The deck is built
 * once and only the needed prefix is re-shuffled each iteration (uniform
 * over the drawn cards; far less work than a full Fisher-Yates per
 * iteration). analyzeHand gets equity and improvement probabilities
 * from a single pass instead of two independent simulations.
 */
function runoutStats(
  holeCards: [Card, Card],
  community: Card[],
  numOpponents: number,
  iterations: number,
  rng: Rng,
): { equityPct: number; categoryCounts: number[] } {
  const usedKeys = new Set([
    ...holeCards.map(c => `${c.rank}-${c.suit}`),
    ...community.map(c => `${c.rank}-${c.suit}`),
  ])
  const remaining: Card[] = []
  const suits: Suit[] = ['hearts', 'diamonds', 'clubs', 'spades']
  for (const suit of suits) {
    for (let rank = 2; rank <= 14; rank++) {
      if (!usedKeys.has(`${rank}-${suit}`)) remaining.push({ rank, suit })
    }
  }

  const boardNeeded = 5 - community.length
  const cardsNeeded = boardNeeded + 2 * numOpponents
  const categoryCounts = new Array(9).fill(0)
  let shares = 0 // pots won, a tied pot counted as the hero's share of it

  // Zero-allocation loop: one reusable 7-card buffer feeds rank7 (a pure
  // reader). Slots 2-6 hold the board; slots 0-1 swap between hero and
  // each opponent's hole cards.
  const seven: Card[] = new Array(7)
  for (let b = 0; b < community.length; b++) seven[b + 2] = community[b]!

  for (let i = 0; i < iterations; i++) {
    // Partial Fisher-Yates: shuffle only the prefix we will draw
    for (let j = 0; j < cardsNeeded && j < remaining.length; j++) {
      const k = j + Math.floor(rng() * (remaining.length - j))
      ;[remaining[j], remaining[k]] = [remaining[k]!, remaining[j]!]
    }

    let idx = 0
    for (let b = community.length; b < 5; b++) seven[b + 2] = remaining[idx++]!

    seven[0] = holeCards[0]
    seven[1] = holeCards[1]
    const heroRank = rank7(seven)
    categoryCounts[handCategory7(seven)]++

    let heroBest = true
    let sharing = 1 // players with the best hand, hero included
    for (let opp = 0; opp < numOpponents; opp++) {
      seven[0] = remaining[idx++]!
      seven[1] = remaining[idx++]!
      const oppRank = rank7(seven)
      if (oppRank > heroRank) {
        heroBest = false
        break
      }
      if (oppRank === heroRank) sharing++
    }
    // A three-way chop pays a third, not a half
    if (heroBest) shares += 1 / sharing
  }

  return { equityPct: (shares / iterations) * 100, categoryCounts }
}

// ─── Monte Carlo Equity Estimate ───────────────────────────────
export function estimateEquity(
  holeCards: [Card, Card],
  community: Card[],
  numOpponents: number,
  iterations: number = 1000,
  rng: Rng = Math.random,
): number {
  return runoutStats(holeCards, community, numOpponents, iterations, rng).equityPct
}

// ─── Hand Description (contextual) ────────────────────────────
export function describeHand(holeCards: [Card, Card], community: Card[]): string {
  if (community.length === 0) {
    // Preflop: describe the hole cards
    const [a, b] = [...holeCards].sort((x, y) => y.rank - x.rank)
    const paired = a.rank === b.rank
    const suited = a.suit === b.suit

    if (paired) return `Pocket ${RANK_DISPLAY[a.rank]}s`
    return `${RANK_DISPLAY[a.rank]}-${RANK_DISPLAY[b.rank]}${suited ? ' suited' : ' offsuit'}`
  }

  const result = bestHand(holeCards, community)
  if (!result) return 'Unknown'

  // Add context about hole card usage
  const boardRanks = community.map(c => c.rank)
  const holeRanks = holeCards.map(c => c.rank)

  if (result.rank === 1) {
    const pairRank = result.score[1]
    const boardMax = Math.max(...boardRanks)
    if (holeRanks.includes(pairRank)) {
      // A pocket pair above every board card is an overpair, not top pair
      if (holeRanks[0] === holeRanks[1] && pairRank > boardMax) return `Overpair, pocket ${RANK_DISPLAY[pairRank]}s`
      // A pocket pair with a higher card on the board has not paired the board
      if (holeRanks[0] === holeRanks[1]) return `Pocket ${RANK_DISPLAY[pairRank]}s, under the board's ${RANK_DISPLAY[boardMax]}`
      // The kicker is the hero's own other card, not the best card on the board
      const kicker = holeRanks[0] === pairRank ? holeRanks[1]! : holeRanks[0]!
      if (pairRank === boardMax) return `Top Pair, ${RANK_DISPLAY[kicker]}-kicker`
      const boardOrder = [...new Set(boardRanks)].sort((a, b) => b - a)
      const place = boardOrder.indexOf(pairRank)
      if (place === boardOrder.length - 1) return `Bottom Pair of ${RANK_DISPLAY[pairRank]}s`
      return `${place === 1 ? 'Middle' : place === 2 ? 'Third' : 'Fourth'} Pair of ${RANK_DISPLAY[pairRank]}s`
    }
    return result.name
  }

  // Two pair — show the kicker
  if (result.rank === 2) {
    // score = [2, highPairRank, lowPairRank, kicker]
    const kicker = result.score[3]
    if (kicker) return `${result.name}, ${RANK_DISPLAY[kicker]}-kicker`
    return result.name
  }

  // Full house — show over what
  if (result.rank === 6) {
    // score = [6, tripsRank, pairRank]
    return `${RANK_DISPLAY[result.score[1]]}s full of ${RANK_DISPLAY[result.score[2]]}s`
  }

  // Flush — show high card
  if (result.rank === 5) {
    return `${RANK_DISPLAY[result.score[1]]}-high Flush`
  }

  // Straight — show high card
  if (result.rank === 4) {
    return `Straight, ${RANK_DISPLAY[result.score[1]]}-high`
  }

  // Trips — show kicker
  if (result.rank === 3) {
    return `Three ${RANK_DISPLAY[result.score[1]]}s, ${RANK_DISPLAY[result.score[2]]}-kicker`
  }

  // Quads, straight flush — just the name
  if (result.rank >= 7) return result.name

  // High card — mention what we have
  const highCard = Math.max(...holeRanks)
  if (highCard === 14) return 'Ace-high'
  if (highCard === 13) return 'King-high'
  return result.name
}

// ─── Price of a Call ───────────────────────────────────────────
export interface CallPrice {
  call: number       // what calling costs: the bet, capped at the hero's stack
  pot: number        // the pot that call can win
  neededPct: number  // break-even equity, 0-100
  ratio: number      // pot : call
}

/**
 * The price the hero is really being laid. A player cannot call more than
 * they have: facing a bet bigger than the stack, the call is the all-in
 * amount, and the part of the bet it does not cover goes back to the bettor,
 * so it comes out of the pot being played for. (Exact heads-up. Multiway,
 * other callers' matching chips form a side pot the hero cannot win either,
 * so this still slightly flatters the price.)
 *
 * `pot` includes the bet being faced. Returns null when there is nothing to
 * call. An unknown or empty stack leaves the bet uncapped.
 */
export function callPrice(pot: number, toCall: number, heroChips?: number): CallPrice | null {
  if (!(toCall > 0)) return null
  const call = heroChips !== undefined && heroChips > 0 ? Math.min(toCall, heroChips) : toCall
  const winnable = Math.max(pot - (toCall - call), 0)
  return { call, pot: winnable, neededPct: (call / (winnable + call)) * 100, ratio: winnable / call }
}

// ─── Equity Against a Bet ──────────────────────────────────────
/**
 * Monte Carlo equity is measured against RANDOM hands. A player who bets is
 * not holding a random hand, so that figure overstates how often the hero is
 * good when facing a bet. This is a deliberately simple correction, not a
 * range model:
 *
 *   adjusted = e × (1 − d × (1 − e))      d = 25% + 35% × (bet ÷ pot), max 60%
 *
 * The discount scales with the hero's own share of losing hands (1 − e), so
 * a near-nut hand barely moves, while a medium hand loses up to a quarter of
 * its equity against a pot-sized bet (60% → 46%) and less against a small
 * one (60% → 51% at a third of the pot).
 *
 * A flush or straight draw wins by getting there, whatever the bettor
 * holds, so the result never falls below `drawFloorPct` — the chance of
 * completing one — and never rises above the raw equity.
 */
export function equityVsBettingRange(equityPct: number, betToPot: number, drawFloorPct: number = 0): number {
  const e = Math.min(Math.max(equityPct, 0), 100) / 100
  const d = Math.min(0.6, 0.25 + 0.35 * Math.max(betToPot, 0))
  const adjusted = e * (1 - d * (1 - e)) * 100
  return Math.max(adjusted, Math.min(equityPct, drawFloorPct))
}

// ─── Action Recommendation ─────────────────────────────────────
/** What `recommend` may be told about the spot beyond equity and price. */
export interface RecommendSpot {
  /** What the hole cards really add to the board (`handStrength`). Postflop guards need it. */
  strength?: HandStrength
  /** Postflop: times the hero has been raised on this street after putting chips in. */
  raisesFaced?: number
  /** Preflop: raises so far (1 = an open, 2 = a 3-bet, 3 = a 4-bet). */
  preflopRaises?: number
}

/**
 * " This call needs 33% equity; you have 41%." Whole numbers, unless they
 * would round to the same figure while the verdict depends on the
 * difference: "needs 33%; you have 33%. Fold." reads as a mistake.
 */
export function priceSentence(needed: number, equity: number): string {
  const same = Math.round(needed) === Math.round(equity) && needed !== equity
  const f = (x: number) => (same ? x.toFixed(1) : String(Math.round(x)))
  return ` This call needs ${f(needed)}% equity; you have ${f(equity)}%.`
}

/** Weak-pair calls: the most a call may cost, as equity needed, by street. */
const WEAK_PAIR_MAX_PRICE: Record<string, number> = { flop: 25, turn: 22, river: 20 }

/**
 * The recommended action. Equity against random hands, even discounted for a
 * bet, flatters a medium hand: second pair heads-up shows about 80%. Played
 * on equity alone the advice raised it, re-raised it and put a stack in with
 * it, and called bets with nothing. So the equity-based answer (`recommendBase`)
 * is checked against what the hand actually is and how much raising there
 * has been:
 *
 *  - preflop, a pot raised twice or more is continued only with the hands
 *    that want it (3-bet: JJ+/AK-suited raise, TT/AK/AQ-suited call; 4-bet:
 *    AA/KK raise, QQ/JJ/AK-suited call);
 *  - postflop, raising a bet takes top pair or better (two pair or better on
 *    the river), or a draw strong enough to semi-bluff;
 *  - once the hero has been raised, only two pair or better raises again
 *    (three of a kind or better the second time), top pair calls once and
 *    folds to a second raise, and less than top pair folds;
 *  - a call with nothing needs a real draw or a cheap price, and a call with
 *    a pair below top pair needs a small bet;
 *  - a pair below top pair is not bet on the turn or river.
 */
export function recommend(
  street: string,
  equity: number,
  draws: DrawInfo[],
  madeHand: HandResult | null,
  chenScoreVal: number,
  position: string,
  facingBet: boolean = true,
  potOddsNeeded?: number,
  preflopRaised: boolean = false,
  spot: RecommendSpot = {},
): { action: HandAnalysis['action']; reasoning: string } {
  type Rec = { action: HandAnalysis['action']; reasoning: string }
  if (street === 'preflop') {
    const raises = spot.preflopRaises ?? 0
    if (facingBet && raises >= 2) {
      const allInPrice = potOddsNeeded !== undefined && potOddsNeeded > 45
      if (raises >= 3) {
        if (chenScoreVal >= 16) return { action: 'RAISE', reasoning: `The pot has been raised ${raises} times and you hold aces or kings — put the rest in.` }
        if (chenScoreVal >= 12) return { action: 'CALL', reasoning: `A very strong hand, but a pot raised ${raises} times is full of aces and kings — call, do not raise again.` }
        return { action: 'FOLD', reasoning: `The pot has been raised ${raises} times: only the very best hands continue — fold.` }
      }
      if (chenScoreVal >= 12) return { action: 'RAISE', reasoning: `Premium hand facing a re-raise — raise again for value.` }
      if (chenScoreVal >= 10) {
        return allInPrice
          ? { action: 'FOLD', reasoning: `Strong hand, but the re-raise is too large to call with it — fold.` }
          : { action: 'CALL', reasoning: `Strong hand facing a re-raise — call; raising again is for the very best hands.` }
      }
      return { action: 'FOLD', reasoning: `Facing a re-raise, this hand is not strong enough to continue — fold.` }
    }
    return recommendBase(street, equity, draws, madeHand, chenScoreVal, position, facingBet, potOddsNeeded, preflopRaised)
  }

  const base: Rec = recommendBase(street, equity, draws, madeHand, chenScoreVal, position, facingBet, potOddsNeeded, preflopRaised)
  const strength = spot.strength
  if (!strength) return base

  const isRiver = street === 'river'
  const outs = isRiver ? 0 : totalOuts(draws)
  const strongDraw = !isRiver && draws.some(d => d.outs >= 8)
  const pct = Math.round(equity)
  const priced = facingBet && potOddsNeeded !== undefined && potOddsNeeded > 0
  const needed = priced ? Math.round(potOddsNeeded!) : 0
  const priceOk = !priced || equity >= potOddsNeeded!
  const drawPriceOk = strongDraw && priced && equity >= potOddsNeeded! - 6
  const raisesFaced = spot.raisesFaced ?? 0
  const madeRank: Record<HandStrength, number> = { 'air': 0, 'weak-pair': 1, 'top-pair': 2, 'two-pair': 3, 'strong': 4 }
  const made = madeRank[strength]
  const what = strength === 'air' ? 'no made hand' : strength === 'weak-pair' ? 'a pair below top pair' : strength === 'top-pair' ? 'top pair' : strength === 'two-pair' ? 'two pair' : 'a very strong hand'
  const priceNote = priced ? priceSentence(potOddsNeeded!, equity) : ''

  if (!facingBet) {
    if (base.action === 'RAISE') {
      // Betting: a board-made hand is no hand, and a small pair stops betting after the flop
      const semiBluff = equity < 55 && outs >= 12
      if (strength === 'air' && !semiBluff) return { action: 'CHECK', reasoning: `The board is doing the work here, not your cards — check.` }
      if (strength === 'weak-pair' && street !== 'flop') {
        return { action: 'CHECK', reasoning: `A pair below top pair: a bet now is called mostly by better hands — check and take the showdown.` }
      }
    }
    return base
  }

  // Facing a raise after putting chips in on this street
  if (raisesFaced >= 1) {
    const raiseAgain = raisesFaced === 1 ? made >= 3 : made >= 4
    if (base.action === 'RAISE' && raiseAgain) return base
    const callOk = made >= 3 || (made === 2 && raisesFaced === 1) || (strongDraw && (priceOk || drawPriceOk))
    if (callOk && (priceOk || drawPriceOk)) {
      return made >= 2
        ? { action: 'CALL', reasoning: `You were raised with ${what}: strong enough to call, not to raise again.${priceNote}` }
        : { action: 'CALL', reasoning: `You were raised, but ${outs} outs at this price are worth a call.${priceNote}` }
    }
    return raisesFaced === 1
      ? { action: 'FOLD', reasoning: `You were raised and hold ${what}: a raise here is usually a better hand — fold.` }
      : { action: 'FOLD', reasoning: `You have been raised ${raisesFaced} times on this street and hold ${what}: that is almost always beaten — fold.` }
  }

  // Facing a bet
  if (base.action === 'RAISE') {
    const semiBluff = equity < 55 && outs >= 12
    const mayRaise = semiBluff || made >= 3 || (made === 2 && !isRiver)
    if (mayRaise) return base
    if (made >= 2 && priceOk) return { action: 'CALL', reasoning: `Top pair on the river: good enough to call, not to raise.${priceNote}` }
    // fall through to the calling rules with the base answer treated as a call
  }
  if (base.action === 'RAISE' || base.action === 'CALL') {
    if (strength === 'air') {
      const drawCall = (strongDraw && (priceOk || drawPriceOk)) || (outs >= 4 && priced && needed <= 20 && priceOk)
      if (drawCall) return base.action === 'CALL' ? base : { action: 'CALL', reasoning: `${outs} outs at this price are worth a call.${priceNote}` }
      return { action: 'FOLD', reasoning: outs > 0
        ? `No made hand and only ${outs} outs: not enough to call this bet — fold.`
        : `No made hand and no draw: the equity shown is against random hands, and a player who bets has more than that — fold.` }
    }
    if (strength === 'weak-pair') {
      const cap = WEAK_PAIR_MAX_PRICE[street] ?? 20
      const cheap = !priced || needed <= cap
      if ((cheap && priceOk) || (strongDraw && (priceOk || drawPriceOk))) {
        return { action: 'CALL', reasoning: `A pair below top pair and a small bet — call.${priceNote}` }
      }
      return { action: 'FOLD', reasoning: priceOk
        ? `A pair below top pair is not enough against a bet this size: the ${pct}% shown counts every hand the bettor could hold, and the hands that bet this much beat you far more often — fold.`
        : `A pair below top pair is not enough against a bet this size — fold.${priceNote}` }
    }
    if (base.action === 'RAISE') return { action: priceOk ? 'CALL' : 'FOLD', reasoning: priceOk ? `Call.${priceNote}` : `The bet is too big — fold.${priceNote}` }
  }
  return base
}

function recommendBase(
  street: string,
  equity: number,
  draws: DrawInfo[],
  madeHand: HandResult | null,
  chenScoreVal: number,
  position: string,
  facingBet: boolean = true,
  potOddsNeeded?: number, // % equity the call needs; undefined = price unknown (legacy thresholds)
  preflopRaised: boolean = false, // preflop only: the bet to call is a raise, not just the blind
): { action: HandAnalysis['action']; reasoning: string } {
  // Helper: if not facing a bet, CALL becomes CHECK
  function maybeCheck(result: { action: HandAnalysis['action']; reasoning: string }) {
    if (!facingBet && result.action === 'CALL') {
      return { action: 'CHECK' as const, reasoning: result.reasoning.replace(/call/gi, 'check') }
    }
    return result
  }
  // Preflop logic — hand strength is the Chen score; what it is worth
  // depends on the action: nothing to call (the big blind's option), an
  // unraised pot, or a raise to call.
  if (street === 'preflop') {
    const isLate = ['BTN', 'CO', 'D', 'D/SB', 'D/BTN'].includes(position)
    const raised = facingBet && preflopRaised
    // A raise so big the call needs near coin-flip equity (a 3-bet shove, a
    // large squeeze) is only a call with a premium hand.
    const bigRaise = raised && potOddsNeeded !== undefined && potOddsNeeded > 45

    if (chenScoreVal >= 10) {
      return raised
        ? { action: 'RAISE', reasoning: `Premium hand facing a raise — re-raise for value.` }
        : { action: 'RAISE', reasoning: `Premium hand — raise for value from any position.` }
    }
    if (chenScoreVal >= 8) {
      if (bigRaise) return { action: 'FOLD', reasoning: `Strong hand, but not strong enough to call a raise this large — fold.` }
      if (raised) return { action: 'CALL', reasoning: `Strong hand facing a raise — call and see a flop.` }
      return { action: 'RAISE', reasoning: `Strong hand — raise for value.` }
    }
    if (chenScoreVal >= 6) {
      if (!facingBet) return { action: 'CHECK', reasoning: `Playable hand and nothing to call — check and see a free flop.` }
      if (raised) {
        if (bigRaise) return { action: 'FOLD', reasoning: `Playable hand, but the raise is too large to call — fold.` }
        return isLate || position === 'BB'
          ? { action: 'CALL', reasoning: `Playable hand facing a raise — call ${isLate ? 'in position' : 'from the big blind, where you close the action'}.` }
          : { action: 'FOLD', reasoning: `Playable hand, but facing a raise out of position — fold.` }
      }
      if (isLate) {
        return { action: 'RAISE', reasoning: `Playable hand in late position — raise to steal blinds or see a flop.` }
      }
      return { action: 'CALL', reasoning: `Playable hand but early position — call or fold depending on action.` }
    }
    if (chenScoreVal >= 4) {
      if (!facingBet) return { action: 'CHECK', reasoning: `Marginal hand and nothing to call — check and see a free flop.` }
      if (raised) return { action: 'FOLD', reasoning: `Marginal hand facing a raise — fold.` }
      if (isLate) {
        return { action: 'CALL', reasoning: `Marginal hand — only play in late position if cheap. Consider folding to a raise.` }
      }
      return { action: 'FOLD', reasoning: `Marginal hand in early position — fold.` }
    }
    // Never fold when checking is free
    if (!facingBet) return { action: 'CHECK', reasoning: `Weak hand, but there is nothing to call — check and see a free flop.` }
    return raised
      ? { action: 'FOLD', reasoning: `Weak hand facing a raise — fold.` }
      : { action: 'FOLD', reasoning: `Weak hand — fold preflop.` }
  }

  // Postflop logic
  const handRank = madeHand?.rank ?? 0
  // On the river, no more cards to come — draws are irrelevant for recommendations
  const isRiver = street === 'river'
  const hasStrongDraw = !isRiver && draws.some(d => d.outs >= 8)
  const totalDrawOuts = isRiver ? 0 : totalOuts(draws)
  // The price: a call is only a call if equity covers what the pot is laying.
  // A strong draw gets a few points of slack for implied odds on later streets.
  const pct = Math.round(equity)
  const priced = facingBet && potOddsNeeded !== undefined && potOddsNeeded > 0
  const needed = priced ? Math.round(potOddsNeeded!) : 0
  const priceOk = !priced || equity >= potOddsNeeded!
  const impliedOk = priced && !priceOk && hasStrongDraw && equity >= potOddsNeeded! - 6
  const priceNote = priced ? priceSentence(potOddsNeeded!, equity) : ''
  const outsNote = totalDrawOuts > 0 ? `${totalDrawOuts} outs to improve. ` : ''

  // Very strong hand
  if (equity >= 75) {
    return facingBet
      ? { action: 'RAISE', reasoning: `Very strong hand (${Math.round(equity)}% equity) — raise for value.` }
      : { action: 'RAISE', reasoning: `Very strong hand (${Math.round(equity)}% equity) — bet for value.` }
  }

  // Strong hand
  if (equity >= 55) {
    if (handRank >= 2) {
      return facingBet
        ? { action: 'RAISE', reasoning: `Strong made hand with ${Math.round(equity)}% equity — raise for value and protection.` }
        : { action: 'RAISE', reasoning: `Strong made hand with ${Math.round(equity)}% equity — bet for value and protection.` }
    }
    if (!facingBet) return { action: 'CHECK', reasoning: `Decent equity (${pct}%) — check and see the next card.` }
    return priceOk
      ? { action: 'CALL', reasoning: `Decent equity (${pct}%) — call and reevaluate.${priceNote}` }
      : { action: 'FOLD', reasoning: `Decent equity (${pct}%), but the bet is too big.${priceNote}` }
  }

  // Drawing hand with good equity
  if (equity >= 35 || hasStrongDraw) {
    if (totalDrawOuts >= 12 && (priceOk || impliedOk)) {
      return facingBet
        ? { action: 'RAISE', reasoning: `Monster draw with ${totalDrawOuts} outs (${pct}% equity) — semi-bluff raise.` }
        : { action: 'RAISE', reasoning: `Monster draw with ${totalDrawOuts} outs (${pct}% equity) — semi-bluff bet.` }
    }
    if (!facingBet) return { action: 'CHECK', reasoning: street === 'river' ? 'Not strong enough to bet for value — check.' : `${outsNote}Check to see a free card.` }
    if (priceOk) {
      return { action: 'CALL', reasoning: priced
        ? `${outsNote}${pct}% equity covers the ${needed}% this call needs — call.`
        : `${outsNote}${pct}% equity — call if pot odds justify.` }
    }
    if (impliedOk) {
      return { action: 'CALL', reasoning: `${outsNote}${pct}% equity is a little short of the ${needed}% needed, but a strong draw has implied odds — call.` }
    }
    return { action: 'FOLD', reasoning: `${outsNote}The price is wrong — fold.${priceNote}` }
  }

  // Marginal — depends on whether facing a bet
  if (facingBet) {
    if (priced) {
      return priceOk
        ? { action: 'CALL', reasoning: `Marginal hand (${pct}% equity), but the bet is small enough.${priceNote}` }
        : { action: 'FOLD', reasoning: `Only ${pct}% equity facing a bet${totalDrawOuts > 0 ? ` with ${totalDrawOuts} outs` : ''} — fold.${priceNote}` }
    }
    // Price unknown: fall back to bare equity thresholds
    if (equity < 25) {
      return { action: 'FOLD', reasoning: `Only ${pct}% equity facing a bet${totalDrawOuts > 0 ? ` with ${totalDrawOuts} outs` : ''} — fold.` }
    }
    return { action: 'CALL', reasoning: `Marginal hand (${pct}% equity) — calling is borderline. Consider pot odds.` }
  }

  // Not facing a bet — check for free
  if (equity >= 20 && totalDrawOuts >= 4) {
    return { action: 'CHECK', reasoning: `Weak hand but ${totalDrawOuts} outs to improve — check for a free card.` }
  }

  if (handRank === 0 && totalDrawOuts === 0) {
    return isRiver
      ? { action: 'CHECK', reasoning: `No made hand on the river — check and minimize losses.` }
      : { action: 'CHECK', reasoning: `No made hand, no draw — check and hope to improve.` }
  }

  return { action: 'CHECK', reasoning: `Marginal hand (${Math.round(equity)}% equity) — check and minimize losses.` }
}

// ─── Hand Improvement Probabilities (Monte Carlo) ──────────────
/**
 * Simulates random runouts from the current board and counts how
 * often each hand rank is achieved. Returns probabilities for all
 * 9 hand ranks, marking the current rank and anything below it.
 */
export function simulateHandProbabilities(
  holeCards: [Card, Card],
  community: Card[],
  iterations: number = 800,
  rng: Rng = Math.random,
): HandProbability[] {
  const currentResult = community.length >= 3 ? bestHand(holeCards, community) : null
  const currentRank = currentResult?.rank ?? -1

  // If we're at the river or showdown, no simulation needed — it's determined
  if (community.length >= 5) {
    return HAND_RANK_ORDER.map(({ rank, name }) => ({
      rank,
      name,
      current: currentRank >= rank,
      probability: currentRank === rank ? 100 : 0,
    }))
  }

  const { categoryCounts } = runoutStats(holeCards, community, 0, iterations, rng)
  return categoryProbabilities(categoryCounts, iterations, currentRank)
}

function categoryProbabilities(counts: number[], iterations: number, currentRank: number): HandProbability[] {
  return HAND_RANK_ORDER.map(({ rank, name }) => ({
    rank,
    name,
    current: currentRank >= rank,
    probability: Math.round((counts[rank]! / iterations) * 1000) / 10,
  }))
}

const HAND_RANK_ORDER = [
  { rank: 8, name: 'Straight Flush' },
  { rank: 7, name: 'Four of a Kind' },
  { rank: 6, name: 'Full House' },
  { rank: 5, name: 'Flush' },
  { rank: 4, name: 'Straight' },
  { rank: 3, name: 'Three of a Kind' },
  { rank: 2, name: 'Two Pair' },
  { rank: 1, name: 'One Pair' },
  { rank: 0, name: 'High Card' },
]

// ─── Full Analysis ─────────────────────────────────────────────
export function analyzeHand(
  holeCards: [Card, Card],
  community: Card[],
  streetName: string,
  numOpponents: number,
  position: string,
  toCall: number = 0,
  rng: Rng = Math.random,
  pot: number = 0,
  // hero's stack (caps the call), the big blind (tells a raise from a limp), and how much raising there has been
  opts: { heroChips?: number; bb?: number; raisesFaced?: number; preflopRaises?: number } = {},
): HandAnalysis {
  const chen = chenScore(holeCards)
  const chenMax = chenPlusScore(holeCards, position)
  const { tier, label } = preflopTier(chenMax)

  const madeHand = community.length >= 3 ? bestHand(holeCards, community) : null
  const handDesc = describeHand(holeCards, community)
  // Coach view: only the hero's own outs (see DrawOptions.strict)
  const draws = detectDraws(holeCards, community, { strict: true })
  const outs = totalOuts(draws)

  // Cards remaining in deck
  const knownCards = 2 + community.length
  const remaining = 52 - knownCards

  const probNext = probNextCard(outs, remaining)
  const probRiver = community.length === 3 ? probByRiver(outs, remaining) : probNext

  // Equity + improvement probabilities from ONE Monte Carlo pass preflop and
  // postflop (equity and the category histogram walk the same 1,000 runouts);
  // the river is deterministic.
  const currentRank = madeHand?.rank ?? -1
  let equity: number
  let handProbabilities: HandProbability[]
  if (community.length >= 5) {
    equity = estimateEquity(holeCards, community, numOpponents, 1000, rng)
    handProbabilities = simulateHandProbabilities(holeCards, community, 800, rng)
  } else {
    const stats = runoutStats(holeCards, community, numOpponents, 1000, rng)
    equity = stats.equityPct
    handProbabilities = categoryProbabilities(stats.categoryCounts, 1000, currentRank)
  }

  // Price of the call: the equity needed to break even on a call right now,
  // with the call capped at what the hero can actually put in
  const price = pot >= 0 ? callPrice(pot, toCall, opts.heroChips) : null
  const potOddsNeeded = price?.neededPct ?? 0

  // Facing a postflop bet, judge the call against a betting range rather
  // than random hands. The bet's size is measured against the pot before it.
  let equityVsRange = equity
  if (price && community.length >= 3) {
    const potBeforeBet = price.pot - price.call
    const betToPot = potBeforeBet > 0 ? price.call / potBeforeBet : 1
    const cleanDraws = community.length < 5 ? draws.filter(d => /flush draw|straight draw/i.test(d.type)) : []
    const cleanOuts = totalOuts(cleanDraws)
    const drawFloor = community.length === 3 ? probByRiver(cleanOuts, remaining) : probNextCard(cleanOuts, remaining)
    equityVsRange = equityVsBettingRange(equity, betToPot, drawFloor)
  }

  // Preflop, any chips to call in the big blind mean a raise; everywhere else
  // a raise is a call of more than one big blind (unknowable without the blind).
  const preflopRaised = toCall > 0 && (position === 'BB' || (opts.bb !== undefined && toCall > opts.bb))

  const strength = handStrength(holeCards, community)
  const rec = recommend(streetName, equityVsRange, draws, madeHand, chen, position, toCall > 0, pot > 0 && price ? potOddsNeeded : undefined, preflopRaised,
    { strength: community.length >= 3 ? strength : undefined, raisesFaced: opts.raisesFaced, preflopRaises: opts.preflopRaises })
  const action = rec.action
  const discounted = Math.round(equityVsRange) < Math.round(equity)
  const reasoning = discounted
    ? `${rec.reasoning} (Equity here is judged against a betting range: ${Math.round(equity)}% vs random hands, about ${Math.round(equityVsRange)}% vs a hand that bets this size.)`
    : rec.reasoning

  return {
    madeHand,
    handDescription: handDesc,
    chenScore: chen,
    chenMaxScore: chenMax,
    preflopTier: tier,
    preflopTierLabel: label,
    draws,
    totalOuts: outs,
    probNextCard: Math.round(probNext * 10) / 10,
    probByRiver: Math.round(probRiver * 10) / 10,
    equity: Math.round(equity * 10) / 10,
    equityVsRange: Math.round(equityVsRange * 10) / 10,
    strength,
    handProbabilities,
    potOddsNeeded: Math.round(potOddsNeeded * 10) / 10,
    callAmount: price?.call ?? 0,
    action,
    reasoning,
  }
}


// ─── What the hand is really worth ─────────────────────────────
/**
 * How strong the hero's made hand is, counting only what the hole cards add.
 * The rank alone misleads: "two pair" on a paired board is one pair, and a
 * pair that is on the board is nothing.
 *
 *   air        nothing, or nothing beyond what the board gives everybody
 *   weak-pair  one pair below top pair (middle, bottom, a pocket pair under the board)
 *   top-pair   top pair or an overpair. A pair on the board belongs to everybody, so the
 *              card to beat is the highest one the board has not paired: queens on
 *              K-K-9-9-2 lose only to a king, a nine or aces
 *   two-pair   two pair using both hole cards or a hole pair plus a board card pair of the hero's own
 *   strong     three of a kind or better, made with at least one hole card
 */
export type HandStrength = 'air' | 'weak-pair' | 'top-pair' | 'two-pair' | 'strong'

export function handStrength(holeCards: [Card, Card], community: Card[]): HandStrength {
  if (community.length < 3) return 'air'
  const full = bestHand(holeCards, community)
  if (!full) return 'air'
  const boardCount = new Map<number, number>()
  for (const c of community) boardCount.set(c.rank, (boardCount.get(c.rank) ?? 0) + 1)
  const cardToBeat = Math.max(0, ...[...boardCount.entries()].filter(([, n]) => n === 1).map(([r]) => r))
  const boardPairs = [...boardCount.values()].filter(n => n >= 2).length
  const boardTrips = [...boardCount.values()].some(n => n >= 3)
  const [h1, h2] = [holeCards[0].rank, holeCards[1].rank]
  const pocket = h1 === h2
  // The pair the hole cards make: a pocket pair, or a hole card matching the board
  const holePairRank = pocket ? h1 : Math.max(boardCount.has(h1) ? h1 : 0, boardCount.has(h2) ? h2 : 0)
  const onePair = (): HandStrength => {
    if (holePairRank === 0) return 'air'
    return holePairRank >= cardToBeat ? 'top-pair' : 'weak-pair'
  }

  if (full.rank >= 4) {
    // A straight or better that is entirely on the board belongs to everyone
    if (community.length === 5) {
      const board = bestHand([], community)
      if (board && board.rank === full.rank && compareScores(board.score, full.score) === 0) return 'air'
    }
    // A pair under three of a kind on the board: a full house in name, one pair in fact
    if (full.rank === 6 && boardTrips && boardCount.get(full.score[1]!)! >= 3) return onePair()
    return 'strong'
  }
  if (full.rank === 3) return boardTrips ? onePair() : 'strong'
  if (full.rank === 2) {
    // Two pairs on the board: a third pair plays only if it beats one of them
    if (boardPairs >= 2) return full.score.slice(1, 3).includes(holePairRank) ? onePair() : 'air'
    if (boardPairs === 1) return onePair()
    return 'two-pair'
  }
  if (full.rank === 1) return boardPairs >= 1 ? 'air' : onePair()
  return 'air'
}
