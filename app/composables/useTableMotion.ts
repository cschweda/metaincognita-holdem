/**
 * How the table moves. Like useTableSound, it watches the hand as it appears
 * on screen; the engine and the pages know nothing about it, and nothing
 * waits for it. Used by the live table (index.vue) and Hand Replay.
 *
 *   new hand    cards are pitched from the button, one at a time, clockwise
 *   a bet       the chips slide from the seat to the felt in front of it
 *   a fold      the cards slide face down to the middle
 *   new street  the bets are gathered into the pot, the board is dealt
 *   the end     the pot is pushed to each winner, whose nameplate glows
 *
 * Things that stay are animated where they are (transform and opacity only, so
 * nothing is laid out again). Things that go are copied into PokerTable's
 * `data-motion` layer first, because Vue has removed them by the next frame:
 * the watcher runs before the page is updated, while they are still there.
 *
 * Nobody who asks their system for reduced motion sees any of it.
 */
import { nextTick, onActivated, onBeforeUnmount, onDeactivated, watch, type Ref } from 'vue'
import { CHIP_COLORS } from '~/utils/chips'
import type { useGameState } from '~/composables/useGameState'

export interface TableMotionOptions {
  gs: ReturnType<typeof useGameState>
  /** The PokerTable on the page */
  table: Ref<{ $el: HTMLElement } | null>
  /** Seats paid at the end of the hand */
  winners: () => number[]
}

const DEAL_AFTER = 300
const DEAL_GAP = 45
const DEAL = 260
const BET = 260
const MUCK = 320
const GATHER = 320
const BOARD_GAP = 110
const BOARD = 300
/** The pot moves once the last bets are in it. */
const PUSH_AFTER = 420
const PUSH = 600

const OUT = 'cubic-bezier(0.2, 0.7, 0.3, 1)'

