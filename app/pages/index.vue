<script setup lang="ts">
defineOptions({ name: 'index' })
/**
 * Main game page — orchestrates the full poker game loop: setup, dealing,
 * sequential bot actions with visible action labels, hero betting controls,
 * showdown, and hand recording. Uses shared composables for game state
 * and engine logic; keeps page-specific concerns here (setup, timeout,
 * tilt tracking, session stats, hero adaptation).
 */
import config from '@config'
import { assignLivePositions, nextLiveSeat } from '~/utils/seats'
import { logHandToConsole, noteHandStart, installHandLogHelpers } from '~/utils/devHandLog'
import type { Card } from '~/utils/cards'
import type { GameSettings } from '~/components/SetupScreen.vue'
import { decideBotAction, applyTilt, updateTilt, decayTilt, createTiltState, effectiveTiltSeverity } from '~/utils/botDecision'
import { parseHeroHandRecord, actedInLine } from '~/utils/heroRecord'
import { bestHand, HAND_RANK_NAMES, describeHand } from '~/utils/handAnalysis'
import { calculateSidePots, awardPots, showdownOutcome, chipUnitFor } from '~/utils/sidePots'
import { actsLastPostflop } from '~/utils/bettingEngine'
import { recordedBotSpec } from '~/utils/botConfig'
import type { HeroProfile } from '~/utils/botDecision'
import { livePotShare } from '~/utils/botDecision'
import { createHeroStyleState, noteHeroStyleAction, finishHeroStyleHand, readHeroStyle, tableScale, describeHeroImage, isStealSeat, styleForHand } from '~/utils/heroStyle'
import type { HeroImage } from '~/utils/heroStyle'
import { readPreflopSituation } from '~/utils/coach'
import { displayCard } from '~/utils/cards'
import { useGameState } from '~/composables/useGameState'
import { useGameEngine } from '~/composables/useGameEngine'
import { useCommentary } from '~/composables/useCommentary'
import type { PlayerState } from '~/composables/useGameState'
import { useHeroProfileStore } from '~/stores/heroProfile'
import { useCareerStore } from '~/stores/career'
import { useNemesisStore } from '~/stores/nemesis'
import { blendProfiles } from '~/utils/heroModel'
import { shuffle } from '~/utils/shuffle'
import { isPro as isProBot } from '~/utils/botDescriptions'
import { useTableCoach } from '~/composables/useTableCoach'
import { useTableSound } from '~/composables/useTableSound'
import { useTableMotion } from '~/composables/useTableMotion'
import { CHIP_FORMAT_KEY, formatChips, money, signedMoney, type ChipUnit } from '~/utils/chipFormat'
import { runoutOdds } from '~/utils/runoutOdds'
import { cleanHeroName, uniqueSeatNames } from '~/utils/seatNames'
import type { CoachAction } from '~/utils/coach'
import type { PanelDialog } from '~/components/StatsPanel.vue'

const phase = ref<'setup' | 'table' | 'timeout' | 'busted'>('setup')
const { session, initSession, recordHand, adoptStoredHands, resetSession, downloadJSON, downloadCSV } = useSessionStats()
const settings = ref<GameSettings | null>(null)
const heroProfileStore = useHeroProfileStore()
const careerStore = useCareerStore()
const nemesisStore = useNemesisStore()
// Mirror of the session store's pending sizing list — the book classifies
// showdown sizings itself rather than reaching into another store's internals
let heroPendingSizings: number[] = []
const careerMode = ref(false)

// Career sessions arrive with a pendingSession set by /career's Play button.
// Lock the table to the tier: stake, 6-max roster sample, 100bb buy-in.
// Consumed in onActivated, not onMounted: this page is kept alive, so a
// 2nd+ arrival from /career reactivates the cached instance (the buy-in is
// already debited — onMounted would never fire and the session never start).
// careerMode guards re-activation DURING a running session, when
// pendingSession is still set (it clears on settle).
onActivated(() => {
  if (careerStore.state.pendingSession && !careerMode.value) startCareerSession()
})

function startCareerSession() {
  const pending = careerStore.state.pendingSession!
  const roster = (config.career.tiers[pending.tier] ?? []) as string[]
  const opponents = shuffle(roster).slice(0, config.career.playerCount - 1)
  const botConfigs = opponents.map((name) => {
    const p = config.personas.find(x => x.name === name)!
    return {
      preset: p.name, name: p.name,
      vpip: p.vpip, pfr: p.pfr, aggression: p.aggression,
      bluffFreq: p.bluffFreq, creativeFreq: p.creativeFreq,
      tiltMultiplier: p.tiltMultiplier ?? 1.0,
      threeBetFreq: p.threeBetFreq, fourBetFreq: p.fourBetFreq,
      fiveBetFreq: p.fiveBetFreq, donkBetFreq: p.donkBetFreq,
      limpFreq: p.limpFreq, styleBias: p.styleBias,
      betSizeMult: p.betSizeMult, overbetFreq: p.overbetFreq,
      leak: p.leak,
    }
  })
  careerMode.value = true
  handleStart({
    playerCount: config.career.playerCount,
    stakeLevel: pending.tier,
    customBB: null,
    stackBB: config.career.buyInBB,
    heroName: 'Hero',
    botConfigs,
    guestMode: false,
    commentaryMode: 'hero',
    studyMode: false,
    nemesisEnabled: true, // career sessions always face the book
  })
}

function endCareerSession(endedBy: 'leave' | 'felted' | 'timeout') {
  engine.cleanup() // leaving mid-hand: kill pending bot actions/street advances
  const cashOut = endedBy === 'felted' ? 0 : (gs.hero.value?.chips ?? 0)
  // Retiring on the career page while this table was still open has already
  // closed the run: there is nothing left to settle, and settle() would throw
  try { careerStore.settle(cashOut, session.value.handsPlayed, endedBy) }
  catch { /* the run was archived elsewhere; the table is still cleared below */ }
  careerMode.value = false
  // The table is over. This page is kept alive, so anything left here is
  // what the next visit finds: a settled career table that still deals, or
  // (the bug) seats whose stacks the next session inherited.
  clearTable()
  navigateTo('/career')
}

/** Empty the table: no seats, no board, back to the setup screen. */
function clearTable() {
  if (timeoutTimer) clearTimeout(timeoutTimer)
  phase.value = 'setup'
  settings.value = null
  gs.playerStates.value = []
  gs.allCommunity.value = []
  gs.dealt.value = false
}

// ─── KeepAlive: freeze the game while another route is shown ──
// Deactivation pauses the engine (bots hold at their next "thinking" sleep)
// instead of letting the hand play itself in the background; activation
// resumes it — unless the user had paused TV-mode themselves.
let pausedByNav = false
onActivated(() => {
  // Hands deleted on the stats page while this page was cached stay deleted
  if (phase.value !== 'setup') adoptStoredHands()
  if (phase.value === 'table') resetTimeout()
  if (pausedByNav) {
    engine.paused.value = false
    pausedByNav = false
  }
})
onDeactivated(() => {
  if (timeoutTimer) clearTimeout(timeoutTimer)
  if (phase.value === 'table' && !engine.paused.value) {
    engine.paused.value = true
    pausedByNav = true
  }
})

// ─── Hero Timeout ──────────────────────────────────────────────
let timeoutTimer: ReturnType<typeof setTimeout> | null = null

function resetTimeout() {
  if (timeoutTimer) clearTimeout(timeoutTimer)
  if (phase.value !== 'table') return
  timeoutTimer = setTimeout(() => {
    handleTimeout()
  }, config.session.heroTimeoutMs)
}

function handleTimeout() {
  if (phase.value !== 'table') return
  engine.cleanup() // the abandoned hand must not keep advancing behind the pane
  const heroState = gs.playerStates.value[0]
  // A hand abandoned mid-way is finished, not dropped: the hero folds, and
  // the pot goes to whoever is left (run out to a showdown if more than one
  // bot is still in). Dropping it made every chip in that pot disappear —
  // the bots' as well as the hero's — and left the hand out of the record.
  if (heroState && gs.dealt.value && gs.street.value !== 'showdown') {
    // The fold the timeout makes for the hero is a fold like any other to the
    // style read, when it was the hero's turn (it can be a passed 3-bet chance)
    if (gs.waitingForHero.value && !heroState.folded) noteHeroStyle('fold')
    gs.waitingForHero.value = false
    // All-in already: the chips are in and the hand plays out, nothing to fold
    if (!heroState.folded && heroState.chips > 0) {
      heroState.folded = true
      heroState.lastAction = 'fold'
      gs.handActionLog.value.push(`${heroState.name} folds`)
    }
    if (gs.activePlayers.value.length > 1) {
      gs.streetAtEnd.value = 'river' // the rest of the board is dealt for the showdown
      gs.street.value = 'showdown'
    }
    endHand()
  }
  if (careerMode.value) {
    // Inactivity ends the career session; current stack settles like a leave.
    // (Chips already committed to the abandoned pot are forfeited — same as
    // walking away from a real table mid-hand.)
    endCareerSession('timeout')
    return
  }
  phase.value = 'timeout'
}

function resumeFromTimeout() {
  phase.value = 'table'
  resetTimeout()
  // A hero with no chips is not dealt in: the table shows the rebuy choice
  if (gs.hero.value && gs.hero.value.chips <= 0) return
  dealNewHand()
}

function onHeroActivity() {
  resetTimeout()
}

// ─── Computed config ──────────────────────────────────────────
const stake = computed(() => config.stakes.find(s => s.level === (settings.value?.stakeLevel || 3))!)
const bb = computed(() => stake.value?.bb || 2)
const sb = computed(() => stake.value?.sb || 1)
const startingStack = computed(() => bb.value * (settings.value?.stackBB || 100))

// Seats dealt into the current hand. A busted bot leaves the rotation: it
// takes no button, posts no blind and is dealt no cards. Snapshotted at the
// deal so labels do not shift when someone busts at showdown.
const liveSeats = ref<boolean[]>([])
const positions = computed(() => {
  if (!settings.value) return []
  const n = settings.value.playerCount
  const alive = liveSeats.value.length === n ? liveSeats.value : new Array<boolean>(n).fill(true)
  return assignLivePositions(alive, gs.dealerSeat.value)
})

// Bots buy back in at a practice table. In career mode a seat that goes
// broke stays empty: the table is part of the bankroll economy there.
const botsRebuy = computed(() => config.session.botRebuyEnabled && !careerMode.value)

// Every bot is out of chips and none is coming back — there is nobody left to deal to.
const tableCleared = computed(() =>
  !botsRebuy.value
  && gs.playerStates.value.length > 1
  && gs.playerStates.value.every(p => p.isHero || p.eliminated))

const heroPosition = computed(() => positions.value[0] || 'BTN')

