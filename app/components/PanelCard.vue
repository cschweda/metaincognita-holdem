<script setup lang="ts">
/**
 * One card of the side panel: a small-caps title and a body that collapses.
 * Whether it is open is remembered per card (`holdem-panel-v1`), so the
 * panel stays the way the player arranged it.
 */
import { ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  id: string
  title: string
  defaultOpen?: boolean
}>(), { defaultOpen: true })

const STORAGE_KEY = 'holdem-panel-v1'

function readSaved(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}')
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
  } catch { return {} }
}

const saved = readSaved()[props.id]
const open = ref(typeof saved === 'boolean' ? saved : props.defaultOpen)

watch(open, (v) => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...readSaved(), [props.id]: v })) } catch { /* storage full or blocked: the card still works */ }
})
</script>

<template>
  <section class="rounded-xl border border-gray-700/50 bg-gray-900/80 backdrop-blur-sm text-sm">
    <header class="flex items-center gap-2 px-4 py-2.5" :class="open ? 'border-b border-gray-700/40' : ''">
      <button
        class="flex-1 min-w-0 flex items-center gap-2 text-left"
        :aria-expanded="open"
        :aria-controls="`panel-${id}`"
        @click="open = !open"
      >
        <span class="text-[0.7rem] font-semibold uppercase tracking-[0.14em] text-gray-400 truncate">{{ title }}</span>
        <slot name="badge" />
      </button>
      <slot name="actions" />
      <button
        class="shrink-0 w-6 h-6 flex items-center justify-center rounded text-gray-500 hover:text-gray-200 hover:bg-gray-800 transition-colors"
        :aria-label="`${open ? 'Collapse' : 'Expand'} ${title}`"
        @click="open = !open"
      >
        <UIcon :name="open ? 'i-lucide-minus' : 'i-lucide-plus'" class="w-3.5 h-3.5" />
      </button>
    </header>
    <div v-show="open" :id="`panel-${id}`" class="px-4 py-3">
      <slot />
    </div>
  </section>
</template>
