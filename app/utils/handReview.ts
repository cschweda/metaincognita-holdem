/**
 * Hand review: a saved hand as a reader wants it. A one-line title in plain
 * words, the hand street by street with the pot going into each street, who
 * showed what, and the coach's notes on the hero's decisions.
 *
 * The street breakdown is built from the same PokerStars text the export
 * writes (pokerStarsExport.ts) read back by the parser the replay uses
 * (pokerStarsParser.ts), so the amounts here, in the export and in the
 * replay are one set of numbers and cannot drift apart.
 *
 * Everything read from localStorage is untrusted: readStoredSession keeps
 * only hands with the shape the rest of this file relies on.
 */
import { formatChips } from './chipFormat'
import type { Card } from './cards'
import { displayCard } from './cards'
import { toPokerStarsFormat } from './pokerStarsExport'
import { parsePokerStarsHand } from './pokerStarsParser'
import type { PSHandHistory, PSAction } from './pokerStarsParser'
import { describeHand } from './handAnalysis'
import { wentToShowdown } from './observedStats'

/** What the coach said about one decision of the hero's, as saved with the hand. */
export interface CoachNote {
  street: string
  grade: 'match' | 'close' | 'differs'
  played: string    // "You called $6"
  advised: string   // "raise to $18"
  text: string      // one sentence of verdict
}

/** The fields of a saved hand this file reads (a subset of useSessionStats' HandRecord). */
export interface ReviewHand {
  handNumber: number
  holeCards: string
  board: string
  result: 'won' | 'lost' | 'folded'
  profit: number
  position: string
  potSize: number
  actions: string[]
  players: { name: string; position: string; holeCards: string; folded: boolean; isHero: boolean; chips?: number; seatIndex?: number }[]
  winnerName?: string
  playedAt?: string
  sb?: number
  bb?: number
  buttonSeat?: number
  handId?: string
  coach?: CoachNote[]
}

export interface ReviewSession {
  id: string
  stakeLevel: number
  startedAt: string
  hands: ReviewHand[]
}

const isStr = (x: unknown): x is string => typeof x === 'string'
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const GRADES = new Set(['match', 'close', 'differs'])
const cap = (s: string, n: number) => (s.length > n ? s.slice(0, n) : s)

function readCoach(x: unknown): CoachNote[] | undefined {
  if (!Array.isArray(x)) return undefined
  const out: CoachNote[] = []
  for (const n of x.slice(0, 40)) {
    if (!n || typeof n !== 'object') continue
    const { street, grade, played, advised, text } = n as Record<string, unknown>
    if (!isStr(street) || !isStr(grade) || !GRADES.has(grade) || !isStr(played) || !isStr(advised) || !isStr(text)) continue
    out.push({ street: cap(street, 12), grade: grade as CoachNote['grade'], played: cap(played, 80), advised: cap(advised, 80), text: cap(text, 200) })
  }
  return out.length ? out : undefined
}

function readHand(x: unknown): ReviewHand | null {
  if (!x || typeof x !== 'object') return null
  const h = x as Record<string, unknown>
  if (!isNum(h.handNumber) || !isStr(h.holeCards) || !Array.isArray(h.actions) || !Array.isArray(h.players)) return null
  if (h.result !== 'won' && h.result !== 'lost' && h.result !== 'folded') return null
  const players = h.players.filter((p): p is ReviewHand['players'][number] =>
    !!p && typeof p === 'object' && isStr((p as any).name) && isStr((p as any).holeCards)
    && typeof (p as any).folded === 'boolean' && typeof (p as any).isHero === 'boolean')
    .map(p => ({ ...p, position: isStr(p.position) ? p.position : '' }))
  if (players.length < 2) return null
  return {
    handNumber: h.handNumber,
    holeCards: h.holeCards,
    board: isStr(h.board) ? h.board : '',
    result: h.result,
    profit: isNum(h.profit) ? h.profit : 0,
    position: isStr(h.position) ? h.position : '',
    potSize: isNum(h.potSize) ? h.potSize : 0,
    actions: h.actions.filter(isStr),
    players,
    winnerName: isStr(h.winnerName) ? h.winnerName : undefined,
    playedAt: isStr(h.playedAt) ? h.playedAt : undefined,
    sb: isNum(h.sb) ? h.sb : undefined,
    bb: isNum(h.bb) ? h.bb : undefined,
    buttonSeat: isNum(h.buttonSeat) ? h.buttonSeat : undefined,
    handId: isStr(h.handId) ? h.handId : undefined,
    coach: readCoach(h.coach),
  }
}

