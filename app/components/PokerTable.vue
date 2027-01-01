<script setup lang="ts">
/**
 * Poker table layout — CSS ellipse with walnut rail, emerald felt, and center glow.
 * Positions player seats around the perimeter using polar coordinates.
 * Provides named slots for community cards, pot display, and per-seat content,
 * plus an optional per-seat `bet` slot placed on the felt in front of each
 * seat and a dealer button in front of `dealerSeat`.
 *
 * Below 640px (a phone held upright) the oval becomes a tall table with its
 * own seat positions (getUprightSeat). Both sets of positions are in the page
 * as CSS variables and the breakpoint picks one, so nothing is measured.
 *
 * The root is a size container: cards and chips on the table can be sized in
 * `cqw`, so they follow the table's width rather than the viewport's.
 */
import { computed } from 'vue'
import { getSeatCoordinates, getUprightSeat } from '~/utils/seats'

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

/** Both positions of something on the table, as CSS variables for `at`. */
type Point = { x: number; y: number }
const places = (wide: Point, upright: Point) =>
  ({ '--x': `${wide.x}%`, '--y': `${wide.y}%`, '--ux': `${upright.x}%`, '--uy': `${upright.y}%` })
const at = 'left-[var(--x)] top-[var(--y)] max-sm:left-[var(--ux)] max-sm:top-[var(--uy)]'

const seats = computed(() => {
  return Array.from({ length: props.playerCount }, (_, i) => {
    const coords = getSeatCoordinates(i, props.playerCount)
    const upright = getUprightSeat(i, props.playerCount)
    return {
      index: i,
      seat: places(coords, upright.seat),
      bet: places(inFront(coords.x, coords.y, 26, 19.5, 13), upright.bet),
      button: places(inFront(coords.x, coords.y, 34, 28, -11), upright.button),
    }
  })
})
</script>

<template>
  <div
    data-table
    class="@container relative w-full max-w-5xl aspect-[16/10] mx-auto max-sm:aspect-auto max-sm:h-[clamp(var(--least),calc(100dvh-20rem),36rem)]"
    :style="{ '--least': playerCount >= 7 ? '29rem' : '21rem' }"
  >
    <!-- Outer rail (walnut) -->
    <div
      class="absolute inset-0 rounded-[50%] max-sm:rounded-[7rem] shadow-2xl"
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
      class="absolute inset-[5%] rounded-[50%] max-sm:inset-3 max-sm:rounded-[6.25rem]"
      style="
        background: radial-gradient(ellipse at center, #0d7a48 0%, #0a5c36 50%, #074a2b 100%);
        box-shadow:
          inset 0 4px 20px rgba(0, 0, 0, 0.4),
          inset 0 0 60px rgba(16, 185, 100, 0.15);
      "
    >
      <!-- Center glow -->
      <div
        class="absolute inset-0 rounded-[inherit] opacity-30"
        style="
          background: radial-gradient(ellipse at center, rgba(16, 185, 100, 0.3) 0%, transparent 60%);
        "
      />

      <!-- Betting line -->
      <div class="absolute inset-[11%] rounded-[50%] border border-emerald-300/10 max-sm:hidden" />

      <!-- Community cards area -->
      <div class="absolute inset-0 flex items-center justify-center">
        <div data-piece="board" class="flex gap-1 sm:gap-2">
          <slot name="community" />
        </div>
      </div>

      <!-- Pot display -->
      <div class="absolute left-1/2 -translate-x-1/2 -translate-y-1/2 top-[32%] max-sm:top-[38%]" data-piece="pot">
        <slot name="pot" />
      </div>
    </div>

    <!-- Bets on the felt, in front of each seat -->
    <template v-if="$slots.bet">
      <div
        v-for="seat in seats"
        :key="'bet-' + seat.index"
        :data-piece="`bet ${seat.index}`"
        class="absolute -translate-x-1/2 -translate-y-1/2 z-[5] pointer-events-none"
        :class="at"
        :style="seat.bet"
      >
        <slot name="bet" :seat-index="seat.index" />
      </div>
    </template>

    <!-- Dealer button -->
    <div
      v-if="dealerSeat >= 0 && seats[dealerSeat]"
      class="absolute -translate-x-1/2 -translate-y-1/2 z-[5] transition-all duration-500 pointer-events-none"
      :class="at"
      :style="seats[dealerSeat]!.button"
      data-piece="button"
      title="Dealer button"
    >
      <div
        class="flex items-center justify-center rounded-full font-black text-amber-950 w-[clamp(1.1rem,3.4cqw,2.1rem)] h-[clamp(1.1rem,3.4cqw,2.1rem)] text-[clamp(0.6rem,1.7cqw,1rem)]"
        style="background: radial-gradient(circle at 35% 30%, #fde68a, #d4a847 60%, #a8801f); box-shadow: 0 2px 0 #7a5c12, 0 4px 8px rgba(0,0,0,0.45);"
      >
        D
      </div>
    </div>

    <!-- Player seats. Seat 0 (the hero, bottom centre) is the tallest and sits
         higher so its nameplate stays on the rail; clamp keeps the edge seats
         on screen when the table is narrow. -->
    <div
      v-for="seat in seats"
      :key="seat.index"
      :data-piece="`seat ${seat.index}`"
      class="absolute -translate-x-1/2 z-10 top-[var(--y)] max-sm:top-[var(--uy)]
             left-[clamp(3.75rem,var(--x),calc(100%-3.75rem))] max-sm:left-[clamp(2.75rem,var(--ux),calc(100%-2.75rem))]"
      :class="seat.index === 0 ? '-translate-y-[62%] max-sm:-translate-y-1/2' : '-translate-y-1/2'"
      :style="seat.seat"
    >
      <slot name="seat" :seat-index="seat.index" />
    </div>

    <!-- Copies of cards and chips on their way off the table (useTableMotion) -->
    <div data-motion aria-hidden="true" class="pointer-events-none absolute inset-0 z-20" />
  </div>
</template>
