// casinoAudio.ts
// The sound of a casino, shared by every Metaincognita casino app: the game in
// front of you and the crowd around you, each with its own switch. Both start on.
//
// Game sounds are made in the browser with Web Audio. The crowd is one recorded
// loop, /audio/casino-floor.m4a, fetched after the first click (see
// public/audio/CREDITS.md). Browsers keep a page silent until the visitor clicks
// or presses a key, so nothing here can play before that, and nothing throws: on
// the server, switched off or without Web Audio, every call does nothing.

export type SoundSwitch = 'game' | 'floor'
export type Cue
  = 'button' | 'chip' | 'chips' | 'card' | 'flip' | 'shuffle' | 'dice' | 'click' | 'pin' | 'launch' | 'drop'
    | 'coins' | 'win' | 'bigWin' | 'lose' | 'push' | 'alert' | 'crash'
/** Sounds that last until stopped: a ball circling a wheel, a climbing engine, a turning reel. */
export type Loop = 'ball' | 'engine' | 'reel'
export interface LoopHandle {
  /** 0 to 1: how fast it turns or how high it has climbed */
  set: (level: number) => void
  stop: () => void
}

const KEYS: Record<SoundSwitch, string> = { game: 'casino-game-sound', floor: 'casino-floor-sound' }
// Loud, like standing at the table; one limiter keeps it from distorting.
// The game sits a little above the crowd, as it does when you stand at the table:
// every game sound below was measured against the recording at these two levels.
const GAME_GAIN = 4.5
const FLOOR_GAIN = 0.55
const CROWD_URL = '/audio/casino-floor.m4a'

let ctx: AudioContext | null = null
let gameBus: GainNode | null = null
let floorBus: GainNode | null = null

// ── The two switches ────────────────────────────────────────────────────────
const on: Record<SoundSwitch, boolean> = { game: load('game'), floor: load('floor') }
const listeners = new Set<() => void>()

function load(which: SoundSwitch): boolean {
  try {
    return localStorage.getItem(KEYS[which]) !== '0'
  } catch {
    return true
  }
}
export function isSoundOn(which: SoundSwitch): boolean {
  return on[which]
}
/** Call it from the switch's own click, so that click can also start the audio. */
export function setSoundOn(which: SoundSwitch, value: boolean): void {
  on[which] = value
  try {
    localStorage.setItem(KEYS[which], value ? '1' : '0')
  } catch { /* storage unavailable: the choice lasts until the page closes */ }
  unlockAudio()
  if (which === 'game') gameBus?.gain.setTargetAtTime(value ? GAME_GAIN : 0, ctx!.currentTime, 0.02)
  syncCrowd()
  for (const f of listeners) f()
}
/** Runs `f` whenever either switch moves; returns the way to stop listening. */
export function onSoundChange(f: () => void): () => void {
  listeners.add(f)
  return () => listeners.delete(f)
}

// ── Starting up ─────────────────────────────────────────────────────────────
// Not every touch counts (a scroll on a phone is refused), and a phone can take the sound
// away again later. So these are listened to for as long as the page is open.
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const
const LISTEN = { capture: true, passive: true }

/** Once per page load. The first click or key press starts the audio, later ones bring
 *  it back if it stopped, and a hidden tab goes quiet. Returns the way to undo it. */
export function initCasinoAudio(): () => void {
  if (typeof window === 'undefined') return () => {}
  const hide = (): void => {
    if (ctx === null) return
    void (document.hidden ? ctx.suspend() : ctx.resume())
    clock = null
  }
  for (const g of GESTURES) window.addEventListener(g, wakeAudio, LISTEN)
  document.addEventListener('visibilitychange', hide)
  window.addEventListener('pageshow', hide) // back from another page, kept in memory
  return () => {
    for (const g of GESTURES) window.removeEventListener(g, wakeAudio, LISTEN)
    document.removeEventListener('visibilitychange', hide)
    window.removeEventListener('pageshow', hide)
  }
}

