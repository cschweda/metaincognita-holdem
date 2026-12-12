<script setup lang="ts">
/**
 * Cards as small text chips ("A♥ K♦"), for lists and tables where a drawn
 * card would be too big. Red suits are red, as on the felt.
 */
import type { Card } from '~/utils/cards'
import { displayCard } from '~/utils/cards'

defineProps<{ cards: readonly Card[]; dim?: boolean }>()
const red = (c: Card) => c.suit === 'hearts' || c.suit === 'diamonds'
</script>

<template>
  <span class="inline-flex gap-0.5 align-middle">
    <!-- Dimmed cards (a folded hand) are a darker chip, not a see-through one:
         opacity would take the text below the contrast it needs -->
    <span
      v-for="(c, i) in cards"
      :key="i"
      class="inline-block rounded px-1 py-px font-mono text-[0.7rem] font-bold leading-tight tabular-nums"
      :class="[dim ? 'bg-gray-300' : 'bg-gray-100', red(c) ? (dim ? 'text-red-900' : 'text-red-700') : 'text-gray-900']"
    >{{ displayCard(c) }}</span>
  </span>
</template>
