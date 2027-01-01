<script setup lang="ts">
/**
 * Player seat display — nameplate (avatar, name, chip count, position badge on
 * its corner), hole cards with peek-to-reveal for bot cards, last-action badge
 * (fold/check/call/raise/all-in/blinds), tilt indicator, and fold/eliminated
 * states. The hero's seat is marked "YOU" and its cards are dealt larger.
 * Cards are sized against the table (PokerTable is the size container).
 */
import { computed, ref } from 'vue'
import type { Card } from '~/utils/cards'
import { useChipFormat } from '~/utils/chipFormat'

const props = withDefaults(defineProps<{
  name: string
  chips: number
  position: string
  holeCards?: [Card, Card] | null
  showCards?: boolean
  isHero?: boolean
  isActive?: boolean
  folded?: boolean
  /** The hand is over: a folded seat turns its cards face up, so the whole table can be studied. */
  revealFolded?: boolean
  eliminated?: boolean
  stakeLevel?: number
  peekable?: boolean
  lastAction?: string | null
  currentBetAmount?: number
  /** All-in with the hands face up: this hand's chance of the pot, 0 to 100. */
  winPct?: number | null
  tilted?: boolean
  tiltSeverity?: number
}>(), {
  holeCards: null,
  showCards: false,
  isHero: false,
  isActive: false,
  folded: false,
  eliminated: false,
  stakeLevel: 3,
  peekable: false,
  lastAction: null,
  currentBetAmount: 0,
  winPct: null,
  tilted: false,
  tiltSeverity: 0,
})

const emit = defineEmits<{ settings: [] }>()

const fmt = useChipFormat()
const peeking = ref(false)

function togglePeek() {
  if (!props.peekable || props.isHero || !props.holeCards || props.folded) return
  peeking.value = !peeking.value
}

const cardsVisible = computed(() => props.showCards || peeking.value)
// Only once the hand is over, and only a seat that was dealt in
const shownFolded = computed(() => props.folded && props.revealFolded && !!props.holeCards)

const formattedChips = computed(() => fmt(props.chips))

const actionBadge = computed(() => {
  if (!props.lastAction) return null
  const amount = fmt(props.currentBetAmount)
  switch (props.lastAction) {
    case 'fold': return { text: 'FOLD', color: 'bg-red-600/90 text-red-100' }
    case 'check': return { text: 'CHECK', color: 'bg-gray-600/90 text-gray-200' }
    case 'call': return { text: `CALL ${amount}`, color: 'bg-blue-600/90 text-blue-100' }
    case 'raise': return { text: `RAISE ${amount}`, color: 'bg-green-600/90 text-green-100' }
    case 'bet': return { text: `BET ${amount}`, color: 'bg-green-600/90 text-green-100' }
    case 'all-in': return { text: 'ALL-IN', color: 'bg-amber-600/90 text-amber-100 animate-pulse' }
    case 'sb': return { text: `SB ${amount}`, color: 'bg-gray-600/60 text-gray-300' }
    case 'bb': return { text: `BB ${amount}`, color: 'bg-gray-600/60 text-gray-300' }
    default: return null
  }
})

// Card widths, shared by the cards, the empty slots and the folded marker so
// a seat keeps its footprint whatever it is showing.
const cardWidth = computed(() => (props.isHero ? 'w-[clamp(3.25rem,9.2cqw,6rem)]' : 'w-[clamp(2.25rem,6cqw,4rem)]'))
</script>