// How chip amounts are written across the table: dollars or big blinds.
// Provided to every table component (utils/chipFormat.ts).
const chipUnit = ref<ChipUnit>(loadSetting('holdem-chip-unit') === 'bb' ? 'bb' : '$')
watch(chipUnit, v => saveSetting('holdem-chip-unit', v))
const fmt = (n: number) => formatChips(n, chipUnit.value, bb.value)
provide(CHIP_FORMAT_KEY, fmt)

function loadSetting(key: string): string | null {
  try { return localStorage.getItem(key) } catch { return null }
}
function saveSetting(key: string, value: string) {
  try { localStorage.setItem(key, value) } catch { /* not saved; the setting still applies */ }
}

// Showdown players — all non-folded players with cards and hand descriptions
const showdownPlayers = computed(() => {
  if (gs.street.value !== 'showdown') return []
  return gs.playerStates.value
    .filter(p => !p.folded && !p.eliminated && p.holeCards)
    .map(p => ({
      name: p.isHero ? 'Hero' : p.name,
      cards: p.holeCards!.map(c => displayCard(c)).join(' '),
      hand: gs.visibleCommunity.value.length >= 3 ? describeHand(p.holeCards!, gs.visibleCommunity.value) : '',
      isHero: p.isHero,
      // Anyone paid from any pot is marked, so a tied or separate side pot shows too
      isWinner: (p.isHero && gs.heroWonHand.value) || (handAwards.value[p.id] ?? 0) > 0
        || (Object.keys(handAwards.value).length === 0 && p.name === gs.handWinnerName.value),
      // What this seat was paid: each sharer of a split sees their own part
      won: handAwards.value[p.id],
    }))
})

// Chips paid to each seat at the last showdown, and who shared the main pot
const handAwards = ref<Record<number, number>>({})
const splitSharers = ref<number[]>([])

const queuedAction = ref<string | null>(null)

// ─── All-in: the hands are face up while the board is dealt out ──
// Each seat's chance of the pot, by seat. Empty outside a runout.
const runoutPct = computed<Record<number, number>>(() => {
  if (!gs.runout.value || gs.street.value === 'showdown') return {}
  const live = gs.activePlayers.value.filter(p => p.holeCards)
  if (live.length < 2) return {}
  const pct = runoutOdds(live.map(p => p.holeCards!), gs.visibleCommunity.value)
  return Object.fromEntries(live.map((p, i) => [p.id, pct[i]!]))
})
/** The hero has chips in and no decision left: waiting on a call, or on the board. */
const heroAllIn = computed(() => gs.dealt.value && gs.street.value !== 'showdown'
  && !!gs.hero.value && !gs.hero.value.folded && (gs.hero.value.chips <= 0 || gs.runout.value))

// ─── Leaving in the middle of a hand ──────────────────────────
// Chips already in the pot stay there, so the first press asks.
const leaveAsked = ref(false)
const chipsAtRisk = computed(() => (gs.dealt.value && gs.street.value !== 'showdown' && gs.hero.value && !gs.hero.value.folded
  ? gs.hero.value.totalInvested : 0))
function pressLeave() {
  if (chipsAtRisk.value > 0) leaveAsked.value = true
  else leaveTable()
}
function leaveTable() {
  leaveAsked.value = false
  if (careerMode.value) endCareerSession('leave')
  else backToSetup()
}

// The hero's real result for the hand just finished: stack after the pots
// were awarded minus stack at the deal. Right for split and side pots, where
// "the pot minus what I put in" is not what the hero actually received.
let heroStackAtDeal = 0
let stacksAtDeal: number[] = []
const heroHandNet = ref(0)

// ─── Bot Profile Modal ────────────────────────────────────────
const botModalOpen = ref(false)
// The side panel's own dialogs (full breakdown, session, ranges)
const panelDialog = ref<PanelDialog | null>(null)
const selectedBotIndex = ref<number | null>(null)

const selectedBotConfig = computed(() => {
  if (selectedBotIndex.value === null || !settings.value) return null
  return settings.value.botConfigs[selectedBotIndex.value]
})

const selectedBotIsPro = computed(() => {
  if (!selectedBotConfig.value) return false
  return isProBot(selectedBotConfig.value.preset)
})

function openBotSettings(seatIndex: number) {
  if (seatIndex === 0) return // hero
  selectedBotIndex.value = seatIndex - 1
  botModalOpen.value = true
}

function resetBotToDefault() {
  if (selectedBotIndex.value === null || !settings.value) return
  const bot = settings.value.botConfigs[selectedBotIndex.value]
  const original = config.personas.find(p => p.name === bot.preset)
  if (!original) return
  bot.vpip = original.vpip
  bot.pfr = original.pfr
  bot.aggression = original.aggression
  bot.bluffFreq = original.bluffFreq
  bot.creativeFreq = original.creativeFreq
  bot.threeBetFreq = original.threeBetFreq
  bot.fourBetFreq = original.fourBetFreq
  bot.fiveBetFreq = original.fiveBetFreq
  bot.donkBetFreq = original.donkBetFreq
  bot.limpFreq = original.limpFreq
  bot.styleBias = original.styleBias
  bot.betSizeMult = original.betSizeMult
  bot.overbetFreq = original.overbetFreq
  bot.tiltMultiplier = original.tiltMultiplier ?? 1.0
  bot.name = original.name
}

// ─── Game State & Engine ──────────────────────────────────────
const gs = useGameState(bb)

const engine = useGameEngine({
  gameState: gs,
  bb,
  sb,
  positions,
  makeBotDecision: (p: PlayerState, raiseLevel: number, streetContext?) => {
    const botConfig = settings.value?.botConfigs[p.id - 1]
    if (!botConfig) return { type: 'fold' }

    const baseProfile = {
      vpip: botConfig.vpip,
      pfr: botConfig.pfr,
      aggression: botConfig.aggression,
      bluffFreq: botConfig.bluffFreq,
      creativeFreq: botConfig.creativeFreq,
      threeBetFreq: botConfig.threeBetFreq,
      fourBetFreq: botConfig.fourBetFreq,
      fiveBetFreq: botConfig.fiveBetFreq,
      donkBetFreq: botConfig.donkBetFreq,
      limpFreq: botConfig.limpFreq,
      styleBias: botConfig.styleBias,
      betSizeMult: botConfig.betSizeMult,
      overbetFreq: botConfig.overbetFreq,
    }

    const profile = applyTilt(baseProfile, p.tilt, config.tilt, p.tiltMultiplier)

    // Looked up by preset, not display name: a renamed bot keeps its persona.
    const personaConfig = config.personas.find(per => per.name === (botConfig.preset || botConfig.name))
    const consistency = personaConfig?.consistency ?? 0.95

    const sessionProfile: HeroProfile | undefined = heroProfileStore.handsTracked >= config.sessionMemory.windowSize
      ? {
          vpip: heroProfileStore.heroVpip,
          foldTo3Bet: heroProfileStore.heroFoldTo3Bet,
          foldToCbet: heroProfileStore.heroFoldToCbet,
          cbetsFaced: heroProfileStore.heroCbetsFaced,
          aggression: heroProfileStore.heroAggression,
          handsTracked: heroProfileStore.handsTracked,
          betSizingTell: heroProfileStore.betSizingTell,
        }
      : undefined

    // Nemesis: blend the live session read with the persistent book, then
    // scale this bot's exploitation by its own familiarity with the hero
    let heroProfile: HeroProfile | undefined = sessionProfile
    if (settings.value?.nemesisEnabled) {
      const blended = blendProfiles(sessionProfile, nemesisStore.bookProfile, config.nemesis)
      heroProfile = blended
        ? { ...blended, readStrength: nemesisStore.familiarityFor(botConfig.name) }
        : undefined
    }

    // A read on the hero is a read on the HERO: it applies only while the
    // hero is still in the hand, and the bet-sizing tell only to a bet the
    // hero made. (It used to steer every pot, including bot-vs-bot ones.)
    const heroInHand = !!gs.hero.value && !gs.hero.value.folded
    if (!heroInHand) heroProfile = undefined
    // How tight or loose the hero has played at this table (utils/heroStyle.ts).
    // It needs no minimum of its own here: the read is neutral until its
    // samples are in. With the nemesis book on, a bot acts on it only as far
    // as it knows the hero, like every other read.
    else {
      const style = styleForHand(currentHeroStyleRead(), heroInStealSeat(), config.strategy.heroStyle)
      heroProfile = heroProfile
        ? { ...heroProfile, style }
        : {
            vpip: 0, foldTo3Bet: 0, foldToCbet: 0, aggression: 1, handsTracked: 0, style,
            readStrength: settings.value?.nemesisEnabled ? nemesisStore.familiarityFor(botConfig.name) : undefined,
          }
    }
    const lastAggressor = gs.playerStates.value.find(o =>
      !o.folded && !o.eliminated && gs.currentBet.value > 0 && o.betThisRound === gs.currentBet.value
      && (o.lastAction === 'bet' || o.lastAction === 'raise' || o.lastAction === 'all-in'))

    return decideBotAction(
      profile,
      {
        street: gs.street.value as 'preflop' | 'flop' | 'turn' | 'river',
        toCall: gs.currentBet.value - p.betThisRound,
        pot: gs.pot.value,
        currentBet: gs.currentBet.value,
        playerBet: p.betThisRound,
        chips: p.chips,
        bb: bb.value,
        numActivePlayers: gs.activePlayers.value.length,
        raiseLevel,
        position: positions.value[p.id] || '',
        inPosition: actsLastPostflop(gs.playerStates.value, gs.dealerSeat.value, p.id),
        facingHeroBet: lastAggressor?.id === 0,
        facingAllIn: !!lastAggressor && lastAggressor.chips === 0,
        toActBehind: Math.max(gs.needsToAct.value.size - (gs.needsToAct.value.has(p.id) ? 1 : 0), 0),
        livePotShare: livePotShare(gs.playerStates.value.filter(o => !o.eliminated)),
        holeCards: p.holeCards ?? undefined,
        // Street-sliced board only — decideBotAction re-slices defensively,
        // but never hand the full runout to a decision in the first place.
        community: gs.visibleCommunity.value.length > 0 ? gs.visibleCommunity.value : undefined,
        wasPreflopRaiser: streetContext?.wasPreflopRaiser,
        preflopCallers: streetContext?.preflopCallers,
        checkedThisStreet: streetContext?.checkedThisStreet,
        streetHistory: streetContext?.streetHistory as any,
        tableDynamics: streetContext?.tableDynamics,
        tableReads: streetContext?.tableReads,
        // Higher career stakes play closer to the coach; practice tables never do
        studiedShare: careerMode.value ? config.career.studied[settings.value?.stakeLevel ?? 1] ?? 0 : 0,
        tablePlayers: gs.playerStates.value.filter(o => !o.eliminated).length,
      },
      consistency,
      heroProfile,
    )
  },
  onEndHand: () => endHand(),
  onHeroActivity: () => onHeroActivity(),
  studyMode: () => !!settings.value?.studyMode,
})

