/**
 * Opponent reads — turns one player's observed stats into a plain-English
 * type, one instruction, and a few specific tips, and picks which opponent
 * matters right now. Pure functions over what has been SEEN at this table:
 * nothing here reads a persona's configured numbers or anyone's hole cards.
 *
 * A small sample is not thrown away and not trusted either: the headline
 * numbers are pulled toward an ordinary player until the hands add up, and
 * every read carries a confidence the panel prints next to it.
 */
import type { ObservedPlayerStats } from './observedStats'
import { lineActor } from './observedStats'

export type OpponentType = 'unknown' | 'station' | 'passive' | 'nit' | 'tag' | 'lag' | 'maniac' | 'balanced'
export type ReadConfidence = 'none' | 'low' | 'medium' | 'high'

export interface OpponentRead {
  name: string
  hands: number
  type: OpponentType
  label: string            // "calls a lot"
  tone: 'passive' | 'tight' | 'aggressive' | 'neutral'
  confidence: ReadConfidence
  confidenceLabel: string  // "Early read · 7 hands"
  summary: string          // one sentence describing the player
  exploit: string          // one instruction
  tips: string[]           // specifics from 3-bet / c-bet / limp / showdown numbers
}

export const READ_THRESHOLDS = {
  minHands: 5,     // below this there is no read at all
  mediumHands: 15,
  highHands: 40,
  minOpportunities: 5, // a situational stat needs this many chances before it earns a tip
  // A typical player, and how many hands of it a new player is assumed to
  // have behind them: 8 hands in, a read is still half prior.
  prior: { vpip: 26, pfr: 18, weightHands: 8, aggressionWeight: 3 },
} as const

function confidenceOf(hands: number): ReadConfidence {
  if (hands < READ_THRESHOLDS.minHands) return 'none'
  if (hands < READ_THRESHOLDS.mediumHands) return 'low'
  if (hands < READ_THRESHOLDS.highHands) return 'medium'
  return 'high'
}

/** Headline numbers pulled toward a typical player by the size of the sample. */
export function shrunkStats(s: ObservedPlayerStats): { vpip: number; pfr: number; af: number } {
  const { prior } = READ_THRESHOLDS
  const n = s.handsPlayed
  const w = prior.weightHands
  return {
    vpip: (s.vpip * n + prior.vpip * w) / (n + w),
    pfr: (s.pfr * n + prior.pfr * w) / (n + w),
    // Prior aggression factor of 1: as many bets as calls
    af: (s.bets + prior.aggressionWeight) / (s.calls + prior.aggressionWeight),
  }
}

const TYPES: Record<Exclude<OpponentType, 'unknown'>, Pick<OpponentRead, 'label' | 'tone' | 'summary' | 'exploit'>> = {
  station: {
    label: 'calls a lot', tone: 'passive',
    summary: 'Loose and passive: calls a lot, raises little.',
    exploit: 'Bet your good hands bigger and skip the bluffs.',
  },
  passive: {
    label: 'rarely raises', tone: 'passive',
    summary: 'Passive: checks and calls, seldom bets.',
    exploit: 'Bet for value freely. When they do raise, believe it.',
  },
  nit: {
    label: 'plays few hands', tone: 'tight',
    summary: 'Very tight: folds most hands before the flop.',
    exploit: 'Steal their blinds, and fold your medium hands when they show interest.',
  },
  tag: {
    label: 'tight and aggressive', tone: 'tight',
    summary: 'Selective, but bets the hands they play.',
    exploit: 'Respect their raises. Do not pay off big bets with one pair.',
  },
  lag: {
    label: 'loose and aggressive', tone: 'aggressive',
    summary: 'Plays many hands and keeps betting them.',
    exploit: 'Call down lighter and let them bluff into your strong hands.',
  },
  maniac: {
    label: 'raises constantly', tone: 'aggressive',
    summary: 'Very loose and very aggressive: bets with almost anything.',
    exploit: 'Do not bluff. Wait for a hand and let them bet it for you.',
  },
  balanced: {
    label: 'solid so far', tone: 'neutral',
    summary: 'Nothing stands out yet: a reasonable range, played reasonably.',
    exploit: 'Play your own cards. No clear leak to attack yet.',
  },
}

