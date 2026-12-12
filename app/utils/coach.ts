/**
 * The coach — turns the hand analysis into advice a player can act on: an
 * action, a raise size, a sentence that describes the spot, and how firm the
 * advice is. It also grades the hero's decision after the fact.
 *
 * The action still comes from `recommend` (utils/handAnalysis.ts). What this
 * adds is the table: who has limped or raised, how big a raise should be,
 * and who the bet came from. A bet from a player who rarely bets is judged
 * against a stronger range than one from a player who bets everything.
 *
 * Pure and framework-free. Nothing here sees an opponent's cards.
 */
import { recommend, type HandAnalysis } from './handAnalysis'
import { bettorEquityShift, type OpponentRead } from './opponentRead'
import { lineActor } from './observedStats'

export type CoachAction = HandAnalysis['action']

/**
 * A seed for the equity simulation that depends only on the spot: the hero's
 * cards, the board and the number of opponents. The simulation is a sample,
 * and an unseeded one gives a slightly different answer every time it runs;
 * seeded this way, the same spot always shows the same number and gets the
 * same advice, however often the panel recomputes.
 */
export function spotSeed(hole: readonly { rank: number; suit: string }[], board: readonly { rank: number; suit: string }[], opponents: number): number {
  let h = 2166136261
  const mix = (n: number) => { h = Math.imul(h ^ n, 16777619) }
  for (const c of [...hole, ...board]) { mix(c.rank); mix(c.suit.charCodeAt(0)) }
  mix(1000 + opponents)
  return h >>> 0
}

export interface PreflopSituation {
  raises: number          // raises so far this street (the blinds are not one)
  limpers: number         // calls made before any raise
  callers: number         // calls made after the last raise
  lastRaiser?: string
  lastRaiseTo?: number
  heroRaised: boolean     // the hero has already raised this street
}

/** What has happened before the flop, read from the hand's action log. */
export function readPreflopSituation(log: readonly string[], names: readonly string[], heroName: string): PreflopSituation {
  const s: PreflopSituation = { raises: 0, limpers: 0, callers: 0, heroRaised: false }
  let start = 0
  log.forEach((l, i) => { if (l.startsWith('--- PREFLOP')) start = i + 1 })
  for (const line of log.slice(start)) {
    if (line.startsWith('--- ')) break
    const actor = lineActor(line, names)
    if (!actor) continue
    if (line.includes(' raises to ') || line.includes(' goes ALL-IN ')) {
      s.raises++
      s.callers = 0
      s.lastRaiser = actor
      const m = line.match(/\$([\d.]+)\s*$/)
      s.lastRaiseTo = m ? parseFloat(m[1]!) : undefined
      if (actor === heroName) s.heroRaised = true
    } else if (line.includes(' calls ')) {
      if (s.raises === 0) s.limpers++
      else s.callers++
    }
  }
  return s
}

export interface CoachContext {
  street: string
  position: string
  pot: number          // includes every bet made this street
  toCall: number
  heroBet: number      // chips the hero already has in front this street
  heroChips: number    // the hero's remaining stack
  bb: number
  minRaise: number     // smallest legal raise-to
  canRaise: boolean    // false when a short all-in closed the betting to the hero
  preflop?: PreflopSituation
  /** The opponent to play against: the bettor when facing a bet, else whoever is in the pot. */
  opponent?: OpponentRead | null
  /**
   * Opponents still in the hand. The plays that lean on one player's habit of
   * calling (bet a pair thin, skip the semi-bluff, bet bigger) are for a pot
   * against that player alone; with others in, their hands matter too.
   */
  opponentsInHand?: number
  /**
   * Postflop: how many times the hero has been raised on this street after
   * putting chips in (bet and raised = 1, re-raised and raised again = 2).
   */
  raisesFaced?: number
  /**
   * Preflop: where the hero's two cards rank among all starting hands
   * (ranges.ts handPercentile: 0.005 for aces, 1 for seven-deuce). Needed for
   * the short-stack and all-in rules; without it those rules are skipped.
   */
  handPct?: number
  /** Formats a chip amount for the text (dollars by default). */
  fmt?: (n: number) => string
}

