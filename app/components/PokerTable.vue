<script setup lang="ts">
/**
 * Poker table layout — CSS ellipse with walnut rail, emerald felt, and center glow.
 * Positions player seats around the perimeter using polar coordinates.
 * Provides named slots for community cards, pot display, and per-seat content,
 * plus an optional per-seat `bet` slot placed on the felt in front of each
 * seat and a dealer button in front of `dealerSeat`.
 *
 * The root is a size container: cards and chips on the table can be sized in
 * `cqw`, so they follow the table's width rather than the viewport's.
 */
import { computed } from 'vue'
import { getSeatCoordinates } from '~/utils/seats'

const props = withDefaults(defineProps<{
  playerCount: number
  communityCards?: { rank: number; suit: string }[]
  dealerSeat?: number // seat index holding the button; -1 or omitted draws no button
}>(), { dealerSeat: -1 })

/**
 * A point on the felt in front of a seat: on a smaller ellipse (radii `rx`,
 * `ry`, in percent) along the seat's own bearing, pushed `aside` percent to
 * the seat's left (negative: right). Bets go to one side and the button to
 * the other, so they never stack, and neither sits on the line to the centre
 * where the pot and the board are.
 */
function inFront(x: number, y: number, rx: number, ry: number, aside: number) {
  const cos = (50 - x) / 45 // getSeatCoordinates places seats on a 45 x 38 ellipse
  const sin = (y - 50) / 38
  const px = 50 - rx * cos
  const py = 50 + ry * sin
  const dx = 50 - x
  const dy = 50 - y
  const len = Math.hypot(dx, dy) || 1
  return { x: px + (-dy / len) * aside, y: py + (dx / len) * aside }
}

const seats = computed(() => {
  return Array.from({ length: props.playerCount }, (_, i) => {
    const coords = getSeatCoordinates(i, props.playerCount)
    return {
      index: i,
      coords,
      bet: inFront(coords.x, coords.y, 26, 19.5, 13),
      button: inFront(coords.x, coords.y, 34, 28, -11),
    }
  })
})
</script>

<template>
  <div class="@container relative w-full max-w-5xl aspect-[16/10] mx-auto">
    <!-- Outer rail (walnut) -->
    <div
      class="absolute inset-0 rounded-[50%] shadow-2xl"
      style="
        background: linear-gradient(135deg, #6b4423 0%, #5c3a1e 40%, #3d2713 100%);
        box-shadow:
          inset 0 2px 8px rgba(255, 255, 255, 0.15),
          inset 0 -4px 12px rgba(0, 0, 0, 0.4),
          0 8px 32px rgba(0, 0, 0, 0.5);
      "
    />

    <!-- Inner felt (always emerald green, immune to color mode) -->
    <div
      class="absolute rounded-[50%]"
      style="
        inset: 5%;
        background: radial-gradient(ellipse at center, #0d7a48 0%, #0a5c36 50%, #074a2b 100%);
        box-shadow:
          inset 0 4px 20px rgba(0, 0, 0, 0.4),
          inset 0 0 60px rgba(16, 185, 100, 0.15);
      "
    >
      <!-- Center glow -->
      <div
        class="absolute inset-0 rounded-[50%] opacity-30"
        style="
          background: radial-gradient(ellipse at center, rgba(16, 185, 100, 0.3) 0%, transparent 60%);
        "
      />

      <!-- Betting line -->
      <div class="absolute rounded-[50%] border border-emerald-300/10" style="inset: 11%;" />

      <!-- Community cards area -->
      <div class="absolute inset-0 flex items-center justify-center">
        <div class="flex gap-1 sm:gap-2">
          <slot name="community" />
        </div>
      </div>

      <!-- Pot display -->
      <div class="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 top-[32%]">
        <slot name="pot" />
      </div>
    </div>

    <!-- Bets on the felt, in front of each seat -->
    <template v-if="$slots.bet">
      <div
        v-for="seat in seats"
        :key="'bet-' + seat.index"
        class="absolute -translate-x-1/2 -translate-y-1/2 z-[5] pointer-events-none"
        :style="{ left: `${seat.bet.x}%`, top: `${seat.bet.y}%` }"
      >
        <slot name="bet" :seat-index="seat.index" />
      </div>
    </template>

    <!-- Dealer button -->
    <div
      v-if="dealerSeat >= 0 && seats[dealerSeat]"
      class="absolute -translate-x-1/2 -translate-y-1/2 z-[5] transition-all duration-500 pointer-events-none"
      :style="{ left: `${seats[dealerSeat]!.button.x}%`, top: `${seats[dealerSeat]!.button.y}%` }"
      title="Dealer button"
    >
      <div
        class="flex items-center justify-center rounded-full font-black text-amber-950 w-[clamp(1.1rem,3.4cqw,2.1rem)] h-[clamp(1.1rem,3.4cqw,2.1rem)] text-[clamp(0.6rem,1.7cqw,1rem)]"
        style="background: radial-gradient(circle at 35% 30%, #fde68a, #d4a847 60%, #a8801f); box-shadow: 0 2px 0 #7a5c12, 0 4px 8px rgba(0,0,0,0.45);"
      >
        D
      </div>
    </div>

    <!-- Player seats -->
    <div
      v-for="seat in seats"
      :key="seat.index"
      class="absolute -translate-x-1/2 z-10"
      :class="seat.index === 0 ? '-translate-y-[62%]' : '-translate-y-1/2'"
      :style="{
        /* Seat 0 (the hero, bottom centre) is the tallest seat and sits
           higher so its nameplate stays on the rail. clamp keeps edge seats on-screen when the table is narrower than
           ~2 seat-widths per side (phones); no-op at desktop widths */
        left: `clamp(3.75rem, ${seat.coords.x}%, calc(100% - 3.75rem))`,
        top: `${seat.coords.y}%`,
      }"
    >
      <slot name="seat" :seat-index="seat.index" />
    </div>
  </div>
</template>