function classify(s: ObservedPlayerStats): Exclude<OpponentType, 'unknown'> {
  const { vpip, af } = shrunkStats(s)
  if (vpip >= 36 && af >= 1.8) return 'maniac'
  if (vpip >= 28 && af >= 1.3) return 'lag'
  if (vpip >= 28 && af < 0.9) return 'station'
  if (vpip < 16) return 'nit'
  if (vpip < 24 && af >= 1.2) return 'tag'
  if (af < 0.7) return 'passive'
  return 'balanced'
}

const CONFIDENCE_WORD: Record<ReadConfidence, string> = {
  none: 'No read yet', low: 'Early read', medium: 'Fair read', high: 'Solid read',
}

export function readOpponent(s: ObservedPlayerStats): OpponentRead {
  const confidence = confidenceOf(s.handsPlayed)
  const hands = `${s.handsPlayed} hand${s.handsPlayed === 1 ? '' : 's'}`
  if (confidence === 'none') {
    const need = READ_THRESHOLDS.minHands - s.handsPlayed
    return {
      name: s.name, hands: s.handsPlayed, type: 'unknown', label: 'no read yet', tone: 'neutral',
      confidence, confidenceLabel: `${CONFIDENCE_WORD.none} · ${hands}`,
      summary: `Not enough hands to say anything: ${need} more to go.`,
      exploit: 'Until then, treat them as an ordinary player.',
      tips: showdownTips(s),
    }
  }
  const type = classify(s)
  return {
    name: s.name, hands: s.handsPlayed, type, ...TYPES[type],
    confidence, confidenceLabel: `${CONFIDENCE_WORD[confidence]} · ${hands}`,
    tips: [...situationalTips(s), ...showdownTips(s)].slice(0, 3),
  }
}

function situationalTips(s: ObservedPlayerStats): string[] {
  const min = READ_THRESHOLDS.minOpportunities
  const tips: string[] = []
  const pct = (n: number) => `${Math.round(n)}%`
  if (s.foldToCbetOpp >= min && s.foldToCbet >= 65) tips.push(`Folds to ${pct(s.foldToCbet)} of flop bets: bet the flop after you raise.`)
  else if (s.foldToCbetOpp >= min && s.foldToCbet <= 30) tips.push(`Folds to only ${pct(s.foldToCbet)} of flop bets: bet the flop with real hands only.`)
  if (s.foldTo3BetOpp >= min && s.foldTo3Bet >= 65) tips.push(`Folds to ${pct(s.foldTo3Bet)} of re-raises: re-raise their opens more often.`)
  if (s.threeBetOpp >= min && s.threeBet >= 12) tips.push(`Re-raises ${pct(s.threeBet)} of the opens they face: open tighter in front of them.`)
  if (s.cbetOpp >= min && s.cbet >= 80) tips.push(`Bets ${pct(s.cbet)} of flops after raising: their flop bet says little.`)
  else if (s.cbetOpp >= min && s.cbet <= 35) tips.push(`Bets only ${pct(s.cbet)} of flops after raising: a flop bet means a hand.`)
  if (s.limpOpp >= min && s.limp >= 40) tips.push(`Limps in ${pct(s.limp)} of the time: raise bigger to play them heads-up.`)
  if (s.showdowns >= min && s.wtsd >= 45) tips.push(`Sees ${pct(s.wtsd)} of flops through to showdown: do not bluff the river.`)
  return tips
}

function showdownTips(s: ObservedPlayerStats): string[] {
  const bluff = s.shown.find(h => h.kind === 'bluff')
  if (bluff) return [`${bluff.note}${bluff.handNumber ? ` (hand ${bluff.handNumber})` : ''}.`]
  const light = s.shown.find(h => h.kind === 'light-call')
  if (light) return [`${light.note}${light.handNumber ? ` (hand ${light.handNumber})` : ''}.`]
  return []
}

