/**
 * Leak probe: degenerate lines at the tables the other probes never sat at.
 *
 * The exploit and composite probes play eight-handed with equal stacks at
 * 100, 25 and 20 big blinds. A reviewer who left that table found the bots
 * beaten by shoving any two cards: with the hero covering shorter bots (they
 * sized up the bet as if they had the chips to call all of it), short-handed
 * at any depth, and at a full table around 30 big blinds; and by a bet of
 * one big blind, which folded out every unpaired hand.
 *
 * Each cell is a line, a table size, the bots' stack and the hero's stack.
 * The hero is the solid baseline (Solid Sam's own logic) plus the line, on
 * the same seeds as the baseline alone, so the figure to judge is the
 * difference: what the line earns that sound play does not.
 *
 *   yarn probe:leaks                       # 8 seeds x 10,000 hands, every cell
 *   yarn probe:leaks 10000 2001,2002,2003  # hands, seeds
 *   yarn probe:leaks 10000 - jam           # only cells whose name contains "jam"
 */
import { handStrength } from '../app/utils/handAnalysis'
import { runStrategy, STRATEGIES, type ProbeCtx } from './exploit-probe'
import type { BotAction } from '../app/utils/botDecision'
import { BASELINE } from './composite-probe'
import { handPercentile } from '../app/utils/ranges'
import config from '../holdem.config'

type Fn = (c: ProbeCtx) => BotAction
const jam = (c: ProbeCtx): BotAction => ({ type: 'raise', amount: c.chips + c.playerBet })

export const LINES: Record<string, Fn> = {
  'open-jam': STRATEGIES['open-jam']!,
  '3bet-jam': STRATEGIES['3bet-jam']!,
  /** Sound play, but a bet of one big blind wherever it would have checked after the flop. */
  'bet-1bb': c => (c.street !== 'preflop' && c.toCall === 0 && c.base!.type === 'check' && c.chips > 0
    ? { type: 'raise', amount: c.playerBet + Math.min(c.bb, c.chips) }
    : c.base!),
  /** The same on the river only. */
  'bet-1bb-river': c => (c.street === 'river' && c.toCall === 0 && c.base!.type === 'check' && c.chips > 0
    ? { type: 'raise', amount: c.playerBet + Math.min(c.bb, c.chips) }
    : c.base!),
  /** Shove any two first in with two or fewer players behind; otherwise shove the top 15% and call shoves with the top 8%. */
  'jam-late': (c) => {
    if (c.street !== 'preflop') return c.toCall === 0 ? { type: 'check' } : { type: 'call' }
    const p = handPercentile(c.holeCards)
    if (c.raiseLevel === 0 && c.preflopCallers === 0 && c.toActBehind <= 2) return jam(c)
    if (c.raiseLevel === 0) return p <= 0.15 ? jam(c) : (c.toCall === 0 ? { type: 'check' } : { type: 'fold' })
    return p <= 0.08 ? jam(c) : { type: 'fold' }
  },
  /** Sound play, but shove any river checked to the hero in last position. */
  'river-shove-ip': c => (c.street === 'river' && c.toCall === 0 && c.toActBehind === 0 && c.base!.type === 'check' && c.chips > 0 ? jam(c) : c.base!),
  /** Sound play, but shove any flop the baseline would have checked. */
  'flop-shove': c => (c.street === 'flop' && c.toCall === 0 && c.base!.type === 'check' && c.chips > 0 ? jam(c) : c.base!),
  /** Sound play, but shove the flop with the pairs and better it would have bet. It earns if the bots call flop shoves too lightly. */
  'flop-shove-value': c => (c.street === 'flop' && c.toCall === 0 && c.base!.type === 'raise'
    && ['top-pair', 'two-pair', 'strong'].includes(handStrength(c.holeCards, c.community)) ? jam(c) : c.base!),
  /** Sound play, but shove any river the baseline would have checked. */
  'river-shove': c => (c.street === 'river' && c.toCall === 0 && c.base!.type === 'check' && c.chips > 0 ? jam(c) : c.base!),
  /** Sound play, but bet three quarters of the pot on any river it would have checked. */
  'river-75': c => (c.street === 'river' && c.toCall === 0 && c.base!.type === 'check' && c.chips > 0
    ? { type: 'raise', amount: Math.min(Math.max(Math.round(c.pot * 0.75), c.bb), c.chips) + c.playerBet }
    : c.base!),
  /**
   * Sound play, but fold one pair or less to a river bet of about 40% of the
   * pot or more (c.pot holds the bet). It earns only if the bots' river bets
   * are value too often: they do not bluff enough there.
   */
  'fold-river-pair': c => (c.street === 'river' && c.toCall >= 0.3 * c.pot && c.base!.type !== 'fold'
    && ['air', 'weak-pair', 'top-pair'].includes(handStrength(c.holeCards, c.community))
    ? { type: 'fold' }
    : c.base!),
  /** The opposite: call those bets with any pair the baseline would have folded. It earns if the bots bluff too much. */
  'call-river-pair': c => (c.street === 'river' && c.toCall >= 0.3 * c.pot && c.base!.type === 'fold'
    && handStrength(c.holeCards, c.community) !== 'air'
    ? { type: 'call' }
    : c.base!),
  /** Limp in with every hand the baseline would have raised first in. */
  'limp-all': c => (c.street === 'preflop' && c.raiseLevel === 0 && c.toCall > 0 && c.base!.type === 'raise' ? { type: 'call' } : c.base!),
}