useTableSound({ gs, atTable: () => phase.value === 'table', heroNet: () => heroHandNet.value, bb: () => bb.value })
const pokerTable = shallowRef<{ $el: HTMLElement } | null>(null)
useTableMotion({
  gs,
  table: pokerTable,
  // handAwards is filled at a showdown; a pot nobody contested has one winner
  winners: () => {
    const paid = Object.keys(handAwards.value).map(Number)
    return paid.length ? paid : [gs.handWinnerId.value].filter((id): id is number => id !== null && id >= 0)
  },
})

const commentary = useCommentary({ ...gs, positions, bb })

// ─── Coach, opponent reads, decision reviews ──────────────────
// Reads are built from what the bots have done at this table (the session's
// recorded hands), never from persona config.
const coach = useTableCoach({
  gs,
  hands: computed(() => session.value?.hands ?? []),
  opponentNames: computed(() =>
    settings.value ? settings.value.botConfigs.slice(0, settings.value.playerCount - 1).map(b => b.name) : []),
  heroPosition,
  bb,
  fmt,
  // The coach is told how the table reads the hero: the bots act on it
  heroImage: () => styleForHand(currentHeroStyleRead(), heroInStealSeat(), config.strategy.heroStyle),
  imageBlend: config.strategy.heroStyle,
})

function openBotProfile(name: string) {
  const i = settings.value?.botConfigs.findIndex(b => b.name === name) ?? -1
  if (i >= 0) openBotSettings(i + 1)
}

// ─── Pause and auto-deal ──────────────────────────────────────
// Pause holds the bots at their next "thinking" sleep, stops the hero's
// inactivity clock, and locks the bet controls until play resumes.
function setPaused(v: boolean) {
  engine.paused.value = v
  if (v) { if (timeoutTimer) clearTimeout(timeoutTimer) }
  else resetTimeout()
}

const autoDeal = ref(loadSetting('holdem-auto-deal') === 'on')
watch(autoDeal, v => saveSetting('holdem-auto-deal', v ? 'on' : 'off'))
let autoDealTimer: ReturnType<typeof setTimeout> | null = null
const canDealNext = () =>
  phase.value === 'table' && gs.street.value === 'showdown' && !gs.heroBusted.value && !tableCleared.value && !botModalOpen.value && !panelDialog.value
function scheduleAutoDeal() {
  if (autoDealTimer) clearTimeout(autoDealTimer)
  autoDealTimer = null
  if (!autoDeal.value || engine.paused.value || !canDealNext()) return
  autoDealTimer = setTimeout(() => {
    if (autoDeal.value && !engine.paused.value && canDealNext()) dealNewHand()
  }, config.session.autoDealDelayMs)
}
// Re-armed when a hand ends, when the switch flips, and when a pause (the
// button, or leaving the page) lifts or a dialog closes.
watch([() => gs.street.value, autoDeal, () => engine.paused.value, phase, botModalOpen, panelDialog], scheduleAutoDeal)

// ─── Session milestones (derived from hand records) ──────────────
const sessionMilestones = computed(() => {
  if (!session.value?.hands?.length) return []
  const milestones: { label: string; hand: number }[] = []
  const seen = new Set<string>()

  // Track hand type firsts and records
  let biggestWin = 0, biggestWinHand = 0
  let winStreak = 0, bestStreak = 0, bestStreakHand = 0

  for (const h of session.value.hands) {
    const num = h.handNumber
    if (h.result === 'won') {
      winStreak++
      if (winStreak > bestStreak) { bestStreak = winStreak; bestStreakHand = num }
      if (h.profit > biggestWin) { biggestWin = h.profit; biggestWinHand = num }

      // Hand type firsts from the board
      const desc = (h.board || '').toLowerCase()
      const actions = h.actions?.join(' ') || ''

      // Check for hand rank milestones based on what hero won with
      if (!seen.has('first-win')) { milestones.push({ label: 'First win', hand: num }); seen.add('first-win') }
      if (h.potSize >= 100 && !seen.has('big-pot')) { milestones.push({ label: 'First $100+ pot', hand: num }); seen.add('big-pot') }
      if (h.potSize >= 500 && !seen.has('huge-pot')) { milestones.push({ label: 'First $500+ pot', hand: num }); seen.add('huge-pot') }
      if (actions.includes('ALL-IN') && !seen.has('allin-win')) { milestones.push({ label: 'First all-in win', hand: num }); seen.add('allin-win') }
    } else {
      winStreak = 0
    }
  }

  if (bestStreak >= 3) milestones.push({ label: `Best win streak: ${bestStreak}`, hand: bestStreakHand })
  if (biggestWin > 0) milestones.push({ label: `Biggest win: $${biggestWin}`, hand: biggestWinHand })

  return milestones
})

// ─── Keyboard shortcuts ──────────────────────────────────────────
function onGameKeydown(e: KeyboardEvent) {
  if (phase.value !== 'table') return
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
  // A dialog is open over the table: its keys are its own. (F pressed while
  // reading a bot's profile used to fold the hand underneath.)
  if (botModalOpen.value) return
  if (panelDialog.value) return

  // Table keys that are not hero actions: A auto-deal, P pause, D deal the next hand.
  if (!e.metaKey && !e.ctrlKey && !e.altKey) {
    const k = e.key.toLowerCase()
    if (k === 'a') { e.preventDefault(); autoDeal.value = !autoDeal.value; return }
    if (k === 'p') { e.preventDefault(); setPaused(!engine.paused.value); return }
    if (k === 'd' && canDealNext()) { e.preventDefault(); dealNewHand(); return }
  }
  if (!gs.heroTurn.value || engine.paused.value) return

  // Bare F / C / R only — with Cmd/Ctrl/Alt held the key is the browser's
  // (Cmd+R must reload, not raise). utils/heroInput.ts
  const action = hotkeyAction(e)
  if (!action) return
  e.preventDefault()
  if (action === 'fold') { if (!e.repeat) pressFold() }
  else if (action === 'call') {
    if (gs.toCall.value > 0) heroCall()
    else heroCheck()
  }
  // R raises what the raise button shows (half the pot until a size is chosen)
  else heroRaise(raiseAmount.value || potFractionRaiseTo({ pot: gs.pot.value, toCall: gs.toCall.value, heroBet: gs.hero.value?.betThisRound ?? 0 }, 0.5))
}
// Keep-alive: bind on activation, unbind on deactivation — with only the
// mounted/unmounted pair, the cached page keeps intercepting f/c/r on every
// other route (and phase stays 'table', so the guard doesn't help).
// onActivated also fires on initial mount; duplicate addEventListener with
// the same function reference is a no-op.
onMounted(() => {
  window.addEventListener('keydown', onGameKeydown)
  // TEMPORARY: prints the hand-log banner and installs holdemHands()/
  // holdemCopy()/holdemLog(). If the banner is absent from the console on
  // load, the build being served does not contain utils/devHandLog.ts.
  installHandLogHelpers()
})
onActivated(() => window.addEventListener('keydown', onGameKeydown))
onDeactivated(() => window.removeEventListener('keydown', onGameKeydown))
onUnmounted(() => window.removeEventListener('keydown', onGameKeydown))

// ─── Game Flow ─────────────────────────────────────────────────
function handleStart(gameSettings: GameSettings) {
  engine.cleanup() // invalidate any pending timers/loops from a prior game
  engine.resetTableReads() // a new table is a new read
  // A new game never deals from an old table's seats: the deal keeps each
  // seat's chips and busted flag from the hand before, and a career session
  // started over a practice table took that table's $200 stack for a $50
  // buy-in (or a busted hero's $0, with the buy-in already debited)
  gs.playerStates.value = []
  gs.allCommunity.value = []
  gs.dealt.value = false
  // One distinct, log-safe name per seat (utils/seatNames.ts)
  const seatNames = uniqueSeatNames(
    cleanHeroName(gameSettings.heroName, config.betting.defaultHeroName),
    // Bot names are free text on the setup screen: the same cleaning as the hero's,
    // so none can pass for a street marker or a result line in the hand log
    gameSettings.botConfigs.map((b, i) => cleanHeroName(b.name, `Bot ${i + 1}`)),
  )
  settings.value = {
    ...gameSettings,
    heroName: seatNames.hero,
    botConfigs: gameSettings.botConfigs.map((b, i) => (b.name === seatNames.bots[i] ? b : { ...b, name: seatNames.bots[i]! })),
  }
  gs.dealerSeat.value = Math.floor(Math.random() * gameSettings.playerCount)
  phase.value = 'table'
  initSession(gameSettings.stakeLevel, gameSettings.playerCount, startingStack.value)
  heroProfileStore.reset()
  heroStyle = createHeroStyleState()
  heroImage.value = null
  coach.startSession()
  // Set commentary directly from setup choice — no localStorage middleman
  commentary.enabled.value = gameSettings.commentaryMode !== 'off'
  commentary.mode.value = gameSettings.commentaryMode === 'tv' ? 'tv' : 'hero'
  engine.paused.value = false
  pausedByNav = false
  resetTimeout()
  engine.schedule(dealNewHand, 300)
}

// ─── Hero actions ─────────────────────────────────────────────
// Every way the hero can act (buttons, hotkeys, a queued pre-action, the
// coach's "play it") goes through these four, so each decision is reviewed
// against the coach's advice as it stood BEFORE the action was applied.
// The raise-to shown on the raise button; bound to BetControls so the R key
// raises the same amount.
const raiseAmount = ref(0)

// The hero's style as the table sees it: what the bots' style read is built from
let heroStyle = createHeroStyleState()
// Players still at the table. The preflop bands and the steal seats both go
// by it: a career table that has shrunk from six to three is a three-handed
// game, and three-handed play measured against a six-handed band read "loose".
function seatsInPlay() {
  const live = gs.playerStates.value.filter(p => !p.eliminated).length
  return live >= 2 ? live : (settings.value?.playerCount ?? 8)
}
function currentHeroStyleRead() {
  return readHeroStyle(heroStyle, config.strategy.heroStyle,
    tableScale(seatsInPlay(), config.strategy.heroStyle.perSeatScale))
}
/** A preflop raise of this share of the stack or more is counted as a shove. */
const JAM_STACK_SHARE = 0.4
// The same read in words, for the status line; refreshed when a hand ends
const heroImage = ref<HeroImage | null>(null)
function noteHeroStyle(type: 'fold' | 'check' | 'call' | 'raise', raiseTo?: number) {
  const street = gs.street.value
  const hero = gs.hero.value
  if (!hero || (street !== 'preflop' && street !== 'flop' && street !== 'turn' && street !== 'river')) return
  const situation = street === 'preflop'
    ? readPreflopSituation(gs.handActionLog.value, gs.playerStates.value.map(p => p.name), hero.name)
    : undefined
  noteHeroStyleAction(heroStyle, {
    street,
    type,
    preflopRaisesBefore: situation?.raises,
    // All-in, or 40% of the stack: a shove in all but name
    jam: street === 'preflop' && type === 'raise' && raiseTo !== undefined
      && raiseTo >= JAM_STACK_SHARE * (hero.chips + hero.betThisRound),
    firstInLate: street === 'preflop' && situation?.raises === 0 && situation.limpers === 0 && heroInStealSeat(),
  }, config.strategy.heroStyle)
}
// The hero is on the cutoff or the button at a table of four or more
function heroInStealSeat(): boolean {
  return isStealSeat(positions.value[0], gs.playerStates.value.filter(p => !p.eliminated).length)
}

