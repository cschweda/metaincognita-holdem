/**
 * Bot decision engine — makes preflop and postflop betting decisions based on persona config.
 * Includes a tilt system that modifies bot behavior after consecutive losses or big pots lost.
 *
 * Each decision is probabilistic, driven by the bot's VPIP, PFR, aggression,
 * bluffFreq, and creativeFreq stats. Over many hands, a bot's observed
 * behavior should statistically match its config. The tilt system widens ranges
 * and boosts aggression proportionally to a per-bot tiltMultiplier.
 *
 * Card-aware mode: when holeCards/community are provided in the context,
 * decisions are weighted by actual hand strength (chen score preflop,
 * hand rank + draws postflop). A bot with VPIP 0.30 plays the TOP 30%
 * of hands, not a random 30%.
 */
import { chipUnitFor } from './sidePots'
import { lerpPoints, rangeBeating, SHOVE_RANGE } from './rangeEquity'
import type { HeroStyleRead } from './heroStyle'
import type { Card } from './cards'
import { chenScore, chenPlusScore, bestHand, detectDraws, type DrawInfo } from './handAnalysis'
import { handRankIndex, handPercentile, handCategory, holeCardsToNotation, type HandCategory } from './ranges'
import type { Rng } from './rng'
import type { TableReads } from './tableReads'
import { studiedAction } from './studiedPlay'
import config from '../../holdem.config'

// Strategy constants — single source of truth in holdem.config.ts (see the
// strategy block there for tuning rules; changes require a probe re-run)
const STRAT = config.strategy

export interface BotProfile {
  vpip: number        // 0.10–0.50 — probability of voluntarily entering a pot
  pfr: number         // 0.05–0.40 — probability of raising preflop (subset of vpip)
  aggression: number  // 0.30–2.00 — multiplier on bet/raise frequency postflop
  bluffFreq: number   // 0.03–0.30 — probability of betting/raising with nothing
  creativeFreq: number // 0.01–0.15 — probability of unorthodox plays
  threeBetFreq?: number // 0.03–0.25 — probability of 3-betting when facing an open
  fourBetFreq?: number  // 0.01–0.15 — probability of 4-betting when facing a 3-bet
  fiveBetFreq?: number  // 0.005–0.03 — probability of 5-betting when facing a 4-bet
  donkBetFreq?: number  // 0.00–0.25 — probability of leading into the preflop raiser (non-pro leak)
  limpFreq?: number     // 0–1 — chance to open-limp (vs fold) hands in the PFR–VPIP band first-in
  styleBias?: Partial<Record<HandCategory, number>> // percentile shift per hand category (negative = plays it wider)
  betSizeMult?: number  // sizing personality: <1 small-ball, >1 big-bet (default 1.0)
  overbetFreq?: number  // chance to overbet (1.2–1.5x pot) river value/bluffs (default 0.03)
}

/**
 * A configured bot persona — BotProfile plus the identity/meta fields the
 * holdem.config personas carry. holdem.config.ts annotates its personas
 * array with this type, so field-name typos fail typecheck instead of
 * silently reading as undefined.
 */
export interface Persona extends BotProfile {
  name: string
  tiltMultiplier?: number
  consistency?: number
  leak?: string
}

// ─── Hero Adaptation ──────────────────────────────────────────

export interface HeroProfile {
  vpip: number           // hero's observed VPIP (0–1)
  foldTo3Bet: number     // how often hero folds to 3-bets (0–1)
  foldToCbet: number     // how often hero folds to c-bets (0–1)
  cbetsFaced?: number    // sample behind foldToCbet; the read is ignored below 6
  aggression: number     // hero's observed aggression factor
  handsTracked: number   // total hands in the tracking window
  readStrength?: number  // 0..1 — how much of the adaptation this bot has earned (nemesis familiarity); absent = 1
  style?: HeroStyleRead  // how tight or loose the hero's betting and re-raising is (utils/heroStyle.ts)
  betSizingTell?: {      // detected bet-sizing pattern (after 8+ showdown hands)
    hasTell: boolean
    bigWithValue: boolean  // true = hero bets big with strong, small with bluffs
    strongAvgSizing: number
    weakAvgSizing: number
  }
}

// ─── Tilt System ───────────────────────────────────────────────

export interface TiltState {
  consecutiveLosses: number  // running count of losses in a row
  tilted: boolean            // currently in tilt
  severity: number           // 0 = none, 0.5 = mild, 1.0 = full
  handsRemaining: number     // hands until tilt decays to 0
}

export function createTiltState(): TiltState {
  return { consecutiveLosses: 0, tilted: false, severity: 0, handsRemaining: 0 }
}

/**
 * Call after each hand with the result. Updates tilt state.
 * `participated` = the bot voluntarily put chips in (or reached showdown).
 * Folding preflop is NOT a loss — it neither tilts nor calms a player.
 */
export function updateTilt(
  state: TiltState,
  won: boolean,
  lostBigPot: boolean,
  config: {
    consecutiveLosses: number
    bigLossThreshold: number
    mildTiltThreshold: number
    fullTiltThreshold: number
    decayHands: [number, number]
  },
  tiltMultiplier: number = 1.0,
  participated: boolean = true,
  rng: Rng = Math.random,
): void {
  if (!participated) return
  if (won) {
    state.consecutiveLosses = 0
    return
  }

  state.consecutiveLosses++

  // Tilt-prone bots (high multiplier) trigger faster
  // Phellmuth (2.5x) tilts after just 1-2 losses; Pvey (0.3x) needs 10+
  const effectiveThreshold = Math.max(1, Math.round(config.consecutiveLosses / tiltMultiplier))
  const shouldTilt =
    lostBigPot ||
    state.consecutiveLosses >= effectiveThreshold

  if (shouldTilt && !state.tilted) {
    state.tilted = true
    const [min, max] = config.decayHands
    state.handsRemaining = min + Math.floor(rng() * (max - min + 1))
  }

  // Scale severity
  if (state.tilted) {
    const effectiveFull = Math.max(1, Math.round(config.fullTiltThreshold / tiltMultiplier))
    const effectiveMild = Math.max(1, Math.round(config.mildTiltThreshold / tiltMultiplier))
    if (lostBigPot || state.consecutiveLosses >= effectiveFull) {
      state.severity = 1.0
    } else if (state.consecutiveLosses >= effectiveMild) {
      state.severity = 0.5
    }
    if (state.consecutiveLosses > effectiveFull) {
      state.handsRemaining = Math.max(state.handsRemaining, 3)
    }
  }
}

/**
 * Call at the start of each hand to decay tilt.
 */
export function decayTilt(state: TiltState): void {
  if (!state.tilted) return
  state.handsRemaining--
  if (state.handsRemaining <= 0) {
    state.tilted = false
    state.severity = 0
  }
}

/**
 * The tilt severity a bot actually PLAYS at, which is what `applyTilt` uses.
 *
 * `severity` alone is the raw trigger level: a big-pot loss pins it to 1.0 for
 * everyone, tiltMultiplier or not. Read on its own it says an untiltable
 * persona is on full tilt, which is what the table badge was showing — Ihil
 * Pvey (0.3) reading FULL TILT while playing at 0.3 tilt. Anything reporting
 * tilt to the player should use this instead.
 *
 * Not clamped to 1: tilt-prone personas are meant to exceed it (Phellmuth 2.5),
 * and `applyTilt` caps the individual stats it feeds rather than the scalar.
 */
export function effectiveTiltSeverity(tilt: TiltState, tiltMultiplier: number = 1.0): number {
  return tilt.tilted ? tilt.severity * tiltMultiplier : 0
}

/**
 * Returns a tilt-modified copy of the base profile. The original is not mutated.
 * tiltMultiplier scales how severely tilt affects this specific bot:
 *   - Phellmuth (2.5): massive tilt swings
 *   - Pvey (0.3): barely affected
 *   - Default (1.0): standard tilt
 */
export function applyTilt(
  base: BotProfile,
  tilt: TiltState,
  boosts: { aggressionBoost: number; vpipWiden: number; bluffBoost: number; pfrBoost: number },
  tiltMultiplier: number = 1.0,
): BotProfile {
  if (!tilt.tilted) return base
  const s = effectiveTiltSeverity(tilt, tiltMultiplier)
  // Cap tilt VPIP widening at +50% of base (a 20% player goes to 30% max, not 65%)
  // This prevents tilt-prone players like Phellmuth from becoming unrecognizable
  const maxVpip = Math.min(base.vpip * 1.5, 0.50)
  const maxPfr = Math.min(base.pfr * 1.5, 0.40)
  return {
    vpip: Math.min(base.vpip + boosts.vpipWiden * s, maxVpip),
    pfr: Math.min(base.pfr + boosts.pfrBoost * s, maxPfr),
    aggression: Math.min(base.aggression + boosts.aggressionBoost * s, 3.0),
    bluffFreq: Math.min(base.bluffFreq + boosts.bluffBoost * s, 0.50),
    creativeFreq: Math.min(base.creativeFreq + 0.03 * s, 0.25),
    threeBetFreq: base.threeBetFreq !== undefined ? Math.min(base.threeBetFreq + 0.04 * s, 0.35) : undefined,
    fourBetFreq: base.fourBetFreq !== undefined ? Math.min(base.fourBetFreq + 0.02 * s, 0.20) : undefined,
    fiveBetFreq: base.fiveBetFreq !== undefined ? Math.min(base.fiveBetFreq + 0.01 * s, 0.05) : undefined,
    donkBetFreq: base.donkBetFreq,
    limpFreq: base.limpFreq,
    styleBias: base.styleBias,
    betSizeMult: base.betSizeMult,
    overbetFreq: base.overbetFreq,
  }
}

/**
 * Generate a random off-strategy action — the "brain fart" play.
 * Real pro mistakes are wrong folds, loose calls, and mis-sized stabs —
 * not random escalation. Raises here are rare and small so a misplay
 * doesn't cascade into a fake raise war.
 */
function generateRandomAction(ctx: DecisionContext, strongMade: boolean = false): BotAction {
  const rng = ctx.rng ?? Math.random
  const r = rng()
  if (ctx.toCall === 0) {
    // Not facing a bet: check (80%) or a smallish stab (20%).
    // A checked monster is just a slowplay, so no special-casing needed here.
    if (r < 0.80) return { type: 'check' }
    const betSize = Math.round(ctx.pot * (0.3 + rng() * 0.2))
    return { type: 'raise', amount: Math.min(Math.max(betSize, ctx.bb), ctx.chips) }
  }
  // Facing a big bet (>10bb or >30% of stack), a brain fart is almost always
  // a wrong fold — nobody "accidentally" calls off 100bb with a random hand.
  // But nobody punts the nuts by accident either: a strong made hand (two pair+)
  // calls rather than folding, so a misplay is never a folded monster.
  if (ctx.toCall > ctx.bb * 10 || ctx.toCall > ctx.chips * 0.3) {
    if (strongMade) return { type: 'call' }
    return r < 0.92 ? { type: 'fold' } : { type: 'call' }
  }
  // Facing a normal bet: a strong made hand never folds (call, occasionally raise).
  if (strongMade) {
    if (r < 0.85) return { type: 'call' }
    return { type: 'raise', amount: Math.min(Math.round(ctx.currentBet * 1.5), ctx.chips + ctx.playerBet) }
  }
  // Weak/unknown hand: fold (45%), call (50%), min-raise-ish (5%)
  if (r < 0.45) return { type: 'fold' }
  if (r < 0.95) return { type: 'call' }
  const raiseSize = Math.round(ctx.currentBet * 1.5)
  return { type: 'raise', amount: Math.min(raiseSize, ctx.chips + ctx.playerBet) }
}

export interface DecisionContext {
  street: 'preflop' | 'flop' | 'turn' | 'river'
  toCall: number       // amount needed to call (0 = no bet facing)
  pot: number
  currentBet: number
  playerBet: number    // what this player has already put in this round
  chips: number        // player's remaining stack
  bb: number
  numActivePlayers: number
  raiseLevel?: number  // preflop escalation: 1=open, 2=3-bet, 3=4-bet, 4=5-bet (default 1)
  position?: string          // table position (UTG, MP, CO, BTN, SB, BB)
  holeCards?: [Card, Card]  // bot's hole cards (for card-aware decisions)
  community?: Card[]        // community cards (for card-aware postflop)
  rng?: Rng                 // injectable random source (default Math.random) — seeded in sims/tests
  // Street awareness — what this bot did on earlier streets
  wasPreflopRaiser?: boolean  // was this bot the last preflop aggressor?
  preflopCallers?: number     // how many players called preflop (multiway pot?)
  checkedThisStreet?: boolean // did this bot already check this street? (for check-raise detection)
  // Postflop: does this bot act last among the players still in the hand?
  // When absent, falls back to the seat label (button/cutoff = in position),
  // which is wrong whenever the label's owner is not actually last to act.
  inPosition?: boolean
  // Was the bet being faced made by the hero? Hero-specific reads (the
  // bet-sizing tell) apply only then. Absent = assume yes (legacy callers).
  facingHeroBet?: boolean
  streetHistory?: {           // this bot's action on each prior street
    flop?: 'bet' | 'call' | 'check' | 'raise' | 'fold'
    turn?: 'bet' | 'call' | 'check' | 'raise' | 'fold'
  }
  // Table Flow — dynamic adjustments based on recent results
  tableDynamics?: {
    dominantPlayerId?: number   // who is on a heater (most wins in window)
    dominantWinRate: number     // their win rate in the window (0-1)
    myRecentWinRate: number     // this bot's win rate in the window (0-1)
    avgStackDepth: number       // average stack in BB across the table
    handsInWindow: number       // how many hands are in the tracking window
  }
  // Table reads — public, table-wide (see utils/tableReads.ts)
  tableReads?: TableReads
  // Set by decideBotAction from the hero profile's style read, already
  // scaled by how well this bot knows the hero. Callers do not set it.
  heroStyle?: { looseness: number; reraiseLean: number; betLean: number; openLooseness: number; openJamRate?: number | null; reJamRate?: number | null }
  /** The bet faced is all-in: the bettor has nothing behind. Callers set it; absent means unknown. */
  facingAllIn?: boolean
  /** Players still to act after this one in the betting round. Absent means unknown. */
  toActBehind?: number
  /**
   * Share of the pot that players with chips left are still contesting (see
   * livePotShare): 1 with nobody all-in, 0 when every chip in the middle
   * can be won by an all-in player. Absent means unknown.
   */
  livePotShare?: number
  /**
   * Share of this bot's decisions made as the coach would make them (see
   * studiedPlay.ts). Set at the higher career stakes; absent or 0 elsewhere.
   */
  studiedShare?: number
  /** Players dealt in, for studied play (every hand is worth more at a short table). Absent means full. */
  tablePlayers?: number
}

export interface BotAction {
  type: 'fold' | 'check' | 'call' | 'raise'
  amount?: number      // total raise-to amount (only for raise)
}

/**
 * Make a bot decision based on persona config and game context.
 * Includes a small consistency check — inconsistent bots occasionally
 * make a random off-strategy play (fold when they should call, raise
 * with nothing, etc.). Fires rarely: 1-3% for disciplined pros,
 * up to 8-10% for loose cannons.
 */