export function unlockAudio(): void {
  if (typeof window === 'undefined' || typeof window.AudioContext === 'undefined') return
  try {
    if (ctx === null) {
      ctx = new AudioContext()
      const limiter = ctx.createDynamicsCompressor()
      limiter.threshold.value = -10
      limiter.knee.value = 6
      limiter.ratio.value = 20
      limiter.attack.value = 0.002
      limiter.release.value = 0.12
      limiter.connect(ctx.destination)
      gameBus = ctx.createGain()
      gameBus.gain.value = on.game ? GAME_GAIN : 0
      gameBus.connect(limiter)
      floorBus = ctx.createGain()
      floorBus.gain.value = 0
      floorBus.connect(limiter)
    }
    // not just 'suspended': an iPhone calls it 'interrupted' after a call or a locked screen
    if (ctx.state !== 'running' && !document.hidden) void ctx.resume()
    syncCrowd()
  } catch { /* Web Audio unavailable: play on in silence */ }
}

/** The sound clock when last looked at, to catch one that has stopped. */
let clock: { at: number, sound: number } | null = null

/** For every click, tap and key. An iPhone can also say the sound is running when it has
 *  stopped: then its clock stands still, and only stopping and starting it again helps. */
export function wakeAudio(): void {
  if (ctx === null || ctx.state !== 'running') {
    unlockAudio()
    clock = null
    return
  }
  const at = performance.now()
  if (clock !== null && at - clock.at < 300) return // too soon to tell
  if (clock !== null && ctx.currentTime === clock.sound) {
    void ctx.suspend()
    void ctx.resume()
    clock = null
    return
  }
  clock = { at, sound: ctx.currentTime }
}

// ── The crowd ───────────────────────────────────────────────────────────────
let onFloor = false
let crowd: AudioBuffer | null = null
let crowdSource: AudioBufferSourceNode | null = null
let loading = false

/** Whether the casino is around the visitor on this page: the home page and
 *  wherever the game is played, not the reading and statistics pages. */
export function setOnFloor(here: boolean): void {
  onFloor = here
  syncCrowd()
}
function syncCrowd(): void {
  if (ctx === null || floorBus === null) return
  const wanted = onFloor && on.floor
  floorBus.gain.setTargetAtTime(wanted ? FLOOR_GAIN : 0, ctx.currentTime, wanted ? 0.5 : 0.12)
  if (!wanted || crowdSource !== null) return
  if (crowd === null) {
    void loadCrowd(ctx)
    return
  }
  crowdSource = ctx.createBufferSource()
  crowdSource.buffer = crowd
  crowdSource.loop = true
  crowdSource.connect(floorBus)
  crowdSource.start()
}
async function loadCrowd(c: AudioContext): Promise<void> {
  if (loading) return
  loading = true
  try {
    const res = await fetch(CROWD_URL)
    if (!res.ok) return
    crowd = await c.decodeAudioData(await res.arrayBuffer())
    syncCrowd()
  } catch {
    /* offline or undecodable: the game still plays */
  } finally {
    loading = false
  }
}

