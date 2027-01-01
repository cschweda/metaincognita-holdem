/**
 * Shared game engine — betting round orchestration, action processing,
 * street advancement, and hero action handlers. Used by both index.vue
 * and replay.vue with customizable bot decision and end-hand callbacks.
 */
import { displayCard } from '~/utils/cards'
import type { Card } from '~/utils/cards'
import { chenScore, chenPlusScore, bestHand, detectDraws, HAND_RANK_NAMES } from '~/utils/handAnalysis'
import config from '@config'
import { getTableDynamics as sharedTableDynamics } from '~/utils/gameSimulation'
import { applyEngineAction, startBettingRound } from '~/utils/bettingEngine'
import { uncalledBet } from '~/utils/sidePots'
import { canRevealBotThinking } from '~/utils/thinkingInsight'
import { logDecision } from '~/utils/devHandLog'
import { effectiveTiltSeverity } from '~/utils/botDecision'
import { createTableReadState, noteTableAction, finishTableHand, readTable } from '~/utils/tableReads'
import type { TableReads } from '~/utils/tableReads'
import type { BettingRound } from '~/utils/bettingEngine'
import type { useGameState, PlayerState } from '~/composables/useGameState'

export interface GameEngineOptions {
  gameState: ReturnType<typeof useGameState>
  bb: Ref<number>
  sb: Ref<number>
  positions: Ref<string[]>
  makeBotDecision: (p: PlayerState, raiseLevel: number, streetContext?: {
    wasPreflopRaiser: boolean
    preflopCallers: number
    checkedThisStreet?: boolean
    streetHistory?: { flop?: string; turn?: string }
    tableDynamics?: { dominantPlayerId?: number; dominantWinRate: number; myRecentWinRate: number; avgStackDepth: number; handsInWindow: number }
    tableReads?: TableReads
  }) => { type: string; amount?: number }
  onEndHand: () => void
  onHeroActivity?: () => void
  botDelay?: { min: number; max: number; heroFoldedMin: number; heroFoldedMax: number }
  /** Study mode: show the bot's thinking insight even while the hero is still in the hand (reveals hidden information). */
  studyMode?: () => boolean
}