export function decideBotAction(profile: BotProfile, ctx: DecisionContext, consistency?: number, heroProfile?: HeroProfile): BotAction {
  // Sizes are rounded to whole numbers throughout, which at a table whose
  // chips are quarters or halves rounded every bet to the dollar: a 2.5x
  // open at $0.25/$0.50 ($1.25) became a min-raise. So the decision is made
  // in chips and the amount turned back into dollars.
  const unit = chipUnitFor(ctx.bb)
  if (unit !== 1) {
    const inChips: DecisionContext = {
      ...ctx, toCall: ctx.toCall / unit, pot: ctx.pot / unit, currentBet: ctx.currentBet / unit,
      playerBet: ctx.playerBet / unit, chips: ctx.chips / unit, bb: ctx.bb / unit,
    }
    const a = decideInChips(profile, inChips, consistency, heroProfile)
    return a.amount !== undefined ? { ...a, amount: a.amount * unit } : a
  }
  return decideInChips(profile, ctx, consistency, heroProfile)
}

function decideInChips(profile: BotProfile, ctx: DecisionContext, consistency?: number, heroProfile?: HeroProfile): BotAction {
  // Information hygiene: callers may hold the full runout (dealt up-front),
  // but a bot may only see the board its street allows. Slice here, at the
  // single entry point, so no caller can leak future cards.
  if (ctx.community && ctx.community.length > 0) {
    const visible = ctx.street === 'flop' ? 3 : ctx.street === 'turn' ? 4 : ctx.street === 'river' ? 5 : 0
    if (ctx.community.length > visible) {
      ctx = { ...ctx, community: visible > 0 ? ctx.community.slice(0, visible) : undefined }
    }
  }

  // The bet a bot faces is the part of it the bot can call. A 100bb shove
  // into a 15bb stack is a 15bb decision at 15bb pot odds; read at face
  // value it was "a 100bb jam", continued against with 1% of hands, and a
  // hero who covered the table won 150+ bb/100 shoving any two cards. The
  // excess goes back to the bettor, so it is not in the pot to be won either.
  if (ctx.toCall > ctx.chips) {
    const excess = ctx.toCall - ctx.chips
    ctx = { ...ctx, toCall: ctx.chips, pot: Math.max(ctx.pot - excess, 0), currentBet: Math.max(ctx.currentBet - excess, 0) }
  }

  const rng = ctx.rng ?? Math.random
  const { street } = ctx

  // ─── Consistency check: occasional off-strategy play ─────
  if (consistency !== undefined && consistency < 1.0) {
    const missplayChance = 1.0 - consistency // e.g., 0.97 consistency = 3% chance
    if (rng() < missplayChance) {
      // A brain-fart must never fold a strong made hand (two pair+) — real pro
      // mistakes are wrong folds of marginal hands, loose calls, and mis-sized
      // stabs, not punting the nuts.
      // (nor aces or kings before the flop: a slip used to fold them to a
      // shove in 3 to 9% of such spots)
      const strongMade = !!(ctx.holeCards && ctx.community && ctx.community.length >= 3
        && postflopHandStrength(ctx.holeCards, ctx.community) >= 0.55)
        || !!(street === 'preflop' && ctx.holeCards && handRankIndex(ctx.holeCards) >= 0
          && handPercentile(ctx.holeCards) < STRAT.preflop.jamPremiumFloor)
      return generateRandomAction(ctx, strongMade)
    }
  }

  // ─── Apply hero adaptation if enough data ─────
  // readStrength (nemesis familiarity) scales the adaptation delta:
  // a stranger plays the hero straight, a regular plays the full exploit.
  const readStrength = heroProfile?.readStrength ?? 1
  let adaptedProfile = heroProfile && heroProfile.handsTracked >= 10 && readStrength > 0
    ? lerpProfiles(profile, applyHeroAdaptation(profile, heroProfile), readStrength)
    : profile

  // ─── Hero style: how tight or loose the hero's raises and bets are ─────
  // Applies only to a bet or raise the hero made (facingHeroBet), so it
  // never steers a pot the hero is not driving.
  const style = heroProfile?.style
  if (style && readStrength > 0 && ctx.facingHeroBet === true
    && (style.looseness !== 0 || style.reraiseLean !== 0 || style.betLean !== 0 || (style.openLooseness ?? 0) !== 0
      || (style.openJamRate ?? null) !== null || (style.reJamRate ?? null) !== null)) {
    ctx = { ...ctx, heroStyle: {
      looseness: style.looseness * readStrength,
      openLooseness: (style.openLooseness ?? style.looseness) * readStrength,
      reraiseLean: style.reraiseLean * readStrength,
      betLean: style.betLean * readStrength,
      // How often the hero shoves is a count, not a lean: it is not scaled
      openJamRate: style.openJamRate ?? null,
      reJamRate: style.reJamRate ?? null,
    } }
  }

  // ─── Table Flow: adjust for table dynamics ─────
  adaptedProfile = applyTableDynamics(adaptedProfile, ctx.tableDynamics)

  const rand = rng()

  // ─── Studied play: the coach's line for a share of decisions ─
  const studied = ctx.studiedShare && rng() < ctx.studiedShare ? studiedAction(ctx) : null

  // ─── Preflop ───────────────────────────────────────────────
  if (street === 'preflop') {
    return studied ?? decidePreflopAction(adaptedProfile, ctx, rand)
  }

  // ─── Postflop ──────────────────────────────────────────────
  const action = studied ?? decidePostflopAction(adaptedProfile, ctx, rand, heroProfile)
  // A dry side pot: a player is all-in and there is nothing, or next to
  // nothing, to win from the players who still have chips. A bluff there
  // wins no chips; it only folds out the hands that would have beaten the
  // all-in player, who then takes the main pot with any two cards. So a
  // bet needs a hand: a pair or better (a draw bets when called for value).
  if (action.type === 'raise' && ctx.toCall === 0 && ctx.livePotShare !== undefined
    && ctx.livePotShare < STRAT.postflop.dryPotShare && ctx.holeCards && ctx.community && ctx.community.length >= 3
    && postflopHandStrength(ctx.holeCards, ctx.community) < STRAT.postflop.dryPotBetStrength) {
    return { type: 'check' }
  }
  // No fold at a price the hand beats. A bet of one big blind into twenty
  // asks for 5% equity; the rules below are frequencies by hand class and
  // folded every unpaired hand to it, and a pair a quarter of the time
  // (betting 1bb wherever sound play checks made +19 bb/100). The same when
  // a raise is all-in for a few chips more. Only cheap prices: from
  // cheapPriceMax up the class rules stand as they are.
  if (action.type === 'fold' && ctx.toCall > 0 && ctx.holeCards && ctx.community && ctx.community.length >= 3) {
    const price = ctx.toCall / (ctx.pot + ctx.toCall)
    // With cards to come a hand needs less over the price than on the river,
    // where a call wins only at showdown; under cheapPriceFree nothing folds
    const factor = ctx.community.length < 5 ? STRAT.postflop.cheapPriceFactorDraw : STRAT.postflop.cheapPriceFactor
    if (price <= STRAT.postflop.cheapPriceFree || (price <= STRAT.postflop.cheapPriceMax
      && showdownEquityEstimate(ctx.holeCards, ctx.community) >= price * factor + STRAT.postflop.cheapPriceAdd)) {
      return { type: 'call' }
    }
  }
  return action
}

/**
 * A floor on a hand's equity against a bet, from its class alone: what it
 * wins often enough that a cheap enough price is a call. With cards to
 * come any two cards have outs; on the river an unpaired hand wins only
 * when it is the best high card against a bluff.
 */
function showdownEquityEstimate(holeCards: [Card, Card], community: Card[]): number {
  const strength = postflopHandStrength(holeCards, community)
  if (community.length < 5) return Math.max(0.18, strength)
  if (strength >= 0.10) return strength
  const hi = Math.max(holeCards[0].rank, holeCards[1].rank)
  return hi === 14 ? 0.14 : hi === 13 ? 0.08 : 0.03
}

/**
 * Share of the pot still contested by players with chips left. With an
 * all-in player in the hand, everything up to their stake from each player
 * is the main pot, which a bet cannot win; the rest is the side pot.
 */
export function livePotShare(players: readonly { folded: boolean; chips: number; totalInvested: number }[]): number {
  const allIn = players.filter(p => !p.folded && p.chips === 0 && p.totalInvested > 0)
  if (allIn.length === 0) return 1
  const cap = Math.min(...allIn.map(p => p.totalInvested))
  let pot = 0
  let main = 0
  for (const p of players) { pot += p.totalInvested; main += Math.min(p.totalInvested, cap) }
  return pot > 0 ? (pot - main) / pot : 1
}

/**
 * Adjust bot profile based on observed hero tendencies.
 * Returns a modified copy — original is not mutated.
 */
/** Lerp every numeric field from base toward full by t (nemesis familiarity). */
function lerpProfiles(base: BotProfile, full: BotProfile, t: number): BotProfile {
  if (t >= 1) return full
  if (t <= 0) return base
  const out: BotProfile = { ...full }
  for (const k of Object.keys(full) as (keyof BotProfile)[]) {
    const b = base[k]
    const f = full[k]
    if (typeof b === 'number' && typeof f === 'number') {
      ;(out as unknown as Record<string, unknown>)[k as string] = b + (f - b) * t
    }
  }
  return out
}

function applyHeroAdaptation(base: BotProfile, hero: HeroProfile): BotProfile {
  const adapted = { ...base }

  // Hero folds to 3-bets a lot → bot 3-bets more aggressively
  if (hero.foldTo3Bet > 0.60) {
    const boost = (hero.foldTo3Bet - 0.60) * 1.5 // up to ~0.6 boost at 100% fold rate
    if (adapted.threeBetFreq !== undefined) {
      adapted.threeBetFreq = Math.min(adapted.threeBetFreq * (1 + boost), 0.35)
    }
    if (adapted.fourBetFreq !== undefined) {
      adapted.fourBetFreq = Math.min(adapted.fourBetFreq * (1 + boost * 0.5), 0.20)
    }
  }

  // Hero is very loose (VPIP > 40%) → bot reduces bluffs, tightens value range
  if (hero.vpip > 0.40) {
    const tighten = (hero.vpip - 0.40) * 2.0 // up to ~0.2 factor at 50% vpip
    adapted.bluffFreq = adapted.bluffFreq * (1 - tighten * 0.5)
  }

  // Hero is passive (low aggression) → bot bluffs more
  if (hero.aggression < 0.5) {
    const boost = (0.5 - hero.aggression) * 0.5 // up to ~0.25 factor at 0 aggression
    adapted.bluffFreq = Math.min(adapted.bluffFreq * (1 + boost), 0.40)
  }

  return adapted
}

// ─── Table Flow: Table Dynamics ───────────────────────────────
/**
 * Adjusts bot profile based on table flow — the shifting momentum of the game.
 * Real players adapt when someone is running hot or the table shifts.
 *
 * - When a dominant player is on a heater: tighten up, trap more, bluff less
 * - When this bot is running cold: widen slightly to avoid being blinded out
 * - When this bot is running hot: tighten slightly (protect the lead)
 * - Deep stacks: play more speculative hands; short stacks: tighten up
 */
function applyTableDynamics(
  base: BotProfile,
  dynamics?: DecisionContext['tableDynamics'],
): BotProfile {
  if (!dynamics || dynamics.handsInWindow < 10) return base

  const adapted = { ...base }

  // Someone is dominating the table (win rate > 28% in recent window)
  if (dynamics.dominantWinRate > 0.28) {
    const dominance = (dynamics.dominantWinRate - 0.28) * 3 // 0–0.5 scale
    // Tighten value range and reduce bluffs vs the heater
    adapted.bluffFreq = adapted.bluffFreq * (1 - dominance * 0.4)
    // But increase aggression when we do play — trap and punish
    adapted.aggression = Math.min(adapted.aggression * (1 + dominance * 0.3), 2.5)
  }

  // This bot is running cold (win rate < 10% over window)
  if (dynamics.myRecentWinRate < 0.10 && dynamics.handsInWindow >= 15) {
    const coldness = (0.10 - dynamics.myRecentWinRate) * 5 // 0–0.5 scale
    // Widen slightly to stay active — real players loosen when card-dead
    adapted.vpip = Math.min(adapted.vpip * (1 + coldness * 0.15), 0.55)
    adapted.pfr = Math.min(adapted.pfr * (1 + coldness * 0.10), 0.45)
  }

  // This bot is running hot (win rate > 25%)
  if (dynamics.myRecentWinRate > 0.25) {
    const hotness = (dynamics.myRecentWinRate - 0.25) * 3 // 0–0.5 scale
    // Tighten slightly to protect the lead — real winners get cautious
    adapted.vpip = adapted.vpip * (1 - hotness * 0.10)
    adapted.bluffFreq = adapted.bluffFreq * (1 - hotness * 0.25)
  }

  return adapted
}

// ─── Card-Aware Helpers ───────────────────────────────────────

/**
 * Maps a chen score to an approximate hand percentile (0 = best, 1 = worst).
 * A percentile of 0.15 means this hand is in the top 15% of starting hands.
 */
function chenToPercentile(chen: number): number {
  // Maps chen score to the actual % of starting hands at or above this strength.
  // Calibrated empirically against all 1326 unique hold'em starting hands.
  if (chen >= 20) return 0.005  // AA (6 combos = 0.5%)
  if (chen >= 16) return 0.009  // KK
  if (chen >= 14) return 0.014  // QQ, AKs
  if (chen >= 12) return 0.021  // JJ, AQs, AKo
  if (chen >= 10) return 0.044  // TT, AJs+, KQs
  if (chen >= 8)  return 0.107  // 99, broadways
  if (chen >= 7)  return 0.178  // 88, suited connectors
  if (chen >= 6)  return 0.255  // 77, suited one-gappers
  if (chen >= 5)  return 0.433  // 66, suited connectors
  if (chen >= 4)  return 0.517  // 55, suited gappers
  if (chen >= 3)  return 0.671  // 44, low suited
  if (chen >= 2)  return 0.789  // 33, 22
  if (chen >= 1)  return 0.882  // low suited junk
  return 1.0                     // absolute garbage
}

/**
 * Returns a hand strength score 0-1 for postflop decisions.
 * 0 = nothing, 1 = monster. Includes draw equity.
 */