/** The stored session (`holdem-session-stats`), keeping only hands that can be reviewed. Null when there is none. */
export function readStoredSession(raw: string | null | undefined): ReviewSession | null {
  if (!raw) return null
  let parsed: unknown
  try { parsed = JSON.parse(raw) } catch { return null }
  if (!parsed || typeof parsed !== 'object') return null
  const s = parsed as Record<string, unknown>
  if (!Array.isArray(s.hands)) return null
  return {
    id: isStr(s.id) ? s.id : 'session',
    stakeLevel: isNum(s.stakeLevel) ? s.stakeLevel : 3,
    startedAt: isStr(s.startedAt) ? s.startedAt : '',
    hands: s.hands.map(readHand).filter((h): h is ReviewHand => h !== null),
  }
}

// ── Titles ──────────────────────────────────────────────────────────────

const money = (n: number) => formatChips(Math.abs(Math.round(n * 100) / 100))
const STREET_BY_CARDS = ['before the flop', 'before the flop', 'before the flop', 'on the flop', 'on the turn', 'on the river']

const SUIT_OF: Record<string, Card['suit']> = { '♠': 'spades', '♥': 'hearts', '♦': 'diamonds', '♣': 'clubs', 's': 'spades', 'h': 'hearts', 'd': 'diamonds', 'c': 'clubs' }
const RANK_OF: Record<string, number> = { A: 14, K: 13, Q: 12, J: 11, T: 10, 10: 10 }
/** "A♥ 10♦" → cards. Unreadable tokens are dropped. */
export function readDisplayCards(s: string): Card[] {
  const out: Card[] = []
  for (const tok of s.split(/\s+/).filter(Boolean)) {
    const suit = SUIT_OF[tok.slice(-1)]
    const r = tok.slice(0, -1)
    const rank = RANK_OF[r] ?? (/^[2-9]$/.test(r) ? parseInt(r, 10) : 0)
    if (suit && rank) out.push({ rank, suit })
  }
  return out
}

/** Board cards dealt when the hero folded (0 before the flop), or null if the hero did not fold. */
function heroFoldBoardCount(hand: ReviewHand): number | null {
  const hero = hand.players.find(p => p.isHero)
  if (!hero) return null
  let cards = 0
  for (const line of hand.actions) {
    if (line.startsWith('--- FLOP')) cards = 3
    else if (line.startsWith('--- TURN')) cards = 4
    else if (line.startsWith('--- RIVER')) cards = 5
    else if (line === `${hero.name} folds`) return cards
  }
  return null
}

/** Did the hero put chips in by choice before the flop (a call or a raise, not a blind)? */
export function heroPlayed(hand: ReviewHand): boolean {
  const hero = hand.players.find(p => p.isHero)
  if (!hero) return false
  for (const line of hand.actions) {
    if (line.startsWith('--- FLOP')) break
    if (line.startsWith(`${hero.name} calls`) || line.startsWith(`${hero.name} raises`) || line.startsWith(`${hero.name} goes ALL-IN`)) return true
  }
  // A big blind who saw a flop for free played the hand too
  return hand.result !== 'folded' ? hand.board.trim().length > 0 : (heroFoldBoardCount(hand) ?? 0) >= 3
}

/** The hero's made hand on the final board, or '' before the flop. */
function heroHandWords(hand: ReviewHand): string {
  const hole = readDisplayCards(hand.holeCards)
  const board = readDisplayCards(hand.board)
  if (hole.length !== 2 || board.length < 3) return ''
  return describeHand(hole as [Card, Card], board)
}

/** Is the hero one of the players the saved "Split: A & B" names? (Two bots can split a pot the hero is not in.) */
function heroShares(hand: ReviewHand): boolean {
  const hero = hand.players.find(p => p.isHero)
  if (!hero || !hand.winnerName?.startsWith('Split: ')) return false
  // An outright winner whose own name begins "Split: " is not a split
  if (hand.winnerName === hero.name) return false
  return hand.winnerName.slice('Split: '.length).split(' & ').includes(hero.name)
}