<template>
  <div
    v-if="!eliminated"
    class="group flex flex-col items-center gap-1 transition-all duration-300 relative"
    :class="{ 'opacity-35 grayscale': folded && !shownFolded, 'opacity-85': shownFolded }"
  >
    <!-- Action badge (floats above everything) -->
    <div
      v-if="actionBadge"
      class="absolute -top-5 left-1/2 -translate-x-1/2 z-20
             px-2.5 py-0.5 rounded-full text-[0.65rem] font-bold uppercase tracking-wide max-sm:px-2 max-sm:tracking-normal
             shadow-lg whitespace-nowrap min-w-[3.5rem] text-center tabular-nums"
      :class="[actionBadge.color, { 'max-sm:hidden': folded, 'max-sm:-top-2': !isHero }]"
    >
      {{ actionBadge.text }}
    </div>

    <!-- Hole cards. A folded seat keeps the space (and says so), so it does not jump. -->
    <div class="relative flex" :class="isHero ? 'gap-1 sm:gap-2' : 'gap-0.5 sm:gap-1'">
      <template v-if="holeCards && shownFolded">
        <!-- Turned up after the hand, but see-through: at a glance, the solid
             cards are the hands that went to the end. The hero's included. -->
        <div class="flex opacity-55" data-testid="folded-cards" :class="isHero ? 'gap-1 sm:gap-2' : 'gap-0.5 sm:gap-1'">
          <PlayingCard :card="holeCards[0]" face-up :size="isHero ? 'hero' : 'seat'" />
          <PlayingCard :card="holeCards[1]" face-up :size="isHero ? 'hero' : 'seat'" />
        </div>
        <span class="absolute -bottom-1 max-sm:bottom-4 left-1/2 -translate-x-1/2 z-10 rounded bg-gray-950/85 px-1.5 text-[0.6rem] font-semibold uppercase tracking-wide text-red-300">Folded</span>
      </template>
      <template v-else-if="holeCards && !folded">
        <div class="flex" :class="[isHero ? 'gap-1 sm:gap-2' : 'gap-0.5 sm:gap-1', { 'cursor-pointer': peekable && !isHero }]" @click="togglePeek">
          <PlayingCard :card="holeCards[0]" :face-up="cardsVisible" :size="isHero ? 'hero' : 'seat'" />
          <PlayingCard :card="holeCards[1]" :face-up="cardsVisible" :size="isHero ? 'hero' : 'seat'" />
        </div>
      </template>
      <template v-else>
        <div
          v-for="i in 2"
          :key="i"
          class="aspect-[5/7] rounded-lg border border-dashed"
          :class="[cardWidth, folded ? 'border-transparent' : 'border-gray-600/30']"
        />
        <span v-if="folded" class="absolute inset-0 flex items-center justify-center text-xs text-red-400/70 uppercase tracking-wide font-semibold">Folded</span>
      </template>
    </div>

    <!-- Chance of winning, while an all-in is dealt out -->
    <div
      v-if="winPct !== null && !folded"
      data-testid="win-pct"
      class="absolute z-20 left-1/2 -translate-x-1/2 rounded-full border px-2 font-mono text-sm font-bold tabular-nums shadow-lg transition-colors"
      :class="[
        isHero ? 'top-[2.25rem] sm:top-[3rem]' : 'top-[1.5rem] max-sm:top-2',
        winPct >= 50 ? 'border-green-400/70 bg-green-950/95 text-green-300' : 'border-gray-500/70 bg-gray-950/95 text-gray-100',
      ]"
    >
      {{ Math.round(winPct) }}%
    </div>

    <!-- Tilt indicator -->
    <div
      v-if="tilted && !folded"
      class="text-[0.55rem] font-bold uppercase tracking-wider"
      :class="tiltSeverity >= 0.8 ? 'text-red-400 animate-pulse' : 'text-orange-400'"
    >
      {{ tiltSeverity >= 0.8 ? 'FULL TILT' : 'TILTED' }}
    </div>

    <!-- Nameplate -->
    <div
      data-nameplate
      class="relative flex items-center gap-2 rounded-xl px-2 py-1 max-sm:py-0.5 sm:pl-1.5 sm:pr-3 sm:py-1.5 min-w-0 border shadow-lg transition-all duration-300"
      :class="[
        isHero ? 'max-sm:min-w-20' : 'max-sm:-mt-4',
        isHero
          ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-50'
          : 'bg-gray-900/90 border-gray-600/40 text-gray-100',
        isActive
          ? 'ring-2 ring-amber-300/80 shadow-amber-300/30 scale-105'
          : '',
        folded ? 'border-red-900/30' : '',
        tilted && !folded ? 'border-red-500/40 shadow-red-500/10' : '',
      ]"
    >
      <BotAvatar :name="name" size="sm" :label="isHero ? 'YOU' : undefined" class="hidden sm:flex" />
      <div class="min-w-0 text-left">
        <div class="flex items-center gap-1">
          <span class="font-semibold text-xs sm:text-sm leading-tight truncate max-w-[4.25rem] sm:max-w-24">{{ name }}</span>
          <button
            v-if="!isHero"
            class="max-sm:hidden text-gray-400 hover:text-gray-200 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
            :aria-label="`${name}: profile and settings`"
            @click.stop="emit('settings')"
          >
            <UIcon name="i-lucide-settings" class="w-3 h-3" />
          </button>
        </div>
        <div class="text-xs sm:text-sm font-bold font-mono tabular-nums leading-tight" :class="chips > 0 ? 'text-amber-300' : 'text-red-400'">
          {{ formattedChips }}
        </div>
      </div>
      <!-- Position, on the plate's corner -->
      <PositionBadge v-if="position" :position="position" class="absolute -top-2 -right-2 max-sm:-top-3 max-sm:right-0 shadow" />
    </div>
  </div>
</template>