// Fold, from the button or the F key. When checking is free the first press
// only asks; see foldPress in utils/heroInput.ts.
const foldAskedAt = ref<number | null>(null)
function pressFold() {
  if (!gs.heroTurn.value) return
  const now = Date.now()
  const result = foldPress(gs.toCall.value, foldAskedAt.value, now)
  if (result === 'ask') foldAskedAt.value = now
  else if (result === 'fold') heroFold()
}
// The question belongs to one decision: the next one starts afresh
watch(() => [gs.heroTurn.value, gs.street.value, gs.toCall.value], () => { foldAskedAt.value = null })

function heroFold() {
  if (!gs.heroTurn.value) return
  noteHeroStyle('fold')
  coach.noteDecision({ type: 'fold' })
  engine.handleFold()
}
function heroCheck() {
  if (!gs.heroTurn.value) return
  if (gs.toCall.value > 0) return // a check is not an answer to a bet, whoever asks for it
  coach.noteDecision({ type: 'check' })
  noteHeroStyle('check')
  engine.handleCheck()
}
function heroCall() {
  if (!gs.heroTurn.value) return
  const amount = Math.min(gs.toCall.value, gs.maxRaise.value)
  coach.noteDecision({ type: 'call', amount })
  noteHeroStyle('call')
  engine.handleCall(amount)
}
// Records postflop bet sizing for the bots' tell detection
function heroRaise(amount: number) {
  if (!gs.heroTurn.value) return
  // A short all-in has closed the betting to the hero: the only options are
  // call or fold, and a "raise" (the R key) must not be logged as a bet size.
  if (!gs.heroCanRaise.value) { heroCall(); return }
  coach.noteDecision({ type: 'raise', amount })
  noteHeroStyle('raise', amount)
  if (gs.street.value !== 'preflop' && gs.pot.value > 0) {
    heroProfileStore.recordHeroBetSizing(amount / gs.pot.value)
    heroPendingSizings.push(amount / gs.pot.value)
  }
  engine.handleRaise(amount)
}
function coachAct(action: CoachAction, amount?: number) {
  if (action === 'FOLD') heroFold()
  else if (action === 'CHECK') heroCheck()
  else if (action === 'CALL') heroCall()
  else if (amount) heroRaise(amount)
}

function findPersonaTiltMultiplier(name?: string): number {
  if (!name) return 1.0
  // `name` is the persona preset — a renamed bot keeps its temperament
  const persona = config.personas.find(p => p.name === name)
  return persona?.tiltMultiplier ?? 1.0
}

function shuffleDeck(): Card[] {
  const deck: Card[] = []
  const suits: Card['suit'][] = ['hearts', 'diamonds', 'clubs', 'spades']
  for (const suit of suits) {
    for (let rank = 2; rank <= 14; rank++) {
      deck.push({ rank, suit })
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]]
  }
  return deck
}

function dealNewHand() {
  handAwards.value = {}
  splitSharers.value = []
  if (autoDealTimer) { clearTimeout(autoDealTimer); autoDealTimer = null }
  coach.startHand()
  const count = settings.value?.playerCount || 2
  // A bot that went broke buys back in for a starting stack at the next deal
  // (practice tables only; see botsRebuy). Without it one bot ended up with
  // every chip and the table was heads-up within eighty hands.
  const rebuying = Array.from({ length: count }, (_, i) => i > 0 && botsRebuy.value && !!gs.playerStates.value[i]?.eliminated)
  const alive = Array.from({ length: count }, (_, i) => !gs.playerStates.value[i]?.eliminated || rebuying[i]!)
  if (alive.filter(Boolean).length < 2) return // table cleared — nobody to play
  const deck = shuffleDeck()
  let idx = 0

  const states: PlayerState[] = []
  for (let i = 0; i < count; i++) {
    const isHero = i === 0
    const botConfig = !isHero ? settings.value!.botConfigs[i - 1] : null
    const prevState = gs.playerStates.value[i]
    const prevTilt = prevState?.tilt || createTiltState()
    decayTilt(prevTilt)

    states.push({
      id: i,
      name: isHero ? settings.value!.heroName : (botConfig?.name || `Bot ${i}`),
      // A busted seat that is not buying back in stays empty: no stack, no cards.
      chips: prevState ? (rebuying[i] ? startingStack.value : prevState.eliminated ? 0 : prevState.chips) : startingStack.value,
      holeCards: alive[i] ? [deck[idx++], deck[idx++]] : null,
      folded: false,
      eliminated: !alive[i],
      isHero,
      lastAction: null,
      currentBetAmount: 0,
      betThisRound: 0,
      totalInvested: 0,
      tilt: prevTilt,
      tiltMultiplier: !isHero ? (botConfig?.tiltMultiplier ?? findPersonaTiltMultiplier(botConfig?.preset || botConfig?.name)) : 1.0,
    })
  }
  gs.playerStates.value = states
  heroStackAtDeal = states[0]?.chips ?? 0
  stacksAtDeal = states.map(s => s.chips)
  noteHandStart(states) // stacks as dealt, for the hand log's before/after column

  idx++ // burn
  const community = [deck[idx++], deck[idx++], deck[idx++]]
  idx++ // burn
  community.push(deck[idx++])
  idx++ // burn
  community.push(deck[idx++])
  gs.allCommunity.value = community

  gs.resetGameState()
  queuedAction.value = null

  // Advance the button BEFORE anything reads `positions`. This used to sit
  // below the deal log, so that log printed the PREVIOUS hand's positions
  // while the blinds and every bot decision — which all run after this line —
  // used the advanced one. The hand played correctly; only the log lied, and
  // it lied in the app's own replay view and the PokerStars export too.
  // The button skips busted seats, and positions are laid out over the
  // players still in the game.
  liveSeats.value = alive
  gs.dealerSeat.value = nextLiveSeat(alive, gs.dealerSeat.value)

  const playerCards = states
    .filter(p => !p.eliminated)
    .map(p => {
      const pos = positions.value[p.id] || ''
      const cards = p.holeCards ? p.holeCards.map(c => displayCard(c)).join(' ') : '??'
      return `  ${p.name} (${pos}): ${cards}${p.isHero ? ' ← Hero' : ''}`
    })
  gs.handActionLog.value = [
    `--- DEAL ---`,
    ...playerCards,
    `--- PREFLOP ---`,
  ]

  engine.schedule(() => engine.postBlindsAndStartBetting(), 400)
}

// Every seat as a hand record stores it (cards, start stack, bot identity).
function recordedPlayers() {
  return gs.playerStates.value.map((p, i) => ({
    // Bots: what /replay needs to seat the same opponent again
    ...(p.isHero || !settings.value?.botConfigs[i - 1] ? {} : recordedBotSpec(settings.value.botConfigs[i - 1]!, config)),
    name: p.name,
    position: positions.value[i] || '',
    holeCards: p.holeCards ? p.holeCards.map(c => displayCard(c)).join(' ') : '',
    folded: p.folded || p.eliminated, // an empty seat did not reach showdown
    isHero: p.isHero,
    chips: stacksAtDeal[i] ?? p.chips, // stack at the deal — what an export or replay starts from
    seatIndex: i,
  }))
}
// The facts an export needs to reproduce the hand: when it was played (also
// what makes its hand number stable), the blinds and the button.
function handMeta() {
  return { playedAt: new Date().toISOString(), sb: sb.value, bb: bb.value, buttonSeat: gs.dealerSeat.value }
}

