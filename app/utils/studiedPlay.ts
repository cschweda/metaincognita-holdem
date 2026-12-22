/**
 * Studied play: what the coach would do with a bot's cards.
 *
 * The coach is the strongest player in the project (it beats a table of the
 * bots by 25 to 38 bb/100 six-handed). At the higher career stakes a bot
 * makes its play for a share of its decisions (config career.studied) and
 * its own persona's for the rest, so the table gets harder while each bot
 * still plays like itself most of the time.
 *
 * It sees what the bot sees: its own two cards, the board so far and the
 * betting. It is given no read on anyone, the hero included.
 */
import { analyzeHand } from './handAnalysis'
import { coachAdvice, spotSeed } from './coach'
import { handPercentile } from './ranges'
import { mulberry32 } from './rng'
import type { BotAction, DecisionContext } from './botDecision'

export function studiedAction(ctx: DecisionContext): BotAction | null {
  if (!ctx.holeCards) return null
  const preflop = ctx.street === 'preflop'
  const community = ctx.community ?? []
  if (!preflop && community.length < 3) return null
  const opponents = Math.max(ctx.numActivePlayers - 1, 1)
  const raises = preflop ? ctx.raiseLevel ?? 0 : 0
  const callers = ctx.preflopCallers ?? 0
  const analysis = analyzeHand(ctx.holeCards, community, ctx.street, opponents, ctx.position ?? '', ctx.toCall,
    mulberry32(spotSeed(ctx.holeCards, community, opponents)), ctx.pot, { heroChips: ctx.chips, bb: ctx.bb })
  const advice = coachAdvice(analysis, {
    street: ctx.street, position: ctx.position ?? '', pot: ctx.pot, toCall: ctx.toCall,
    heroBet: ctx.playerBet, heroChips: ctx.chips, bb: ctx.bb,
    minRaise: Math.max(ctx.currentBet * 2, ctx.bb * 2), canRaise: true,
    opponent: null, opponentsInHand: opponents,
    preflop: preflop
      ? { raises, limpers: raises === 0 ? callers : 0, callers: raises > 0 ? callers : 0, heroRaised: !!ctx.wasPreflopRaiser, allIns: ctx.facingAllIn ? 1 : 0 }
      : undefined,
    // Chips in front and still something to call: the bot was raised here
    raisesFaced: !preflop && ctx.toCall > 0 && ctx.playerBet > 0 ? 1 : 0,
    handPct: handPercentile(ctx.holeCards),
    tablePlayers: ctx.tablePlayers,
  })
  if (advice.action === 'RAISE' && advice.raiseTo !== undefined && advice.raiseTo > ctx.currentBet) {
    return { type: 'raise', amount: Math.min(Math.round(advice.raiseTo), ctx.chips + ctx.playerBet) }
  }
  if (ctx.toCall <= 0) return { type: 'check' }
  return advice.action === 'FOLD' ? { type: 'fold' } : { type: 'call' }
}