function postflopHandStrength(holeCards: [Card, Card], community: Card[], knownDraws?: DrawInfo[]): number {
  if (community.length < 3) return 0.5

  const result = bestHand(holeCards, community)
  if (!result) return 0

  // Base strength from hand rank (0-8 → 0-1)
  let strength = 0
  switch (result.rank) {
    case 0: strength = 0.08; break  // high card
    case 1: strength = 0.30; break  // one pair
    case 2: strength = 0.55; break  // two pair
    case 3: strength = 0.70; break  // trips
    case 4: strength = 0.80; break  // straight
    case 5: strength = 0.85; break  // flush
    case 6: strength = 0.92; break  // full house
    case 7: strength = 0.97; break  // quads
    case 8: strength = 1.00; break  // straight flush
  }

  // High card with overcards to the board — two overcards are much stronger than one
  // (Fix 7: AK on a low board has ~6 outs to top pair = ~24% equity, not just 12%)
  // Overcards are equity only while cards are still to come. On the river an
  // unpaired hand is air — which is exactly the hand that should be bluffing
  // rather than folding into every bet (Round 8 #2).
  if (result.rank === 0 && community.length < 5) {
    const boardMax = Math.max(...community.map(c => c.rank))
    const overcards = holeCards.filter(c => c.rank > boardMax).length
    if (overcards === 1) strength = 0.15
    if (overcards === 2) {
      // Two overcards with suited/connected have more equity (pair + backdoors)
      const suited = holeCards[0].suit === holeCards[1].suit
      strength = suited ? 0.25 : 0.22
    }
  }

  // A pair that sits entirely on the board is not our pair: we hold high
  // cards. (It used to score as "top pair" — 3-2 on K-K-7-4-9 called a
  // pot-size river bet half the time and never bluffed.)
  const pairOnBoard = result.rank === 1
    && community.filter(c => c.rank === result.score[1]).length >= 2
  if (pairOnBoard) {
    // With the pair shared by everyone, the best unpaired hands are the
    // bluff-catchers: ace-high down to ten-high still beat every bluff, and
    // a range has to defend with something. Below that it is air.
    const hi = Math.max(holeCards[0].rank, holeCards[1].rank)
    strength = hi === 14 ? 0.22 : hi === 13 ? 0.16 : hi === 12 ? 0.13 : hi === 11 ? 0.11 : hi === 10 ? 0.10 : 0.08
    if (community.length < 5) {
      const boardMax = Math.max(...community.map(c => c.rank))
      const overcards = holeCards.filter(c => c.rank > boardMax).length
      if (overcards === 1) strength = Math.max(strength, 0.15)
      if (overcards === 2) strength = holeCards[0].suit === holeCards[1].suit ? 0.25 : 0.22
    }
  }

  // Kicker-aware pair strength (Fix 4: top pair ace kicker vs top pair deuce kicker)
  if (result.rank === 1 && !pairOnBoard) {
    const boardRanks = community.map(c => c.rank)
    const boardMax = Math.max(...boardRanks)
    const pairRank = result.score[1]
    const holeRanks = holeCards.map(c => c.rank).sort((a, b) => b - a)

    // Determine kicker: the hole card that didn't make the pair
    let kickerRank = holeRanks[0]
    if (holeRanks[0] === pairRank && holeRanks[1] !== pairRank) kickerRank = holeRanks[1]
    else if (holeRanks[1] === pairRank && holeRanks[0] !== pairRank) kickerRank = holeRanks[0]

    if (pairRank >= boardMax) {
      // Top pair: 0.38 (deuce kicker) to 0.48 (ace kicker)
      const kickerBonus = (kickerRank - 2) / 12 * 0.10
      strength = 0.38 + kickerBonus
    } else if (pairRank >= boardMax - 2) {
      // Second/third pair: 0.28 to 0.35
      strength = 0.28 + (kickerRank - 2) / 12 * 0.07
    }
    // Otherwise stays at base one-pair = 0.30

    // Overpair bonus (pocket pair higher than all board cards)
    if (holeRanks[0] === holeRanks[1] && holeRanks[0] > boardMax) {
      strength = Math.max(strength, 0.48 + (holeRanks[0] - 10) / 4 * 0.05) // AA overpair ~0.53
    }
  }

  // ─── Board-relative discounts ─────────────────────────────
  // A hand is only as good as its improvement OVER the board. "Two pair" where
  // one pair sits on the board is really one pair; board trips are everyone's
  // trips; on the river, playing the board exactly is near-worthless.
  const boardCounts = new Map<number, number>()
  for (const bc of community) boardCounts.set(bc.rank, (boardCounts.get(bc.rank) ?? 0) + 1)
  const holeRankPair = holeCards.map(c => c.rank)
  const boardMaxRank = Math.max(...community.map(c => c.rank))

  if (result.rank === 2) { // two pair
    const pairHigh = result.score[1]!
    const pairLow = result.score[2]!
    const boardHasHigh = (boardCounts.get(pairHigh) ?? 0) >= 2
    const boardHasLow = (boardCounts.get(pairLow) ?? 0) >= 2
    if (boardHasHigh && boardHasLow) {
      strength = 0.15 // double-paired board — we play the board plus a kicker
    } else if (boardHasHigh || boardHasLow) {
      // One of "our" pairs is the board's: this is one pair on a paired board
      const ourPair = boardHasHigh ? pairLow : pairHigh
      if (holeRankPair[0] === holeRankPair[1] && holeRankPair[0]! > boardMaxRank) strength = 0.50 // overpair
      else if (ourPair >= boardMaxRank) strength = 0.46  // top pair equivalent
      else strength = 0.34                               // mid/bottom pair equivalent
    }
  }

  if (result.rank === 3) { // trips
    const tripRank = result.score[1]!
    if ((boardCounts.get(tripRank) ?? 0) >= 3) {
      // Board trips — our hand is a kicker, not a made monster
      const kick = Math.max(...holeRankPair) as number
      strength = 0.30 + (kick - 2) / 12 * 0.12
    }
  }

  if (community.length === 5) {
    // River: if our best five IS the board (no improvement), we have nothing
    const boardOnly = bestHand([], community)
    if (boardOnly && boardOnly.rank === result.rank) {
      let sameScore = true
      for (let i = 0; i < Math.min(result.score.length, boardOnly.score.length); i++) {
        if (result.score[i] !== boardOnly.score[i]) { sameScore = false; break }
      }
      if (sameScore) strength = Math.min(strength, 0.12)
    }
  }

  // Nut-awareness on paired boards: a flush or straight loses value when the
  // board is paired, because a full house (or better) is now possible. Without
  // this, a bot stacks off a non-nut flush into a likely boat on a paired board.
  if (result.rank === 4 || result.rank === 5) {
    const boardMaxCount = Math.max(...boardCounts.values())
    const boardPairs = [...boardCounts.values()].filter(c => c >= 2).length
    if (boardMaxCount >= 3 || boardPairs >= 2) {
      strength *= 0.62 // trips / two-pair board — a full house is very likely against us
    } else if (boardPairs === 1) {
      strength *= 0.82 // single paired board — proceed with caution, don't auto-commit
    }
  }

  // Four to a flush / four to a straight on the board: any one card of that
  // suit (or the one missing rank) beats two pair, trips and a set, and a
  // one-card flush is only as good as its card. Without this a set on
  // 7-8-9-T-2 with four clubs was a "monster" that never folded.
  const suitCounts = new Map<string, number>()
  for (const bc of community) suitCounts.set(bc.suit, (suitCounts.get(bc.suit) ?? 0) + 1)
  let flushSuit: string | null = null
  for (const [suit, n] of suitCounts) if (n >= 4) flushSuit = suit
  const boardUnique = [...new Set(community.map(c => c.rank))]
  if (boardUnique.includes(14)) boardUnique.push(1) // wheel
  let fourStraight = false
  for (let lo = 1; lo <= 10 && !fourStraight; lo++) {
    if (boardUnique.filter(r => r >= lo && r <= lo + 4).length >= 4) fourStraight = true
  }
  if (result.rank >= 2 && result.rank <= 4) {
    // two pair, trips/set or a straight under a four-flush board
    if (flushSuit) strength *= 0.55
    else if (fourStraight && result.rank <= 3) strength *= 0.70
  }
  if (result.rank === 5 && flushSuit) {
    // One-card flush: count the higher cards of the suit that are still out
    const ours = Math.max(0, ...holeCards.filter(c => c.suit === flushSuit).map(c => c.rank))
    const boardSuited = new Set(community.filter(c => c.suit === flushSuit).map(c => c.rank))
    let higherOut = 0
    for (let r = ours + 1; r <= 14; r++) if (!boardSuited.has(r)) higherOut++
    if (ours > 0) strength *= higherOut === 0 ? 1 : higherOut === 1 ? 0.90 : higherOut <= 3 ? 0.75 : 0.60
  }

  // Add draw equity with draw-type-specific blocker discounts
  // Flush draws: 9 outs, ~5% blocked on average → 0.95 discount
  // OESD: 8 outs, ~10% blocked → 0.90 discount
  // Gutshot: 4 outs, ~15-20% blocked → 0.82 discount (fewer outs = blockers matter more)
  const draws = knownDraws ?? detectDraws(holeCards, community, { strict: true })
  for (const draw of draws) {
    if (draw.type.includes('Flush draw')) strength = Math.max(strength, 0.33 * 0.95)
    if (draw.type.includes('Open-ended') || draw.type.includes('Double gutshot')) strength = Math.max(strength, 0.28 * 0.90)
    if (draw.type.includes('Gutshot')) strength = Math.max(strength, 0.18 * 0.82)
  }

  return strength
}

/** Pot-fraction bet size with persona sizing personality (betSizeMult) applied. */
function sizedBet(pot: number, baseFrac: number, profile: BotProfile, bb: number): number {
  return Math.max(Math.round(pot * baseFrac * (profile.betSizeMult ?? 1.0)), bb)
}

/**
 * Roll for a river overbet (1.2-1.5x pot) — the polarized big-bet line.
 * Overbettors (Dwan) use this for both value and bluffs. Returns size or null.
 */
function maybeOverbet(pot: number, profile: BotProfile, bb: number, rng: Rng = Math.random): number | null {
  const freq = (profile.overbetFreq ?? 0.03) * (profile.aggression >= 1.3 ? 1.5 : 1.0)
  if (rng() >= freq) return null
  return Math.max(Math.round(pot * (1.2 + rng() * 0.3)), bb)
}

/**
 * Thin value bet on the river with a strong-but-not-monster made hand
 * (top pair / overpair, strength ~0.42–0.55). Small sizing (~30–40% pot) that
 * gets called by worse and folds out nothing — the value the old logic left on
 * the table by check-calling every non-monster river. Returns size or null.
 */
function maybeThinValueRiver(
  pot: number,
  profile: BotProfile,
  bb: number,
  strength: number,
  isMultiway: boolean,
  isInPosition: boolean,
  tableMult: number = 1.0,   // station table: value-bet thinner
  rng: Rng = Math.random,
): number | null {
  if (strength < 0.42 || strength >= 0.55) return null
  // The table-read boost applies OUTSIDE the frequency cap — otherwise an
  // aggressive persona (whose uncapped base is already near/at 0.6) gets its
  // boost clipped away almost entirely (Fix wave 2026-09-03, item 1).
  const base =
    0.35
      * (isMultiway ? 0.5 : 1.0)   // multiway, someone has us beat more often
      * (isInPosition ? 1.15 : 0.9)
      * profile.aggression
  const freq = Math.min(base, 0.6) * tableMult
  if (rng() >= freq) return null
  return sizedBet(pot, 0.30 + rng() * 0.12, profile, bb)
}

/**
 * From pushFoldBB up to and including shortStackCeilingBB, a raise that
 * costs a large share of the stack has no fold-equity-preserving retreat:
 * raising to 40% of stack and folding to the shove is the worst of both.
 * Promote it to an all-in. Outside that closed band the raise stands as
 * sized. The pure push/fold branch below is a strict less-than on
 * pushFoldBB, so this band starts at pushFoldBB itself (inclusive) — the
 * two rules meet with no gap and no overlap at exactly pushFoldBB.
 */
function applyCommitRule(action: BotAction, ctx: DecisionContext): BotAction {
  if (action.type !== 'raise') return action
  const stackBB = ctx.chips / ctx.bb
  if (stackBB < STRAT.preflop.pushFoldBB || stackBB > STRAT.preflop.shortStackCeilingBB) return action
  const allIn = ctx.chips + ctx.playerBet
  const total = action.amount ?? 0
  if (total >= allIn) return action
  if (total - ctx.playerBet >= ctx.chips * STRAT.preflop.commitRatio) {
    return { type: 'raise', amount: allIn }
  }
  return action
}

/**
 * Postflop mirror of applyCommitRule. Postflop sizes are pot fractions
 * (`sizedBet`, `maybeOverbet`) that never looked at the stack, so a short stack
 * bet itself down to an unplayable stub — the line that had Ihil Pvey lead the
 * river for 88% of a 17bb stack and sit down behind $4. That leftover is
 * strictly dominated: it buys no more fold equity than a smaller bet and no
 * more than the shove would, and it cannot threaten anything afterwards.
 *
 * When the leftover is dust — small relative to the pot the bet creates AND
 * small outright — promote to all-in; otherwise leave the size alone, clamped
 * to the stack so no branch can return a bet the player cannot make. A stack
 * that can still fold or shove on a later street is not dust and is left
 * alone, so normal-depth play is untouched.
 */
function applyPostflopCommitRule(action: BotAction, ctx: DecisionContext): BotAction {
  if (action.type !== 'raise') return action
  const allIn = ctx.chips + ctx.playerBet
  const total = Math.min(action.amount ?? 0, allIn)
  const remaining = allIn - total
  if (remaining <= 0) return { type: 'raise', amount: allIn }
  const potAfter = ctx.pot + (total - ctx.playerBet)
  const isDust = remaining < potAfter * STRAT.postflop.commitLeftoverRatio
    && remaining <= STRAT.postflop.commitLeftoverBB * ctx.bb
  if (isDust) return { type: 'raise', amount: allIn }
  return total === action.amount ? action : { type: 'raise', amount: total }
}

/**
 * How far the hero's style scales a bot's continuing range against the
 * hero's raise: below 1 for a tight hero, above 1 for a loose one, 1 with no
 * read. Facing a 3-bet or more, the hero's 3-bet rate carries most of it.
 */
function heroStylePreflopScale(ctx: DecisionContext, raiseLevel: number): number {
  if (!ctx.heroStyle) return 1
  const HS = STRAT.heroStyle
  const lean = raiseLevel >= 2
    ? HS.reraiseFromThreeBet * ctx.heroStyle.reraiseLean + (1 - HS.reraiseFromThreeBet) * ctx.heroStyle.looseness
    : ctx.heroStyle.openLooseness
  const weight = raiseLevel >= 2
    ? (lean < 0 ? HS.preflopReraiseTight : HS.preflopReraiseLoose)
    : (lean < 0 ? HS.preflopOpenTight : HS.preflopOpenLoose)
  return 1 + weight * Math.max(-1, Math.min(1, lean))
}

/**
 * The share of hands that can call this shove at its price, against a range
 * of the given width. ctx.pot holds the bet faced, so the price is
 * toCall / (pot + toCall). More players in the hand, more margin: someone
 * behind can wake up with a hand, and a caller in front has one.
 */
function pricedJamCallRange(ctx: DecisionContext, width: number): number {
  if (width <= 0 || ctx.toCall <= 0) return 0
  const need = ctx.toCall / (ctx.pot + ctx.toCall) * 100
  const behind = ctx.toActBehind ?? Math.max(0, ctx.numActivePlayers - 2)
  const margin = STRAT.preflop.jamCallMargin + STRAT.preflop.jamCallMarginPerPlayer * behind
  // Players who have already matched the shove hold hands too: each one
  // takes about a third of the equity a hand has heads-up
  // (the pot less this player's own chips, in shoves: the blinds and a
  // raise that folded are dead money, not a caller)
  const matched = ctx.currentBet > 0 ? Math.max(1, Math.floor((ctx.pot - ctx.playerBet) / ctx.currentBet + 0.3)) : 1
  return rangeBeating((need + margin) / Math.pow(STRAT.preflop.jamCallPerOpponent, matched - 1), Math.min(1, width))
}

