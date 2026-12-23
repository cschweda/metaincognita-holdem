<!-- The two sound switches: the game in front of you, and the casino around you.
     Both start on; the choice is remembered. Icons are inline so no icon set has
     to load them. The buttons are 28px tall to fit the 36px app bar. -->
<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { isSoundOn, onSoundChange, setSoundOn, type SoundSwitch } from '~/utils/casinoAudio'

const SWITCHES = [
  { id: 'game', label: 'Game sound', short: 'Game', icon: 'M11 5 6 9H2v6h4l5 4zM15.5 8.5a5 5 0 0 1 0 7M19 5a10 10 0 0 1 0 14' },
  { id: 'floor', label: 'Casino crowd', short: 'Crowd', icon: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75' }
] as const
// the server and the first paint say "on", the default; a saved choice follows
const on = ref<Record<SoundSwitch, boolean>>({ game: true, floor: true })
function read(): void {
  on.value = { game: isSoundOn('game'), floor: isSoundOn('floor') }
}
let off = (): void => {}
onMounted(() => {
  read()
  off = onSoundChange(read)
})
onBeforeUnmount(() => off())
</script>

<template>
  <div
    class="sound-switches"
    role="group"
    aria-label="Sound"
  >
    <button
      v-for="s in SWITCHES"
      :key="s.id"
      type="button"
      role="switch"
      :aria-checked="on[s.id]"
      :aria-label="s.label"
      :title="`${s.label}: ${on[s.id] ? 'on' : 'off'}`"
      :class="{ 'is-on': on[s.id] }"
      :data-test="`sound-${s.id}`"
      @click="setSoundOn(s.id, !on[s.id])"
    >
      <svg
        viewBox="0 0 24 24"
        aria-hidden="true"
      >
        <path :d="s.icon" />
        <path
          v-if="!on[s.id]"
          d="M2 2l20 20"
        />
      </svg>
      <span>{{ s.short }} {{ on[s.id] ? 'on' : 'off' }}</span>
    </button>
  </div>
</template>

<style scoped>
.sound-switches { display: flex; gap: 6px; }
button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 36px; min-height: 28px; padding: 3px 10px; border: 1px solid #6b7280; border-radius: 99px; background: transparent; color: #d1d5db; font: 600 12px/1 system-ui, sans-serif; white-space: nowrap; cursor: pointer; }
.is-on { border-color: #f5c542; color: #ffd75e; }
button:focus-visible { outline: 3px solid #fff; outline-offset: 1px; }
svg { width: 16px; height: 16px; flex: none; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
@media (max-width: 640px) { button { padding: 3px 8px; } span { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } }
</style>
