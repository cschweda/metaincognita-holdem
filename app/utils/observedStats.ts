/**
 * Observed opponent stats — VPIP / PFR / aggression factor / went-to-showdown
 * computed from the session's recorded hands (the per-hand action log plus
 * end-of-hand player status). Nothing here reads persona config: the HUD
 * shows what the bots have actually done at this table, the way a real HUD
 * would. Pure functions; no Vue.
 */
import { bestHand, describeHand } from './handAnalysis'
import { parseDisplayCards, parseDisplayHoleCards } from './cardParser'

/** Structural, read-only view of a recorded hand — accepts HandRecord, the stats page's HandRow, and the readonly session. */
export interface RecordedHandLike {
  handNumber?: number
  board?: string | null
  actions?: readonly string[] | null
  winnerName?: string | null
  players?: readonly { name: string; folded: boolean; isHero?: boolean; holeCards?: string | null }[] | null
}

/** What a player turned over at a showdown, and what they had done with it on the river. */
export interface ShownHand {
  handNumber?: number
  cards: string        // as recorded, e.g. "10♠ 9♠"
  made: string         // "Top Pair, A-kicker"
  kind: 'bluff' | 'light-call' | 'value' | 'showed'
  won: boolean
  note: string         // one line, ready to print
}

export interface ObservedPlayerStats {
  name: string
  handsPlayed: number
  vpip: number   // % of hands with a voluntary preflop call or raise
  pfr: number    // % of hands with a preflop raise
  af: number     // (bets + raises) / calls, all streets; capped at 5 with no calls
  wtsd: number   // % of flops seen that reached showdown
  // Raw aggression counts behind `af`, so a read can discount a small sample
  bets: number
  calls: number
  // Each of these is a percentage of its own opportunities (`…Opp`), which
  // are far rarer than hands: read them only once the count is worth reading.
  threeBet: number      // re-raised when facing exactly one preflop raise
  threeBetOpp: number
  foldTo3Bet: number    // opened, was 3-bet, and folded
  foldTo3BetOpp: number
  cbet: number          // last preflop raiser bet the flop when nobody had bet
  cbetOpp: number
  foldToCbet: number    // folded to a continuation bet on the flop
  foldToCbetOpp: number
  limp: number          // first preflop action was a call in an unraised pot
  limpOpp: number
  wsd: number           // % of showdowns reached that were won (split pots count)
  showdowns: number
  shown: ShownHand[]    // most recent first, at most SHOWN_KEPT
}

const AF_CAP = 5
const SHOWN_KEPT = 3

/** Action lines are `${name} <verb> …`; require the verb right after the name so "Ann" never absorbs "Ann Smith raises". */
const VERBS = [' folds', ' checks', ' calls ', ' raises to ', ' goes ALL-IN ']
const actorIs = (line: string, name: string) => VERBS.some(v => line.startsWith(name + v))
const isRaise = (line: string) => line.includes(' raises to ') || line.includes(' goes ALL-IN ')
const isCall = (line: string) => line.includes(' calls ')
const isCheck = (line: string) => line.endsWith(' checks')
const isFold = (line: string) => line.endsWith(' folds')
const isFlopMarker = (line: string) => line.startsWith('--- FLOP')
const isTurnMarker = (line: string) => line.startsWith('--- TURN')
const isRiverMarker = (line: string) => line.startsWith('--- RIVER')

/** The player who acted in this line: the longest name that fits, so "Mike" never claims "Mike the Mouth raises". */
export function lineActor(line: string, names: readonly string[]): string | undefined {
  let best: string | undefined
  for (const n of names) if (actorIs(line, n) && (!best || n.length > best.length)) best = n
  return best
}

/** A hand reached showdown when the board ran out and two or more players were still in. */
export function wentToShowdown(hand: { board?: string | null; players?: readonly { folded: boolean }[] | null }): boolean {
  if (typeof hand.board !== 'string' || !hand.board || !Array.isArray(hand.players)) return false
  const boardCards = hand.board.split(' ').filter(Boolean).length
  const unfolded = hand.players.filter(p => p && !p.folded).length
  return boardCards === 5 && unfolded >= 2
}