export interface CoachAdvice {
  action: CoachAction
  /** How to say it: "raise to", "bet", "call", "check", "fold", "all-in". */
  verb: string
  raiseTo?: number     // raise-to total when the action is RAISE
  isAllIn: boolean
  amount?: number      // the chips the action involves: the call, or the raise-to
  situation: string    // "Fred limped in."
  reasoning: string    // why
  sizing: string       // why that size ('' unless raising)
  opponentNote: string // how the opponent changed the advice ('' when it did not)
  /** How firm the advice is: the same spot judged a little weaker and a little stronger. Sums to 100. */
  mix: { action: CoachAction; pct: number }[]
}

const dollars = (n: number) => (Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`)
const LATE = ['BTN', 'CO', 'D', 'D/SB', 'D/BTN']
const BUTTON = ['BTN', 'D', 'D/BTN']
/** Chen score from which a hand is raised, not limped, when folded to on the button. */
const BUTTON_STEAL_CHEN = 4

/** Raise sizes land on whole chips at $1/$2 and up, on quarter-chips at the small stakes. */
function roundChips(n: number, bb: number): number {
  const step = bb >= 2 ? 1 : 0.25
  return Math.round(n / step) * step
}

interface Sized { raiseTo: number; isAllIn: boolean; sizing: string }

function sizeRaise(ctx: CoachContext, kind: 'value' | 'thin' | 'semi-bluff', fmt: (n: number) => string): Sized {
  const allInTo = ctx.heroChips + ctx.heroBet
  const currentBet = ctx.heroBet + ctx.toCall
  const station = !!ctx.opponent && ctx.opponent.confidence !== 'none' && (ctx.opponent.type === 'station' || ctx.opponent.type === 'passive') && (ctx.opponentsInHand ?? 1) <= 1
  let target: number
  let sizing: string
  let commitAt = 1 // share of the stack at which a raise just goes all-in

  if (ctx.street === 'preflop') {
    const pre = ctx.preflop ?? { raises: ctx.toCall > ctx.bb ? 1 : 0, limpers: 0, callers: 0, heroRaised: false }
    if (pre.raises === 0) {
      const blind = ctx.position === 'SB' || ctx.position === 'BB'
      const base = blind ? 3 : 2.5
      target = (base + pre.limpers) * ctx.bb
      sizing = pre.limpers > 0
        ? `${base} big blinds, plus one for ${pre.limpers === 1 ? 'the limper' : `each of the ${pre.limpers} limpers`}.`
        : `${base} big blinds${blind ? ', a little more because you will be out of position' : ''}.`
    } else if (pre.raises === 1) {
      const inPosition = LATE.includes(ctx.position)
      const mult = inPosition ? 3 : 3.5
      target = mult * currentBet + pre.callers * currentBet
      sizing = `${mult} times the raise${inPosition ? '' : ', bigger because you are out of position'}${pre.callers > 0 ? ', plus the callers' : ''}.`
      commitAt = 0.5
    } else {
      target = 2.3 * currentBet
      sizing = 'A little over twice the last raise.'
      commitAt = 0.4
    }
  } else if (ctx.toCall > 0) {
    target = 3 * currentBet
    sizing = 'Three times the bet.'
    commitAt = 0.6
  } else {
    let frac = kind === 'thin' ? 0.5 : kind === 'semi-bluff' ? 0.6 : 0.66
    sizing = kind === 'thin' ? 'About half the pot.' : kind === 'semi-bluff' ? 'A little over half the pot.' : 'About two-thirds of the pot.'
    if (station && kind !== 'semi-bluff') {
      frac = Math.min(1, frac * 1.35)
      sizing = `Bigger than usual, about ${Math.round(frac * 100)}% of the pot: ${ctx.opponent!.name} pays off.`
    }
    target = frac * ctx.pot
    commitAt = 0.6
  }

  let raiseTo = Math.max(roundChips(target, ctx.bb), ctx.minRaise)
  if (raiseTo >= allInTo * commitAt) {
    if (raiseTo < allInTo) sizing = 'A raise this size leaves too little behind to fold later, so put it all in.'
    raiseTo = allInTo
  }
  raiseTo = Math.min(raiseTo, allInTo)
  const isAllIn = raiseTo >= allInTo
  return { raiseTo, isAllIn, sizing: isAllIn && raiseTo === allInTo && target >= allInTo ? `All-in for ${fmt(allInTo)}.` : sizing }
}

// ─── Short stacks and all-ins before the flop ──────────────────
// The ordinary preflop advice ranks the hand (Chen score) and asks what it
// is worth in an unraised or a raised pot. That is a game with a flop to
// come. Two spots have no flop to play, and there it advised open-limping
// 8 big blinds, folding pocket nines to a shove for a third of the pot, and
// raising to $5 with $6: a short stack, and a call that is for all the chips.

/** Below this many big blinds the hero shoves or folds. The bots' own line (strategy.preflop.pushFoldBB). */
export const COACH_PUSH_FOLD_BB = 12
/**
 * From there up to this many big blinds there is a flop to play only after
 * raising: no limping in, and a raise is answered all-in or not at all. A
 * call of 2 or 3 big blinds out of 15 is a fifth of the stack spent to
 * check and fold most flops. The bots' own band (strategy.preflop.shortStackCeilingBB).
 */
export const COACH_SHORT_BAND_BB = 25
/** Share of hands opened for a raise in that band: button and small blind, cutoff, earlier seats. */
const BAND_OPEN = { button: 0.35, cutoff: 0.26, early: 0.15 }

const lerpPoints = (pts: readonly (readonly [number, number])[], x: number): number => {
  if (x <= pts[0]![0]) return pts[0]![1]
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i]!
    if (x <= x1) {
      const [x0, y0] = pts[i - 1]!
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0)
    }
  }
  return pts[pts.length - 1]![1]
}

/** Share of hands a player shoves, by the size of the shove in big blinds: the smaller, the wider. */
const SHOVE_RANGE = [[1.5, 1], [3, 0.6], [6, 0.4], [9, 0.3], [12, 0.2], [18, 0.13], [25, 0.09]] as const
/** Share of hands a player opens for an ordinary raise. */
const OPEN_RANGE = 0.22
/** Share of hands the hero shoves first in, by stack in big blinds, for the button and small blind, the cutoff, and earlier seats. */
const FIRST_IN_BUTTON = [[3, 0.6], [6, 0.45], [9, 0.38], [12, 0.3]] as const
const FIRST_IN_CUTOFF = [[3, 0.45], [6, 0.34], [9, 0.28], [12, 0.22]] as const
const FIRST_IN_EARLY = [[3, 0.32], [6, 0.22], [9, 0.17], [12, 0.13]] as const
/** Share of hands the hero shoves over one raise, by stack. */
const RESHOVE = [[3, 0.24], [6, 0.17], [9, 0.13], [12, 0.1], [18, 0.08], [25, 0.06]] as const
/**
 * Equity by where the hand sits against the other player's range: 0 is the
 * top of their range, 1 its last hand, 2 as far outside it again. Read off
 * heads-up equities of hands against ranges; flat at both ends on purpose
 * (aces are better than 75%, but nobody folds them).
 */
const EQUITY_BY_RANK = [[0, 75], [0.25, 60], [0.5, 52], [1, 42], [2, 36], [4, 32]] as const
/** A call for all the chips has to beat its price by this much: the estimate is rough. */
const CALL_MARGIN = 3

/**
 * Equity (0 to 100) of a hand at percentile `p` against a range of the best
 * `width` share of hands. Continuous in both, so there is no stack, price
 * or hand at which the answer jumps.
 */
export function equityVsRangeWidth(p: number, width: number): number {
  return lerpPoints(EQUITY_BY_RANK, p / Math.max(width, 0.01))
}

interface ShortSpot { action: CoachAction; reasoning: string; shove: boolean }

/**
 * The preflop answer when the stack is too short to play a flop, or when
 * the call is for all the chips or against a shove-sized raise. Null when
 * neither applies: the ordinary advice stands.
 */
function shortOrAllInPreflop(ctx: CoachContext, p: number, raises: number, callers: number, limpers: number, heroRaised: boolean, ordinary: CoachAction): ShortSpot | null {
  const bb = ctx.bb
  const stackBB = (ctx.heroChips + ctx.heroBet) / bb
  const currentBet = ctx.heroBet + ctx.toCall
  const betBB = currentBet / bb
  const callsAllIn = ctx.toCall > 0 && ctx.toCall >= ctx.heroChips
  // The betting is closed to the hero: the raise was a short stack's all-in
  const shortAllIn = ctx.toCall > 0 && !ctx.canRaise
  const button = ['BTN', 'D', 'D/BTN', 'D/SB', 'SB'].includes(ctx.position)
  const cutoff = ctx.position === 'CO'
  const short = stackBB < COACH_PUSH_FOLD_BB
  const n = Math.round(stackBB * 10) / 10

  // What a call costs and what it can win, as the equity it needs
  const call = Math.min(ctx.toCall, ctx.heroChips)
  const needs = call > 0 ? 100 * call / (ctx.pot + call) : 0
  // The raiser's range: a shove by its size, an ordinary open by habit. A
  // player who puts it in over a raise has far fewer hands: with no fold
  // equity left to them, well under half of what they would shove first in
  const theirRange = (betBB >= 5 || shortAllIn ? lerpPoints(SHOVE_RANGE, Math.min(betBB, 25)) : OPEN_RANGE) * (raises >= 2 ? 0.4 : 1)
  // Every further player with chips in is another hand to beat: a share of
  // a three-way pot is about two-thirds of the heads-up figure, not the same
  const against = Math.max(1, raises - (heroRaised ? 1 : 0) + callers)
  const have = equityVsRangeWidth(p, theirRange) * Math.pow(0.65, against - 1)
  const price = ` The call needs ${needs.toFixed(0)}% and this hand has about ${have.toFixed(0)}% against the hands that play this way.`

  if (raises >= 1 && ctx.toCall > 0) {
    if (callsAllIn || (shortAllIn && betBB <= 25)) {
      return have >= needs + CALL_MARGIN
        ? { action: 'CALL', shove: false, reasoning: `${callsAllIn ? 'The call is for the rest of your stack' : 'The raiser is all-in and nobody can raise again'}, so only the price matters.${price} Call.` }
        : { action: 'FOLD', shove: false, reasoning: `${callsAllIn ? 'The call is for the rest of your stack' : 'The raiser is all-in and nobody can raise again'}, so only the price matters.${price} Fold.` }
    }
    if (short) {
      // Shove or fold: the chips already in and the raise make the pot worth taking
      const all = ctx.heroChips
      const needsAll = 100 * all / (ctx.pot + all)
      const range = lerpPoints(RESHOVE, stackBB) * (raises >= 2 ? 0.4 : 1)
      if (p <= range || have >= needsAll + CALL_MARGIN) {
        return { action: 'RAISE', shove: true, reasoning: `With ${n} big blinds a call leaves nothing to play the flop with: it is all-in or fold, and this hand is good enough to put it in.` }
      }
      return { action: 'FOLD', shove: false, reasoning: `With ${n} big blinds a call leaves nothing to play the flop with: it is all-in or fold, and this hand is not good enough to put it in.` }
    }
    if (stackBB < COACH_SHORT_BAND_BB && betBB < 5 * (raises >= 2 ? 3 : 1)) {
      // Short, facing an ordinary raise: calling is the one play that does not work
      const all = ctx.heroChips
      const needsAll = 100 * all / (ctx.pot + all)
      const range = lerpPoints(RESHOVE, stackBB) * (raises >= 2 ? 0.4 : 1)
      if (ordinary === 'RAISE' || p <= range || have >= needsAll + CALL_MARGIN) {
        return { action: 'RAISE', shove: true, reasoning: `With ${n} big blinds a call spends too much of the stack to see a flop: against a raise it is all-in or fold, and this hand is good enough to put it in.` }
      }
      return { action: 'FOLD', shove: false, reasoning: `With ${n} big blinds a call spends too much of the stack to see a flop: against a raise it is all-in or fold, and this hand is not good enough to put it in.` }
    }
    // A deep stack facing a shove-sized open: the price decides a call the hand ranking got wrong
    if (raises === 1 && callers === 0 && betBB >= 5 && betBB <= 25 && ordinary !== 'RAISE') {
      return have >= needs + CALL_MARGIN
        ? { action: 'CALL', shove: false, reasoning: `A raise this size is a short stack's shove, made with many hands.${price} Call.` }
        : { action: 'FOLD', shove: false, reasoning: `A raise this size is a short stack's shove.${price} Fold.` }
    }
    return null
  }

  if (short && raises === 0) {
    const range = Math.max(0.06, lerpPoints(button ? FIRST_IN_BUTTON : cutoff ? FIRST_IN_CUTOFF : FIRST_IN_EARLY, stackBB) - 0.04 * limpers)
    if (p <= range) {
      return { action: 'RAISE', shove: true, reasoning: `With ${n} big blinds there is no room to raise and fold later: go all-in or fold. From ${button || cutoff ? 'this seat' : 'an early seat'} this hand is in the shoving range.` }
    }
    if (ctx.toCall === 0) return { action: 'CHECK', shove: false, reasoning: `With ${n} big blinds this hand is not one to shove, and there is nothing to call: check and see a free flop.` }
    return { action: 'FOLD', shove: false, reasoning: `With ${n} big blinds there is no room to limp or to raise and fold later: go all-in or fold, and this hand is not in the shoving range from here.` }
  }
  if (stackBB < COACH_SHORT_BAND_BB && raises === 0 && ctx.toCall > 0 && ordinary === 'CALL') {
    // Short, and the ordinary advice is to limp in: raise it or leave it
    const range = Math.max(0.06, (button ? BAND_OPEN.button : cutoff ? BAND_OPEN.cutoff : BAND_OPEN.early) - 0.04 * limpers)
    return p <= range
      ? { action: 'RAISE', shove: false, reasoning: `With ${n} big blinds, limping in spends chips you cannot afford on flops you will mostly miss: raise or fold, and from this seat the hand is worth a raise.` }
      : { action: 'FOLD', shove: false, reasoning: `With ${n} big blinds, limping in spends chips you cannot afford on flops you will mostly miss: raise or fold, and from this seat the hand is a fold.` }
  }
  return null
}