/**
 * How wide the hero has been seen to shove in this kind of spot, and how far
 * to trust it: nothing below jamReadFrom (a player who shoves aces and kings
 * is not to be called lighter), everything from jamReadFull.
 */
function heroJamRead(ctx: DecisionContext, raiseLevel: number): { width: number; weight: number } {
  const rate = raiseLevel >= 2 ? ctx.heroStyle?.reJamRate : ctx.heroStyle?.openJamRate
  if (rate === null || rate === undefined) return { width: 0, weight: 0 }
  const { jamReadFrom, jamReadFull } = STRAT.preflop
  return { width: rate, weight: Math.max(0, Math.min(1, (rate - jamReadFrom) / (jamReadFull - jamReadFrom))) }
}

/** What a stack that is all-in for this many big blinds is usually holding, as a share of hands: narrower than SHOVE_RANGE with no read, and narrower again past its end. */
const USUAL_DEEP_SHOVE = [[25, 0.09], [50, 0.05], [100, 0.025]] as const
function usualAllInWidth(sizeBB: number): number {
  return (sizeBB <= 25 ? lerpPoints(SHOVE_RANGE, sizeBB) : lerpPoints(USUAL_DEEP_SHOVE, sizeBB)) * STRAT.preflop.shortCallWidthShare
}

function decidePreflopAction(profile: BotProfile, ctx: DecisionContext, rand: number): BotAction {
  const action = decidePreflopCore(profile, ctx, rand)
  // No fold at a price the hand beats. The bet is all-in, so a call ends the
  // betting against that player: 2.5bb more into a pot of 9 against a 5bb
  // shove is a call with any two cards, and the ranges above folded most of
  // them (a 5bb hero among deep stacks made +40 bb/100 shoving everything).
  if (action.type === 'fold' && ctx.facingAllIn === true && ctx.toCall > 0 && ctx.holeCards && handRankIndex(ctx.holeCards) >= 0) {
    const read = heroJamRead(ctx, ctx.raiseLevel ?? 1)
    const width = Math.max(usualAllInWidth(ctx.currentBet / ctx.bb), read.weight * read.width)
    if (handPercentile(ctx.holeCards) < pricedJamCallRange(ctx, width)) return { type: 'call' }
  }
  return applyCommitRule(action, ctx)
}

function decidePreflopCore(profile: BotProfile, ctx: DecisionContext, rand: number): BotAction {
  const rng = ctx.rng ?? Math.random
  const { toCall, chips, bb, currentBet, playerBet } = ctx
  const raiseLevel = ctx.raiseLevel ?? 1
  const stackBB = chips / bb

  // ─── Short-stack push/fold mode ────────────────────────
  // Below pushFoldBB there is no room to play post-flop, so the whole game
  // is shove-or-fold. Between pushFoldBB and 25bb the normal branches run
  // and the commit rule (applyCommitRule) promotes committing raises to
  // all-ins. Position-aware: late position shoves wider.
  if (stackBB < STRAT.preflop.pushFoldBB && toCall > 0 && ctx.holeCards) {
    const handPct = handRankIndex(ctx.holeCards) >= 0
      ? handPercentile(ctx.holeCards)
      : chenToPercentile(chenPlusScore(ctx.holeCards, ctx.position ?? '', { vpip: profile.vpip, aggression: profile.aggression }))
    const latePos = ['BTN', 'D', 'D/BTN', 'CO', 'D/SB'].includes(ctx.position ?? '')
    // Desperate stacks (<10BB) shove widest
    const shoveThreshold = stackBB < 10
      ? (latePos ? 0.35 : 0.28)
      : (latePos ? 0.25 : 0.18)
    // Calling a shove is not the same decision as making one: you have no
    // fold equity, so the range must be tighter than the shoving range.
    const facingJam = toCall >= chips * STRAT.preflop.commitRatio
    const scale = toCall <= bb ? 1
      : facingJam ? STRAT.preflop.shortJamCallScale
      : STRAT.preflop.shortReJamScale
    // A short stack reads the hero's raise like any other bot does: a tight
    // hero's raise is called off lighter by nobody, a loose hero's by more
    let range = shoveThreshold * scale * heroStylePreflopScale(ctx, raiseLevel)
    // Facing a shove, the price decides too: 2bb more into a pot of 6 is a
    // call with nearly anything, and 12% of hands was the answer at any price
    if (facingJam && toCall > bb) {
      const read = heroJamRead(ctx, raiseLevel)
      const usual = lerpPoints(SHOVE_RANGE, toCall / bb) * STRAT.preflop.shortCallWidthShare
      range = Math.max(range, pricedJamCallRange(ctx, Math.max(usual, read.weight > 0 ? read.width : 0)))
    }
    if (handPct < range) {
      return { type: 'raise', amount: chips + playerBet } // all-in
    }
    return { type: 'fold' }
  }

  // ─── Effective ranges ──────────────────────────────────
  // Position is handled by Chen+ (which adjusts hand strength by seat).
  // Profile VPIP/PFR are used directly as the threshold.
  const effectiveVpip = profile.vpip
  const effectivePfr = profile.pfr

  // ─── Card-aware hand strength (uses Chen+ for position/style context) ──
  // Pre-computed range lookup: convert hole cards to percentile via the ranked 169-hand list
  // Position adjustment shifts the percentile (late position = hands rank higher)
  let handPct = rand
  let rawHandPct = rand // percentile without position shift/jitter — for equity-driven jam decisions
  if (ctx.holeCards) {
    const idx = handRankIndex(ctx.holeCards)
    if (idx >= 0) {
      // Combo-weighted percentile: "handPct < VPIP" plays VPIP% of dealt hands
      handPct = handPercentile(ctx.holeCards)
      rawHandPct = handPct
      // Position shift: late position makes hands more playable
      // D/SB = button in heads-up; table lives in config.strategy.posShift
      // The shift is for entering a pot — opening, and defending against an
      // open. Facing a 3-bet or more only part of it applies
      // (posShiftVsReraise): the button defends a 3-bet a little wider, but
      // does not turn J8s into a call of a 25bb one.
      const posScale = (ctx.raiseLevel ?? 1) >= 2 ? STRAT.posShiftVsReraise : 1
      handPct = Math.max(0, Math.min(1, handPct + (STRAT.posShift[ctx.position ?? ''] ?? 0) * posScale))
      // Per-persona range shape: Negreanu's suited connectors, Hellmuth's big cards
      if (profile.styleBias) {
        const bias = profile.styleBias[handCategory(holeCardsToNotation(ctx.holeCards))] ?? 0
        handPct = Math.max(0, Math.min(1, handPct + bias))
      }
      // Small jitter for variety (premium hands jitter less)
      const jitter = handPct < 0.10 ? 0.01 : handPct < 0.25 ? 0.03 : 0.05
      handPct = Math.max(0, Math.min(1, handPct + (rng() - 0.5) * jitter))
    } else {
      // Fallback to Chen+ for any edge case
      const chenMax = chenPlusScore(ctx.holeCards, ctx.position ?? '', { vpip: profile.vpip, aggression: profile.aggression })
      handPct = chenToPercentile(chenMax)
      rawHandPct = handPct
    }
  }

  // Hero style: facing the hero's raise, every continuing range is scaled by
  // what that raise means. A hero who plays one hand in eight raises a
  // stronger range than the ranges were built for, so they shrink; a hero who
  // plays every other hand gets them wider. Scaling the percentile scales
  // each range by the same factor, so a 4-bet range narrows in proportion
  // instead of vanishing. Facing a 3-bet or more, the hero's 3-bet rate
  // carries most of the read.
  if (toCall > 0) {
    const scale = heroStylePreflopScale(ctx, raiseLevel)
    if (scale !== 1) {
      handPct = Math.min(1, handPct / scale)
      rawHandPct = Math.min(1, rawHandPct / scale)
    }
  }

  if (toCall === 0) {
    // Modern poker: open-raise or fold. Limping is almost never correct.
    // Use VPIP as the opening range (not just PFR) — if you're playing the hand, raise it.
    // PFR/VPIP ratio should be ~0.80+ for TAGs, ~0.65+ for loose players.
    if (handPct < effectiveVpip) {
      const latePosOpen = ['BTN', 'D', 'D/BTN', 'D/SB', 'CO'].includes(ctx.position ?? '')
      const openMult = (latePosOpen ? 2.2 : 2.5) + (profile.aggression - 1) * 0.4
      const raiseSize = Math.round(bb * openMult * (profile.betSizeMult ?? 1.0))
      return { type: 'raise', amount: Math.min(raiseSize + playerBet, chips + playerBet) }
    }
    return { type: 'check' }
  }

  // Completing the SB or defending the BB — modern poker: raise-heavy defense
  // BB gets a discount so defends wider, but still 3-bets aggressively
  // SB should mostly 3-bet or fold (worst postflop position)
  if (toCall <= bb && raiseLevel <= 1) {
    const isBB = ctx.position === 'BB'
    const isSB = ctx.position === 'SB' || ctx.position === 'D/SB'

    // Non-blind first-in (or over limpers): modern raise-or-fold. The PFR–VPIP
    // gap only open-limps for personas with limpFreq (Hellmuth, loose-passives);
    // everyone else folds those hands rather than limping them.
    // First-in opens use a widened threshold (×1.6, capped at VPIP): overall
    // observed PFR averages first-in opens with the much rarer 3-bet spots,
    // so the open range must run wider than the headline PFR to realize it.
    // Narrow-gap TAGs cap at VPIP = pure raise-or-fold first-in.
    if (!isBB && !isSB) {
      const openRange = Math.min(effectivePfr * 1.6, effectiveVpip)
      if (handPct < openRange) {
        const raiseSize = Math.round(currentBet * (2.5 + (profile.aggression - 1) * 0.5) * (profile.betSizeMult ?? 1.0))
        return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
      }
      if (handPct < effectiveVpip && rng() < (profile.limpFreq ?? 0)) {
        return { type: 'call' } // open-limp / over-limp
      }
      // Creative open: a suited hand a little outside the range gets raised
      // anyway, at a rate set by creativeFreq. Suited only — the play is to
      // show up with an unexpected hand that can still make something.
      if (ctx.holeCards && ctx.holeCards[0].suit === ctx.holeCards[1].suit
        && handPct < openRange + STRAT.creative.openWindow
        && rng() < profile.creativeFreq * STRAT.creative.openMult) {
        const raiseSize = Math.round(currentBet * (2.5 + (profile.aggression - 1) * 0.5) * (profile.betSizeMult ?? 1.0))
        return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
      }
      return { type: 'fold' }
    }

    const isHeadsUp = ctx.numActivePlayers <= 2
    const defenseRange = isHeadsUp
      ? Math.min(effectiveVpip * 2.5, 0.85) // heads-up: defend ~85% of hands
      : isBB ? Math.min(effectiveVpip * 1.25, 0.70) : effectiveVpip

    // SB: 3-bet or fold strategy (very little flatting from worst position)
    // BB: 3-bet strong range, flat with discount hands
    const raiseThreshold = isSB
      ? defenseRange * 0.70   // SB raises 70% of defense range
      : defenseRange * 0.45   // BB raises 45% of defense range (has positional discount)

    if (handPct < defenseRange) {
      if (handPct < raiseThreshold) {
        const raiseSize = Math.round(currentBet * (2.5 + (profile.aggression - 1) * 0.5) * (profile.betSizeMult ?? 1.0))
        return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
      }
      return { type: 'call' }
    }
    return { type: 'fold' }
  }

  // ─── Facing a raise — value + bluff 3-bet split ─────────
  // Value 3-bets: card quality driven (handPct < threshold)
  // Bluff 3-bets: persona randomness driven (rng draw < threshold)

  // ─── Raise-size awareness (applies to all facing-raise levels) ──
  // A 2.5bb open and a 25bb jam are different worlds: defense ranges shrink
  // continuously with size, and jam-like raises get premium-only continues.
  const openSizeBB = currentBet / bb
  const sizePenalty = openSizeBB <= 3 ? 1.0 : Math.pow(3 / openSizeBB, STRAT.preflop.sizePenaltyExp)
  const jamLike = toCall >= chips * STRAT.preflop.jamToCallStackRatio || (raiseLevel <= 1 && toCall >= bb * STRAT.preflop.jamOpenBBThreshold)

  // HANDOFF POINT (Round 8 #4 review): below this gate, a facing-a-3-bet or
  // facing-a-4-bet re-raise gets the continuous pen3/pen4 penalty defined in
  // the raiseLevel===2/3 branches below; at and above it, control passes
  // entirely to jamContinueFloor/reraiseJamFloor just below, which decays
  // far more slowly with size. That makes the HANDOFF ITSELF a step
  // function: swept on a fine grid (not the sparse sizes any test samples),
  // continue rate falls from 10.71% to 2.83% between a 46bb and a 46.5bb
  // 3-bet (defender at 97.5bb after a 2.5bb open — crossover at exactly
  // currentBet = 2.5bb + jamToCallStackRatio*97.5bb = 46.375bb), and from
  // 3.664% to 2.975% between a 49.5bb and a 50bb 4-bet (defender at 91bb
  // after a 9bb 3-bet — crossover at 9bb + jamToCallStackRatio*91bb =
  // 49.95bb). The discontinuity is real and exactly where the algebra says
  // it is. Whether it's exploitable was measured, not assumed: composite
  // probe cell `reraise-cliff-bluff` (scripts/composite-probe.ts) re-raises
  // any two cards to just past this exact crossover — sized off the
  // opponent's own remaining stack, so it tracks the cliff at any
  // depth — and gives up on every later street. At 8 seeds x 30,000 hands,
  // 100bb: delta -242.1 bb/100 against baseline, nowhere near the +5 bound.
  // A sharper cliff is not automatically a bigger leak: any-two-cards
  // preflop aggression that folds cheaply postflop still pays the same
  // blind-and-raise tax this whole file's degenerate strategies pay
  // (open-jam, 3bet-jam), and that tax swamps the extra fold equity a
  // slightly-larger-than-needed re-raise buys here. Left as a known,
  // measured, non-exploitable discontinuity rather than "fixed" on
  // reasoning alone — the composite probe is what settles this, not the
  // static sweep (see this project's own tuning history for why).
  if (jamLike) {
    // Vs a jam the continue range is equity-driven (raw percentile) and
    // narrows with the jam SIZE: a 15-25bb shove gets called by ~top 4.5%
    // (TT+/AQs+/AKo — short stacks shove wide), but a 100bb open-jam
    // represents only premiums, so it gets called by ~KK+ (top ~1%).
    // Without this, a hero jamming only QQ+/AK prints money off TT/AQ calls.
    // Facing a RERAISE-jam (raiseLevel 2+, we're in a raised pot) the table
    // must collectively defend wide enough that any-two jamming loses, so the
    // shrink is floored there — but the floor itself must decay with jam size,
    // or it pays off premium-only reraise-jammers: a flat 0.85 floor called
    // 100bb 3-bet jams with top ~3.4% (TT/AQ) per player, ~20%+ of jams
    // table-wide, which is exactly the nit-value exploit. A 20-40bb reraise
    // jam still gets the full wide defense; at 100bb the floor works out to
    // ~top 2% (QQ+/AK), at several hundred bb effectively KK+.
    const jamBB = toCall / bb
    const sizeShrink = Math.min(1, Math.pow(20 / Math.max(jamBB, 15), STRAT.preflop.jamSizeShrinkExp))
    const reraiseJamFloor = STRAT.preflop.reraiseJamFloorBase * Math.sqrt(Math.min(1, 40 / Math.max(jamBB, 1)))
    const jamSizeFactor = raiseLevel >= 2 ? Math.max(sizeShrink, reraiseJamFloor) : sizeShrink
    let continueRange = Math.max(profile.fourBetFreq ?? 0.025, STRAT.preflop.jamContinueFloor) * jamSizeFactor
    // A 12-25bb shove is a much wider range than a 100bb one, and the table
    // has to call it wider or short stacks print money (Round 8 #3). This is
    // keyed on jam SIZE, not raiseLevel, deliberately covering both an open
    // shove (raiseLevel<=1) and a shove over someone else's raise
    // (raiseLevel>=2): before this task, 12-25bb opens were themselves
    // shove-or-fold, so "someone opened small at a short stack" could not
    // happen and the raiseLevel>=2 branch above never had to defend it. Once
    // opens go back to normal sizing in that band, that branch's
    // fourBetFreq-sized floor (~3-4% continue, meant for deep-stacked
    // reraise-jams) is far too tight for it: measured, gating this widening
    // to raiseLevel<=1 only left open-jam and 3bet-jam both above +40bb/100
    // at 25bb — any-two-cards shoving over a short stack's tiny open printed
    // money because the field folded ~96% of the time. Widening regardless
    // of raiseLevel fixes both.
    if (jamBB < STRAT.preflop.shortStackCeilingBB) {
      const t = Math.max(0, Math.min(
        (STRAT.preflop.shortStackCeilingBB - jamBB) / (STRAT.preflop.shortStackCeilingBB - STRAT.preflop.pushFoldBB), 1))
      const shortRange = STRAT.preflop.shortJamCallFloor
        + (STRAT.preflop.shortJamCallCeil - STRAT.preflop.shortJamCallFloor) * t
      continueRange = Math.max(continueRange, shortRange)
    }
    // However deep the jam, kings and aces continue: the shrink above took
    // the range below KK at 100bb (aces only), which no jamming range justifies.
    continueRange = Math.max(continueRange, STRAT.preflop.jamPremiumFloor)
    // A hero seen shoving often is called at the price of the range that
    // shoves that often, whatever the size (Round 15: any-two shoving beat
    // every fixed range short-handed and at 30bb)
    const jamRead = heroJamRead(ctx, raiseLevel)
    if (jamRead.weight > 0) {
      continueRange = Math.max(continueRange, jamRead.weight * pricedJamCallRange(ctx, jamRead.width))
    }
    if (rawHandPct < continueRange * STRAT.preflop.jamRaisePortion && chips > toCall) {
      return { type: 'raise', amount: chips + playerBet }
    }
    if (rawHandPct < continueRange) return { type: 'call' }
    return { type: 'fold' }
  }

  if (raiseLevel <= 1) {
    // Modern preflop defense: 3-bet or fold is dominant strategy, cold-calling is rare.
    // 3-bet range = value (premiums) + bluffs (suited connectors, suited aces).
    // Cold-call range is very narrow — only in position with hands too weak to 3-bet but too strong to fold.
    const reraiseFreq = profile.threeBetFreq ?? (profile.pfr * 0.45 * profile.aggression)
    const valueFreq = reraiseFreq * 0.55 * Math.sqrt(sizePenalty)   // top hands by card quality
    const bluffRate = (reraiseFreq * 0.45) / Math.max(effectiveVpip, 0.15) * Math.pow(sizePenalty, STRAT.preflop.bluffSizePenaltyExp)

    const ipPositions = ['BTN', 'D', 'D/BTN', 'D/SB', 'CO']
    const inPosition = ipPositions.includes(ctx.position ?? '')
    const isHeadsUp = ctx.numActivePlayers <= 2

    // Cold-call range vs a raise is much narrower than VPIP. The persona's
    // VPIP-PFR gap IS its calling range: wide-gap players (stations, loose
    // gamblers) flat far more of their range than narrow-gap raise-or-fold
    // TAGs. IP defends wider than OOP. Heads-up defends widest.
    const gapRatio = Math.max(0, (effectiveVpip - effectivePfr) / Math.max(effectiveVpip, 0.01))
    // Very loose players (VPIP > 30%) call wider still — by definition
    const looseBonus = Math.max(0, effectiveVpip - 0.30) * 1.5
    const ipFlat = 0.40 + gapRatio * 0.55 + looseBonus
    const flatCallFreq = (isHeadsUp
      ? Math.min(effectiveVpip * 1.5, 0.65)     // heads-up: wide defense
      : inPosition
        ? effectiveVpip * ipFlat                  // IP cold-call
        : effectiveVpip * ipFlat * 0.65           // OOP cold-call
    ) * sizePenalty

    // The BB already has 1bb in the pot: against a small open it is getting
    // a price no other seat gets, and the flat range should reflect that.
    // Heads-up is excluded on purpose: that branch above is already
    // calibrated wide by design (min(vpip*1.5, 0.65)), and this boost is
    // sized for the much narrower multiway OOP branch. Stacking it on top
    // of the heads-up formula too pushed the threshold past 1 and made
    // folding unreachable — measured directly (Loose Lucy, Bean-Robert
    // Jellande and Wild Wendy folded 0% of hands heads-up before this
    // exclusion) — and since numActivePlayers counts unfolded players, "BB
    // facing an open with no callers" (this task's own motivating scenario)
    // IS the heads-up branch at any table size, not a corner case.
    const bbDefenseMult = ctx.position === 'BB' && !isHeadsUp
      ? openSizeBB <= STRAT.preflop.bbDefenseFullBB
        ? STRAT.preflop.bbDefenseBoost
        : openSizeBB >= STRAT.preflop.bbDefenseFadeBB
          ? 1
          : 1 + (STRAT.preflop.bbDefenseBoost - 1)
            * (STRAT.preflop.bbDefenseFadeBB - openSizeBB)
            / (STRAT.preflop.bbDefenseFadeBB - STRAT.preflop.bbDefenseFullBB)
      : 1

    // Multiway/squeeze discount: with callers already between the opener and us,
    // value tightens and bluff 3-bets shrink fast (squeezes are rarer than 3-bets)
    const playersIn = Math.max(ctx.preflopCallers ?? 0, 0)
    let squeezeMod = playersIn >= 1 ? Math.pow(0.6, playersIn) : 1.0
    // Full-ring discount: configured 3-bet freqs are 6-max numbers; with more
    // players behind, real 3-bets shrink (more risk of running into a hand)
    if (ctx.numActivePlayers > 5) squeezeMod *= Math.max(5 / ctx.numActivePlayers, 0.6)

    // Position-based 3-bet sizing — IP 3.0x, OOP 3.5x (matches real poker sizing)
    const threeBetMult = inPosition ? 3.0 : 3.5

    // Value 3-bet with premium hands — RAW percentile (hand quality is not
    // position-shifted; the positional component lives in the bluff portion)
    if (rawHandPct < valueFreq * Math.sqrt(squeezeMod) && chips > currentBet * 3) {
      const raiseSize = Math.round(currentBet * (threeBetMult + (profile.aggression - 1) * 0.3) * (profile.betSizeMult ?? 1.0))
      return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
    }
    // Bluff 3-bet — persona-driven random, needs a playable hand
    if (handPct < effectiveVpip && rng() < bluffRate * squeezeMod && chips > currentBet * 3) {
      const raiseSize = Math.round(currentBet * (threeBetMult + (profile.aggression - 1) * 0.3) * (profile.betSizeMult ?? 1.0))
      return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
    }
    // Belt and braces: even with the heads-up exclusion above, cap the
    // boosted threshold strictly below 1 so no future combination of
    // constants (a bigger boost, a looser persona, a wider base formula)
    // can ever make folding unreachable here.
    if (handPct < Math.min(flatCallFreq * bbDefenseMult, STRAT.preflop.bbDefenseCeiling)) {
      return { type: 'call' }
    }
    // A small raise and one caller: the price is worth it for the better
    // hands the flat range above leaves out, and only for those
    if (ctx.position === 'BB' && ctx.numActivePlayers === 3 && (ctx.preflopCallers ?? 0) === 1 && openSizeBB <= STRAT.preflop.bbDefenseFullBB
      && rawHandPct < Math.min(STRAT.preflop.bbOneCallerDefend, effectiveVpip * 1.5)) {
      return { type: 'call' }
    }
    return { type: 'fold' }
  }

  if (raiseLevel === 2) {
    // Size penalty: a 9bb 3-bet and a 40bb 3-bet are different decisions.
    const ref3 = Math.max(STRAT.preflop.threeBetRefBB * bb, STRAT.preflop.threeBetRefMult * playerBet)
    const pen3 = currentBet <= ref3 ? 1 : Math.pow(ref3 / currentBet, STRAT.preflop.reraiseSizePenaltyExp)
    const reraiseFreq = profile.fourBetFreq ?? (profile.pfr * 0.15 * profile.aggression)
    const valueFreq = reraiseFreq * 0.6 * Math.sqrt(pen3)
    const bluffRate4 = (reraiseFreq * 0.4) / Math.max(effectiveVpip, 0.15) * Math.pow(pen3, STRAT.preflop.bluffSizePenaltyExp)
    // Facing 3-bet: tighter defense but still wide by modern standards
    const flatCallFreq4 = effectiveVpip * 0.45 * pen3

    // 4-bet value is raw hand quality, not position-shifted
    if (rawHandPct < valueFreq && chips > currentBet * 2.5) {
      const raiseSize = Math.round(currentBet * 2.5)
      return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
    }
    if (handPct < effectiveVpip && rng() < bluffRate4 && chips > currentBet * 2.5) {
      const raiseSize = Math.round(currentBet * 2.5)
      return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
    }
    if (handPct < flatCallFreq4) {
      return { type: 'call' }
    }
    return { type: 'fold' }
  }

  if (raiseLevel === 3) {
    // Facing 4-bet: pure hand value territory — raw percentile, no position shift
    const ref4 = Math.max(STRAT.preflop.fourBetRefBB * bb, STRAT.preflop.fourBetRefMult * playerBet)
    const pen4 = currentBet <= ref4 ? 1 : Math.pow(ref4 / currentBet, STRAT.preflop.reraiseSizePenaltyExp)
    const reraiseFreq = profile.fiveBetFreq ?? 0.01
    const flatCallFreq5 = effectiveVpip * 0.20 * pen4

    if (rawHandPct < reraiseFreq) {
      return { type: 'raise', amount: chips + playerBet }
    }
    if (rawHandPct < reraiseFreq + flatCallFreq5) {
      return { type: 'call' }
    }
    return { type: 'fold' }
  }

  // Facing 5-bet+
  if (rawHandPct < 0.01) return { type: 'call' }
  return { type: 'fold' }
}

