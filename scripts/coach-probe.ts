/**
 * Coach probe — a hero who does exactly what the coach says, at a table of
 * the project's own bots. The exploit and composite probes measure the BOTS
 * (is there a line that beats them?); this one measures the COACH (does its
 * advice hold up against them?). Before it existed nothing did: a hero
 * following the coach lost about 12 bb/100 (-11.7 +/- 2.9 over 8 seeds x
 * 40,000 hands) and was advised to put a stack in with second pair, and
 * every test was green.
 *
 * Usage:
 *   yarn probe:coach                 # 30000 hands x 8 seeds
 *   yarn probe:coach 10000 7,999
 *   yarn probe:coach 30000 7 tags    # per-decision breakdown
 *
 * (The script sets VITEST=1 to keep exploit-probe.ts, which this imports,
 * from running its own CLI; see the note in composite-probe.ts.)
 *
 * What the probe hero does not have: reads on the opponents (the coach is
 * given none, so it plays its default advice) and the names in the preflop
 * situation. Stacks are reset to 100 bb every hand, as in the other probes.
 * The bots read the hero's style here as they do at the live table
 * (utils/heroStyle.ts).
 * Read the mean over seeds: one seed of 30000 hands has an SE of 3-4 bb/100,
 * and three seeds are not enough to compare two heroes (the first figures
 * published from this probe, +30 for the coach against +4 for the baseline,
 * were three seeds; eight seeds x 40,000 hands read +23 and +14).
 */
import { runStrategy, tableOptsFromEnv, type ProbeCtx } from './exploit-probe'
import type { BotAction } from '../app/utils/botDecision'
import { analyzeHand, handStrength } from '../app/utils/handAnalysis'
import { coachAdvice, spotSeed } from '../app/utils/coach'
import { mulberry32 } from '../app/utils/rng'
import { handPercentile } from '../app/utils/ranges'
import { BASELINE } from './composite-probe'
import config from '../holdem.config'

/** The coach's advice for a probe spot, as the table page builds it. */
export function coachDecision(c: ProbeCtx, tags = false): BotAction {
  const opponents = Math.max(c.numActivePlayers - 1, 1)
  const preflop = c.street === 'preflop'
  // Raises the hero has faced on this street after putting chips in
  const key = `raised:${c.street}`
  const facingRaise = !preflop && c.toCall > 0 && c.playerBet > 0
  if (facingRaise) c.mem[key] = ((c.mem[key] as number) ?? 0) + 1
  const a = analyzeHand(c.holeCards, c.community, c.street, opponents, c.position, c.toCall,
    mulberry32(spotSeed(c.holeCards, c.community, opponents)), c.pot, { heroChips: c.chips, bb: c.bb })
  const adv = coachAdvice(a, {
    street: c.street, position: c.position, pot: c.pot, toCall: c.toCall, heroBet: c.playerBet, heroChips: c.chips, bb: c.bb,
    minRaise: Math.max(c.currentBet * 2, c.bb * 2), canRaise: true, opponent: null, opponentsInHand: opponents,
    preflop: preflop
      ? { raises: c.raiseLevel, limpers: c.raiseLevel === 0 ? c.preflopCallers : 0, callers: c.raiseLevel > 0 ? c.preflopCallers : 0, heroRaised: c.wasRaiser, allIns: c.allInOpponents }
      : undefined,
    raisesFaced: (c.mem[key] as number) ?? 0,
    // ORDINARY=1: the advice without the short-stack and all-in rules, to measure what they add
    handPct: process.env.ORDINARY ? undefined : handPercentile(c.holeCards),
    tablePlayers: c.tablePlayers,
    // NO_IMAGE=1: the advice without the hero's own image, to measure what knowing it adds
    heroImage: process.env.NO_IMAGE ? undefined : c.heroStyle,
    imageBlend: config.strategy.heroStyle,
  })
  if (tags) {
    const act = adv.action.toLowerCase()
    const t = preflop
      ? `pre ${act} raises=${Math.min(c.raiseLevel, 3)}`
      : `${c.street} ${act} ${c.toCall === 0 ? 'unbet' : facingRaise ? 'vs-raise' : 'vs-bet'} ${handStrength(c.holeCards, c.community)}`
    if (!c.mem[t]) { c.mem[t] = 1; c.tag(t) }
  }
  if (adv.action === 'RAISE') return { type: 'raise', amount: adv.raiseTo }
  if (adv.action === 'CALL') return { type: 'call' }
  if (adv.action === 'CHECK') return { type: 'check' }
  return c.toCall > 0 ? { type: 'fold' } : { type: 'check' }
}

export function runCoach(numHands: number, seed: number, depthBB = 100, tags = false) {
  const r = runStrategy('coach', c => coachDecision(c, tags), numHands, seed, depthBB, 1, { baselineProfile: BASELINE, styleRead: config.strategy.heroStyle, ...tableOptsFromEnv() })
  return { bb100: r.bb100, tagStats: r.tagStats, hands: r.handsPlayed }
}

/** The solid baseline hero on the same seed: what a sound player makes here. */
export function runBaseline(numHands: number, seed: number, depthBB = 100) {
  return runStrategy('base', c => c.base!, numHands, seed, depthBB, 1, { baselineProfile: BASELINE, styleRead: config.strategy.heroStyle, ...tableOptsFromEnv() }).bb100
}

function main() {
  const args = process.argv.slice(2).filter(a => !a.endsWith('coach-probe.ts'))
  const hands = parseInt(args[0] ?? '30000', 10)
  const seeds = (args[1] ?? '20260712,999,7,4242,11,23,101,555').split(',').map(s => parseInt(s, 10))
  const tags = args[2] === 'tags'
  // Stack depth in big blinds (every stack is reset to it each hand): `yarn probe:coach 8000 1,2,3,4 - 8`
  const depth = parseInt(args[3] ?? '100', 10)
  let sumCoach = 0
  let sumBase = 0
  for (const seed of seeds) {
    const r = runCoach(hands, seed, depth, tags)
    const b = runBaseline(hands, seed, depth)
    sumCoach += r.bb100
    sumBase += b
    console.log(`seed ${String(seed).padEnd(9)} coach ${r.bb100.toFixed(1).padStart(7)} bb/100   solid baseline ${b.toFixed(1).padStart(7)} bb/100`)
    if (tags) {
      const rows = Object.entries(r.tagStats).map(([k, v]) => ({ k, n: v.n, bb100: v.net / 2 / hands * 100 })).sort((x, y) => x.bb100 - y.bb100)
      for (const row of rows.filter(x => Math.abs(x.bb100) >= 1).slice(0, 60)) console.log(`   ${row.bb100.toFixed(1).padStart(7)}  n=${String(row.n).padStart(5)}  ${row.k}`)
    }
  }
  console.log(`mean      coach ${(sumCoach / seeds.length).toFixed(1).padStart(7)} bb/100   solid baseline ${(sumBase / seeds.length).toFixed(1).padStart(7)} bb/100   (${hands} hands x ${seeds.length} seeds)`)
}

// Importing exploit-probe needs VITEST set (see above), so this file's own CLI
// is switched on by a variable of its own: `yarn probe:coach` sets both.
if (process.env.COACH_PROBE) main()