// ── Building blocks ─────────────────────────────────────────────────────────
function live(): boolean {
  return on.game && ctx !== null && ctx.state === 'running'
}
function tone(freq: number, dur: number, vol: number, type: OscillatorType = 'sine', delay = 0, glideTo?: number): void {
  const t = ctx!.currentTime + delay
  const osc = ctx!.createOscillator()
  const gain = ctx!.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, t)
  if (glideTo !== undefined) osc.frequency.exponentialRampToValueAtTime(glideTo, t + dur)
  gain.gain.setValueAtTime(0, t)
  gain.gain.linearRampToValueAtTime(vol, t + Math.min(0.01, dur * 0.2))
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  osc.connect(gain).connect(gameBus!)
  osc.start(t)
  osc.stop(t + dur + 0.02)
}
function noise(dur: number, vol: number, filter: BiquadFilterType, freq: number, q = 1, delay = 0, glideTo?: number): void {
  const t = ctx!.currentTime + delay
  const src = ctx!.createBufferSource()
  src.buffer = hiss()
  const biq = ctx!.createBiquadFilter()
  biq.type = filter
  biq.frequency.setValueAtTime(freq, t)
  if (glideTo !== undefined) biq.frequency.exponentialRampToValueAtTime(glideTo, t + dur)
  biq.Q.value = q
  const gain = ctx!.createGain()
  gain.gain.setValueAtTime(vol, t)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + dur)
  src.connect(biq).connect(gain).connect(gameBus!)
  src.start(t, Math.random() * 1.5)
  src.stop(t + dur + 0.02)
}
let hissBuffer: AudioBuffer | null = null
/** Two seconds of white noise, made once. */
function hiss(): AudioBuffer {
  if (hissBuffer !== null) return hissBuffer
  hissBuffer = ctx!.createBuffer(1, ctx!.sampleRate * 2, ctx!.sampleRate)
  const data = hissBuffer.getChannelData(0)
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
  return hissBuffer
}
function bell(freq: number, dur: number, vol: number, delay = 0): void {
  [1, 2.01, 3, 4.72].forEach((p, i) => tone(freq * p, dur * (1 - i * 0.12), vol * 0.7 ** i, 'sine', delay))
}

// A coin or a clay chip: a tick, then a few notes from no scale at all.
type Piece = 'coin' | 'chip'
const takes: Partial<Record<Piece, AudioBuffer[]>> = {}
function piece(kind: Piece): AudioBuffer {
  const made = takes[kind] ??= Array.from({ length: 5 }, (_, take) => {
    const rate = ctx!.sampleRate
    const buffer = ctx!.createBuffer(1, Math.floor(rate * (kind === 'coin' ? 0.5 : 0.14)), rate)
    const data = buffer.getChannelData(0)
    const base = (kind === 'coin' ? 2350 : 2900) + take * 173
    const notes = kind === 'coin'
      ? [[1, 1, 13], [1.51, 0.75, 17], [2.27, 0.55, 24], [2.98, 0.35, 34]]
      : [[1, 1, 95], [1.63, 0.7, 120], [0.41, 0.8, 80]]
    const bounces = kind === 'coin' ? [[0, 1], [0.055 + take * 0.009, 0.5], [0.095 + take * 0.015, 0.28]] : [[0, 1], [0.028 + take * 0.004, 0.45]]
    for (const [at, vol] of bounces as [number, number][]) {
      for (let i = Math.floor(at * rate); i < data.length; i++) {
        const t = i / rate - at
        let v = (Math.random() * 2 - 1) * Math.exp(-t * 900) * 0.8
        for (const [ratio, amp, die] of notes as [number, number, number][]) v += Math.sin(2 * Math.PI * base * ratio * t) * amp * Math.exp(-t * die) * 0.4
        if (kind === 'coin') v += Math.sin(2 * Math.PI * 310 * t) * Math.exp(-t * 38) * 0.35
        data[i] = data[i]! + v * vol
      }
    }
    return buffer
  })
  return made[Math.floor(Math.random() * made.length)]!
}
function drop(kind: Piece, vol: number, delay = 0): void {
  const src = ctx!.createBufferSource()
  src.buffer = piece(kind)
  src.playbackRate.value = 0.92 + Math.random() * 0.16
  const gain = ctx!.createGain()
  gain.gain.value = vol
  src.connect(gain).connect(gameBus!)
  src.start(ctx!.currentTime + delay)
}