// ─── Board Texture Analysis ──────────────────────────────────

interface BoardTexture {
  highCard: number         // highest board card rank (2-14)
  isAceHigh: boolean       // board has an ace
  isBroadwayHeavy: boolean // 2+ cards >= Jack
  isLow: boolean           // all cards <= 9
  isDry: boolean           // no flush/straight draws, unpaired
  isWet: boolean           // flush draw + straight draw possible
  isPaired: boolean        // board has a pair
  isMonotone: boolean      // 3+ cards same suit
  hasTwoTone: boolean      // exactly 2 cards of one suit (flush draw possible)
  connectedness: number    // 0-1: how connected the board is (straight draw density)
  suitedness: number       // max cards of one suit / total cards
}

function analyzeBoardTexture(community: Card[]): BoardTexture {
  if (community.length < 3) {
    return { highCard: 0, isAceHigh: false, isBroadwayHeavy: false, isLow: true, isDry: true, isWet: false, isPaired: false, isMonotone: false, hasTwoTone: false, connectedness: 0, suitedness: 0 }
  }

  const ranks = community.map(c => c.rank).sort((a, b) => b - a)
  const highCard = ranks[0]
  const isAceHigh = highCard === 14
  const broadwayCount = ranks.filter(r => r >= 11).length
  const isBroadwayHeavy = broadwayCount >= 2
  const isLow = highCard <= 9

  // Paired board
  const rankCounts = new Map<number, number>()
  for (const r of ranks) rankCounts.set(r, (rankCounts.get(r) ?? 0) + 1)
  const isPaired = [...rankCounts.values()].some(c => c >= 2)

  // Suit analysis
  const suitCounts = new Map<string, number>()
  for (const c of community) suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1)
  const maxSuit = Math.max(...suitCounts.values())
  const isMonotone = maxSuit >= 3
  const hasTwoTone = maxSuit === 2
  const suitedness = maxSuit / community.length

  // Connectedness: count how many 2-card gaps <= 2 exist
  const uniqueRanks = [...new Set(ranks)].sort((a, b) => a - b)
  let connectedPairs = 0
  let totalPairs = 0
  for (let i = 0; i < uniqueRanks.length; i++) {
    for (let j = i + 1; j < uniqueRanks.length; j++) {
      totalPairs++
      if (uniqueRanks[j] - uniqueRanks[i] <= 3) connectedPairs++
    }
  }
  const connectedness = totalPairs > 0 ? connectedPairs / totalPairs : 0

  const isDry = !isMonotone && !hasTwoTone && connectedness < 0.4 && !isPaired
  const isWet = (isMonotone || hasTwoTone) && connectedness >= 0.4

  return { highCard, isAceHigh, isBroadwayHeavy, isLow, isDry, isWet, isPaired, isMonotone, hasTwoTone, connectedness, suitedness }
}

/**
 * Estimate range advantage based on board texture and preflop action.
 * Returns a multiplier: >1 = we have range advantage, <1 = opponent does.
 * The preflop raiser's range is weighted toward big cards and premium pairs.
 * The caller's range is weighted toward suited connectors and small pairs.
 */
function rangeAdvantage(board: BoardTexture, isPreflopRaiser: boolean): number {
  let advantage = 1.0

  if (isPreflopRaiser) {
    // Raiser has more big cards → advantage on high/broadway boards
    if (board.isAceHigh) advantage += 0.20
    if (board.isBroadwayHeavy) advantage += 0.15
    // Disadvantage on low connected boards (caller has more suited connectors)
    if (board.isLow && board.connectedness > 0.5) advantage -= 0.15
  } else {
    // Caller has more speculative hands → advantage on low/connected/suited boards
    if (board.isLow) advantage += 0.10
    if (board.connectedness > 0.5) advantage += 0.10
    if (board.isMonotone) advantage += 0.10
    // Disadvantage on ace-high dry boards
    if (board.isAceHigh && board.isDry) advantage -= 0.20
  }

  return advantage
}

