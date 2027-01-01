<script setup lang="ts">
/**
 * Hero betting controls — a sizing row (what it costs to call, size presets,
 * all-in, the coach's size, a stepper, a slider and an exact-amount box) over
 * three large action buttons: fold, check/call, and bet/raise.
 *
 * The presets, the slider and the box only CHOOSE a size; the raise button
 * (or the R key) is what puts the chips in, and it always says how many.
 * Before the flop the presets are multiples of the big blind (or of the raise
 * being faced) followed by half, three-quarter and full pot; after it they are
 * fractions of the pot.
 *
 * Stays on screen while the hero waits (`enabled: false` dims it and makes it
 * inert), so the table does not jump when the turn arrives.
 */
import { computed, watch } from 'vue'
import { potFractionRaiseTo } from '~/utils/heroInput'
import { chipUnitFor } from '~/utils/sidePots'
import { callPrice } from '~/utils/handAnalysis'
import { useChipFormat } from '~/utils/chipFormat'

const props = withDefaults(defineProps<{
  pot: number
  toCall: number
  minRaise: number
  maxRaise: number // hero's remaining stack
  heroBet?: number // chips the hero already has in front of them this street
  raiseAllowed?: boolean // false when a short all-in left the hero call-or-fold only
  bb: number
  enabled?: boolean
  street?: string // 'preflop' switches the presets to blind multiples
  foldAsked?: boolean // Fold was pressed when checking is free: the button asks for a second press
  coachRaiseTo?: number | null // the coach's raise size, when it is advising a raise and may say so
}>(), {
  enabled: true,
  heroBet: 0,
  raiseAllowed: true,
  street: '',
  foldAsked: false,
  coachRaiseTo: null,
})

const emit = defineEmits<{
  fold: []
  check: []
  call: [amount: number]
  raise: [amount: number]
}>()

const fmt = useChipFormat()

// Raise amounts are raise-TO totals, so all-in is the remaining stack plus
// what is already in front of the hero (a big blind with 198 behind and 2
// posted is all-in to 200, not 198).
const allInTo = computed(() => props.maxRaise + props.heroBet)
const clamp = (n: number) => Math.min(Math.max(n, props.minRaise), allInTo.value)

// Default raise to half-pot (clamped to min/max) — more useful than min-raise on big pots
function defaultRaise(): number {
  return clamp(potFractionRaiseTo({ pot: props.pot, toCall: props.toCall, heroBet: props.heroBet }, 0.5, chipUnitFor(props.bb)))
}

// The chosen raise-to. The table page binds it so the R key raises what the
// button shows; without a binding it is local state.
const raiseAmount = defineModel<number>('amount', { default: 0 })
if (!raiseAmount.value) raiseAmount.value = defaultRaise()

// Reset to a sensible default when the situation changes
watch(() => [props.minRaise, allInTo.value, props.pot], () => {
  raiseAmount.value = defaultRaise()
})

// The box writes an amount the way the button does: 20.50, not 20.5
const amountText = computed(() => Number.isInteger(raiseAmount.value) ? String(raiseAmount.value) : raiseAmount.value.toFixed(2))

const canCheck = computed(() => props.toCall === 0)
const canRaise = computed(() => props.raiseAllowed && props.maxRaise > props.toCall)
const isAllIn = computed(() => raiseAmount.value >= allInTo.value)
const callAmount = computed(() => Math.min(props.toCall, props.maxRaise))
const potOddsPct = computed(() => {
  const price = callPrice(props.pot, props.toCall, props.maxRaise)
  return price ? Math.round(price.neededPct) : null
})

interface Preset { label: string; amount: number; raw: number; tooLow: boolean; hint: string }

const POT_FRACTIONS = [
  { label: '⅓', mult: 1 / 3, what: 'A third of the pot' },
  { label: '½', mult: 0.5, what: 'Half the pot' },
  { label: '¾', mult: 0.75, what: 'Three quarters of the pot' },
  { label: 'Pot', mult: 1, what: 'The pot' },
]

const presets = computed<Preset[]>(() => {
  const state = { pot: props.pot, toCall: props.toCall, heroBet: props.heroBet }
  const potPresets = (fractions: typeof POT_FRACTIONS) =>
    fractions.map(f => make(f.label, potFractionRaiseTo(state, f.mult, chipUnitFor(props.bb)), f.what))
  const make = (label: string, raw: number, what: string): Preset => ({
    label, raw, amount: clamp(raw), tooLow: raw < props.minRaise,
    hint: raw < props.minRaise
      ? `${what} (${fmt(raw)}) is below the minimum raise of ${fmt(props.minRaise)}`
      : `${what}: ${fmt(clamp(raw))}`,
  })
  if (props.street === 'preflop') {
    const currentBet = props.heroBet + props.toCall
    // Unraised pot: multiples of the big blind. Facing a raise: multiples of it.
    const base = currentBet > props.bb ? currentBet : props.bb
    const of = currentBet > props.bb ? 'the raise' : 'the big blind'
    return [
      ...[2.5, 3, 4].map(m => make(`${m}×`, Math.round(m * base * 100) / 100, `${m} times ${of}`)),
      ...potPresets(POT_FRACTIONS.slice(1)),
    ]
  }
  return potPresets(POT_FRACTIONS)
})

