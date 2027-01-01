// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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

// An iPhone stops the sound after a call or a locked screen, and doesn't say 'suspended'.
describe('sound that was taken away', () => {
  let state = 'running'
  let now = 0
  const resume = vi.fn(async () => {})
  const suspend = vi.fn(async () => {})
  beforeEach(() => {
    localStorage.clear()
    state = 'running'
    now = 0
    resume.mockClear()
    suspend.mockClear()
    const param = () => ({ value: 0, setTargetAtTime: () => {} })
    const node = () => ({ gain: param(), threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(), connect: () => {} })
    vi.stubGlobal('AudioContext', class {
      get state() { return state }
      get currentTime() { return now }
      destination = {}
      resume = resume
      suspend = suspend
      createDynamicsCompressor = node
      createGain = node
    })
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it.each(['interrupted', 'suspended'])('comes back with the next tap when it is %s', async (was) => {
    const a = await load()
    a.setSoundOn('floor', false)
    const undo = a.initCasinoAudio()
    window.dispatchEvent(new Event('pointerdown'))
    resume.mockClear()
    state = was
    window.dispatchEvent(new Event('touchend')) // a phone may refuse the touch itself, not its end
    undo()
    expect(resume).toHaveBeenCalled()
  })

  it('is started again when it says it is running but its clock has stopped', async () => {
    vi.useFakeTimers()
    const a = await load()
    a.setSoundOn('floor', false)
    const undo = a.initCasinoAudio()
    now = 5
    window.dispatchEvent(new Event('click'))
    vi.advanceTimersByTime(1000)
    now = 6
    window.dispatchEvent(new Event('click')) // the clock moved: all is well
    expect(suspend).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    window.dispatchEvent(new Event('click'))
    undo()
    expect([suspend.mock.calls.length, resume.mock.calls.length]).toEqual([1, 1])
  })
})
