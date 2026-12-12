/**
 * The hero's style, as the table can see it: how many hands they play, how
 * often they re-raise before the flop, how often they bet after it, and what
 * they turn over when a hand they bet goes to showdown.
 *
 * Why: the bots used to play every hero the same way. A raise from a hero
 * who plays one hand in eight got the same defence as one from a hero who
 * plays every other hand, and a bet from a hero who only ever shows the
 * goods got the same calls as one from a hero who bets everything. A read of
 * the style lets a bot give a tight hero's raises and bets more respect and a
 * loose hero's less, inside its own character (`strategy.heroStyle` in
 * holdem.config.ts bounds every adjustment; botDecision.ts applies them).
 *
 * Only public information goes in: actions, and cards shown at a showdown.
 *
 * Two horizons are kept, a long one and a short one, and a read counts only
 * where they agree (the weaker of the two, and nothing when they point
 * opposite ways). The long one alone can be banked: 300 tight hands bought a
 * tight read that a hero could then play loose into (the style probe's
 * gear-shifter gained 10 bb/100 that way). The short one alone is noise: a
 * solid hero drifts outside the normal band by chance and gets a read they
 * never earned. Together, a hero who changes gears loses the read within a
 * few dozen hands and gets the other one only after playing that way for a
 * while.
 */

/** A normal band and the points where a read is at full strength either side of it. */
export interface StyleBand {
  tightFull: number   // at or below this, lean is −1
  tight: number       // below this, a tight read begins
  loose: number       // above this, a loose read begins
  looseFull: number   // at or above this, lean is +1
}

export interface HeroStyleConfig {
  halfLifeHands: number          // long horizon: a hand this long ago counts half
  fastHalfLifeHands: number      // short horizon
  fastSampleShare: number        // the short horizon needs this share of each minimum sample
  showdownHalfLifeHands: number  // the same for shown hands, which are rarer
  minHands: number               // hands needed before the hands-played read counts
  minThreeBetChances: number     // 3-bet chances needed before the re-raise read counts
  minPostflopActions: number     // postflop actions needed before the bet-frequency read counts
  minShownBets: number           // showdowns after betting needed before the showdown read counts
  vpip: StyleBand                // share of hands the hero puts money in by choice
  threeBet: StyleBand            // share of 3-bet chances the hero takes
  postflopAgg: StyleBand         // bets and raises as a share of the hero's postflop actions
  shownWeak: StyleBand           // share of shown bets that were NOT two pair or better
  shownWeight: number            // 0..1 — how much the showdown read outweighs bet frequency
}

export interface StyleCounters {
  hands: number
  voluntary: number            // hands the hero called or raised before the flop
  threeBetChances: number
  threeBets: number
  postflopAggressive: number   // bets and raises after the flop
  postflopPassive: number      // checks and calls after the flop
}
const emptyCounters = (): StyleCounters =>
  ({ hands: 0, voluntary: 0, threeBetChances: 0, threeBets: 0, postflopAggressive: 0, postflopPassive: 0 })

export interface HeroStyleState {
  slow: StyleCounters
  fast: StyleCounters
  shownStrong: number          // hands the hero bet and showed down strong
  shownWeak: number            // hands the hero bet and showed down weak
  // this hand, until finishHeroStyleHand
  handVoluntary: boolean
  handBet: boolean
}

export function createHeroStyleState(): HeroStyleState {
  return { slow: emptyCounters(), fast: emptyCounters(), shownStrong: 0, shownWeak: 0, handVoluntary: false, handBet: false }
}

export interface HeroStyleAction {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  type: 'fold' | 'check' | 'call' | 'raise'
  /** Preflop: raises made before this action (1 = facing an open). */
  preflopRaisesBefore?: number
}

/** Record one action of the hero's. */
export function noteHeroStyleAction(s: HeroStyleState, a: HeroStyleAction): void {
  if (a.street === 'preflop') {
    if (a.type === 'call' || a.type === 'raise') s.handVoluntary = true
    if (a.preflopRaisesBefore === 1) {
      for (const c of [s.slow, s.fast]) {
        c.threeBetChances++
        if (a.type === 'raise') c.threeBets++
      }
    }
    return
  }
  if (a.type === 'raise') { s.slow.postflopAggressive++; s.fast.postflopAggressive++; s.handBet = true }
  else if (a.type === 'check' || a.type === 'call') { s.slow.postflopPassive++; s.fast.postflopPassive++ }
}