/** One line in plain words: what happened to the hero in this hand. */
export function handTitle(hand: ReviewHand): string {
  const showdown = wentToShowdown(hand) && !hand.players.find(p => p.isHero)?.folded
  const words = heroHandWords(hand)
  if (hand.result === 'folded') {
    const at = STREET_BY_CARDS[heroFoldBoardCount(hand) ?? 0]!
    return hand.profit < 0 ? `Folded ${at}, ${money(hand.profit)} in` : `Folded ${at}`
  }
  if (hand.result === 'won') {
    if (heroShares(hand)) return words ? `Split the pot with ${words}` : 'Split the pot'
    const amount = hand.profit >= 0 ? `Won ${money(hand.profit)}` : `Won a pot, ${money(hand.profit)} down on the hand`
    if (!showdown) return `${amount} without a showdown`
    return words ? `${amount} at showdown with ${words}` : `${amount} at showdown`
  }
  const lost = `Lost ${money(hand.profit)}`
  if (!showdown) return lost
  const to = hand.winnerName && !hand.winnerName.startsWith('Split:') ? ` to ${hand.winnerName}` : ''
  return words ? `${lost} at showdown with ${words}${to}` : `${lost} at showdown${to}`
}

// ── Filters ─────────────────────────────────────────────────────────────

export type ReviewFilter = 'all' | 'played' | 'won' | 'lost' | 'showdown' | 'big' | 'coach' | 'starred'
export const REVIEW_FILTERS: { id: ReviewFilter; label: string; hint: string }[] = [
  { id: 'all', label: 'All', hint: 'Every hand of the session' },
  { id: 'played', label: 'Played', hint: 'Hands you called or raised before the flop, or saw a flop in' },
  { id: 'won', label: 'Won', hint: 'Hands you won or split' },
  { id: 'lost', label: 'Lost', hint: 'Hands you played and lost chips on' },
  { id: 'showdown', label: 'Showdowns', hint: 'Hands you took to a showdown' },
  { id: 'big', label: 'Big pots', hint: 'Pots of 20 big blinds or more' },
  { id: 'coach', label: 'Coach differed', hint: 'Hands with a decision the coach would have played differently' },
  { id: 'starred', label: 'Starred', hint: 'Hands you marked' },
]
export const BIG_POT_BB = 20

export function coachDiffers(hand: ReviewHand): number {
  return hand.coach?.filter(n => n.grade === 'differs').length ?? 0
}

export function matchesFilter(hand: ReviewHand, filter: ReviewFilter, ctx: { bb: number; starred: (h: ReviewHand) => boolean }): boolean {
  switch (filter) {
    case 'all': return true
    case 'played': return heroPlayed(hand)
    case 'won': return hand.result === 'won'
    case 'lost': return hand.result !== 'won' && hand.profit < 0 && heroPlayed(hand)
    case 'showdown': return wentToShowdown(hand) && !hand.players.find(p => p.isHero)?.folded
    case 'big': return hand.potSize >= BIG_POT_BB * (hand.bb ?? ctx.bb)
    case 'coach': return coachDiffers(hand) > 0
    case 'starred': return ctx.starred(hand)
  }
}

// ── Stars ───────────────────────────────────────────────────────────────

export const STARS_KEY = 'holdem-starred-hands'
const STAR_SHAPE = /^[A-Za-z0-9_-]{1,64}:\d{1,7}$/
export const starKey = (sessionId: string, handNumber: number) => `${sessionId}:${handNumber}`

/** Stored stars: an array of "session:hand" strings. Anything else is dropped. */
export function readStars(raw: string | null | undefined): Set<string> {
  if (!raw) return new Set()
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.filter((x): x is string => isStr(x) && STAR_SHAPE.test(x)).slice(0, 5000))
  } catch { return new Set() }
}

// ── Street by street ────────────────────────────────────────────────────

export interface ReviewAction {
  player: string
  isHero: boolean
  text: string            // "raises to $6"; for the hero, "raise to $6" (read after "You")
  allIn: boolean          // this action put the player's last chips in
  kind: PSAction['type']
}
export interface ReviewStreet {
  name: 'preflop' | 'flop' | 'turn' | 'river'
  label: string           // "Preflop", "Flop"…
  newCards: Card[]
  board: Card[]           // the board once this street's cards are down
  potBefore: number       // chips in the middle when the street began
  potAfter: number        // after the street's betting, less any bet nobody matched
  returned: number        // chips of an unmatched bet that went back at the end of this street
  playersIn: number       // players still in when the street began
  actions: ReviewAction[]
}
export interface ReviewShown {
  name: string
  isHero: boolean
  position: string
  cards: Card[]
  hand: string            // "Top Pair, 9-kicker"
  folded: boolean
  won: number
}
export interface HandReview {
  streets: ReviewStreet[]
  players: ReviewShown[]
  returned: { player: string; amount: number }[]
  totalPot: number
  parsed: PSHandHistory
  /** The PokerStars text the replay viewer loads. */
  text: string
}

