<script setup lang="ts">
/**
 * The coach card. Before: the advice for the decision in front of you, with
 * a button that plays it. After: nothing until you have acted, then what the
 * coach would have done. Off: nothing.
 */
import { computed } from 'vue'
import type { CoachAdvice, CoachAction, DecisionReview } from '~/utils/coach'
import { adviceLabel } from '~/utils/coach'
import { useChipFormat } from '~/utils/chipFormat'

export type CoachMode = 'before' | 'after' | 'off'

export interface CoachReviewEntry extends DecisionReview {
  street: string
  reasoning: string
  /** The same verdict in dollars whatever unit the table shows: what is saved with the hand. */
  saved: DecisionReview
}

const props = defineProps<{
  mode: CoachMode
  advice: CoachAdvice | null
  heroTurn: boolean
  reviews: readonly CoachReviewEntry[]
  tally: { match: number; close: number; differs: number }
}>()

const emit = defineEmits<{
  'update:mode': [mode: CoachMode]
  act: [action: CoachAction, amount?: number]
}>()

const fmt = useChipFormat()

const MODES: { id: CoachMode; label: string; hint: string }[] = [
  { id: 'before', label: 'Before', hint: 'Advice before you act' },
  { id: 'after', label: 'After', hint: 'You decide first; the coach reviews it afterwards' },
  { id: 'off', label: 'Off', hint: 'No coaching' },
]

const ACTION_TEXT: Record<CoachAction, string> = {
  RAISE: 'text-green-400', CALL: 'text-sky-400', CHECK: 'text-gray-200', FOLD: 'text-red-400',
}
const ACTION_BAR: Record<CoachAction, string> = {
  RAISE: 'bg-green-500', CALL: 'bg-sky-500', CHECK: 'bg-gray-400', FOLD: 'bg-red-500',
}
const ACTION_NAME: Record<CoachAction, string> = { RAISE: 'Raise', CALL: 'Call', CHECK: 'Check', FOLD: 'Fold' }

const explanation = computed(() => (props.advice ? [props.advice.situation, props.advice.reasoning, props.advice.sizing].filter(Boolean).join(' ') : ''))
// Shown in capitals (FOLD, CALL $24, RAISE TO $65): the suggestion is the card's headline
const headline = computed(() => (props.advice ? adviceLabel(props.advice, fmt).toUpperCase() : ''))
const mixLabel = computed(() => props.advice?.mix.map(m => `${ACTION_NAME[m.action]} ${m.pct}%`).join(' · ') ?? '')
const graded = computed(() => props.tally.match + props.tally.close + props.tally.differs)

const GRADE: Record<DecisionReview['grade'], { icon: string; cls: string }> = {
  match: { icon: 'i-lucide-check', cls: 'text-green-400' },
  close: { icon: 'i-lucide-minus', cls: 'text-amber-300' },
  differs: { icon: 'i-lucide-x', cls: 'text-red-400' },
}

function play() {
  if (!props.advice || !props.heroTurn) return
  emit('act', props.advice.action, props.advice.action === 'RAISE' ? props.advice.raiseTo : props.advice.amount)
}
</script>

<template>
  <PanelCard id="coach" title="Coach">
    <template #actions>
      <div class="flex rounded-full bg-gray-800/80 p-0.5" role="radiogroup" aria-label="Coach mode">
        <UTooltip v-for="m in MODES" :key="m.id" :text="m.hint">
          <button
            role="radio"
            :aria-checked="mode === m.id"
            class="px-2 py-0.5 rounded-full text-[0.6rem] font-semibold uppercase tracking-wider transition-colors"
            :class="mode === m.id ? 'bg-emerald-800 text-white' : 'text-gray-400 hover:text-gray-200'"
            @click="emit('update:mode', m.id)"
          >
            {{ m.label }}
          </button>
        </UTooltip>
      </div>
    </template>

    <!-- Off -->
    <p v-if="mode === 'off'" class="text-xs text-gray-400">The coach is off. You are on your own.</p>

    <!-- Before: the advice itself -->
    <template v-else-if="mode === 'before'">
      <template v-if="advice">
        <div class="flex items-baseline gap-2 flex-wrap">
          <span class="text-xs text-gray-400">{{ heroTurn ? 'Coach:' : 'Leaning:' }}</span>
          <span class="text-xl font-bold leading-tight tracking-wide" :class="ACTION_TEXT[advice.action]">{{ headline }}</span>
        </div>
        <p class="mt-1 text-[0.8rem] leading-snug text-gray-200">{{ explanation }}</p>
        <p v-if="advice.opponentNote" class="mt-1 text-[0.8rem] leading-snug text-amber-300">{{ advice.opponentNote }}</p>

        <UTooltip text="How firm the advice is: the same spot judged a little weaker and a little stronger. One colour means the answer does not change. This is not a solver's mixed strategy.">
          <div class="mt-2 cursor-help">
            <div class="flex h-1.5 w-full overflow-hidden rounded-full bg-gray-800">
              <div v-for="m in advice.mix" :key="m.action" :class="ACTION_BAR[m.action]" :style="{ width: `${m.pct}%` }" />
            </div>
            <div class="mt-1 text-[0.7rem] text-gray-400">{{ mixLabel }}</div>
          </div>
        </UTooltip>

        <button
          v-if="heroTurn"
          class="mt-2 w-full rounded-lg border border-emerald-600/50 bg-emerald-700/30 px-3 py-1 text-xs font-semibold text-emerald-100 transition-all hover:bg-emerald-700/50 active:scale-[0.98]"
          @click="play"
        >
          Play it: {{ headline }}
        </button>
      </template>
      <p v-else-if="graded === 0" class="text-xs text-gray-400">Advice appears when you are dealt in.</p>
    </template>

    <!-- After: reviews of the decisions already made this hand -->
    <template v-else>
      <p v-if="heroTurn" class="text-xs text-gray-300">Your decision. The coach will say what it would have done once you act.</p>
      <p v-else-if="reviews.length === 0" class="text-xs text-gray-400">Nothing to review yet this hand.</p>
      <ul v-if="reviews.length > 0" class="max-h-44 space-y-2 overflow-y-auto pr-1" :class="heroTurn ? 'mt-2' : ''">
        <li v-for="(r, i) in [...reviews].reverse()" :key="reviews.length - i" class="text-[0.8rem] leading-snug">
          <div class="flex items-center gap-1.5">
            <UIcon :name="GRADE[r.grade].icon" class="w-3.5 h-3.5 shrink-0" :class="GRADE[r.grade].cls" />
            <span class="font-semibold text-gray-100">{{ r.played }}</span>
            <span class="text-[0.6rem] uppercase tracking-wider text-gray-400">{{ r.street }}</span>
          </div>
          <div :class="GRADE[r.grade].cls">{{ r.text }}</div>
          <div v-if="r.grade !== 'match'" class="text-gray-400">{{ r.reasoning }}</div>
        </li>
      </ul>
    </template>

    <div v-if="mode !== 'off' && graded > 0" class="text-[0.7rem] text-gray-400" :class="mode === 'before' && !advice ? '' : 'mt-2 border-t border-gray-700/40 pt-1.5 short:hidden'">
      This session: matched the coach on {{ tally.match }} of {{ graded }} decisions<template v-if="tally.close">, {{ tally.close }} close</template>.
    </div>
  </PanelCard>
</template>
