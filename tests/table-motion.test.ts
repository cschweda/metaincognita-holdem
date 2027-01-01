/**
 * The table moves: what is animated when, that copies are cleaned up, and that
 * nothing moves for a visitor who asks for reduced motion.
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import * as vue from 'vue'
import { defineComponent, h, nextTick, ref, shallowRef } from 'vue'

for (const k of ['ref', 'computed', 'watch'] as const) vi.stubGlobal(k, vue[k])
const { useGameState } = await import('../app/composables/useGameState')
const { useTableMotion } = await import('../app/composables/useTableMotion')
const PokerTable = (await import('../app/components/PokerTable.vue')).default

type Move = { el: HTMLElement; frames: Keyframe[]; delay: number; anim: { onfinish?: () => void; oncancel?: () => void } }
let moves: Move[] = []
let reduced = false
beforeEach(() => {
  moves = []
  reduced = false
  HTMLElement.prototype.animate = function (this: HTMLElement, frames: unknown, o: unknown) {
    const anim = {}
    moves.push({ el: this, frames: frames as Keyframe[], delay: (o as { delay?: number }).delay ?? 0, anim })
    return anim as Animation
  }
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ left: 10, top: 10, width: 40, height: 20 } as DOMRect)
  vi.stubGlobal('matchMedia', () => ({ matches: reduced }))
  window.matchMedia = (() => ({ matches: reduced })) as never
})
afterEach(() => { vi.restoreAllMocks() })

function table(winners: number[] = [1]) {
  let gs!: ReturnType<typeof useGameState>
  const card = (p: unknown) => h('div', { class: 'card-perspective' }, [h('div', { class: ['card-inner', { 'is-flipped': p }] })])
  const w = mount(defineComponent(() => {
    gs = useGameState(ref(2))
    const el = shallowRef<{ $el: HTMLElement } | null>(null)
    useTableMotion({ gs, table: el, winners: () => winners })
    return () => h(PokerTable, { ref: el as never, playerCount: 3, dealerSeat: gs.dealerSeat.value }, {
      community: () => gs.visibleCommunity.value.map(() => card(true)),
      pot: () => h('b', 'pot'),
      bet: ({ seatIndex: i }: { seatIndex: number }) => gs.street.value !== 'showdown' && (gs.playerStates.value[i]?.betThisRound ?? 0) > 0 ? h('i', { class: 'chips' }, 'bet') : null,
      seat: ({ seatIndex: i }: { seatIndex: number }) => h('div', [
        ...(gs.playerStates.value[i]?.folded ? [] : gs.playerStates.value[i] ? [card(i === 0), card(i === 0)] : []),
        h('div', { 'data-nameplate': '' }),
      ]),
    })
  }))
  const deal = async () => {
    gs.playerStates.value = [0, 1, 2].map(id => ({ id, name: `P${id}`, chips: 200, betThisRound: 0, folded: false })) as never
    gs.allCommunity.value = [2, 3, 4, 5, 6].map(rank => ({ rank, suit: 'clubs' })) as never
    gs.street.value = 'preflop'
    gs.handActionLog.value = ['--- PREFLOP ---']
    await nextTick(); await nextTick()
  }
  const settle = async () => { const m = moves; moves = []; await nextTick(); await nextTick(); const out = moves; moves = []; return m.concat(out) }
  const layer = () => w.element.querySelector('[data-motion]')!
  return { gs, w, deal, settle, layer }
}
const cards = (m: Move[]) => m.filter(x => x.el.classList.contains('card-perspective'))

describe('the table moves', () => {
  it('deals two rounds from the left of the button, and only the hero\'s cards turn over', async () => {
    const t = table()
    await t.deal()
    const dealt = cards(moves)
    expect(dealt).toHaveLength(6)
    const seat = (m: Move) => m.el.closest('[data-piece]')!.getAttribute('data-piece')
    expect([...dealt].sort((a, b) => a.delay - b.delay).map(seat)).toEqual(['seat 1', 'seat 2', 'seat 0', 'seat 1', 'seat 2', 'seat 0'])
    expect(dealt.every(m => m.frames[0]!.opacity === 0)).toBe(true) // unseen until it is pitched
    const turned = moves.filter(x => x.el.classList.contains('card-inner'))
    expect(turned.map(seat)).toEqual(['seat 0', 'seat 0'])
  })

  it('a bet slides out; the street\'s bets are gathered and the flop dealt', async () => {
    const t = table()
    await t.deal(); await t.settle()
    t.gs.playerStates.value[1]!.betThisRound = 6
    const bet = await t.settle()
    expect(bet).toHaveLength(1)
    expect(bet[0]!.el.className).toBe('chips')
    t.gs.playerStates.value[1]!.betThisRound = 0
    t.gs.street.value = 'flop'
    const flop = await t.settle()
    expect(t.layer().children).toHaveLength(1)
    expect(cards(flop)).toHaveLength(3)
    expect(new Set(cards(flop).map(m => m.delay)).size).toBe(3)
    flop.find(m => t.layer().contains(m.el))!.anim.onfinish!()
    expect(t.layer().children).toHaveLength(0) // nothing is left behind
  })

  it('a fold sends two face-down copies to the middle', async () => {
    const t = table()
    await t.deal(); await t.settle()
    t.gs.playerStates.value[0]!.folded = true
    const m = await t.settle()
    expect(t.layer().children).toHaveLength(2)
    expect(m.filter(x => x.el.classList.contains('card-inner')).every(x => x.frames.every(f => f.transform === 'rotateY(0deg)'))).toBe(true)
  })

  it('the last bets go in, then the pot goes to every winner', async () => {
    const t = table([1, 2])
    await t.deal()
    t.gs.playerStates.value[2]!.betThisRound = 10
    await t.settle()
    t.gs.street.value = 'showdown'
    const m = await t.settle()
    const copies = m.filter(x => x.el.parentElement === t.layer())
    expect(copies).toHaveLength(3)
    expect(copies.filter(c => c.delay > 0)).toHaveLength(2)
    expect(m.filter(x => x.el.hasAttribute('data-nameplate'))).toHaveLength(2)
  })

  it('a new hand clears whatever was still moving', async () => {
    const t = table()
    await t.deal(); await t.settle()
    t.gs.playerStates.value[1]!.folded = true
    await t.settle()
    expect(t.layer().children.length).toBeGreaterThan(0)
    await t.deal()
    expect(t.layer().children).toHaveLength(0)
  })

  it('nothing moves for a visitor who asks for reduced motion', async () => {
    reduced = true
    const t = table()
    await t.deal()
    t.gs.playerStates.value[1]!.betThisRound = 6
    await t.settle()
    t.gs.playerStates.value[2]!.folded = true
    t.gs.street.value = 'showdown'
    expect(await t.settle()).toHaveLength(0)
    expect(t.layer().children).toHaveLength(0)
  })
})