export function useGameEngine(options: GameEngineOptions) {
  const { gameState: gs, bb, sb, positions, makeBotDecision, onEndHand, onHeroActivity } = options
  const botDelay = options.botDelay ?? { min: 800, max: 2000, heroFoldedMin: 150, heroFoldedMax: 350 }
  const paused = ref(false)

  // Timeout tracking for cleanup on unmount / game teardown. The epoch
  // invalidates async betting loops that are parked on an awaited sleep when
  // cleanup fires — clearing timers alone can't stop a loop already past one.
  const pendingTimeouts: ReturnType<typeof setTimeout>[] = []
  let epoch = 0
  function scheduleTimeout(fn: () => void, ms: number) {
    const id = setTimeout(() => {
      const idx = pendingTimeouts.indexOf(id)
      if (idx >= 0) pendingTimeouts.splice(idx, 1)
      fn()
    }, ms)
    pendingTimeouts.push(id)
    return id
  }
  function cleanup() {
    epoch++
    for (const id of pendingTimeouts) clearTimeout(id)
    pendingTimeouts.length = 0
    // Every caller abandons the in-flight hand, so its partial bet/check
    // tally must not leak into the next hand's sample (resetTableReads()
    // still replaces the whole window, not just the current hand).
    tableReadState.current = { bets: 0, checks: 0 }
  }

  // Tracked, pausable sleep: the timer is cancellable by cleanup(), and when
  // pauseRef is set the promise holds until unpaused (used for TV-mode pause
  // and for freezing bots while the page is deactivated).
  function sleep(ms: number, pauseRef?: Ref<boolean>): Promise<void> {
    return new Promise(resolve => {
      scheduleTimeout(async () => {
        if (pauseRef?.value) {
          await new Promise<void>(unpause => {
            const stop = watch(pauseRef, (v) => { if (!v) { stop(); unpause() } })
          })
        }
        resolve()
      }, ms)
    })
  }

  // Track preflop raise level for escalation
  let preflopRaiseLevel = 0

  // Street awareness — track per-player actions and preflop aggressor
  let preflopRaiserId = -1  // seat id of last preflop raiser
  let preflopCallerCount = 0
  const playerStreetActions = new Map<number, {
    flop?: 'bet' | 'call' | 'check' | 'raise' | 'fold'
    turn?: 'bet' | 'call' | 'check' | 'raise' | 'fold'
    river?: 'bet' | 'call' | 'check' | 'raise' | 'fold'
  }>()

  // Table Flow — rolling window of recent hand winners
  const TABLE_FLOW_WINDOW = 20
  const recentWinnerIds: number[] = []

  // Table reads — public table-wide signals over a rolling window (utils/tableReads.ts)
  let tableReadState = createTableReadState()
  function resetTableReads() { tableReadState = createTableReadState() }

  function getTableDynamics(botId: number) {
    return sharedTableDynamics(
      recentWinnerIds,
      gs.playerStates.value.filter(p => !p.eliminated).map(p => p.chips),
      bb.value,
      botId,
      config.tableFlow.minHands,
    )
  }

  function findSeatByPosition(label: string): number {
    return positions.value.findIndex(p => p === label || p.includes(label))
  }

  function postBlindsAndStartBetting() {
    const sbSeat = findSeatByPosition('SB')
    const bbSeat = findSeatByPosition('BB')

    if (sbSeat >= 0) {
      const p = gs.playerStates.value[sbSeat]
      const amt = Math.min(sb.value, p.chips)
      p.chips -= amt
      p.betThisRound = amt
      p.totalInvested += amt
      p.lastAction = 'sb'
      p.currentBetAmount = amt
      gs.pot.value += amt
      if (p.id === 0) gs.heroTotalWagered.value += amt
    }

    if (bbSeat >= 0) {
      const p = gs.playerStates.value[bbSeat]
      const amt = Math.min(bb.value, p.chips)
      p.chips -= amt
      p.betThisRound = amt
      p.totalInvested += amt
      p.lastAction = 'bb'
      p.currentBetAmount = amt
      gs.pot.value += amt
      if (p.id === 0) gs.heroTotalWagered.value += amt
    }

    gs.currentBet.value = bb.value
    gs.lastRaiseIncrement.value = bb.value // initial raise increment = BB
    preflopRaiseLevel = 0 // no raises yet — blinds don't count
    preflopRaiserId = -1
    preflopCallerCount = 0
    playerStreetActions.clear()

    const preflopStart = (bbSeat + 1) % gs.playerStates.value.length
    scheduleTimeout(() => runBettingRound(preflopStart), 600)
  }

  // Bridge the reactive state to the shared rules module. Player objects are
  // mutated through their reactive proxies; scalar refs are snapshotted in and
  // written back after each engine call. needsToAct is shared by reference.
  function engineRound(): BettingRound {
    return {
      players: gs.playerStates.value,
      currentBet: gs.currentBet.value,
      lastRaiseIncrement: gs.lastRaiseIncrement.value,
      pot: gs.pot.value,
      bb: bb.value,
      needsToAct: gs.needsToAct.value,
      raiseClosed: gs.raiseClosed.value,
      fullBetLevel: gs.fullBetLevel.value,
    }
  }
  function writeBack(r: BettingRound) {
    gs.currentBet.value = r.currentBet
    gs.lastRaiseIncrement.value = r.lastRaiseIncrement
    gs.pot.value = r.pot
    gs.fullBetLevel.value = r.fullBetLevel ?? r.currentBet
  }

  /**
   * Apply a player action and return whether it reopens betting (full raise).
   * All betting legality (min-raise, half-raise rule, clamps, needsToAct)
   * lives in the shared bettingEngine module; this wrapper adds the UI/log
   * bookkeeping the live game needs.
   */
  function applyAction(p: PlayerState, action: { type: string; amount?: number }): boolean {
    const betBefore = p.betThisRound
    // TEMPORARY hand-log capture: the pot and stack as this player saw them,
    // before the action is applied. Every seat's every decision funnels
    // through here, hero included, so this is the one place that sees them all.
    const chipsBefore = p.chips
    const potBefore = gs.pot.value
    const toCallBefore = gs.currentBet.value - p.betThisRound
    const r = engineRound()
    const result = applyEngineAction(r, p.id,
      action.type === 'raise'
        ? { type: 'raise', amount: action.amount ?? 0 }
        : { type: action.type as 'fold' | 'check' | 'call' })
    writeBack(r)

    if (result.type === 'fold') {
      p.lastAction = 'fold'
      p.currentBetAmount = 0
      gs.handActionLog.value.push(`${p.name} folds`)
    } else if (result.type === 'check') {
      p.lastAction = 'check'
      p.currentBetAmount = 0
      gs.handActionLog.value.push(`${p.name} checks`)
    } else if (result.type === 'call') {
      if (p.id === 0) gs.heroTotalWagered.value += result.amount
      p.lastAction = 'call'
      p.currentBetAmount = result.amount
      gs.handActionLog.value.push(`${p.name} calls $${result.amount}`)
    } else if (result.type === 'raise') {
      if (p.id === 0) gs.heroTotalWagered.value += result.amount - betBefore
      // The first chips in after the flop are a bet, not a raise (the log line
      // stays "raises to": the export, the parsers and the stats read it)
      const opens = gs.street.value !== 'preflop' && toCallBefore <= 0 && betBefore === 0
      p.lastAction = result.isAllIn ? 'all-in' : opens ? 'bet' : 'raise'
      p.currentBetAmount = result.amount
      gs.handActionLog.value.push(
        result.isAllIn
          ? `${p.name} goes ALL-IN $${result.amount}`
          : `${p.name} raises to $${result.amount}`,
      )
      // Track escalation on preflop
      if (gs.street.value === 'preflop') {
        preflopRaiseLevel++
        preflopRaiserId = p.id
      }
    }

    // TEMPORARY: one console line per decision (utils/devHandLog.ts).
    logDecision({
      street: gs.street.value,
      name: p.name,
      position: positions.value[p.id] ?? '',
      isHero: p.isHero,
      holeCards: p.holeCards,
      board: gs.visibleCommunity.value,
      chipsBefore,
      chipsAfter: p.chips,
      pot: potBefore,
      toCall: Math.max(toCallBefore, 0),
      bb: bb.value,
      action: result.type,
      amount: result.type === 'raise' ? result.amount - betBefore
        : result.type === 'call' ? result.amount : 0,
      raiseTo: result.type === 'raise' ? result.amount : 0,
      isAllIn: result.type === 'raise' ? !!result.isAllIn : false,
      tiltSeverity: effectiveTiltSeverity(p.tilt, p.tiltMultiplier),
    })

    // Track street actions for awareness
    const street = gs.street.value
    if (street === 'preflop' && (result.type === 'call')) {
      preflopCallerCount++
    }
    if (street !== 'preflop' && street !== 'showdown') {
      const existing = playerStreetActions.get(p.id) || {}
      const streetKey = street as 'flop' | 'turn' | 'river'
      if (result.type === 'raise') {
        existing[streetKey] = toCallBefore <= 0 && betBefore === 0 ? 'bet' : 'raise'
      } else {
        existing[streetKey] = result.type
      }
      playerStreetActions.set(p.id, existing)
    }

    // Table reads: bets/raises and checks are public table-wide signals
    if (result.type === 'raise') noteTableAction(tableReadState, 'bet')
    else if (result.type === 'check') noteTableAction(tableReadState, 'check')

    return result.reopened
  }

  /** Close the table-read sample for this hand, then hand off to the page. */
  /**
   * Hand back the part of the biggest bet nobody matched (utils/sidePots.ts).
   * Called when betting is over: at an all-in runout, so the pot on the table
   * is the pot being played for, and again when the hand ends (a second call
   * finds nothing left to return).
   */
  function returnUncalledBet() {
    const back = uncalledBet(gs.playerStates.value.filter(p => !p.eliminated))
    if (!back) return
    const p = gs.playerStates.value[back.id]
    if (!p) return
    p.chips += back.amount
    p.totalInvested -= back.amount
    gs.pot.value -= back.amount
    if (p.id === 0) gs.heroTotalWagered.value -= back.amount
  }

  function endHand() {
    finishTableHand(tableReadState, {
      sawFlop: gs.street.value !== 'preflop',
      showdown: gs.activePlayers.value.length > 1,
    }, config.strategy.tableReads.windowHands)
    onEndHand()
  }

  async function runBettingRound(startSeat: number, resume: boolean = false) {
    const gen = epoch // cleanup() during an awaited sleep invalidates this loop
    const count = gs.playerStates.value.length

    // A fresh street asks the shared engine who has to act. It returns nobody
    // when there is no one left to bet into (an all-in runout), in which case
    // the loop below falls straight through to the next street. This must NOT
    // be re-decided on resume: mid-round, a lone player with chips may still
    // owe an answer to the all-in that was just made (it used to be skipped,
    // so a shove against one remaining stack was never called or folded).
    if (!resume) {
      const r = engineRound()
      startBettingRound(r)
      gs.needsToAct.value = r.needsToAct
      gs.fullBetLevel.value = r.fullBetLevel ?? r.currentBet
    }

    let seat = startSeat
    // The real terminal condition is needsToAct becoming empty. The skip guard
    // below breaks ONLY if a full orbit passes with nobody able to act (a stuck
    // state) — unlike the old `loops >= count*4` cap, it can never truncate a
    // legitimate multi-raise, multiway betting round mid-action.
    let skips = 0

    while (gs.needsToAct.value.size > 0) {
      const p = gs.playerStates.value[seat]

      if (!gs.needsToAct.value.has(p.id)) {
        seat = (seat + 1) % count
        if (++skips > count) break
        continue
      }

      if (gs.activePlayers.value.length <= 1) break

      gs.activeSeat.value = seat

      if (p.isHero) {
        // Check for queued action (index.vue specific, handled via queuedAction ref outside engine)
        gs.waitingForHero.value = true
        return // Hero takes over
      }

      // Bot decision with thinking delay — show insight during the wait
      const heroOut = gs.playerStates.value[0]?.folded
      const delay = heroOut
        ? botDelay.heroFoldedMin + Math.random() * (botDelay.heroFoldedMax - botDelay.heroFoldedMin)
        : botDelay.min + Math.random() * (botDelay.max - botDelay.min)

      // Thinking insight reveals the bot's hidden hand: only once the hero is
      // out of the hand, or in study mode (information hygiene, Round 6 #6)
      if (canRevealBotThinking({ heroFolded: !!heroOut, studyMode: options.studyMode?.() ?? false })) {
        gs.botThinkingInsight.value = buildThinkingInsight(p, gs)
      }
      await sleep(delay, paused)
      if (gen !== epoch) return // game was torn down while this bot "thought"
      gs.botThinkingInsight.value = null

      const currentRaiseLevel = gs.street.value === 'preflop' ? preflopRaiseLevel : 0
      const currentStreet = gs.street.value as 'flop' | 'turn' | 'river'
      const playerActions = playerStreetActions.get(p.id)
      const checkedThisStreet = playerActions?.[currentStreet] === 'check'
      const action = makeBotDecision(p, currentRaiseLevel, {
        wasPreflopRaiser: p.id === preflopRaiserId,
        preflopCallers: preflopCallerCount,
        checkedThisStreet,
        streetHistory: playerStreetActions.get(p.id),
        tableDynamics: getTableDynamics(p.id),
        tableReads: readTable(tableReadState, config.strategy.tableReads),
      })
      // applyAction delegates to the shared engine, which owns all
      // needsToAct bookkeeping (actor removal + half-raise-aware reopens)
      applyAction(p, action)
      skips = 0 // an action occurred — reset the orbit guard

      if (gs.activePlayers.value.length <= 1) break

      seat = (seat + 1) % count
    }

    gs.activeSeat.value = -1
    gs.waitingForHero.value = false

    if (gs.activePlayers.value.length <= 1) {
      const delay = gs.playerStates.value[0]?.folded ? 300 : 1000
      scheduleTimeout(() => endHand(), delay)
      return
    }

    finishStreet()
  }

  /** Betting on this street is over: deal the next, or turn the hands up first if it was the last betting of the hand. */
  function finishStreet() {
    if (!gs.runout.value && gs.activePlayers.value.length > 1 && gs.activeNonAllIn.value.length <= 1 && gs.street.value !== 'river') {
      returnUncalledBet()
      gs.runout.value = true
    }
    const heroOut = gs.playerStates.value[0]?.folded
    scheduleTimeout(() => advanceStreet(), gs.runout.value ? runoutPause() : heroOut ? 200 : 800)
  }

  /** How long the board is held between cards of an all-in: long enough to read the hands and the odds. */
  const runoutPause = () => (gs.playerStates.value[0]?.folded ? 800 : 1600)

  function advanceStreet() {
    for (const p of gs.playerStates.value) {
      p.betThisRound = 0
      if (!p.folded) p.lastAction = null
    }
    gs.currentBet.value = 0
    gs.lastRaiseIncrement.value = bb.value // reset for new street
    preflopRaiseLevel = 0 // reset for postflop

    switch (gs.street.value) {
      case 'preflop':
        gs.street.value = 'flop'
        gs.handActionLog.value.push(
          `--- FLOP: ${gs.allCommunity.value.slice(0, 3).map(c => displayCard(c)).join(' ')} ---`,
        )
        break
      case 'flop':
        gs.street.value = 'turn'
        if (gs.allCommunity.value[3]) {
          gs.handActionLog.value.push(`--- TURN: ${displayCard(gs.allCommunity.value[3])} ---`)
        }
        break
      case 'turn':
        gs.street.value = 'river'
        if (gs.allCommunity.value[4]) {
          gs.handActionLog.value.push(`--- RIVER: ${displayCard(gs.allCommunity.value[4])} ---`)
        }
        break
      case 'river':
        gs.streetAtEnd.value = 'river' // save before changing — visibleCommunity depends on this
        gs.street.value = 'showdown'
        endHand()
        return
    }

    // All-in runout: if fewer than 2 players have chips, skip betting and deal next street
    if (gs.activeNonAllIn.value.length <= 1) {
      returnUncalledBet()
      // Auto-advance to next street (no betting possible)
      gs.runout.value = true
      scheduleTimeout(() => advanceStreet(), runoutPause())
      return
    }

    const count = gs.playerStates.value.length
    let startSeat = (gs.dealerSeat.value + 1) % count
    for (let i = 0; i < count; i++) {
      const p = gs.playerStates.value[startSeat]
      if (!p.folded && !p.eliminated && p.chips > 0) break
      startSeat = (startSeat + 1) % count
    }
    const delay = gs.playerStates.value[0]?.folded ? 150 : 600
    scheduleTimeout(() => runBettingRound(startSeat), delay)
  }

  // ─── Hero Actions ──────────────────────────────────────────────

  function handleFold() {
    onHeroActivity?.()
    if (!gs.hero.value) return
    applyAction(gs.hero.value, { type: 'fold' })
    gs.waitingForHero.value = false
    resumeBettingAfterHero()
  }

  function handleCheck() {
    onHeroActivity?.()
    if (!gs.hero.value) return
    applyAction(gs.hero.value, { type: 'check' })
    gs.waitingForHero.value = false
    resumeBettingAfterHero()
  }

  function handleCall(_amount?: number) {
    onHeroActivity?.()
    if (!gs.hero.value) return
    applyAction(gs.hero.value, { type: 'call' })
    gs.waitingForHero.value = false
    resumeBettingAfterHero()
  }

  function handleRaise(amount: number) {
    onHeroActivity?.()
    if (!gs.hero.value) return
    // Legality (stack clamp, min-raise, half-raise reopens) lives in the engine
    applyAction(gs.hero.value, { type: 'raise', amount })
    gs.waitingForHero.value = false
    resumeBettingAfterHero()
  }

  function resumeBettingAfterHero() {
    if (gs.activePlayers.value.length <= 1) {
      const delay = gs.playerStates.value[0]?.folded ? 300 : 1000
      scheduleTimeout(() => endHand(), delay)
      return
    }

    if (gs.needsToAct.value.size === 0) {
      gs.activeSeat.value = -1
      finishStreet()
      return
    }

    gs.activeSeat.value = -1 // the hero has acted; nobody is thinking until the next seat is up
    const nextSeat = (0 + 1) % gs.playerStates.value.length
    scheduleTimeout(() => runBettingRound(nextSeat, true), 400)
  }

  function recordHandWinner(winnerId: number) {
    recentWinnerIds.push(winnerId)
    if (recentWinnerIds.length > TABLE_FLOW_WINDOW) recentWinnerIds.shift()
  }

  return {
    findSeatByPosition,
    postBlindsAndStartBetting,
    applyAction,
    runBettingRound,
    advanceStreet,
    handleFold,
    handleCheck,
    handleCall,
    handleRaise,
    resumeBettingAfterHero,
    recordHandWinner,
    returnUncalledBet,
    resetTableReads,
    schedule: scheduleTimeout,
    cleanup,
    paused,
  }
}