function decidePostflopAction(profile: BotProfile, ctx: DecisionContext, rand: number, heroProfile?: HeroProfile): BotAction {
  return applyPostflopCommitRule(decidePostflopCore(profile, ctx, rand, heroProfile), ctx)
}

function decidePostflopCore(profile: BotProfile, ctx: DecisionContext, _rand: number, heroProfile?: HeroProfile): BotAction {
  const rng = ctx.rng ?? Math.random
  const { toCall, pot, chips, bb, currentBet, playerBet, numActivePlayers } = ctx

  // ─── Card-aware hand strength ──────────────────────────
  // When no cards provided (backward compat / tests), use pure probabilistic mode
  const cardAware = !!(ctx.holeCards && ctx.community && ctx.community.length >= 3)
  // Detect draws once — postflopHandStrength and the decision logic below
  // share the same scan (it used to run twice per decision)
  // A "draw" on the river has no cards left to come — a busted flush draw is
  // air, and treating it as a made hand kept it out of the bluffing bucket
  // and made it call rivers it should fold (Round 8 #2).
  const decisionDraws: DrawInfo[] = cardAware && ctx.street !== 'river'
    ? detectDraws(ctx.holeCards!, ctx.community!, { strict: true }) // only draws a hole card takes part in
    : []
  const strength = cardAware
    ? postflopHandStrength(ctx.holeCards!, ctx.community!, decisionDraws)
    : -1 // sentinel: use old probabilistic logic

  // ─── Board texture analysis ───────────────────────────
  const board = cardAware ? analyzeBoardTexture(ctx.community!) : null
  const rangeAdv = board ? rangeAdvantage(board, ctx.wasPreflopRaiser ?? false) : 1.0

  // ─── Table reads (public signals; see utils/tableReads.ts) ─────
  const TR = STRAT.tableReads
  const stationTable = !!(ctx.tableReads?.passive && ctx.tableReads?.showdownHeavy)
  const thinValueMult = stationTable ? TR.thinValueBoost : 1.0
  const riverBluffMult = stationTable ? TR.riverBluffPenalty : 1.0

  // ─── Probabilistic fallback (no cards provided) ─────
  if (!cardAware) {
    if (toCall === 0) {
      if (rng() < profile.bluffFreq) {
        const bluffSize = sizedBet(pot, 0.33 + rng() * 0.22, profile, bb)
        return { type: 'raise', amount: bluffSize + playerBet }
      }
      if (rng() < 0.22 * profile.aggression) {
        const betSize = Math.round(pot * (0.45 + profile.aggression * 0.2 + rng() * 0.15))
        return { type: 'raise', amount: Math.max(betSize, bb) + playerBet }
      }
      return { type: 'check' }
    }
    const potOddsFb = toCall / (pot + toCall)
    if (rng() < profile.bluffFreq * 0.5 * profile.aggression && chips > currentBet * 2) {
      const rs = Math.round(currentBet * (2.2 + rng() * 0.8))
      return { type: 'raise', amount: Math.min(rs, chips + playerBet) }
    }
    if (toCall / Math.max(pot, 1) > 0.75 && rng() > profile.vpip * 1.5) return { type: 'fold' }
    if (rng() < 0.10 * profile.aggression && chips > currentBet * 2.5) {
      const rs = Math.round(currentBet * (2.0 + profile.aggression * 0.5))
      return { type: 'raise', amount: Math.min(rs, chips + playerBet) }
    }
    if (rng() < profile.vpip * 1.3 * (1 - potOddsFb)) return { type: 'call' }
    return { type: 'fold' }
  }

  // ─── Card-aware postflop logic with street awareness ──

  // Position awareness — acting last is the biggest postflop advantage
  // — and it is about who is left, not the seat label: a cutoff with the
  // button still in the hand is out of position, a big blind heads-up against
  // the small blind is in position. Callers that know pass ctx.inPosition.
  const ipPositionsPost = ['BTN', 'D', 'D/BTN', 'D/SB', 'CO']
  const isInPosition = ctx.inPosition ?? ipPositionsPost.includes(ctx.position ?? '')
  // IP multiplier: bet/raise more in position, check/call more OOP
  const ipAggBoost = isInPosition ? 1.25 : 0.85

  // SPR (stack-to-pot ratio) — affects commitment decisions
  // Measured against the pot BEFORE the bet being faced. Counting that bet as
  // pot made every big overbet look like commitment (a 10x-pot shove gave an
  // "SPR" under 1), so the stronger the overbet, the more surely it was called.
  const effectiveStack = chips + playerBet
  const potBeforeBet = Math.max(pot - Math.max(toCall, 0), 0)
  const spr = potBeforeBet > 0 ? effectiveStack / potBeforeBet : 10
  const isShallowSPR = spr < 4   // committed — play straightforward, bet/fold
  const isDeepSPR = spr > 12     // deep — be cautious committing, more positional play

  // Explicit draw detection (not inferred from strength ranges — fixes bucket overlap)
  const draws: DrawInfo[] = decisionDraws
  const hasFlushOrStraightDraw = draws.some(d =>
    d.type.includes('Flush') || d.type.includes('straight'))

  // Made hand classification — draws and made hands are independent axes
  const hasMonster = strength >= STRAT.postflop.monsterStrength
  const hasStrongHand = strength >= STRAT.postflop.strongStrength
  // A draw is a DRAWING hand (flush/straight draw) that isn't already strong
  const hasDraw = hasFlushOrStraightDraw && !hasStrongHand
  // Weak made hands: bottom pair, weak kicker, etc. — NOT draws
  const hasWeakMade = !hasFlushOrStraightDraw && strength >= STRAT.postflop.weakMadeStrength && strength < STRAT.postflop.strongStrength
  // Nothing: no made hand AND no draw
  const hasNothing = strength < STRAT.postflop.weakMadeStrength && !hasFlushOrStraightDraw

  // Street awareness context
  const isPreflopRaiser = ctx.wasPreflopRaiser ?? false
  const isMultiway = (ctx.preflopCallers ?? 1) >= 2
  const betOnFlop = ctx.streetHistory?.flop === 'bet' || ctx.streetHistory?.flop === 'raise'
  const calledOnFlop = ctx.streetHistory?.flop === 'call'
  const betOnTurn = ctx.streetHistory?.turn === 'bet' || ctx.streetHistory?.turn === 'raise'

  // Opponent reads — if opponents are passive, bluff more; if aggressive, tighten up

  if (toCall === 0) {
    // ─── Not facing a bet ──────────────────────────────

    // Creative slow-play: trips or better on a board that is not wet, with
    // cards still to come, is sometimes checked to let a worse hand catch up
    // or bluff — at a rate set by creativeFreq. Never on a wet board, where a
    // free card costs more than the trap earns.
    if (strength >= STRAT.creative.slowplayMinStrength && ctx.street !== 'river' && !board?.isWet
      && rng() < profile.creativeFreq * STRAT.creative.slowplayMult) {
      return { type: 'check' }
    }

    // C-bet: preflop raiser should bet the flop most of the time
    // Board texture matters: bet more on dry ace-high boards (range advantage),
    // less on wet low boards (opponent has more sets/straights/flushes)
    if (isPreflopRaiser && ctx.street === 'flop') {
      // Hero read: a hero who folds to c-bets gets bluffed more, one who
      // never folds gets bluffed less. Needs a real sample, and is scaled by
      // how well this bot knows the hero (readStrength).
      let cbetBluffExploit = 1.0
      if (heroProfile && (heroProfile.cbetsFaced ?? 0) >= STRAT.heroRead.minCbetsFaced) {
        const lean = (heroProfile.foldToCbet - 0.5) * STRAT.heroRead.cbetBluffSlope * (heroProfile.readStrength ?? 1)
        cbetBluffExploit = Math.max(STRAT.heroRead.cbetBluffMin, Math.min(1 + lean, STRAT.heroRead.cbetBluffMax))
      }
      const textureMod = board
        ? (board.isDry ? 1.15 : 1.0)         // dry boards = bet more (fewer draws to give free cards)
          * (board.isAceHigh ? 1.15 : 1.0)    // ace-high = raiser range advantage
          * (board.isWet ? 0.80 : 1.0)         // wet boards = check more (opponent can have draws/sets)
          * (board.isLow ? 0.90 : 1.0)         // low boards = less raiser range advantage
          * rangeAdv
        : 1.0
      // Scale c-bet by board texture, opponent count, and SPR
      const opponentCount = Math.max(numActivePlayers - 1, 1)
      // Multiway discount: inverse to hand strength (monsters discount less, bluffs discount more)
      const baseMultiDiscount = opponentCount <= 1 ? 1.0 : opponentCount === 2 ? 0.65 : 0.40
      const multiDiscount = hasMonster ? Math.min(baseMultiDiscount + 0.20, 1.0)
        : hasStrongHand ? baseMultiDiscount
        : hasNothing ? Math.max(baseMultiDiscount - 0.15, 0.15) // bluff less multiway
        : baseMultiDiscount

      // Paired board adjustment: check more with overcards/air, bet more with trips+
      const pairedMod = board?.isPaired
        ? (hasMonster ? 1.20 : hasStrongHand ? 0.90 : 0.50) // big hands bet more, air checks
        : 1.0

      // SPR adjustment: shallow = bet more (committed), deep = be cautious
      const sprMod = isShallowSPR ? 1.15 : isDeepSPR ? 0.85 : 1.0

      const cbetRate = (hasStrongHand ? (board?.isDry ? STRAT.cbet.strongDry : board?.isWet ? STRAT.cbet.strongWet : STRAT.cbet.strongNeutral)
        : hasDraw ? STRAT.cbet.drawBase + profile.aggression * 0.10
        : hasWeakMade ? (board?.isDry ? STRAT.cbet.weakMadeDry : STRAT.cbet.weakMadeOther)
        : (STRAT.cbet.airBase + profile.bluffFreq * 0.5) * cbetBluffExploit) * textureMod * multiDiscount * pairedMod * sprMod * ipAggBoost
      if (rng() < cbetRate) {
        // Size based on texture: bigger on wet boards (charge draws), smaller on dry
        const sizeMult = board?.isWet ? 0.65 : board?.isDry ? 0.35 : 0.50
        const betSize = sizedBet(pot, sizeMult + profile.aggression * 0.12 + rng() * 0.12, profile, bb)
        return { type: 'raise', amount: betSize + playerBet }
      }
      return { type: 'check' }
    }

    // Fix 8: Improved turn barrel — considers whether turn card helped/hurt raiser's range
    if (betOnFlop && ctx.street === 'turn') {
      // Turn card analysis: did the 4th card help the raiser or the caller?
      const turnCard = ctx.community && ctx.community.length >= 4 ? ctx.community[3] : null
      let turnCardHelpsRaiser = 1.0
      if (turnCard && board) {
        // High cards (A, K, Q) help the raiser's range (they have more big cards)
        if (turnCard.rank >= 12) turnCardHelpsRaiser = 1.15
        // Low cards help the caller's range (sets, two pairs from speculative hands)
        else if (turnCard.rank <= 7) turnCardHelpsRaiser = 0.85
        // Flush-completing cards = slow down (opponent might have hit)
        if (board.hasTwoTone || board.isMonotone) {
          const turnSuit = turnCard.suit
          const flushCount = ctx.community!.filter(c => c.suit === turnSuit).length
          if (flushCount >= 3) turnCardHelpsRaiser *= 0.60 // flush likely completed
        }
      }
      const turnTexture = board
        ? (board.isDry ? 1.10 : 1.0)
          * (board.isAceHigh ? 1.10 : 1.0)
          * (board.isMonotone ? 0.70 : 1.0)
          * rangeAdv * turnCardHelpsRaiser
        : 1.0
      // Multiway discount on turn too
      const turnMulti = isMultiway ? 0.70 : 1.0
      const barrelRate = (hasMonster ? STRAT.barrel.turnMonster
        : hasStrongHand ? STRAT.barrel.turnStrong
        : hasDraw ? STRAT.barrel.turnDrawBase + profile.aggression * 0.10
        : hasNothing ? profile.bluffFreq * 0.5 * profile.aggression
        : STRAT.barrel.turnDefault) * turnTexture * turnMulti * ipAggBoost
      if (rng() < barrelRate) {
        const betSize = sizedBet(pot, 0.50 + profile.aggression * 0.15 + rng() * 0.15, profile, bb)
        return { type: 'raise', amount: betSize + playerBet }
      }
      return { type: 'check' }
    }

    // How bluffable this river is. Hoisted out of the barrel branch because the
    // non-barrel river block below needs exactly the same read and had none of
    // it: a bot leading a scary river bluffed as if the card had not come.
    const riverCard = ctx.community && ctx.community.length >= 5 ? ctx.community[4] : null
    let riverScareCard = 1.0
    if (ctx.street === 'river' && riverCard && board) {
      // Flush-completing river = scary (slow down unless we have it)
      const riverSuit = riverCard.suit
      const flushCount = ctx.community!.filter(c => c.suit === riverSuit).length
      if (flushCount >= 3 && !hasMonster) riverScareCard *= 0.55
      // Straight-completing river (connected card near the board)
      const boardRanks = ctx.community!.slice(0, 4).map(c => c.rank)
      const minGap = Math.min(...boardRanks.map(r => Math.abs(r - riverCard.rank)))
      if (minGap <= 2 && !hasMonster) riverScareCard *= 0.75
    }
    const riverBluffBoost = board
      ? (board.isAceHigh && board.isDry ? 1.5 : 1.0)
        * (board.isWet ? 1.3 : 1.0) // wet board that bricked = "missed draw" bluff
        * (board.isPaired ? 0.7 : 1.0)
        * rangeAdv * riverScareCard
      : 1.0

    // Bluffing into two or more players has to get through all of them
    const riverMultiMod = numActivePlayers > 2 ? STRAT.river.multiwayBluffMod : 1.0

    // How much this bot likes to bluff. A power below 1 keeps a nit under a
    // maniac without letting a small rise in either stat (a calm player's
    // tilt) swing a rate this size
    const bluffiness = Math.max(profile.bluffFreq * profile.aggression, 0)
    const riverBluffLean = bluffiness ** STRAT.river.bluffLeanPower
      * (bluffiness < STRAT.river.timidBelow ? STRAT.river.timidBluffMod : 1.0)

    // Fix 8: Improved river barrel — considers whether river completed draws
    if (betOnTurn && ctx.street === 'river') {
      // River polarization: only bet monsters (value) and air (bluffs).
      // Medium-strength hands check to avoid value-owning themselves.
      // IP bluffs more on the river (last to act = maximum fold equity information)
      const barrelRate = hasMonster ? 0.85
        : hasNothing ? Math.min(riverBluffLean * STRAT.river.barrelBluff * riverBluffBoost * ipAggBoost * riverMultiMod, STRAT.river.maxBluffRate)
        : 0  // strong hands and weak made hands CHECK the river (polarization)
      if (rng() < barrelRate) {
        const betSize = maybeOverbet(pot, profile, bb, rng)
          ?? sizedBet(pot, 0.55 + profile.aggression * 0.15 + rng() * 0.15, profile, bb)
        return { type: 'raise', amount: betSize + playerBet }
      }
      const thin = maybeThinValueRiver(pot, profile, bb, strength, isMultiway, isInPosition, thinValueMult, rng)
      if (thin !== null) return { type: 'raise', amount: thin + playerBet }
      return { type: 'check' }
    }

    // River polarization for non-raiser: only bet monsters (value) or bluffs
    if (ctx.street === 'river') {
      // Out of position a monster is sometimes checked. Betting every one
      // left the checking range with nothing better than one pair, and a
      // shove into it won the pot nearly every time (+30 bb/100 shoving
      // any river checked to the last player).
      if (hasMonster && !isInPosition && rng() < STRAT.river.trapCheck) return { type: 'check' }
      if (hasMonster) {
        const betSize = maybeOverbet(pot, profile, bb, rng)
          ?? sizedBet(pot, 0.55 + profile.aggression * 0.15 + rng() * 0.15, profile, bb)
        return { type: 'raise', amount: betSize + playerBet }
      }
      // Weak-tight table: this air bluff-bet is the river leg of the probe/stab
      // boost (the two `ctx.street === 'river'` blocks above and here both
      // return before the IP/OOP probe section, so this is the only place a
      // river bluff can come from for a bot that did not bet the turn).
      //
      // That same early return is why this rate had to grow two terms it was
      // missing. It carried no position at all — an SB lead and a BTN bet
      // fired at identical frequency — and no board read, so it bluffed a
      // straight-completing river as though the card had not come. And a lead
      // into the preflop aggressor from OOP is a donk bet, which the flop and
      // turn deliberately keep rare; a persona with its own donkBetFreq leads
      // at its own rate, a pro takes the discount.
      const isRiverDonk = !isInPosition && !isPreflopRaiser
      const donkMod = isRiverDonk && (profile.donkBetFreq ?? 0) === 0
        ? STRAT.river.proDonkMod
        : 1.0
      const riverStabRate = Math.min(
        riverBluffLean * STRAT.river.stabBluff * riverBluffBoost * ipAggBoost * donkMod
          * riverMultiMod,
        STRAT.river.maxBluffRate,
      )
      if (hasNothing && rng() < riverStabRate) {
        const bluffSize = maybeOverbet(pot, profile, bb, rng)
          ?? sizedBet(pot, 0.55 + rng() * 0.20, profile, bb)
        return { type: 'raise', amount: bluffSize + playerBet }
      }
      const thin = maybeThinValueRiver(pot, profile, bb, strength, isMultiway, isInPosition, thinValueMult, rng)
      if (thin !== null) return { type: 'raise', amount: thin + playerBet }
      return { type: 'check' } // medium hands check the river
    }

    // Not the preflop raiser — position determines whether to lead (OOP donk) or probe (IP)
    const callerRangeAdv = board ? rangeAdvantage(board, false) : 1.0
    const donkFreq = profile.donkBetFreq ?? 0

    // IP probe bet: when checked to us in position, bet aggressively
    // This is one of the most profitable spots in poker — information + fold equity
    if (isInPosition) {
      const probeBase = hasMonster ? 0.85
        : hasStrongHand ? 0.55 + profile.aggression * 0.15
        : hasDraw ? 0.40 + profile.aggression * 0.15
        : hasWeakMade ? 0.25 + profile.aggression * 0.10
        : profile.bluffFreq * profile.aggression * 0.40
      const probeTexture = callerRangeAdv
        * (board?.isDry ? 1.20 : 1.0)     // dry boards = more fold equity
        * (board?.isAceHigh ? 1.15 : 1.0) // represent the ace
        * (board?.isWet ? 0.85 : 1.0)     // wet = opponent has more draws
      // Weak-tight boost is for air/weak-made probes only — a monster or a
      // strong hand isn't "probing," it's value betting, so it shouldn't be
      // scaled by a read meant to push more bluffs (Fix wave 2026-09-03, item 5).
      if (rng() < probeBase * probeTexture) {
        const sizeMult = board?.isWet ? 0.55 : board?.isDry ? 0.35 : 0.45
        const betSize = sizedBet(pot, sizeMult + profile.aggression * 0.12 + rng() * 0.12, profile, bb)
        return { type: 'raise', amount: betSize + playerBet }
      }
      return { type: 'check' }
    }

    // OOP lead (donk bet) — should be rare for pros, more frequent for fictional bots
    // Donk bet with strong hands — non-pro players lead into the raiser frequently
    if (hasStrongHand) {
      const leadRate = donkFreq > 0
        ? donkFreq + profile.aggression * 0.15 // fictional: use their donk freq
        : (0.15 + profile.aggression * 0.15) * callerRangeAdv // pro: rare, texture-based
      if (rng() < leadRate) {
        const betSize = sizedBet(pot, 0.45 + profile.aggression * 0.15 + rng() * 0.15, profile, bb)
        return { type: 'raise', amount: betSize + playerBet }
      }
    }

    // Donk bet with draws (semi-bluff lead) — OOP only
    if (hasDraw) {
      const drawLeadRate = donkFreq > 0
        ? donkFreq * 0.7
        : (profile.bluffFreq + profile.aggression * 0.08) * callerRangeAdv
      if (rng() < drawLeadRate) {
        const betSize = sizedBet(pot, 0.40 + rng() * 0.20, profile, bb)
        return { type: 'raise', amount: betSize + playerBet }
      }
    }

    // OOP probe/donk with air — reduced vs IP version
    {
      const probeRate = donkFreq > 0
        ? donkFreq * 0.4
        : profile.bluffFreq * profile.aggression * 0.18
          * (board?.isAceHigh ? 1.5 : 1.0)
          * (board?.isDry ? 1.4 : 1.0)
          * (board?.isLow ? 1.2 : 1.0)
      if (hasNothing && rng() < probeRate) {
        const bluffSize = sizedBet(pot, 0.33 + rng() * 0.22, profile, bb)
        return { type: 'raise', amount: bluffSize + playerBet }
      }
      if (hasWeakMade && (board?.isAceHigh || donkFreq > 0.10) && rng() < probeRate * 0.8) {
        const betSize = sizedBet(pot, 0.30 + rng() * 0.20, profile, bb)
        return { type: 'raise', amount: betSize + playerBet }
      }
    }

    return { type: 'check' }
  }

  // ─── Facing a bet ──────────────────────────────────────
  const potOdds = toCall / (pot + toCall)
  const betToPotRatio = toCall / Math.max(pot, 1)

  // Minimum Defense Frequency: prevents exploitable over-folding to big bets
  // MDF = 1 - (bet / (pot + bet)) — the % of range we must defend.
  // MDF is a HEADS-UP concept: multiway, the defense duty splits across the
  // remaining players, so each defends a much smaller share.
  const mdfDefenders = Math.max(numActivePlayers - 1, 1)
  const mdf = (1 - potOdds) / mdfDefenders
  // Estimate hand's position in range: strength 0.55+ = top ~20%, 0.35+ = top ~40%, etc.
  const handRangePos = 1 - Math.min(strength / 0.70, 1.0)
  const isWithinMDF = handRangePos <= mdf
  // River-only true defense frequency (Round 8 #3/#4/#5). `mdf` above is
  // `1 - potOdds`, computed from `pot` which already includes the bet being
  // faced — a real quantity, but not minimum defense frequency, and it only
  // compresses ~22% from a third-pot bet to a 1.5x-pot overbet where MDF
  // compresses ~47%. That shortfall is why river.strongBase/weakBase could
  // not simultaneously defend small bets enough and overbets little enough
  // when the river rules were anchored to `mdf` directly (proven by
  // exhaustive sweep: no value of those two constants can produce both).
  //
  // MDF comes from the villain's indifference to bluffing: if their bet or
  // raise wins `P0` when we fold and risks their whole contribution this
  // street, `R`, when we call and their bluff loses, their breakeven bluff
  // frequency is `R / (P0 + R)`, so our minimum continue frequency is
  // `P0 / (P0 + R)`. `P0` is the pot right before villain's action — this
  // street's pot plus our own prior contribution (`playerBet`, e.g. we
  // donk-bet and got raised back) if we'd already put money in — which is
  // exactly `pot - toCall - playerBet` (when `playerBet` is 0, i.e. we
  // checked and then faced a bet — every scenario the static sweep and
  // most probe cells construct — this is just `pot - toCall`). `P0 + R`
  // equals `pot` identically, since `pot` already contains everyone's
  // contribution including villain's, so the denominator needs no
  // adjustment for `playerBet` — only the numerator does.
  // Deliberately NOT folded into the shared `mdf`/`isWithinMDF` above —
  // those still anchor flop/turn defense (`isWithinMDF`), which isn't
  // leaking, and re-deriving their behavior is a separate, separately
  // verified change.
  const riverMdf = (Math.max(pot - toCall - playerBet, 0) / Math.max(pot, 1)) / mdfDefenders
  // Turn true defense frequency (Round 8, Task 11b) — same derivation as
  // riverMdf immediately above; the P0/(P0+R) bettor-indifference argument
  // never referenced the river specifically, only that the villain's whole
  // this-street contribution is at risk on a bluff, which is equally true on
  // the turn. Kept as its own constant rather than reusing `riverMdf` under a
  // second name so the river branches below — already tuned across five fix
  // rounds — read unchanged and this task's diff stays scoped to the turn.
  const turnMdf = (Math.max(pot - toCall - playerBet, 0) / Math.max(pot, 1)) / mdfDefenders

  // Street pressure: later streets require stronger hands to continue
  // Flop = 1.0, Turn = 0.75, River = 0.55 (much harder to call river bets)
  // Passive players (low aggression) call MORE — that's their identity.
  // Aggressive players fold or raise — they don't flat-call as much.
  const baseStreetFactor = ctx.street === 'river' ? 0.55
    : ctx.street === 'turn' ? 0.75
    : 1.0
  const passiveBoost = Math.max(0.8, 1.6 - profile.aggression * 0.6)
  // Carl (agg 0.60): boost 1.24x — calls down more. Twan (agg 1.50): boost 0.80x — folds or raises.
  // Hero bet-sizing exploitation: if hero has a sizing tell, adjust call/raise willingness
  let sizingExploit = 1.0
  if (ctx.facingHeroBet !== false && heroProfile?.betSizingTell?.hasTell && (heroProfile.readStrength ?? 1) >= 0.4) {
    const currentSizing = toCall / Math.max(pot, 1)
    const tell = heroProfile.betSizingTell
    if (tell.bigWithValue) {
      // Hero bets big = value → fold more; small = bluff → call more
      if (currentSizing > tell.strongAvgSizing * 0.9) sizingExploit = 0.70
      else if (currentSizing < tell.weakAvgSizing * 1.1) sizingExploit = 1.40
    } else {
      // Reverse tell: small = value, big = bluff
      if (currentSizing < tell.strongAvgSizing * 1.1) sizingExploit = 0.70
      else if (currentSizing > tell.weakAvgSizing * 0.9) sizingExploit = 1.40
    }
  }

  // Hero style: a bet from a hero whose bets have meant a hand is continued
  // against less often, one from a hero who bets everything more often. It
  // rides the same multiplier as the sizing tell, so each rule's own floor
  // and ceiling still bound it.
  if (ctx.heroStyle) {
    const HS = STRAT.heroStyle
    const lean = Math.max(-1, Math.min(1, ctx.heroStyle.betLean + HS.betFromLooseness * ctx.heroStyle.looseness))
    sizingExploit *= 1 + (lean < 0 ? HS.postflopCallTight : HS.postflopCallLoose) * lean
  }

  const streetFactor = baseStreetFactor * passiveBoost * sizingExploit

  // SPR auto-commit: very shallow SPR (< 2) = shove with strong+ hands.
  // Flop/turn only — committing there denies equity; on the river there is
  // nothing to protect against, so one-pair hands call or fold (polarization),
  // they don't raise-jam.
  if (isShallowSPR && spr < 2 && hasStrongHand && ctx.street !== 'river') {
    return { type: 'raise', amount: chips + playerBet }
  }

  // Check-raise: board-texture aware — dry boards = check-raise more, wet = less
  // Monsters on dry boards should almost always check-raise for value
  const crTextureMod = board
    ? (board.isDry ? 1.4 : 1.0) * (board.isWet ? 0.6 : 1.0) * (board.isPaired ? 1.3 : 1.0)
    : 1.0
  const checkRaiseBoost = ctx.checkedThisStreet ? 0.25 * crTextureMod : 0

  // The bet as a fraction of the pot it was made into, and the defense
  // frequency that size implies (same derivation as riverMdf/turnMdf above).
  const betFrac = toCall / Math.max(pot - toCall - playerBet, 1)
  const sizeMdf = (Math.max(pot - toCall - playerBet, 0) / Math.max(pot, 1)) / mdfDefenders

  // Two pair is the bottom of the monster class. Against a normal bet it
  // never folds; against a bet several times the pot it is a bluff-catcher
  // and continues at a rate that falls with the size. Trips and better
  // (strength >= overbetNeverFold) always continue.
  if (hasMonster && strength < STRAT.overbet.neverFoldStrength && betFrac > STRAT.overbet.monsterFromFrac) {
    const continueProb = Math.min(1, sizeMdf * STRAT.overbet.monsterMdfMult + STRAT.overbet.monsterFloor)
    if (rng() > continueProb) return { type: 'fold' }
  }

  // Monster hands — raise for value (very likely if check-raising on dry board)
  if (hasMonster) {
    const monsterRaiseRate = (0.20 + profile.aggression * 0.30 + checkRaiseBoost) * ipAggBoost
    // Shallow SPR: just shove with monsters
    if (isShallowSPR && chips <= pot * 1.5) {
      return { type: 'raise', amount: chips + playerBet }
    }
    if (rng() < monsterRaiseRate && chips > currentBet * 2) {
      const raiseSize = Math.round(currentBet * (2.2 + rng() * 0.8))
      return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
    }
  }

  // Strong hands — raise more often (especially IP), check-raise OOP for balance
  if (hasStrongHand) {
    // Bet-size sensitivity: non-monster made hands fold to big bets at a rate
    // rising with size and falling with strength. Top pair calls normal bets
    // but folds to overbet shoves most of the time. Monsters and river handled elsewhere.
    // (betToPotRatio is bet / (pot + bet), so 0.7 is a bet of 2.3x pot and
    // the pressure tops out only as the bet grows without limit.)
    if (!hasMonster && (ctx.street === 'flop' || ctx.street === 'turn') && betToPotRatio > 0.7) {
      const sizePressure = Math.min((betToPotRatio - 0.7) / 1.3, 1)
      const strengthShield = Math.max(0, Math.min((strength - 0.30) / 0.25, 1))
      const streetWeight = ctx.street === 'turn' ? 1.0 : 0.8
      const foldProb = Math.min(sizePressure * (1 - strengthShield * 0.65) * streetWeight, 0.92)
      if (rng() < foldProb) return { type: 'fold' }
    }

    // Flop overbets: the turn and river rules below are anchored to the
    // defense frequency the bet size implies; the flop had no such rule, so
    // top pair called any size. Above a pot-size bet, continue at a rate
    // that starts at 100% (pot) and falls with the size.
    if (!hasMonster && toCall > 0 && ctx.street === 'flop' && betFrac > 1) {
      const shield = Math.max(0, Math.min((strength - STRAT.postflop.strongStrength) / 0.20, 1))
      const OB = STRAT.overbet
      // Between a bet with stacks behind and a shove, by how much of the stack
      // it takes: with a cliff, a bet one chip short of all-in would be the
      // better bluff
      const committed = ctx.facingAllIn === true ? 1 : Math.min(toCall / Math.max(chips, 1), 1)
      const share = (1 - committed) * (OB.flopStrongBase + shield * OB.flopStrongShield)
        + committed * (OB.flopShoveBase + shield * OB.flopShoveShield)
      const continueProb = Math.max(OB.flopStrongMin, Math.min(sizeMdf * share * passiveBoost * sizingExploit, 1))
      if (rng() > continueProb) return { type: 'fold' }
    }

    // Turn call-down discipline: anchored to the true defense frequency this
    // bet size implies (turnMdf, not the shared mdf — see its definition
    // above), the same derivation the river uses, so a third-pot turn stab
    // must be called far more often than a pot-or-bigger one. The old rule
    // read bet size nowhere — it folded a flat rate against everything from
    // a third-pot bet to a 1.5x-pot overbet (Round 8, Task 11b) — exactly
    // the leak the river had before Round 8 #3. turn.strongBase/strongShield
    // start from the river's shipped values but run wider (see
    // holdem.config.ts): a card is still to come, so more of this class has
    // real equity to continue with than the same class does on the river.
    if (!hasMonster && toCall > 0 && ctx.street === 'turn') {
      const shield = Math.max(0, Math.min((strength - STRAT.postflop.strongStrength) / 0.20, 1))
      const continueProb = Math.max(STRAT.turn.strongMin, Math.min(
        turnMdf * (STRAT.turn.strongBase + shield * STRAT.turn.strongShield) * passiveBoost * sizingExploit,
        STRAT.turn.strongMax))
      if (rng() > continueProb) return { type: 'fold' }
    }

    // River: continuation is anchored to the true defense frequency this bet
    // size implies (riverMdf, not the shared mdf — see its definition above),
    // so a third-pot stab must be called far more often than a pot-sized one.
    // The old rule was size-blind and folded ~55% to everything (Round 8 #1).
    if (!hasMonster && toCall > 0 && ctx.street === 'river') {
      const shield = Math.max(0, Math.min((strength - STRAT.postflop.strongStrength) / 0.20, 1))
      // After a check this hand is near the top of what is left: it carries
      // the defence the hands that bet would have made
      const capped = ctx.checkedThisStreet ? STRAT.river.cappedBoost : 1
      const continueProb = Math.max(STRAT.river.strongMin * capped, Math.min(
        riverMdf * (STRAT.river.strongBase + shield * STRAT.river.strongShield) * capped * passiveBoost * sizingExploit,
        STRAT.river.strongMax))
      if (rng() > continueProb) return { type: 'fold' }
    }

    // Multiway flop discipline: a bet into 3+ players is much stronger than
    // a heads-up c-bet — marginal made hands fold some of the time
    if (!hasMonster && toCall > 0 && ctx.street === 'flop' && numActivePlayers >= 3) {
      const marginShield = Math.max(0, Math.min((strength - 0.35) / 0.20, 1))
      const continueProb = Math.min((0.72 + marginShield * 0.28) * passiveBoost, 1.0)
      if (rng() > continueProb) return { type: 'fold' }
    }
    // Check-raise with strong hands OOP — texture-aware frequency
    if (ctx.checkedThisStreet && rng() < checkRaiseBoost * profile.aggression && chips > currentBet * 2.5) {
      const raiseSize = Math.round(currentBet * (2.5 + rng() * 0.5))
      return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
    }
    // IP raises strong hands more — extract value with position advantage
    const strongRaiseRate = profile.aggression * (isInPosition ? 0.22 : 0.12)
    if (rng() < strongRaiseRate && chips > currentBet * 2.5) {
      const raiseSize = Math.round(currentBet * (2.0 + profile.aggression * 0.5))
      return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
    }
    return { type: 'call' }
  }

  // Draws — semi-bluff raise more often in position (fold equity + draw equity)
  if (hasDraw && ctx.street !== 'river') {
    // IP semi-bluff is one of the most profitable plays in poker
    const semiBluffRate = profile.bluffFreq * profile.aggression * (isInPosition ? 0.75 : 0.40)
    if (rng() < semiBluffRate && chips > currentBet * 2) {
      const raiseSize = Math.round(currentBet * (2.2 + rng() * 0.8))
      return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
    }
    // Need decent pot odds to call a draw
    if (betToPotRatio < 0.4) return { type: 'call' }
    if (isWithinMDF) return { type: 'call' } // MDF: must defend this hand
    if (rng() < profile.vpip * 0.5 * streetFactor) return { type: 'call' }
    return { type: 'fold' }
  }

  // Weak made hands — call small bets on flop, tighten by street.
  if (hasWeakMade) {
    if (ctx.street === 'river') {
      // The better the pair, the more it calls. One flat rate folded second
      // pair as often as ace-high, and the range as a whole 5 to 9 points
      // more than the bet's size allows (Round 18).
      const classPos = Math.max(0, Math.min(
        (strength - STRAT.postflop.weakMadeStrength) / (STRAT.postflop.strongStrength - STRAT.postflop.weakMadeStrength), 1))
      const share = STRAT.river.weakBase + STRAT.river.weakSlope * (classPos - 0.5)
      const continueProb = Math.max(STRAT.river.weakMin, Math.min(
        riverMdf * share * passiveBoost * sizingExploit, STRAT.river.weakMax))
      return rng() < continueProb ? { type: 'call' } : { type: 'fold' }
    }
    // Turn: same true-defense anchoring as the river rule just above, with
    // turn.weakBase/weakMin/weakMax in place of river's (Round 8, Task 11b —
    // wider than the river's, see holdem.config.ts).
    if (ctx.street === 'turn') {
      const continueProb = Math.max(STRAT.turn.weakMin, Math.min(
        turnMdf * STRAT.turn.weakBase * passiveBoost * sizingExploit, STRAT.turn.weakMax))
      return rng() < continueProb ? { type: 'call' } : { type: 'fold' }
    }
    if (betToPotRatio < 0.4 && rng() < profile.vpip * 0.7 * streetFactor) return { type: 'call' }
    if (isWithinMDF && rng() < 0.80) return { type: 'call' } // MDF defense (some mixing)
    if (rng() < profile.vpip * 0.2 * streetFactor) return { type: 'call' }
    return { type: 'fold' }
  }

  // Nothing — mostly fold. Rare bluff raise, very rare float.
  // IP bluff-raises are more credible (acting last). OOP bluff-raises are rare.
  const bluffRaiseMult = ctx.street === 'river' ? riverBluffMult : 1.0
  if (rng() < profile.bluffFreq * (isInPosition ? 0.25 : 0.12) * profile.aggression * bluffRaiseMult && chips > currentBet * 2) {
    const raiseSize = Math.round(currentBet * (2.5 + rng()))
    return { type: 'raise', amount: Math.min(raiseSize, chips + playerBet) }
  }

  // Float: call with nothing to steal on later streets
  // IP floats are much more profitable (can bet when checked to on turn/river)
  // OOP floats are rare and only vs tiny bets
  if (ctx.street === 'flop') {
    const floatRate = isInPosition
      ? betToPotRatio < 0.5 ? profile.vpip * 0.35 : profile.vpip * 0.15
      : betToPotRatio < 0.3 ? profile.vpip * 0.15 : 0
    if (rng() < floatRate) return { type: 'call' }
  }

  // MDF defense even with air — sometimes must defend to stay unexploitable
  if (isWithinMDF && ctx.street !== 'river' && rng() < 0.25) {
    return { type: 'call' }
  }

  return { type: 'fold' }
}

