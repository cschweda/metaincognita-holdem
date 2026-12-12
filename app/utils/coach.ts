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

  const main = decide(equity, a.chenScore)
  let { action, reasoning, note } = main

  // How firm: the same spot six points of equity (one Chen point) either way
  const votes: [CoachAction, number][] = [
    [main.action, 50],
    [decide(Math.max(0, equity - 6), a.chenScore - 1).action, 25],
    [decide(Math.min(100, equity + 6), a.chenScore + 1).action, 25],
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