function closeCounters(c: StyleCounters, voluntary: boolean, halfLife: number): void {
  if (voluntary) c.voluntary++
  c.hands++
  const keep = Math.pow(0.5, 1 / Math.max(halfLife, 1))
  c.hands *= keep
  c.voluntary *= keep
  c.threeBetChances *= keep
  c.threeBets *= keep
  c.postflopAggressive *= keep
  c.postflopPassive *= keep
}

/**
 * Close the hand. `shown` is what the hero turned over at a showdown
 * ('strong' = two pair or better, 'weak' = anything less), or null when the
 * hand did not reach one. It counts only if the hero bet or raised after the
 * flop: a hand that was checked down says nothing about their bets.
 */
export function finishHeroStyleHand(s: HeroStyleState, shown: 'strong' | 'weak' | null, cfg: HeroStyleConfig): void {
  if (shown && s.handBet) {
    if (shown === 'strong') s.shownStrong++
    else s.shownWeak++
  }
  closeCounters(s.slow, s.handVoluntary, cfg.halfLifeHands)
  closeCounters(s.fast, s.handVoluntary, cfg.fastHalfLifeHands)
  s.handBet = false
  s.handVoluntary = false
  const keepShown = Math.pow(0.5, 1 / Math.max(cfg.showdownHalfLifeHands, 1))
  s.shownStrong *= keepShown
  s.shownWeak *= keepShown
}

export interface HeroStyleRead {
  /** Hands played: −1 (very few) … +1 (most of them); 0 when there is no read. */
  looseness: number
  /** Re-raising before the flop: −1 (only the best hands) … +1 (constantly). */
  reraiseLean: number
  /** Betting after the flop: −1 (bets mean a hand) … +1 (bets mean little). */
  betLean: number
  vpip: number | null
  threeBetRate: number | null
  postflopAggression: number | null
  shownWeakShare: number | null
}

