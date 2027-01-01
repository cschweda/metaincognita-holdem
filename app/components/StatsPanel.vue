<script setup lang="ts">
/**
 * The table's side panel — a stack of collapsible cards: the result of the
 * hand just played, the coach, the numbers behind the hero's hand (equity,
 * pot odds, outs, stack-to-pot, with the full breakdown one click away), the
 * opponent in focus, the hand log, session summary and export, and the
 * preflop range charts. The table page owns the analysis and the advice;
 * this only lays them out.
 */
import type { Card } from '~/utils/cards'
import { displayCard, RANK_DISPLAY, SUIT_SYMBOLS } from '~/utils/cards'
import { HAND_RANK_NAMES, type HandAnalysis, callPrice } from '~/utils/handAnalysis'
import type { CallOdds, CoachAdvice, CoachAction } from '~/utils/coach'
import type { CoachMode, CoachReviewEntry } from '~/components/CoachCard.vue'
import type { OpponentEntry } from '~/components/OpponentCard.vue'
import { useChipFormat, signedMoney } from '~/utils/chipFormat'
import { getRelevantRanges, getActionRange, categorizeHands } from '~/utils/ranges'

export type PanelDialog = 'breakdown' | 'session' | 'ranges'

const props = defineProps<{
  analysis: HandAnalysis | null // the hero's hand, analysed by the table page (one Monte Carlo pass for the whole panel)
  coachMode: CoachMode
  /** Which of the panel's dialogs is open: the full breakdown, the session, or the ranges. */
  dialog?: PanelDialog | null
  advice: CoachAdvice | null
  /** The price of the call and what it says, held to the coach's advice (utils/coach.ts callOdds). */
  odds?: CallOdds | null
  reviews: readonly CoachReviewEntry[]
  tally: { match: number; close: number; differs: number }
  opponents: readonly OpponentEntry[]
  focus: { name: string | null; label: string; pinned: boolean }
  handLog: readonly string[]
  holeCards: [Card, Card] | null
  community: Card[]
  street: string
  numOpponents: number
  /** Players dealt in: the opening range depends on it. */
  tablePlayers?: number
  /** The hero's chance with every hand face up, while an all-in is dealt out. */
  runoutPct?: number | null
  position: string
  pot?: number
  toCall?: number
  heroChips?: number
  heroTurn?: boolean
  heroFolded?: boolean
  heroWon?: boolean
  winAmount?: number
  heroWagered?: number
  heroNetProfit?: number
  heroSplit?: boolean   // the hero shares the biggest pot
  /** False at a career table: the session's hand count is what the career settles on. */
  canResetSession?: boolean
  winnerName?: string
  winnerCards?: string
  winnerHand?: string
  showdownPlayers?: { name: string; cards: string; hand: string; isHero: boolean; isWinner: boolean; won?: number }[]
  sessionStats?: {
    handsPlayed: number
    handsWon: number
    handsLost: number
    handsFolded: number
    totalProfit: number
    currentStack: number
    startingStack: number
    peakStack: number
    startedAt?: string
    stakeLevel?: number
  } | null
  milestones?: { label: string; hand: number }[]
}>()

const emit = defineEmits<{
  'update:dialog': [dialog: PanelDialog | null]
  act: [action: CoachAction, amount?: number]
  'update:coachMode': [mode: CoachMode]
  pin: [name: string | null]
  profile: [name: string]
  exportJson: []
  exportCsv: []
  resetSession: []
}>()

const fmt = useChipFormat()
const analysis = computed(() => props.analysis)
// The full breakdown under the four tiles: open it once and it stays open

// ─── Out Cards (specific cards that complete each draw) ────────
// detectDraws already lists the physical out cards per draw; just format them.
const outCards = computed<Map<number, string[]>>(() => {
  const result = new Map<number, string[]>()
  if (!analysis.value) return result
  analysis.value.draws.forEach((draw, i) => {
    result.set(i, draw.outCards.map(c => `${RANK_DISPLAY[c.rank]}${SUIT_SYMBOLS[c.suit]}`))
  })
  return result
})

// ─── Ranges ────────────────────────────────────────────────────
const ranges = computed(() => getRelevantRanges(props.position, props.street, props.tablePlayers))
// Same generator as the expandable ranges above, so the summary cannot drift from them
const facingAggression = (['3-bet', 'call-3bet', '4-bet', '5-bet'] as const).map((action, i) => ({
  ...getActionRange(action),
  color: ['text-green-400', 'text-yellow-400', 'text-orange-400', 'text-red-400'][i],
}))
const expandedRange = ref<number | null>(null)

function toggleRange(index: number) {
  expandedRange.value = expandedRange.value === index ? null : index
}

// ─── Pot Odds ──────────────────────────────────────────────────
// The price is capped at the hero's stack: a call for less than the bet is
// priced at the all-in amount (see callPrice).
const potOdds = computed(() => {
  const price = callPrice(props.pot || 0, props.toCall || 0, props.heroChips)
  if (!price) return null
  return { ratio: price.ratio.toFixed(1), percentage: price.neededPct.toFixed(1), call: price.call, pot: price.pot }
})

const VERDICT_TEXT: Record<CallOdds['verdict'], string> = { pass: 'text-green-400', fail: 'text-red-400', open: 'text-gray-200' }
const VERDICT_MARK: Record<CallOdds['verdict'], string> = { pass: '✓', fail: '✗', open: '·' }