/**
 * How far a bet from this player should move the hero's equity, in points.
 * A bet is only as strong as the player making it: a passive player's bet is
 * a hand, a maniac's is often nothing. Scaled down while the read is young.
 */
export function bettorEquityShift(read: OpponentRead | null | undefined): number {
  if (!read || read.confidence === 'none') return 0
  const base: Record<OpponentType, number> = {
    unknown: 0, balanced: 0, station: -5, passive: -6, nit: -6, tag: -3, lag: 4, maniac: 7,
  }
  const scale = read.confidence === 'low' ? 0.5 : read.confidence === 'medium' ? 0.8 : 1
  return Math.round(base[read.type] * scale)
}

// ─── Which opponent matters right now ──────────────────────────
export type FocusReason = 'bettor' | 'aggressor' | 'caller' | 'only' | 'acting'

export interface FocusOpponent { name: string; reason: FocusReason }

const isRaiseLine = (l: string) => l.includes(' raises to ') || l.includes(' goes ALL-IN ')
const isCallLine = (l: string) => l.includes(' calls ')

/**
 * The opponent the hero should be thinking about: whoever bet last on this
 * street, else whoever raised last in the hand, else the last caller, else
 * the only opponent left, else the one acting. Opponents who have folded
 * are never picked. Null when nobody is left to think about.
 */
export function pickFocusOpponent(o: {
  log: readonly string[]
  opponents: readonly { name: string; folded: boolean; eliminated?: boolean; acting?: boolean }[]
}): FocusOpponent | null {
  const live = o.opponents.filter(p => !p.folded && !p.eliminated)
  if (live.length === 0) return null
  const names = o.opponents.map(p => p.name)
  const liveNames = new Set(live.map(p => p.name))

  let streetStart = 0
  o.log.forEach((l, i) => { if (l.startsWith('--- ')) streetStart = i })
  let lastCaller: string | undefined
  for (let i = o.log.length - 1; i >= 0; i--) {
    const line = o.log[i]!
    const actor = lineActor(line, names)
    if (!actor || !liveNames.has(actor)) continue
    if (isRaiseLine(line)) return { name: actor, reason: i > streetStart ? 'bettor' : 'aggressor' }
    if (!lastCaller && isCallLine(line)) lastCaller = actor
  }
  if (lastCaller) return { name: lastCaller, reason: 'caller' }
  if (live.length === 1) return { name: live[0]!.name, reason: 'only' }
  const acting = live.find(p => p.acting)
  return acting ? { name: acting.name, reason: 'acting' } : null
}

/**
 * How many times the hero has been raised on the current street after
 * putting chips in: bet and raised is 1, raised back and raised again is 2.
 * Postflop only (preflop the count of raises does this job). A second raise
 * is a much stronger hand than a first bet, and the coach folds accordingly.
 */
export function raisesFacedThisStreet(log: readonly string[], names: readonly string[], heroName: string): number {
  let streetStart = -1
  log.forEach((l, i) => { if (typeof l === 'string' && l.startsWith('--- ')) streetStart = i })
  if (streetStart < 0 || log[streetStart]!.startsWith('--- PREFLOP')) return 0
  let heroIn = false
  let faced = 0
  for (const line of log.slice(streetStart + 1)) {
    if (typeof line !== 'string') continue
    const actor = lineActor(line, names)
    if (!actor) continue
    if (actor === heroName) {
      if (isRaiseLine(line) || isCallLine(line)) heroIn = true
    } else if (heroIn && isRaiseLine(line)) {
      faced++
    }
  }
  return faced
}

export const FOCUS_REASON_LABEL: Record<FocusReason, string> = {
  bettor: 'Bet this street',
  aggressor: 'Last to raise',
  caller: 'In the pot',
  only: 'Heads-up',
  acting: 'Acting now',
}