export interface LeakCell {
  name: string
  line: string
  /** Players at the table, hero included. */
  table: number
  /** The bots' stack and the hero's, in big blinds, reset each hand. */
  botBB: number
  heroBB: number
  /** The most the line may earn over the baseline on the same seeds (bb/100). */
  bound: number
}

const cell = (line: string, table: number, botBB: number, heroBB = botBB, bound = 5): LeakCell =>
  ({ name: `${line} ${table}-handed bots ${botBB}bb${heroBB !== botBB ? ` hero ${heroBB}bb` : ''}`, line, table, botBB, heroBB, bound })

export const CELLS: LeakCell[] = [
  // The hero covers shorter bots
  cell('open-jam', 8, 15, 200), cell('open-jam', 8, 30, 200), cell('open-jam', 8, 50, 200),
  cell('3bet-jam', 8, 30, 200), cell('open-jam', 6, 30, 100), cell('3bet-jam', 8, 30, 100),
  cell('flop-shove', 8, 30, 300), cell('flop-shove', 6, 30), cell('flop-shove-value', 8, 30, 300), cell('flop-shove-value', 8, 30),
  cell('river-shove', 8, 30, 300), cell('river-shove', 8, 50, 300),
  // Short-handed, equal stacks
  cell('open-jam', 2, 13), cell('open-jam', 2, 30), cell('open-jam', 2, 50), cell('open-jam', 2, 100),
  cell('open-jam', 3, 30), cell('open-jam', 3, 50), cell('open-jam', 4, 30),
  cell('open-jam', 6, 30), cell('3bet-jam', 6, 30), cell('3bet-jam', 6, 40),
  // A full table between the gated depths
  cell('3bet-jam', 8, 30), cell('open-jam', 8, 30), cell('3bet-jam', 8, 40),
  // Push/fold, short-handed
  cell('jam-late', 2, 8), cell('jam-late', 2, 11), cell('jam-late', 3, 8), cell('jam-late', 4, 8),
  // A short hero among deep stacks
  cell('open-jam', 8, 100, 5), cell('open-jam', 6, 100, 5),
  // Tiny bets
  cell('bet-1bb', 8, 100), cell('bet-1bb-river', 8, 100), cell('bet-1bb', 6, 100),
  // River shove in position, and limping
  cell('river-shove-ip', 8, 100), cell('limp-all', 8, 100),
  // River bets at 40bb (Round 18), then folding and calling with one
  // pair against the bots' river bets (Round 17: both should earn little)
  cell('river-75', 8, 40), cell('river-75', 6, 40),
  cell('fold-river-pair', 2, 100), cell('fold-river-pair', 3, 100), cell('fold-river-pair', 6, 100), cell('fold-river-pair', 8, 100),
  cell('call-river-pair', 2, 100), cell('call-river-pair', 3, 100), cell('call-river-pair', 6, 100), cell('call-river-pair', 8, 100),
]

export interface LeakResult { cell: LeakCell; line: number; base: number; delta: number; se: number; seeds: number }

export function runCell(c: LeakCell, hands: number, seeds: number[]): LeakResult {
  const fn = LINES[c.line]
  if (!fn) throw new Error(`unknown line ${c.line}`)
  const opts = { baselineProfile: BASELINE, styleRead: config.strategy.heroStyle, tableSize: c.table, heroDepthBB: c.heroBB }
  const lines: number[] = []
  const bases: number[] = []
  for (const seed of seeds) {
    lines.push(runStrategy(c.name, fn, hands, seed, c.botBB, 1, opts).bb100)
    bases.push(runStrategy('base', x => x.base!, hands, seed, c.botBB, 1, opts).bb100)
  }
  const mean = (x: number[]) => x.reduce((a, b) => a + b, 0) / x.length
  const d = lines.map((x, i) => x - bases[i]!)
  const md = mean(d)
  const se = d.length > 1 ? Math.sqrt(d.reduce((a, x) => a + (x - md) ** 2, 0) / (d.length - 1) / d.length) : 0
  return { cell: c, line: mean(lines), base: mean(bases), delta: md, se, seeds: seeds.length }
}

function main() {
  const args = process.argv.slice(2).filter(a => !a.endsWith('leak-probe.ts'))
  const hands = parseInt(args[0] ?? '10000', 10)
  const seeds = (args[1] && args[1] !== '-' ? args[1] : '1001,1002,1003,1004,1005,1006,1007,1008').split(',').map(s => parseInt(s, 10))
  const filter = args[2]
  console.log(`bb/100, ${hands} hands x ${seeds.length} seeds. "over" is the line minus the solid baseline on the same seeds.`)
  console.log(`${'cell'.padEnd(46)}${'line'.padStart(9)}${'baseline'.padStart(10)}${'over'.padStart(9)}  ±SE`)
  for (const c of CELLS) {
    if (filter && !c.name.includes(filter)) continue
    const r = runCell(c, hands, seeds)
    const flag = r.delta - 2 * r.se > c.bound ? '  LEAK' : r.delta > c.bound ? '  ?' : ''
    console.log(`${c.name.padEnd(46)}${r.line.toFixed(1).padStart(9)}${r.base.toFixed(1).padStart(10)}${(r.delta >= 0 ? '+' : '') + r.delta.toFixed(1).padStart(8)}  ±${r.se.toFixed(1)}${flag}`)
  }
}

if (process.env.LEAK_PROBE) main()
