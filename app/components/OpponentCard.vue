<script setup lang="ts">
/**
 * "About this opponent" — the one player worth thinking about right now:
 * what kind of player they have been at this table, what to do about it, and
 * the numbers behind it. Follows the action by default; click a name to hold
 * the card on that player.
 */
import { computed } from 'vue'
import type { ObservedPlayerStats } from '~/utils/observedStats'
import type { OpponentRead } from '~/utils/opponentRead'

export interface OpponentEntry {
  name: string
  stats: ObservedPlayerStats
  read: OpponentRead
  folded: boolean
  eliminated: boolean
}

const props = defineProps<{
  opponents: readonly OpponentEntry[]
  focusName: string | null
  focusLabel: string   // "Bet this street", "Pinned", …
  pinned: boolean
}>()

const emit = defineEmits<{
  pin: [name: string | null]
  profile: [name: string]
}>()

const current = computed(() => props.opponents.find(o => o.name === props.focusName) ?? null)

const TONE: Record<OpponentRead['tone'], string> = {
  passive: 'text-amber-300', tight: 'text-sky-300', aggressive: 'text-red-300', neutral: 'text-gray-300',
}

const pct = (n: number) => `${Math.round(n)}%`

/** A situational stat is shown with its sample, and as a dash until there is one. */
const cells = computed(() => {
  const s = current.value?.stats
  if (!s) return []
  const sit = (value: number, opp: number) => (opp > 0 ? pct(value) : '—')
  return [
    { label: 'VPIP', value: pct(s.vpip), n: s.handsPlayed, tip: 'How often they put chips in before the flop by choice. Over 30% is loose, under 18% is tight.' },
    { label: 'PFR', value: pct(s.pfr), n: s.handsPlayed, tip: 'How often they raise before the flop. A big gap below VPIP means they call a lot.' },
    { label: 'Aggression', value: s.af.toFixed(1), n: s.bets + s.calls, tip: 'Bets and raises for every call. Under 1 is passive, over 2 is aggressive.' },
    { label: '3-bet', value: sit(s.threeBet, s.threeBetOpp), n: s.threeBetOpp, tip: 'How often they re-raise when someone has raised in front of them.' },
    { label: 'Folds to 3-bet', value: sit(s.foldTo3Bet, s.foldTo3BetOpp), n: s.foldTo3BetOpp, tip: 'How often they fold their own raise when it is re-raised.' },
    { label: 'Flop bet', value: sit(s.cbet, s.cbetOpp), n: s.cbetOpp, tip: 'Continuation bet: how often they bet the flop after raising before it.' },
    { label: 'Folds to flop bet', value: sit(s.foldToCbet, s.foldToCbetOpp), n: s.foldToCbetOpp, tip: 'How often they fold when the preflop raiser bets the flop.' },
    { label: 'Showdown', value: sit(s.wtsd, s.handsPlayed), n: s.showdowns, tip: 'Of the flops they see, how many they take all the way to showdown.' },
    { label: 'Wins there', value: sit(s.wsd, s.showdowns), n: s.showdowns, tip: 'Of the showdowns they reach, how many they win.' },
  ]
})
</script>