/**
 * Build a snapshot of what the bot is "thinking about" for display during
 * the thinking delay. Computes Chen/Chen+, hand strength, board texture,
 * and reasoning factors based on the current game state.
 */
function buildThinkingInsight(
  p: PlayerState,
  gs: ReturnType<typeof import('~/composables/useGameState').useGameState>,
) {
  const factors: string[] = []
  const street = gs.street.value
  const community = gs.allCommunity.value
  const holeCards = p.holeCards
  const position = '' // position comes from outside, but we can derive from activeSeat context
  const toCall = Math.max(0, gs.currentBet.value - p.betThisRound)
  const pot = gs.pot.value
  const stackBB = p.chips / Math.max(1, gs.currentBet.value > 0 ? gs.currentBet.value : 2)

  let chen: number | undefined
  let chenPlus: number | undefined
  let handStrength: string | undefined
  let boardTexture: string | undefined

  // Preflop
  if (street === 'preflop' && holeCards) {
    chen = chenScore(holeCards)
    chenPlus = chenPlusScore(holeCards, '')
    factors.push(`Hand strength: Chen ${chen}, Chen+ ${chenPlus}`)

    if (chen >= 12) factors.push('Premium hand — looking to raise for value')
    else if (chen >= 8) factors.push('Solid hand — playable from most positions')
    else if (chen >= 5) factors.push('Speculative hand — needs the right price')
    else factors.push('Weak hand — need a good reason to play')

    if (toCall > 0) {
      factors.push(`Facing $${toCall} to call into $${pot} pot`)
      if (toCall > pot * 0.5) factors.push('Large bet relative to pot — need a strong hand')
    }

    if (p.chips < 50) factors.push(`Short stack ($${p.chips}) — push/fold territory`)
  }

  // Postflop
  if (street !== 'preflop' && holeCards && community.length >= 3) {
    const visibleCommunity = street === 'flop' ? community.slice(0, 3)
      : street === 'turn' ? community.slice(0, 4)
      : community.slice(0, 5)

    // Hand strength
    const result = bestHand(holeCards, visibleCommunity)
    if (result) {
      handStrength = HAND_RANK_NAMES[result.rank] || 'Unknown'
      factors.push(`Made hand: ${handStrength}`)
    } else {
      handStrength = 'High Card'
      factors.push('No made hand — playing high card')
    }

    // Draws
    const draws = detectDraws(holeCards, visibleCommunity, { strict: true })
    if (draws.length > 0) {
      const drawDesc = draws.map(d => `${d.type} (${d.outs} outs)`).join(', ')
      factors.push(`Draws: ${drawDesc}`)
    }

    // Board texture
    const ranks = visibleCommunity.map((c: Card) => c.rank).sort((a: number, b: number) => b - a)
    const highCard = ranks[0]
    const textureParts: string[] = []
    if (highCard === 14) textureParts.push('Ace-high')
    else if (highCard >= 11) textureParts.push('Broadway-heavy')
    else textureParts.push('Low board')

    const suitCounts = new Map<string, number>()
    for (const c of visibleCommunity) suitCounts.set(c.suit, (suitCounts.get(c.suit) ?? 0) + 1)
    const maxSuit = Math.max(...suitCounts.values())
    if (maxSuit >= 3) textureParts.push('monotone')
    else if (maxSuit === 2) textureParts.push('two-tone')
    else textureParts.push('rainbow')

    const uniqueRanks = [...new Set(ranks)].sort((a: number, b: number) => a - b)
    let connPairs = 0
    for (let i = 1; i < uniqueRanks.length; i++) {
      if (uniqueRanks[i] - uniqueRanks[i - 1] <= 2) connPairs++
    }
    if (connPairs >= 2) textureParts.push('connected')
    else if (connPairs === 0) textureParts.push('dry')

    boardTexture = textureParts.join(', ')
    factors.push(`Board: ${boardTexture}`)

    // Pot odds
    if (toCall > 0) {
      const potOdds = ((toCall / (pot + toCall)) * 100).toFixed(0)
      factors.push(`Pot odds: need ${potOdds}% equity to call $${toCall}`)
    }
  }

  return {
    chenScore: chen,
    chenPlusScore: chenPlus,
    handStrength,
    boardTexture,
    factors,
  }
}