function setRaise(amount: number) {
  raiseAmount.value = clamp(amount)
}

function step(dir: 1 | -1) {
  setRaise(raiseAmount.value + dir * props.bb)
}

function onExactInput(e: Event) {
  const val = parseFloat((e.target as HTMLInputElement).value)
  if (!isNaN(val)) setRaise(val)
  ;(e.target as HTMLInputElement).value = amountText.value
}

function handleCheckCall() {
  if (canCheck.value) emit('check')
  else emit('call', callAmount.value)
}

const raiseVerb = computed(() => (isAllIn.value ? 'All-in' : canCheck.value && props.street !== 'preflop' ? 'Bet' : 'Raise to'))
</script>

<template>
  <div
    class="w-full max-w-3xl mx-auto space-y-2.5 tight:space-y-2 transition-opacity"
    :class="enabled ? 'opacity-100' : 'opacity-45 pointer-events-none'"
    :inert="!enabled"
  >
    <!-- Sizing row -->
    <div class="flex flex-wrap items-center gap-x-2 gap-y-2 phone-short:justify-between phone-short:gap-x-1">
      <div class="phone-short:hidden mr-auto text-sm max-sm:text-xs text-gray-400 whitespace-nowrap">
        <template v-if="!canCheck">
          To call <span class="font-semibold text-white tabular-nums">{{ fmt(callAmount) }}</span>
          <template v-if="potOddsPct !== null">
            · Pot odds <span class="font-semibold text-white tabular-nums">{{ potOddsPct }}%</span>
          </template>
        </template>
        <template v-else>Nothing to call</template>
      </div>

      <template v-if="canRaise">
        <UTooltip v-for="preset in presets" :key="preset.label" :text="preset.hint">
          <button
            class="h-9 min-w-11 rounded-lg border px-2.5 max-sm:min-w-9 max-sm:px-2 text-sm font-semibold transition-all active:scale-[0.97]"
            :class="[
              raiseAmount === preset.amount && !preset.tooLow
                ? 'border-emerald-500/70 bg-emerald-700/40 text-white'
                : 'border-gray-700/60 bg-gray-800/70 text-gray-200 hover:border-gray-500',
              preset.tooLow ? 'cursor-not-allowed opacity-40' : '',
              // A phone's row has no room for both kinds of preset before the flop
              street === 'preflop' && (preset.label === '½' || preset.label === '¾') ? 'max-sm:hidden' : '',
            ]"
            :disabled="preset.tooLow"
            @click="setRaise(preset.amount)"
          >
            {{ preset.label }}
          </button>
        </UTooltip>

        <UTooltip :text="`Everything: ${fmt(allInTo)}`">
          <button
            data-size="all-in"
            class="h-9 rounded-lg border px-2.5 text-sm font-semibold transition-all active:scale-[0.97]"
            :class="isAllIn
              ? 'border-amber-500/70 bg-amber-700/40 text-white'
              : 'border-gray-700/60 bg-gray-800/70 text-gray-200 hover:border-gray-500'"
            @click="setRaise(allInTo)"
          >
            All-in
          </button>
        </UTooltip>

        <UTooltip v-if="coachRaiseTo" :text="`The coach's size: ${fmt(coachRaiseTo)}`">
          <button
            class="phone-short:hidden h-9 rounded-lg border px-2.5 text-sm font-semibold transition-all active:scale-[0.97]"
            :class="raiseAmount === clamp(coachRaiseTo)
              ? 'border-emerald-500/70 bg-emerald-700/40 text-white'
              : 'border-emerald-700/60 bg-gray-800/70 text-emerald-200 hover:border-emerald-500'"
            @click="setRaise(coachRaiseTo)"
          >
            Coach size
          </button>
        </UTooltip>

        <div class="flex items-center gap-1.5 max-sm:gap-1">
          <button
            class="h-9 w-9 rounded-lg border border-gray-700/60 bg-gray-800/70 text-lg leading-none text-gray-200 hover:border-gray-500 active:scale-[0.97]"
            aria-label="Smaller raise"
            @click="step(-1)"
          >
            −
          </button>
          <input
            v-model.number="raiseAmount"
            type="range"
            :min="minRaise"
            :max="allInTo"
            :step="bb"
            aria-label="Raise size"
            class="phone-short:hidden h-2 w-14 sm:w-36 cursor-pointer appearance-none rounded-full bg-gray-700
                   [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none
                   [&::-webkit-slider-thumb]:cursor-pointer [&::-webkit-slider-thumb]:rounded-full
                   [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-emerald-300 [&::-webkit-slider-thumb]:bg-emerald-500"
          >
          <button
            class="h-9 w-9 rounded-lg border border-gray-700/60 bg-gray-800/70 text-lg leading-none text-gray-200 hover:border-gray-500 active:scale-[0.97]"
            aria-label="Bigger raise"
            @click="step(1)"
          >
            +
          </button>
          <label class="phone-short:hidden flex h-9 items-center gap-1 rounded-lg border border-gray-700/60 bg-gray-800/70 px-2 text-sm text-gray-400 focus-within:border-emerald-500/60">
            $
            <input
              type="number"
              :value="amountText"
              :min="minRaise"
              :max="allInTo"
              :step="bb"
              aria-label="Exact raise amount in dollars"
              class="w-16 bg-transparent text-right font-mono text-white tabular-nums focus:outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
              @change="onExactInput"
              @keyup.enter="onExactInput"
            >
          </label>
        </div>
      </template>
    </div>

    <!-- Action buttons -->
    <div class="grid gap-2 sm:gap-3" :class="canRaise ? 'grid-cols-3' : 'grid-cols-2'">
      <button
        data-action="fold"
        class="flex h-14 sm:h-16 tight:h-12! items-center justify-center gap-2 rounded-xl border border-red-500/40 bg-red-800/80 text-lg sm:text-xl font-bold text-red-50 shadow-lg shadow-black/30 transition-all hover:bg-red-700/90 active:scale-[0.98]"
        :class="foldAsked ? 'ring-2 ring-amber-400' : ''"
        :title="canCheck ? 'Give up the hand (checking is free, so this asks first)' : 'Give up the hand'"
        @click="emit('fold')"
      >
        <span :class="foldAsked ? 'text-base leading-tight sm:text-xl' : ''">{{ foldAsked ? 'Fold anyway?' : 'Fold' }}</span> <kbd class="hidden sm:inline rounded bg-black/30 px-1.5 py-0.5 text-[0.65rem] font-semibold text-red-200">F</kbd>
      </button>

      <button
        data-action="call"
        class="flex h-14 sm:h-16 tight:h-12! items-center justify-center gap-2 rounded-xl border text-lg sm:text-xl font-bold shadow-lg shadow-black/30 transition-all active:scale-[0.98]"
        :class="canCheck
          ? 'border-gray-500/40 bg-gray-700/80 text-gray-50 hover:bg-gray-600/90'
          : 'border-blue-400/40 bg-blue-700/85 text-blue-50 hover:bg-blue-600/90'"
        :title="canCheck ? 'Pass the action: no chips needed' : `Match the bet${toCall >= maxRaise ? ' with all your chips' : ''}`"
        @click="handleCheckCall"
      >
        <template v-if="canCheck">Check</template>
        <template v-else>
          Call <span class="tabular-nums">{{ fmt(callAmount) }}</span>
          <span v-if="toCall >= maxRaise" class="text-xs font-semibold opacity-80">all-in</span>
        </template>
        <kbd class="hidden sm:inline rounded bg-black/30 px-1.5 py-0.5 text-[0.65rem] font-semibold opacity-80">C</kbd>
      </button>

      <button
        v-if="canRaise"
        data-action="raise"
        class="flex h-14 sm:h-16 tight:h-12! items-center justify-center gap-2 rounded-xl border text-base sm:text-xl font-bold shadow-lg shadow-black/30 transition-all active:scale-[0.98]"
        :class="isAllIn
          ? 'border-amber-400/50 bg-amber-600/90 text-amber-50 hover:bg-amber-500'
          : 'border-emerald-400/40 bg-emerald-600/90 text-emerald-50 hover:bg-emerald-500'"
        :title="`Minimum ${fmt(minRaise)}, all-in ${fmt(allInTo)}`"
        @click="emit('raise', raiseAmount)"
      >
        {{ raiseVerb }} <span class="tabular-nums">{{ fmt(raiseAmount) }}</span>
        <kbd class="hidden sm:inline rounded bg-black/30 px-1.5 py-0.5 text-[0.65rem] font-semibold opacity-80">R</kbd>
      </button>
    </div>
  </div>
</template>