export function useTableMotion({ gs, table, winners }: TableMotionOptions) {
  let here = true
  onActivated(() => { here = true })

  const clear = () => table.value?.$el.querySelector?.('[data-motion]')?.replaceChildren()
  onDeactivated(() => { here = false; clear() })
  onBeforeUnmount(clear)

  /** The table, if it is on screen and may move. */
  function stage(): HTMLElement | null {
    const root = table.value?.$el
    if (!here || !root?.querySelector || typeof root.animate !== 'function') return null
    if (document.visibilityState === 'hidden' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return null
    return root
  }
  const piece = (root: HTMLElement, name: string) => root.querySelector<HTMLElement>(`[data-piece="${name}"]`)
  const cardsIn = (el: HTMLElement | null) => [...(el?.querySelectorAll<HTMLElement>('.card-perspective') ?? [])]

  /** The transform that puts the middle of `el` on the middle of `target`. */
  function offset(el: Element, target: Element, share = 1) {
    const a = el.getBoundingClientRect()
    const b = target.getBoundingClientRect()
    return `translate(${(b.left + b.width / 2 - a.left - a.width / 2) * share}px, ${(b.top + b.height / 2 - a.top - a.height / 2) * share}px)`
  }

  /** `el` arrives from `from`. It is not seen until `delay` is over. */
  function arrive(el: HTMLElement, from: Element, delay: number, duration: number, extra = '', share = 1) {
    el.animate([
      { transform: `${offset(el, from, share)} ${extra}`, opacity: 0 },
      { opacity: 1, offset: 0.25 },
      { transform: 'none', opacity: 1 },
    ], { delay, duration, easing: OUT, fill: 'backwards' })
  }
  /** A face-up card travels face down and turns over as it lands. */
  function turnUp(card: HTMLElement, delay: number) {
    card.querySelector('.card-inner.is-flipped')?.animate(
      [{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(180deg)' }], { delay, duration: 320, easing: 'ease-out', fill: 'backwards' })
  }

  /** Puts a copy of `el` in the motion layer, exactly where `el` is. */
  function ghost(root: HTMLElement, el: HTMLElement): HTMLElement | null {
    const at = el.getBoundingClientRect()
    const box = root.getBoundingClientRect()
    if (!at.width) return null
    const copy = el.cloneNode(true) as HTMLElement
    copy.removeAttribute('data-testid')
    Object.assign(copy.style, { position: 'absolute', left: `${at.left - box.left}px`, top: `${at.top - box.top}px`, width: `${at.width}px`, height: `${at.height}px`, margin: '0' })
    root.querySelector('[data-motion]')?.append(copy)
    return copy
  }
  /** `copy` goes to `target`, then is removed. */
  function leave(copy: HTMLElement, target: Element, delay: number, duration: number, scale: number, from = 1) {
    const go = copy.animate([
      { transform: 'none', opacity: from },
      { opacity: 1, offset: 0.15 },
      { opacity: 1, offset: 0.75 },
      { transform: `${offset(copy, target)} scale(${scale})`, opacity: 0 },
    ], { delay, duration, easing: 'ease-in-out', fill: 'both' })
    go.onfinish = go.oncancel = () => copy.remove()
  }

  function deal(root: HTMLElement) {
    const origin = piece(root, 'button') ?? piece(root, 'pot')
    if (!origin) return
    const n = gs.playerStates.value.length
    const seats = Array.from({ length: n }, (_, i) => cardsIn(piece(root, `seat ${(gs.dealerSeat.value + 1 + i) % n}`))).filter(c => c.length === 2)
    seats.forEach((cards, i) => cards.forEach((card, round) => {
      const delay = DEAL_AFTER + (round * seats.length + i) * DEAL_GAP
      arrive(card, origin, delay, DEAL, 'rotate(-40deg) scale(0.7)')
      turnUp(card, delay + DEAL - 80)
    }))
  }

  function board(root: HTMLElement, shownBefore: number) {
    const origin = piece(root, 'button') ?? piece(root, 'pot')
    if (!origin) return
    cardsIn(piece(root, 'board')).slice(shownBefore).forEach((card, i) => {
      arrive(card, origin, i * BOARD_GAP, BOARD, 'scale(0.7)')
      turnUp(card, i * BOARD_GAP + BOARD - 80)
    })
  }

  function muck(root: HTMLElement, seat: number) {
    const middle = piece(root, 'board')
    if (!middle) return
    for (const card of cardsIn(piece(root, `seat ${seat}`))) {
      const copy = ghost(root, card)
      if (!copy) continue
      copy.querySelector('.card-inner')?.animate([{ transform: 'rotateY(0deg)' }, { transform: 'rotateY(0deg)' }], { duration: MUCK, fill: 'forwards' })
      leave(copy, middle, 0, MUCK, 0.6)
    }
  }

  function push(root: HTMLElement) {
    const pot = piece(root, 'pot')
    if (!pot) return
    for (const seat of winners()) {
      const plate = piece(root, `seat ${seat}`)?.querySelector<HTMLElement>('[data-nameplate]')
      if (!plate) continue
      const chips = document.createElement('div')
      chips.className = 'absolute flex items-end gap-1'
      for (const colours of Object.values(CHIP_COLORS).slice(0, 4)) {
        const column = document.createElement('div')
        column.className = 'flex flex-col-reverse items-center'
        for (let i = 0; i < 4; i++) {
          const chip = document.createElement('div')
          chip.className = `w-5 h-2 rounded-full border -mb-0.5 shadow-sm ${colours}`
          column.append(chip)
        }
        chips.append(column)
      }
      root.querySelector('[data-motion]')?.append(chips)
      const a = pot.getBoundingClientRect()
      const box = root.getBoundingClientRect()
      const size = chips.getBoundingClientRect()
      chips.style.left = `${a.left - box.left + (a.width - size.width) / 2}px`
      chips.style.top = `${a.top - box.top + (a.height - size.height) / 2}px`
      leave(chips, plate, PUSH_AFTER, PUSH, 0.8, 0)
      plate.animate([
        { boxShadow: '0 0 0 0 rgba(252, 211, 77, 0)' },
        { boxShadow: '0 0 0 3px rgba(252, 211, 77, 0.9), 0 0 28px 8px rgba(252, 211, 77, 0.55)', offset: 0.3 },
        { boxShadow: '0 0 0 0 rgba(252, 211, 77, 0)' },
      ], { delay: PUSH_AFTER + PUSH - 120, duration: 1100, easing: 'ease-out' })
    }
  }

  watch(() => ({
    log: gs.handActionLog.value, // replaced, not added to, when a hand is dealt
    street: gs.street.value,
    shown: gs.visibleCommunity.value.length,
    bets: gs.playerStates.value.map(p => p.betThisRound),
    folded: gs.playerStates.value.map(p => p.folded),
  }), (now, was) => {
    const root = stage()
    if (!root) return
    if (now.log !== was.log) {
      clear()
      nextTick(() => deal(root))
      return
    }
    const ended = now.street === 'showdown' && was.street !== 'showdown'

    // Before the page changes: copy what is about to go
    now.folded.forEach((folded, i) => { if (folded && !was.folded[i]) muck(root, i) })
    const pot = piece(root, 'pot')
    now.bets.forEach((bet, i) => {
      const chips = piece(root, `bet ${i}`)?.firstElementChild as HTMLElement | null | undefined
      if (!pot || !chips || (!ended && bet > 0)) return
      const copy = ghost(root, chips)
      if (copy) leave(copy, pot, 0, GATHER, 0.7)
    })

    // After it: move what has just appeared
    nextTick(() => {
      if (!ended) {
        now.bets.forEach((bet, i) => {
          const before = was.bets[i] ?? 0
          const chips = piece(root, `bet ${i}`)?.firstElementChild as HTMLElement | null | undefined
          const seat = piece(root, `seat ${i}`)
          // A raise on top of chips already there is a shorter push
          if (bet > before && chips && seat) arrive(chips, seat, 0, BET, '', before > 0 ? 0.35 : 1)
        })
      }
      if (now.shown > was.shown) board(root, was.shown)
      if (ended) push(root)
    })
  })
}