const ACTION_TEXT: Record<PSAction['type'], (a: PSAction) => string> = {
  'sb': a => `posts the small blind ${money(a.amount ?? 0)}`,
  'bb': a => `posts the big blind ${money(a.amount ?? 0)}`,
  'fold': () => 'folds',
  'check': () => 'checks',
  'call': a => `calls ${money(a.amount ?? 0)}`,
  'bet': a => `bets ${money(a.amount ?? 0)}`,
  'raise': a => `raises to ${money(a.amount ?? 0)}`,
  'all-in': a => `is all-in for ${money(a.amount ?? 0)}`,
}
const ACTION_TEXT_YOU: Record<PSAction['type'], (a: PSAction) => string> = {
  'sb': a => `post the small blind ${money(a.amount ?? 0)}`,
  'bb': a => `post the big blind ${money(a.amount ?? 0)}`,
  'fold': () => 'fold',
  'check': () => 'check',
  'call': a => `call ${money(a.amount ?? 0)}`,
  'bet': a => `bet ${money(a.amount ?? 0)}`,
  'raise': a => `raise to ${money(a.amount ?? 0)}`,
  'all-in': a => `are all-in for ${money(a.amount ?? 0)}`,
}
const LABEL = { preflop: 'Preflop', flop: 'Flop', turn: 'Turn', river: 'River' } as const

/**
 * The hand street by street. Null when the saved hand cannot be turned into
 * a history (a record from before seats were saved, or a damaged one).
 */
export function buildHandReview(hand: ReviewHand, stake: { sb: number; bb: number }): HandReview | null {
  let text: string
  let parsed: PSHandHistory | undefined
  try {
    // Every seat dealt in: the replay shows all cards, folded hands too
    text = toPokerStarsFormat(hand, stake, undefined, { dealtTo: 'all' })
    const res = parsePokerStarsHand(text)
    if (!res.success || !res.hand) return null
    parsed = res.hand
  } catch { return null }

  const heroName = hand.players.find(p => p.isHero)?.name
  const stacks = new Map(parsed.players.map(p => [p.name, p.chips]))
  const folded = new Set<string>()
  let pot = 0
  let board: Card[] = []
  const streets: ReviewStreet[] = []
  for (const st of parsed.streets) {
    board = [...board, ...st.newCards]
    const potBefore = pot
    const inAtStart = parsed.players.length - folded.size
    const bets = new Map<string, number>()
    const actions: ReviewAction[] = []
    for (const a of st.actions) {
      const already = bets.get(a.player) ?? 0
      // `raise` carries the raise-TO total for the street; the rest carry chips added
      const added = a.type === 'raise' ? Math.max(0, a.amount - already)
        : a.type === 'fold' || a.type === 'check' ? 0 : a.amount
      if (a.type === 'fold') folded.add(a.player)
      bets.set(a.player, already + added)
      pot += added
      const left = (stacks.get(a.player) ?? 0) - added
      stacks.set(a.player, left)
      const allIn = added > 0 && left <= 0
      const isHero = a.player === heroName
      const words = (isHero ? ACTION_TEXT_YOU : ACTION_TEXT)[a.type](a)
      actions.push({ player: a.player, isHero, text: allIn && a.type !== 'all-in' ? `${words}, all-in` : words, kind: a.type, allIn })
    }
    // A bet nobody matched goes back to the bettor before the next card:
    // the top bet of the street, down to the next highest
    const sorted = [...bets.values()].sort((x, y) => y - x)
    const back = sorted.length >= 2 ? sorted[0]! - sorted[1]! : 0
    pot -= back
    streets.push({ name: st.name, label: LABEL[st.name], newCards: st.newCards, board, potBefore, potAfter: pot, returned: back, playersIn: inAtStart, actions })
  }
  const returned = parsed.uncalledReturns ?? []

  const won = new Map<string, number>()
  for (const w of parsed.winners) won.set(w.player, (won.get(w.player) ?? 0) + w.amount)
  const finalBoard = readDisplayCards(hand.board)
  const players: ReviewShown[] = hand.players
    .filter(p => p.holeCards && readDisplayCards(p.holeCards).length === 2)
    .map((p) => {
      const cards = readDisplayCards(p.holeCards)
      return {
        name: p.name,
        isHero: p.isHero,
        position: p.position,
        cards,
        hand: finalBoard.length >= 3 ? describeHand(cards as [Card, Card], finalBoard) : '',
        folded: p.folded,
        won: won.get(p.name) ?? 0,
      }
    })

  return { streets, players, returned, totalPot: parsed.totalPot, parsed, text }
}

/** Cards for a line of text: "A♥ K♦". */
export const cardsText = (cards: readonly Card[]) => cards.map(displayCard).join(' ')