function describeSituation(ctx: CoachContext, fmt: (n: number) => string): string {
  if (ctx.street !== 'preflop' || !ctx.preflop) return ''
  const p = ctx.preflop
  if (p.raises === 0) {
    if (p.limpers === 0) return ctx.toCall > 0 ? 'Nobody has entered the pot.' : 'Nobody raised.'
    return p.limpers === 1 ? 'One player limped in.' : `${p.limpers} players limped in.`
  }
  const who = p.lastRaiser ?? 'A player'
  const to = p.lastRaiseTo !== undefined ? ` to ${fmt(p.lastRaiseTo)}` : ''
  const called = p.callers > 0 ? ` and ${p.callers === 1 ? 'one player' : `${p.callers} players`} called` : ''
  if (p.raises === 1) return `${who} raised${to}${called}.`
  if (p.raises === 2) return `${who} re-raised${p.heroRaised ? ' you' : ''}${to}${called}.`
  return `${who} raised again${to}: the pot has been raised ${p.raises} times.`
}

/**
 * The advice for the spot the hero is in. `a` is the analysis of the hero's
 * hand (utils/handAnalysis.ts); `ctx` is the table around it.
 */
export function coachAdvice(a: HandAnalysis, ctx: CoachContext): CoachAdvice {
  const fmt = ctx.fmt ?? dollars
  const preflop = ctx.street === 'preflop'
  const facingBet = ctx.toCall > 0
  const handRank = a.madeHand?.rank ?? 0
  const opp = ctx.opponent && ctx.opponent.confidence !== 'none' ? ctx.opponent : null

  // Same rule as analyzeHand: in the big blind any chips to call mean a
  // raise; elsewhere a raise is a call of more than one big blind.
  const preflopRaised = ctx.preflop
    ? ctx.preflop.raises > 0
    : facingBet && (ctx.position === 'BB' || ctx.toCall > ctx.bb)
  const needed = facingBet && a.potOddsNeeded > 0 ? a.potOddsNeeded : undefined

  // Who bet matters: move the equity the call is judged on.
  const shift = facingBet && !preflop ? bettorEquityShift(opp) : 0
  const equity = Math.min(100, Math.max(0, a.equityVsRange + shift))

  type Decision = { action: CoachAction; reasoning: string; kind: 'value' | 'thin' | 'semi-bluff'; note: string }
  const decide = (eq: number, chen: number): Decision => {
    const base = recommend(ctx.street, eq, a.draws, a.madeHand, chen, ctx.position, facingBet, needed, preflopRaised, {
      strength: preflop ? undefined : a.strength,
      raisesFaced: ctx.raisesFaced,
      preflopRaises: ctx.preflop?.raises,
    })
    let { action, reasoning } = base
    // Folded to the button with a hand worth playing: raise it. Limping
    // there gives up the blinds and the lead for the price of one raise,
    // and the coach used to advise it for more hands than it raised.
    if (preflop && action === 'CALL' && ctx.preflop && ctx.preflop.raises === 0 && ctx.preflop.limpers === 0
      && BUTTON.includes(ctx.position) && chen >= BUTTON_STEAL_CHEN) {
      action = 'RAISE'
      reasoning = 'Folded to you on the button with a playable hand — raise: you can win the blinds now, and you have position if called.'
    }
    let kind: Decision['kind'] = !preflop && action === 'RAISE' && eq < 55 ? 'semi-bluff' : 'value'
    let note = ''
    const calls = opp && (opp.type === 'station' || opp.type === 'passive') && (ctx.opponentsInHand ?? 1) <= 1
    if (!preflop && !facingBet && calls) {
      if (action === 'RAISE' && kind === 'semi-bluff') {
        // A bluff needs a fold, and this player does not fold
        action = 'CHECK'
        reasoning = `A draw, and ${opp!.name} will not fold to a bet — take the free card instead of bluffing.`
        note = `${opp!.name} ${opp!.label}, so the semi-bluff is off.`
      } else if (action === 'CHECK' && handRank === 1 && eq >= 55) {
        action = 'RAISE'
        kind = 'thin'
        reasoning = `One pair is ahead of the hands ${opp!.name} calls with — bet it for value instead of checking.`
        note = `${opp!.name} ${opp!.label}, so a pair is worth a bet.`
      }
    }
    return { action, reasoning, kind, note }
  }

  let main = decide(equity, a.chenScore)
  // Before the flop: a short stack, an all-in call or a shove-sized raise is decided on its own terms
  const pre = ctx.preflop
  const shortAt = (p: number, ordinary: CoachAction): ShortSpot | null => preflop && ctx.handPct !== undefined
    ? shortOrAllInPreflop(ctx, p, pre ? pre.raises : (preflopRaised ? 1 : 0), pre?.callers ?? 0, pre?.limpers ?? 0, pre?.heroRaised ?? false, ordinary)
    : null
  const short = shortAt(ctx.handPct ?? 1, main.action)
  if (short) main = { action: short.action, reasoning: short.reasoning, kind: 'value', note: '' }
  let { action, reasoning, note } = main

  // How firm: the same spot six points of equity (one Chen point) either way
  const votes: [CoachAction, number][] = [
    [main.action, 50],
    [short ? (shortAt(Math.min(1, ctx.handPct! + 0.05), main.action)?.action ?? main.action) : decide(Math.max(0, equity - 6), a.chenScore - 1).action, 25],
    [short ? (shortAt(Math.max(0, ctx.handPct! - 0.05), main.action)?.action ?? main.action) : decide(Math.min(100, equity + 6), a.chenScore + 1).action, 25],
  ]

  const allInCall = facingBet && ctx.toCall >= ctx.heroChips
  const raisable = ctx.canRaise && !allInCall && ctx.heroChips > ctx.toCall
  const legal = (x: CoachAction): CoachAction => (x === 'RAISE' && !raisable ? (facingBet ? 'CALL' : 'CHECK') : x)
  action = legal(action)
  const tally = new Map<CoachAction, number>()
  for (const [x, w] of votes) tally.set(legal(x), (tally.get(legal(x)) ?? 0) + w)
  const mix = [...tally.entries()].map(([x, pct]) => ({ action: x, pct })).sort((x, y) => y.pct - x.pct)

  if (shift !== 0 && opp) {
    note = shift < 0
      ? `${opp.name} ${opp.label}, so this bet is taken seriously: equity judged at ${Math.round(equity)}%, not ${Math.round(a.equityVsRange)}%.`
      : `${opp.name} ${opp.label}, so this bet is trusted less: equity judged at ${Math.round(equity)}%, not ${Math.round(a.equityVsRange)}%.`
  }

  let verb = action.toLowerCase()
  let raiseTo: number | undefined
  let isAllIn = false
  let sizing = ''
  let amount: number | undefined
  if (action === 'RAISE') {
    const sized = sizeRaise(ctx, main.action === 'RAISE' ? main.kind : 'value', fmt)
    raiseTo = sized.raiseTo
    isAllIn = sized.isAllIn
    sizing = sized.sizing
    if (short?.shove) {
      raiseTo = ctx.heroChips + ctx.heroBet
      isAllIn = true
      sizing = `All-in for ${fmt(raiseTo)}.`
    }
    amount = raiseTo
    verb = isAllIn ? 'all-in' : facingBet || preflop ? 'raise to' : 'bet'
  } else if (action === 'CALL') {
    amount = Math.min(ctx.toCall, ctx.heroChips)
    isAllIn = allInCall
    if (main.action === 'RAISE') reasoning = `${reasoning} You cannot raise here, so call.`
  }

  return {
    action, verb, raiseTo, isAllIn, amount,
    situation: describeSituation(ctx, fmt),
    reasoning, sizing, opponentNote: note, mix,
  }
}

