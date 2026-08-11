// Generative weather audio: wind, rain and thunder, synthesised from filtered noise.
// Deliberately no musical layer — nothing tonal, nothing that beeps. Quiet by default.

// The single volume knob for the whole engine. Deliberately low — this is ambience.
const MASTER_TRIM = 0.16

function noiseBuffer(ctx, seconds = 6) {
  const len = ctx.sampleRate * seconds
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    let b0 = 0, b1 = 0, b2 = 0
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1
      b0 = 0.99765 * b0 + w * 0.099
      b1 = 0.963 * b1 + w * 0.283
      b2 = 0.57 * b2 + w * 1.0
      d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22
    }
  }
  return buf
}

function impulse(ctx, seconds = 2.8) {
  const len = Math.floor(ctx.sampleRate * seconds)
  const buf = ctx.createBuffer(2, len, ctx.sampleRate)
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch)
    for (let i = 0; i < len; i++) {
      const t = i / len
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.8) * (1 - Math.exp(-i / 500))
    }
  }
  return buf
}

export default class Soundscape {
  constructor() {
    this.ctx = null
    this.running = false
    this.params = { rain: 0, wind: 0.1, thunder: 0, night: 1, cloud: 0.5, snow: 0 }
  }

  async start() {
    if (this.running) return
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (!Ctx) return
    const ctx = this.ctx || new Ctx()
    this.ctx = ctx
    await ctx.resume()
    if (!this.master) this.build()
    this.running = true
    this.master.gain.cancelScheduledValues(ctx.currentTime)
    // Fade in over a few seconds rather than arriving at full level.
    this.master.gain.setValueAtTime(0.0001, ctx.currentTime)
    this.master.gain.setTargetAtTime(1, ctx.currentTime, 2.2)
    this.stormTimer = setInterval(() => this.maybeThunder(), 1400)
    this.apply(0.6)
  }

