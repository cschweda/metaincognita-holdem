// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const load = async () => {
  vi.resetModules()
  return import('../app/utils/casinoAudio')
}
describe('casino sound', () => {
  beforeEach(() => localStorage.clear())

  it('starts with the game and the crowd both on', async () => {
    const a = await load()
    expect([a.isSoundOn('game'), a.isSoundOn('floor')]).toEqual([true, true])
  })

  it('switches them separately, tells the page, and remembers', async () => {
    const a = await load()
    const heard = vi.fn()
    const stop = a.onSoundChange(heard)
    a.setSoundOn('floor', false)
    expect([a.isSoundOn('game'), a.isSoundOn('floor')]).toEqual([true, false])
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
    a.setSoundOn('game', false)
    expect(heard).toHaveBeenCalledTimes(1)
    const later = await load()
    expect([later.isSoundOn('game'), later.isSoundOn('floor')]).toEqual([false, false])
  })

  it('never throws where there is no audio', async () => {
    const a = await load()
    const undo = a.initCasinoAudio()
    a.setOnFloor(true)
    a.play('chips', 5)
    const loop = a.startLoop('ball')
    loop.set(0.5)
    loop.stop()
    undo()
  })
})
