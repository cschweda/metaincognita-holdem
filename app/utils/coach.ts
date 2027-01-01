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
import { recommend, callPrice, type HandAnalysis } from './handAnalysis'
import { bettorEquityShift, type OpponentRead } from './opponentRead'
import { lineActor } from './observedStats'
import { isOpeningHand, openShare } from './ranges'
import { lerpPoints, handEquityVsRange, SHOVE_RANGE } from './rangeEquity'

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
  /** Other players who are all-in. Absent (a hand-built situation): taken as one when a shove is faced. */
  allIns?: number
}

/** What has happened before the flop, read from the hand's action log. */
export function readPreflopSituation(log: readonly string[], names: readonly string[], heroName: string): PreflopSituation {
  const s: PreflopSituation = { raises: 0, limpers: 0, callers: 0, heroRaised: false, allIns: 0 }
  const allIn = new Set<string>()
  let start = 0
  log.forEach((l, i) => { if (l.startsWith('--- PREFLOP')) start = i + 1 })
  for (const line of log.slice(start)) {
    if (line.startsWith('--- ')) break
    const actor = lineActor(line, names)
    if (!actor) continue
    if (line.includes(' goes ALL-IN ') && actor !== heroName) { allIn.add(actor); s.allIns = allIn.size }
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
  /**
   * How the table reads the hero, as it applies to this hand (utils/heroStyle.ts:
   * styleForHand). The bots act on it, so the advice says what it does to
   * the play advised (it does not change the play: see coachAdvice). Absent
   * or all zero: no read.
   */
  heroImage?: { looseness: number; openLooseness?: number; reraiseLean: number; betLean: number }
  /** How the bots blend those reads (strategy.heroStyle). Defaults to the shipped weights. */
  imageBlend?: { reraiseFromThreeBet: number; betFromLooseness: number }
  /**
   * Players dealt in. The hand rankings are for a full table; with fewer
   * players every hand is worth more (see SHORT_HANDED_CHEN). Absent means full.
   */
  tablePlayers?: number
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
/** "Fred calls a lot", "Dom Twan is loose and aggressive": some labels are verbs, some are descriptions. */
const DESCRIPTIONS = new Set<OpponentRead['type']>(['tag', 'lag', 'balanced'])
const withLabel = (o: OpponentRead) => `${o.name} ${DESCRIPTIONS.has(o.type) ? 'is ' : ''}${o.label}`
const LATE = ['BTN', 'CO', 'D', 'D/SB', 'D/BTN']
const BUTTON = ['BTN', 'D', 'D/BTN', 'D/SB']
/**
 * Chen points added to a hand by table size, in pots raised at most once.
 * Heads-up the coach folded half its buttons and half its big blinds to a
 * raise: full-table ranges at a table where any ace is a strong hand.
 */
const SHORT_HANDED_CHEN: Record<number, number> = { 2: 3, 3: 2, 4: 2, 5: 1 }
/** Chen score from which a hand is raised, not limped, when folded to on the button. */
const BUTTON_STEAL_CHEN = 4
/** A bet of more than this many times the pot needs two pair or better to continue. */
const OVERBET_RATIO = 1.5
/** At this price (% needed) or less a fold is checked against the hand's raw equity. */
const CHEAP_CALL_PRICE = 15
/** A read weaker than this is not mentioned: the bots move a point or two on it, and it comes and goes. */
const IMAGE_MIN = 0.3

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

/** Share of hands a player opens for an ordinary raise. */
const OPEN_RANGE = 0.22
/** Share of hands the hero shoves first in, by stack in big blinds, for the button and small blind, the cutoff, and earlier seats. */
const FIRST_IN_BUTTON = [[3, 0.6], [6, 0.45], [9, 0.38], [12, 0.3]] as const
const FIRST_IN_CUTOFF = [[3, 0.45], [6, 0.34], [9, 0.28], [12, 0.22]] as const
const FIRST_IN_EARLY = [[3, 0.32], [6, 0.22], [9, 0.17], [12, 0.13]] as const
/** Share of hands the hero shoves over one raise, by stack. */
const RESHOVE = [[3, 0.24], [6, 0.17], [9, 0.13], [12, 0.1]] as const
/**
 * The same from 12 to 25 big blinds, where the alternative is folding, not a
 * shove of its own: measured over twelve seeds, 60% more hands than the
 * first cut made +4.5 +/- 1.7 bb/100 at 14 big blinds and +2.6 +/- 2.0 at 20.
 */
const BAND_RESHOVE = [[12, 0.16], [18, 0.13], [25, 0.1]] as const
/** A call for all the chips has to beat its price by this much: the estimate is rough. */
const CALL_MARGIN = 3

/** A call of this share of the stack or more is a call for the stack. */
const ALL_IN_CALL_SHARE = 0.75
/** An open of this many big blinds or more is a shove in all but name. Bots open to 3.7 at most; 5 was read as a shove and is not one. */
const SHOVE_SIZED_BB = 8
/** Kings and aces: never folded before the flop, whatever the estimate says. */
const NEVER_FOLD_PCT = 0.0095
/** Up to this price (% needed) the big blind defends against one raise by the price (see BB_DEFEND). */
const BB_DEFEND_MAX_PRICE = 34
/**
 * Share of hands the big blind calls one raise with, by the equity the call
 * needs: a min-raise (about 22%) is a call with most hands, a raise to 3x
 * (about 31%) with a quarter of them. The big blind closes the action, so
 * the price is the whole question. Measured: calling the top 55% against
 * raises of 3bb or less made +1.3 +/- 0.5 bb per spot over folding them.
 */
const BB_DEFEND = [[18, 0.7], [22, 0.6], [26, 0.45], [30, 0.3], [34, 0.18]] as const
/** The same against a re-raise that is close to a min-raise: by its price, from any seat. */
const RERAISE_DEFEND = [[12, 0.4], [18, 0.25], [24, 0.12]] as const
/** Equity a shove needs when called: the caller matches what the hero adds. */
function shoveNeeds(ctx: CoachContext): number {
  const all = ctx.heroChips
  return 100 * all / (ctx.pot + all + Math.max(0, all - ctx.toCall))
}

/** The betting before the flop that a call is judged against. */
export interface RaisersFaced {
  handPct: number
  raises: number
  callers: number
  /** The raise being faced, in big blinds. */
  betBB: number
  /** The raise is a shove, or the call is for all the hero's chips. */
  allIn: boolean
  /** Other players who are all-in. */
  allIns?: number
}

/**
 * Equity (0 to 100) of the hero's two cards against the hands that raise like
 * this. The coach's all-in rules and the numbers panel both read it, so they
 * cannot price the same call differently. `lean` moves the heads-up figure.
 */
export function equityVsRaisers(r: RaisersFaced, lean = 0): number {
  // The raiser's range: a shove by its size, an ordinary open by habit. A
  // player who puts it in over a raise has far fewer hands: with no fold
  // equity left to them, well under half of what they would shove first in
  const theirs = (r.betBB >= SHOVE_SIZED_BB || r.allIn ? lerpPoints(SHOVE_RANGE, Math.min(r.betBB, 25)) : OPEN_RANGE)
    * (r.raises >= 3 ? 0.25 : r.raises >= 2 ? 0.4 : 1)
  // Every further player with chips in is another hand to beat: a share of
  // a three-way pot is about two-thirds of the heads-up figure, not the same
  // (players, not raises: an open, a 3-bet and a 4-bet shove between two
  // players is one opponent, and counting three folded aces)
  const against = Math.max(1, r.allIns ?? 1) + r.callers
  return Math.max(0, handEquityVsRange(r.handPct, theirs) + lean) * Math.pow(0.65, against - 1)
}

/** The call is for the hero's stack, or so nearly that what is left cannot play. */
export const isCallForStack = (toCall: number, heroChips: number): boolean => toCall > 0 && toCall >= heroChips * ALL_IN_CALL_SHARE

/** What the numbers panel says about a call. */
export interface CallOdds {
  /** Win chance the call is judged on, 0 to 100. */
  equity: number
  needed: number
  /** pass / fail: the price settles it. open: it does not (see text). */
  verdict: 'pass' | 'fail' | 'open'
  text: string
  /** The average result of calling means something: no more betting to come that it leaves out, or after the flop. */
  showEV: boolean
}

/**
 * The panel's verdict on a call, held to the coach's advice: when the price
 * alone points one way and the advice the other, it says the price does not
 * settle the spot instead of contradicting the coach. The wording is the same
 * in both directions, so it gives nothing away when the coach speaks after.
 */
export function callOdds(o: {
  street: string
  equity: number      // the analysis' equity against a betting range (used after the flop)
  needed: number
  allInCall: boolean
  raisers?: RaisersFaced | null   // before the flop, facing a raise
  action?: CoachAction | null     // what the coach advises here
}): CallOdds | null {
  if (o.needed <= 0) return null
  const preflop = o.street === 'preflop'
  const equity = preflop && o.raisers ? equityVsRaisers(o.raisers) : o.equity
  const base = { equity: Math.round(equity * 10) / 10, needed: o.needed }
  if (preflop && !o.raisers) {
    return { ...base, verdict: 'open', showEV: false, text: 'Nobody has raised: this is a choice between raising and folding, not a price' }
  }
  const pass = equity >= o.needed
  const agrees = !o.action || (pass ? o.action !== 'FOLD' : o.action === 'FOLD')
  if (preflop && !o.allInCall) {
    return !pass && agrees
      ? { ...base, verdict: 'fail', showEV: false, text: 'The price is too high' }
      : { ...base, verdict: 'open', showEV: false, text: 'Price alone does not settle it: there are three more rounds of betting to pay for' }
  }
  if (!agrees) return { ...base, verdict: 'open', showEV: false, text: 'Price alone does not settle it: what your hand can beat counts too' }
  return pass
    ? { ...base, verdict: 'pass', showEV: true, text: 'Odds justify a call' }
    : { ...base, verdict: 'fail', showEV: true, text: 'Fold — odds don\'t justify' }
}

interface ShortSpot { action: CoachAction; reasoning: string; shove: boolean }

/**
 * The preflop answer when the stack is too short to play a flop, or when
 * the call is for all the chips or against a shove-sized raise. Null when
 * neither applies: the ordinary advice stands. `p` is the hand's percentile,
 * moved a little when asking how firm the answer is, and `lean` the same in
 * points of equity.
 */
function shortOrAllInPreflop(ctx: CoachContext, p: number, raises: number, callers: number, limpers: number, heroRaised: boolean, ordinary: CoachAction, allIns?: number, lean = 0): ShortSpot | null {
  const bb = ctx.bb
  const stackBB = (ctx.heroChips + ctx.heroBet) / bb
  const currentBet = ctx.heroBet + ctx.toCall
  const betBB = currentBet / bb
  // The call is for the stack, or so nearly that what is left cannot play:
  // the same decision one chip either side of it (a $200 shove used to be a
  // fold with $200 and an all-in re-raise with $202)
  const callsAllIn = isCallForStack(ctx.toCall, ctx.heroChips)
  // The betting is closed to the hero: the raise was a short stack's all-in
  const shortAllIn = ctx.toCall > 0 && !ctx.canRaise
  const button = ['BTN', 'D', 'D/BTN', 'D/SB', 'SB'].includes(ctx.position)
  const cutoff = ctx.position === 'CO'
  const short = stackBB < COACH_PUSH_FOLD_BB
  const n = Math.round(stackBB * 10) / 10

  // What a call costs and what it can win, as the equity it needs
  // (the part of a bigger shove the hero cannot call comes back to the
  // shover: it is not in the pot to be won, and counting it made any two
  // cards a call for a short stack)
  const call = Math.min(ctx.toCall, ctx.heroChips)
  const needs = callPrice(ctx.pot, ctx.toCall, ctx.heroChips)?.neededPct ?? 0
  // ("a little weaker, a little stronger" moves this figure too: the hand
  // stays the same hand, so its neighbours in the ranking say nothing)
  const have = equityVsRaisers({ handPct: ctx.handPct ?? p, raises, callers, betBB, allIn: shortAllIn || callsAllIn, allIns }, lean)
  const price = ` The call needs ${needs.toFixed(0)}% and this hand has about ${have.toFixed(0)}% against the hands that play this way.`

  if (raises >= 1 && ctx.toCall > 0) {
    if (callsAllIn || (shortAllIn && betBB <= 25)) {
      return have >= needs + CALL_MARGIN || p <= NEVER_FOLD_PCT
        ? { action: 'CALL', shove: false, reasoning: `${callsAllIn ? 'The call is for the rest of your stack' : 'The raiser is all-in and nobody can raise again'}, so only the price matters.${price} Call.` }
        : { action: 'FOLD', shove: false, reasoning: `${callsAllIn ? 'The call is for the rest of your stack' : 'The raiser is all-in and nobody can raise again'}, so only the price matters.${price} Fold.` }
    }
    if (short) {
      // Shove or fold: the chips already in and the raise make the pot worth taking
      const all = ctx.heroChips
      const needsAll = shoveNeeds(ctx)
      const range = lerpPoints(RESHOVE, stackBB) * (raises >= 2 ? 0.4 : 1)
      if (ordinary === 'RAISE' || p <= range || have >= needsAll + CALL_MARGIN) {
        return { action: 'RAISE', shove: true, reasoning: `With ${n} big blinds a call leaves nothing to play the flop with: it is all-in or fold, and this hand is good enough to put it in.` }
      }
      return { action: 'FOLD', shove: false, reasoning: `With ${n} big blinds a call leaves nothing to play the flop with: it is all-in or fold, and this hand is not good enough to put it in.` }
    }
    if (stackBB < COACH_SHORT_BAND_BB && betBB < 5 * (raises >= 2 ? 3 : 1)) {
      // Short, facing an ordinary raise: calling is the one play that does not work
      const all = ctx.heroChips
      const needsAll = shoveNeeds(ctx)
      const range = lerpPoints(BAND_RESHOVE, stackBB) * (raises >= 2 ? 0.4 : 1)
      if (ordinary === 'RAISE' || p <= range || have >= needsAll + CALL_MARGIN) {
        return { action: 'RAISE', shove: true, reasoning: `With ${n} big blinds a call spends too much of the stack to see a flop: against a raise it is all-in or fold, and this hand is good enough to put it in.` }
      }
      // The big blind closing the action at a good price is the exception:
      // nobody can raise behind, and 3.5 to 1 is a call with many hands
      if (raises === 1 && ctx.position === 'BB' && needs <= BB_DEFEND_MAX_PRICE && p <= lerpPoints(BB_DEFEND, needs)) {
        return { action: 'CALL', shove: false, reasoning: `Not a hand to put ${n} big blinds in with, but in the big blind you close the action and the call needs only ${needs.toFixed(0)}% — call.` }
      }
      return { action: 'FOLD', shove: false, reasoning: `With ${n} big blinds a call spends too much of the stack to see a flop: against a raise it is all-in or fold, and this hand is not good enough to put it in.` }
    }
    // A deep stack facing a shove-sized open: the price decides a call the hand ranking got wrong
    if (raises === 1 && callers === 0 && betBB >= SHOVE_SIZED_BB && betBB <= 25 && ordinary !== 'RAISE') {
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
  // The hero's image, as the bots weigh it (see ImageBlend in heroStyle.ts)
  const img = ctx.heroImage && (ctx.heroImage.looseness !== 0 || ctx.heroImage.reraiseLean !== 0 || ctx.heroImage.betLean !== 0 || (ctx.heroImage.openLooseness ?? 0) !== 0)
    ? ctx.heroImage : null
  const blend = ctx.imageBlend ?? { reraiseFromThreeBet: 0.6, betFromLooseness: 0.5 }
  const openLean = img ? (img.openLooseness ?? img.looseness) : 0
  const net3 = img ? blend.reraiseFromThreeBet * img.reraiseLean + (1 - blend.reraiseFromThreeBet) * img.looseness : 0
  const netBet = img ? Math.max(-1, Math.min(1, img.betLean + blend.betFromLooseness * img.looseness)) : 0
  const shortHanded = preflop && (ctx.preflop?.raises ?? 0) <= 1 ? (SHORT_HANDED_CHEN[ctx.tablePlayers ?? 8] ?? 0) : 0
  const firstIn = preflop && facingBet && !!ctx.preflop && ctx.preflop.raises === 0 && ctx.preflop.limpers === 0
  const decide = (eq: number, rawChen: number, pctShift = 0): Decision => {
    const chen = rawChen + shortHanded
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
    // First in, anywhere: a hand worth playing is worth a raise. Limping in
    // was advised from every seat ("call or fold depending on action"), and
    // raising the same hands made 7 to 9 bb/100 more over two sets of seeds.
    if (preflop && action === 'CALL' && ctx.toCall > 0 && ctx.preflop && ctx.preflop.raises === 0 && ctx.preflop.limpers === 0) {
      action = 'RAISE'
      reasoning = 'First in with a playable hand — raise, do not limp: a raise can win the blinds now and takes the lead if called.'
    }
    // First in: the seat's opening range decides, the same one the Ranges
    // dialog shows. (The coach used to open 52% of hands from the cutoff as
    // from the button, against the chart's 30%; opening by the chart measured
    // the same: +2.4 +/- 3.8 bb/100 over 24 seeds x 10,000 hands, six-handed.)
    if (firstIn && ctx.handPct !== undefined) {
      const open = isOpeningHand(ctx.position, Math.min(1, Math.max(0, ctx.handPct + pctShift)), ctx.tablePlayers)
      const range = `the top ${Math.round(openShare(ctx.position, ctx.tablePlayers))}% of hands`
      action = open ? 'RAISE' : 'FOLD'
      reasoning = open
        ? `First in, this seat opens ${range}, and yours is one of them: raise, do not limp. A raise can win the blinds now and takes the lead if called.`
        : `First in, this seat opens ${range}, and yours is not one of them: fold.`
    }
    const price = facingBet ? callPrice(ctx.pot, ctx.toCall, ctx.heroChips) : null
    // The big blind against one raise: it closes the action, so the price decides
    if (preflop && action === 'FOLD' && price && ctx.handPct !== undefined && ctx.position === 'BB'
      && ctx.preflop && ctx.preflop.raises === 1 && price.neededPct <= BB_DEFEND_MAX_PRICE
      && ctx.handPct <= lerpPoints(BB_DEFEND, price.neededPct)) {
      action = 'CALL'
      reasoning = `In the big blind you close the action, and the call needs only ${price.neededPct.toFixed(0)}% — this hand is good enough at that price. Call.`
    }
    // A re-raise that is barely a raise: the same, from any seat
    if (preflop && action === 'FOLD' && price && ctx.handPct !== undefined && ctx.preflop && ctx.preflop.raises >= 2
      && price.neededPct <= 24 && ctx.handPct <= lerpPoints(RERAISE_DEFEND, price.neededPct)) {
      action = 'CALL'
      reasoning = `The re-raise is small: the call needs only ${price.neededPct.toFixed(0)}%, and this hand is good enough at that price. Call.`
    }
    if (!preflop && price) {
      // What the bet is against the pot it was made into, capped at what the hero can call
      const betToPot = price.call / Math.max(price.pot - price.call, 1)
      const made = a.strength === 'two-pair' || a.strength === 'strong'
      if (betToPot > OVERBET_RATIO && action !== 'FOLD' && !made) {
        // A bet of several times the pot is not a bluff often enough for one
        // pair, and a draw calls only when the price is there for it
        const drawPays = a.draws.length > 0 && a.strength === 'air' && a.equity >= price.neededPct + 3
        if (drawPays) {
          action = 'CALL'
          reasoning = `A big bet, but the draw has about ${Math.round(a.equity)}% and the call needs ${price.neededPct.toFixed(0)}% — call.`
        } else {
          action = 'FOLD'
          reasoning = `A bet of ${betToPot.toFixed(1)} times the pot is rarely a bluff: ${a.strength === 'air' ? 'this hand' : 'one pair'} is not enough to put that much in. Fold.`
        }
      } else if (action === 'RAISE' && !made && eq < 55 && (ctx.street === 'turn' || betToPot > 0.75)) {
        // A semi-bluff raise needs cards to come and a bet small enough to
        // raise: on the turn, or against a big bet, the draw is played by its price
        if (a.equity >= price.neededPct) {
          action = 'CALL'
          reasoning = `A draw with about ${Math.round(a.equity)}% against the ${price.neededPct.toFixed(0)}% the call needs — call; ${ctx.street === 'turn' ? 'with one card to come' : 'against a bet this size'} a raise has too little behind it.`
        } else {
          action = 'FOLD'
          reasoning = `A draw with about ${Math.round(a.equity)}%, and the call needs ${price.neededPct.toFixed(0)}% — fold.`
        }
      } else if (action === 'FOLD' && price.neededPct <= CHEAP_CALL_PRICE && a.equity >= price.neededPct * 2 + 2) {
        // A few chips more into a big pot: folding a hand that wins one time
        // in three to a call that needs one in twenty
        action = 'CALL'
        reasoning = `The call needs only ${price.neededPct.toFixed(0)}% and this hand wins more often than that — call.`
      }
    }
    // Top pair or an overpair with the lead in equity bets: checking it
    // gave free cards ("check and see the next card" with aces on 9-8-7)
    if (!preflop && !facingBet && action === 'CHECK' && a.strength === 'top-pair' && eq >= (ctx.street === 'river' ? 65 : 55)) {
      action = 'RAISE'
      reasoning = `${ctx.street === 'river' ? 'Top pair is ahead of the hands that call' : 'Top pair is ahead and the board can change'} (${Math.round(eq)}% equity) — bet for value${ctx.street === 'river' ? '' : ' and protection'}.`
    }
    let kind: Decision['kind'] = !preflop && action === 'RAISE' && eq < 55 ? 'semi-bluff' : 'value'
    let note = ''
    const calls = opp && (opp.type === 'station' || opp.type === 'passive') && (ctx.opponentsInHand ?? 1) <= 1
    if (!preflop && !facingBet && calls) {
      if (action === 'RAISE' && kind === 'semi-bluff') {
        // A bluff needs a fold, and this player does not fold
        action = 'CHECK'
        reasoning = `A draw, and ${opp!.name} will not fold to a bet — take the free card instead of bluffing.`
        note = `${withLabel(opp!)}, so the semi-bluff is off.`
      } else if (action === 'CHECK' && (a.strength === 'weak-pair' || a.strength === 'top-pair') && eq >= 55) {
        action = 'RAISE'
        kind = 'thin'
        reasoning = `One pair is ahead of the hands ${opp!.name} calls with — bet it for value instead of checking.`
        note = `${withLabel(opp!)}, so a pair is worth a bet.`
      }
    }
    return { action, reasoning, kind, note }
  }

  let main = decide(equity, a.chenScore)
  // Before the flop: a short stack, an all-in call or a shove-sized raise is decided on its own terms
  const pre = ctx.preflop
  const shortAt = (p: number, ordinary: CoachAction, lean = 0): ShortSpot | null => preflop && ctx.handPct !== undefined
    ? shortOrAllInPreflop(ctx, p, pre ? pre.raises : (preflopRaised ? 1 : 0), pre?.callers ?? 0, pre?.limpers ?? 0, pre?.heroRaised ?? false, ordinary, pre?.allIns, lean)
    : null
  const short = shortAt(ctx.handPct ?? 1, main.action)
  if (short) main = { action: short.action, reasoning: short.reasoning, kind: 'value', note: '' }
  let { action, reasoning, note } = main

  // How firm: the same spot six points of equity (one Chen point) either way
  const votes: [CoachAction, number][] = [
    [main.action, 50],
    [short ? (shortAt(Math.min(1, ctx.handPct! + 0.05), main.action, -6)?.action ?? main.action) : decide(Math.max(0, equity - 6), a.chenScore - 1, 0.05).action, 25],
    [short ? (shortAt(Math.max(0, ctx.handPct! - 0.05), main.action, 6)?.action ?? main.action) : decide(Math.min(100, equity + 6), a.chenScore + 1, -0.05).action, 25],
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
      ? `${withLabel(opp)}, so this bet is taken seriously: equity judged at ${Math.round(equity)}%, not ${Math.round(a.equityVsRange)}%.`
      : `${withLabel(opp)}, so this bet is trusted less: equity judged at ${Math.round(equity)}%, not ${Math.round(a.equityVsRange)}%.`
  }

  // The hero's own image. The bots act on it, so the advice says what it
  // does to this play. It does not change the play: the one image rule that
  // fires for a hero who follows the coach (3-bet lighter, because rare
  // 3-bets get credit) lost 2.4 +/- 0.9 bb/100 when measured, and the others
  // cannot be measured with that hero. A sentence, then, not a strategy.
  if (img) {
    let image = ''
    const firstIn = preflop && ctx.preflop && ctx.preflop.raises === 0 && ctx.preflop.limpers === 0
    if (firstIn && action === 'RAISE' && LATE.includes(ctx.position) && openLean >= IMAGE_MIN) {
      image = 'Your image: you raise a lot from late position, so expect this one to be called or re-raised more often.'
    } else if (firstIn && action === 'RAISE' && openLean <= -IMAGE_MIN) {
      image = 'Your image: you play few hands, so this raise gets more folds than most players\' would.'
    } else if (preflop && action === 'RAISE' && ctx.preflop && ctx.preflop.raises >= 1 && net3 <= -IMAGE_MIN) {
      image = 'Your image: you rarely re-raise, so this one is given credit.'
    } else if (preflop && action === 'RAISE' && ctx.preflop && ctx.preflop.raises >= 1 && net3 >= IMAGE_MIN) {
      image = 'Your image: you re-raise often, so expect to be played back at more.'
    } else if (!preflop && action === 'RAISE' && netBet >= IMAGE_MIN) {
      image = main.kind === 'semi-bluff'
        ? 'Your image: your bets have been getting called, so this one wins the pot outright less often.'
        : 'Your image: your bets have been getting called, which is what a value bet wants.'
    } else if (!preflop && action === 'RAISE' && netBet <= -IMAGE_MIN) {
      image = main.kind === 'semi-bluff'
        ? 'Your image: your bets get credit, so this one takes the pot down more often.'
        : 'Your image: your bets get credit, so expect fewer calls than the hand deserves.'
    }
    if (image) note = note ? `${note} ${image}` : image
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
      if (ratio > 4) return { grade: 'differs', played, advised, text: `A raise, but ${Math.round(ratio)} times the size: the coach liked ${fmt(advice.raiseTo)}.` }
      if (ratio > 1.6) return { grade: 'close', played, advised, text: `Right idea, big size: the coach liked ${fmt(advice.raiseTo)}.` }
    }
    return { grade: 'match', played, advised, text: 'Same as the coach.' }
  }
  const weight = advice.mix.find(m => m.action === mine)?.pct ?? 0
  if (weight >= 25) return { grade: 'close', played, advised, text: `A close spot. The coach leaned toward: ${advised}.` }
  return { grade: 'differs', played, advised, text: `The coach would ${advised}.` }
}