  stop() {
    if (!this.running || !this.ctx) return
    this.running = false
    clearInterval(this.stormTimer)
    this.master.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.6)
  }

  build() {
    const ctx = this.ctx

    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -10
    limiter.knee.value = 14
    limiter.ratio.value = 8
    limiter.attack.value = 0.004
    limiter.release.value = 0.3

    this.master = ctx.createGain()
    this.master.gain.value = 0.0001
    const trim = ctx.createGain()
    trim.gain.value = MASTER_TRIM
    this.master.connect(limiter).connect(trim).connect(ctx.destination)

    const verb = ctx.createConvolver()
    verb.buffer = impulse(ctx)
    this.wet = ctx.createGain()
    this.wet.gain.value = 0.2
    verb.connect(this.wet).connect(this.master)
    this.verbIn = ctx.createGain()
    this.verbIn.connect(verb)

    const bus = (dry) => {
      const g = ctx.createGain()
      g.gain.value = dry
      g.connect(this.master)
      g.connect(this.verbIn)
      return g
    }

    this.noise = noiseBuffer(ctx)
    const loop = () => {
      const s = ctx.createBufferSource()
      s.buffer = this.noise
      s.loop = true
      s.start()
      return s
    }

    // — Wind: low moving air, breathing in gusts.
    const windBus = bus(0.9)
    this.windFilter = ctx.createBiquadFilter()
    this.windFilter.type = 'lowpass'
    this.windFilter.frequency.value = 380
    this.windFilter.Q.value = 3
    this.windGain = ctx.createGain()
    this.windGain.gain.value = 0.0001
    loop().connect(this.windFilter).connect(this.windGain).connect(windBus)

    const gust = ctx.createOscillator()
    gust.frequency.value = 0.06
    const gustAmt = ctx.createGain()
    gustAmt.gain.value = 200
    gust.connect(gustAmt).connect(this.windFilter.frequency)
    const breath = ctx.createOscillator()
    breath.frequency.value = 0.09
    this.breathAmt = ctx.createGain()
    this.breathAmt.gain.value = 0.03
    breath.connect(this.breathAmt).connect(this.windGain.gain)
    gust.start()
    breath.start()

    // — Whistle: only audible once the wind really picks up.
    this.whistle = ctx.createBiquadFilter()
    this.whistle.type = 'bandpass'
    this.whistle.frequency.value = 900
    this.whistle.Q.value = 3.5
    this.whistleGain = ctx.createGain()
    this.whistleGain.gain.value = 0.0001
    loop().connect(this.whistle).connect(this.whistleGain).connect(windBus)
    const sweep = ctx.createOscillator()
    sweep.frequency.value = 0.043
    const sweepAmt = ctx.createGain()
    sweepAmt.gain.value = 320
    sweep.connect(sweepAmt).connect(this.whistle.frequency)
    sweep.start()

    // — Rain: hiss plus a wandering mid band for droplet texture.
    const rainBus = bus(0.85)
    this.rainHP = ctx.createBiquadFilter()
    this.rainHP.type = 'highpass'
    this.rainHP.frequency.value = 900
    const rainLP = ctx.createBiquadFilter()
    rainLP.type = 'lowpass'
    rainLP.frequency.value = 6800
    this.rainGain = ctx.createGain()
    this.rainGain.gain.value = 0.0001
    loop().connect(this.rainHP).connect(rainLP).connect(this.rainGain).connect(rainBus)

    this.dropFilter = ctx.createBiquadFilter()
    this.dropFilter.type = 'bandpass'
    this.dropFilter.frequency.value = 2400
    this.dropFilter.Q.value = 1.4
    this.dropGain = ctx.createGain()
    this.dropGain.gain.value = 0.0001
    loop().connect(this.dropFilter).connect(this.dropGain).connect(rainBus)
    const shimmer = ctx.createOscillator()
    shimmer.frequency.value = 0.19
    const shimmerAmt = ctx.createGain()
    shimmerAmt.gain.value = 700
    shimmer.connect(shimmerAmt).connect(this.dropFilter.frequency)
    shimmer.start()

    this.thunderBus = bus(1.0)
  }

  maybeThunder() {
    if (!this.running || !this.params.thunder) return
    if (Math.random() > 0.13) return
    const ctx = this.ctx
    const t = ctx.currentTime + 0.02
    const near = Math.random() < 0.25

    const src = ctx.createBufferSource()
    src.buffer = this.noise
    src.loop = true
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.Q.value = 0.6
    const g = ctx.createGain()
    g.gain.value = 0.0001
    src.connect(lp).connect(g).connect(this.thunderBus)

    const peak = near ? 0.6 : 0.28
    const dur = near ? 3.4 : 5.0
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(peak, t + (near ? 0.07 : 0.6))
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    lp.frequency.setValueAtTime(near ? 700 : 260, t)
    lp.frequency.exponentialRampToValueAtTime(70, t + dur * 0.8)

    // Sub-bass body of the rumble.
    const sub = ctx.createOscillator()
    sub.type = 'sine'
    sub.frequency.setValueAtTime(52, t)
    sub.frequency.exponentialRampToValueAtTime(26, t + dur * 0.7)
    const sg = ctx.createGain()
    sg.gain.setValueAtTime(0.0001, t)
    sg.gain.linearRampToValueAtTime(near ? 0.26 : 0.12, t + 0.15)
    sg.gain.exponentialRampToValueAtTime(0.0001, t + dur)
    sub.connect(sg).connect(this.thunderBus)

    src.start(t)
    src.stop(t + dur + 0.2)
    sub.start(t)
    sub.stop(t + dur + 0.2)
    src.onended = () => {
      g.disconnect()
      sg.disconnect()
    }
  }

  update(params) {
    this.params = { ...this.params, ...params }
    if (this.running) this.apply()
  }

  apply(tc = 2.4) {
    const { rain, wind, snow } = this.params
    const t = this.ctx.currentTime
    const set = (param, value) => param.setTargetAtTime(Math.max(value, 0.0001), t, tc)

    // Floor keeps a faint movement of air even on a still, clear day.
    set(this.windGain.gain, 0.05 + wind * 0.3 + snow * 0.04)
    set(this.windFilter.frequency, 240 + wind * 780)
    set(this.breathAmt.gain, 0.02 + wind * 0.06)
    // Whistle stays silent below roughly 30 km/h.
    set(this.whistleGain.gain, Math.max(0, wind - 0.55) * 0.16)

    set(this.rainGain.gain, rain * 0.26)
    set(this.rainHP.frequency, 700 + rain * 1400)
    set(this.dropGain.gain, rain * 0.15)

    set(this.wet.gain, 0.16 + rain * 0.14)
  }
}
