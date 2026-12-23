/**
 * Sound: the two switches in the top bar, where the casino crowd is heard, and
 * which cue each table event plays. The real state and betting engine deal the
 * hands; only the audio kit is mocked.
 *
 * @vitest-environment happy-dom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, defineComponent, h, KeepAlive, nextTick, ref, watch } from 'vue'
import { flushPromises, mount } from '@vue/test-utils'
import { createMemoryHistory, createRouter } from 'vue-router'
import { readFileSync } from 'node:fs'
import SoundSwitches from '../app/components/SoundSwitches.vue'
import DefaultLayout from '../app/layouts/default.vue'
import { useTableSound } from '../app/composables/useTableSound'
import type { useGameState as UseGameState } from '../app/composables/useGameState'

// Nuxt auto-imports these; the composables reference them bare.
Object.assign(globalThis, { ref, computed, watch })

const kit = vi.hoisted(() => {
  const on = { game: true, floor: true }
  const listeners = new Set<() => void>()
  return { on, listeners, play: vi.fn(), setOnFloor: vi.fn(), undo: vi.fn() }
})
vi.mock('../app/utils/casinoAudio', () => ({
  play: kit.play,
  setOnFloor: kit.setOnFloor,
  initCasinoAudio: () => kit.undo,
  isSoundOn: (which: 'game' | 'floor') => kit.on[which],
  setSoundOn: (which: 'game' | 'floor', value: boolean) => {
    kit.on[which] = value
    for (const f of kit.listeners) f()
  },
  onSoundChange: (f: () => void) => {
    kit.listeners.add(f)
    return () => kit.listeners.delete(f)
  },
}))

beforeEach(() => {
  Object.assign(kit.on, { game: true, floor: true })
  vi.clearAllMocks()
})

describe('the two sound switches', () => {
  it('both start on and turn off separately', async () => {
    const w = mount(SoundSwitches)
    const state = () => ['game', 'floor'].map(id => w.get(`[data-test="sound-${id}"]`).attributes('aria-checked'))
    expect(state()).toEqual(['true', 'true'])
    await w.get('[data-test="sound-floor"]').trigger('click')
    expect(state()).toEqual(['true', 'false'])
    await w.get('[data-test="sound-game"]').trigger('click')
    expect(state()).toEqual(['false', 'false'])
    await w.get('[data-test="sound-floor"]').trigger('click')
    expect(state()).toEqual(['false', 'true'])
    w.unmount()
  })
})

describe('the app bar', () => {
  it('has the switches on every page, and the crowd only where poker is played', async () => {
    const pages = ['/', '/replay', '/career', '/stats', '/bots', '/analysis', '/replay-hand']
    const router = createRouter({
      history: createMemoryHistory(),
      routes: pages.map(path => ({ path, component: { template: '<div />' } })),
    })
    await router.push('/')
    const w = mount(DefaultLayout, {
      global: { plugins: [router], components: { SoundSwitches }, stubs: { AppHubLink: true } },
    })
    for (const path of pages) {
      await router.push(path)
      await flushPromises()
      expect(w.findAll('[role="switch"]'), path).toHaveLength(2)
      expect(kit.setOnFloor, path).toHaveBeenLastCalledWith(path === '/' || path === '/replay')
    }
    w.unmount()
    expect(kit.undo).toHaveBeenCalledOnce()
  })
})

describe('sounds at the table', () => {
  let useGameState: typeof import('../app/composables/useGameState').useGameState
  let useGameEngine: typeof import('../app/composables/useGameEngine').useGameEngine
  let unmount = () => {}
  beforeEach(async () => {
    ({ useGameState } = await import('../app/composables/useGameState'));
    ({ useGameEngine } = await import('../app/composables/useGameEngine'))
    vi.useFakeTimers()
  })
  afterEach(() => {
    unmount()
    vi.useRealTimers()
  })

  /** Seat 0 is the visitor. Three-handed the visitor has the button and acts first. */
  function table(positions = ['D/BTN', 'SB', 'BB']) {
    let gs!: ReturnType<typeof UseGameState>
    let engine!: ReturnType<typeof useGameEngine>
    const bb = ref(2)
    const net = ref(0)
    const atTable = ref(true)
    const showing = ref(true)
    const script: { type: string, amount?: number }[] = []
    const Page = defineComponent(() => {
      gs = useGameState(bb)
      engine = useGameEngine({
        gameState: gs, bb, sb: ref(1), positions: ref(positions),
        makeBotDecision: p => script.shift() ?? { type: gs.currentBet.value > p.betThisRound ? 'call' : 'check' },
        onEndHand: () => { gs.street.value = 'showdown' },
        botDelay: { min: 1000, max: 1000, heroFoldedMin: 150, heroFoldedMax: 150 },
      })
      useTableSound({ gs, atTable: () => atTable.value, heroNet: () => net.value, bb: () => bb.value })
      return () => h('div')
    })
    const w = mount(() => h(KeepAlive, () => showing.value ? h(Page) : h('i')))
    unmount = () => { engine.cleanup(); w.unmount() }

    const c = (rank: number, suit: string) => ({ rank, suit })
    function deal() {
      gs.playerStates.value = positions.map((_, i) => ({
        id: i, name: i === 0 ? 'Hero' : `Bot${i}`, chips: 200,
        holeCards: [c(2 + i, 'hearts'), c(9 + i, 'spades')],
        folded: false, eliminated: false, isHero: i === 0, lastAction: null,
        currentBetAmount: 0, betThisRound: 0, totalInvested: 0,
        tilt: { severity: 0, handsRemaining: 0 }, tiltMultiplier: 1,
      })) as never
      gs.allCommunity.value = [2, 5, 8, 11, 13].map(r => c(r, 'clubs')) as never
      gs.resetGameState()
      gs.handActionLog.value = ['--- DEAL ---', '--- PREFLOP ---']
      engine.schedule(() => engine.postBlindsAndStartBetting(), 400)
    }
    return { gs, engine, net, atTable, showing, script, deal }
  }
  /** What was played since the last look: 'card 3', 'chip'... */
  function heard() {
    const cues = kit.play.mock.calls.map(([cue, n]) => n === undefined ? cue : `${cue} ${n}`)
    kit.play.mockClear()
    return cues
  }
  const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

  it('shuffles, posts the blinds, deals, then calls the visitor', async () => {
    const t = table()
    t.deal()
    await pass(0)
    expect(heard()).toEqual(['shuffle'])
    await pass(500)
    expect(heard()).toEqual(['chip'])
    await pass(1000)
    expect(heard()).toEqual(['card 2', 'alert'])
  })

  it('plays each action, the visitor\'s and the bots\', and each new street', async () => {
    const t = table()
    t.deal()
    await pass(1500)
    heard()
    t.engine.handleCall()
    await pass(0)
    expect(heard()).toEqual(['chip'])
    t.script.push({ type: 'raise', amount: 10 }, { type: 'fold' })
    await pass(1450)
    expect(heard()).toEqual(['chips 5'])
    await pass(1000) // the fold, and the visitor's turn again
    expect(heard()).toEqual(['flip'])
    await pass(150)
    expect(heard()).toEqual(['alert'])
    t.engine.handleCall()
    await pass(100)
    expect(heard()).toEqual(['chip'])
    await pass(800)
    expect(t.gs.street.value).toBe('flop')
    expect(heard()).toEqual(['card 3'])
    await pass(1850) // the bot checks, and the visitor's turn again
    expect(heard()).toEqual(['button', 'alert'])
    t.engine.handleCheck()
    await pass(850)
    expect(heard()).toEqual(['button', 'card 1'])
  })

  it('an all-in is a bigger heap of chips than a raise', async () => {
    const t = table()
    t.deal()
    await pass(1500)
    heard()
    t.engine.handleRaise(200)
    await pass(0)
    expect(heard()).toEqual(['chips 12'])
  })

  it('after the visitor folds, only raises, the board and the pot are heard', async () => {
    const t = table()
    t.deal()
    await pass(1500)
    heard()
    t.engine.handleFold()
    await pass(0)
    expect(heard()).toEqual(['flip'])
    // two quick raises, then calls and checks to the river
    t.script.push({ type: 'raise', amount: 6 }, { type: 'raise', amount: 20 })
    await pass(20000)
    expect(t.gs.street.value).toBe('showdown')
    expect(heard()).toEqual(['chips 5', 'card 3', 'card 1', 'card 1', 'flip', 'chips 8'])
  })

  it.each([
    [40, 'win'], [50, 'bigWin'], [0, 'push'], [-2, 'lose'],
  ])('a net result of %i with chips in the pot plays %s', async (net, cue) => {
    const t = table()
    t.deal()
    await pass(1500)
    t.engine.handleCall()
    await pass(0)
    heard()
    t.net.value = net
    t.gs.street.value = 'showdown'
    await nextTick()
    expect(heard()).toEqual(['flip', 'chips 8', cue])
  })

  it('a hand the visitor put nothing in has no win or lose sound', async () => {
    const t = table()
    t.deal()
    await pass(1500)
    heard()
    t.gs.street.value = 'showdown'
    await nextTick()
    expect(heard()).toEqual(['flip', 'chips 8'])
  })

  it('a turn answered at once by a pre-chosen action does not ring', async () => {
    const t = table()
    t.deal()
    await pass(1000)
    expect(t.gs.heroTurn.value).toBe(true)
    heard()
    t.engine.handleFold()
    await pass(200)
    expect(heard()).toEqual(['flip'])
  })

  it('is silent while another page is on screen, and does not catch up later', async () => {
    const t = table()
    t.deal()
    await pass(1500)
    t.engine.handleCall()
    await pass(0)
    heard()
    t.showing.value = false
    await pass(20000)
    expect(t.gs.handActionLog.value.length).toBeGreaterThan(4)
    expect(heard()).toEqual([])
    t.showing.value = true
    await pass(100)
    expect(heard()).toEqual([])
  })

  it('is silent when the table is not on screen (setup, paused session)', async () => {
    const t = table()
    t.atTable.value = false
    t.deal()
    await pass(2000)
    expect(heard()).toEqual([])
  })

  it('is wired to the live table and to Hand Replay, and to nothing in the engine', () => {
    const src = (f: string) => readFileSync(`app/${f}`, 'utf8')
    expect(src('pages/index.vue')).toContain('useTableSound({ gs, atTable: () => phase.value === \'table\', heroNet: () => heroHandNet.value')
    expect(src('pages/replay.vue')).toContain('heroNet: () => replayResult.value?.profit ?? 0')
    for (const f of ['composables/useGameEngine.ts', 'composables/useGameState.ts', 'utils/bettingEngine.ts']) {
      expect(src(f)).not.toMatch(/casinoAudio|useTableSound/)
    }
  })
})
