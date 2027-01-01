<script setup lang="ts">
/**
 * The hand so far: streets and actions in order, newest at the bottom. Shows
 * only what has happened in public, plus the hero's own cards.
 */
import { computed, nextTick, ref, watch } from 'vue'
import { handLogView } from '~/utils/handLogView'
import { useChipFormat } from '~/utils/chipFormat'

const props = defineProps<{
  log: readonly string[]
  heroCards?: string   // display format, e.g. "10♦ Q♦"
}>()

const fmt = useChipFormat()
const entries = computed(() => handLogView(props.log, fmt))
const scroller = ref<HTMLElement | null>(null)

watch(() => entries.value.length, () => {
  nextTick(() => { if (scroller.value) scroller.value.scrollTop = scroller.value.scrollHeight })
})

/** Split "10♦ Q♠" so red suits can be coloured. */
function cardParts(cards: string) {
  return cards.split(' ').filter(Boolean).map(c => ({ text: c, red: c.endsWith('♥') || c.endsWith('♦') }))
}
</script>

<template>
  <PanelCard id="handlog" title="Hand log" fill>
    <div ref="scroller" class="max-h-52 overflow-y-auto pr-1 text-[0.8rem] leading-snug fit:max-h-none fit:overflow-visible">
      <div v-if="heroCards" class="text-gray-300">
        Your cards
        <span
          v-for="(c, i) in cardParts(heroCards)"
          :key="i"
          class="ml-1 font-mono font-semibold"
          :class="c.red ? 'text-red-400' : 'text-sky-300'"
        >{{ c.text }}</span>
      </div>
      <template v-for="(e, i) in entries" :key="i">
        <div v-if="e.kind === 'street'" class="mt-2 flex items-baseline gap-2 text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-gray-400">
          {{ e.text }}
          <span v-if="e.cards" class="tracking-normal">
            <span
              v-for="(c, j) in cardParts(e.cards)"
              :key="j"
              class="mr-1 font-mono text-[0.8rem]"
              :class="c.red ? 'text-red-400' : 'text-sky-300'"
            >{{ c.text }}</span>
          </span>
        </div>
        <div v-else class="text-gray-200">{{ e.text }}</div>
      </template>
      <div v-if="entries.length === 0 && !heroCards" class="text-xs text-gray-400">Waiting for the deal.</div>
    </div>
  </PanelCard>
</template>
