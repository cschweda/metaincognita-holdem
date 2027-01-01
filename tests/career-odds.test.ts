/**
 * The career odds script plays by the game's own rules, and the bet size box
 * writes cents the way the raise button does.
 * @vitest-environment happy-dom
 */
import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import { playCareer } from '../scripts/career-odds'
import { runTier } from '../scripts/career-probe'
import { mulberry32 } from '../app/utils/rng'
import BetControls from '../app/components/BetControls.vue'

describe('a simulated career', () => {
  it('a hero who loses the blinds every hand goes broke, at the hand the rules say', () => {
    // $150 at $0.25/$0.50: a session of 100 hands loses $50, so $100, then $50, then nothing
    expect(playCareer(() => -1, mulberry32(1))).toEqual({ end: 'bust', hands: 300 })
  })
  it('a hero who always wins reaches the top in five moves, never in fewer than 100 hands a stake', () => {
    expect(playCareer(() => 20, mulberry32(1))).toEqual({ end: 'top', hands: 500 })
  })
  it('a hero who breaks even for ever does neither', () => {
    expect(playCareer(() => 0, mulberry32(1)).end).toBe('neither')
  })
  it('a session cannot lose more than the stack', () => {
    expect(playCareer(() => -500, mulberry32(1))).toEqual({ end: 'bust', hands: 3 })
  })
  it('the hands it draws from add up to the probe\'s own result, and listening changes nothing', () => {
    const nets: number[] = []
    const bb100 = runTier(1, 'solid', 200, 5, 0, n => nets.push(n))
    expect(nets).toHaveLength(200)
    expect(nets.reduce((a, b) => a + b, 0) / 2).toBeCloseTo(bb100, 6)
    expect(runTier(1, 'solid', 200, 5, 0)).toBe(bb100)
  })
})

describe('the exact amount box', () => {
  const box = (amount: number) => mount(BetControls, {
    props: { pot: 18.5, toCall: 0, minRaise: 1, maxRaise: 48, bb: 0.5, amount },
    global: { stubs: { UTooltip: { template: '<div><slot /></div>' } } },
  }).find<HTMLInputElement>('input[type="number"]')
  it('shows cents in full, and whole amounts without them', () => {
    expect(box(20.5).element.value).toBe('20.50')
    expect(box(20.25).element.value).toBe('20.25')
    expect(box(20).element.value).toBe('20')
  })
  it('keeps them after typing', async () => {
    const b = box(20)
    await b.setValue('7.5')
    await b.trigger('change')
    expect(b.element.value).toBe('7.50')
  })
})
