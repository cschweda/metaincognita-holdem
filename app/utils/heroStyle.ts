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
  minStealChances: number        // first-in chances in late position needed before the steal read counts
  stealHalfLifeChances: number   // steal chances are rare, so they age per chance, not per hand: long horizon
  fastStealHalfLifeChances: number // ...and short horizon
  vpip: StyleBand                // share of hands the hero puts money in by choice
  threeBet: StyleBand            // share of 3-bet chances the hero takes
  postflopAgg: StyleBand         // bets and raises as a share of the hero's postflop actions
  shownWeak: StyleBand           // share of shown bets that were NOT two pair or better
  steal: StyleBand               // share of first-in chances in late position the hero raises (loose side only)
  /**
   * 3-bet chances are few, and none-in-twelve is what a normal player shows
   * half the time. The rate is read as if this many further chances had
   * gone the normal way (the middle of the band), so a short run of luck is
   * not a style. 0 or absent: the raw rate.
   */
  threeBetPriorChances?: number
  /** The same for the read the status badge describes (the table page passes it as threeBetPriorChances). */
  badgeThreeBetPriorChances?: number
  stealNormal: number            // steal rate up to which a tight read holds in full in a steal seat
  shownWeight: number            // 0..1 — how much the showdown read outweighs bet frequency
}

export interface StyleCounters {
  hands: number
  voluntary: number            // hands the hero called or raised before the flop
  threeBetChances: number
  threeBets: number
  postflopAggressive: number   // bets and raises after the flop
  postflopPassive: number      // checks and calls after the flop
  stealChances: number         // folded to the hero in late position
  steals: number               // ...and the hero raised
}
const emptyCounters = (): StyleCounters =>
  ({ hands: 0, voluntary: 0, threeBetChances: 0, threeBets: 0, postflopAggressive: 0, postflopPassive: 0, stealChances: 0, steals: 0 })

export interface HeroStyleState {
  slow: StyleCounters
  fast: StyleCounters
  shownStrong: number          // hands the hero bet and showed down strong
  shownWeak: number            // hands the hero bet and showed down weak
  // Shoves before the flop, by the spot: nobody had raised, or somebody had.
  // Aged per chance (see noteHeroStyleAction); absent in a state saved before this was tracked.
  openJamChances?: number
  openJams?: number
  reJamChances?: number
  reJams?: number
  // this hand, until finishHeroStyleHand
  handVoluntary: boolean
  handBet: boolean
}

/** A shove read forgets at this rate, in chances: quick, because a player who starts shoving everything costs money every hand. */
const JAM_HALF_LIFE_CHANCES = 25
/** Chances seen before a shove rate is read at all. */
const JAM_MIN_CHANCES = 6

export function createHeroStyleState(): HeroStyleState {
  return { slow: emptyCounters(), fast: emptyCounters(), shownStrong: 0, shownWeak: 0, handVoluntary: false, handBet: false }
}

export interface HeroStyleAction {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  type: 'fold' | 'check' | 'call' | 'raise'
  /** Preflop: raises made before this action (1 = facing an open). */
  preflopRaisesBefore?: number
  /** Preflop raise: it is all-in, or puts in 40% or more of the hero's stack (a shove in all but name). */
  jam?: boolean
  /** Preflop: nobody has raised or called and the hero is in a steal seat (see isStealSeat): folded to the hero. */
  firstInLate?: boolean
}