// ── Cues ────────────────────────────────────────────────────────────────────
const slide = (delay = 0): void => noise(0.11, 0.3, 'bandpass', 3800, 0.7, delay, 1500)
const snap = (delay = 0): void => {
  noise(0.035, 0.56, 'highpass', 2400, 0.7, delay)
  tone(170, 0.05, 0.12, 'sine', delay)
}
/** `n` counts things: cards dealt, chips moved, coins paid, dice thrown. */
const CUES: Record<Cue, (n: number) => void> = {
  button: () => {
    noise(0.035, 0.9, 'bandpass', 1900, 2)
    tone(320, 0.07, 0.34, 'triangle')
  },
  chip: () => drop('chip', 0.36),
  chips: (n) => {
    for (let i = 0; i < Math.min(14, Math.max(3, n)); i++) drop('chip', 0.14 + Math.random() * 0.1, i * 0.045 + Math.random() * 0.02)
  },
  card: (n) => {
    for (let i = 0; i < Math.min(10, n); i++) {
      slide(i * 0.13)
      snap(i * 0.13 + 0.08)
    }
  },
  flip: () => snap(),
  shuffle: () => {
    for (let i = 0; i < 26; i++) noise(0.025, 0.12 + 0.12 * Math.sin(i / 26 * Math.PI), 'highpass', 2600, 0.7, i * 0.026)
    slide(0.75)
  },
  dice: (n) => {
    const at = [0, 0.09, 0.2, 0.34, 0.5, 0.62]
    for (let d = 0; d < Math.min(3, Math.max(1, n)); d++) {
      at.forEach((t, i) => {
        noise(0.04, 0.5 - i * 0.06, 'bandpass', 1300 + (i + d) % 3 * 420, 2.5, t + d * 0.035)
        tone(380 + d * 70, 0.03, 0.12 - i * 0.015, 'triangle', t + d * 0.035)
      })
    }
  },
  click: () => {
    noise(0.03, 1.2, 'bandpass', 3000, 2)
    tone(1500, 0.045, 0.3, 'triangle')
  },
  pin: () => {
    const f = 1900 + Math.random() * 1500
    tone(f, 0.09, 0.14)
    tone(f * 2.7, 0.05, 0.075)
    noise(0.012, 0.24, 'highpass', 4000)
  },
  launch: () => {
    noise(0.35, 0.45, 'lowpass', 500, 1, 0, 1600)
    tone(130, 0.38, 0.24, 'sawtooth', 0, 420)
  },
  drop: () => {
    noise(0.05, 0.7, 'bandpass', 1500, 3)
    tone(240, 0.14, 0.42, 'sine', 0, 130)
    noise(0.03, 0.4, 'bandpass', 2100, 3, 0.09)
  },
  coins: (n) => {
    const count = Math.min(70, Math.max(1, Math.round(n)))
    const len = Math.min(3.5, 0.1 + count * 0.07)
    for (let i = 0; i < count; i++) {
      const p = (i + 0.5) / count
      drop('coin', 0.1 + Math.random() * 0.06, Math.max(0, len * (p + 0.13 * Math.sin(2 * Math.PI * p)) + (Math.random() - 0.5) * 0.04))
    }
  },
  win: () => [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => bell(f, 0.5, 0.1, i * 0.09)),
  bigWin: () => {
    for (let r = 0; r < 3; r++) {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        tone(f * 1.06 ** r, 0.16, 0.08, 'square', r * 0.48 + i * 0.08)
        bell(f * 1.06 ** r, 0.5, 0.07, r * 0.48 + i * 0.08)
      })
    }
    noise(0.7, 0.14, 'highpass', 5000, 0.8, 1.5)
  },
  lose: () => {
    tone(233, 0.22, 0.15, 'triangle')
    tone(175, 0.4, 0.15, 'triangle', 0.17)
  },
  push: () => {
    tone(440, 0.12, 0.2, 'triangle')
    tone(440, 0.16, 0.2, 'triangle', 0.15)
  },
  alert: () => {
    bell(880, 0.4, 0.1)
    bell(1174.7, 0.5, 0.1, 0.13)
  },
  crash: () => {
    noise(1.1, 0.6, 'lowpass', 2400, 0.7, 0, 90)
    tone(110, 0.9, 0.3, 'sine', 0, 32)
    noise(0.25, 0.3, 'highpass', 3000, 0.7)
  }
}

