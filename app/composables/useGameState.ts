/**
 * Shared game state — reactive refs and computed properties used by
 * both the main game page (index.vue) and the replay page (replay.vue).
 */
import type { Card } from '~/utils/cards'
import type { TiltState } from '~/utils/botDecision'

export interface PlayerState {
  id: number
  name: string
  chips: number
  holeCards: [Card, Card] | null
  folded: boolean
  eliminated: boolean
  isHero: boolean
  lastAction: string | null
  currentBetAmount: number
  betThisRound: number
  totalInvested: number  // total chips invested this hand (blinds + all bets)
  tilt: TiltState
  tiltMultiplier: number
}

export function useGameState(bb: Ref<number>, currentBetRef?: Ref<number>) {
  const playerStates = ref<PlayerState[]>([])
  const dealerSeat = ref(0)
  const street = ref<'preflop' | 'flop' | 'turn' | 'river' | 'showdown'>('preflop')
  const dealt = ref(false)
  const activeSeat = ref(-1)
  const pot = ref(0)
  const currentBet = currentBetRef ?? ref(0)
  const waitingForHero = ref(false)
  const allCommunity = ref<Card[]>([])
  const animating = ref(false)
  // Everyone still in is all-in (or nobody is left to bet against): the hands
  // are face up and the rest of the board is dealt out
  const runout = ref(false)
  const handActionLog = ref<string[]>([])
  const streetAtEnd = ref<string>('preflop')
  const heroWonHand = ref(false)
  const heroWinAmount = ref(0)
  const heroTotalWagered = ref(0)
  const handWinnerName = ref('')
  const handWinnerId = ref(-1)
  const needsToAct = ref<Set<number>>(new Set())
  const lastRaiseIncrement = ref(0) // tracks the last raise size for min-raise enforcement
  // Players who may only call or fold: a short all-in raised over them after
  // they had acted (half-raise rule). Owned by utils/bettingEngine.
  const raiseClosed = ref<Set<number>>(new Set())
  // Bet level of the last full bet/raise this street (short all-ins stack on it)
  const fullBetLevel = ref(0)

  // Bot thinking insight — shown in the UI during the thinking delay
  const botThinkingInsight = ref<{
    chenScore?: number
    chenPlusScore?: number
    position?: string
    handStrength?: string    // "Top Pair", "Flush Draw", "Air", etc.
    boardTexture?: string    // "Dry, Ace-high", "Wet, connected", etc.
    factors: string[]        // reasoning lines shown one at a time
  } | null>(null)

  const hero = computed(() => playerStates.value[0])
  const heroHoleCards = computed(() => hero.value?.holeCards || null)

  const visibleCommunity = computed(() => {
    const s = street.value === 'showdown' ? streetAtEnd.value : street.value
    switch (s) {
      case 'preflop': return []
      case 'flop': return allCommunity.value.slice(0, 3)
      case 'turn': return allCommunity.value.slice(0, 4)
      case 'river': return allCommunity.value.slice(0, 5)
      default: return []
    }
  })

  const toCall = computed(() => {
    if (!hero.value) return 0
    return Math.max(0, currentBet.value - hero.value.betThisRound)
  })

  const minRaise = computed(() => {
    if (currentBet.value === 0) return bb.value
    return currentBet.value + Math.max(lastRaiseIncrement.value, bb.value)
  })

  const maxRaise = computed(() => hero.value?.chips || 0)
  // The hero may raise when the betting is open to them (no short all-in has
  // closed it), they have chips beyond the call, and somebody else still has
  // chips to answer with. Against players who are all all-in there is nothing
  // to raise: the extra chips would only come straight back.
  const heroCanRaise = computed(() => {
    const h = hero.value
    if (!h || raiseClosed.value.has(0)) return false
    if (h.chips <= toCall.value) return false
    return playerStates.value.some(p => p.id !== h.id && !p.folded && !p.eliminated && p.chips > 0)
  })
  const heroTurn = computed(() => waitingForHero.value && !hero.value?.folded && street.value !== 'showdown')
  const heroBusted = computed(() => hero.value && hero.value.chips <= 0 && street.value === 'showdown')
  const activePlayers = computed(() => playerStates.value.filter(p => !p.folded && !p.eliminated))
  const activeNonAllIn = computed(() => activePlayers.value.filter(p => p.chips > 0))

  function resetGameState() {
    pot.value = 0
    currentBet.value = 0
    activeSeat.value = -1
    waitingForHero.value = false
    street.value = 'preflop'
    dealt.value = true
    runout.value = false
    heroWonHand.value = false
    heroWinAmount.value = 0
    botThinkingInsight.value = null
    heroTotalWagered.value = 0
    handWinnerId.value = -1
    handWinnerName.value = ''
    streetAtEnd.value = 'preflop'
    lastRaiseIncrement.value = bb.value
    raiseClosed.value = new Set()
  }

  return {
    playerStates, dealerSeat, street, dealt, activeSeat,
    pot, currentBet, waitingForHero, allCommunity, animating, runout,
    handActionLog, streetAtEnd, heroWonHand, heroWinAmount,
    heroTotalWagered, handWinnerName, handWinnerId, needsToAct, lastRaiseIncrement, raiseClosed, fullBetLevel,
    botThinkingInsight,
    hero, heroHoleCards, visibleCommunity, toCall, minRaise, maxRaise, heroCanRaise,
    heroTurn, heroBusted, activePlayers, activeNonAllIn,
    resetGameState,
  }
}