function endHand() {
  gs.activeSeat.value = -1
  gs.waitingForHero.value = false
  // A bet nobody matched goes back before anything is awarded or recorded
  engine.returnUncalledBet()
  // Only save streetAtEnd if it hasn't already been set by advanceStreet (river→showdown)
  if (gs.street.value !== 'showdown') {
    gs.streetAtEnd.value = gs.street.value
  }
  gs.street.value = 'showdown'

  let winnerId = -1
  if (gs.activePlayers.value.length === 1) {
    // Everyone folded — last player standing wins
    winnerId = gs.activePlayers.value[0].id
    gs.activePlayers.value[0].chips += gs.pot.value
    gs.heroWonHand.value = winnerId === 0
    gs.heroWinAmount.value = gs.pot.value
    gs.handWinnerId.value = winnerId
    gs.handWinnerName.value = gs.playerStates.value[winnerId]?.name || 'Unknown'
  } else {
    // Showdown — use all 5 community cards for evaluation
    const community = gs.allCommunity.value.slice(0, 5)
    const contributors = gs.playerStates.value
      .filter(p => !p.eliminated)
      .map(p => ({
        id: p.id,
        totalInvested: p.totalInvested,
        folded: p.folded,
        holeCards: p.holeCards,
      }))

    const pots = calculateSidePots(contributors)
    const { awards, potWinners } = awardPots(
      pots,
      gs.playerStates.value.map(p => ({ id: p.id, holeCards: p.holeCards })),
      community,
      gs.dealerSeat.value,
      chipUnitFor(bb.value),
    )

    // Pay the pots, then say who won (utils/sidePots.ts: showdownOutcome)
    handAwards.value = Object.fromEntries(awards)
    for (const [pid, amount] of awards) gs.playerStates.value[pid].chips += amount
    const outcome = showdownOutcome(awards, potWinners, pid => gs.playerStates.value[pid]?.name)
    winnerId = outcome.winnerId
    splitSharers.value = outcome.sharers
    gs.handWinnerName.value = outcome.winnerName
    gs.handWinnerId.value = outcome.sharers[0] ?? outcome.winnerId
    // The hero has won if any pot came their way, shared or not
    gs.heroWonHand.value = outcome.paid.includes(0)
    gs.heroWinAmount.value = gs.pot.value
  }

  heroHandNet.value = (gs.playerStates.value[0]?.chips ?? 0) - heroStackAtDeal

  // Record winner for table flow dynamics
  if (winnerId >= 0) engine.recordHandWinner(winnerId)

  // Update tilt for bots — only hands they actually played (invested chips or showdown)
  const nonFoldedCount = gs.playerStates.value.filter(pl => !pl.folded && !pl.eliminated).length
  for (const p of gs.playerStates.value) {
    if (p.isHero || p.eliminated) continue
    // Paid from any pot is a win, as it is for the hero and on the result card
    const won = p.id === winnerId || (handAwards.value[p.id] ?? 0) > 0
    const chipsAtStart = startingStack.value
    const lostBigPot = !won && !p.folded && gs.pot.value > chipsAtStart * config.tilt.bigLossThreshold
    const participated = gs.handActionLog.value.some(a =>
      actedInLine(a, p.name) && (a.includes('calls') || a.includes('raises') || a.includes('ALL-IN')))
      || (!p.folded && nonFoldedCount > 1)
    updateTilt(p.tilt, won, lostBigPot, config.tilt, p.tiltMultiplier, participated)
  }

  // TEMPORARY per-hand console dump (utils/devHandLog.ts). Runs in every
  // build, not just dev -- gating it behind `import.meta.dev` made it vanish
  // from the built artifact the game is actually played on. It runs after the
  // hand is decided, so an open console cannot help play the current hand.
  // Switch off at runtime with: localStorage.holdemHandLog = 'off'
  logHandToConsole({
    handNumber: session.value.handsPlayed + 1,
    players: gs.playerStates.value,
    positions: positions.value,
    community: gs.visibleCommunity.value,
    pot: gs.pot.value,
    winnerName: gs.handWinnerName.value,
    winnerId: gs.handWinnerId.value,
    actionLog: gs.handActionLog.value,
    bb: bb.value,
    sb: sb.value,
  })

  // Record hero actions for adaptation — 3-bet/c-bet facing derived from the log
  const heroState = gs.playerStates.value[0]
  if (heroState) {
    const heroRecord = parseHeroHandRecord(
      gs.handActionLog.value,
      heroState.name,
      { heroFolded: heroState.folded, heroTotalWagered: gs.heroTotalWagered.value, bb: bb.value },
    )
    heroProfileStore.recordHeroAction(heroRecord)
    // The book learns in every mode (exploitation is gated separately)
    nemesisStore.record(
      heroRecord,
      settings.value?.botConfigs.slice(0, (settings.value?.playerCount ?? 1) - 1).map(b => b.name) ?? [],
    )

    // Bet-sizing tell: classify hero's hand at multi-player showdowns
    const othersAtShowdown = gs.playerStates.value.filter(p => !p.isHero && !p.folded && !p.eliminated).length
    const heroAtShowdown = !heroState.folded && othersAtShowdown > 0 && gs.visibleCommunity.value.length === 5
    let heroStrong = false
    if (heroAtShowdown && heroState.holeCards) {
      const heroResult = bestHand(heroState.holeCards, gs.visibleCommunity.value)
      heroStrong = !!heroResult && heroResult.rank >= 2 // two pair or better
    }
    heroProfileStore.finalizeHandSizing(heroAtShowdown ? { shown: true, strong: heroStrong } : null)
    finishHeroStyleHand(heroStyle, heroAtShowdown ? (heroStrong ? 'strong' : 'weak') : null, config.strategy.heroStyle)
    // The badge describes a steadier read than the bots act on (see
    // badgeThreeBetPriorChances): it should not flicker on a run of luck
    const badgeCfg = { ...config.strategy.heroStyle, threeBetPriorChances: config.strategy.heroStyle.badgeThreeBetPriorChances }
    heroImage.value = describeHeroImage(
      readHeroStyle(heroStyle, badgeCfg, tableScale(seatsInPlay(), badgeCfg.perSeatScale)), config.strategy.heroStyle, seatsInPlay())
    if (heroAtShowdown && heroPendingSizings.length > 0) {
      const avg = heroPendingSizings.reduce((sum, x) => sum + x, 0) / heroPendingSizings.length
      nemesisStore.recordSizing(avg, heroStrong)
    }
    heroPendingSizings = []
  }

  // Record hand for session stats
  if (heroState) {
    // A shared pot is a win for everyone who shares it, whoever got the odd chip
    const heroWon = winnerId === 0 || (handAwards.value[0] ?? 0) > 0
    const holeStr = heroState.holeCards ? heroState.holeCards.map(c => displayCard(c)).join(' ') : ''
    const boardStr = gs.visibleCommunity.value.map(c => displayCard(c)).join(' ')

    recordHand({
      handNumber: session.value.handsPlayed + 1,
      holeCards: holeStr,
      board: boardStr,
      result: heroState.folded ? 'folded' : (heroWon ? 'won' : 'lost'),
      // No `profit` here: recordHand derives the hero's net for the hand
      // from the stack passed below (stack now minus stack at the deal).
      position: positions.value[0] || '',
      potSize: gs.pot.value,
      actions: [...gs.handActionLog.value],
      players: recordedPlayers(),
      winnerName: gs.handWinnerName.value,
      ...handMeta(),
      // The coach's verdict on each decision, for the hand review
      ...(coach.reviews.value.length
        ? { coach: coach.reviews.value.map(r => ({ street: r.street, grade: r.grade, played: r.saved.played, advised: r.saved.advised, text: r.saved.text })) }
        : {}),
    }, heroState.chips)
  }

  // Eliminate busted bots
  for (const p of gs.playerStates.value) {
    if (p.chips <= 0 && !p.eliminated && !p.isHero) {
      p.eliminated = true
    }
  }
}

function handleRebuy() {
  // A free stack is a practice-table thing. In career mode every buy-in is
  // debited from the bankroll, so a felted hero settles and re-enters via /career.
  if (!freeRebuyAllowed(careerMode.value, config.session.rebuyEnabled)) return
  engine.cleanup()
  engine.resetTableReads() // a new table is a new read
  // ...in both directions: the table's read of the hero starts again too
  heroStyle = createHeroStyleState()
  heroImage.value = null
  initSession(settings.value!.stakeLevel, settings.value!.playerCount, startingStack.value)
  coach.startSession()
  gs.playerStates.value = []
  phase.value = 'table'
  resetTimeout()
  engine.schedule(dealNewHand, 300)
}

function backToSetup() {
  engine.cleanup() // mid-hand exit: stop pending bot actions/street advances
  clearTable()
}

// Chip amounts everywhere on the table page, in the unit the player chose
const formatPot = fmt

// Handle queued actions when hero's turn comes
// What it cost to call when "Pre-call" was pressed. A queued call is consent
// to THAT price only: if someone raises behind it, the queue is dropped and
// the hero decides (utils/heroInput.ts).
const queuedCallPrice = ref(0)
function queueCallOrCheck() {
  queuedCallPrice.value = gs.toCall.value
  queuedAction.value = gs.toCall.value > 0 ? 'call' : 'check'
}

watch(() => gs.waitingForHero.value, (isHeroTurn) => {
  if (isHeroTurn && queuedAction.value) {
    const queued = { type: queuedAction.value, price: queuedCallPrice.value }
    queuedAction.value = null
    nextTick(() => {
      const action = resolveQueuedAction(queued, gs.toCall.value)
      if (action === 'fold') heroFold()
      else if (action === 'check') heroCheck()
      else if (action === 'call') heroCall()
    })
  }
})

// ─── Dev server only: a scripted warm-up, for screenshots ──────
// `/?quickstart&demo=12` plays twelve hands at fifty times speed with the hero
// following the coach, then stops at the hero's next turn, so a screenshot
// tool that cannot click can capture a table with reads on the opponents.
//   &stop=flop|turn|river  stop at the hero's turn on that street
//   &stop=showdown         stop at a showdown the hero is part of
//   &stop=runout           shove until called, stop with the hands face up
//   &seed=7                seed Math.random, so the same URL gives the same table
//   &hero=nit|maniac       play a style instead of the coach's advice
//   &then=review&open=12   afterwards, open the hand review (on hand 12)
// Compiled out of the production build (`import.meta.dev`).
if (import.meta.dev) {
  const q = new URLSearchParams(location.search)
  const demoHands = Math.min(parseInt(q.get('demo') ?? '', 10) || 0, 300)
  if (q.has('quickstart') && demoHands > 0) {
    const seed = parseInt(q.get('seed') ?? '', 10)
    if (seed) {
      let a = seed >>> 0
      Math.random = () => {
        a = (a + 0x6D2B79F5) | 0
        let t = Math.imul(a ^ (a >>> 15), 1 | a)
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
      }
    }
    const stopAt = q.get('stop') ?? 'any'
    const heroKind = q.get('hero') ?? 'coach'
    const realSetTimeout = window.setTimeout.bind(window)
    let fast = true
    // Short waits (bot thinking, street and showdown pauses) run 50x faster;
    // long ones (the inactivity clock) are left alone.
    window.setTimeout = ((fn: TimerHandler, ms = 0, ...rest: unknown[]) =>
      realSetTimeout(fn, fast && ms < 5000 ? ms / 50 : ms, ...rest)) as typeof window.setTimeout
    const ticker = setInterval(() => {
      if (phase.value !== 'table') return
      const warm = session.value.handsPlayed >= demoHands
      // &then=review opens the hand review once the hands are played
      const finish = () => {
        fast = false
        clearInterval(ticker)
        const then = q.get('then')
        if (then === 'review') navigateTo(q.get('open') ? `/replay-hand?n=${q.get('open')}` : '/replay-hand')
      }
      if (gs.street.value === 'showdown') {
        if (warm && stopAt === 'showdown' && gs.hero.value && !gs.hero.value.folded && gs.activePlayers.value.length > 1) return finish()
        if (canDealNext()) dealNewHand()
        return
      }
      if (stopAt === 'runout' && gs.runout.value && !gs.hero.value?.folded) return finish()
      if (!gs.heroTurn.value) return
      const street = gs.street.value
      if (warm && stopAt === 'runout') { if (gs.heroCanRaise.value) heroRaise(gs.maxRaise.value + gs.hero.value!.betThisRound); else heroCall(); return }
      if (warm && (stopAt === 'any' || stopAt === street)) return finish()
      const advice = coach.advice.value
      // Once warm, stay in cheaply so the hand reaches the street asked for
      const stayIn = warm && stopAt !== 'any' && (!advice || advice.action === 'FOLD') && gs.toCall.value <= bb.value * 4
      if (stayIn) { if (gs.toCall.value > 0) heroCall(); else heroCheck() }
      // &hero=maniac raises every hand before the flop and bets whenever it
      // can after; &hero=nit plays only what the coach would raise before
      // the flop. Both exist to watch the bots' read of a style take hold.
      else if (heroKind === 'maniac') {
        if (street === 'preflop' && gs.heroCanRaise.value) heroRaise(Math.min(Math.max(gs.minRaise.value, bb.value * 3), gs.maxRaise.value))
        else if (gs.toCall.value === 0 && gs.heroCanRaise.value) heroRaise(Math.min(Math.max(gs.minRaise.value, Math.round(gs.pot.value * 0.66)), gs.maxRaise.value))
        else if (gs.toCall.value > 0) heroCall()
        else heroCheck()
      }
      else if (heroKind === 'nit' && street === 'preflop' && advice && advice.action !== 'RAISE') {
        if (gs.toCall.value > 0) heroFold(); else heroCheck()
      }
      else if (advice) coachAct(advice.action, advice.raiseTo)
      else heroFold()
    }, 20)
  }
}
</script>