/**
 * Deal a shuffled 52-card deck (Fisher-Yates) for the stat simulators.
 */
function shuffledDeckForSim(rng: Rng = Math.random): Card[] {
  const deck: Card[] = []
  for (const suit of ['hearts', 'diamonds', 'clubs', 'spades'] as const) {
    for (let rank = 2; rank <= 14; rank++) deck.push({ rank, suit })
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [deck[i], deck[j]] = [deck[j]!, deck[i]!]
  }
  return deck
}

const SIM_POSITIONS = ['UTG', 'MP', 'CO', 'BTN', 'SB', 'BB']

/**
 * Simulate N preflop + postflop decisions for a bot profile and return observed stats.
 * Deals real cards and rotates positions so it exercises the same card-aware
 * decision path as the live game (not the probabilistic fallback).
 */
export function simulateBotStats(
  profile: BotProfile,
  numHands: number = 1000,
  rng: Rng = Math.random,
): {
  vpip: number       // observed VPIP (0–1)
  pfr: number        // observed PFR (0–1)
  foldRate: number   // how often bot folds (0–1)
  raiseRate: number  // how often bot raises postflop (0–1)
  bluffRate: number  // how often bot bets into no-bet postflop (proxy for bluffing)
} {
  let voluntaryPlays = 0
  let preflopRaises = 0
  let preflopHands = 0
  let postflopFolds = 0
  let postflopCalls = 0
  let postflopRaises = 0
  let postflopChecks = 0
  let postflopBetsIntoNoBet = 0
  let postflopNoBetSituations = 0

  const bb = 2

  for (let i = 0; i < numHands; i++) {
    const deck = shuffledDeckForSim(rng)
    const holeCards: [Card, Card] = [deck[0]!, deck[1]!]
    const position = SIM_POSITIONS[i % SIM_POSITIONS.length]!

    // Simulate preflop decision (facing a raise ~60% of the time)
    const facingRaise = rng() < 0.6
    const preflopCtx: DecisionContext = {
      rng,
      street: 'preflop',
      toCall: facingRaise ? bb * 2.5 : bb,
      pot: bb * 1.5,
      currentBet: facingRaise ? bb * 2.5 : bb,
      playerBet: 0,
      chips: 200,
      bb,
      numActivePlayers: 5,
      raiseLevel: facingRaise ? 1 : 0,
      position,
      holeCards,
    }
    preflopHands++
    const preflopAction = decideBotAction(profile, preflopCtx)

    if (preflopAction.type === 'call' || preflopAction.type === 'raise') {
      voluntaryPlays++
    }
    if (preflopAction.type === 'raise') {
      preflopRaises++
    }

    // If didn't fold preflop, simulate a postflop decision
    if (preflopAction.type !== 'fold') {
      // ~50% of the time face a bet, ~50% checked to
      const facingBet = rng() < 0.5
      const postPot = bb * 6

      const postCtx: DecisionContext = {
      rng,
        street: 'flop',
        toCall: facingBet ? Math.round(postPot * 0.6) : 0,
        pot: postPot,
        currentBet: facingBet ? Math.round(postPot * 0.6) : 0,
        playerBet: 0,
        chips: 180,
        bb,
        numActivePlayers: 3,
        position,
        holeCards,
        community: [deck[2]!, deck[3]!, deck[4]!],
      }

      if (!facingBet) postflopNoBetSituations++

      const postAction = decideBotAction(profile, postCtx)

      if (postAction.type === 'fold') postflopFolds++
      else if (postAction.type === 'call') postflopCalls++
      else if (postAction.type === 'raise') {
        postflopRaises++
        if (!facingBet) postflopBetsIntoNoBet++
      }
      else if (postAction.type === 'check') postflopChecks++
    }
  }

  const totalPostflop = postflopFolds + postflopCalls + postflopRaises + postflopChecks

  return {
    vpip: voluntaryPlays / preflopHands,
    pfr: preflopRaises / preflopHands,
    foldRate: postflopFolds / Math.max(totalPostflop, 1),
    raiseRate: postflopRaises / Math.max(totalPostflop, 1),
    bluffRate: postflopBetsIntoNoBet / Math.max(postflopNoBetSituations, 1),
  }
}

