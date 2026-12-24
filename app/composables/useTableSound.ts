/**
 * What the table sounds like. It watches the hand as it appears on screen and
 * plays the matching cue (utils/casinoAudio.ts); the engine and the pages know
 * nothing about sound. Used by the live table (index.vue) and Hand Replay
 * (replay.vue).
 *
 * Once the visitor has folded, the bots finish the hand several actions a
 * second, so only raises, new board cards and the pot being pushed are heard.
 */
import { computed, onActivated, onBeforeUnmount, onDeactivated, ref, watch } from 'vue'
import { play } from '~/utils/casinoAudio'
import type { useGameState } from '~/composables/useGameState'

export interface TableSoundOptions {
  gs: ReturnType<typeof useGameState>
  /** The table is on screen (not the setup, paused-session or busted screen) */
  atTable: () => boolean
  /** The visitor's chips won or lost over the finished hand */
  heroNet: () => number
  bb: () => number
}

/** A win of this many big blinds or more gets the big fanfare. */
const BIG_WIN_BB = 25
/** The cards are pitched once the shuffle has finished. */
const DEAL_AFTER_MS = 800
/** Long enough for a pre-chosen action to go in, which needs no "your turn". */
const TURN_AFTER_MS = 150
/** Shortest gap between the raises heard after the visitor has folded. */
const FAST_GAP_MS = 400

const ACTION = /^(.*) (folds|checks|calls|raises to|goes ALL-IN)(?: \$[\d.]+)?$/

export function useTableSound({ gs, atTable, heroNet, bb }: TableSoundOptions) {
  // The table page is kept alive, so it can still be running while another
  // page is on screen.
  const here = ref(true)
  onActivated(() => { here.value = true })
  onDeactivated(() => { here.value = false })
  const audible = computed(() => here.value && atTable())
  const say: typeof play = (cue, n) => { if (audible.value) play(cue, n) }

  const timers = new Set<ReturnType<typeof setTimeout>>()
  function later(ms: number, f: () => void) {
    const id = setTimeout(() => { timers.delete(id); f() }, ms)
    timers.add(id)
  }
  function clearTimers() {
    for (const id of timers) clearTimeout(id)
    timers.clear()
  }
  onBeforeUnmount(clearTimers)

  // ── Players act: each action adds one line to the hand log ──
  let lastFast = -Infinity
  function playAction(line: string) {
    const [, who, what] = ACTION.exec(line) ?? []
    if (!what) return
    const raise = what === 'raises to' || what === 'goes ALL-IN'
    if (gs.hero.value?.folded && who !== gs.hero.value.name) {
      if (!raise || Date.now() - lastFast < FAST_GAP_MS) return
      lastFast = Date.now()
    }
    if (raise) say('chips', what === 'raises to' ? 5 : 12)
    else if (what === 'calls') say('chip')
    else if (what === 'checks') say('button')
    else say('flip')
  }
  watch(() => [gs.handActionLog.value, gs.handActionLog.value.length] as const, ([log, length], [oldLog, oldLength]) => {
    if (log !== oldLog) { // a new hand starts a new log
      clearTimers()
      say('shuffle')
      later(DEAL_AFTER_MS, () => say('card', 2))
      return
    }
    // One sound at a time, however many lines arrived together
    const line = log.slice(oldLength, length).findLast(l => ACTION.test(l))
    if (line) playAction(line)
  })

  // ── The blinds are the first chips into an empty pot ──
  watch(() => gs.pot.value, (pot, before) => { if (before === 0 && pot > 0) say('chip') })

  // ── Flop, turn and river ──
  watch(() => gs.visibleCommunity.value.length, (shown, before) => { if (shown > before) say('card', shown - before) })

  // ── Your turn ──
  watch(() => gs.heroTurn.value, (turn) => {
    if (turn) later(TURN_AFTER_MS, () => { if (gs.heroTurn.value) say('alert') })
  })

  // ── The hand is over ──
  watch(() => gs.street.value, (street) => {
    if (street !== 'showdown') return
    if (gs.activePlayers.value.length > 1) say('flip')
    say('chips', 8) // the pot is pushed to whoever won it
    if (gs.heroTotalWagered.value <= 0) return // not the visitor's hand
    const net = Math.round(heroNet() * 100)
    if (net === 0) say('push')
    else if (net < 0) say('lose')
    else say(net >= BIG_WIN_BB * bb() * 100 ? 'bigWin' : 'win')
  })
}