export const NO_STYLE_READ: HeroStyleRead = {
  looseness: 0, reraiseLean: 0, betLean: 0,
  vpip: null, threeBetRate: null, postflopAggression: null, shownWeakShare: null,
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** Where `x` sits against a band: −1 at `tightFull`, 0 inside tight..loose, +1 at `looseFull`. */
export function leanFromBand(x: number, b: StyleBand): number {
  if (x < b.tight) return -clamp((b.tight - x) / Math.max(b.tight - b.tightFull, 1e-9), 0, 1)
  if (x > b.loose) return clamp((x - b.loose) / Math.max(b.looseFull - b.loose, 1e-9), 0, 1)
  return 0
}

/** The preflop bands are set for a full table; with fewer players everyone plays more hands. */
export function tableScale(players: number, perSeat: number): number {
  return 1 + Math.max(0, 8 - Math.max(players, 2)) * perSeat
}
const scaleBand = (b: StyleBand, k: number): StyleBand =>
  ({ tightFull: b.tightFull * k, tight: b.tight * k, loose: b.loose * k, looseFull: Math.min(b.looseFull * k, 0.95) })

/** Two horizons agree: the weaker read when they point the same way, none when they do not. */
export function agree(a: number, b: number): number {
  if (a < 0 && b < 0) return Math.max(a, b)
  if (a > 0 && b > 0) return Math.min(a, b)
  return 0
}

interface Rates { vpip: number | null; threeBetRate: number | null; postflopAggression: number | null }
function rates(c: StyleCounters, cfg: HeroStyleConfig, share: number): Rates {
  const acts = c.postflopAggressive + c.postflopPassive
  return {
    vpip: c.hands >= cfg.minHands * share ? c.voluntary / c.hands : null,
    threeBetRate: c.threeBetChances >= cfg.minThreeBetChances * share ? c.threeBets / c.threeBetChances : null,
    postflopAggression: acts >= cfg.minPostflopActions * share ? c.postflopAggressive / acts : null,
  }
}

/**
 * The read the bots act on. Each part is 0 until its own sample is there on
 * both horizons. `scale` widens the preflop bands for a short-handed table
 * (see tableScale). The rates reported are the long horizon's.
 */
export function readHeroStyle(s: HeroStyleState, cfg: HeroStyleConfig, scale = 1): HeroStyleRead {
  const slow = rates(s.slow, cfg, 1)
  const fast = rates(s.fast, cfg, cfg.fastSampleShare)
  const vpipBand = scaleBand(cfg.vpip, scale)
  const threeBetBand = scaleBand(cfg.threeBet, scale)
  const lean = (a: number | null, b: number | null, band: StyleBand) =>
    a === null || b === null ? 0 : agree(leanFromBand(a, band), leanFromBand(b, band))

  const looseness = lean(slow.vpip, fast.vpip, vpipBand)
  const reraiseLean = lean(slow.threeBetRate, fast.threeBetRate, threeBetBand)

  // After the flop, what the hero shows down outranks how often they bet:
  // frequency can be padded with free checks, cards shown cannot. Shown
  // hands are too rare for a short horizon, so the showdown read is trusted
  // only while the hero's recent play (how often they bet, how many hands
  // they enter) does not point the other way.
  const freqLean = lean(slow.postflopAggression, fast.postflopAggression, cfg.postflopAgg)
  const shown = s.shownStrong + s.shownWeak
  const shownWeakShare = shown >= cfg.minShownBets ? s.shownWeak / shown : null
  let betLean = freqLean
  if (shownWeakShare !== null) {
    const shownLean = leanFromBand(shownWeakShare, cfg.shownWeak)
    const recentBets = fast.postflopAggression === null ? 0 : leanFromBand(fast.postflopAggression, cfg.postflopAgg)
    const recentHands = fast.vpip === null ? 0 : leanFromBand(fast.vpip, vpipBand)
    const trusted = shownLean * recentBets < 0 || shownLean * recentHands < 0 ? 0 : shownLean
    betLean = clamp((1 - cfg.shownWeight) * freqLean + cfg.shownWeight * trusted, -1, 1)
  }

  return { looseness, reraiseLean, betLean, vpip: slow.vpip, threeBetRate: slow.threeBetRate, postflopAggression: slow.postflopAggression, shownWeakShare }
}

export interface HeroImage {
  /** One or two words for the badge. */
  label: string
  /** What the table has seen and what it does about it, one line per part of the read. */
  lines: string[]
}

const pct = (x: number | null) => (x === null ? '' : ` (${Math.round(x * 100)}%)`)

/**
 * The read in words, for the hero: how the table sees them and what the bots
 * do about it. Null while there is no read. It says only what the hero's own
 * play has shown, so it gives away nothing about the bots' cards.
 */
export function describeHeroImage(r: HeroStyleRead): HeroImage | null {
  const lines: string[] = []
  if (r.looseness < 0) lines.push(`You play few hands${pct(r.vpip)}: your raises are called with fewer hands.`)
  if (r.looseness > 0) lines.push(`You play a lot of hands${pct(r.vpip)}: your raises are called and re-raised with more.`)
  if (r.reraiseLean < 0) lines.push(`You rarely 3-bet${pct(r.threeBetRate)}: your 3-bets are given credit.`)
  if (r.reraiseLean > 0) lines.push(`You 3-bet often${pct(r.threeBetRate)}: your 3-bets are continued against more.`)
  if (r.betLean < 0) lines.push('Your bets have meant a hand: they are called less.')
  if (r.betLean > 0) lines.push('Your bets have often been light: they are called more.')
  if (lines.length === 0) return null
  const label = r.looseness < 0 ? 'Tight'
    : r.looseness > 0 ? 'Loose'
      : r.betLean < 0 ? 'Honest bets'
        : r.betLean > 0 ? 'Light bets'
          : r.reraiseLean < 0 ? 'Rare 3-bets' : 'Frequent 3-bets'
  return { label, lines }
}
