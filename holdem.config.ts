import type { Persona } from './app/utils/botDecision'

/**
 * No Limit Hold'em Simulator — Single Source of Truth Configuration
 *
 * All tunable game parameters live here. Import this config
 * wherever values are needed rather than hardcoding numbers.
 *
 * Usage:
 *   import config from '@config'
 *   const { stakes, table, monte, personas } = config
 */

export default {
  // ─── Table & Seating ─────────────────────────────────────────
  table: {
    minPlayers: 2,
    maxPlayers: 8,
    heroSeat: 0,                         // hero always at bottom-center
    defaultPlayerCount: 6,
  },

  // ─── Stake Levels ────────────────────────────────────────────
  stakes: [
    { level: 1, name: 'Micro',     sb: 0.25, bb: 0.50,  defaultStack: 50    },
    { level: 2, name: 'Low',       sb: 0.50, bb: 1.00,  defaultStack: 100   },
    { level: 3, name: 'Medium',    sb: 1.00, bb: 2.00,  defaultStack: 200   },
    { level: 4, name: 'High',      sb: 2.50, bb: 5.00,  defaultStack: 500   },
    { level: 5, name: 'Big',       sb: 5.00, bb: 10.00, defaultStack: 1000  },
    { level: 6, name: 'Nosebleed', sb: 25.0, bb: 50.00, defaultStack: 5000  },
  ],
  defaultStakeLevel: 3,                  // Medium
  stackRange: { minBB: 50, maxBB: 200, defaultBB: 100 },

  // ─── Chip Denominations (by stake tier) ──────────────────────
  chipDenominations: {
    low:       [{ color: 'white', value: 0.25 }, { color: 'red', value: 1 },   { color: 'green', value: 5 },   { color: 'black', value: 25 }],
    medium:    [{ color: 'white', value: 1 },    { color: 'red', value: 5 },   { color: 'green', value: 25 },  { color: 'black', value: 100 }],
    high:      [{ color: 'red', value: 5 },      { color: 'green', value: 25 },{ color: 'black', value: 100 }, { color: 'purple', value: 500 }],
    nosebleed: [{ color: 'green', value: 25 },   { color: 'black', value: 100 },{ color: 'purple', value: 500 },{ color: 'orange', value: 1000 }],
  },

  // Map stake levels → chip tier
  stakeToChipTier: {
    1: 'low', 2: 'low', 3: 'medium', 4: 'high', 5: 'high', 6: 'nosebleed',
  },

  // ─── Hand Evaluator ──────────────────────────────────────────
  handRanks: {
    HIGH_CARD:       0,
    ONE_PAIR:        1,
    TWO_PAIR:        2,
    THREE_OF_A_KIND: 3,
    STRAIGHT:        4,
    FLUSH:           5,
    FULL_HOUSE:      6,
    FOUR_OF_A_KIND:  7,
    STRAIGHT_FLUSH:  8,
  },

  // ─── Monte Carlo Simulation ──────────────────────────────────
  monte: {
    initialRuns: 200,                    // first pass
    adaptiveThreshold: [40, 60],         // equity % range that triggers extra runs
    additionalRuns: 300,                 // extra runs when in adaptive zone
    maxRuns: 500,                        // hard cap
  },

  // ─── Betting Mechanics ───────────────────────────────────────
  betting: {
    raisePresets: [0.25, 0.5, 0.75, 1.0], // × pot
    heroShotClock: 15000,                // ms
    defaultHeroName: 'Hero',
  },

  // ─── Bot Personas ────────────────────────────────────────────
  // Stats target live-pro HUD realism: threeBetFreq/fourBetFreq are per-opportunity
  // (live pros ~4-9%, aggressive outliers ~10-12%). limpFreq = chance to open-limp
  // the PFR-VPIP band. styleBias shifts hand-category percentiles (negative = wider).
  // betSizeMult/overbetFreq express sizing personality (small-ball vs overbettor).
  personas: ([
    { name: 'Tight Tony',      vpip: 0.14, pfr: 0.11, aggression: 0.85, bluffFreq: 0.08, creativeFreq: 0.03, tiltMultiplier: 1.0, consistency: 0.95, threeBetFreq: 0.05, fourBetFreq: 0.02, fiveBetFreq: 0.008, donkBetFreq: 0.05, limpFreq: 0.20, leak: 'Folds too much to 3-bets; won\'t bluff rivers' },
    { name: 'Loose Lucy',      vpip: 0.38, pfr: 0.22, aggression: 1.10, bluffFreq: 0.14, creativeFreq: 0.05, tiltMultiplier: 1.0, consistency: 0.92, threeBetFreq: 0.10, fourBetFreq: 0.03, fiveBetFreq: 0.008, donkBetFreq: 0.18, limpFreq: 0.45, styleBias: { suitedConnector: -0.04, other: -0.02 }, leak: 'Plays too many hands, especially suited junk' },
    { name: 'Aggressive Alex',  vpip: 0.26, pfr: 0.22, aggression: 1.40, bluffFreq: 0.20, creativeFreq: 0.06, tiltMultiplier: 1.2, consistency: 0.93, threeBetFreq: 0.16, fourBetFreq: 0.06, fiveBetFreq: 0.012, donkBetFreq: 0.12, leak: 'Over-bets draws, 3-bets too wide' },
    { name: 'Calling Carl',    vpip: 0.30, pfr: 0.12, aggression: 0.60, bluffFreq: 0.08, creativeFreq: 0.04, tiltMultiplier: 0.8, consistency: 0.90, threeBetFreq: 0.04, fourBetFreq: 0.015, fiveBetFreq: 0.005, donkBetFreq: 0.22, limpFreq: 0.65, leak: 'Calls too much postflop, rarely raises' },
    { name: 'Tricky Tina',     vpip: 0.24, pfr: 0.18, aggression: 1.15, bluffFreq: 0.16, creativeFreq: 0.08, tiltMultiplier: 1.0, consistency: 0.94, threeBetFreq: 0.12, fourBetFreq: 0.04, fiveBetFreq: 0.01, donkBetFreq: 0.08, limpFreq: 0.10, leak: 'Slow-plays big hands, check-raises too often' },
    { name: 'Solid Sam',       vpip: 0.22, pfr: 0.17, aggression: 1.00, bluffFreq: 0.12, creativeFreq: 0.05, tiltMultiplier: 0.6, consistency: 0.97, threeBetFreq: 0.08, fourBetFreq: 0.035, fiveBetFreq: 0.01, donkBetFreq: 0.04, leak: 'Very few leaks — tightest to GTO baseline' },
    { name: 'Wild Wendy',      vpip: 0.34, pfr: 0.28, aggression: 1.50, bluffFreq: 0.25, creativeFreq: 0.07, tiltMultiplier: 1.3, consistency: 0.88, threeBetFreq: 0.22, fourBetFreq: 0.10, fiveBetFreq: 0.02, donkBetFreq: 0.20, leak: 'Massive over-aggression, huge bluff frequency' },
    { name: 'Hill Phellmuth',   vpip: 0.18, pfr: 0.11, aggression: 0.95, bluffFreq: 0.08, creativeFreq: 0.04, tiltMultiplier: 2.5, consistency: 0.96, threeBetFreq: 0.028, fourBetFreq: 0.014, fiveBetFreq: 0.008, donkBetFreq: 0, limpFreq: 0.55, styleBias: { bigCard: -0.04, suitedConnector: 0.04, other: 0.02 }, leak: 'Tight, limpy "white magic" preflop — but goes on massive tilt after losses and becomes a maniac when frustrated' },
    { name: 'Naniel Degreanu', vpip: 0.30, pfr: 0.19, aggression: 1.05, bluffFreq: 0.14, creativeFreq: 0.10, tiltMultiplier: 0.5, consistency: 0.96, threeBetFreq: 0.042, fourBetFreq: 0.017, fiveBetFreq: 0.008, donkBetFreq: 0, limpFreq: 0.15, betSizeMult: 0.85, styleBias: { suitedConnector: -0.06, pair: -0.02 }, leak: 'Plays suited connectors and small pairs from any position — great reads but overplays speculative hands OOP' },
    { name: 'Ihil Pvey',       vpip: 0.25, pfr: 0.20, aggression: 1.45, bluffFreq: 0.15, creativeFreq: 0.06, tiltMultiplier: 0.3, consistency: 0.99, threeBetFreq: 0.063, fourBetFreq: 0.028, fiveBetFreq: 0.01, donkBetFreq: 0, betSizeMult: 1.05, leak: 'Near-perfect play with rare, unpredictable mistakes — the hardest bot to read or exploit' },
    { name: 'Boyle Drunson',   vpip: 0.27, pfr: 0.20, aggression: 1.40, bluffFreq: 0.16, creativeFreq: 0.09, tiltMultiplier: 0.4, consistency: 0.96, threeBetFreq: 0.049, fourBetFreq: 0.025, fiveBetFreq: 0.01, donkBetFreq: 0, styleBias: { pair: -0.04, suitedConnector: -0.03 }, leak: 'Old-school power poker — loves big pairs and big pots. Will trap with monsters but overvalues top pair.' },
    { name: 'Tennifer Jilly',  vpip: 0.30, pfr: 0.15, aggression: 0.90, bluffFreq: 0.12, creativeFreq: 0.07, tiltMultiplier: 1.3, consistency: 0.91, threeBetFreq: 0.035, fourBetFreq: 0.014, fiveBetFreq: 0.008, donkBetFreq: 0, limpFreq: 0.35, leak: 'Unpredictable mix of tight and loose — plays position well but occasionally overcommits with draws' },
    { name: 'Lhil Paak',       vpip: 0.26, pfr: 0.20, aggression: 1.20, bluffFreq: 0.16, creativeFreq: 0.11, tiltMultiplier: 0.6, consistency: 0.93, threeBetFreq: 0.056, fourBetFreq: 0.025, fiveBetFreq: 0.01, donkBetFreq: 0, leak: 'Unorthodox and analytical — loves unconventional lines, float bets, and delayed aggression. Hard to put on a hand.' },
    { name: 'Entonio Asfandiari', vpip: 0.28, pfr: 0.22, aggression: 1.30, bluffFreq: 0.18, creativeFreq: 0.08, tiltMultiplier: 0.9, consistency: 0.94, threeBetFreq: 0.056, fourBetFreq: 0.028, fiveBetFreq: 0.012, donkBetFreq: 0, leak: 'Charismatic aggressor — applies constant pressure with well-timed bluffs but can overplay position' },
    { name: 'Kabe Gaplan',     vpip: 0.25, pfr: 0.18, aggression: 1.00, bluffFreq: 0.11, creativeFreq: 0.05, tiltMultiplier: 0.8, consistency: 0.95, threeBetFreq: 0.042, fourBetFreq: 0.017, fiveBetFreq: 0.008, donkBetFreq: 0, leak: 'Steady, intelligent player — solid fundamentals but predictable bet sizing. Rarely makes big mistakes.' },
    { name: 'Bean-Robert Jellande', vpip: 0.38, pfr: 0.25, aggression: 1.35, bluffFreq: 0.22, creativeFreq: 0.09, tiltMultiplier: 1.4, consistency: 0.90, threeBetFreq: 0.07, fourBetFreq: 0.035, fiveBetFreq: 0.015, donkBetFreq: 0, limpFreq: 0.10, leak: 'Fearless gambler — plays wide, bets big, and loves action. Will bluff massive pots but tilts when caught.' },
    { name: 'Mike the Mouth',    vpip: 0.28, pfr: 0.22, aggression: 1.25, bluffFreq: 0.17, creativeFreq: 0.06, tiltMultiplier: 2.2, consistency: 0.91, threeBetFreq: 0.056, fourBetFreq: 0.028, fiveBetFreq: 0.01, donkBetFreq: 0, leak: '"The Mouth" — solid player who self-destructs on tilt. Explosive outbursts lead to reckless all-ins and wild bluffs.' },
    { name: 'Mhris Coneymaker', vpip: 0.29, pfr: 0.18, aggression: 1.05, bluffFreq: 0.14, creativeFreq: 0.05, tiltMultiplier: 1.1, consistency: 0.92, threeBetFreq: 0.042, fourBetFreq: 0.017, fiveBetFreq: 0.008, donkBetFreq: 0, limpFreq: 0.20, leak: 'The amateur who changed poker — solid fundamentals from online grinding but occasionally overplays marginal hands in big pots' },
    { name: 'Rhip Ceese',     vpip: 0.24, pfr: 0.19, aggression: 1.25, bluffFreq: 0.12, creativeFreq: 0.07, tiltMultiplier: 0.3, consistency: 0.98, threeBetFreq: 0.049, fourBetFreq: 0.025, fiveBetFreq: 0.01, donkBetFreq: 0, leak: 'Legendary all-around player — reads opponents perfectly, plays position flawlessly. Almost no leaks. Ice cold under pressure.' },
    { name: 'Utu Sngar',      vpip: 0.30, pfr: 0.25, aggression: 1.50, bluffFreq: 0.20, creativeFreq: 0.12, tiltMultiplier: 1.2, consistency: 0.93, threeBetFreq: 0.077, fourBetFreq: 0.035, fiveBetFreq: 0.012, donkBetFreq: 0, betSizeMult: 1.10, leak: 'Genius-level reads with fearless aggression — will make hero calls and brilliant bluffs. Erratic brilliance that\'s impossible to predict.' },
    { name: 'Sanessa Velbst',  vpip: 0.28, pfr: 0.23, aggression: 1.40, bluffFreq: 0.19, creativeFreq: 0.07, tiltMultiplier: 0.8, consistency: 0.95, threeBetFreq: 0.084, fourBetFreq: 0.042, fiveBetFreq: 0.015, donkBetFreq: 0, styleBias: { suitedAce: -0.04 }, leak: 'Fearless female aggressor — 3-bets relentlessly, applies maximum pressure. Can overcommit to bluffs but rarely backs down.' },
    { name: 'Serik Eidel',    vpip: 0.21, pfr: 0.17, aggression: 1.05, bluffFreq: 0.11, creativeFreq: 0.05, tiltMultiplier: 0.3, consistency: 0.98, threeBetFreq: 0.042, fourBetFreq: 0.021, fiveBetFreq: 0.01, donkBetFreq: 0, leak: 'Quiet assassin — tight, patient, positionally aware. Exploits mistakes without giving anything away. Almost untiltable.' },
    { name: 'Dom Twan',       vpip: 0.32, pfr: 0.26, aggression: 1.50, bluffFreq: 0.24, creativeFreq: 0.10, tiltMultiplier: 0.5, consistency: 0.95, threeBetFreq: 0.084, fourBetFreq: 0.042, fiveBetFreq: 0.02, donkBetFreq: 0, betSizeMult: 1.20, overbetFreq: 0.18, styleBias: { other: -0.03 }, leak: '"durrrr" — hyper-aggressive LAG who puts you to the test on every street. Massive bluffs with huge sizing. Fearless.' },
    { name: 'Aatrik Pantonius', vpip: 0.24, pfr: 0.20, aggression: 1.25, bluffFreq: 0.14, creativeFreq: 0.06, tiltMultiplier: 0.4, consistency: 0.97, threeBetFreq: 0.063, fourBetFreq: 0.028, fiveBetFreq: 0.015, donkBetFreq: 0, leak: 'Finnish ice — calm, precise, and positionally disciplined. Punishes mistakes with perfectly sized value bets.' },
    { name: 'Ncotty Sguyen',  vpip: 0.30, pfr: 0.20, aggression: 1.15, bluffFreq: 0.16, creativeFreq: 0.08, tiltMultiplier: 1.2, consistency: 0.91, threeBetFreq: 0.049, fourBetFreq: 0.021, fiveBetFreq: 0.008, donkBetFreq: 0, limpFreq: 0.15, leak: '"The Prince of Poker" — loose-aggressive with flair. Loves to gamble, talks big, and backs it up. Can tilt after bad beats.' },
    { name: 'Cohnny Jhan',    vpip: 0.22, pfr: 0.18, aggression: 1.10, bluffFreq: 0.11, creativeFreq: 0.05, tiltMultiplier: 0.5, consistency: 0.97, threeBetFreq: 0.042, fourBetFreq: 0.021, fiveBetFreq: 0.01, donkBetFreq: 0, leak: '"The Orient Express" — old-school tight-aggressive. Traps with big hands, patient, waits for the right spot. Consistent.' },
    { name: 'Krynn Benney',   vpip: 0.25, pfr: 0.21, aggression: 1.30, bluffFreq: 0.17, creativeFreq: 0.08, tiltMultiplier: 0.6, consistency: 0.95, threeBetFreq: 0.063, fourBetFreq: 0.032, fiveBetFreq: 0.012, donkBetFreq: 0, leak: 'Modern high-roller — game-theory oriented with creative lines. Mixes frequencies well but can be exploited by extreme nits.' },
  ] satisfies Persona[] as Persona[]),

  // ─── Bot Presets (quick-select archetypes for bot configurator) ─
  botPresets: [
    { name: 'Nit',              vpip: 0.12, pfr: 0.09, aggression: 0.70, bluffFreq: 0.06, creativeFreq: 0.02, threeBetFreq: 0.04, fourBetFreq: 0.015, fiveBetFreq: 0.005 },
    { name: 'Tight',            vpip: 0.18, pfr: 0.14, aggression: 0.90, bluffFreq: 0.10, creativeFreq: 0.03, threeBetFreq: 0.06, fourBetFreq: 0.025, fiveBetFreq: 0.008 },
    { name: 'TAG',              vpip: 0.22, pfr: 0.18, aggression: 1.20, bluffFreq: 0.14, creativeFreq: 0.05, threeBetFreq: 0.10, fourBetFreq: 0.04, fiveBetFreq: 0.01 },
    { name: 'LAG',              vpip: 0.30, pfr: 0.24, aggression: 1.40, bluffFreq: 0.20, creativeFreq: 0.06, threeBetFreq: 0.16, fourBetFreq: 0.06, fiveBetFreq: 0.012 },
    { name: 'Loose-Passive',    vpip: 0.35, pfr: 0.14, aggression: 0.50, bluffFreq: 0.08, creativeFreq: 0.03, threeBetFreq: 0.05, fourBetFreq: 0.015, fiveBetFreq: 0.005 },
    { name: 'Maniac',           vpip: 0.40, pfr: 0.32, aggression: 1.60, bluffFreq: 0.28, creativeFreq: 0.08, threeBetFreq: 0.24, fourBetFreq: 0.12, fiveBetFreq: 0.025 },
  ],

  // ─── Custom Bot Slider Ranges ────────────────────────────────
  botCustomRanges: {
    vpip:         { min: 0.10, max: 0.50, step: 0.01 },
    pfr:          { min: 0.05, max: 0.40, step: 0.01 },
    aggression:   { min: 0.30, max: 2.00, step: 0.05 },
    bluffFreq:    { min: 0.03, max: 0.30, step: 0.01 },
    creativeFreq: { min: 0.01, max: 0.15, step: 0.01 },
    threeBetFreq: { min: 0.03, max: 0.25, step: 0.01 },
    fourBetFreq:  { min: 0.01, max: 0.15, step: 0.005 },
    fiveBetFreq:  { min: 0.005, max: 0.03, step: 0.005 },
  },

  // ─── Tilt & Deviation ───────────────────────────────────────
  // ─── Bot Strategy Constants ──────────────────────────────────
  // Lifted verbatim from botDecision.ts so difficulty can be tuned or
  // A/B-tested without editing branch logic. These are the audited
  // baselines validated by the exploit probe (README Security, Round 5);
  // any change here requires re-running `yarn probe` — nit-value and
  // 3bet-jam pull the jam-defense values in opposite directions.
  strategy: {
    // Percentile shift by position: negative = plays wider (late position)
    posShift: {
      'BTN': -0.15, 'D': -0.15, 'D/BTN': -0.15, 'D/SB': -0.08,
      'CO': -0.08, 'SB': 0, 'BB': -0.03,
      'MP': 0, 'MP+1': 0, 'UTG': 0.05, 'UTG+1': 0.03,
    } as Record<string, number>,
    // Share of posShift kept when facing a 3-bet or more. At 1 the steeper
    // shifts above had the button calling 25bb 3-bets lighter (composite
    // `prem3bet-25-fj` +1.6 ± 1.9 over 32 seeds x 30k); at 0.5 it reads
    // -2.6 ± 1.8 and at 0 -2.2 ± 1.9, but 0 drops the button's defense of a
    // standard 9bb 3-bet under the floor tests/reraise-size.test.ts holds.
    // 3-betting any two cards light loses over 100 bb/100 at every setting
    // (`3bet-light`).
    posShiftVsReraise: 0.5,
    preflop: {
      sizePenaltyExp: 0.85,        // value 3-bet range shrink vs open size
      bluffSizePenaltyExp: 1.5,    // bluff 3-bet range shrink vs open size
      jamToCallStackRatio: 0.45,   // toCall >= chips * this → jam-like
      // Re-raise size awareness (Round 8). Opens already shrink defense
      // ranges continuously with size; re-raises did not, so the fold/call
      // mix vs a 3-bet was identical from 7.5bb to 60bb and 3-betting
      // premiums huge was free money. The reference size is the larger of a
      // standard bb-denominated re-raise and a normal multiple of what this
      // bot already put in.
      threeBetRefBB: 9,
      threeBetRefMult: 3.5,
      fourBetRefBB: 25,
      fourBetRefMult: 2.5,
      reraiseSizePenaltyExp: 0.85,
      jamOpenBBThreshold: 15,      // raiseLevel<=1 && toCall >= bb*this → jam-like
      jamSizeShrinkExp: 1.1,       // continue-range shrink vs jam size
      reraiseJamFloorBase: 0.85,   // reraise-jam defense floor (decays with size)
      jamContinueFloor: 0.04,      // minimum jam-continue range
      jamPremiumFloor: 0.0095,     // KK+ continue against a jam of any size
      jamRaisePortion: 0.4,        // top fraction of continue range that reraises
      // Short stacks (Round 8). Pure push/fold below pushFoldBB; between it
      // and 25bb the normal branches run, with any raise costing commitRatio
      // of the stack promoted to all-in. The old code pushed or folded from
      // 25bb down, so a bot that lost one pot never played a normal hand
      // again (bots do not rebuy), and it reused its shove range as its
      // jam-CALLING range.
      pushFoldBB: 12,
      shortStackCeilingBB: 25, // ceiling of the short-stack band (pushFoldBB is its floor);
                               // the commit rule and the jam-call widening both switch off above this
      commitRatio: 0.40,
      shortReJamScale: 0.70,   // re-jam range vs a small raise, as a share of the shove range
      shortJamCallScale: 0.45, // calling range vs a jam, as a share of the shove range
      // Calling a shove by its price (Round 15). The ranges above are fixed
      // shares of hands, whatever the price and whoever shoves: a hero who
      // shoved any two cards won 50-100 bb/100 short-handed. A call is now
      // also made by any hand with the equity the price asks for against the
      // range the shove comes from: the hero's own measured shove rate once
      // it passes jamReadFrom (full weight at jamReadFull), and below
      // pushFoldBB a share of what stacks that size shove.
      jamReadFrom: 0.05,
      jamReadFull: 0.15,
      jamCallMargin: 3,            // equity points a call must beat its price by
      jamCallMarginPerPlayer: 3,   // ...and more for each player still to act behind
      jamCallPerOpponent: 0.65,    // equity kept for each player who has already matched the shove
      shortCallWidthShare: 0.6,    // below pushFoldBB, with no read: this share of SHOVE_RANGE for the size
      shortJamCallFloor: 0.04, // continue range vs a 25bb jam
      shortJamCallCeil: 0.10,  // ...and vs a 12bb-or-shorter jam
      // Big-blind pot discount (Round 8). The BB is already 1bb in, so a
      // 2-3bb open lays it better than 3:1 and folding 86% is a leak. The
      // discount fades out linearly and is gone by bbDefenseFadeBB. Applied
      // only outside the heads-up branch (that one is already wide by
      // design — see botDecision.ts).
      bbDefenseBoost: 2.0,
      bbDefenseFullBB: 3,
      bbDefenseFadeBB: 6,
      // Against a raise of up to bbDefenseFullBB with one caller, the big
      // blind calls at least this share of hands (or 1.5x the persona's VPIP
      // if less). Measured hand by hand (Round 20): calling the hands it
      // folded made +0.34bb each in the top 30%, and lost 0.1 to 1.0bb each
      // below that, or with two or more callers.
      bbOneCallerDefend: 0.30,
      // Safety ceiling (review finding): the heads-up exclusion above is the
      // real fix, but this is a second, independent guard so no future
      // constant change can push the boosted flat-call frequency to or past
      // 1 and make folding unreachable. Comfortably above every realistic
      // computed value (~0.4 at most for current personas) so it does not
      // change behavior today; it only bites if something goes wrong later.
      bbDefenseCeiling: 0.90,
    },
    postflop: {
      // A dry side pot (Round 15): with less than this share of the pot still
      // contested by players with chips, a bet needs at least this strength
      // (0.30 is one pair). Bluffing there only protects the all-in player.
      dryPotShare: 0.2,
      dryPotBetStrength: 0.28,
      // No fold at a price the hand beats (Round 15): at a price of
      // cheapPriceMax or less (0.2 is a quarter-pot bet), a hand whose class
      // wins at least price x factor + add calls.
      cheapPriceMax: 0.2,
      cheapPriceFactor: 2,         // on the river
      cheapPriceFactorDraw: 1.25,  // with cards to come
      cheapPriceAdd: 0.02,
      cheapPriceFree: 0.06,        // at this price or less (a bet of 6% of the pot) nothing folds
      monsterStrength: 0.55,       // strength >= this → monster
      strongStrength: 0.35,        // strength >= this → strong made hand
      weakMadeStrength: 0.10,      // strength in [this, strong) → weak made
      // Postflop bet sizes are pot fractions and never consulted the stack, so
      // a short stack could bet itself down to a stub with no leverage left —
      // it buys no more folds than a smaller bet and cannot threaten a later
      // street. When the leftover would be dust, push the bet to all-in.
      //
      // Dust is BOTH absolute and relative, and it needs both tests. The ratio
      // alone promoted a half-pot turn bet that left 30bb behind in a big
      // 3-bet pot, which is a stack you can still fold or shove with — that
      // reopened the prem3bet-25-fj composite cell at +6.1 bb/100 against its
      // bound of 4. The BB floor alone would shove 6bb into a pot of 3.
      commitLeftoverRatio: 0.25,   // leftover must be under this share of the pot it creates
      commitLeftoverBB: 6,         // ...and under this many big blinds outright
    },
    cbet: {
      strongDry: 0.85, strongWet: 0.55, strongNeutral: 0.65,
      drawBase: 0.50, weakMadeDry: 0.40, weakMadeOther: 0.25, airBase: 0.15,
    },
    barrel: {
      turnMonster: 0.90, turnStrong: 0.70, turnDrawBase: 0.45, turnDefault: 0.25,
    },
    // River defense (Round 8). Continuation is anchored to the true
    // river defense frequency the bet size implies (riverMdf, computed
    // locally in botDecision.ts — NOT the shared `mdf` the flop/turn still
    // use, which is a different, shallower-compressing quantity), split
    // across multiway defenders, scaled by how far up its class the hand
    // sits. The old rules were size-blind, so the table defended a flat
    // ~45% against everything from a third-pot bet to a 1.5x-pot overbet
    // and a hero could print +18 bb/100 betting small on every river.
    //
    // History: Round 8 #1 anchored the river rules to the shared `mdf`,
    // which compresses only ~22% across bet sizes where true defense
    // frequency compresses ~47% — no value of strongBase/weakBase could
    // defend small bets enough AND overbets little enough at once (proven
    // by exhaustive sweep). Round 8 #2 freed the ~60% of pair-below-top
    // hands that used to free-fall to an unconditional fold regardless of
    // these constants (a `detectDraws`/overcard-credit river exclusion).
    // Round 8 #3 fixed the root cause: the river now computes true defense
    // frequency locally instead of reusing the shared `mdf`. Round 8 #4
    // generalized that local formula to hold when we ourselves bet or
    // raised this street and got raised back, not just when we checked
    // into the bet (see riverMdf in botDecision.ts).
    //
    // strongBase raised from 1.15 to 1.20 after #3 landed: the corrected,
    // steeper compression curve meant medium bets (0.66x-1.0x pot) were
    // slightly under-defended relative to before, measurably by the
    // composite probe's river-66/river-100 cells. This is the smallest
    // strongBase nudge that improved those cells without reopening the
    // overbet leak river-value-150 measures — it was settled empirically
    // against the composite probe (river-33/50/66/100/call-tp/value-150),
    // not derived analytically: composite-probe deltas are genuinely noisy
    // at this resolution (single-digit-to-teens bb/100 swings between
    // adjacent settings, even at 30k hands x 4-8 seeds), and both larger
    // strongBase increases and weakBase changes were tried and measured to
    // cost more in ordinary bot-vs-bot play than they recovered against
    // any one probe cell. This value is the best balance found across that
    // search, not a clean optimum.
    river: {
      trapCheck: 0.3,       // out of position, a monster is checked this often (Round 15)
      cappedBoost: 1.5,     // after checking, the top-pair class defends this much more
      strongBase: 1.20,     // top-pair class: share of MDF at the bottom of the class
      strongShield: 0.45,   // ...plus this much at the top of the class
      strongMin: 0.25,
      strongMax: 0.97,
      weakBase: 1.10,       // second pair and worse: share of MDF in the middle of the class
      weakSlope: 0.8,       // ...from 0.4 less at the bottom (ace-high) to 0.4 more at the top
      weakMin: 0.05,
      weakMax: 0.85,
      // River bluffs (Round 17). A bet of half the pot to the full pot needs
      // roughly 25-33% bluffs behind it, or a hero gains by folding every
      // pair. The old rates (0.45 and 0.35, cap 0.35) gave 4-6%, and folding
      // one pair earned +9 to +10 bb/100. Both are multiplied by
      // (bluffFreq x aggression) ^ bluffLeanPower: about 0.34 for a nit,
      // 0.47 for a pro, 0.7 for a maniac.
      barrelBluff: 1.9,     // third barrel: bet the turn, still nothing on the river
      stabBluff: 0.8,       // first bet with nothing after the turn was checked
      bluffLeanPower: 0.4,
      // Tight Tony ("won't bluff rivers") and Calling Carl ("rarely raises")
      // keep their leak: below this bluffFreq x aggression, a quarter as often.
      // Tilt can lift them over it.
      timidBelow: 0.07,
      timidBluffMod: 0.25,
      multiwayBluffMod: 0.5,
      maxBluffRate: 0.9,    // cap on any single river bluff frequency
      // Leading the river into the preflop aggressor from out of position is a
      // donk bet, and the flop/turn treat that line as deliberately rare: the
      // OOP air probe runs at 0.18 where the in-position probe runs at 0.40.
      // The river had no such discount, so a bot led it OOP exactly as often
      // as it bet in position. Personas carrying an explicit donkBetFreq lead
      // at their own rate; a pro (donkBetFreq 0) takes this discount.
      proDonkMod: 0.55,     // near 0.18 / 0.40, the flop/turn OOP-to-IP probe ratio
    },
    // Turn defense (Round 8, Task 11b). River had already been re-anchored to
    // the true defense frequency the bet size implies (see `river` above and
    // `turnMdf`/`riverMdf` in botDecision.ts); the turn's made-hand call-down
    // was still the old flat, size-blind rule. Tasks 9-11 each widened some
    // part of preflop continuing, so more hands now reach the turn with wider
    // ranges, and a hero betting a third of pot on both the turn and river
    // whenever checked to (composite probe's turn-river-33 cell) had climbed
    // to the largest leak in the battery, bigger than the river leak Round 8
    // set out to fix. The river block above was already clean, so the turn
    // half was carrying it.
    //
    // Same field names and same formula shape as `river` (see the turn
    // call-down block in botDecision.ts). Measured three settings against the
    // composite probe (turn-33 isolates the turn; turn-river-33 is the
    // combined line; targets +5 and +10; 8 seeds x 30,000 hands each):
    // identical to `river` cleared both targets but left turn-river-33 at
    // +9.9 — technically under +10 but with almost no margin against this
    // measurement's own seed-to-seed noise (documented elsewhere in this
    // round at roughly +/-3-4 for an 8-seed run); doubling the gap to river
    // (strongMin 0.40, weakBase 1.15, weakMin 0.15) widened turn-river-33's
    // margin (+5.5) but let more/stronger hands reach the river than before,
    // measurably worsening several river cells (river-66 +6.2 -> +15.7, the
    // largest single move) even though nothing in the river's own code
    // changed. The values below split the difference — half the widening —
    // and were the smallest step that cleared turn-river-33 with real margin
    // (+7.1) while leaving every river cell flat or improved. strongBase/
    // strongShield/strongMax are unchanged from `river`: they already sit at
    // the top of the class (strongMax 0.97), so raising them further does
    // nothing for the bottom of the class where the leak actually lived.
    // Draws and the overcard credit are untouched by this task on purpose —
    // a card is still to come, so they are live equity, not something to
    // fold out (see botDecision.ts).
    //
    // Review finding: turn-33 and turn-river-33 above are both pure
    // any-two-cards bluff lines, so tuning strongMin/weakBase/weakMin wider
    // than the river's own vetted values against those two cells alone left
    // the value direction unmeasured — wider calling could just as easily
    // overpay a genuine turn value bet as it starves a turn bluff, and
    // river-value-150 exists precisely because the analogous river widening
    // carried that risk. Checked with a turn-value-150 composite cell (bets
    // 1.5x pot on the turn only with two pair or better made from a hole
    // card, no bluffing component): 2.3 bb/100 at 8 seeds x 30,000 hands,
    // comfortably under the same +5 bound turn-33 is judged against. The
    // wider-than-river values below are measured safe in both directions,
    // not merely assumed safe in the one direction they were tuned against.
    turn: {
      strongBase: 1.20,
      strongShield: 0.45,
      strongMin: 0.30,      // river's 0.25
      strongMax: 0.97,
      weakBase: 1.00,       // river's 0.95
      weakMin: 0.08,        // river's 0.05
      weakMax: 0.85,
    },
    // Defense against bets bigger than the pot (2026-11-11). sizeMdf is the
    // defense frequency the bet size implies: pot-before-bet / pot-after-bet.
    overbet: {
      flopStrongBase: 2.0,       // top-pair class on the flop: 100% at a pot-size bet (mdf 0.5)…
      flopStrongShield: 0.5,     // …more for the top of the class
      // The same against a bet for all the chips (blended in by the share of
      // the stack the call takes). A range that defends a shove
      // for 4 to 5 times the pot has little but this class to do it with, and
      // there is no later bet to face: at the values above, shoving every flop
      // sound play checks made +4 to +8 bb/100 against 30bb bots. Shoving only
      // good hands still earns nothing (Round 20).
      flopShoveBase: 4.0,
      flopShoveShield: 1.5,
      flopStrongMin: 0.10,
      monsterFromFrac: 1.5,      // two pair starts mixing folds above 1.5x pot
      monsterMdfMult: 2.5,
      monsterFloor: 0.15,
      neverFoldStrength: 0.70,   // trips/sets and better never fold to size alone
    },
    // What creativeFreq (0.01-0.12 across personas, raised by tilt) buys.
    creative: {
      slowplayMult: 1.5,         // P(check trips+ on a non-wet flop/turn) = creativeFreq x this
      slowplayMinStrength: 0.70,
      openWindow: 0.10,          // suited hands up to this far outside the open range…
      openMult: 2.0,             // …are opened at creativeFreq x this
    },
    // Hero reads applied to specific spots (the profile-wide adaptation lives
    // in applyHeroAdaptation).
    heroRead: {
      minCbetsFaced: 6,
      cbetBluffSlope: 1.0,       // air c-bet rate x (1 + (foldToCbet - 0.5) * slope)
      cbetBluffMin: 0.6,
      cbetBluffMax: 1.5,
    },
    // Table reads — public table-wide signals over a rolling window.
    // Thresholds sit outside a normal pro table's range (passivity
    // 0.41–0.56, showdown-per-flop 0.42–0.71 over 30-hand windows, seed
    // 20260712); a calling station drives 0.64+/1.00. Effects are bounded
    // multipliers on existing knobs; no read → decisions byte-identical.
    tableReads: {
      windowHands: 30, minHands: 10, minFlops: 5,
      passiveAt: 0.62, showdownHeavyAt: 0.85,
      thinValueBoost: 1.4, riverBluffPenalty: 0.3,
    },
    // Hero style — how tight or loose the hero plays, read from their actions
    // and shown hands (utils/heroStyle.ts). A bot gives a tight hero's raises
    // and bets more respect and a loose hero's less. Each band is the normal
    // range at a full table (calibrated on the personas as heroes: hands
    // played 12% nit / 17-20% tight and solid / 30% loose-aggressive / 43%
    // maniac; 3-bets 2.6% to 17%; shown bets weak 29% for the coach, 39-48%
    // for the personas, 60% for a hero who bets everything). Inside the band
    // there is no read and decisions are byte-identical. Effects are bounded
    // multipliers on ranges and continue rates the persona already has.
    heroStyle: {
      halfLifeHands: 120,
      fastHalfLifeHands: 30,          // a read needs the last few dozen hands to agree with the long run
      fastSampleShare: 0.4,
      showdownHalfLifeHands: 400,
      minHands: 25, minThreeBetChances: 12, minPostflopActions: 25, minShownBets: 12, minStealChances: 10, stealHalfLifeChances: 40, fastStealHalfLifeChances: 10,
      perSeatScale: 0.12,            // preflop bands widen 12% for each seat short of 8
      vpip: { tightFull: 0.10, tight: 0.16, loose: 0.25, looseFull: 0.38 },
      threeBet: { tightFull: 0.015, tight: 0.035, loose: 0.10, looseFull: 0.18 },
      postflopAgg: { tightFull: 0.05, tight: 0.15, loose: 0.42, looseFull: 0.70 },
      shownWeak: { tightFull: 0.12, tight: 0.25, loose: 0.62, looseFull: 0.80 },
      // First-in raises from the cutoff and button. Only the loose side is read.
      steal: { tightFull: 0, tight: 0, loose: 0.60, looseFull: 0.85 },
      // In a steal seat a tight read on hands played fades as the steal rate
      // climbs from this (normal: 22% to 49% measured) to the band's start
      stealNormal: 0.40,
      // The bots read the 3-bet rate as it is counted (prior 0): reading it
      // as if 12 more chances had gone the normal way steadied the badge but
      // blunted the read, and the tight styles were paid again (nit +4.9
      // bb/100 with the read on). The badge alone uses the steadier figure:
      // a hero in the middle of the band was shown "rarely" or "often" on
      // one hand in six from runs of luck (none in twelve is an even-money
      // event), and is shown it on one in ten with this.
      threeBetPriorChances: 0,
      badgeThreeBetPriorChances: 12,
      shownWeight: 0.6,
      // What a full read (lean ±1) does:
      // (tight and loose are separate so each side is measured on its own)
      preflopOpenTight: 0.25,        // defending a tight hero's open: ranges x (1 - 0.25 * |looseness|)
      preflopOpenLoose: 0.25,        // ... a loose hero's: ranges x (1 + 0.25 * looseness)
      preflopReraiseTight: 0.15,     // facing the hero's 3-bet or more
      preflopReraiseLoose: 0.10,
      reraiseFromThreeBet: 0.6,      // that lean is 60% 3-bet rate, 40% hands played
      postflopCallTight: 0.10,       // facing the hero's bet: continue rates x (1 - 0.10 * |lean|)
      postflopCallLoose: 0.10,
      betFromLooseness: 0.5,         // that lean is the betting read plus half the hands-played read
    },
  },

  // ─── Career Mode ─────────────────────────────────────────────
  // Persistent-bankroll ladder. Movement rules evaluate at session end
  // only: promote at promoteBuyIns of the NEXT stake AND promoteMinHands
  // at the current tier; forced down below demoteBuyIns of the CURRENT
  // stake; career over below one Micro buy-in. Rosters overlap adjacent
  // tiers on purpose (regulars play multiple stakes).
  career: {
    // 5 Micro buy-ins. With 1, any losing first session ended the career; with
    // 3, a solid player was broke within 1,000 hands in 37% of careers, and
    // with 5 in 15%, while Nosebleed stays as hard to reach (8% and 12%):
    // yarn probe:career-odds
    startingBankroll: 250,
    buyInBB: 100,
    // 10 took a strong player about 26,000 hands to reach Nosebleed; 5 about 16,000 (yarn probe:career-odds)
    promoteBuyIns: 5,
    promoteMinHands: 100,
    demoteBuyIns: 2,
    playerCount: 6,
    tiers: {
      1: ['Loose Lucy', 'Calling Carl', 'Wild Wendy', 'Tricky Tina', 'Aggressive Alex'],
      2: ['Tight Tony', 'Solid Sam', 'Mhris Coneymaker', 'Tennifer Jilly', 'Ncotty Sguyen', 'Hill Phellmuth'],
      3: ['Naniel Degreanu', 'Bean-Robert Jellande', 'Mike the Mouth', 'Kabe Gaplan', 'Cohnny Jhan', 'Boyle Drunson'],
      4: ['Entonio Asfandiari', 'Sanessa Velbst', 'Lhil Paak', 'Utu Sngar', 'Krynn Benney'],
      5: ['Dom Twan', 'Aatrik Pantonius', 'Serik Eidel', 'Krynn Benney', 'Sanessa Velbst'],
      6: ['Ihil Pvey', 'Rhip Ceese', 'Serik Eidel', 'Aatrik Pantonius', 'Dom Twan'],
    } as Record<number, string[]>,
    // Share of a bot's decisions made as the coach would make them, by tier
    // (utils/studiedPlay.ts). Without it every stake above Micro played the
    // same: the coach made +30 to +35 bb/100 at all of them.
    studied: { 1: 0, 2: 0, 3: 0.08, 4: 0.15, 5: 0.22, 6: 0.30 } as Record<number, number>,
  },

  // ─── Nemesis (cross-session opponent modeling) ───────────────
  // One persistent decay-weighted "book" on the hero; each persona's
  // exploitation strength scales with its own familiarity (hands faced).
  // Learning is always on; exploitation is career-always / quick-play toggle.
  nemesis: {
    halfLifeHands: 500,    // old reads fade with a 500-hand half-life
    minHandsForReads: 30,  // book silent below this effective sample
    famDivisor: 30,        // familiarity curve: ln(1 + h/div) / ln(1 + full/div)
    famFull: 300,          // hands to reach full-strength exploitation
    blendDiv: 10,          // book blend weight = min(effHands/div, cap)
    blendCap: 20,
  },

  tilt: {
    // Trigger conditions (either can fire)
    bigLossThreshold: 0.30,              // single loss > 30% of stack triggers tilt
    consecutiveLosses: 3,                // N losses in a row triggers tilt (configurable)

    // Tilt effects (additive modifiers to base profile)
    aggressionBoost: 0.3,               // added to aggression while tilted
    vpipWiden: 0.08,                     // VPIP widens by 8% while tilted
    bluffBoost: 0.06,                    // bluffFreq increases by 6% while tilted
    pfrBoost: 0.04,                      // PFR increases by 4% while tilted

    // Tilt severity scales with trigger intensity
    // 3 consecutive losses = mild tilt (50% of boosts)
    // 5+ consecutive losses or big loss = full tilt (100% of boosts)
    mildTiltThreshold: 3,                // consecutive losses for mild tilt
    fullTiltThreshold: 5,                // consecutive losses for full tilt

    // Duration
    decayHands: [3, 6] as [number, number], // tilt lasts 3–6 hands, then decays
  },

  deviation: {
    creativePlays: 0.05,                 // 5% frequency of unorthodox plays
    betSizingJitter: 0.15,               // ±15% on bet sizes
  },

  // ─── Session Memory (bot hero-adaptation) ────────────────────
  sessionMemory: {
    windowSize: 10,                      // bots track last N hands
    threeBetAdjustThreshold: 3,          // hero folds to 3-bet N times → bot widens
    deepStackThreshold: 150,             // BB — loosen up with speculative hands
  },

  // ─── Table Flow (table dynamics) ──────────────────────────────
  tableFlow: {
    windowSize: 20,                      // track last N hands for dynamics
    dominanceThreshold: 0.28,            // win rate above this = "on a heater"
    coldThreshold: 0.10,                 // win rate below this = "running cold"
    hotThreshold: 0.25,                  // win rate above this = "running hot"
    minHands: 10,                        // don't adjust until N hands observed
  },

  // ─── Animation & UX ──────────────────────────────────────────
  animation: {
    dealStagger: 100,                    // ms between each card dealt
    botThinkingDelay: [800, 2500],       // ms range for bot "thinking"
    showdownPause: 2000,                 // ms pause at showdown before next hand
  },

  // ─── Stats Panel ─────────────────────────────────────────────
  stats: {
    minHandsForDisplay: 10,              // show "—" until this many hands
    personaRevealThreshold: 30,          // show bot "read" after N hands
    handLogSize: 50,                     // last N hands kept in log
    profitHistorySize: 20,               // sparkline shows last N hands
  },

  // ─── Session & Bankroll ───────────────────────────────────────
  session: {
    heroTimeoutMs: 5 * 60 * 1000,        // 5 minutes of inactivity = session pause
    rebuyEnabled: true,                    // allow re-buy after bust-out
    botRebuyEnabled: true,                 // a bot that goes broke buys back in for a starting stack at the next deal (practice tables, not career)
    autoDealDelayMs: 3000,                 // auto-deal: how long a finished hand stays up before the next is dealt
    // Re-buy starts a new session (separate P&L from the bust-out session)
  },
}