// ─── Grading a decision ────────────────────────────────────────
export interface HeroDecision { type: 'fold' | 'check' | 'call' | 'raise'; amount?: number }
export type DecisionGrade = 'match' | 'close' | 'differs'

export interface DecisionReview {
  grade: DecisionGrade
  played: string   // "You called $6"
  advised: string  // "raise to $18"
  text: string     // one sentence of verdict
}

const HERO_TO_COACH: Record<HeroDecision['type'], CoachAction> = { fold: 'FOLD', check: 'CHECK', call: 'CALL', raise: 'RAISE' }

/** "raise to $18", "call $6", "check". */
export function adviceLabel(advice: CoachAdvice, fmt: (n: number) => string = dollars): string {
  if (advice.action === 'RAISE') return advice.isAllIn ? `go all-in for ${fmt(advice.raiseTo!)}` : `${advice.verb} ${fmt(advice.raiseTo!)}`
  if (advice.action === 'CALL') return `call ${fmt(advice.amount ?? 0)}`
  return advice.verb
}

/**
 * Compare what the hero did with what the coach advised at that moment.
 * Same action is a match (a raise also has to be roughly the same size);
 * an action the coach gave real weight to is close; anything else differs.
 */
export function gradeDecision(advice: CoachAdvice, hero: HeroDecision, fmt: (n: number) => string = dollars): DecisionReview {
  const mine = HERO_TO_COACH[hero.type]
  const advised = adviceLabel(advice, fmt)
  const played = hero.type === 'raise' ? `You raised to ${fmt(hero.amount ?? 0)}`
    : hero.type === 'call' ? `You called ${fmt(hero.amount ?? 0)}`
      : hero.type === 'check' ? 'You checked' : 'You folded'

  if (mine === advice.action) {
    if (mine === 'RAISE' && advice.raiseTo && hero.amount) {
      const ratio = hero.amount / advice.raiseTo
      if (ratio < 0.6) return { grade: 'close', played, advised, text: `Right idea, small size: the coach liked ${fmt(advice.raiseTo)}.` }
      if (ratio > 1.6) return { grade: 'close', played, advised, text: `Right idea, big size: the coach liked ${fmt(advice.raiseTo)}.` }
    }
    return { grade: 'match', played, advised, text: 'Same as the coach.' }
  }
  const weight = advice.mix.find(m => m.action === mine)?.pct ?? 0
  if (weight >= 25) return { grade: 'close', played, advised, text: `A close spot. The coach leaned toward: ${advised}.` }
  return { grade: 'differs', played, advised, text: `The coach would ${advised}.` }
}
