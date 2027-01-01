/**
 * Career odds: how often does a career reach Nosebleed, and how often does it
 * go broke?
 *
 * Plays whole careers under the game's own rules (app/utils/careerRules.ts).
 * Each hand's result is drawn from hands the career probe really played at
 * that stake, so the swings are the simulator's, not an assumed bell curve.
 * Every career first redraws which of the probe's seeds it learns from; the
 * range printed is what that uncertainty in the win rates does to the answer.
 *
 *   HANDS_OUT=/tmp/hands yarn probe:career solid 10000 24
 *   yarn probe:career-odds /tmp/hands solid
 *   yarn probe:career-odds /tmp/hands solid 300 10   # hands a session, buy-ins to move up
 *   yarn probe:career-odds /tmp/hands solid 100 5 250 # and the starting bankroll in dollars
 *
 * A session is 100 hands unless given, or ends when the stack is gone. Career
 * ends: Nosebleed reached, broke, or 30,000 hands.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { evaluateMovement, freshCareer, isBust, settleSession, startSession, type CareerConfig } from '../app/utils/careerRules'
import { mulberry32 } from '../app/utils/rng'
import config from '../holdem.config'

/** What one hand at a tier won or lost, in big blinds. */
export type DrawHand = (tier: number, rng: () => number) => number
export interface CareerEnd { end: 'top' | 'bust' | 'neither'; hands: number }

export function playCareer(draw: DrawHand, rng: () => number, sessionHands = 100, cfg: CareerConfig = config.career, cap = 30_000): CareerEnd {
  const stakes = config.stakes
  const top = Math.max(...stakes.map(s => s.level))
  let state = freshCareer(cfg, '')
  while (state.totalHands < cap) {
    state = startSession(state, cfg, stakes, '')
    const tier = state.currentTier
    const bb = stakes.find(s => s.level === tier)!.bb
    let stack = cfg.buyInBB
    let hands = 0
    while (hands < sessionHands && stack > 0) {
      stack = Math.max(0, stack + draw(tier, rng))
      hands++
    }
    state = { ...settleSession(state, stack * bb, hands, stack > 0 ? 'leave' : 'felted', ''), sessions: [] }
    if (isBust(state, cfg, stakes)) return { end: 'bust', hands: state.totalHands }
    state = evaluateMovement(state, cfg, stakes).state
    if (state.currentTier === top) return { end: 'top', hands: state.totalHands }
  }
  return { end: 'neither', hands: state.totalHands }
}

function main() {
  const [dir, hero = 'solid', session = '100', buyIns, start] = process.argv.slice(2).filter(a => !a.endsWith('career-odds.ts'))
  if (!dir) throw new Error('usage: yarn probe:career-odds DIR [solid|coach] [hands a session] [buy-ins to move up] [starting bankroll]')
  const cfg = { ...config.career, promoteBuyIns: buyIns ? Number(buyIns) : config.career.promoteBuyIns, startingBankroll: start ? Number(start) : config.career.startingBankroll }
  const pools: Record<number, number[][]> = {}
  for (const f of readdirSync(dir).filter(f => f.startsWith(`${hero}-`)).sort()) {
    ;(pools[Number(f.split('-')[1])] ??= []).push(JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as number[])
  }
  const rng = mulberry32(1)
  const pick = <T>(xs: T[]) => xs[Math.floor(rng() * xs.length)]!
  const GROUPS = 200
  const CAREERS = 50
  const tops: number[] = []
  const busts: number[] = []
  const climb: number[] = []
  const ruin: number[] = []
  for (let g = 0; g < GROUPS; g++) {
    const seeds: Record<number, number[][]> = {}
    for (const t of Object.keys(pools).map(Number)) seeds[t] = pools[t]!.map(() => pick(pools[t]!))
    let top = 0
    let bust = 0
    for (let c = 0; c < CAREERS; c++) {
      const r = playCareer(tier => pick(pick(seeds[tier]!)), rng, Number(session), cfg)
      if (r.end === 'top') { top++; climb.push(r.hands) }
      if (r.end === 'bust') { bust++; ruin.push(r.hands) }
    }
    tops.push(top / CAREERS * 100)
    busts.push(bust / CAREERS * 100)
  }
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length
  const at = (x: number[], q: number) => [...x].sort((a, b) => a - b)[Math.floor(q * (x.length - 1))] ?? NaN
  const show = (x: number[]) => `${mean(x).toFixed(1)}% (90% of groups ${at(x, 0.05).toFixed(0)}-${at(x, 0.95).toFixed(0)}%)`
  for (const t of Object.keys(pools).map(Number)) {
    const all = pools[t]!.flat()
    const m = mean(all)
    const sd = Math.sqrt(mean(all.map(v => (v - m) ** 2)))
    console.log(`tier ${t}  ${all.length} hands  ${(m * 100).toFixed(1)} bb/100 ± ${(sd * 100 / Math.sqrt(all.length)).toFixed(1)}  swing ${(sd * 10).toFixed(0)} bb per 100 hands`)
  }
  console.log(`${hero}, sessions of ${session}, move up at ${cfg.promoteBuyIns}, start $${cfg.startingBankroll}: Nosebleed ${show(tops)}, median ${at(climb, 0.5)} hands; broke ${show(busts)}, median ${at(ruin, 0.5)} hands, within 1,000 hands ${(ruin.filter(h => h <= 1000).length / (GROUPS * CAREERS) * 100).toFixed(0)}%`)
}

if (process.env.CAREER_ODDS) main()
