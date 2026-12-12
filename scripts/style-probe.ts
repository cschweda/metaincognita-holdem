/**
 * Style probe — do the bots adapt to how the hero plays, and can the
 * adaptation be turned against them?
 *
 * Each hero plays the same seeds twice at the pro table: once with the bots
 * blind to the hero's style, once with the read on (utils/heroStyle.ts, as
 * at the live table). Both runs deal the same cards hand for hand
 * (pairedDecks), so the difference is the adaptation and little else.
 *
 * A sound adaptation never pays the hero: no style may win more with the
 * read on than off, beyond noise. That includes heroes built to abuse it —
 * the gear-shifters, who earn a tight read and then play loose, or the
 * reverse — and the whole exploit battery.
 *
 * Usage:
 *   yarn probe:style                    # 20000 hands x 8 seeds, every hero
 *   yarn probe:style 20000 16 nit,LAG   # hands, seeds, name prefixes (=name for an exact match)
 */
import { tableOptsFromEnv, runStrategy, STRATEGIES, type ProbeCtx, type ProbeOpts } from './exploit-probe'
import { coachDecision } from './coach-probe'
import { BASELINE } from './composite-probe'
import config from '../holdem.config'
import type { BotAction, BotProfile } from '../app/utils/botDecision'
import { bestHand } from '../app/utils/handAnalysis'

const persona = (n: string): BotProfile => {
  const { name: _n, tiltMultiplier: _t, consistency: _c, leak: _l, ...rest } = config.personas.find(p => p.name === n)!
  return rest
}
export const NIT: BotProfile = { ...BASELINE, vpip: 0.13, pfr: 0.11, aggression: 0.95, bluffFreq: 0.03, threeBetFreq: 0.03 }
export const MANIAC: BotProfile = { ...BASELINE, vpip: 0.48, pfr: 0.40, aggression: 2.0, bluffFreq: 0.32, threeBetFreq: 0.22, fourBetFreq: 0.12 }
const LAG = persona('Dom Twan')

export interface StyleHero {
  /** The hero's decision; `c.base` is the profile's own decision when a profile is set. */
  fn: (c: ProbeCtx) => BotAction
  profile?: BotProfile
  profileAt?: (hand: number) => BotProfile
}
const asProfile = (profile: BotProfile): StyleHero => ({ fn: c => c.base!, profile })
/** `a` for `na` hands, then `b` for `nb`, repeating: earns one read and plays the other style into it. */
const gears = (a: BotProfile, na: number, b: BotProfile, nb: number): StyleHero =>
  ({ fn: c => c.base!, profileAt: h => (h % (na + nb) < na ? a : b) })

export const STYLE_HEROES: Record<string, StyleHero> = {
  'coach': { fn: c => coachDecision(c), profile: BASELINE },
  'solid': asProfile(BASELINE),
  'nit': asProfile(NIT),
  'TAG': asProfile(persona('Hill Phellmuth')),
  'LAG': asProfile(LAG),
  'LAG-3bet': asProfile(persona('Wild Wendy')),
  'loose-passive': asProfile(persona('Calling Carl')),
  'maniac': asProfile(MANIAC),
  // Built to abuse the read
  'gears nit>maniac 150/50': gears(NIT, 150, MANIAC, 50),
  'gears nit>LAG 60/30': gears(NIT, 60, LAG, 30),
  'gears maniac>nit 100/100': gears(MANIAC, 100, NIT, 100),
  'gears nit>maniac 300/300': gears(NIT, 300, MANIAC, 300),
  // Earns one read before the flop and plays against it after: the nit who
  // bets every time it is checked to, and the loose player who bets only
  // two pair or better.
  'image tight, bets any two': {
    profile: NIT,
    fn: c => (c.street !== 'preflop' && c.toCall === 0 && c.chips > 0
      ? { type: 'raise', amount: Math.min(Math.max(Math.round(c.pot * 0.66), c.bb), c.chips) }
      : c.base!),
  },
  'image loose, bets only strong': {
    profile: LAG,
    fn: (c) => {
      if (c.street === 'preflop') return c.base!
      const strong = (bestHand(c.holeCards, c.community)?.rank ?? 0) >= 2
      if (c.toCall === 0) return strong ? { type: 'raise', amount: Math.min(Math.max(Math.round(c.pot * 0.75), c.bb), c.chips) } : { type: 'check' }
      return strong ? { type: 'call' } : c.base!
    },
  },
  ...Object.fromEntries(Object.entries(STRATEGIES).map(([k, fn]) => [`exploit ${k}`, { fn } as StyleHero])),
}