<template>
  <div class="min-h-screen bg-gray-950 text-white">
    <SetupScreen
      v-if="phase === 'setup'"
      @start="handleStart"
    />

    <!-- Timeout Screen -->
    <div v-else-if="phase === 'timeout'" class="flex items-center justify-center min-h-screen">
      <div class="max-w-md text-center space-y-6 p-8">
        <div class="text-6xl">⏸</div>
        <h2 class="text-2xl font-bold">Session Paused</h2>
        <p class="text-gray-400">
          No activity for 5 minutes. Your session has been saved and any hand in progress was folded.
        </p>
        <div class="bg-gray-800/50 rounded-xl p-4 space-y-1 text-sm">
          <div class="flex justify-between">
            <span class="text-gray-400">Hands played</span>
            <span class="text-white font-mono">{{ session.handsPlayed }}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-gray-400">Stack</span>
            <span class="text-white font-mono">{{ money(gs.hero.value?.chips || 0) }}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-gray-400">Profit</span>
            <span :class="session.totalProfit >= 0 ? 'text-green-400' : 'text-red-400'" class="font-mono">
              {{ signedMoney(session.totalProfit) }}
            </span>
          </div>
        </div>
        <div class="flex gap-3 justify-center">
          <UButton color="primary" size="lg" @click="resumeFromTimeout">
            Resume Playing
          </UButton>
          <UButton variant="outline" color="neutral" size="lg" @click="backToSetup">
            End Session
          </UButton>
        </div>
      </div>
    </div>

    <!-- Busted Screen -->
    <div v-else-if="phase === 'busted'" class="flex items-center justify-center min-h-screen">
      <div class="max-w-md text-center space-y-6 p-8">
        <div class="text-6xl">💀</div>
        <h2 class="text-2xl font-bold text-red-400">Busted!</h2>
        <p class="text-gray-400">
          You've lost your entire stack. Session has been saved.
        </p>
        <div class="bg-gray-800/50 rounded-xl p-4 space-y-1 text-sm">
          <div class="flex justify-between">
            <span class="text-gray-400">Hands played</span>
            <span class="text-white font-mono">{{ session.handsPlayed }}</span>
          </div>
          <div class="flex justify-between">
            <span class="text-gray-400">Final result</span>
            <span class="text-red-400 font-mono">-{{ money(session.startingStack) }}</span>
          </div>
        </div>
        <div class="flex gap-3 justify-center">
          <UButton v-if="careerMode" color="primary" size="lg" @click="() => endCareerSession('felted')">
            Back to Career
          </UButton>
          <UButton v-if="!careerMode && config.session.rebuyEnabled" color="primary" size="lg" @click="handleRebuy">
            Re-buy ({{ money(startingStack) }})
          </UButton>
          <UButton v-if="!careerMode" variant="outline" color="neutral" size="lg" @click="backToSetup">
            End Session
          </UButton>
          <NuxtLink to="/stats">
            <UButton variant="ghost" color="neutral" size="lg">
              View Stats
            </UButton>
          </NuxtLink>
        </div>
        <p class="text-xs text-gray-400">
          Re-buy starts a new session — your bust-out is recorded separately.
        </p>
      </div>
    </div>

    <!-- Game Table -->
    <div v-else-if="phase === 'table'" class="p-3 sm:p-4 fit:flex fit:h-[calc(100dvh-2.25rem)] fit:flex-col fit:overflow-hidden fit:py-3">
      <!-- Top bar -->
      <div class="flex flex-wrap items-center gap-x-2 max-sm:gap-x-1.5 gap-y-2 mb-3 max-sm:mb-1 max-w-[110rem] mx-auto fit:mb-2 fit:w-full fit:max-w-[140rem] fit:shrink-0">
        <UButton
          variant="outline"
          color="neutral"
          size="sm"
          icon="i-lucide-arrow-left"
          @click="pressLeave"
        >
          <span class="max-sm:sr-only">{{ careerMode ? 'Leave table' : 'Setup' }}</span>
        </UButton>
        <UTooltip text="Hold the bots and the inactivity clock. Key: P">
          <UButton
            variant="outline"
            color="neutral"
            size="sm"
            :icon="engine.paused.value ? 'i-lucide-play' : 'i-lucide-pause'"
            :aria-pressed="engine.paused.value"
            @click="setPaused(!engine.paused.value)"
          >
            <span class="max-sm:sr-only">{{ engine.paused.value ? 'Resume' : 'Pause' }}</span>
          </UButton>
        </UTooltip>

        <div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 pl-1 text-sm">
          <h1 class="font-semibold text-white">
            <span class="max-sm:sr-only">{{ settings?.playerCount === 6 ? '6-Max ' : settings?.playerCount === 2 ? 'Heads-up ' : '' }}NL Hold'em </span>{{ stakeLabel(sb, bb) }}
          </h1>
          <span class="text-gray-400 font-mono text-xs">Hand #{{ session.handsPlayed + (gs.dealt.value && gs.street.value !== 'showdown' ? 1 : 0) }}</span>
          <span class="text-xs px-2 py-0.5 rounded bg-gray-800 text-gray-300 uppercase tracking-wide">
            {{ gs.street.value }}
          </span>
        </div>

        <div class="ml-auto flex max-sm:contents flex-wrap items-center gap-2">
          <div
            v-if="gs.hero.value"
            class="flex items-center gap-1.5 bg-gray-800/80 border border-gray-700/50 rounded-lg px-3 py-1 max-sm:px-1.5"
          >
            <span class="text-xs text-gray-400 max-sm:hidden">Stack</span>
            <span
              class="text-base font-bold font-mono tabular-nums min-w-[3.5rem] text-right max-sm:hidden"
              :class="gs.hero.value.chips >= startingStack ? 'text-green-400' : 'text-red-400'"
            >
              {{ formatPot(gs.hero.value.chips) }}
            </span>
            <span
              class="text-xs font-mono tabular-nums min-w-[3rem] max-sm:min-w-0"
              :class="gs.hero.value.chips !== startingStack
                ? (gs.hero.value.chips >= startingStack ? 'text-green-500/60' : 'text-red-500/60')
                : 'invisible'"
            >
              ({{ gs.hero.value.chips >= startingStack ? '+' : '−' }}{{ formatPot(Math.abs(gs.hero.value.chips - startingStack)) }})
            </span>
          </div>

          <UTooltip text="Show chip amounts in dollars or in big blinds">
            <div class="flex rounded-lg border border-gray-700/60 bg-gray-800/70 p-0.5" role="radiogroup" aria-label="Chip amounts">
              <button
                v-for="u in (['$', 'bb'] as const)"
                :key="u"
                role="radio"
                :aria-checked="chipUnit === u"
                class="px-2.5 max-sm:px-1.5 py-1 rounded-md text-xs font-semibold transition-colors"
                :class="chipUnit === u ? 'bg-gray-600 text-white' : 'text-gray-400 hover:text-gray-200'"
                @click="chipUnit = u"
              >
                {{ u === '$' ? '$' : 'BB' }}
              </button>
            </div>
          </UTooltip>

          <!-- How the table reads the hero's style, once it has a read -->
          <UTooltip v-if="heroImage" :text="`How the bots read your play. ${heroImage.lines.join(' ')}`">
            <span
              class="hidden sm:flex items-center gap-1.5 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-200"
              data-testid="hero-image"
            >
              <span class="font-normal text-sky-300/80">Your image</span>
              {{ heroImage.label }}
            </span>
          </UTooltip>

          <UTooltip text="Deal the next hand a few seconds after each one ends. Key: A">
            <button
              role="switch"
              :aria-checked="autoDeal"
              class="flex items-center gap-2 rounded-lg border border-gray-700/60 bg-gray-800/70 px-2.5 max-sm:px-1.5 py-1.5 text-xs font-semibold text-gray-200 hover:border-gray-500"
              @click="autoDeal = !autoDeal"
            >
              <span class="relative inline-block h-3.5 w-6 rounded-full transition-colors" :class="autoDeal ? 'bg-emerald-500' : 'bg-gray-600'">
                <span class="absolute top-0.5 h-2.5 w-2.5 rounded-full bg-white transition-all" :class="autoDeal ? 'left-3' : 'left-0.5'" />
              </span>
              <span>Auto<span class="max-sm:sr-only">-deal</span></span>
            </button>
          </UTooltip>

          <UTooltip text="This session: hands, results, bankroll, milestones, export">
            <UButton variant="outline" color="neutral" size="sm" icon="i-lucide-clipboard-list" @click="panelDialog = 'session'">
              <span class="max-sm:sr-only">Session</span>
            </UButton>
          </UTooltip>
          <UTooltip text="Opening and re-raising ranges for your position, as the coach plays them">
            <UButton variant="outline" color="neutral" size="sm" icon="i-lucide-grid-3x3" @click="panelDialog = 'ranges'">
              <span class="max-sm:sr-only">Ranges</span>
            </UButton>
          </UTooltip>
          <NuxtLink to="/stats">
            <UButton variant="outline" color="neutral" size="sm" icon="i-lucide-bar-chart-2">
              <span class="max-sm:sr-only">Stats</span>
            </UButton>
          </NuxtLink>
        </div>
      </div>

      <!-- Main layout -->
      <div class="flex flex-col xl:flex-row gap-4 max-w-[110rem] mx-auto items-start fit:min-h-0 fit:w-full fit:max-w-[140rem] fit:flex-1 fit:items-stretch">
        <!-- Commentary column (left). Sticks below the app bar (h-9 = 2.25rem)
             plus the original 1rem gap, so it doesn't slide under the hub exit
             while you scroll a long hand. -->
        <div class="hidden xl:block w-72 2xl:w-80 shrink-0 xl:sticky xl:top-13 fit:static! fit:h-full fit:min-h-0">
          <CommentaryPanel
            :lines="commentary.lines.value"
            :enabled="commentary.enabled.value"
            :mode="commentary.mode.value"
            :norman-silence="commentary.normanSilence.value"
            :norman-serious="commentary.normanSerious.value"
            :lon-analysis="commentary.lonAnalysis.value"
            :hand-over="gs.street.value === 'showdown'"
            :paused="engine.paused.value"
            @update:enabled="commentary.enabled.value = $event"
            @update:mode="commentary.mode.value = $event"
            @update:norman-silence="commentary.normanSilence.value = $event"
            @update:norman-serious="commentary.normanSerious.value = $event"
            @update:lon-analysis="commentary.lonAnalysis.value = $event"
            @update:paused="setPaused($event)"
          />
        </div>
        <!-- w-full: the parent is items-start, so without an explicit width this
             column shrink-wraps below xl and the table collapses to ~315px. -->
        <div class="w-full flex-1 min-w-0 space-y-3 pt-2 fit:flex fit:min-h-0 fit:flex-col fit:space-y-2 fit:pt-0!">
          <!-- In a window that fits, the table takes the height left over and is
               sized by whichever of width and height runs out first (16:10).
               The padding is room for the seats that hang over the rail. -->
          <div class="fit:flex fit:min-h-0 fit:flex-1 fit:items-center fit:justify-center fit:px-2 fit:pt-7 fit:pb-9 fit:[container-type:size]">
          <PokerTable
            ref="pokerTable"
            class="fit:w-[min(100cqw,calc(100cqh*1.6))]! fit:max-w-none!"
            :player-count="settings?.playerCount || 6"
            :dealer-seat="gs.dealt.value ? gs.dealerSeat.value : -1"
          >
            <template #community>
              <PlayingCard
                v-for="(card, i) in gs.visibleCommunity.value"
                :key="i"
                :card="card"
                :face-up="true"
                size="board"
              />
              <div
                v-for="i in (5 - gs.visibleCommunity.value.length)"
                :key="'empty-' + i"
                class="w-[clamp(3rem,7.6cqw,5rem)] aspect-[5/7] rounded-lg border border-dashed border-emerald-200/15"
              />
            </template>

            <template #pot>
              <div class="flex items-baseline gap-2 rounded-full bg-black/35 px-3 sm:px-4 py-0.5 sm:py-1 whitespace-nowrap">
                <span class="text-xs sm:text-sm text-emerald-100/70">Pot</span>
                <span class="text-sm sm:text-xl font-bold font-mono tabular-nums text-amber-300">{{ formatPot(gs.pot.value) }}</span>
              </div>
            </template>

            <!-- Chips each player has put in this street, on the felt in front of them -->
            <template #bet="{ seatIndex }">
              <div
                v-if="gs.street.value !== 'showdown' && (gs.playerStates.value[seatIndex]?.betThisRound ?? 0) > 0"
                class="flex flex-col items-center gap-0.5"
              >
                <ChipStack
                  :amount="gs.playerStates.value[seatIndex]!.betThisRound"
                  :stake-level="settings?.stakeLevel || 3"
                  compact
                  class="hidden sm:flex"
                />
                <span class="rounded-full bg-black/40 px-1.5 text-[0.65rem] sm:text-sm font-bold font-mono tabular-nums text-amber-200 whitespace-nowrap">
                  {{ formatPot(gs.playerStates.value[seatIndex]!.betThisRound) }}
                </span>
              </div>
            </template>

            <template #seat="{ seatIndex }">
              <PlayerSeat
                v-if="gs.playerStates.value[seatIndex]"
                :name="gs.playerStates.value[seatIndex].isHero ? 'You' : gs.playerStates.value[seatIndex].name"
                :chips="gs.playerStates.value[seatIndex].chips"
                :position="positions[seatIndex] || ''"
                :hole-cards="gs.playerStates.value[seatIndex].holeCards"
                :show-cards="gs.playerStates.value[seatIndex].isHero || ((gs.street.value === 'showdown' || gs.runout.value) && !gs.playerStates.value[seatIndex].folded) || (commentary.enabled.value && commentary.mode.value === 'tv')"
                :is-hero="gs.playerStates.value[seatIndex].isHero"
                :is-active="gs.activeSeat.value === seatIndex"
                :folded="gs.playerStates.value[seatIndex].folded"
                :reveal-folded="gs.street.value === 'showdown'"
                :eliminated="gs.playerStates.value[seatIndex].eliminated"
                :stake-level="settings?.stakeLevel || 3"
                :peekable="!gs.playerStates.value[seatIndex].isHero && !gs.playerStates.value[seatIndex].folded"
                :win-pct="runoutPct[seatIndex] ?? null"
                :last-action="gs.playerStates.value[seatIndex].lastAction"
                :current-bet-amount="gs.playerStates.value[seatIndex].currentBetAmount"
                :tilted="gs.playerStates.value[seatIndex].tilt.tilted"
                :tilt-severity="effectiveTiltSeverity(gs.playerStates.value[seatIndex].tilt, gs.playerStates.value[seatIndex].tiltMultiplier)"
                @settings="openBotSettings(seatIndex)"
              />
            </template>
          </PokerTable>

          </div>

          <!-- Status line: one row of fixed height under the table, so nothing
               below it moves as the action passes around. In the fitted layout
               the height is exact, not a minimum: the table takes the height
               left over, so a taller status line would shrink it. Anything
               taller (a bot's thinking notes) stays centred on the row and
               spills evenly into the gap above and the dock below; anchored
               to the bottom it reached the hero's seat. -->
          <div class="relative z-10 flex min-h-[3.25rem] flex-wrap items-center justify-center gap-x-3 gap-y-2 fit:h-[3.25rem] tight:h-[2.5rem]! fit:shrink-0 fit:flex-nowrap fit:items-center">
            <!-- Paused -->
            <div
              v-if="engine.paused.value"
              class="inline-flex items-center gap-3 rounded-full border border-sky-500/50 bg-sky-900/40 px-5 py-2"
            >
              <UIcon name="i-lucide-pause" class="h-4 w-4 text-sky-300" />
              <span class="text-sm font-semibold text-sky-100">Paused</span>
              <button class="text-xs text-sky-200 underline underline-offset-2 hover:text-white" @click="setPaused(false)">resume</button>
            </div>

            <!-- Hero's turn -->
            <div
              v-else-if="gs.heroTurn.value"
              class="inline-flex items-center gap-3 bg-amber-900/40 border-2 border-amber-500/60 rounded-full px-5 py-2 shadow-lg shadow-amber-500/10"
            >
              <div class="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />
              <span v-if="foldAskedAt !== null" role="status" class="text-sm sm:text-base font-bold text-amber-200">
                Checking is free
                <span class="text-amber-400/80 font-normal ml-1">— press Fold again to give up the hand</span>
              </span>
              <span v-else class="text-sm sm:text-base font-bold text-amber-200">
                Your turn
                <span class="text-amber-400/80 font-normal ml-1 font-mono tabular-nums">{{ gs.toCall.value > 0 ? `— ${formatPot(gs.toCall.value)} to call` : '— check or bet' }}</span>
              </span>
            </div>

            <!-- All-in: the board is being dealt out -->
            <div
              v-else-if="gs.runout.value && gs.street.value !== 'showdown'"
              role="status"
              class="inline-flex items-center gap-2 rounded-full border border-amber-500/60 bg-amber-900/40 px-5 py-2 text-sm font-bold text-amber-200 sm:text-base"
            >
              All-in
              <span v-if="runoutPct[0] !== undefined" class="font-normal text-amber-100/90">— you win <span class="font-mono font-bold tabular-nums">{{ Math.round(runoutPct[0]) }}%</span> of the time from here</span>
              <span v-else class="font-normal text-amber-100/90">— the rest of the board is dealt out</span>
            </div>

            <!-- Bot thinking -->
            <div
              v-else-if="gs.dealt.value && gs.street.value !== 'showdown' && gs.activePlayers.value.length > 1 && gs.activeSeat.value > 0"
              class="bg-gray-900/80 backdrop-blur-sm border border-gray-700/50 rounded-2xl px-5 py-2 shadow-lg max-w-md"
            >
              <!-- Header: name + dots -->
              <div class="flex items-center gap-3">
                <div class="flex gap-1.5 shrink-0">
                  <div class="w-2 h-2 rounded-full bg-green-400 animate-bounce" style="animation-delay: 0ms;" />
                  <div class="w-2 h-2 rounded-full bg-green-400 animate-bounce" style="animation-delay: 150ms;" />
                  <div class="w-2 h-2 rounded-full bg-green-400 animate-bounce" style="animation-delay: 300ms;" />
                </div>
                <span class="text-sm font-medium text-white">
                  {{ gs.playerStates.value[gs.activeSeat.value]?.name || 'Bot' }}
                  <span class="text-gray-400 font-normal">is thinking</span>
                </span>
              </div>
              <!-- Thinking insight -->
              <div v-if="gs.botThinkingInsight.value && gs.botThinkingInsight.value.factors.length > 0" class="mt-1.5 space-y-0.5 border-t border-gray-700/30 pt-1.5">
                <div
                  v-for="(factor, fi) in gs.botThinkingInsight.value.factors"
                  :key="fi"
                  class="text-[0.65rem] font-mono leading-tight"
                  :class="fi === 0 ? 'text-gray-300' : 'text-gray-400'"
                >
                  <span class="text-gray-400 mr-1">{{ fi === 0 ? '>' : ' ' }}</span>{{ factor }}
                </div>
              </div>
            </div>

            <!-- Queued action (before hero's turn) -->
            <div
              v-if="queuedAction && !gs.heroTurn.value && !gs.hero.value?.folded && gs.street.value !== 'showdown'"
              class="inline-flex items-center gap-3 bg-gray-800/60 border border-gray-600/40 rounded-full px-4 py-1.5"
            >
              <span class="text-xs text-gray-400">Queued:</span>
              <span class="text-sm font-semibold uppercase" :class="{
                'text-red-400': queuedAction === 'fold',
                'text-gray-300': queuedAction === 'check',
                'text-blue-400': queuedAction === 'call',
              }">{{ queuedAction === 'fold' ? 'check / fold' : queuedAction }}{{ queuedAction === 'call' ? ` ${formatPot(queuedCallPrice)}` : '' }}</span>
              <button
                class="text-xs text-gray-400 hover:text-white underline underline-offset-2 transition-colors"
                @click="queuedAction = null"
              >
                cancel
              </button>
            </div>

            <!-- Pre-action buttons (when not hero's turn yet) -->
            <div
              v-else-if="!gs.heroTurn.value && !gs.hero.value?.folded && !heroAllIn && gs.street.value !== 'showdown' && gs.dealt.value"
              class="flex gap-2"
            >
              <UTooltip text="Folds to a bet when it's your turn, or checks if checking is free. Click cancel to change your mind.">
                <UButton size="xs" variant="soft" color="error" @click="() => { queuedAction = 'fold' }">
                  Check / fold
                </UButton>
              </UTooltip>
              <UTooltip :text="gs.toCall.value > 0 ? `Queue a call of ${formatPot(gs.toCall.value)} — will execute when it\'s your turn, unless the price changes first` : 'Queue a check — will execute when it\'s your turn, unless someone bets first'">
                <UButton size="xs" variant="soft" color="neutral" @click="queueCallOrCheck">
                  Pre-{{ gs.toCall.value > 0 ? 'call' : 'check' }}
                </UButton>
              </UTooltip>
            </div>
          </div>

          <!-- Action dock: the bet controls stay on screen for the whole hand
               (dimmed until it is the hero's turn); the buttons that follow a
               hand take the same space, so the page keeps its height. In the
               fitted layout that space is one fixed height (two rows of sizing
               controls plus the buttons), whatever is in it, so the table above
               never changes size between bets -->
          <div data-dock class="sticky bottom-0 z-20 -mx-3 flex min-h-[7.5rem] phone-short:min-h-0 items-start justify-center bg-gray-950/95 px-3 pt-1.5 pb-2 fit:static fit:mx-0 fit:h-[10rem] fit:shrink-0 fit:items-end fit:bg-transparent fit:p-0 tight:h-[8.5rem]!">
            <BetControls
              v-if="gs.dealt.value && gs.street.value !== 'showdown' && gs.hero.value && !gs.hero.value.folded && !heroAllIn"
              v-model:amount="raiseAmount"
              :pot="gs.pot.value"
              :to-call="gs.toCall.value"
              :min-raise="gs.minRaise.value"
              :max-raise="gs.maxRaise.value"
              :hero-bet="gs.hero.value?.betThisRound ?? 0"
              :raise-allowed="gs.heroCanRaise.value"
              :bb="bb"
              :street="gs.street.value"
              :coach-raise-to="coach.mode.value === 'before' && coach.advice.value?.action === 'RAISE' ? coach.advice.value.raiseTo : null"
              :enabled="gs.heroTurn.value && !engine.paused.value"
              :fold-asked="foldAskedAt !== null"
              @fold="pressFold"
              @check="heroCheck"
              @call="heroCall"
              @raise="heroRaise"
            />

            <p v-else-if="heroAllIn" class="self-center text-sm text-gray-300 fit:mb-5 fit:self-end">
              {{ gs.runout.value ? 'No more betting: the board decides it.' : 'You are all-in. Waiting for the others to call or fold.' }}
            </p>

            <p
              v-else-if="gs.dealt.value && gs.street.value !== 'showdown' && gs.hero.value?.folded"
              class="self-center text-sm text-gray-400 fit:mb-5 fit:self-end"
            >
              You folded. The hand plays out<template v-if="autoDeal">, then the next one is dealt</template>.
            </p>

          <!-- Showdown actions -->
          <div v-else-if="gs.street.value === 'showdown'" class="flex flex-wrap items-center justify-center gap-3 self-center fit:mb-1 fit:self-end">
            <template v-if="gs.heroBusted.value">
              <UButton
                v-if="freeRebuyAllowed(careerMode, config.session.rebuyEnabled)"
                color="primary"
                size="lg"
                @click="handleRebuy"
              >
                Buy More Chips ({{ formatPot(startingStack) }})
              </UButton>
              <!-- Career: no free stack — the felted session settles against the bankroll -->
              <UButton
                v-if="careerMode"
                color="primary"
                size="lg"
                @click="() => endCareerSession('felted')"
              >
                Back to Career
              </UButton>
              <UButton
                v-else
                variant="outline"
                color="neutral"
                size="lg"
                @click="() => { phase = 'busted' }"
              >
                Cash Out
              </UButton>
            </template>
            <template v-else-if="tableCleared">
              <span class="self-center text-sm text-amber-300 font-semibold">You busted the whole table.</span>
              <UButton v-if="!careerMode" color="primary" size="lg" @click="backToSetup">
                New Table
              </UButton>
            </template>
            <UButton
              v-else
              color="primary"
              size="xl"
              @click="dealNewHand"
            >
              Deal Next Hand
              <kbd class="hidden sm:inline rounded bg-black/25 px-1.5 py-0.5 text-[0.65rem] font-semibold">D</kbd>
            </UButton>
            <!-- Auto-deal, where the choice is made: off (the default) leaves
                 the finished hand on the table, every card face up, until the
                 player deals. -->
            <button
              v-if="!gs.heroBusted.value && !tableCleared"
              role="switch"
              :aria-checked="autoDeal"
              aria-label="Auto-deal"
              class="flex items-center gap-2.5 self-center rounded-lg border px-3 py-2 text-sm font-semibold transition-colors"
              :class="autoDeal ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-200' : 'border-gray-600 bg-gray-800/80 text-gray-200 hover:border-gray-400'"
              @click="autoDeal = !autoDeal"
            >
              <span class="relative inline-block h-5 w-9 rounded-full transition-colors" :class="autoDeal ? 'bg-emerald-500' : 'bg-gray-600'">
                <span class="absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all" :class="autoDeal ? 'left-[1.125rem]' : 'left-0.5'" />
              </span>
              <span class="text-left leading-tight">
                Auto-deal {{ autoDeal ? 'on' : 'off' }}
                <span class="block text-[0.7rem] font-normal text-gray-400">
                  {{ autoDeal ? (engine.paused.value ? 'waits while paused' : 'next hand shortly…') : 'study the table, then deal' }}
                </span>
              </span>
              <kbd class="hidden sm:inline rounded bg-black/25 px-1.5 py-0.5 text-[0.65rem] font-semibold">A</kbd>
            </button>
            <!-- The hand just played, street by street, on the review page -->
            <NuxtLink
              v-if="gs.street.value === 'showdown' && session.handsPlayed > 0"
              :to="`/replay-hand?n=${session.handsPlayed}`"
              class="flex items-center gap-2 self-center rounded-lg border border-gray-600 bg-gray-800/80 px-3 py-2 text-sm font-semibold text-gray-200 hover:border-gray-400"
              data-testid="review-hand"
            >
              <UIcon name="i-lucide-list-tree" class="size-4" />
              <span class="text-left leading-tight">
                Review hand
                <span v-if="coach.reviews.value.length" class="hidden sm:block text-[0.7rem] font-normal text-gray-400">
                  {{ coach.reviews.value.filter(r => r.grade === 'match').length }} of {{ coach.reviews.value.length }} decisions with the coach
                </span>
              </span>
            </NuxtLink>
            <UButton
              v-if="careerMode && !gs.heroBusted.value && (!gs.dealt.value || gs.street.value === 'showdown')"
              variant="outline"
              color="neutral"
              size="lg"
              @click="() => endCareerSession('leave')"
            >
              Leave table (bank {{ money(gs.hero.value?.chips ?? 0) }})
            </UButton>
          </div>
          </div>
        </div>

        <!-- Stats column -->
        <div class="w-full xl:w-80 2xl:w-[23rem] shrink-0 xl:sticky xl:top-13 xl:max-h-[calc(100vh-4rem)] xl:overflow-y-auto xl:pr-1 fit:static! fit:h-full fit:max-h-none! fit:min-h-0 fit:overflow-visible! fit:pr-0!">
          <StatsPanel
            :analysis="coach.analysis.value"
            :coach-mode="coach.mode.value"
            :dialog="panelDialog"
            @update:dialog="panelDialog = $event"
            :advice="coach.advice.value"
            :odds="coach.odds.value"
            :runout-pct="runoutPct[0] ?? null"
            :table-players="gs.playerStates.value.filter(p => !p.eliminated).length"
            :reviews="coach.reviews.value"
            :tally="coach.tally.value"
            :opponents="coach.opponents.value"
            :focus="coach.focus.value"
            :hand-log="gs.handActionLog.value"
            :hole-cards="gs.heroHoleCards.value as [import('~/utils/cards').Card, import('~/utils/cards').Card] | null"
            :community="gs.visibleCommunity.value"
            :street="gs.street.value"
            :num-opponents="gs.activePlayers.value.length - 1"
            :position="heroPosition"
            :pot="gs.pot.value"
            :to-call="gs.toCall.value"
            :hero-chips="gs.hero.value?.chips || 0"
            :hero-turn="gs.heroTurn.value && !engine.paused.value"
            :hero-folded="gs.hero.value?.folded || false"
            :hero-won="gs.heroWonHand.value"
            :win-amount="gs.heroWinAmount.value"
            :hero-wagered="gs.heroTotalWagered.value"
            :hero-net-profit="heroHandNet"
            :winner-name="gs.handWinnerName.value"
            :hero-split="splitSharers.includes(0)"
            :winner-cards="gs.handWinnerId.value >= 0 && gs.playerStates.value[gs.handWinnerId.value]?.holeCards ? gs.playerStates.value[gs.handWinnerId.value].holeCards!.map(c => displayCard(c)).join(' ') : ''"
            :winner-hand="gs.handWinnerId.value >= 0 && gs.playerStates.value[gs.handWinnerId.value]?.holeCards && gs.visibleCommunity.value.length >= 3 ? describeHand(gs.playerStates.value[gs.handWinnerId.value].holeCards!, gs.visibleCommunity.value) : ''"
            :showdown-players="showdownPlayers"
            :session-stats="session"
            :milestones="sessionMilestones"
            @act="coachAct"
            @update:coach-mode="coach.mode.value = $event"
            @pin="coach.pin"
            @profile="openBotProfile"
            @export-json="downloadJSON"
            @export-csv="downloadCSV"
            :can-reset-session="!careerMode"
            @reset-session="resetSession"
          />
        </div>
      </div>

      <!-- Bot Profile Modal -->
      <BotProfileModal
        v-if="selectedBotConfig"
        v-model:open="botModalOpen"
        :bot-config="selectedBotConfig"
        :is-pro="selectedBotIsPro"
        @reset="resetBotToDefault"
      />

      <UModal v-model:open="leaveAsked" title="Leave in the middle of a hand?" :description="chipsAtRisk > 0 ? `You have ${formatPot(chipsAtRisk)} in this pot, and it stays there if you leave now.` : 'The hand is over: nothing is lost by leaving now.'">
        <template #footer>
          <UButton color="primary" @click="() => { leaveAsked = false }">Finish the hand</UButton>
          <UButton variant="outline" color="error" data-testid="leave-anyway" @click="leaveTable">
            {{ careerMode ? `Leave with ${formatPot(gs.hero.value?.chips ?? 0)}` : 'Leave anyway' }}
          </UButton>
        </template>
      </UModal>

      <!-- Footer -->
      <div class="flex items-center justify-center gap-4 py-4 mt-4 border-t border-gray-800/40 text-xs text-gray-400 fit:mt-1 fit:shrink-0 fit:border-0 fit:py-0 tight:hidden">
        <NuxtLink to="/bots" class="hover:text-gray-400 transition-colors">Bots</NuxtLink>
        <span>&middot;</span>
        <NuxtLink to="/analysis" class="hover:text-gray-400 transition-colors">Bot Analysis</NuxtLink>
        <span>&middot;</span>
        <NuxtLink to="/replay-hand" class="hover:text-gray-400 transition-colors">Hand Review</NuxtLink>
        <span>&middot;</span>
        <a href="https://github.com/cschweda/metaincognita-holdem" target="_blank" rel="noopener" class="hover:text-gray-400 transition-colors flex items-center gap-1">
          <svg class="w-3.5 h-3.5" viewBox="0 0 24 24" fill="currentColor"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z"/></svg>
          GitHub
        </a>
      </div>
    </div>
  </div>
</template>
