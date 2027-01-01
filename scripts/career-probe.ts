/**
 * Career probe: does each stake play harder than the one below it?
 *
 * Two heroes sit at a six-handed table drawn from each tier's roster, with
 * that tier's share of studied play (config career.studied): the solid
 * baseline, and a hero who does what the coach says, who stands in for a
 * strong player. What each makes is the difficulty of the tier.
 *
 *   yarn probe:career                    # every tier, solid hero, 8 seeds x 2,500 hands
 *   yarn probe:career coach 2500 16 6    # hero, hands, seeds, one tier
 *   FIRST_SEED=9001 STUDIED=0 yarn probe:career
 *
 * HANDS_OUT=dir also writes every hand's result there, for `yarn probe:career-odds`.
 *
 * STUDIED overrides the share. The coach is about fifty times slower to
 * simulate than the bots' own rules, so run one tier per process.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { runStrategy } from './exploit-probe'
import { coachDecision } from './coach-probe'
import { BASELINE } from './composite-probe'
import config from '../holdem.config'

export type CareerHero = 'solid' | 'coach'

/** One seed at one tier: five opponents from the roster, a different five by seed. */
export function runTier(tier: number, hero: CareerHero, hands: number, seed: number, studiedShare = config.career.studied[tier] ?? 0, onHand?: (netBB: number) => void): number {
  const names = [...config.career.tiers[tier]!]
  while (names.length > config.career.playerCount - 1) names.splice(seed % names.length, 1)
  return runStrategy(`tier ${tier}`, hero === 'coach' ? c => coachDecision(c) : c => c.base!, hands, seed, config.career.buyInBB, 1, {
    baselineProfile: BASELINE, styleRead: config.strategy.heroStyle, pairedDecks: true,
    tableSize: config.career.playerCount, roster: names, studiedShare, onHand,
  }).bb100
}

function main() {
  const args = process.argv.slice(2).filter(a => !a.endsWith('career-probe.ts'))
  const hero = (args[0] ?? 'solid') as CareerHero
  const hands = parseInt(args[1] ?? '2500', 10)
  const seeds = parseInt(args[2] ?? '8', 10)
  const first = parseInt(process.env.FIRST_SEED ?? '1001', 10)
  const share = process.env.STUDIED !== undefined ? parseFloat(process.env.STUDIED) : undefined
  for (const tier of args[3] ? [parseInt(args[3], 10)] : Object.keys(config.career.tiers).map(Number)) {
    const x = Array.from({ length: seeds }, (_, i) => {
      const nets: number[] = []
      const bb100 = runTier(tier, hero, hands, first + i, share, n => nets.push(Math.round(n * 100) / 100))
      if (process.env.HANDS_OUT) {
        mkdirSync(process.env.HANDS_OUT, { recursive: true })
        writeFileSync(`${process.env.HANDS_OUT}/${hero}-${tier}-${first + i}.json`, JSON.stringify(nets))
      }
      return bb100
    })
    const m = x.reduce((a, b) => a + b, 0) / seeds
    const se = Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(seeds - 1, 1) / seeds)
    console.log(`tier ${tier}  ${hero.padEnd(6)} studied ${(share ?? config.career.studied[tier] ?? 0).toFixed(2)}  ${m.toFixed(1).padStart(7)} ± ${se.toFixed(1)} bb/100`)
  }
}

if (process.env.CAREER_PROBE) main()