type ReadShare = { tight: number; loose: number }
export interface StyleResult {
  name: string; off: number; on: number; delta: number; se: number; seeds: number; hands: number
  /** Share of hands on which each part of the read was on, tight and loose. */
  reads: { looseness: ReadShare; reraiseLean: ReadShare; betLean: ReadShare }
  /** First-in raises from the cutoff and button, as the tracker counted them at the end of the run. */
  stealRate: number
}

/** One hero, read off and on, over the same seeds and the same cards. */
export function runStyleHero(name: string, hero: StyleHero, hands: number, seeds: number[], depthBB = 100): StyleResult {
  const base: ProbeOpts = { baselineProfile: hero.profile, baselineProfileAt: hero.profileAt, pairedDecks: true, ...tableOptsFromEnv() }
  const reads = { looseness: { tight: 0, loose: 0 }, reraiseLean: { tight: 0, loose: 0 }, betLean: { tight: 0, loose: 0 } }
  const offs: number[] = []
  const ons: number[] = []
  let stealRate = 0
  for (const seed of seeds) {
    offs.push(runStrategy(name, hero.fn, hands, seed, depthBB, 1, { ...base, styleRead: config.strategy.heroStyle, styleTrackOnly: true }).bb100)
    const on = runStrategy(name, hero.fn, hands, seed, depthBB, 1, { ...base, styleRead: config.strategy.heroStyle })
    ons.push(on.bb100)
    stealRate += (on.styleState.slow.stealChances > 0 ? on.styleState.slow.steals / on.styleState.slow.stealChances : 0) / seeds.length
    for (const k of ['looseness', 'reraiseLean', 'betLean'] as const) {
      reads[k].tight += on.styleReadStats[k].tight / on.styleReadStats.hands / seeds.length
      reads[k].loose += on.styleReadStats[k].loose / on.styleReadStats.hands / seeds.length
    }
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  const ds = ons.map((x, i) => x - offs[i]!)
  const d = mean(ds)
  const se = ds.length > 1 ? Math.sqrt(ds.reduce((a, x) => a + (x - d) ** 2, 0) / (ds.length - 1) / ds.length) : NaN
  return { name, off: mean(offs), on: mean(ons), delta: d, se, seeds: seeds.length, hands, reads, stealRate }
}

export const STYLE_SEEDS = [20260712, 999, 7, 4242, 11, 23, 101, 555, 31337, 2718, 1618, 8675309, 42, 1234, 777, 90210]

function main() {
  // Tuning: HS='{"postflopCallLoose":0}' overrides strategy.heroStyle for this run
  if (process.env.HS) Object.assign(config.strategy.heroStyle, JSON.parse(process.env.HS))
  const args = process.argv.slice(2).filter(a => !a.endsWith('style-probe.ts'))
  const hands = parseInt(args[0] ?? '20000', 10)
  // Past the named seeds, more are generated; SKIP=16 starts after them (a fresh, independent sample)
  const skip = parseInt(process.env.SKIP ?? '0', 10)
  const seeds = Array.from({ length: parseInt(args[1] ?? '8', 10) }, (_, i) => STYLE_SEEDS[i + skip] ?? 1000003 * (i + skip) + 17)
  const only = args[2]?.split(',')
  const depth = parseInt(args[3] ?? '100', 10)
  const pct = (x: ReadShare) => `${(x.tight * 100).toFixed(0).padStart(3)}%/${(x.loose * 100).toFixed(0).padStart(3)}%`
  console.log(`bb/100, ${hands} hands x ${seeds.length} seeds, ${depth}bb. Reads: share of hands read tight/loose.`)
  console.log(`${'hero'.padEnd(28)} read off   read on  change  ±SE    hands played  re-raises  bets`)
  for (const [name, hero] of Object.entries(STYLE_HEROES)) {
    if (only && !only.some(o => (o.startsWith('=') ? name === o.slice(1) : name.startsWith(o)))) continue
    const r = runStyleHero(name, hero, hands, seeds, depth)
    console.log(`${name.padEnd(28)} ${r.off.toFixed(1).padStart(8)} ${r.on.toFixed(1).padStart(9)} ${((r.delta >= 0 ? '+' : '') + r.delta.toFixed(1)).padStart(7)} ±${r.se.toFixed(1).padEnd(5)} ${pct(r.reads.looseness)}  ${pct(r.reads.reraiseLean)}  ${pct(r.reads.betLean)}  steal ${(r.stealRate * 100).toFixed(0)}%`)
  }
}

if (process.env.STYLE_PROBE) main()