/** Record one action of the hero's. */
export function noteHeroStyleAction(s: HeroStyleState, a: HeroStyleAction, cfg?: Pick<HeroStyleConfig, 'stealHalfLifeChances' | 'fastStealHalfLifeChances'>): void {
  if (a.street === 'preflop') {
    if (a.type === 'call' || a.type === 'raise') s.handVoluntary = true
    // How often the hero shoves, in each kind of spot. A static calling range
    // cannot be right against both a player who shoves aces and kings and one
    // who shoves any two cards; how often they do it is what tells them apart.
    if (a.preflopRaisesBefore !== undefined) {
      const keep = Math.pow(0.5, 1 / JAM_HALF_LIFE_CHANCES)
      const jammed = a.type === 'raise' && a.jam === true ? 1 : 0
      if (a.preflopRaisesBefore === 0) {
        s.openJamChances = (s.openJamChances ?? 0) * keep + 1
        s.openJams = (s.openJams ?? 0) * keep + jammed
      } else {
        s.reJamChances = (s.reJamChances ?? 0) * keep + 1
        s.reJams = (s.reJams ?? 0) * keep + jammed
      }
    }
    if (a.firstInLate) {
      // A seat-and-situation that comes up one hand in six: aged per chance,
      // so the short horizon always holds a usable sample
      const lives = [cfg?.stealHalfLifeChances ?? 40, cfg?.fastStealHalfLifeChances ?? 10]
      ;[s.slow, s.fast].forEach((c, i) => {
        const keep = Math.pow(0.5, 1 / Math.max(lives[i]!, 1))
        c.stealChances = c.stealChances * keep + 1
        c.steals = c.steals * keep + (a.type === 'raise' ? 1 : 0)
      })
    }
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
  /** Raising first-in from late position: 0 (normal) … +1 (every time). Never negative. */
  stealLean: number
  /**
   * Share of chances on which the hero shoved before the flop: with nobody
   * having raised, and over a raise. Null until a few chances have been seen.
   * A bot facing the hero's shove prices its call against a range this wide.
   */
  openJamRate?: number | null
  reJamRate?: number | null
  /**
   * Hands played as it applies to the hero's OPEN this hand (styleForHand):
   * in a steal seat the steal rate takes part. Absent means `looseness`.
   * Only the answer to an open uses it: a 3-bet or a postflop bet from the
   * button says nothing about stealing.
   */
  openLooseness?: number
  vpip: number | null
  threeBetRate: number | null
  postflopAggression: number | null
  shownWeakShare: number | null
  stealRate: number | null
}

export const NO_STYLE_READ: HeroStyleRead = {
  looseness: 0, reraiseLean: 0, betLean: 0, stealLean: 0,
  openJamRate: null, reJamRate: null,
  vpip: null, threeBetRate: null, postflopAggression: null, shownWeakShare: null, stealRate: null,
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

interface Rates { vpip: number | null; threeBetRate: number | null; postflopAggression: number | null; stealRate: number | null }
function rates(c: StyleCounters, cfg: HeroStyleConfig, share: number, threeBetNormal: number): Rates {
  const acts = c.postflopAggressive + c.postflopPassive
  const prior = cfg.threeBetPriorChances ?? 0
  return {
    vpip: c.hands >= cfg.minHands * share ? c.voluntary / c.hands : null,
    threeBetRate: c.threeBetChances >= cfg.minThreeBetChances * share ? (c.threeBets + prior * threeBetNormal) / (c.threeBetChances + prior) : null,
    postflopAggression: acts >= cfg.minPostflopActions * share ? c.postflopAggressive / acts : null,
    stealRate: c.stealChances >= cfg.minStealChances * share ? c.steals / c.stealChances : null,
  }
}

/**
 * The read the bots act on. Each part is 0 until its own sample is there on
 * both horizons. `scale` widens the preflop bands for a short-handed table
 * (see tableScale). The rates reported are the long horizon's.
 */
export function readHeroStyle(s: HeroStyleState, cfg: HeroStyleConfig, scale = 1): HeroStyleRead {
  const vpipBand = scaleBand(cfg.vpip, scale)
  const threeBetBand = scaleBand(cfg.threeBet, scale)
  const threeBetNormal = (threeBetBand.tight + threeBetBand.loose) / 2
  const slow = rates(s.slow, cfg, 1, threeBetNormal)
  const fast = rates(s.fast, cfg, cfg.fastSampleShare, threeBetNormal)
  const lean = (a: number | null, b: number | null, band: StyleBand) =>
    a === null || b === null ? 0 : agree(leanFromBand(a, band), leanFromBand(b, band))

  const looseness = lean(slow.vpip, fast.vpip, vpipBand)
  const reraiseLean = lean(slow.threeBetRate, fast.threeBetRate, threeBetBand)
  // Stealing: the band is not scaled, since it is already a rate per chance
  const stealLean = Math.max(0, lean(slow.stealRate, fast.stealRate, cfg.steal))

  // After the flop, what the hero shows down outranks how often they bet:
  // frequency can be padded with free checks, cards shown cannot. Shown
  // hands are too rare for a short horizon, so the showdown read is trusted
  // only while the hero's recent play does not point the other way: how
  // often they bet lately, or how many hands they enter. One exception: a
  // hero who is tight before the flop on both horizons and shows bluffs
  // after it has not changed gear, that is simply their game, and the shown
  // hands stand.
  const freqLean = lean(slow.postflopAggression, fast.postflopAggression, cfg.postflopAgg)
  const shown = s.shownStrong + s.shownWeak
  const shownWeakShare = shown >= cfg.minShownBets ? s.shownWeak / shown : null
  let betLean = freqLean
  if (shownWeakShare !== null) {
    const shownLean = leanFromBand(shownWeakShare, cfg.shownWeak)
    const recentBets = fast.postflopAggression === null ? 0 : leanFromBand(fast.postflopAggression, cfg.postflopAgg)
    const recentHands = fast.vpip === null ? 0 : leanFromBand(fast.vpip, vpipBand)
    const longHands = slow.vpip === null ? 0 : leanFromBand(slow.vpip, vpipBand)
    // Honest bets shown, and now playing many hands: always out of date.
    // Bluffs shown, and now playing few: out of date only if "few" is new
    // (the long horizon does not say tight as well).
    const handsDisagree = shownLean * recentHands < 0
    const alwaysTight = shownLean > 0 && recentHands < 0 && longHands < 0
    const stale = shownLean * recentBets < 0 || (handsDisagree && !alwaysTight)
    if (!stale) {
      betLean = clamp((1 - cfg.shownWeight) * freqLean + cfg.shownWeight * shownLean, -1, 1)
    } else {
      // The shown hands are out of date. What is left is how often the hero
      // bets, at its own weight. It may say "bets a lot" (the hero who
      // banked an honest image and now fires at everything must not keep
      // the credit); it may not say "honest" against shown bluffs.
      betLean = shownLean > 0 && freqLean < 0 ? 0 : clamp((1 - cfg.shownWeight) * freqLean, -1, 1)
    }
  }

  const jamRate = (jams: number | undefined, chances: number | undefined) =>
    (chances ?? 0) >= JAM_MIN_CHANCES ? (jams ?? 0) / chances! : null
  const openJamRate = jamRate(s.openJams, s.openJamChances)
  const reJamRate = jamRate(s.reJams, s.reJamChances)

  return { looseness, reraiseLean, betLean, stealLean, openJamRate, reJamRate, stealRate: slow.stealRate, vpip: slow.vpip, threeBetRate: slow.threeBetRate, postflopAggression: slow.postflopAggression, shownWeakShare }
}

/** Seats a steal is made from: the cutoff and the button. Not counted three-handed or fewer, where every seat is late. */
export function isStealSeat(position: string | undefined, players: number): boolean {
  if (players < 4) return false
  return position === 'CO' || position === 'BTN' || position === 'D' || position === 'D/BTN'
}

/**
 * The read as it applies to this hand. A hero who raises nearly every pot
 * folded to them in late position can still play few hands overall and read
 * "tight" (the probe's steal-fold hero was read tight on every hand and
 * was paid 1.6 bb/100 in extra folds). In a steal seat, the answer to the
 * hero's open (and only that: `openLooseness`) uses the steal rate:
 *
 *  - above the steal band, the steal read stands in if it is the looser;
 *  - between `stealNormal` and the band, a tight read fades out in
 *    proportion, so there is no step from "tight" to "loose" at one rate.
 */
export function styleForHand(r: HeroStyleRead, heroInStealSeat: boolean, cfg?: Pick<HeroStyleConfig, 'steal' | 'stealNormal'>): HeroStyleRead {
  if (!heroInStealSeat || r.stealRate === null) return r
  let open = r.looseness
  if (open < 0 && cfg && cfg.steal.loose > cfg.stealNormal) {
    open *= clamp((cfg.steal.loose - r.stealRate) / (cfg.steal.loose - cfg.stealNormal), 0, 1)
  }
  if (r.stealLean > 0 && r.stealLean > open) open = r.stealLean
  return open === r.looseness ? r : { ...r, openLooseness: open }
}

export interface HeroImage {
  /** One or two words for the badge. */
  label: string
  /** What the table has seen and what it does about it, one line per part of the read. */
  lines: string[]
}

const pct = (x: number | null) => (x === null ? '' : ` (${Math.round(x * 100)}%)`)

/** How the bots combine the parts of the read (strategy.heroStyle): what the words have to agree with. */
export interface ImageBlend {
  /** Facing a 3-bet: this share is the 3-bet read, the rest is hands played. */
  reraiseFromThreeBet: number
  /** Facing a bet: the bet read plus this much of hands played. */
  betFromLooseness: number
}

/**
 * The read in words, for the hero: how the table sees them and what the bots
 * do about it. Null while there is no read. It says only what the hero's own
 * play has shown, so it gives away nothing about the bots' cards.
 *
 * Each line states what the bots actually do. They act on blends (a bet is
 * judged on the bet read plus part of hands played; a 3-bet on the 3-bet
 * read plus part of hands played), so a line gives the net effect, and says
 * so when one part of the read is outweighed by another. `players` is the
 * number at the table: the steal read is only used with four or more.
 */
export function describeHeroImage(r: HeroStyleRead, blend: ImageBlend = { reraiseFromThreeBet: 0.6, betFromLooseness: 0.5 }, players = 8): HeroImage | null {
  const lines: string[] = []
  const few = r.looseness < 0
  const many = r.looseness > 0
  const net3 = blend.reraiseFromThreeBet * r.reraiseLean + (1 - blend.reraiseFromThreeBet) * r.looseness
  const netBet = clamp(r.betLean + blend.betFromLooseness * r.looseness, -1, 1)
  const steals = r.stealLean > 0 && players >= 4

  if (few) lines.push(`You play few hands${pct(r.vpip)}: your raises are called with fewer hands.`)
  if (many) lines.push(`You play a lot of hands${pct(r.vpip)}: your raises are called and re-raised with more.`)

  if (r.reraiseLean < 0) {
    lines.push(net3 < 0
      ? `You rarely 3-bet${pct(r.threeBetRate)}: your 3-bets are given credit.`
      : `You rarely 3-bet${pct(r.threeBetRate)}, but you play so many hands that your 3-bets get no extra credit.`)
  }
  if (r.reraiseLean > 0) {
    lines.push(net3 > 0
      ? `You 3-bet often${pct(r.threeBetRate)}: your 3-bets are continued against more.`
      : `You 3-bet often${pct(r.threeBetRate)}, but you play so few hands that your 3-bets are still given credit.`)
  }

  if (steals) lines.push(`You raise most pots folded to you in late position${pct(r.stealRate)}: those raises are defended against more${few ? ', whatever you do elsewhere' : ''}.`)

  // The bet read: from the hands shown when there are enough of them, else from how often the hero bets
  const fromShown = r.shownWeakShare !== null
  if (r.betLean < 0) {
    const what = fromShown ? 'Your bets have meant a hand' : `You rarely bet or raise after the flop${pct(r.postflopAggression)}`
    lines.push(netBet < 0
      ? `${what}: ${fromShown ? 'they are' : 'when you do, it is'} called less.`
      : `${what}, but you play so many hands that ${fromShown ? 'they are' : 'your bets are'} not called any less.`)
  } else if (r.betLean > 0) {
    const what = fromShown ? 'Your bets have often been light' : `You bet and raise a lot after the flop${pct(r.postflopAggression)}`
    lines.push(netBet > 0
      ? `${what}: ${fromShown ? 'they are' : 'your bets are'} called more.`
      : `${what}, but you play so few hands that ${fromShown ? 'they are' : 'your bets are'} not called any more.`)
  } else if (netBet < 0) {
    lines.push('Playing so few hands, your bets after the flop are called a little less too.')
  } else if (netBet > 0) {
    lines.push('Playing so many hands, your bets after the flop are called a little more too.')
  }
  if (lines.length === 0) return null
  const label = few ? (steals ? 'Tight, steals a lot' : 'Tight')
    : many ? 'Loose'
      : r.betLean < 0 ? (fromShown ? 'Honest bets' : 'Rare bets')
        : r.betLean > 0 ? (fromShown ? 'Light bets' : 'Bets a lot')
          : r.reraiseLean < 0 ? 'Rare 3-bets'
            : r.reraiseLean > 0 ? 'Frequent 3-bets' : 'Steals a lot'
  return { label, lines }
}