/** Plays a cue now. `n` is how many cards, chips, coins or dice. */
export function play(cue: Cue, n = 1): void {
  if (!live()) return
  CUES[cue](n)
}

/** Starts a lasting sound. Always call stop(), also when the visitor leaves. */
export function startLoop(kind: Loop): LoopHandle {
  if (!live()) return { set: () => {}, stop: () => {} }
  const c = ctx!
  const out = c.createGain()
  out.gain.value = 0
  const trim = c.createGain()
  trim.gain.value = 0.7 // it goes on for a while: sit under the cues
  out.connect(trim).connect(gameBus!)
  const sources: AudioScheduledSourceNode[] = []
  const osc = (type: OscillatorType, freq: number, vol: number, into: AudioNode | AudioParam = out): OscillatorNode => {
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = type
    o.frequency.value = freq
    g.gain.value = vol
    o.connect(g)
    if (into instanceof AudioParam) g.connect(into)
    else g.connect(into)
    o.start()
    sources.push(o)
    return o
  }
  const rush = c.createBufferSource()
  rush.buffer = hiss()
  rush.loop = true
  const band = c.createBiquadFilter()
  band.type = 'bandpass'
  const rushVol = c.createGain()
  rush.connect(band).connect(rushVol).connect(out)
  rush.start()
  sources.push(rush)

  let apply: (level: number, t: number) => void
  if (kind === 'ball') {
    // a ball on a wooden track: louder each time it comes past
    band.frequency.value = 1100
    band.Q.value = 1.2
    rushVol.gain.value = 0.22
    const passing = osc('sine', 1.6, 0.13, rushVol.gain)
    const rumble = osc('triangle', 92, 0.05)
    apply = (v, t) => {
      band.frequency.setTargetAtTime(500 + 1100 * v, t, 0.1)
      passing.frequency.setTargetAtTime(0.5 + 1.7 * v, t, 0.1)
      rumble.frequency.setTargetAtTime(60 + 45 * v, t, 0.1)
      out.gain.setTargetAtTime(0.5 + 0.3 * v, t, 0.08)
    }
  } else if (kind === 'engine') {
    band.frequency.value = 400
    band.Q.value = 0.8
    rushVol.gain.value = 0.2
    const low = osc('sawtooth', 70, 0.05)
    const high = osc('triangle', 140, 0.07)
    apply = (v, t) => {
      low.frequency.setTargetAtTime(70 * 4 ** v, t, 0.08)
      high.frequency.setTargetAtTime(140 * 5 ** v, t, 0.08)
      band.frequency.setTargetAtTime(400 + 2600 * v, t, 0.1)
      // even: the climbing pitch makes it louder to the ear on its own
      out.gain.setTargetAtTime(0.54, t, 0.1)
    }
  } else {
    band.frequency.value = 2200
    band.Q.value = 3
    rushVol.gain.value = 0.07
    const ratchet = osc('square', 27, 0.126, rushVol.gain)
    osc('triangle', 120, 0.042)
    apply = (v, t) => {
      ratchet.frequency.setTargetAtTime(8 + 24 * v, t, 0.05)
      out.gain.setTargetAtTime(0.65 + 0.35 * v, t, 0.05)
    }
  }
  apply(1, c.currentTime)
  let stopped = false
  return {
    set: (level) => {
      if (!stopped) apply(Math.min(1, Math.max(0, level)), c.currentTime)
    },
    stop: () => {
      if (stopped) return
      stopped = true
      out.gain.cancelScheduledValues(c.currentTime)
      out.gain.setTargetAtTime(0, c.currentTime, 0.04)
      for (const s of sources) s.stop(c.currentTime + 0.3)
    }
  }
}
