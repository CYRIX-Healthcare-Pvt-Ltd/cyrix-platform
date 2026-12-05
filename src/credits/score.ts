/**
 * The Credits page's background music, played by the browser rather than downloaded.
 *
 * Written here, note by note, so there is no track to license, credit or host: a slow
 * four-chord pad in D (Dmaj9, Bm9, Gmaj9, A6sus) with a sparse bell line over it and a
 * generated reverb behind both. About 2 KB of code instead of a 3 MB file.
 *
 * Browsers refuse sound until somebody presses something on the page, so `start()` may
 * leave the context suspended; `resume()` is called again from the first press. Quiet by
 * design: the master level is a few percent and fades in over four seconds.
 */

const CHORDS: number[][] = [
  [50, 57, 62, 64, 66, 69], // Dmaj9
  [47, 54, 59, 61, 62, 66], // Bm9
  [43, 50, 55, 57, 59, 62], // Gmaj9
  [45, 52, 57, 59, 62, 66], // A6sus
]
const BAR = 8 // seconds per chord
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12)

export type Score = {
  resume: () => void
  pause: () => void
  setLevel: (level: number) => void
  stop: () => void
  running: () => boolean
}

export function startScore(level = 0.3): Score | null {
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!AC) return null
  const ctx = new AC()

  const master = ctx.createGain()
  master.gain.value = 0
  master.connect(ctx.destination)

  // A long, dark room: three seconds of decaying noise as the reverb's impulse.
  const verb = ctx.createConvolver()
  const len = Math.floor(ctx.sampleRate * 3.2)
  const ir = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c)
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2.6
  }
  verb.buffer = ir
  const wet = ctx.createGain(); wet.gain.value = 0.55
  const dry = ctx.createGain(); dry.gain.value = 0.6
  verb.connect(wet).connect(master)
  dry.connect(master)

  const tone = ctx.createBiquadFilter()
  tone.type = 'lowpass'; tone.frequency.value = 1100; tone.Q.value = 0.4
  tone.connect(dry); tone.connect(verb)

  // The filter breathes slowly, so the pad never sits still.
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05
  const lfoAmt = ctx.createGain(); lfoAmt.gain.value = 450
  lfo.connect(lfoAmt).connect(tone.frequency); lfo.start()

  const pad = (t: number, notes: number[]) => {
    for (const m of notes) {
      for (const det of [-6, 6]) {
        const o = ctx.createOscillator()
        o.type = m < 52 ? 'sine' : 'triangle'
        o.frequency.value = hz(m); o.detune.value = det
        const g = ctx.createGain()
        const peak = (m < 52 ? 0.11 : 0.05)
        g.gain.setValueAtTime(0, t)
        g.gain.linearRampToValueAtTime(peak, t + 2.5)
        g.gain.setValueAtTime(peak, t + BAR - 1)
        g.gain.linearRampToValueAtTime(0, t + BAR + 2.5)
        o.connect(g).connect(tone)
        o.start(t); o.stop(t + BAR + 2.6)
      }
    }
  }
  const bell = (t: number, m: number) => {
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = hz(m)
    const g = ctx.createGain()
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(0.045, t + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.5)
    o.connect(g); g.connect(verb); g.connect(dry)
    o.start(t); o.stop(t + 3.6)
  }

  // Schedule a bar ahead, one bar at a time, so nothing piles up while the tab is hidden.
  let bar = 0
  let next = ctx.currentTime + 0.1
  const plan = () => {
    // After a stall (a throttled background tab) start from now, not in the past.
    if (next < ctx.currentTime) next = ctx.currentTime + 0.1
    while (next < ctx.currentTime + BAR) {
      const ch = CHORDS[bar % CHORDS.length]!
      pad(next, ch.slice(0, 4))
      const top = ch.slice(2).map(m => m + 12)
      for (let i = 0; i < 4; i++) {
        if (Math.random() < 0.55) bell(next + 1 + i * 1.75 + Math.random() * 0.3, top[Math.floor(Math.random() * top.length)]!)
      }
      next += BAR; bar++
    }
  }
  plan()
  const timer = window.setInterval(plan, 2000)

  const fadeTo = (v: number, secs: number) => {
    const now = ctx.currentTime
    master.gain.cancelScheduledValues(now)
    master.gain.setValueAtTime(master.gain.value, now)
    master.gain.linearRampToValueAtTime(v, now + secs)
  }
  let target = level
  fadeTo(target, 4)

  return {
    resume: () => { if (ctx.state === 'suspended') void ctx.resume().then(() => fadeTo(target, 4)) },
    pause: () => { if (ctx.state === 'running') void ctx.suspend() },
    setLevel: (v: number) => { target = v; fadeTo(v, 1.5) },
    stop: () => {
      window.clearInterval(timer)
      fadeTo(0, 0.6)
      window.setTimeout(() => void ctx.close(), 700)
    },
    running: () => ctx.state === 'running',
  }
}