// ─── Implied Odds (estimate) ─────────────────────────────────
// Estimates how much more you can expect to win on future streets if you hit your draw.
// Based on: draw outs, streets remaining, opponent stack depth, and pot size.
// This is inherently an estimate — real implied odds depend on opponent tendencies,
// board runout, and whether opponents will pay off when you hit.
const impliedOdds = computed(() => {
  if (!analysis.value || !potOdds.value) return null
  const pot = potOdds.value.pot
  const toCall = potOdds.value.call
  const stack = props.heroChips || 0
  const street = props.street
  if (toCall === 0 || street === 'river') return null // no implied odds on the river (no more cards)

  const draws = analysis.value.draws
  if (!draws || draws.length === 0) return null // no draws = no implied odds

  const totalOuts = analysis.value.totalOuts
  if (totalOuts === 0) return null

  // Streets remaining after this one
  const streetsLeft = street === 'preflop' ? 3 : street === 'flop' ? 2 : 1

  // Probability of hitting by river (complement method)
  const cardsUnseen = 52 - 2 - (props.community?.length || 0)
  const missOne = (cardsUnseen - totalOuts) / cardsUnseen
  const missAll = street === 'flop'
    ? missOne * ((cardsUnseen - 1 - totalOuts) / (cardsUnseen - 1))
    : missOne
  const hitProb = 1 - missAll

  // Estimate future value: how much opponents will put in on later streets
  // Conservative: assume ~40-60% pot bet per remaining street, and opponent calls ~60% of the time
  // This models a "typical" low-stakes scenario — pros would call less, fish would call more
  const avgBetPerStreet = pot * 0.50
  const callRate = 0.55
  const futureValue = streetsLeft * avgBetPerStreet * callRate

  // Cap at effective stack (can't win more than what's in play)
  const effectiveFuture = Math.min(futureValue, stack * 0.4)

  // Implied odds: (pot + future value) / call amount
  const impliedRatio = (pot + effectiveFuture) / toCall
  const impliedPct = (toCall / (pot + toCall + effectiveFuture)) * 100

  // Does hitting the draw justify the call with implied odds?
  const impliedEquity = hitProb * 100
  const directlyProfitable = props.odds?.verdict !== 'fail' // only asked when the price alone says fold
  const impliedProfitable = !directlyProfitable && impliedEquity >= impliedPct

  return {
    futureValue: Math.round(effectiveFuture),
    impliedRatio: impliedRatio.toFixed(1),
    impliedPct: impliedPct.toFixed(1),
    hitProb: (hitProb * 100).toFixed(1),
    impliedProfitable,
    directlyProfitable,
    streetsLeft,
  }
})

// ─── Expected Value (EV) ──────────────────────────────────────
const expectedValue = computed<number | null>(() => {
  if (!props.odds?.showEV || !potOdds.value) return null // no bet to call, or a price that leaves out the betting to come
  const pot = potOdds.value.pot
  const toCall = potOdds.value.call
  const equity = props.odds.equity / 100 // convert from 0-100 to 0-1
  // EV = (equity × total pot after calling) - call amount
  const ev = equity * (pot + toCall) - toCall
  return ev
})

// Facing a bet or raise the headline win chance is the one the price is
// judged on: against the hands that bet, not random ones.
const facingBetEquity = computed(() => !!props.odds && !!analysis.value && props.odds.equity !== analysis.value.equity)
const winChance = computed(() => props.runoutPct ?? (facingBetEquity.value ? props.odds!.equity : analysis.value?.equity ?? 0))
const hasOuts = computed(() => !!analysis.value && analysis.value.totalOuts > 0 && ['flop', 'turn'].includes(props.street))

// ─── SPR (Stack-to-Pot Ratio) ──────────────────────────────────
const spr = computed(() => {
  const pot = props.pot || 1
  const stack = props.heroChips || 0
  return (stack / pot).toFixed(1)
})

// ─── Style helpers ─────────────────────────────────────────────
const tierColor = computed(() => {
  if (!analysis.value) return 'bg-gray-700'
  switch (analysis.value.preflopTier) {
    case 'premium': return 'bg-green-700'
    case 'strong': return 'bg-blue-700'
    case 'playable': return 'bg-yellow-700'
    case 'marginal': return 'bg-orange-700'
    case 'trash': return 'bg-red-700'
  }
})

const equityColorFor = (eq: number) => {
  if (eq >= 65) return 'text-green-400'
  if (eq >= 45) return 'text-blue-400'
  if (eq >= 30) return 'text-yellow-400'
  return 'text-red-400'
}

const positionTooltip = computed(() => {
  const pos = props.position
  if (pos.includes('BTN') || pos === 'D' || pos.includes('D/')) {
    return 'Button — best position. You act last postflop, giving you maximum information. Play a wide range.'
  }
  if (pos === 'CO') return 'Cutoff — second-best position. Wide opening range, good for steals.'
  if (pos === 'SB' || pos === 'D/SB') return 'Small Blind — worst postflop position. You act first every street. Play tighter unless stealing.'
  if (pos === 'BB') return 'Big Blind — you already have money in. Defend wider vs steals, but you\'re out of position postflop.'
  if (pos.startsWith('UTG')) return 'Under the Gun — earliest position. Play only strong hands (top 15%). Everyone acts after you.'
  if (pos.startsWith('MP')) return 'Middle Position — play solid hands. Tighter than late position, wider than UTG.'
  return `Position: ${pos}`
})

function formatHoleCards(cards: [Card, Card]): string {
  return `${displayCard(cards[0])} ${displayCard(cards[1])}`
}

function isInRange(hands: string[]): boolean {
  if (!props.holeCards) return false
  const [a, b] = [...props.holeCards].sort((x, y) => y.rank - x.rank)
  const RANK_MAP: Record<number, string> = { 14: 'A', 13: 'K', 12: 'Q', 11: 'J', 10: 'T', 9: '9', 8: '8', 7: '7', 6: '6', 5: '5', 4: '4', 3: '3', 2: '2' }
  const r1 = RANK_MAP[a.rank] || ''
  const r2 = RANK_MAP[b.rank] || ''
  if (a.rank === b.rank) return hands.includes(`${r1}${r2}`)
  const suffix = a.suit === b.suit ? 's' : 'o'
  return hands.includes(`${r1}${r2}${suffix}`)
}
</script>