/**
 * Simulate escalation-specific stats: how often a bot 3-bets, 4-bets, 5-bets,
 * and how often it folds to each escalation level.
 */
export function simulateEscalationStats(
  profile: BotProfile,
  numHands: number = 50000,
  rng: Rng = Math.random,
): {
  threeBetRate: number
  fourBetRate: number
  fiveBetRate: number
  foldTo3Bet: number
  foldTo4Bet: number
  callTo3Bet: number
  callTo4Bet: number
} {
  const bb = 2
  let threeBets = 0, threeBetOpps = 0
  let fourBets = 0, fourBetOpps = 0
  let fiveBets = 0, fiveBetOpps = 0
  let foldsTo3Bet = 0, foldsTo3BetOpps = 0
  let foldsTo4Bet = 0, foldsTo4BetOpps = 0
  let callsTo3Bet = 0, callsTo4Bet = 0

  for (let i = 0; i < numHands; i++) {
    const deck = shuffledDeckForSim(rng)
    const holeCards: [Card, Card] = [deck[0]!, deck[1]!]
    const position = SIM_POSITIONS[i % SIM_POSITIONS.length]!

    // Test 3-bet: facing an open raise (raiseLevel=1)
    threeBetOpps++
    const ctx3: DecisionContext = {
      rng,
      street: 'preflop', toCall: bb * 2.5, pot: bb * 4,
      currentBet: bb * 2.5, playerBet: 0, chips: 200, bb, numActivePlayers: 5,
      raiseLevel: 1, position, holeCards,
    }
    const action3 = decideBotAction(profile, ctx3)
    if (action3.type === 'raise') threeBets++

    // Test facing a 3-bet (raiseLevel=2)
    foldsTo3BetOpps++
    const ctx3bet: DecisionContext = {
      rng,
      street: 'preflop', toCall: bb * 7.5, pot: bb * 12,
      currentBet: bb * 7.5, playerBet: 0, chips: 200, bb, numActivePlayers: 4,
      raiseLevel: 2, position, holeCards,
    }
    const action3bet = decideBotAction(profile, ctx3bet)
    if (action3bet.type === 'fold') foldsTo3Bet++
    else if (action3bet.type === 'raise') fourBets++
    else if (action3bet.type === 'call') callsTo3Bet++
    fourBetOpps++

    // Test facing a 4-bet (raiseLevel=3)
    foldsTo4BetOpps++
    const ctx4bet: DecisionContext = {
      rng,
      street: 'preflop', toCall: bb * 20, pot: bb * 30,
      currentBet: bb * 20, playerBet: 0, chips: 200, bb, numActivePlayers: 3,
      raiseLevel: 3, position, holeCards,
    }
    const action4bet = decideBotAction(profile, ctx4bet)
    if (action4bet.type === 'fold') foldsTo4Bet++
    else if (action4bet.type === 'raise') fiveBets++
    else if (action4bet.type === 'call') callsTo4Bet++
    fiveBetOpps++
  }

  return {
    threeBetRate: threeBets / threeBetOpps,
    fourBetRate: fourBets / fourBetOpps,
    fiveBetRate: fiveBets / fiveBetOpps,
    foldTo3Bet: foldsTo3Bet / foldsTo3BetOpps,
    foldTo4Bet: foldsTo4Bet / foldsTo4BetOpps,
    callTo3Bet: callsTo3Bet / foldsTo3BetOpps,
    callTo4Bet: callsTo4Bet / foldsTo4BetOpps,
  }
}