function compareScores(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

interface Acc {
  hands: number; vpip: number; pfr: number; bets: number; calls: number; flops: number; showdowns: number
  threeBet: number; threeBetOpp: number; foldTo3Bet: number; foldTo3BetOpp: number
  cbet: number; cbetOpp: number; foldToCbet: number; foldToCbetOpp: number
  limp: number; limpOpp: number; showdownsWon: number; shown: ShownHand[]
}
const emptyAcc = (): Acc => ({
  hands: 0, vpip: 0, pfr: 0, bets: 0, calls: 0, flops: 0, showdowns: 0,
  threeBet: 0, threeBetOpp: 0, foldTo3Bet: 0, foldTo3BetOpp: 0,
  cbet: 0, cbetOpp: 0, foldToCbet: 0, foldToCbetOpp: 0,
  limp: 0, limpOpp: 0, showdownsWon: 0, shown: [],
})

/**
 * What a shown-down hand says about its owner. Needs real cards and a full
 * board (display format); anything else yields null and is simply not noted.
 */
export function describeShownHand(
  name: string,
  cards: string | null | undefined,
  board: string | null | undefined,
  riverLines: readonly string[],
  won: boolean,
  handNumber?: number,
): ShownHand | null {
  if (typeof cards !== 'string' || typeof board !== 'string') return null
  const hole = parseDisplayHoleCards(cards)
  const community = parseDisplayCards(board)
  if (!hole || community.length !== 5) return null
  const result = bestHand(hole, community)
  if (!result) return null
  // A hand no better than the five cards on the table is the board's, not the
  // player's: 3-2 on K-K-7-4-9 holds "a pair of kings" and nothing at all.
  const boardOnly = bestHand([], community)
  const playsBoard = !!boardOnly && compareScores(result.score, boardOnly.score) <= 0
  const made = playsBoard ? `only the board (${describeHand(hole, community)})` : describeHand(hole, community)
  const rank = playsBoard ? 0 : result.rank
  const mine = riverLines.filter(l => actorIs(l, name))
  const betRiver = mine.some(isRaise)
  const calledRiver = mine.some(isCall)
  let kind: ShownHand['kind'] = 'showed'
  let note = `Showed ${made}`
  if (betRiver && rank === 0) { kind = 'bluff'; note = `Bluffed the river with ${made}` }
  else if (betRiver && rank >= 2) { kind = 'value'; note = `Bet the river with ${made}` }
  else if (betRiver) { note = `Bet the river with ${made}` }
  else if (calledRiver && rank <= 1) { kind = 'light-call'; note = `Called a river bet with ${made}` }
  else if (calledRiver) { note = `Called the river with ${made}` }
  return { handNumber, cards: cards.trim(), made, kind, won, note: `${note}${won ? ' and won' : ''}` }
}

export function computeObservedStats(hands: readonly RecordedHandLike[]): Map<string, ObservedPlayerStats> {
  const acc = new Map<string, Acc>()
  const get = (name: string) => {
    let a = acc.get(name)
    if (!a) { a = emptyAcc(); acc.set(name, a) }
    return a
  }

  for (const hand of hands) {
    if (!hand || !Array.isArray(hand.players) || !Array.isArray(hand.actions)) continue
    // Records come back from localStorage: keep only what is a log line
    const actions = (hand.actions as readonly unknown[]).filter((l): l is string => typeof l === 'string')
    const flopIdx = actions.findIndex(isFlopMarker)
    const turnIdx = actions.findIndex(isTurnMarker)
    const riverIdx = actions.findIndex(isRiverMarker)
    const preflop = flopIdx >= 0 ? actions.slice(0, flopIdx) : actions
    const flop = flopIdx >= 0 ? actions.slice(flopIdx + 1, turnIdx >= 0 ? turnIdx : undefined) : []
    const river = riverIdx >= 0 ? actions.slice(riverIdx + 1) : []
    const showdown = wentToShowdown(hand)

    const seated = hand.players.filter(p => p && typeof p.name === 'string')
    const names = seated.map(p => p.name)
    const tracked = new Set(seated.filter(p => !p.isHero).map(p => p.name))

    // ── Preflop sequence: limps, 3-bets, folds to a 3-bet ──
    // The hero's actions move the raise count like anyone else's; only the
    // tallies skip the hero.
    let raises = 0
    let opener: string | undefined
    let lastRaiser: string | undefined
    let openerAnswered = false
    const acted = new Set<string>()
    for (const line of preflop) {
      const actor = lineActor(line, names)
      if (!actor) continue
      const a = tracked.has(actor) ? get(actor) : null
      if (!acted.has(actor)) {
        acted.add(actor)
        // An unraised pot: a call is a limp. A big-blind check is no decision.
        if (a && raises === 0 && !isCheck(line)) { a.limpOpp++; if (isCall(line)) a.limp++ }
      }
      if (a && raises === 1 && actor !== opener) { a.threeBetOpp++; if (isRaise(line)) a.threeBet++ }
      if (raises === 2 && actor === opener && !openerAnswered) {
        openerAnswered = true
        if (a) { a.foldTo3BetOpp++; if (isFold(line)) a.foldTo3Bet++ }
      }
      if (isRaise(line)) {
        raises++
        if (raises === 1) opener = actor
        lastRaiser = actor
      }
    }

    // ── Flop: continuation bet by the last preflop raiser, and the answers to it ──
    let flopBet = false
    let aggressorActed = false
    let cbettor: string | undefined
    let cbetRaised = false
    const answered = new Set<string>()
    for (const line of flop) {
      const actor = lineActor(line, names)
      if (!actor) continue
      const a = tracked.has(actor) ? get(actor) : null
      if (actor === lastRaiser && !aggressorActed) {
        aggressorActed = true
        if (!flopBet) {
          if (a) a.cbetOpp++
          if (isRaise(line)) { if (a) a.cbet++; cbettor = actor }
        }
      } else if (cbettor && actor !== cbettor && !cbetRaised && !answered.has(actor)) {
        answered.add(actor)
        if (a) { a.foldToCbetOpp++; if (isFold(line)) a.foldToCbet++ }
      }
      if (isRaise(line)) {
        if (cbettor && actor !== cbettor) cbetRaised = true
        flopBet = true
      }
    }

    for (const p of seated) {
      if (p.isHero) continue
      const a = get(p.name)
      a.hands++
      const mine = actions.filter(l => actorIs(l, p.name))
      const minePreflop = preflop.filter(l => actorIs(l, p.name))
      if (minePreflop.some(l => isCall(l) || isRaise(l))) a.vpip++
      if (minePreflop.some(isRaise)) a.pfr++
      a.bets += mine.filter(isRaise).length
      a.calls += mine.filter(isCall).length
      const sawFlop = flopIdx >= 0 && !minePreflop.some(isFold)
      if (sawFlop) {
        a.flops++
        if (showdown && !p.folded) {
          a.showdowns++
          const won = typeof hand.winnerName === 'string' && winnerNames(hand.winnerName).includes(p.name)
          if (won) a.showdownsWon++
          const shown = describeShownHand(p.name, p.holeCards, hand.board, river, won, hand.handNumber)
          if (shown) { a.shown.unshift(shown); a.shown.length = Math.min(a.shown.length, SHOWN_KEPT) }
        }
      }
    }
  }

  const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0)
  const out = new Map<string, ObservedPlayerStats>()
  for (const [name, a] of acc) {
    out.set(name, {
      name,
      handsPlayed: a.hands,
      vpip: pct(a.vpip, a.hands),
      pfr: pct(a.pfr, a.hands),
      af: a.calls > 0 ? Math.round((a.bets / a.calls) * 100) / 100 : a.bets > 0 ? AF_CAP : 0,
      wtsd: pct(a.showdowns, a.flops),
      bets: a.bets,
      calls: a.calls,
      threeBet: pct(a.threeBet, a.threeBetOpp), threeBetOpp: a.threeBetOpp,
      foldTo3Bet: pct(a.foldTo3Bet, a.foldTo3BetOpp), foldTo3BetOpp: a.foldTo3BetOpp,
      cbet: pct(a.cbet, a.cbetOpp), cbetOpp: a.cbetOpp,
      foldToCbet: pct(a.foldToCbet, a.foldToCbetOpp), foldToCbetOpp: a.foldToCbetOpp,
      limp: pct(a.limp, a.limpOpp), limpOpp: a.limpOpp,
      wsd: pct(a.showdownsWon, a.showdowns),
      showdowns: a.showdowns,
      shown: a.shown,
    })
  }
  return out
}

/** `winnerName` is one name, or "Split: A & B". */
function winnerNames(winnerName: string): string[] {
  return winnerName.startsWith('Split: ') ? winnerName.slice(7).split(' & ') : [winnerName]
}

/** A player nobody has seen play yet. */
export function emptyObservedStats(name: string): ObservedPlayerStats {
  return {
    name, handsPlayed: 0, vpip: 0, pfr: 0, af: 0, wtsd: 0, bets: 0, calls: 0,
    threeBet: 0, threeBetOpp: 0, foldTo3Bet: 0, foldTo3BetOpp: 0,
    cbet: 0, cbetOpp: 0, foldToCbet: 0, foldToCbetOpp: 0,
    limp: 0, limpOpp: 0, wsd: 0, showdowns: 0, shown: [],
  }
}