<template>
  <!-- In a window that fits (`fit:`), a column of fixed height: every card keeps
       its size and the hand log takes what is left. Scrolling inside this
       column is the last resort for a short window; the page never scrolls. -->
  <div class="flex w-full flex-col gap-2 fit:h-full fit:min-h-0 fit:overflow-y-auto fit:pr-0.5">
    <!-- Result of the hand just played -->
    <PanelCard v-if="street === 'showdown' && analysis && holeCards" id="result" title="Result">
      <div class="space-y-2">
            <!-- Result banner -->
            <div
              class="rounded-lg px-3 py-1 text-center"
              :class="heroWon ? 'bg-green-600/30 border border-green-500/30' : heroFolded ? 'bg-gray-700/30 border border-gray-600/30' : 'bg-red-600/20 border border-red-500/20'"
            >
              <div class="text-lg font-bold" :class="heroWon ? 'text-green-400' : heroFolded ? 'text-gray-400' : 'text-red-400'">
                {{ heroWon ? (heroSplit ? 'SPLIT POT' : (heroNetProfit ?? 0) < 0 ? 'YOU WON A POT' : 'YOU WIN') : heroFolded ? 'YOU FOLDED' : 'YOU LOSE' }}
              </div>
            </div>

            <!-- All showdown hands -->
            <div v-if="showdownPlayers && showdownPlayers.length > 0" class="flex flex-wrap gap-2">
              <div
                v-for="sp in showdownPlayers"
                :key="sp.name"
                class="flex-1 min-w-[120px] rounded-lg px-2.5 py-1.5"
                :class="sp.isWinner
                  ? 'bg-green-900/20 border border-green-700/30'
                  : sp.isHero
                    ? 'bg-red-900/15 border border-red-800/20'
                    : 'bg-gray-800/40 border border-gray-700/20'"
              >
                <div class="text-[0.6rem] uppercase mb-1" :class="sp.isWinner ? 'text-green-400/70' : sp.isHero ? 'text-red-400/70' : 'text-gray-400/70'">
                  {{ sp.name }}{{ sp.isWinner ? ' ✓' : '' }}
                </div>
                <div class="text-sm font-mono text-white">{{ sp.cards }}</div>
                <div v-if="sp.hand" class="text-xs text-gray-300 mt-0.5">{{ sp.hand }}</div>
                <div v-if="sp.isHero && !heroWon" class="text-red-400 font-mono font-bold text-sm mt-1">−{{ fmt(Math.abs(heroNetProfit || 0)) }}</div>
                <div v-if="sp.isWinner" class="text-green-400 font-mono font-bold text-sm mt-1">+{{ fmt(sp.won ?? winAmount ?? 0) }}</div>
              </div>
            </div>
            <!-- Fallback: old 2-player comparison when showdownPlayers not provided -->
            <div v-else-if="winnerName && !heroWon && !heroFolded" class="grid grid-cols-2 gap-2">
              <div class="bg-red-900/15 border border-red-800/20 rounded-lg p-3">
                <div class="text-[0.6rem] text-red-400/70 uppercase mb-1">Your Hand</div>
                <div v-if="holeCards" class="text-sm font-mono text-white">{{ formatHoleCards(holeCards) }}</div>
                <div v-if="analysis?.handDescription" class="text-xs text-gray-300 mt-1">{{ analysis.handDescription }}</div>
                <div class="text-red-400 font-mono font-bold text-sm mt-1">−{{ fmt(Math.abs(heroNetProfit || 0)) }}</div>
              </div>
              <div class="bg-green-900/15 border border-green-800/20 rounded-lg p-3">
                <div class="text-[0.6rem] text-green-400/70 uppercase mb-1">{{ winnerName }}</div>
                <div v-if="winnerCards" class="text-sm font-mono text-white">{{ winnerCards }}</div>
                <div v-if="winnerHand" class="text-xs text-gray-300 mt-1">{{ winnerHand }}</div>
                <div class="text-green-400 font-mono font-bold text-sm mt-1">+{{ fmt(winAmount || 0) }}</div>
              </div>
            </div>
            <!-- Kicker explanation -->
            <div
              v-if="!heroWon && !heroFolded && winnerHand && analysis?.handDescription && winnerHand.split(',')[0] === analysis.handDescription.split(',')[0]"
              class="text-xs text-amber-400/80 bg-amber-900/10 rounded-lg px-2.5 py-1"
            >
              Same hand type — {{ winnerName }} wins on kicker.
            </div>

            <!-- Winner info (hero folded) -->
            <div v-if="winnerName && heroFolded" class="bg-gray-800/40 rounded-lg p-3">
              <div class="text-xs text-gray-400 mb-1">Winner</div>
              <div class="flex items-center justify-between">
                <div>
                  <span class="text-base font-semibold text-white">{{ winnerName }}</span>
                  <span v-if="winnerCards" class="text-sm font-mono text-gray-300 ml-2">{{ winnerCards }}</span>
                </div>
                <span class="text-green-400 font-mono font-bold">+{{ fmt(winAmount || 0) }}</span>
              </div>
              <div v-if="winnerHand" class="text-sm font-semibold text-white mt-1">{{ winnerHand }}</div>
            </div>

            <!-- Financials: one line -->
            <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 rounded-lg bg-gray-800/40 px-2.5 py-1.5 text-xs">
              <span class="flex items-baseline gap-1.5"><span class="text-gray-400">Pot</span><span class="font-mono text-yellow-400">{{ fmt(winAmount || 0) }}</span></span>
              <span class="flex items-baseline gap-1.5"><span class="text-gray-400">You put in</span><span class="font-mono text-gray-200">{{ fmt(heroWagered || 0) }}</span></span>
              <span class="flex items-baseline gap-1.5">
                <span class="font-semibold text-gray-300">Net</span>
                <span class="font-mono text-sm font-bold" :class="(heroNetProfit || 0) >= 0 ? 'text-green-400' : 'text-red-400'">{{ (heroNetProfit || 0) > 0 ? '+' : (heroNetProfit || 0) < 0 ? '−' : '' }}{{ fmt(Math.abs(heroNetProfit || 0)) }}</span>
              </span>
            </div>
      </div>
    </PanelCard>

    <CoachCard
      :mode="coachMode"
      :advice="advice"
      :hero-turn="!!heroTurn"
      :reviews="reviews"
      :tally="tally"
      @update:mode="emit('update:coachMode', $event)"
      @act="(action, amount) => emit('act', action, amount)"
    />

    <!-- Numbers: four tiles, the full breakdown behind them -->
    <PanelCard v-if="street !== 'showdown'" id="numbers" title="Numbers">
      <template #actions>
        <button
          v-if="analysis && holeCards"
          class="rounded px-1.5 py-0.5 text-[0.65rem] text-gray-400 underline underline-offset-2 hover:text-gray-200"
          @click="emit('update:dialog', 'breakdown')"
        >
          Full breakdown
        </button>
      </template>
      <template v-if="analysis && holeCards">
        <div>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span class="font-mono text-sm font-semibold">{{ formatHoleCards(holeCards) }}</span>
          <span class="px-2 py-0.5 rounded text-xs font-semibold text-white" :class="tierColor">
            {{ analysis.preflopTierLabel }}
          </span>
          <UTooltip class="short:hidden" text="Classic Chen formula — raw preflop hand strength (0-20). Based on pairs, suited cards, connectedness, and high cards. Does not account for position or playstyle.">
            <span class="text-gray-400 text-xs border-b border-dotted border-gray-600 cursor-help">Chen: {{ analysis.chenScore }}</span>
          </UTooltip>
          <UTooltip text="Chen+ — position- and style-adjusted hand strength. Adds bonuses for late position (BTN/CO), suited connectors for loose players, and big cards for tight-aggressive players. This is what bots use for decisions.">
            <span class="text-gray-300 text-xs font-semibold border-b border-dotted border-gray-600 cursor-help">Chen+: {{ analysis.chenMaxScore }}</span>
          </UTooltip>
          <UTooltip :text="positionTooltip">
            <span class="text-gray-400 text-xs border-b border-dotted border-gray-600 cursor-help">Pos: {{ position }}</span>
          </UTooltip>
        </div>
      </div>

        <div class="mt-2 grid grid-cols-4 gap-1.5">
          <UTooltip :text="runoutPct != null ? 'Your chance of winning against the hands that are face up.' : facingBetEquity ? 'Your chance of winning, judged against the hands that bet or raise like this. The figure against random hands is in the full breakdown.' : 'Your chance of winning if the hand is dealt out, from 1,000 simulated runouts against random hands.'">
            <div class="cursor-help rounded-lg bg-gray-800/60 px-2 py-1">
              <div class="text-[0.6rem] leading-tight text-gray-400">Win chance</div>
              <div class="font-mono text-base font-bold tabular-nums" :class="equityColorFor(winChance)">{{ Math.round(winChance) }}%</div>
            </div>
          </UTooltip>
          <UTooltip text="The share of the final pot your call makes up: the win chance a call needs when no more betting follows.">
            <div class="cursor-help rounded-lg bg-gray-800/60 px-2 py-1">
              <div class="text-[0.6rem] leading-tight text-gray-400">Pot odds</div>
              <div class="font-mono text-base font-bold tabular-nums" :class="odds ? VERDICT_TEXT[odds.verdict] : potOdds ? 'text-gray-200' : 'text-gray-400'">
                {{ potOdds ? `${Math.round(parseFloat(potOdds.percentage))}%` : '—' }}
              </div>
            </div>
          </UTooltip>
          <UTooltip text="Cards still in the deck that improve your hand. Only draws one of your own cards takes part in.">
            <div class="cursor-help rounded-lg bg-gray-800/60 px-2 py-1">
              <div class="text-[0.6rem] leading-tight text-gray-400">Outs</div>
              <div class="font-mono text-base font-bold tabular-nums" :class="hasOuts ? 'text-white' : 'text-gray-400'">{{ hasOuts ? analysis.totalOuts : '—' }}</div>
            </div>
          </UTooltip>
          <UTooltip text="Your stack divided by the pot. Under 4 you are close to committed; over 10, be careful putting it all in with one pair.">
            <div class="cursor-help rounded-lg bg-gray-800/60 px-2 py-1">
              <div class="text-[0.6rem] leading-tight text-gray-400">Stack / pot</div>
              <div class="font-mono text-base font-bold tabular-nums text-white">{{ heroChips && pot ? Math.round(parseFloat(spr)) : '—' }}</div>
            </div>
          </UTooltip>
        </div>

      </template>
      <div v-else class="py-1 text-center text-xs text-gray-400">Waiting for the deal.</div>
    </PanelCard>

    <OpponentCard
      :opponents="opponents"
      :focus-name="focus.name"
      :focus-label="focus.label"
      :pinned="focus.pinned"
      @pin="emit('pin', $event)"
      @profile="emit('profile', $event)"
    />

    <HandLogCard :log="handLog" :hero-cards="holeCards ? formatHoleCards(holeCards) : ''" />

    <UModal :open="dialog === 'breakdown'" title="Full breakdown" description="Equity, hand odds, pot odds, expected value and draws" @update:open="(v: boolean) => { if (!v) emit('update:dialog', null) }">
      <template #body>
        <div v-if="analysis && holeCards" class="space-y-3">
          <!-- Made Hand -->
          <div v-if="street !== 'preflop'" class="border-t border-gray-700/50 pt-3">
            <div class="text-xs text-gray-400">Current Hand</div>
            <div class="text-base font-semibold text-white mt-0.5">{{ analysis.handDescription }}</div>
            <div v-if="analysis.madeHand" class="text-xs text-gray-400 mt-0.5">
              {{ HAND_RANK_NAMES[analysis.madeHand.rank] }}
            </div>
          </div>

          <!-- Equity -->
          <div class="border-t border-gray-700/50 pt-3">
            <div class="flex items-center justify-between mb-1">
              <UTooltip text="Your chance of winning this hand if all remaining cards are dealt out. Calculated via Monte Carlo simulation (300-500 random runouts).">
                <span class="text-xs text-gray-400 border-b border-dotted border-gray-600 cursor-help">Equity vs {{ numOpponents }} opponent{{ numOpponents > 1 ? 's' : '' }}</span>
              </UTooltip>
              <span class="text-lg font-bold font-mono tabular-nums min-w-[3.5rem] text-right" :class="equityColorFor(analysis.equity)">{{ analysis.equity }}%</span>
            </div>
            <div class="w-full h-2 bg-gray-800 rounded-full overflow-hidden">
              <div
                class="h-full rounded-full transition-all duration-500"
                :class="analysis.equity >= 50 ? 'bg-green-500' : analysis.equity >= 30 ? 'bg-yellow-500' : 'bg-red-500'"
                :style="{ width: `${Math.max(2, analysis.equity)}%` }"
              />
            </div>
          </div>

          <!-- Hand Probabilities -->
          <div v-if="analysis.handProbabilities && analysis.handProbabilities.length > 0" class="border-t border-gray-700/50 pt-3">
            <UTooltip text="Probability of making each hand rank by the river, calculated from 1,000 random board runouts. Green = your current hand. Blue/yellow = possible improvements.">
              <div class="text-xs text-gray-400 mb-2 border-b border-dotted border-gray-600 cursor-help inline-block">
                {{ street === 'preflop' ? 'Chance by River' : street === 'river' || street === 'showdown' ? 'Final Hand' : 'Chance to Improve' }}
              </div>
            </UTooltip>
            <div class="space-y-1">
              <template v-for="hp in analysis.handProbabilities" :key="hp.rank">
                <div
                  v-if="hp.probability > 0 || hp.current"
                  class="flex items-center gap-2 text-xs"
                >
                  <span class="w-24 truncate" :class="hp.current ? 'text-green-400 font-semibold' : 'text-gray-400'">
                    {{ hp.name }}
                  </span>
                  <div class="flex-1 h-1.5 bg-gray-800 rounded-full overflow-hidden">
                    <div
                      class="h-full rounded-full transition-all duration-300"
                      :class="hp.current ? 'bg-green-500' : hp.probability >= 20 ? 'bg-blue-500' : hp.probability >= 5 ? 'bg-yellow-500/70' : 'bg-gray-600'"
                      :style="{ width: `${Math.max(hp.probability > 0 ? 2 : 0, hp.probability)}%` }"
                    />
                  </div>
                  <span
                    class="w-12 text-right font-mono"
                    :class="hp.current ? 'text-green-400' : hp.probability >= 20 ? 'text-blue-400' : hp.probability >= 5 ? 'text-yellow-400' : 'text-gray-400'"
                  >
                    {{ hp.current && hp.probability === 100 ? '✓' : `${hp.probability}%` }}
                  </span>
                </div>
              </template>
            </div>
          </div>

          <!-- Pot Odds -->
          <div v-if="potOdds" class="border-t border-gray-700/50 pt-3">
            <UTooltip text="Compare your equity to the pot odds. If your equity % exceeds the required %, calling is mathematically profitable. Facing a bet or a raise, equity is judged against the hands that bet like that, not the random hands of the figure above. A call for more than your stack is priced at your all-in amount.">
              <div class="text-xs text-gray-400 mb-2 border-b border-dotted border-gray-600 cursor-help inline-block">Pot Odds</div>
            </UTooltip>
            <div class="grid grid-cols-2 gap-2 text-xs">
              <div class="bg-gray-800/50 rounded px-2 py-1.5">
                <div class="text-gray-400 mb-0.5">{{ !facingBetEquity ? 'Your Equity' : street === 'preflop' ? 'Equity vs a raise' : 'Equity vs a bet' }}</div>
                <div class="font-mono tabular-nums text-base font-bold" :class="odds ? VERDICT_TEXT[odds.verdict] : 'text-gray-200'">
                  {{ odds ? odds.equity : analysis.equity }}%
                </div>
              </div>
              <div class="bg-gray-800/50 rounded px-2 py-1.5">
                <div class="text-gray-400 mb-0.5">Need</div>
                <div class="text-white font-mono tabular-nums text-base font-bold">{{ potOdds.percentage }}%</div>
              </div>
            </div>
            <div class="mt-1.5 flex items-center justify-between">
              <span v-if="odds" class="text-xs font-semibold" :class="VERDICT_TEXT[odds.verdict]">
                {{ VERDICT_MARK[odds.verdict] }} {{ odds.text }}
              </span>
              <span class="text-[0.6rem] text-gray-400 font-mono tabular-nums">{{ potOdds.call < (toCall || 0) ? `all-in ${fmt(potOdds.call)} · ` : '' }}{{ potOdds.ratio }} : 1</span>
            </div>
          </div>

          <!-- Implied Odds (estimate) -->
          <div v-if="impliedOdds && !impliedOdds.directlyProfitable" class="border-t border-gray-700/50 pt-3">
            <UTooltip text="Implied odds estimate how much more you can win on future streets if you hit your draw. This accounts for expected future bets opponents will call. Implied odds can make a -EV call profitable when you have a strong draw. This is an estimate — actual results depend on opponent tendencies and board runout.">
              <div class="text-xs text-gray-400 mb-2 border-b border-dotted border-gray-600 cursor-help inline-block">Implied Odds <span class="text-gray-400">(est.)</span></div>
            </UTooltip>
            <div class="grid grid-cols-2 gap-2 text-xs">
              <div class="bg-gray-800/50 rounded px-2 py-1.5">
                <div class="text-gray-400 mb-0.5">Hit by River</div>
                <div class="font-mono tabular-nums text-base font-bold text-white">{{ impliedOdds.hitProb }}%</div>
              </div>
              <div class="bg-gray-800/50 rounded px-2 py-1.5">
                <div class="text-gray-400 mb-0.5">Need (implied)</div>
                <div class="font-mono tabular-nums text-base font-bold text-white">{{ impliedOdds.impliedPct }}%</div>
              </div>
            </div>
            <div class="mt-1.5 flex items-center justify-between">
              <span class="text-xs font-semibold"
                :class="impliedOdds.impliedProfitable ? 'text-yellow-400' : 'text-red-400'">
                {{ impliedOdds.impliedProfitable ? '~ Draw justifies call (implied)' : '✗ Draw doesn\'t justify even with implied' }}
              </span>
            </div>
            <div class="text-[0.55rem] text-gray-400 mt-1">
              Est. future value: ~{{ fmt(impliedOdds.futureValue) }} over {{ impliedOdds.streetsLeft }} street{{ impliedOdds.streetsLeft > 1 ? 's' : '' }} · {{ impliedOdds.impliedRatio }}:1
            </div>
          </div>

          <!-- Expected Value (EV) -->
          <div v-if="expectedValue !== null" class="border-t border-gray-700/50 pt-3">
            <div class="flex items-center justify-between">
              <UTooltip text="Expected Value — the average profit or loss of calling this bet over many hands. Positive EV (+EV) means the call is profitable long-term. Calculated as: (equity × (pot + call)) - call. When you win, you win the full pot including your call. Fold EV is always $0.">
                <span class="text-xs text-gray-400 border-b border-dotted border-gray-600 cursor-help">Expected Value</span>
              </UTooltip>
              <span class="text-lg font-bold font-mono tabular-nums min-w-[4rem] text-right" :class="expectedValue >= 0 ? 'text-green-400' : 'text-red-400'">
                {{ signedMoney(expectedValue, 1) }}
              </span>
            </div>
            <div class="text-[0.6rem] mt-0.5" :class="expectedValue >= 0 ? 'text-green-500/70' : 'text-red-500/70'">
              {{ expectedValue >= 0 ? '+EV — profitable call long-term' : '-EV — calling loses money long-term' }}
            </div>
          </div>

          <!-- SPR -->
          <div v-if="heroChips && pot" class="border-t border-gray-700/50 pt-3">
            <div class="flex items-center justify-between text-xs">
              <UTooltip text="Stack-to-Pot Ratio — your remaining stack divided by the pot. Low SPR (<4) means you're committed; high SPR (>10) means be careful putting your whole stack in.">
                <span class="text-gray-400 border-b border-dotted border-gray-600 cursor-help">SPR (Stack-to-Pot)</span>
              </UTooltip>
              <span class="text-white font-mono">{{ spr }}</span>
            </div>
            <div class="text-[0.6rem] text-gray-400 mt-0.5">
              <template v-if="parseFloat(spr) < 4">Low SPR — commit with strong hands</template>
              <template v-else-if="parseFloat(spr) < 10">Medium SPR — standard play</template>
              <template v-else>High SPR — be cautious committing your stack</template>
            </div>
          </div>

          <!-- Draws & Outs (not on river/showdown — no more cards to come) -->
          <div v-if="street !== 'preflop' && street !== 'river' && street !== 'showdown'" class="border-t border-gray-700/50 pt-3">
            <UTooltip text="Draws are incomplete hands that could improve (e.g., 4 cards to a flush). Outs are the specific cards that complete your draw. More outs = better chance of improving.">
              <div class="text-xs text-gray-400 mb-1.5 border-b border-dotted border-gray-600 cursor-help inline-block">Draws &amp; Outs</div>
            </UTooltip>
            <template v-if="analysis.draws.length > 0">
              <div class="space-y-2">
                <div v-for="(draw, i) in analysis.draws" :key="i"
                  class="bg-gray-800/50 rounded px-2 py-1.5">
                  <div class="flex items-center justify-between">
                    <span class="text-gray-200 text-xs">{{ draw.type }}</span>
                    <span class="font-mono text-xs font-semibold text-blue-400">{{ draw.outs }} outs</span>
                  </div>
                  <div v-if="outCards.get(i)?.length" class="mt-1 text-[0.65rem] font-mono text-gray-400 leading-relaxed">
                    {{ outCards.get(i)!.join('  ') }}
                  </div>
                </div>
              </div>
              <div class="mt-2 text-xs text-gray-400">
                Total: <span class="text-white font-semibold">{{ analysis.totalOuts }}</span> outs
              </div>
              <div class="mt-1 space-y-0.5">
                <div class="flex justify-between text-xs">
                  <span class="text-gray-400">Next card</span>
                  <span class="text-gray-200 font-mono">{{ analysis.probNextCard }}%</span>
                </div>
                <div v-if="street === 'flop'" class="flex justify-between text-xs">
                  <span class="text-gray-400">By river</span>
                  <span class="text-gray-200 font-mono">{{ analysis.probByRiver }}%</span>
                </div>
              </div>
              <div class="mt-1 text-[0.65rem] text-gray-400 italic">
                Rule of {{ street === 'flop' ? '4' : '2' }}: {{ analysis.totalOuts }} × {{ street === 'flop' ? '4' : '2' }} ≈ {{ analysis.totalOuts * (street === 'flop' ? 4 : 2) }}%
              </div>
            </template>
            <div v-else class="text-xs text-gray-400 italic">No active draws</div>
          </div>
        </div>
        <p v-else class="text-xs text-gray-400">Waiting for the deal.</p>
      </template>
    </UModal>

    <UModal :open="dialog === 'session'" title="Session" description="This session at this table" @update:open="(v: boolean) => { if (!v) emit('update:dialog', null) }">
      <template #body>
      <div class="space-y-3">
        <template v-if="sessionStats">
          <!-- Key metrics -->
          <div class="grid grid-cols-2 gap-2">
            <div class="bg-gray-800/50 rounded-lg px-3 py-2 text-center">
              <div class="text-2xl font-bold font-mono text-white">{{ sessionStats.handsPlayed }}</div>
              <div class="text-[0.6rem] text-gray-400 uppercase">Hands Played</div>
            </div>
            <div class="bg-gray-800/50 rounded-lg px-3 py-2 text-center">
              <div
                class="text-2xl font-bold font-mono tabular-nums"
                :class="sessionStats.totalProfit >= 0 ? 'text-green-400' : 'text-red-400'"
              >
                {{ signedMoney(sessionStats.totalProfit) }}
              </div>
              <div class="text-[0.6rem] text-gray-400 uppercase">Profit / Loss</div>
            </div>
          </div>

          <!-- Win/Loss/Fold breakdown -->
          <div class="border-t border-gray-700/50 pt-3">
            <div class="text-xs text-gray-400 mb-2">Results</div>
            <div class="space-y-1.5">
              <div class="flex items-center justify-between text-xs">
                <span class="text-green-400">Won</span>
                <div class="flex items-center gap-2">
                  <div class="w-24 h-1.5 bg-gray-800 rounded-full overflow-hidden">
                    <div class="h-full bg-green-500 rounded-full" :style="{ width: `${sessionStats.handsPlayed ? (sessionStats.handsWon / sessionStats.handsPlayed) * 100 : 0}%` }" />
                  </div>
                  <span class="text-white font-mono w-8 text-right">{{ sessionStats.handsWon }}</span>
                </div>
              </div>
              <div class="flex items-center justify-between text-xs">
                <span class="text-red-400">Lost</span>
                <div class="flex items-center gap-2">
                  <div class="w-24 h-1.5 bg-gray-800 rounded-full overflow-hidden">
                    <div class="h-full bg-red-500 rounded-full" :style="{ width: `${sessionStats.handsPlayed ? (sessionStats.handsLost / sessionStats.handsPlayed) * 100 : 0}%` }" />
                  </div>
                  <span class="text-white font-mono w-8 text-right">{{ sessionStats.handsLost }}</span>
                </div>
              </div>
              <div class="flex items-center justify-between text-xs">
                <span class="text-gray-400">Folded</span>
                <div class="flex items-center gap-2">
                  <div class="w-24 h-1.5 bg-gray-800 rounded-full overflow-hidden">
                    <div class="h-full bg-gray-500 rounded-full" :style="{ width: `${sessionStats.handsPlayed ? (sessionStats.handsFolded / sessionStats.handsPlayed) * 100 : 0}%` }" />
                  </div>
                  <span class="text-white font-mono w-8 text-right">{{ sessionStats.handsFolded }}</span>
                </div>
              </div>
            </div>
          </div>

          <!-- Stack info -->
          <div class="border-t border-gray-700/50 pt-3">
            <div class="text-xs text-gray-400 mb-2">Bankroll</div>
            <div class="grid grid-cols-3 gap-1.5 text-xs">
              <div class="bg-gray-800/50 rounded px-2 py-1.5 text-center">
                <div class="text-gray-400 text-[0.6rem]">Current</div>
                <div class="text-white font-mono font-semibold">{{ fmt(sessionStats.currentStack) }}</div>
              </div>
              <div class="bg-gray-800/50 rounded px-2 py-1.5 text-center">
                <div class="text-gray-400 text-[0.6rem]">Peak</div>
                <div class="text-green-400 font-mono font-semibold">{{ fmt(sessionStats.peakStack) }}</div>
              </div>
              <div class="bg-gray-800/50 rounded px-2 py-1.5 text-center">
                <div class="text-gray-400 text-[0.6rem]">Start</div>
                <div class="text-gray-300 font-mono font-semibold">{{ fmt(sessionStats.startingStack) }}</div>
              </div>
            </div>
          </div>

          <!-- Win rate -->
          <div v-if="sessionStats.handsPlayed > 0" class="border-t border-gray-700/50 pt-3">
            <div class="text-xs text-gray-400 mb-1">Win Rate</div>
            <div class="text-lg font-bold font-mono"
              :class="(sessionStats.handsWon / sessionStats.handsPlayed) >= 0.3 ? 'text-green-400' : 'text-red-400'">
              {{ ((sessionStats.handsWon / sessionStats.handsPlayed) * 100).toFixed(1) }}%
            </div>
          </div>

          <!-- Session milestones -->
          <div v-if="milestones && milestones.length > 0" class="border-t border-gray-700/50 pt-3">
            <div class="text-xs text-gray-400 mb-2">Session Milestones</div>
            <div class="space-y-1">
              <div v-for="m in milestones" :key="m.label" class="flex items-center justify-between text-xs">
                <span class="text-amber-400">{{ m.label }}</span>
                <span class="text-gray-400 font-mono text-[0.6rem]">Hand #{{ m.hand }}</span>
              </div>
            </div>
          </div>

          <!-- Session info -->
          <div class="border-t border-gray-700/50 pt-3">
            <div class="flex justify-between text-xs text-gray-400">
              <span>Hands this session</span>
              <span class="text-white font-mono">{{ sessionStats.handsPlayed }}</span>
            </div>
            <div v-if="sessionStats.startedAt" class="flex justify-between text-xs text-gray-400 mt-1">
              <span>Session started</span>
              <span class="text-gray-400">{{ new Date(sessionStats.startedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) }}</span>
            </div>
          </div>

          <!-- Export & Reset -->
          <div class="border-t border-gray-700/50 pt-3 space-y-2">
            <div class="flex gap-2">
              <button
                class="flex-1 py-1.5 rounded-md text-xs font-semibold bg-gray-800/60 text-gray-300 border border-gray-700/40 hover:bg-gray-700/60 transition-all"
                @click="emit('exportJson')"
              >
                Export JSON
              </button>
              <button
                class="flex-1 py-1.5 rounded-md text-xs font-semibold bg-gray-800/60 text-gray-300 border border-gray-700/40 hover:bg-gray-700/60 transition-all"
                @click="emit('exportCsv')"
              >
                Export CSV
              </button>
            </div>
            <button
              v-if="canResetSession !== false"
              class="w-full py-1.5 rounded-md text-xs font-semibold bg-red-900/30 text-red-400 border border-red-800/30 hover:bg-red-900/50 transition-all"
              @click="emit('resetSession')"
            >
              New Session
            </button>
          </div>
        </template>
        <div v-else class="text-center text-gray-400 text-xs py-8">
          Play a hand to start tracking...
        </div>
      </div>
      </template>
    </UModal>

    <UModal :open="dialog === 'ranges'" title="Ranges" description="What the coach plays from your position" @update:open="(v: boolean) => { if (!v) emit('update:dialog', null) }">
      <template #body>
      <div class="space-y-3">
        <div class="text-xs text-gray-400 mb-2">
          Position: <span class="text-white font-semibold">{{ position }}</span>
        </div>

        <div v-for="(range, i) in ranges" :key="i" class="border-t border-gray-700/50 pt-3">
          <button
            class="w-full flex items-center justify-between text-left"
            @click="toggleRange(i)"
          >
            <div>
              <div class="text-xs font-semibold text-white">{{ range.action }}</div>
              <div class="text-[0.65rem] text-gray-400">{{ range.description }}</div>
            </div>
            <div class="flex items-center gap-2">
              <span class="text-xs font-mono text-green-400">{{ range.percentage }}%</span>
              <span class="text-gray-400 text-xs">{{ expandedRange === i ? '▲' : '▼' }}</span>
            </div>
          </button>

          <!-- Expanded hand list -->
          <div v-if="expandedRange === i" class="mt-2 bg-gray-800/50 rounded-lg p-2">
            <div class="mb-1.5">
              <span class="text-[0.6rem] text-gray-400">{{ range.hands.length }} hand types · {{ range.combos }} of 1,326 combos</span>
            </div>
            <!-- Pairs -->
            <div v-if="categorizeHands(range.hands).pairs.length" class="mb-1">
              <span class="text-[0.6rem] text-yellow-500 font-semibold">Pairs: </span>
              <span class="text-[0.6rem] text-gray-300">
                {{ categorizeHands(range.hands).pairs.join(' ') }}
              </span>
            </div>
            <!-- Suited -->
            <div v-if="categorizeHands(range.hands).suited.length" class="mb-1">
              <span class="text-[0.6rem] text-blue-400 font-semibold">Suited: </span>
              <span class="text-[0.6rem] text-gray-300">
                {{ categorizeHands(range.hands).suited.join(' ') }}
              </span>
            </div>
            <!-- Offsuit -->
            <div v-if="categorizeHands(range.hands).offsuit.length">
              <span class="text-[0.6rem] text-gray-400 font-semibold">Offsuit: </span>
              <span class="text-[0.6rem] text-gray-300">
                {{ categorizeHands(range.hands).offsuit.join(' ') }}
              </span>
            </div>

            <!-- Is hero's hand in range? -->
            <div v-if="holeCards" class="mt-2 border-t border-gray-700/30 pt-1.5">
              <span class="text-[0.6rem]"
                :class="isInRange(range.hands) ? 'text-green-400' : 'text-red-400'">
                {{ isInRange(range.hands) ? '✓ Your hand is in this range' : '✗ Your hand is outside this range' }}
              </span>
            </div>
          </div>
        </div>

        <!-- Facing aggression ranges -->
        <div class="border-t border-gray-700/50 pt-3 mt-2">
          <div class="text-xs font-semibold text-gray-300 mb-2">Facing Aggression</div>
          <div class="space-y-1.5 text-xs">
            <div v-for="r in facingAggression" :key="r.action" class="flex justify-between bg-gray-800/50 rounded px-2 py-1">
              <span class="text-gray-300">{{ r.action }}</span>
              <span class="font-mono" :class="r.color">~{{ r.percentage }}%</span>
            </div>
          </div>
        </div>
      </div>
      </template>
    </UModal>
  </div>
</template>