<template>
  <PanelCard id="opponent" title="About this opponent">
    <template v-if="opponents.length > 0">
      <!-- Who: every opponent, the current one marked. Click to hold the card on one. -->
      <div class="flex flex-wrap gap-1.5">
        <button
          v-for="o in opponents"
          :key="o.name"
          class="rounded-full border px-2 py-0.5 text-[0.7rem] transition-colors"
          :class="[
            o.name === focusName ? 'border-emerald-500/70 bg-emerald-700/30 text-white' : 'border-gray-700 bg-gray-800/60 text-gray-300 hover:border-gray-500',
            o.folded || o.eliminated ? 'opacity-50' : '',
          ]"
          :title="o.eliminated ? `${o.name} (busted)` : o.folded ? `${o.name} (folded)` : o.name"
          @click="emit('pin', pinned && o.name === focusName ? null : o.name)"
        >
          {{ o.name.split(' ')[0] }}
        </button>
        <button
          v-if="pinned"
          class="rounded-full px-2 py-0.5 text-[0.7rem] text-gray-400 underline underline-offset-2 hover:text-gray-200"
          @click="emit('pin', null)"
        >
          follow the action
        </button>
      </div>

      <template v-if="current">
        <div class="mt-2 flex items-baseline justify-between gap-2">
          <div class="min-w-0 truncate text-base leading-tight">
            <span class="font-bold text-white">{{ current.name }}</span>
            <span class="text-gray-400"> · </span>
            <span class="font-semibold" :class="TONE[current.read.tone]">{{ current.read.label }}</span>
          </div>
          <span class="shrink-0 rounded bg-gray-800 px-1.5 py-0.5 text-[0.6rem] uppercase tracking-wider text-gray-400">{{ focusLabel }}</span>
        </div>
        <p class="mt-1 text-[0.8rem] leading-snug text-gray-200"><span class="mr-1 short:hidden">{{ current.read.summary }}</span><span class="text-amber-300">{{ current.read.exploit }}</span></p>

        <div class="mt-1.5 flex items-center gap-2 text-[0.7rem] text-gray-400">
          <span class="flex gap-0.5" aria-hidden="true">
            <span
              v-for="i in 3"
              :key="i"
              class="h-1.5 w-3 rounded-sm"
              :class="i <= ({ none: 0, low: 1, medium: 2, high: 3 }[current.read.confidence]) ? 'bg-emerald-500' : 'bg-gray-700'"
            />
          </span>
          {{ current.read.confidenceLabel }}
        </div>

        <ul v-if="current.read.tips.length > 0" class="mt-2 space-y-0.5 border-t border-gray-700/40 pt-1.5 text-[0.78rem] leading-snug text-gray-300">
          <li v-for="tip in current.read.tips" :key="tip" class="flex gap-1.5">
            <span class="text-emerald-500">›</span><span>{{ tip }}</span>
          </li>
        </ul>

        <div v-if="current.stats.handsPlayed > 0" class="mt-2 grid grid-cols-3 gap-1">
          <UTooltip v-for="c in cells" :key="c.label" :text="`${c.tip} Seen ${c.n} time${c.n === 1 ? '' : 's'}.`">
            <div class="flex cursor-help items-baseline justify-between gap-1 rounded-md bg-gray-800/60 px-2 py-1">
              <div class="truncate text-[0.6rem] text-gray-400">{{ c.label }}</div>
              <div class="shrink-0 font-mono text-xs tabular-nums" :class="c.value === '—' ? 'text-gray-400' : 'text-white'">{{ c.value }}</div>
            </div>
          </UTooltip>
        </div>

        <div v-if="current.stats.shown.length > 0" class="mt-2 border-t border-gray-700/40 pt-1.5 short:hidden">
          <div class="mb-0.5 text-[0.6rem] uppercase tracking-wider text-gray-400">Seen at showdown</div>
          <ul class="space-y-0.5 text-[0.78rem] leading-snug text-gray-300">
            <li v-for="(h, i) in current.stats.shown" :key="i" class="flex justify-between gap-2">
              <span class="truncate" :title="h.note">{{ h.note }}</span>
              <span class="shrink-0 font-mono text-gray-400">{{ h.cards }}</span>
            </li>
          </ul>
        </div>

        <button class="mt-1.5 text-[0.7rem] text-gray-400 underline short:mt-1 underline-offset-2 hover:text-gray-200" @click="emit('profile', current.name)">
          What {{ current.name.split(' ')[0] }} knows about you
        </button>
      </template>
      <p v-else class="mt-2 text-xs text-gray-400">Nobody to read right now. Pick a player above to see what they have shown so far.</p>
    </template>
    <p v-else class="text-xs text-gray-400">No opponents at the table.</p>
  </PanelCard>
</template>
